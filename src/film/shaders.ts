// GLSL ES 1.0 (WebGL1) so it runs on every phone browser, including older iOS.

export const VERT = /* glsl */ `
attribute vec2 a_pos;
varying vec2 v_uv;
void main() {
  v_uv = a_pos * 0.5 + 0.5;
  gl_Position = vec4(a_pos, 0.0, 1.0);
}`;

const HEADER = /* glsl */ `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
varying vec2 v_uv;
float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
vec3 toLin(vec3 c) { return pow(max(c, 0.0), vec3(2.2)); }
vec3 toGam(vec3 c) { return pow(max(c, 0.0), vec3(1.0 / 2.2)); }
`;

/** Pass 1: pull the bright parts of the frame into a small buffer (feeds bloom + halation). */
export const FRAG_HIGHLIGHT = /* glsl */ `${HEADER}
uniform sampler2D uSrc;
uniform vec4 uCrop;
uniform float uMirror;
uniform float uExposure;
uniform vec3 uWB;
void main() {
  vec2 uv = uCrop.xy + v_uv * uCrop.zw;
  if (uMirror > 0.5) uv.x = 1.0 - uv.x;
  vec3 c = toGam(toLin(texture2D(uSrc, uv).rgb) * uExposure * uWB);
  float l = luma(c);
  float m = smoothstep(0.6, 0.98, l);
  gl_FragColor = vec4(c * m, 1.0);
}`;

/** Pass 2/3: separable 9-tap gaussian. */
export const FRAG_BLUR = /* glsl */ `${HEADER}
uniform sampler2D uTex;
uniform vec2 uDir;
void main() {
  vec3 s = texture2D(uTex, v_uv).rgb * 0.2270270270;
  s += texture2D(uTex, v_uv + uDir * 1.3846153846).rgb * 0.3162162162;
  s += texture2D(uTex, v_uv - uDir * 1.3846153846).rgb * 0.3162162162;
  s += texture2D(uTex, v_uv + uDir * 3.2307692308).rgb * 0.0702702703;
  s += texture2D(uTex, v_uv - uDir * 3.2307692308).rgb * 0.0702702703;
  gl_FragColor = vec4(s, 1.0);
}`;

