/**
 * Krunked Dweller — High-DPI Batched WebGL2 Gothic Storybook Renderer
 *
 * Features:
 * - Zero-GC pre-allocated Float32Array vertex batching (4096 quads/batch).
 * - Multi-pass FBO lighting pipeline: Scene FBO -> Half-Res Additive Lightmap FBO
 *   -> Storybook Composite + Warm Candlelight Bloom + sh_fov Vignette.
 * - Parallax moonlit sky, crooked cathedral spires, gnarled woods, drifting mist.
 * - Frustum-culled biome-tinted gouache tiles, articulated rigs, zero-GC particles.
 * - Live Dual-Mode Custom Pack texture upload & instant Built-In fallback.
 * - Linear snapshot interpolation (prevSnapshot -> currState) supporting 30/60/120 FPS
 *   and classicSnap60 pixel-locked mode.
 * - Bulletproof Canvas2D fallback when WebGL2 is unavailable in headless environments.
 */

import {
  PHYSICS,
  TILE,
  type BiomeId,
  type BiomePalette,
  type RenderSettings,
  type RoomDef,
  type SimSnapshot,
  type SimState,
} from '../contracts/index.ts';
import { getBiome } from '../data/biomes.ts';
import { getRoom } from '../data/world.ts';
import { assetRegistry, type AssetRegistry, type AssetTexture } from '../assets/AssetRegistry.ts';
import type { AtlasRegionKey, StorybookAtlas } from '../assets/ProceduralStorybookAtlas.ts';
import {
  createProgram,
  LIGHT_FRAG_SRC,
  LIGHT_VERT_SRC,
  POST_FRAG_SRC,
  POST_VERT_SRC,
  WORLD_FRAG_SRC,
  WORLD_VERT_SRC,
} from './shaders.ts';
import type { ParticlesAndDecals } from './ParticlesAndDecals.ts';
import { parseHexRgb, RigRenderer, type RigDrawContext } from './RigRenderer.ts';

const MAX_QUADS = 4096;
const WORLD_FLOATS_PER_VERT = 11; // x, y, u, v, r, g, b, a, flash, outline, outlineStyle
const WORLD_FLOATS_PER_QUAD = WORLD_FLOATS_PER_VERT * 4;

const MAX_LIGHTS = 128;
const LIGHT_FLOATS_PER_VERT = 8; // x, y, u, v, r, g, b, a
const LIGHT_FLOATS_PER_QUAD = LIGHT_FLOATS_PER_VERT * 4;

