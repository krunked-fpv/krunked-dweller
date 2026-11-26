/**
 * Krunked Dweller — GLSL ES 3.00 Dark Fairy-Tale Storybook Shaders
 *
 * 1. World Sprite Batch Shader:
 *    Linear sampling, per-quad RGBA tint, crisp sh_flash hit-flash,
 *    and smooth 8-tap sh_outline dark ink / golden / crimson rim highlight.
 * 2. Additive Lightmap Stamp Shader:
 *    Renders smooth dithered volumetric radial lights into the twilight lightmap FBO.
 * 3. Storybook Post / Atmospheric Composite Shader:
 *    Multiplies world scene by smooth twilight lightmap, applies warm-amber
 *    candlelight bloom + cool abyssal teal shadow grading, interleaved gradient
 *    noise dithering (eliminates 8-bit dark halo Mach banding!), and sh_fov vignette.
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
  if (vEffects.y > 0.01 && sampled.a < 0.45) {
    float stepPx = 1.85;
    float nA = max(
      max(texture(uTex, vUv + vec2(uTexelSize.x * stepPx, 0.0)).a,
          texture(uTex, vUv - vec2(uTexelSize.x * stepPx, 0.0)).a),
      max(texture(uTex, vUv + vec2(0.0, uTexelSize.y * stepPx)).a,
          texture(uTex, vUv - vec2(0.0, uTexelSize.y * stepPx)).a)
    );
    if (nA > 0.48) {
      vec3 rimCol = vec3(0.04, 0.04, 0.07);
      if (vEffects.z > 1.5) {
        rimCol = vec3(0.98, 0.30, 0.36);
      } else if (vEffects.z > 0.5) {
        rimCol = vec3(1.0, 0.87, 0.52);
      }
      outColor = vec4(rimCol, vColor.a * vEffects.y * 0.92);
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
  // Pure smooth analytical falloff multiplied by pre-baked radial texture for zero Mach rings
  vec2 d = vUv * 2.0 - 1.0;
  float r2 = dot(d, d);
  if (r2 >= 1.0) discard;
  float smoothFalloff = pow(1.0 - r2, 2.35);
  vec4 mask = texture(uLightTex, vUv);
  float weight = mix(smoothFalloff, mask.a, 0.35) * vColor.a;
  vec3 contrib = vColor.rgb * weight;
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

// Interleaved gradient noise for invisible triangular PDF dithering (eliminates 8-bit dark sky & light halo banding)
float ign(vec2 p) {
  vec3 magic = vec3(0.06711056, 0.00583715, 52.9829189);
  return fract(magic.z * fract(dot(p, magic.xy)));
}

void main() {
  vec4 scene = texture(uSceneTex, vUv);

  // Soft 5-tap blur on half-res lightmap so light pools feel velvety and painterly
  vec2 lTexel = 1.0 / vec2(textureSize(uLightTex, 0));
  vec3 light = texture(uLightTex, vUv).rgb * 0.44;
  light += texture(uLightTex, vUv + vec2( lTexel.x,  lTexel.y)).rgb * 0.14;
  light += texture(uLightTex, vUv + vec2(-lTexel.x,  lTexel.y)).rgb * 0.14;
  light += texture(uLightTex, vUv + vec2( lTexel.x, -lTexel.y)).rgb * 0.14;
  light += texture(uLightTex, vUv + vec2(-lTexel.x, -lTexel.y)).rgb * 0.14;

  // Deep atmospheric darkness floor with subtle cool teal-slate shadow bias
  vec3 clampedLight = clamp(light, vec3(0.24, 0.27, 0.34), vec3(1.85));
  vec3 lit = scene.rgb * clampedLight;

  // Warm painterly candlelight bloom lift where light exceeds ambient
  vec3 excess = max(light - vec3(0.92), vec3(0.0));
  lit += excess * (0.24 * uWarmBloom) * (0.28 + scene.rgb * 0.72);

  // Subtle cool-shadow / warm-highlight split tone for storybook depth
  float luma = dot(lit, vec3(0.299, 0.587, 0.114));
  vec3 coolShadow = vec3(0.006, 0.015, 0.022) * (1.0 - smoothstep(0.0, 0.45, luma));
  lit += coolShadow;

  // Soft sh_fov gothic storybook vignette
  vec2 centered = (vUv - 0.5) * vec2(1.16, 1.06);
  float distSq = dot(centered, centered);
  float vig = smoothstep(0.22, 0.96, distSq) * uVignetteStrength;
  lit *= (1.0 - vig);

  // Subtle crimson pulse on player damage (clamped in photosensitive mode)
  float dmg = uDamageFlash * (1.0 - uPhotosensitive * 0.72);
  if (dmg > 0.005) {
    float edge = smoothstep(0.14, 0.80, distSq);
    lit = mix(lit, vec3(0.72, 0.12, 0.16), edge * dmg * 0.55);
  }

  // Smooth filmic-leaning storybook contrast curve (rich blacks, luminous amber)
  lit = pow(max(lit, vec3(0.0)), vec3(0.96, 0.97, 0.99));

  // Dither before 8-bit quantization to completely eliminate gradient & lightmap banding
  float n = (ign(gl_FragCoord.xy) + ign(gl_FragCoord.xy + vec2(17.0, 31.0)) - 1.0) / 255.0;
  lit += vec3(n);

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
