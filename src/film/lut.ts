import type { ReferenceLook } from "../types";

/** Quantiles read from the reference (see look.ts). */
export const NODE_P = [0.005, 0.03, 0.1, 0.25, 0.4, 0.5, 0.6, 0.75, 0.9, 0.97, 0.995];
/** Input level where an average photograph sits at those quantiles. */
export const NODE_X = [0.02, 0.06, 0.12, 0.25, 0.36, 0.43, 0.51, 0.64, 0.8, 0.91, 0.98];

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

/** Monotone cubic (Fritsch-Carlson) interpolation so the curve never overshoots. */
function pchip(xs: number[], ys: number[]) {
  const n = xs.length;
  const h: number[] = [];
  const d: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    h.push(xs[i + 1] - xs[i]);
    d.push((ys[i + 1] - ys[i]) / h[i]);
  }
  const m = new Array<number>(n).fill(0);
  m[0] = d[0];
  m[n - 1] = d[n - 2];
  for (let i = 1; i < n - 1; i++) {
    if (d[i - 1] * d[i] <= 0) m[i] = 0;
    else {
      const w1 = 2 * h[i] + h[i - 1];
      const w2 = h[i] + 2 * h[i - 1];
      m[i] = (w1 + w2) / (w1 / d[i - 1] + w2 / d[i]);
    }
  }
  return (x: number) => {
    if (x <= xs[0]) return ys[0];
    if (x >= xs[n - 1]) return ys[n - 1];
    let i = 0;
    while (x > xs[i + 1]) i++;
    const t = (x - xs[i]) / h[i];
    const t2 = t * t;
    const t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * ys[i] + (t3 - 2 * t2 + t) * h[i] * m[i] + (-2 * t3 + 3 * t2) * ys[i + 1] + (t3 - t2) * h[i] * m[i + 1];
  };
}

const lutCache = new Map<string, Uint8Array>();

/** 256 x 1 RGBA lookup table for a look at its current strength. */
export function buildLut(look: ReferenceLook): Uint8Array {
  const key = `${look.id}|${look.strength}|${look.nodes[0][5]}|${look.nodes[1][5]}|${look.nodes[2][5]}|${look.nodes[0][2]}`;
  const hit = lutCache.get(key);
  if (hit) return hit;
  const lut = new Uint8Array(256 * 4);
  const xs = [0, ...NODE_X, 1];
  look.nodes.forEach((row, c) => {
    const ys = [Math.max(0, row[0] - 0.02), ...row, Math.min(1, row[row.length - 1] + 0.02)];
    for (let j = 1; j < ys.length; j++) ys[j] = Math.max(ys[j], ys[j - 1]);
    const f = pchip(xs, ys);
    for (let i = 0; i < 256; i++) {
      const x = i / 255;
      const v = x + look.strength * (clamp(f(x), 0, 1) - x);
      lut[i * 4 + c] = Math.round(clamp(v, 0, 1) * 255);
    }
  });
  for (let i = 0; i < 256; i++) lut[i * 4 + 3] = 255;
  if (lutCache.size > 12) lutCache.clear();
  lutCache.set(key, lut);
  return lut;
}

/** Saturation multiplier to use for a look at its strength. */
export const lookSaturation = (look: ReferenceLook) => 1 + (look.sat - 1) * look.strength;
