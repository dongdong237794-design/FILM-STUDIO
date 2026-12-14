import type { FilmUniforms, ViewTransform } from "./pipeline";
import { grainPixels } from "./glRenderer";

/*
 * CPU fallback for browsers without WebGL. Same maths as FRAG_FILM in
 * shaders.ts, written for ImageData. Slower, so the live preview uses it at
 * low resolution only.
 */

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const lumaOf = (r: number, g: number, b: number) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
const soft = (x: number, s: number) => {
  if (x <= s) return x;
  const k = 4 * (1 - s);
  return s + k * (1 - Math.exp(-(x - s) / k));
};
/** Linear lookup in a 256 x 1 RGBA table, like the GPU does. */
const lutSample = (lut: Uint8Array, v: number, ch: number) => {
  const x = Math.min(1, Math.max(0, v)) * 255;
  const i = Math.min(254, Math.floor(x));
  const f = x - i;
  return (lut[i * 4 + ch] * (1 - f) + lut[(i + 1) * 4 + ch] * f) / 255;
};
const fract = (x: number) => x - Math.floor(x);
const hash = (x: number, y: number) => {
  let px = fract(x * 0.1031);
  let py = fract(y * 0.103);
  const d = px * (py + 33.33) + py * (px + 33.33);
  px += d;
  py += d;
  return fract((px + py) * px);
};
const vnoise = (x: number, y: number) => {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  let fx = x - ix;
  let fy = y - iy;
  fx = fx * fx * (3 - 2 * fx);
  fy = fy * fy * (3 - 2 * fy);
  const a = hash(ix, iy);
  const b = hash(ix + 1, iy);
  const c = hash(ix, iy + 1);
  const d = hash(ix + 1, iy + 1);
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
};
const bandW = (h: number, center: number, width: number) => {
  const d = Math.abs((((h - center + 540) % 360) + 360) % 360 - 180);
  return 1 - smooth(0, width, d);
};

function rgb2hsv(r: number, g: number, b: number): [number, number, number] {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  let h = 0;
  if (d > 1e-10) {
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h /= 6;
    if (h < 0) h += 1;
  }
  return [h, max > 1e-10 ? d / max : 0, max];
}
function hsv2rgb(h: number, s: number, v: number): [number, number, number] {
  const f = (n: number) => {
    const k = (n + h * 6) % 6;
    return v - v * s * Math.max(0, Math.min(k, 4 - k, 1));
  };
  return [f(5), f(3), f(1)];
}

/** Box-blurred highlight map at low resolution, sampled bilinearly. */
function highlightMap(src: Uint8ClampedArray, w: number, h: number, u: FilmUniforms, sw: number, sh: number) {
  const out = new Float32Array(sw * sh * 3);
  for (let y = 0; y < sh; y++) {
    for (let x = 0; x < sw; x++) {
      const sx = Math.min(w - 1, Math.floor(((x + 0.5) / sw) * w));
      const sy = Math.min(h - 1, Math.floor(((y + 0.5) / sh) * h));
      const i = (sy * w + sx) * 4;
      const r = Math.pow(Math.pow(src[i] / 255, 2.2) * u.exposure * u.wbGain[0], 1 / 2.2);
      const g = Math.pow(Math.pow(src[i + 1] / 255, 2.2) * u.exposure * u.wbGain[1], 1 / 2.2);
      const b = Math.pow(Math.pow(src[i + 2] / 255, 2.2) * u.exposure * u.wbGain[2], 1 / 2.2);
      const m = smooth(0.6, 0.98, lumaOf(r, g, b));
      const o = (y * sw + x) * 3;
      out[o] = r * m;
      out[o + 1] = g * m;
      out[o + 2] = b * m;
    }
  }
  const tmp = new Float32Array(out.length);
  const rad = Math.max(2, Math.round(sw / 40));
  for (let pass = 0; pass < 2; pass++) {
    for (let y = 0; y < sh; y++)
      for (let x = 0; x < sw; x++)
        for (let c = 0; c < 3; c++) {
          let s = 0;
          let n = 0;
          for (let k = -rad; k <= rad; k++) {
            const xx = Math.min(sw - 1, Math.max(0, x + k));
            s += out[(y * sw + xx) * 3 + c];
            n++;
          }
          tmp[(y * sw + x) * 3 + c] = s / n;
        }
    for (let y = 0; y < sh; y++)
      for (let x = 0; x < sw; x++)
        for (let c = 0; c < 3; c++) {
          let s = 0;
          let n = 0;
          for (let k = -rad; k <= rad; k++) {
            const yy = Math.min(sh - 1, Math.max(0, y + k));
            s += tmp[(yy * sw + x) * 3 + c];
            n++;
          }
          out[(y * sw + x) * 3 + c] = s / n;
        }
  }
  return out;
}

