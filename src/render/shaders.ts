/**
 * Krunked Dweller — GLSL ES 3.00 Storybook Shaders
 *
 * 1. World Sprite Batch Shader:
 *    Linear sampling, per-quad RGBA tint, crisp sh_flash hit-flash,
 *    and sh_outline dark ink / golden / crimson rim highlight.
 * 2. Additive Lightmap Stamp Shader:
 *    Renders warm volumetric radial lights into the offscreen twilight lightmap FBO.
 * 3. Storybook Post / Vignette Composite Shader:
 *    Multiplies world scene by twilight lightmap, lifts over-bright candlelight bloom,
 *    and applies subtle sh_fov gothic storybook vignette.
 */

export const WORLD_VERT_SRC = `#version 300 es
precision highp float;

layout(location = 0) in vec2 aPos;
layout(location = 1) in vec2 aUv;
layout(location = 2) in vec4 aColor;
layout(location = 3) in vec3 aEffects; // x: flash, y: outline, z: outlineStyle

uniform vec2 uResolution;

out vec2 vUv;
out vec4 vColor;
out vec3 vEffects;

void main() {
  vec2 clip = (aPos / uResolution) * 2.0 - 1.0;
  gl_Position = vec4(clip.x, -clip.y, 0.0, 1.0);
  vUv = aUv;
  vColor = aColor;
  vEffects = aEffects;
}
`;

export const WORLD_FRAG_SRC = `#version 300 es
precision highp float;

in vec2 vUv;
in vec4 vColor;
in vec3 vEffects;

uniform sampler2D uTex;
uniform vec2 uTexelSize;

out vec4 outColor;

void main() {
  vec4 sampled = texture(uTex, vUv);
  float alpha = sampled.a * vColor.a;

  // Optional crisp 4-neighbor rim outline (sh_outline)
  if (vEffects.y > 0.01 && sampled.a < 0.5) {
    float stepPx = 1.75;
    float nA = max(
      max(texture(uTex, vUv + vec2(uTexelSize.x * stepPx, 0.0)).a,
          texture(uTex, vUv - vec2(uTexelSize.x * stepPx, 0.0)).a),
      max(texture(uTex, vUv + vec2(0.0, uTexelSize.y * stepPx)).a,
          texture(uTex, vUv - vec2(0.0, uTexelSize.y * stepPx)).a)
    );
    if (nA > 0.45) {
      vec3 rimCol = vec3(0.05, 0.04, 0.08);
      if (vEffects.z > 1.5) {
        rimCol = vec3(0.98, 0.28, 0.34);
      } else if (vEffects.z > 0.5) {
        rimCol = vec3(1.0, 0.85, 0.48);
      }
      outColor = vec4(rimCol, vColor.a * vEffects.y);
      return;
    }
  }

  if (alpha < 0.004) {
    discard;
  }

  vec3 rgb = sampled.rgb * vColor.rgb;
  // sh_flash: warm crisp ivory hit-flash
  if (vEffects.x > 0.005) {
    rgb = mix(rgb, vec3(1.0, 0.96, 0.88), clamp(vEffects.x, 0.0, 1.0));
  }

  outColor = vec4(rgb, alpha);
}
`;

export const LIGHT_VERT_SRC = `#version 300 es
precision highp float;

layout(location = 0) in vec2 aPos;
layout(location = 1) in vec2 aUv;
layout(location = 2) in vec4 aColor;

uniform vec2 uResolution;

out vec2 vUv;
out vec4 vColor;

void main() {
  vec2 clip = (aPos / uResolution) * 2.0 - 1.0;
  gl_Position = vec4(clip.x, -clip.y, 0.0, 1.0);
  vUv = aUv;
  vColor = aColor;
}
`;

export const LIGHT_FRAG_SRC = `#version 300 es
precision highp float;

in vec2 vUv;
in vec4 vColor;

uniform sampler2D uLightTex;

out vec4 outColor;

void main() {
  vec4 mask = texture(uLightTex, vUv);
  vec3 contrib = vColor.rgb * mask.rgb * (mask.a * vColor.a);
  outColor = vec4(contrib, 1.0);
}
`;

export const POST_VERT_SRC = `#version 300 es
precision highp float;

const vec2 POS[3] = vec2[3](
  vec2(-1.0, -1.0),
  vec2( 3.0, -1.0),
  vec2(-1.0,  3.0)
);

out vec2 vUv;

void main() {
  vec2 p = POS[gl_VertexID];
  gl_Position = vec4(p, 0.0, 1.0);
  vUv = p * 0.5 + 0.5;
}
`;

export const POST_FRAG_SRC = `#version 300 es
precision highp float;

in vec2 vUv;

uniform sampler2D uSceneTex;
uniform sampler2D uLightTex;
uniform float uVignetteStrength;
uniform float uWarmBloom;
uniform float uDamageFlash;
uniform float uPhotosensitive;

out vec4 outColor;

void main() {
  vec4 scene = texture(uSceneTex, vUv);
  vec3 light = texture(uLightTex, vUv).rgb;

  // Preserve atmospheric moonlit storybook readability even in deep abysses
  vec3 lit = scene.rgb * clamp(light, vec3(0.28, 0.29, 0.36), vec3(1.88));

  // Soft warm bloom lift where candlelight intensity exceeds 1.0
  vec3 excess = max(light - vec3(1.0), vec3(0.0));
  lit += excess * (0.22 * uWarmBloom) * (0.35 + scene.rgb * 0.65);

  // sh_fov gothic storybook vignette
  vec2 centered = (vUv - 0.5) * vec2(1.18, 1.05);
  float distSq = dot(centered, centered);
  float vig = smoothstep(0.24, 0.92, distSq) * uVignetteStrength;
  lit *= (1.0 - vig);

  // Subtle crimson vignette pulse on player damage (clamped if photosensitive)
  float dmg = uDamageFlash * (1.0 - uPhotosensitive * 0.72);
  if (dmg > 0.005) {
    float edge = smoothstep(0.12, 0.78, distSq);
    lit = mix(lit, vec3(0.68, 0.12, 0.16), edge * dmg * 0.55);
  }

  // Gentle storybook warm-shadow tone curve
  lit = pow(max(lit, vec3(0.0)), vec3(0.97, 0.98, 1.0));
  outColor = vec4(clamp(lit, 0.0, 1.0), 1.0);
}
`;

export function compileShader(
  gl: WebGL2RenderingContext,
  type: number,
  source: string,
): WebGLShader {
  const shader = gl.createShader(type);
  if (!shader) {
    throw new Error('Failed to allocate WebGL2 shader');
  }
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(shader) ?? 'Unknown shader compile error';
    gl.deleteShader(shader);
    throw new Error(`WebGL2 shader compile failed: ${log}`);
  }
  return shader;
}

export function createProgram(
  gl: WebGL2RenderingContext,
  vertSrc: string,
  fragSrc: string,
): WebGLProgram {
  const vs = compileShader(gl, gl.VERTEX_SHADER, vertSrc);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, fragSrc);
  const prog = gl.createProgram();
  if (!prog) {
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    throw new Error('Failed to allocate WebGL2 program');
  }
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    const log = gl.getProgramInfoLog(prog) ?? 'Unknown link error';
    gl.deleteProgram(prog);
    throw new Error(`WebGL2 program link failed: ${log}`);
  }
  return prog;
}