/** Final pass: full film development. Mirrors cpuRenderer.ts line for line. */
export const FRAG_FILM = /* glsl */ `${HEADER}
uniform sampler2D uSrc;
uniform sampler2D uBlur;
uniform sampler2D uLut;
uniform float uLutAmt;
uniform vec4 uCrop;
uniform float uMirror;
uniform vec2 uRes;

uniform float uExposure;
uniform vec3 uWB;
uniform mat3 uMatrix;
uniform float uBright;
uniform float uHigh;
uniform float uShad;
uniform float uContrast;
uniform float uPivot;
uniform float uToe;
uniform float uShoulder;
uniform float uFade;
uniform float uWhite;
uniform float uSat;
uniform vec3 uBandHue;
uniform vec3 uBandWidth;
uniform vec3 uBandShift;
uniform vec3 uBandSat;
uniform vec3 uBandLum;
uniform vec3 uBandHueB;
uniform vec3 uBandWidthB;
uniform vec3 uBandShiftB;
uniform vec3 uBandSatB;
uniform vec3 uBandLumB;
uniform vec2 uSatEnds;
uniform vec3 uShadowTint;
uniform vec3 uHighTint;

uniform float uGrain;
uniform float uGrainPx;
uniform float uVignette;
uniform float uHalation;
uniform vec3 uHalColor;
uniform float uBloom;
uniform float uLeak;
uniform vec2 uLeakPos;
uniform vec3 uLeakA;
uniform vec3 uLeakB;
uniform float uSeed;
uniform float uTime;

vec3 rgb2hsv(vec3 c) {
  vec4 K = vec4(0.0, -1.0 / 3.0, 2.0 / 3.0, -1.0);
  vec4 p = mix(vec4(c.bg, K.wz), vec4(c.gb, K.xy), step(c.b, c.g));
  vec4 q = mix(vec4(p.xyw, c.r), vec4(c.r, p.yzx), step(p.x, c.r));
  float d = q.x - min(q.w, q.y);
  float e = 1.0e-10;
  return vec3(abs(q.z + (q.w - q.y) / (6.0 * d + e)), d / (q.x + e), q.x);
}
vec3 hsv2rgb(vec3 c) {
  vec4 K = vec4(1.0, 2.0 / 3.0, 1.0 / 3.0, 3.0);
  vec3 p = abs(fract(c.xxx + K.xyz) * 6.0 - K.www);
  return c.z * mix(K.xxx, clamp(p - K.xxx, 0.0, 1.0), c.y);
}
float bandW(float h, float center, float width) {
  float d = abs(mod(h - center + 540.0, 360.0) - 180.0);
  return 1.0 - smoothstep(0.0, width, d);
}
// Highlight shoulder: linear up to s, then a long gentle roll-off. Scene white (1.0) lands just under paper white
// instead of being crushed, so whites stay clean while bright mid-tones still compress like film.
float soft(float x, float s) {
  if (x <= s) return x;
  float k = 4.0 * (1.0 - s);
  return s + k * (1.0 - exp(-(x - s) / k));
}
float hash(vec2 p) {
  p = fract(p * vec2(0.1031, 0.1030));
  p += dot(p, p.yx + 33.33);
  return fract((p.x + p.y) * p.x);
}
float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash(i);
  float b = hash(i + vec2(1.0, 0.0));
  float c = hash(i + vec2(0.0, 1.0));
  float d = hash(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

void main() {
  vec2 uv = uCrop.xy + v_uv * uCrop.zw;
  if (uMirror > 0.5) uv.x = 1.0 - uv.x;
  vec3 src = texture2D(uSrc, uv).rgb;

  // 1. Exposure + white balance in linear light.
  vec3 lin = toLin(src) * uExposure * uWB;
  vec3 c = toGam(lin);

  // 2. Dye cross-talk (channel mixer).
  c = clamp(uMatrix * c, 0.0, 1.5);

  // 3. Brightness (gamma), shadows / highlights.
  c = pow(max(c, 0.0), vec3(exp(-uBright * 0.8)));
  float l = luma(c);
  float sm = 1.0 - smoothstep(0.0, 0.55, l);
  float hm = smoothstep(0.45, 1.0, l);
  c = c * (1.0 + uShad * 0.9 * sm) + uShad * 0.04 * sm;
  c = c * (1.0 + uHigh * 0.45 * hm);

  // 4. Characteristic curve: contrast, toe, shoulder.
  c = (c - uPivot) * uContrast + uPivot;
  c = max(c, 0.0);
  c = c * (1.0 - uToe * (1.0 - smoothstep(0.0, 0.45, c)));
  c = vec3(soft(c.r, uShoulder), soft(c.g, uShoulder), soft(c.b, uShoulder));

  // 5. Selective colour (skin / foliage / sky).
  vec3 hsv = rgb2hsv(clamp(c, 0.0, 1.0));
  float h = hsv.x * 360.0;
  float w0 = bandW(h, uBandHue.x, uBandWidth.x);
  float w1 = bandW(h, uBandHue.y, uBandWidth.y);
  float w2 = bandW(h, uBandHue.z, uBandWidth.z);
  float w3 = bandW(h, uBandHueB.x, uBandWidthB.x);
  float w4 = bandW(h, uBandHueB.y, uBandWidthB.y);
  float w5 = bandW(h, uBandHueB.z, uBandWidthB.z);
  float satGate = smoothstep(0.04, 0.3, hsv.y);
  h += (w0 * uBandShift.x + w1 * uBandShift.y + w2 * uBandShift.z + w3 * uBandShiftB.x + w4 * uBandShiftB.y + w5 * uBandShiftB.z) * satGate;
  float satMul = 1.0 + w0 * (uBandSat.x - 1.0) + w1 * (uBandSat.y - 1.0) + w2 * (uBandSat.z - 1.0)
    + w3 * (uBandSatB.x - 1.0) + w4 * (uBandSatB.y - 1.0) + w5 * (uBandSatB.z - 1.0);
  float lumOff = (w0 * uBandLum.x + w1 * uBandLum.y + w2 * uBandLum.z + w3 * uBandLumB.x + w4 * uBandLumB.y + w5 * uBandLumB.z) * satGate;
  hsv.x = fract(h / 360.0 + 1.0);
  hsv.y = clamp(hsv.y * satMul, 0.0, 1.0);
  hsv.z = clamp(hsv.z + lumOff, 0.0, 1.0);
  c = hsv2rgb(hsv);

  // 6. Global saturation + split toning.
  l = luma(c);
  float endsLo = 1.0 - smoothstep(0.05, 0.45, l);
  float endsHi = smoothstep(0.55, 0.97, l);
  float satL = uSat * (1.0 + (uSatEnds.x - 1.0) * endsLo + (uSatEnds.y - 1.0) * endsHi);
  c = mix(vec3(l), c, satL);
  float sMask = 1.0 - smoothstep(0.0, 0.55, l);
  float hMask = smoothstep(0.45, 1.0, l);
  c += uShadowTint * sMask + uHighTint * hMask;

  // 6b. Reference look: per-channel tone curve sampled from a 256x1 table.
  if (uLutAmt > 0.5) {
    vec3 q = clamp(c, 0.0, 1.0) * (255.0 / 256.0) + 0.5 / 256.0;
    c = vec3(texture2D(uLut, vec2(q.r, 0.5)).r, texture2D(uLut, vec2(q.g, 0.5)).g, texture2D(uLut, vec2(q.b, 0.5)).b);
  }

  // 7. Optical effects: bloom, halation, light leak.
  vec3 bl = texture2D(uBlur, v_uv).rgb;
  c = 1.0 - (1.0 - clamp(c, 0.0, 1.0)) * (1.0 - clamp(bl * uBloom * 1.4, 0.0, 1.0));
  float core = smoothstep(0.72, 1.0, luma(toGam(lin)));
  float ring = max(luma(bl) * 1.7 - core * 0.9, 0.0);
  c += uHalColor * ring * uHalation * 1.25;

  vec2 asp = vec2(uRes.x / uRes.y, 1.0);
  if (uLeak > 0.0) {
    float d = distance(v_uv * asp, uLeakPos * asp);
    float lk = exp(-d * d * 2.6);
    vec3 lc = mix(uLeakA, uLeakB, exp(-d * d * 10.0));
    c = 1.0 - (1.0 - clamp(c, 0.0, 1.0)) * (1.0 - clamp(lc * lk * uLeak, 0.0, 1.0));
  }

  // 8. Print density range (faded base, paper white).
  c = uFade + clamp(c, 0.0, 1.0) * (uWhite - uFade);

  // 9. Vignette (lens fall-off).
  vec2 q = (v_uv - 0.5) * asp;
  float r = length(q) / length(0.5 * asp);
  c *= 1.0 - uVignette * 0.75 * smoothstep(0.3, 1.05, r);

  // 10. Grain: clumpy value noise, strongest in the mid-tones.
  if (uGrain > 0.0) {
    vec2 gp = gl_FragCoord.xy / uGrainPx + vec2(uSeed * 917.0 + uTime * 37.0, uSeed * 613.0 - uTime * 53.0);
    float n = vnoise(gp) + vnoise(gp * 2.03 + 17.1) * 0.6 - 0.8;
    float lg = luma(c);
    float gw = 0.3 + 2.8 * lg * (1.0 - lg);
    vec3 chroma = vec3(vnoise(gp + 31.7), vnoise(gp + 57.3), vnoise(gp + 91.1)) - 0.5;
    c += (n * 0.2 * gw + chroma * 0.05) * uGrain;
  }

  gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
}`;