const FALLBACK_PALETTE: BiomePalette = {
  skyTop: '#0d0c18',
  skyBottom: '#231e34',
  fogColor: '#362f48',
  farLayer: '#191627',
  midLayer: '#242033',
  tileFill: '#6e6c78',
  tileHighlight: '#a59f94',
  tileInk: '#120e18',
  accentGlow: '#f2a442',
  ambientLight: [0.34, 0.32, 0.44, 1.0],
};

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export class WebGL2Renderer {
  private readonly canvas: HTMLCanvasElement;
  private readonly atlas: StorybookAtlas;
  private readonly registry: AssetRegistry;
  private readonly rigRenderer = new RigRenderer();

  private gl: WebGL2RenderingContext | null = null;
  private ctx2d: CanvasRenderingContext2D | null = null;
  private isWebGL = false;

  // WebGL2 programs & uniform locations
  private worldProg: WebGLProgram | null = null;
  private lightProg: WebGLProgram | null = null;
  private postProg: WebGLProgram | null = null;
  private uWorldRes: WebGLUniformLocation | null = null;
  private uWorldTex: WebGLUniformLocation | null = null;
  private uWorldTexel: WebGLUniformLocation | null = null;
  private uLightRes: WebGLUniformLocation | null = null;
  private uLightTex: WebGLUniformLocation | null = null;
  private uPostScene: WebGLUniformLocation | null = null;
  private uPostLight: WebGLUniformLocation | null = null;
  private uPostVignette: WebGLUniformLocation | null = null;
  private uPostBloom: WebGLUniformLocation | null = null;
  private uPostDamage: WebGLUniformLocation | null = null;
  private uPostPhoto: WebGLUniformLocation | null = null;

  // Buffers & VAOs (allocated ONCE!)
  private worldVao: WebGLVertexArrayObject | null = null;
  private worldVbo: WebGLBuffer | null = null;
  private worldIbo: WebGLBuffer | null = null;
  private readonly worldVerts = new Float32Array(MAX_QUADS * WORLD_FLOATS_PER_QUAD);
  private worldQuadCount = 0;

  private lightVao: WebGLVertexArrayObject | null = null;
  private lightVbo: WebGLBuffer | null = null;
  private lightIbo: WebGLBuffer | null = null;
  private readonly lightVerts = new Float32Array(MAX_LIGHTS * LIGHT_FLOATS_PER_QUAD);
  private lightQuadCount = 0;

  private postVao: WebGLVertexArrayObject | null = null;

  // Textures & FBOs
  private atlasTex: WebGLTexture | null = null;
  private lightStampTex: WebGLTexture | null = null;
  private activeTex: WebGLTexture | null = null;
  private activeTexW = 2048;
  private activeTexH = 2048;
  private readonly customGlTextures = new WeakMap<object, { tex: WebGLTexture; w: number; h: number }>();

  private sceneFbo: WebGLFramebuffer | null = null;
  private sceneTex: WebGLTexture | null = null;
  private lightFbo: WebGLFramebuffer | null = null;
  private lightTex: WebGLTexture | null = null;

  // Current viewport & camera projection state
  private cssWidth = 1280;
  private cssHeight = 720;
  private fbWidth = 1280;
  private fbHeight = 720;
  private lightWidth = 640;
  private lightHeight = 360;
  private dpr = 1;

  private viewLeft = 0;
  private viewTop = 0;
  private viewW: number = PHYSICS.CAMERA_W;
  private viewH: number = PHYSICS.CAMERA_H;
  private worldToFbScaleX = 0.5;
  private worldToFbScaleY = 0.5;

  // Reusable context wrapper bound once (zero per-frame closure allocations!)
  private readonly rigContext: RigDrawContext;

  constructor(canvas: HTMLCanvasElement, atlas: StorybookAtlas, registry: AssetRegistry = assetRegistry) {
    this.canvas = canvas;
    this.atlas = atlas;
    this.registry = registry;

    this.rigContext = {
      drawQuad: (region, x, y, w, h, rotRad, r, g, b, a, flash = 0, outline = 0, outlineStyle = 0) => {
        this.drawWorldQuad(region, x, y, w, h, rotRad, r, g, b, a, flash, outline, outlineStyle);
      },
      drawLight: (x, y, radius, r, g, b, intensity) => {
        this.pushWorldLight(x, y, radius, r, g, b, intensity);
      },
      drawCustomSprite: (logicalKey, x, y, w, h, rotRad, flipX, r, g, b, a, flash = 0) => {
        return this.tryDrawCustomSprite(logicalKey, x, y, w, h, rotRad, flipX, r, g, b, a, flash);
      },
    };

    this.initContext();
    this.resizeIfNeeded();
  }

  public isUsingWebGL2(): boolean {
    return this.isWebGL;
  }

  private initContext(): void {
    try {
      const gl = this.canvas.getContext('webgl2', {
        alpha: false,
        antialias: false,
        depth: false,
        stencil: false,
        powerPreference: 'high-performance',
        preserveDrawingBuffer: false,
      });
      if (gl) {
        this.gl = gl;
        this.initWebGLResources(gl);
        this.isWebGL = true;
        return;
      }
    } catch {
      this.gl = null;
    }

    // Graceful Canvas2D fallback (zero crash in headless or software environments)
    this.isWebGL = false;
    this.ctx2d = this.canvas.getContext('2d');
  }

  private initWebGLResources(gl: WebGL2RenderingContext): void {
    this.worldProg = createProgram(gl, WORLD_VERT_SRC, WORLD_FRAG_SRC);
    this.uWorldRes = gl.getUniformLocation(this.worldProg, 'uResolution');
    this.uWorldTex = gl.getUniformLocation(this.worldProg, 'uTex');
    this.uWorldTexel = gl.getUniformLocation(this.worldProg, 'uTexelSize');

    this.lightProg = createProgram(gl, LIGHT_VERT_SRC, LIGHT_FRAG_SRC);
    this.uLightRes = gl.getUniformLocation(this.lightProg, 'uResolution');
    this.uLightTex = gl.getUniformLocation(this.lightProg, 'uLightTex');

    this.postProg = createProgram(gl, POST_VERT_SRC, POST_FRAG_SRC);
    this.uPostScene = gl.getUniformLocation(this.postProg, 'uSceneTex');
    this.uPostLight = gl.getUniformLocation(this.postProg, 'uLightTex');
    this.uPostVignette = gl.getUniformLocation(this.postProg, 'uVignetteStrength');
    this.uPostBloom = gl.getUniformLocation(this.postProg, 'uWarmBloom');
    this.uPostDamage = gl.getUniformLocation(this.postProg, 'uDamageFlash');
    this.uPostPhoto = gl.getUniformLocation(this.postProg, 'uPhotosensitive');

    // Shared quad index layout
    const worldIndices = new Uint16Array(MAX_QUADS * 6);
    for (let i = 0; i < MAX_QUADS; i++) {
      const vi = i * 4;
      const ii = i * 6;
      worldIndices[ii] = vi;
      worldIndices[ii + 1] = vi + 1;
      worldIndices[ii + 2] = vi + 2;
      worldIndices[ii + 3] = vi;
      worldIndices[ii + 4] = vi + 2;
      worldIndices[ii + 5] = vi + 3;
    }

    this.worldVao = gl.createVertexArray();
    gl.bindVertexArray(this.worldVao);
    this.worldVbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.worldVbo);
    gl.bufferData(gl.ARRAY_BUFFER, this.worldVerts.byteLength, gl.DYNAMIC_DRAW);
    this.worldIbo = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.worldIbo);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, worldIndices, gl.STATIC_DRAW);

    const stride = WORLD_FLOATS_PER_VERT * 4;
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, stride, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 2, gl.FLOAT, false, stride, 8);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 4, gl.FLOAT, false, stride, 16);
    gl.enableVertexAttribArray(3);
    gl.vertexAttribPointer(3, 3, gl.FLOAT, false, stride, 32);

    // Light batch VAO
    const lightIndices = new Uint16Array(MAX_LIGHTS * 6);
    for (let i = 0; i < MAX_LIGHTS; i++) {
      const vi = i * 4;
      const ii = i * 6;
      lightIndices[ii] = vi;
      lightIndices[ii + 1] = vi + 1;
      lightIndices[ii + 2] = vi + 2;
      lightIndices[ii + 3] = vi;
      lightIndices[ii + 4] = vi + 2;
      lightIndices[ii + 5] = vi + 3;
    }

    this.lightVao = gl.createVertexArray();
    gl.bindVertexArray(this.lightVao);
    this.lightVbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.lightVbo);
    gl.bufferData(gl.ARRAY_BUFFER, this.lightVerts.byteLength, gl.DYNAMIC_DRAW);
    this.lightIbo = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.lightIbo);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, lightIndices, gl.STATIC_DRAW);

    const lStride = LIGHT_FLOATS_PER_VERT * 4;
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, lStride, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 2, gl.FLOAT, false, lStride, 8);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 4, gl.FLOAT, false, lStride, 16);

    // Empty VAO for fullscreen triangle post shader
    this.postVao = gl.createVertexArray();
    gl.bindVertexArray(null);

    // Upload pre-baked Storybook Atlas & Lightmap Stamp ONCE
    if (this.atlas.atlasCanvas) {
      this.atlasTex = this.uploadCanvasTexture(gl, this.atlas.atlasCanvas);
      this.activeTex = this.atlasTex;
      this.activeTexW = this.atlas.width;
      this.activeTexH = this.atlas.height;
    }
    if (this.atlas.lightmapCanvas) {
      this.lightStampTex = this.uploadCanvasTexture(gl, this.atlas.lightmapCanvas);
    }
  }

  private uploadCanvasTexture(
    gl: WebGL2RenderingContext,
    source: TexImageSource,
  ): WebGLTexture {
    const tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    return tex;
  }

  private rebuildFbos(gl: WebGL2RenderingContext): void {
    const deletePair = (fbo: WebGLFramebuffer | null, tex: WebGLTexture | null): void => {
      if (fbo) gl.deleteFramebuffer(fbo);
      if (tex) gl.deleteTexture(tex);
    };
    deletePair(this.sceneFbo, this.sceneTex);
    deletePair(this.lightFbo, this.lightTex);

    const makeFbo = (w: number, h: number): { fbo: WebGLFramebuffer; tex: WebGLTexture } => {
      const tex = gl.createTexture()!;
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);

      const fbo = gl.createFramebuffer()!;
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
      return { fbo, tex };
    };

    const scene = makeFbo(this.fbWidth, this.fbHeight);
    this.sceneFbo = scene.fbo;
    this.sceneTex = scene.tex;

    this.lightWidth = Math.max(2, Math.floor(this.fbWidth * 0.5));
    this.lightHeight = Math.max(2, Math.floor(this.fbHeight * 0.5));
    const light = makeFbo(this.lightWidth, this.lightHeight);
    this.lightFbo = light.fbo;
    this.lightTex = light.tex;

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  public resizeIfNeeded(): void {
    const rect = this.canvas.getBoundingClientRect();
    const cssW = Math.max(320, Math.round(rect.width || window.innerWidth || 1280));
    const cssH = Math.max(200, Math.round(rect.height || window.innerHeight || 720));
    const dpr = Math.min(2.5, Math.max(1, typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1));
    const fbW = Math.round(cssW * dpr);
    const fbH = Math.round(cssH * dpr);

    if (fbW === this.fbWidth && fbH === this.fbHeight && this.sceneFbo) {
      return;
    }

    this.cssWidth = cssW;
    this.cssHeight = cssH;
    this.dpr = dpr;
    this.fbWidth = fbW;
    this.fbHeight = fbH;
    this.canvas.width = fbW;
    this.canvas.height = fbH;

    if (this.gl) {
      this.rebuildFbos(this.gl);
    }
  }

  public getViewBounds(): { left: number; top: number; width: number; height: number } {
    return { left: this.viewLeft, top: this.viewTop, width: this.viewW, height: this.viewH };
  }

  /** Projects a world coordinate into CSS pixels for DOM overlays (e.g. Heal Ring). */
  public worldToScreen(wx: number, wy: number): { x: number; y: number } {
    const sx = ((wx - this.viewLeft) / this.viewW) * this.cssWidth;
    const sy = ((wy - this.viewTop) / this.viewH) * this.cssHeight;
    return { x: sx, y: sy };
  }

  // ==========================================================================
  // MAIN RENDER ENTRY (ZERO GC ALLOCATIONS)
  // ==========================================================================

  public render(
    state: SimState,
    prevSnapshot: SimSnapshot,
    interpAlpha: number,
    timeSec: number,
    particles: ParticlesAndDecals,
    renderSettings: RenderSettings,
  ): void {
    this.resizeIfNeeded();

    const alpha = renderSettings.classicSnap60 ? 1.0 : Math.max(0, Math.min(1, interpAlpha));
    const room: RoomDef | undefined = getRoom(state.roomId);
    const biome = getBiome(state.biomeId);
    const palette = biome?.palette ?? FALLBACK_PALETTE;

    // Camera interpolation + shake + zoom
    let camX = lerp(prevSnapshot.cameraX, state.cameraX, alpha);
    let camY = lerp(prevSnapshot.cameraY, state.cameraY, alpha);
    if (state.screenShakeTicks > 0 && state.assist.screenShake > 0) {
      const mag = state.screenShakeIntensity * state.assist.screenShake * (state.assist.photosensitiveMode ? 0.35 : 1);
      camX += Math.sin(timeSec * 89) * mag;
      camY += Math.cos(timeSec * 107) * mag * 0.7;
    }
    if (renderSettings.classicSnap60) {
      camX = Math.round(camX);
      camY = Math.round(camY);
    }

    const zoom = state.assist.cameraZoom || 1.0;
    const aspect = this.fbWidth / Math.max(1, this.fbHeight);
    this.viewH = PHYSICS.CAMERA_H / zoom;
    this.viewW = this.viewH * aspect;

    // On viewports narrower than 16:9, adapt horizontal framing so Cinder never clips at room edges
    if (room && this.viewW < PHYSICS.CAMERA_W / zoom - 8) {
      const roomW = room.cols * PHYSICS.TILE_SIZE;
      const px = lerp(prevSnapshot.playerX, state.player.x, alpha);
      const margin = Math.min(this.viewW * 0.32, 360);
      const leftEdge = camX - this.viewW * 0.5;
      const rightEdge = camX + this.viewW * 0.5;
      if (px < leftEdge + margin) {
        camX = px - margin + this.viewW * 0.5;
      } else if (px > rightEdge - margin) {
        camX = px + margin - this.viewW * 0.5;
      }
      if (roomW > this.viewW) {
        camX = Math.max(this.viewW * 0.5, Math.min(roomW - this.viewW * 0.5, camX));
      } else {
        camX = roomW * 0.5;
      }
    }

    // Locked contract (#8): state.cameraX / cameraY are viewport CENTER in world pixels
    this.viewLeft = camX - this.viewW * 0.5;
    this.viewTop = camY - this.viewH * 0.5;
    this.worldToFbScaleX = this.fbWidth / this.viewW;
    this.worldToFbScaleY = this.fbHeight / this.viewH;

    if (this.isWebGL && this.gl) {
      this.renderWebGL(this.gl, state, prevSnapshot, room, palette, alpha, timeSec, particles);
    } else if (this.ctx2d) {
      this.renderCanvas2DFallback(this.ctx2d, state, prevSnapshot, room, palette, alpha, timeSec, particles);
    }
  }

  private renderWebGL(
    gl: WebGL2RenderingContext,
    state: SimState,
    prev: SimSnapshot,
    room: RoomDef | undefined,
    palette: BiomePalette,
    alpha: number,
    timeSec: number,
    particles: ParticlesAndDecals,
  ): void {
    this.worldQuadCount = 0;
    this.lightQuadCount = 0;
    this.activeTex = this.atlasTex;
    this.activeTexW = this.atlas.width;
    this.activeTexH = this.atlas.height;

    // ------------------------------------------------------------------------
    // PASS 1: Render World Scene into Scene FBO
    // ------------------------------------------------------------------------
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.sceneFbo);
    gl.viewport(0, 0, this.fbWidth, this.fbHeight);
    const [skyR, skyG, skyB] = parseHexRgb(palette.skyTop, [0.06, 0.05, 0.11]);
    gl.clearColor(skyR, skyG, skyB, 1.0);
    gl.clear(gl.COLOR_BUFFER_BIT);

    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);

    // 1. Parallax moonlit gothic backdrop (screen-aligned quads)
    this.drawBackdrop(palette, state.biomeId, timeSec);

    // 2. Frustum-culled Room Tiles
    if (room) {
      this.drawRoomTiles(state, room, palette, timeSec);
    }

    // 3. Decals on ground/walls
    particles.renderDecals(this.rigContext);

    // 4. Articulated Rigs, Props, Pickups, Bosses, Cinder, Vessels, Projectiles
    this.rigRenderer.renderRoomEntities(this.rigContext, state, prev, room, alpha, timeSec);

    // 5. Foreground Particles & Biome Weather Motes
    particles.renderParticlesAndWeather(this.rigContext, this.rigContext, this.atlas, state.biomeId);

    // Flush remaining world quads
    this.flushWorldBatch(gl);

    // ------------------------------------------------------------------------
    // PASS 2: Render Additive Twilight Lightmap into Half-Res Light FBO
    // ------------------------------------------------------------------------
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.lightFbo);
    gl.viewport(0, 0, this.lightWidth, this.lightHeight);

    const darkness = room?.darknessLevel ?? 0.42;
    const amb = palette.ambientLight;
    // Scale ambient light smoothly with room darknessLevel while keeping crisp gothic silhouette & platform readability
    const ambScale = Math.max(0.45, 1.15 - darkness * 0.55);
    gl.clearColor(
      Math.min(0.95, Math.max(0.32, amb[0] * ambScale + 0.22)),
      Math.min(0.95, Math.max(0.33, amb[1] * ambScale + 0.23)),
      Math.min(0.98, Math.max(0.42, amb[2] * ambScale + 0.3)),
      1.0,
    );
    gl.clear(gl.COLOR_BUFFER_BIT);

    if (this.lightQuadCount > 0 && this.lightProg && this.lightStampTex) {
      gl.blendFunc(gl.ONE, gl.ONE); // Pure additive lighting
      gl.useProgram(this.lightProg);
      gl.uniform2f(this.uLightRes, this.lightWidth, this.lightHeight);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.lightStampTex);
      gl.uniform1i(this.uLightTex, 0);

      gl.bindVertexArray(this.lightVao);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.lightVbo);
      gl.bufferSubData(
        gl.ARRAY_BUFFER,
        0,
        this.lightVerts.subarray(0, this.lightQuadCount * LIGHT_FLOATS_PER_QUAD),
      );
      gl.drawElements(gl.TRIANGLES, this.lightQuadCount * 6, gl.UNSIGNED_SHORT, 0);
    }

    // ------------------------------------------------------------------------
    // PASS 3: Composite Scene + Lightmap + Candlelight Bloom + sh_fov Vignette
    // ------------------------------------------------------------------------
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.fbWidth, this.fbHeight);
    gl.disable(gl.BLEND);

    gl.useProgram(this.postProg);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.sceneTex);
    gl.uniform1i(this.uPostScene, 0);

    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.lightTex);
    gl.uniform1i(this.uPostLight, 1);

    const dmgPulse = state.player.hurtInvulnTicks > 34 ? (state.player.hurtInvulnTicks - 34) / 14 : 0;
    gl.uniform1f(this.uPostVignette, 0.36 + darkness * 0.24);
    gl.uniform1f(this.uPostBloom, state.assist.photosensitiveMode ? 0.35 : 1.0);
    gl.uniform1f(this.uPostDamage, dmgPulse);
    gl.uniform1f(this.uPostPhoto, state.assist.photosensitiveMode ? 1.0 : 0.0);

    gl.bindVertexArray(this.postVao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindVertexArray(null);
  }

  // ==========================================================================
  // BACKDROP PARALLAX & FRUSTUM-CULLED ROOM TILES
  // ==========================================================================

  private drawBackdrop(palette: BiomePalette, biomeId: BiomeId, timeSec: number): void {
    const [topR, topG, topB] = parseHexRgb(palette.skyTop, [0.06, 0.06, 0.12]);
    const [botR, botG, botB] = parseHexRgb(palette.skyBottom, [0.16, 0.14, 0.24]);
    const [farR, farG, farB] = parseHexRgb(palette.farLayer, [0.12, 0.11, 0.19]);
    const [midR, midG, midB] = parseHexRgb(palette.midLayer, [0.18, 0.17, 0.27]);
    const [fogR, fogG, fogB] = parseHexRgb(palette.fogColor, [0.28, 0.25, 0.38]);
    const [accR, accG, accB] = parseHexRgb(palette.accentGlow, [0.95, 0.72, 0.34]);

    // Vertical storybook sky gradient (10 smooth horizontal strips — lifted for clear gothic silhouettes)
    const strips = 10;
    const stripH = this.fbHeight / strips + 2;
    for (let i = 0; i < strips; i++) {
      const t = i / (strips - 1);
      this.pushScreenQuad(
        'solid_white',
        this.fbWidth * 0.5,
        (i + 0.5) * (this.fbHeight / strips),
        this.fbWidth + 4,
        stripH,
        0,
        Math.min(1, lerp(topR, botR, t) * 1.45 + 0.05),
        Math.min(1, lerp(topG, botG, t) * 1.45 + 0.06),
        Math.min(1, lerp(topB, botB, t) * 1.48 + 0.09),
        1.0,
      );
    }

    // Per-biome signature celestial bodies & sky accents
    const moonX = this.fbWidth * 0.74 - ((this.viewLeft * 0.025) % (this.fbWidth * 0.3));
    const moonY = this.fbHeight * 0.22;
    const moonR = Math.min(this.fbWidth, this.fbHeight) * 0.18;

    if (biomeId === 'AE') {
      // Starwatch Spire: twinkling starfield + giant pale luminous crescent moon
      for (let s = 0; s < 18; s++) {
        const sx = ((s * 211 + 97) % 1000) * 0.001 * this.fbWidth;
        const sy = ((s * 137 + 43) % 520) * 0.001 * this.fbHeight;
        const tw = 0.25 + 0.65 * Math.pow(0.5 + 0.5 * Math.sin(timeSec * (1.8 + (s % 4) * 0.6) + s), 2);
        const sz = (3 + (s % 3) * 2) * this.dpr;
        this.pushScreenQuad('soft_circle', sx, sy, sz * 2.2, sz * 2.2, 0, 0.82, 0.94, 1.0, tw);
      }
      const bigR = moonR * 1.55;
      this.pushScreenQuad('soft_circle', moonX, moonY, bigR * 3.4, bigR * 3.4, 0, 0.62, 0.86, 1.0, 0.28);
      this.pushScreenQuad('soft_circle', moonX, moonY, bigR * 1.35, bigR * 1.35, 0, 0.92, 0.97, 1.0, 0.92);
      // Occulting sky-colored disc carves a crisp storybook crescent
      const skyMixR = Math.min(1, lerp(topR, botR, 0.22) * 1.45 + 0.05);
      const skyMixG = Math.min(1, lerp(topG, botG, 0.22) * 1.45 + 0.06);
      const skyMixB = Math.min(1, lerp(topB, botB, 0.22) * 1.48 + 0.09);
      this.pushScreenQuad('soft_circle', moonX + bigR * 0.36, moonY - bigR * 0.14, bigR * 1.15, bigR * 1.15, 0, skyMixR, skyMixG, skyMixB, 0.95);
    } else if (biomeId === 'AC_AQ') {
      // Empress's Spire: ominous crimson eclipse moon with blazing corona
      const eR = moonR * 1.35;
      const pulse = 1 + Math.sin(timeSec * 2.4) * 0.06;
      this.pushScreenQuad('soft_circle', moonX, moonY, eR * 3.8 * pulse, eR * 3.8 * pulse, 0, 0.96, 0.2, 0.3, 0.34);
      this.pushScreenQuad('soft_circle', moonX, moonY, eR * 1.48 * pulse, eR * 1.48 * pulse, 0, 1.0, 0.42, 0.36, 0.92);
      this.pushScreenQuad('soft_circle', moonX, moonY, eR * 1.12, eR * 1.12, 0, 0.08, 0.02, 0.06, 0.98);
    } else if (biomeId === 'AK') {
      // Amber Woods: oversized warm golden harvest moon low above the boughs
      const hR = moonR * 1.48;
      const hY = this.fbHeight * 0.28;
      this.pushScreenQuad('soft_circle', moonX, hY, hR * 3.6, hR * 3.6, 0, 1.0, 0.62, 0.24, 0.3);
      this.pushScreenQuad('soft_circle', moonX, hY, hR * 1.35, hR * 1.35, 0, 1.0, 0.84, 0.48, 0.9);
    } else if (biomeId === 'r_Well' || biomeId === 'AP' || biomeId === 'AT') {
      // Subterranean vaults: diffused distant shaft/oculus glow high above
      this.pushScreenQuad('soft_circle', moonX, this.fbHeight * 0.14, moonR * 3.2, moonR * 2.1, 0, accR, accG, accB, 0.18);
      this.pushScreenQuad('par_mist', moonX, this.fbHeight * 0.32, moonR * 2.2, this.fbHeight * 0.52, 0, fogR, fogG, fogB, 0.22);
    } else {
      // Pale fairy-tale moon & soft moonlight halo in upper sky
      this.pushScreenQuad('soft_circle', moonX, moonY, moonR * 3.4, moonR * 3.4, 0, accR, accG, accB, 0.24);
      this.pushScreenQuad('soft_circle', moonX, moonY, moonR * 1.2, moonR * 1.2, 0, 0.98, 0.95, 0.86, 0.85);
    }

    // Far parallax ridge hills (0.14x)
    const hillW = this.fbWidth * 0.55;
    const hillH = this.fbHeight * 0.44;
    const hillOff = (((this.viewLeft * 0.14) % hillW) + hillW) % hillW;
    for (let x = -hillOff - hillW * 0.5; x < this.fbWidth + hillW; x += hillW * 0.92) {
      this.pushScreenQuad('par_hill', x, this.fbHeight - hillH * 0.45, hillW, hillH, 0, farR, farG, farB, 0.95);
    }

    // Distant crooked cathedral spires & gnarled dead trees (0.22x)
    const spireSpan = this.fbWidth * 0.34;
    const spireH = this.fbHeight * 0.68;
    const spireOff = (((this.viewLeft * 0.22) % spireSpan) + spireSpan) % spireSpan;
    for (let x = -spireOff; x < this.fbWidth + spireSpan; x += spireSpan) {
      this.pushScreenQuad('par_spire', x, this.fbHeight - spireH * 0.44, spireSpan * 0.72, spireH, 0, farR * 1.12, farG * 1.12, farB * 1.15, 0.88);
    }

    // Drifting twilight mist band (0.30x + gentle wind drift)
    const mistSpan = this.fbWidth * 0.65;
    const mistOff = (((this.viewLeft * 0.3 + timeSec * 28) % mistSpan) + mistSpan) % mistSpan;
    const mistAlpha = biomeId === 'AB' ? 0.5 : biomeId === 'AG' ? 0.48 : 0.42;
    for (let x = -mistOff; x < this.fbWidth + mistSpan; x += mistSpan * 0.75) {
      this.pushScreenQuad('par_mist', x, this.fbHeight * 0.72, mistSpan, this.fbHeight * 0.36, 0, fogR, fogG, fogB, mistAlpha);
    }

    // Midground dark silhouetted arches/woods (0.42x)
    const midSpan = this.fbWidth * 0.48;
    const midH = this.fbHeight * 0.54;
    const midOff = (((this.viewLeft * 0.42) % midSpan) + midSpan) % midSpan;
    for (let x = -midOff; x < this.fbWidth + midSpan; x += midSpan) {
      this.pushScreenQuad('par_spire', x, this.fbHeight - midH * 0.35, midSpan * 0.62, midH, 0, midR, midG, midB, 0.72);
    }

    // Subtle biome-specific lower horizon shimmer/reflection accents
    if (biomeId === 'AD') {
      // Lantern Docks: shimmering harbor water reflection tint & gentle moonlight ripples
      this.pushScreenQuad('solid_white', this.fbWidth * 0.5, this.fbHeight * 0.89, this.fbWidth + 4, this.fbHeight * 0.24, 0, 0.12, 0.28, 0.42, 0.32);
      for (let r = 0; r < 5; r++) {
        const ry = this.fbHeight * (0.81 + r * 0.036);
        const rw = (110 + r * 36) * this.dpr * (0.88 + Math.sin(timeSec * 2.2 + r) * 0.14);
        const rx = moonX + Math.sin(timeSec * 1.7 + r * 1.4) * 26 * this.dpr;
        this.pushScreenQuad('soft_circle', rx, ry, rw, 9 * this.dpr, 0, 0.96, 0.84, 0.54, 0.22 - r * 0.025);
      }
    } else if (biomeId === 'AB') {
      // Whispering Bog: subtle bioluminescent green fen glow along water mist
      this.pushScreenQuad('par_mist', this.fbWidth * 0.5, this.fbHeight * 0.88, this.fbWidth * 1.1, this.fbHeight * 0.26, 0, 0.42, 0.88, 0.48, 0.16);
    } else if (biomeId === 'AG') {
      // Ashen Valley: warm cinder horizon haze
      this.pushScreenQuad('par_mist', this.fbWidth * 0.5, this.fbHeight * 0.88, this.fbWidth * 1.1, this.fbHeight * 0.24, 0, 0.94, 0.46, 0.22, 0.14);
    }
  }

  private drawRoomTiles(state: SimState, room: RoomDef, palette: BiomePalette, timeSec: number): void {
    const ts = PHYSICS.TILE_SIZE;
    const col0 = Math.max(0, Math.floor(this.viewLeft / ts) - 1);
    const col1 = Math.min(room.cols - 1, Math.ceil((this.viewLeft + this.viewW) / ts) + 1);
    const row0 = Math.max(0, Math.floor(this.viewTop / ts) - 1);
    const row1 = Math.min(room.rows - 1, Math.ceil((this.viewTop + this.viewH) / ts) + 1);

    const [fillR, fillG, fillB] = parseHexRgb(palette.tileFill, [0.5, 0.48, 0.55]);
    const [hiR, hiG, hiB] = parseHexRgb(palette.tileHighlight, [0.78, 0.75, 0.7]);
    // Lift tile tint slightly so gouache details read crisply under lighting
    const tr = Math.min(1, fillR * 0.82 + hiR * 0.42 + 0.16);
    const tg = Math.min(1, fillG * 0.82 + hiG * 0.42 + 0.16);
    const tb = Math.min(1, fillB * 0.82 + hiB * 0.42 + 0.16);

    const revealSecrets = state.player.equippedTrinkets.includes('watchers_lens');
    const bossLocked = Boolean(state.boss && state.boss.active && !state.boss.defeated);
    const goldenUnlocked = state.progression.goldenFeathers >= 7 || state.progression.goldenKeyOwned;

    for (let row = row0; row <= row1; row++) {
      const rowOffset = row * room.cols;
      const wy = row * ts + ts * 0.5;
      for (let col = col0; col <= col1; col++) {
        const tile = room.tiles[rowOffset + col];
        if (tile === TILE.EMPTY) continue;

        const wx = col * ts + ts * 0.5;
        switch (tile) {
          case TILE.SOLID: {
            const v = ((col * 73 + row * 151) >>> 0) & 3;
            const key: AtlasRegionKey =
              v === 0 ? 'tile_solid_0' : v === 1 ? 'tile_solid_1' : v === 2 ? 'tile_solid_2' : 'tile_solid_3';
            this.drawWorldQuad(key, wx, wy, ts + 2, ts + 2, 0, tr, tg, tb, 1.0);

            // Neighbor-aware organic storybook contour edges & mossy surface rim ONLY on exposed faces
            const topSolid = row > 0 && room.tiles[(row - 1) * room.cols + col] === TILE.SOLID;
            const botSolid = row < room.rows - 1 && room.tiles[(row + 1) * room.cols + col] === TILE.SOLID;
            const leftSolid = col > 0 && room.tiles[rowOffset + col - 1] === TILE.SOLID;
            const rightSolid = col < room.cols - 1 && room.tiles[rowOffset + col + 1] === TILE.SOLID;

            if (!topSolid) {
              // Lush biome-tinted mossy surface cap + crisp inked top edge
              this.drawWorldQuad('solid_white', wx, wy - ts * 0.5 + 11, ts + 2, 22, 0, hiR * 0.92, hiG * 0.98, hiB * 0.82, 0.85);
              this.drawWorldQuad('solid_white', wx, wy - ts * 0.5 + 2, ts + 2, 6, 0, 0.08, 0.06, 0.11, 0.96);
            }
            if (!botSolid) {
              this.drawWorldQuad('solid_white', wx, wy + ts * 0.5 - 3, ts + 2, 7, 0, 0.06, 0.05, 0.09, 0.92);
            }
            if (!leftSolid) {
              this.drawWorldQuad('solid_white', wx - ts * 0.5 + 3, wy, 7, ts + 2, 0, 0.07, 0.05, 0.1, 0.92);
            }
            if (!rightSolid) {
              this.drawWorldQuad('solid_white', wx + ts * 0.5 - 3, wy, 7, ts + 2, 0, 0.07, 0.05, 0.1, 0.92);
            }
            break;
          }
          case TILE.ONEWAY:
            this.drawWorldQuad('tile_oneway', wx, wy, ts + 2, ts, 0, Math.min(1, tr * 1.24 + 0.1), Math.min(1, tg * 1.24 + 0.1), Math.min(1, tb * 1.24 + 0.1), 1.0);
            this.drawWorldQuad('solid_white', wx, wy - ts * 0.5 + 6, ts - 6, 5, 0, 0.92, 0.88, 0.78, 0.42);
            break;
          case TILE.SPIKE:
            this.drawWorldQuad('tile_spike', wx, wy, ts, ts, 0, 0.95, 0.88, 0.92, 1.0);
            break;
          case TILE.NET:
            this.drawWorldQuad('tile_net', wx, wy, ts, ts, 0, 0.92, 0.88, 0.8, 0.92);
            break;
          case TILE.BREAKABLE: {
            const wallKey = `${room.id}:${col},${row}`;
            if (state.progression.brokenWalls.includes(wallKey)) continue;
            const pulse = 0.92 + Math.sin(timeSec * 4.5 + col) * 0.08;
            this.drawWorldQuad('tile_breakable', wx, wy, ts + 2, ts + 2, 0, tr * 1.1 * pulse, tg * 0.98 * pulse, tb * 0.9, 1.0);
            this.pushWorldLight(wx, wy, 200, 1.0, 0.62, 0.24, 0.4);
            break;
          }
          case TILE.WATER: {
            const shimmer = 0.88 + Math.sin(timeSec * 3.5 + col * 0.9) * 0.12;
            this.drawWorldQuad('tile_water', wx, wy + Math.sin(timeSec * 2.5 + col) * 3, ts + 2, ts + 2, 0, shimmer, shimmer, 1.0, 0.88);
            break;
          }
          case TILE.WIND_UP: {
            const driftY = ((timeSec * 120 + col * 47) % 44) - 22;
            this.drawWorldQuad('tile_wind_up', wx, wy - driftY * 0.35, ts, ts, 0, 0.84, 0.98, 0.96, 0.68);
            break;
          }
          case TILE.CRUMBLE: {
            // Check live crumble state
            let cState: 'solid' | 'shaking' | 'broken' = 'solid';
            for (let k = 0; k < state.crumbleTiles.length; k++) {
              const ct = state.crumbleTiles[k];
              if (ct.col === col && ct.row === row) {
                cState = ct.state;
                break;
              }
            }
            if (cState === 'broken') continue;
            const shakeX = cState === 'shaking' ? Math.sin(timeSec * 65 + col) * 7 : 0;
            this.drawWorldQuad('tile_crumble', wx + shakeX, wy, ts, ts, 0, tr * 1.12, tg * 1.04, tb * 0.92, 1.0);
            break;
          }
          case TILE.GOLDEN_GATE:
            if (goldenUnlocked) {
              this.drawWorldQuad('tile_golden_gate', wx, wy, ts, ts, 0, 1.0, 0.9, 0.55, 0.25);
            } else {
              this.drawWorldQuad('tile_golden_gate', wx, wy, ts, ts, 0, 1.0, 0.95, 0.85, 1.0);
              this.pushWorldLight(wx, wy, 240, 1.0, 0.84, 0.42, 0.55);
            }
            break;
          case TILE.SECRET_WALL:
            this.drawWorldQuad(
              revealSecrets ? 'tile_secret_wall' : 'tile_solid_2',
              wx,
              wy,
              ts + 2,
              ts + 2,
              0,
              revealSecrets ? 0.82 : tr,
              revealSecrets ? 0.92 : tg,
              revealSecrets ? 1.0 : tb,
              revealSecrets ? 0.62 : 0.98,
            );
            break;
          case TILE.BOUNCE_PAD: {
            const glow = 0.9 + Math.sin(timeSec * 5 + col) * 0.1;
            this.drawWorldQuad('tile_bounce_pad', wx, wy, ts, ts, 0, glow, glow, glow, 1.0);
            this.pushWorldLight(wx, wy - 20, 220, 1.0, 0.72, 0.3, 0.65);
            break;
          }
          case TILE.BOSS_GATE:
            if (bossLocked) {
              this.drawWorldQuad('tile_boss_gate', wx, wy, ts, ts, 0, 1, 0.92, 0.92, 1.0);
            }
            break;
          default:
            break;
        }
      }
    }
  }

  // ==========================================================================
  // BATCH SUBMISSION & CUSTOM PACK TEXTURE BINDING
  // ==========================================================================

  private drawWorldQuad(
    regionKey: AtlasRegionKey,
    wx: number,
    wy: number,
    ww: number,
    wh: number,
    rotRad: number,
    r: number,
    g: number,
    b: number,
    a: number,
    flash = 0,
    outline = 0,
    outlineStyle = 0,
  ): void {
    const sx = (wx - this.viewLeft) * this.worldToFbScaleX;
    const sy = (wy - this.viewTop) * this.worldToFbScaleY;
    const sw = ww * this.worldToFbScaleX;
    const sh = wh * this.worldToFbScaleY;

    // Frustum cull offscreen quads cheaply
    const maxR = Math.max(Math.abs(sw), Math.abs(sh));
    if (sx + maxR < 0 || sx - maxR > this.fbWidth || sy + maxR < 0 || sy - maxR > this.fbHeight) {
      return;
    }

    if (this.isWebGL && this.gl) {
      this.ensureTexture(this.gl, this.atlasTex, this.atlas.width, this.atlas.height);
      const reg = this.atlas.getRegion(regionKey);
      this.pushRawQuad(sx, sy, sw, sh, rotRad, reg.u0, reg.v0, reg.u1, reg.v1, r, g, b, a, flash, outline, outlineStyle);
    } else if (this.ctx2d) {
      this.drawCanvas2DRegion(this.ctx2d, regionKey, sx, sy, sw, sh, rotRad, r, g, b, a, flash);
    }
  }

  private pushScreenQuad(
    regionKey: AtlasRegionKey,
    sx: number,
    sy: number,
    sw: number,
    sh: number,
    rotRad: number,
    r: number,
    g: number,
    b: number,
    a: number,
  ): void {
    if (this.isWebGL && this.gl) {
      this.ensureTexture(this.gl, this.atlasTex, this.atlas.width, this.atlas.height);
      const reg = this.atlas.getRegion(regionKey);
      this.pushRawQuad(sx, sy, sw, sh, rotRad, reg.u0, reg.v0, reg.u1, reg.v1, r, g, b, a, 0, 0, 0);
    } else if (this.ctx2d) {
      this.drawCanvas2DRegion(this.ctx2d, regionKey, sx, sy, sw, sh, rotRad, r, g, b, a, 0);
    }
  }

  private tryDrawCustomSprite(
    logicalKey: string,
    wx: number,
    wy: number,
    ww: number,
    wh: number,
    rotRad: number,
    flipX: boolean,
    r: number,
    g: number,
    b: number,
    a: number,
    flash = 0,
  ): boolean {
    if (this.registry.getEffectiveAssetMode() !== 'CUSTOM_PACK') return false;
    const resolved = this.registry.getSpriteForKey(logicalKey);
    if (!resolved || resolved.source !== 'CUSTOM_PACK') return false;

    const sx = (wx - this.viewLeft) * this.worldToFbScaleX;
    const sy = (wy - this.viewTop) * this.worldToFbScaleY;
    const sw = (flipX ? -ww : ww) * this.worldToFbScaleX;
    const sh = wh * this.worldToFbScaleY;

    if (this.isWebGL && this.gl) {
      const glTex = this.getOrUploadCustomTexture(this.gl, resolved.texture);
      if (!glTex) return false;
      this.ensureTexture(this.gl, glTex.tex, glTex.w, glTex.h);
      const rect = resolved.rect;
      const u0 = rect ? rect.x / glTex.w : 0;
      const v0 = rect ? rect.y / glTex.h : 0;
      const u1 = rect ? (rect.x + rect.w) / glTex.w : 1;
      const v1 = rect ? (rect.y + rect.h) / glTex.h : 1;
      this.pushRawQuad(sx, sy, sw, sh, rotRad, u0, v0, u1, v1, r, g, b, a, flash, 0, 0);
      return true;
    }

    if (this.ctx2d && this.isDrawableImage(resolved.texture)) {
      const c = this.ctx2d;
      const rect = resolved.rect;
      c.save();
      c.translate(sx, sy);
      if (rotRad !== 0) c.rotate(rotRad);
      c.globalAlpha = a;
      if (flipX) c.scale(-1, 1);
      const drawW = Math.abs(sw);
      const drawH = Math.abs(sh);
      if (rect) {
        c.drawImage(resolved.texture, rect.x, rect.y, rect.w, rect.h, -drawW * 0.5, -drawH * 0.5, drawW, drawH);
      } else {
        c.drawImage(resolved.texture, -drawW * 0.5, -drawH * 0.5, drawW, drawH);
      }
      c.restore();
      return true;
    }

    return false;
  }

  private isDrawableImage(tex: AssetTexture): tex is HTMLImageElement | HTMLCanvasElement | ImageBitmap {
    return (
      (typeof HTMLImageElement !== 'undefined' && tex instanceof HTMLImageElement) ||
      (typeof HTMLCanvasElement !== 'undefined' && tex instanceof HTMLCanvasElement) ||
      (typeof ImageBitmap !== 'undefined' && tex instanceof ImageBitmap)
    );
  }

  private getOrUploadCustomTexture(
    gl: WebGL2RenderingContext,
    tex: AssetTexture,
  ): { tex: WebGLTexture; w: number; h: number } | null {
    if (!this.isDrawableImage(tex)) return null;
    const cached = this.customGlTextures.get(tex);
    if (cached) return cached;
    const w = tex.width || 1;
    const h = tex.height || 1;
    if (w <= 0 || h <= 0) return null;
    const glTex = this.uploadCanvasTexture(gl, tex);
    const entry = { tex: glTex, w, h };
    this.customGlTextures.set(tex, entry);
    return entry;
  }

  private ensureTexture(gl: WebGL2RenderingContext, tex: WebGLTexture | null, w: number, h: number): void {
    if (tex === this.activeTex) return;
    if (this.worldQuadCount > 0) {
      this.flushWorldBatch(gl);
    }
    this.activeTex = tex;
    this.activeTexW = w;
    this.activeTexH = h;
  }

  private pushRawQuad(
    cx: number,
    cy: number,
    w: number,
    h: number,
    rotRad: number,
    u0: number,
    v0: number,
    u1: number,
    v1: number,
    r: number,
    g: number,
    b: number,
    a: number,
    flash: number,
    outline: number,
    outlineStyle: number,
  ): void {
    if (this.worldQuadCount >= MAX_QUADS && this.gl) {
      this.flushWorldBatch(this.gl);
    }
    const hw = w * 0.5;
    const hh = h * 0.5;
    let x0: number, y0: number, x1: number, y1: number, x2: number, y2: number, x3: number, y3: number;

    if (rotRad === 0) {
      x0 = cx - hw; y0 = cy - hh;
      x1 = cx + hw; y1 = cy - hh;
      x2 = cx + hw; y2 = cy + hh;
      x3 = cx - hw; y3 = cy + hh;
    } else {
      const cos = Math.cos(rotRad);
      const sin = Math.sin(rotRad);
      const dxX = hw * cos;
      const dxY = hw * sin;
      const dyX = -hh * sin;
      const dyY = hh * cos;
      x0 = cx - dxX - dyX; y0 = cy - dxY - dyY;
      x1 = cx + dxX - dyX; y1 = cy + dxY - dyY;
      x2 = cx + dxX + dyX; y2 = cy + dxY + dyY;
      x3 = cx - dxX + dyX; y3 = cy - dxY + dyY;
    }

    const buf = this.worldVerts;
    let o = this.worldQuadCount * WORLD_FLOATS_PER_QUAD;

    // Vertex 0 (top-left)
    buf[o++] = x0; buf[o++] = y0; buf[o++] = u0; buf[o++] = v0;
    buf[o++] = r;  buf[o++] = g;  buf[o++] = b;  buf[o++] = a;
    buf[o++] = flash; buf[o++] = outline; buf[o++] = outlineStyle;

    // Vertex 1 (top-right)
    buf[o++] = x1; buf[o++] = y1; buf[o++] = u1; buf[o++] = v0;
    buf[o++] = r;  buf[o++] = g;  buf[o++] = b;  buf[o++] = a;
    buf[o++] = flash; buf[o++] = outline; buf[o++] = outlineStyle;

    // Vertex 2 (bottom-right)
    buf[o++] = x2; buf[o++] = y2; buf[o++] = u1; buf[o++] = v1;
    buf[o++] = r;  buf[o++] = g;  buf[o++] = b;  buf[o++] = a;
    buf[o++] = flash; buf[o++] = outline; buf[o++] = outlineStyle;

    // Vertex 3 (bottom-left)
    buf[o++] = x3; buf[o++] = y3; buf[o++] = u0; buf[o++] = v1;
    buf[o++] = r;  buf[o++] = g;  buf[o++] = b;  buf[o++] = a;
    buf[o++] = flash; buf[o++] = outline; buf[o++] = outlineStyle;

    this.worldQuadCount++;
  }

  private flushWorldBatch(gl: WebGL2RenderingContext): void {
    if (this.worldQuadCount === 0 || !this.worldProg || !this.activeTex) return;
    gl.useProgram(this.worldProg);
    gl.uniform2f(this.uWorldRes, this.fbWidth, this.fbHeight);
    gl.uniform2f(this.uWorldTexel, 1 / this.activeTexW, 1 / this.activeTexH);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.activeTex);
    gl.uniform1i(this.uWorldTex, 0);

    gl.bindVertexArray(this.worldVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.worldVbo);
    gl.bufferSubData(
      gl.ARRAY_BUFFER,
      0,
      this.worldVerts.subarray(0, this.worldQuadCount * WORLD_FLOATS_PER_QUAD),
    );
    gl.drawElements(gl.TRIANGLES, this.worldQuadCount * 6, gl.UNSIGNED_SHORT, 0);
    this.worldQuadCount = 0;
  }

  private pushWorldLight(
    wx: number,
    wy: number,
    radiusWorld: number,
    r: number,
    g: number,
    b: number,
    intensity: number,
  ): void {
    if (this.lightQuadCount >= MAX_LIGHTS) return;
    const lx = ((wx - this.viewLeft) / this.viewW) * this.lightWidth;
    const ly = ((wy - this.viewTop) / this.viewH) * this.lightHeight;
    const lr = (radiusWorld / this.viewW) * this.lightWidth;

    if (lx + lr < 0 || lx - lr > this.lightWidth || ly + lr < 0 || ly - lr > this.lightHeight) {
      return;
    }

    const buf = this.lightVerts;
    let o = this.lightQuadCount * LIGHT_FLOATS_PER_QUAD;

    const x0 = lx - lr;
    const y0 = ly - lr;
    const x1 = lx + lr;
    const y1 = ly + lr;

    buf[o++] = x0; buf[o++] = y0; buf[o++] = 0; buf[o++] = 0;
    buf[o++] = r;  buf[o++] = g;  buf[o++] = b; buf[o++] = intensity;

    buf[o++] = x1; buf[o++] = y0; buf[o++] = 1; buf[o++] = 0;
    buf[o++] = r;  buf[o++] = g;  buf[o++] = b; buf[o++] = intensity;

    buf[o++] = x1; buf[o++] = y1; buf[o++] = 1; buf[o++] = 1;
    buf[o++] = r;  buf[o++] = g;  buf[o++] = b; buf[o++] = intensity;

    buf[o++] = x0; buf[o++] = y1; buf[o++] = 0; buf[o++] = 1;
    buf[o++] = r;  buf[o++] = g;  buf[o++] = b; buf[o++] = intensity;

    this.lightQuadCount++;
  }

  // ==========================================================================
  // BULLETPROOF CANVAS2D FALLBACK (ZERO-CRASH HEADLESS PATH)
  // ==========================================================================

  private renderCanvas2DFallback(
    c: CanvasRenderingContext2D,
    state: SimState,
    prev: SimSnapshot,
    room: RoomDef | undefined,
    palette: BiomePalette,
    alpha: number,
    timeSec: number,
    particles: ParticlesAndDecals,
  ): void {
    this.lightQuadCount = 0;
    c.save();
    c.fillStyle = palette.skyTop;
    c.fillRect(0, 0, this.fbWidth, this.fbHeight);

    this.drawBackdrop(palette, state.biomeId, timeSec);
    if (room) {
      this.drawRoomTiles(state, room, palette, timeSec);
    }
    particles.renderDecals(this.rigContext);
    this.rigRenderer.renderRoomEntities(this.rigContext, state, prev, room, alpha, timeSec);
    particles.renderParticlesAndWeather(this.rigContext, this.rigContext, this.atlas, state.biomeId);

    // Subtle twilight darkness veil + warm stamp overlay (uses pre-baked lightmapCanvas, zero createRadialGradient!)
    const dark = (room?.darknessLevel ?? 0.42) * 0.42;
    c.fillStyle = `rgba(10, 9, 18, ${dark.toFixed(2)})`;
    c.fillRect(0, 0, this.fbWidth, this.fbHeight);

    if (this.atlas.lightmapCanvas && this.lightQuadCount > 0) {
      c.globalCompositeOperation = 'lighter';
      for (let i = 0; i < this.lightQuadCount; i++) {
        const o = i * LIGHT_FLOATS_PER_QUAD;
        const x0 = this.lightVerts[o] * (this.fbWidth / this.lightWidth);
        const y0 = this.lightVerts[o + 1] * (this.fbHeight / this.lightHeight);
        const x1 = this.lightVerts[o + 16] * (this.fbWidth / this.lightWidth);
        const y1 = this.lightVerts[o + 17] * (this.fbHeight / this.lightHeight);
        const intensity = this.lightVerts[o + 7];
        c.globalAlpha = Math.min(0.42, intensity * 0.32);
        c.drawImage(this.atlas.lightmapCanvas, x0, y0, x1 - x0, y1 - y0);
      }
      c.globalCompositeOperation = 'source-over';
    }
    c.restore();
  }

  private drawCanvas2DRegion(
    c: CanvasRenderingContext2D,
    regionKey: AtlasRegionKey,
    sx: number,
    sy: number,
    sw: number,
    sh: number,
    rotRad: number,
    r: number,
    g: number,
    b: number,
    a: number,
    flash: number,
  ): void {
    const atlasCanvas = this.atlas.atlasCanvas;
    if (!atlasCanvas) return;
    const reg = this.atlas.getRegion(regionKey);

    c.save();
    c.translate(sx, sy);
    if (rotRad !== 0) c.rotate(rotRad);
    c.globalAlpha = Math.max(0, Math.min(1, a));

    if (regionKey === 'solid_white') {
      const cr = Math.round((flash > 0.5 ? 1 : r) * 255);
      const cg = Math.round((flash > 0.5 ? 0.96 : g) * 255);
      const cb = Math.round((flash > 0.5 ? 0.88 : b) * 255);
      c.fillStyle = `rgb(${cr},${cg},${cb})`;
      c.fillRect(-sw * 0.5, -sh * 0.5, sw, sh);
    } else {
      const flipX = sw < 0 ? -1 : 1;
      const flipY = sh < 0 ? -1 : 1;
      if (flipX < 0 || flipY < 0) c.scale(flipX, flipY);
      const aw = Math.abs(sw);
      const ah = Math.abs(sh);
      c.drawImage(atlasCanvas, reg.x, reg.y, reg.w, reg.h, -aw * 0.5, -ah * 0.5, aw, ah);
    }
    c.restore();
  }

  public getDpr(): number {
    return this.dpr;
  }

  public dispose(): void {
    const gl = this.gl;
    if (!gl) return;
    if (this.worldProg) gl.deleteProgram(this.worldProg);
    if (this.lightProg) gl.deleteProgram(this.lightProg);
    if (this.postProg) gl.deleteProgram(this.postProg);
    if (this.worldVao) gl.deleteVertexArray(this.worldVao);
    if (this.worldVbo) gl.deleteBuffer(this.worldVbo);
    if (this.worldIbo) gl.deleteBuffer(this.worldIbo);
    if (this.lightVao) gl.deleteVertexArray(this.lightVao);
    if (this.lightVbo) gl.deleteBuffer(this.lightVbo);
    if (this.lightIbo) gl.deleteBuffer(this.lightIbo);
    if (this.postVao) gl.deleteVertexArray(this.postVao);
    if (this.atlasTex) gl.deleteTexture(this.atlasTex);
    if (this.lightStampTex) gl.deleteTexture(this.lightStampTex);
    if (this.sceneFbo) gl.deleteFramebuffer(this.sceneFbo);
    if (this.sceneTex) gl.deleteTexture(this.sceneTex);
    if (this.lightFbo) gl.deleteFramebuffer(this.lightFbo);
    if (this.lightTex) gl.deleteTexture(this.lightTex);
  }
}