/** Draw `source` through the film pipeline into `out` (a 2D canvas) at width x height. */
export function renderCPU(
  source: CanvasImageSource,
  u: FilmUniforms,
  view: ViewTransform,
  out: HTMLCanvasElement,
  width: number,
  height: number,
  time = 0,
) {
  out.width = width;
  out.height = height;
  const ctx = out.getContext("2d", { willReadFrequently: true })!;
  const z = Math.max(1, view.zoom);
  const sw0 = (source as HTMLVideoElement).videoWidth || (source as HTMLImageElement).width;
  const sh0 = (source as HTMLVideoElement).videoHeight || (source as HTMLImageElement).height;
  ctx.save();
  if (view.mirror) {
    ctx.translate(width, 0);
    ctx.scale(-1, 1);
  }
  const cw = sw0 / z;
  const ch = sh0 / z;
  ctx.drawImage(source, (sw0 - cw) / 2, (sh0 - ch) / 2, cw, ch, 0, 0, width, height);
  ctx.restore();

  const img = ctx.getImageData(0, 0, width, height);
  const d = img.data;
  const src = new Uint8ClampedArray(d);
  const gw = Math.max(8, Math.round(Math.min(160, width / 6)));
  const gh = Math.max(8, Math.round((gw * height) / width));
  const glow = u.bloom > 0 || u.halation > 0 ? highlightMap(src, width, height, u, gw, gh) : null;
  const m = u.matrix;
  const gExp = Math.exp(-u.brightness * 0.8);
  const lut = u.lut;
  const aspect = width / height;
  const rMax = Math.hypot(0.5 * aspect, 0.5);
  const gpx = grainPixels(u.grainSize, Math.min(width, height));
  const ox = u.seed * 917 + time * 37;
  const oy = u.seed * 613 - time * 53;

  for (let y = 0; y < height; y++) {
    const vy = 1 - (y + 0.5) / height; // GL uv origin is bottom-left
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const vx = (x + 0.5) / width;
      const lr = Math.pow(src[i] / 255, 2.2) * u.exposure * u.wbGain[0];
      const lg = Math.pow(src[i + 1] / 255, 2.2) * u.exposure * u.wbGain[1];
      const lb = Math.pow(src[i + 2] / 255, 2.2) * u.exposure * u.wbGain[2];
      let r = Math.pow(lr, 1 / 2.2);
      let g = Math.pow(lg, 1 / 2.2);
      let b = Math.pow(lb, 1 / 2.2);
      const core = smooth(0.72, 1, lumaOf(r, g, b));

      let r2 = m[0] * r + m[1] * g + m[2] * b;
      let g2 = m[3] * r + m[4] * g + m[5] * b;
      let b2 = m[6] * r + m[7] * g + m[8] * b;
      r = Math.pow(Math.min(1.5, Math.max(0, r2)), gExp);
      g = Math.pow(Math.min(1.5, Math.max(0, g2)), gExp);
      b = Math.pow(Math.min(1.5, Math.max(0, b2)), gExp);

      let l = lumaOf(r, g, b);
      const sm = 1 - smooth(0, 0.55, l);
      const hm = smooth(0.45, 1, l);
      const sMul = 1 + u.shadows * 0.9 * sm;
      const sAdd = u.shadows * 0.04 * sm;
      const hMul = 1 + u.highlights * 0.45 * hm;
      r = (r * sMul + sAdd) * hMul;
      g = (g * sMul + sAdd) * hMul;
      b = (b * sMul + sAdd) * hMul;

      const curve = (c: number) => {
        c = Math.max(0, (c - u.pivot) * u.contrast + u.pivot);
        c = c * (1 - u.toe * (1 - smooth(0, 0.45, c)));
        return soft(c, u.shoulder);
      };
      r = curve(r);
      g = curve(g);
      b = curve(b);

      let [hh, ss, vv] = rgb2hsv(Math.min(1, r), Math.min(1, g), Math.min(1, b));
      let hd = hh * 360;
      let shiftSum = 0;
      let satMul = 1;
      let lumOff = 0;
      const gate = smooth(0.04, 0.3, ss);
      for (let k = 0; k < 6; k++) {
        const w = bandW(hd, u.bandHue[k], u.bandWidth[k]);
        shiftSum += w * u.bandShift[k];
        satMul += w * (u.bandSat[k] - 1);
        lumOff += w * u.bandLum[k];
      }
      hd += shiftSum * gate;
      lumOff *= gate;
      hh = fract(hd / 360 + 1);
      ss = Math.min(1, Math.max(0, ss * satMul));
      vv = Math.min(1, Math.max(0, vv + lumOff));
      [r, g, b] = hsv2rgb(hh, ss, vv);

      l = lumaOf(r, g, b);
      const satL =
        u.saturation *
        (1 + (u.satEnds[0] - 1) * (1 - smooth(0.05, 0.45, l)) + (u.satEnds[1] - 1) * smooth(0.55, 0.97, l));
      r = l + (r - l) * satL;
      g = l + (g - l) * satL;
      b = l + (b - l) * satL;
      const smk = 1 - smooth(0, 0.55, l);
      const hmk = smooth(0.45, 1, l);
      r += u.shadowTint[0] * smk + u.highlightTint[0] * hmk;
      g += u.shadowTint[1] * smk + u.highlightTint[1] * hmk;
      b += u.shadowTint[2] * smk + u.highlightTint[2] * hmk;

      if (lut) {
        r = lutSample(lut, r, 0);
        g = lutSample(lut, g, 1);
        b = lutSample(lut, b, 2);
      }

      if (glow) {
        const gx = Math.min(gw - 1, Math.floor(vx * gw));
        const gy = Math.min(gh - 1, Math.floor((1 - vy) * gh));
        const o = (gy * gw + gx) * 3;
        const br = glow[o];
        const bg = glow[o + 1];
        const bb = glow[o + 2];
        const k = u.bloom * 1.4;
        const scr = (c: number, s: number) => 1 - (1 - Math.min(1, Math.max(0, c))) * (1 - Math.min(1, Math.max(0, s * k)));
        r = scr(r, br);
        g = scr(g, bg);
        b = scr(b, bb);
        const ring = Math.max(lumaOf(br, bg, bb) * 1.7 - core * 0.9, 0) * u.halation * 1.25;
        r += u.halationColor[0] * ring;
        g += u.halationColor[1] * ring;
        b += u.halationColor[2] * ring;
      }

      if (u.leak > 0) {
        const dx = (vx - u.leakPos[0]) * aspect;
        const dy = vy - u.leakPos[1];
        const dd = dx * dx + dy * dy;
        const lk = Math.exp(-dd * 2.6) * u.leak;
        const t = Math.exp(-dd * 10);
        const scr = (c: number, a: number, bcol: number) =>
          1 - (1 - Math.min(1, Math.max(0, c))) * (1 - Math.min(1, Math.max(0, (a + (bcol - a) * t) * lk)));
        r = scr(r, u.leakColorA[0], u.leakColorB[0]);
        g = scr(g, u.leakColorA[1], u.leakColorB[1]);
        b = scr(b, u.leakColorA[2], u.leakColorB[2]);
      }

      const span = u.white - u.fade;
      r = u.fade + Math.min(1, Math.max(0, r)) * span;
      g = u.fade + Math.min(1, Math.max(0, g)) * span;
      b = u.fade + Math.min(1, Math.max(0, b)) * span;

      const qr = Math.hypot((vx - 0.5) * aspect, vy - 0.5) / rMax;
      const vig = 1 - u.vignette * 0.75 * smooth(0.3, 1.05, qr);
      r *= vig;
      g *= vig;
      b *= vig;

      if (u.grain > 0) {
        const gx = (x + 0.5) / gpx + ox;
        const gy = (height - y - 0.5) / gpx + oy;
        const n = vnoise(gx, gy) + vnoise(gx * 2.03 + 17.1, gy * 2.03 + 17.1) * 0.6 - 0.8;
        const lg2 = lumaOf(r, g, b);
        const wgt = 0.3 + 2.8 * lg2 * (1 - lg2);
        const base = n * 0.2 * wgt;
        r += (base + (vnoise(gx + 31.7, gy + 31.7) - 0.5) * 0.05) * u.grain;
        g += (base + (vnoise(gx + 57.3, gy + 57.3) - 0.5) * 0.05) * u.grain;
        b += (base + (vnoise(gx + 91.1, gy + 91.1) - 0.5) * 0.05) * u.grain;
      }

      d[i] = Math.round(Math.min(1, Math.max(0, r)) * 255);
      d[i + 1] = Math.round(Math.min(1, Math.max(0, g)) * 255);
      d[i + 2] = Math.round(Math.min(1, Math.max(0, b)) * 255);
      d[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
}
