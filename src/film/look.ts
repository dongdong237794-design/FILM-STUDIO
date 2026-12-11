import type { SavedLook } from "../types";
import { canvasToBlob, loadImage, sizeOf, type Drawable } from "./process";
import { uid } from "../lib/util";
import { NODE_P } from "./lut";

/*
 * Reference-photo look extraction.
 *
 * A single photo cannot tell us what it looked like before it was graded, so
 * the tone is read as a *deviation from a typical photograph*:
 *   - the luminance quantiles of the reference give the tone curve shape
 *     (black point, contrast, shoulder), with exposure normalised so a bright
 *     snow scene does not brighten every shot;
 *   - each colour channel's quantile minus the luminance quantile gives the
 *     colour cast per tonal range (shadows / mids / highlights);
 *   - the 90th percentile of saturation among coloured pixels gives saturation.
 * Everything is stored as 11 curve points per channel and turned into a 256
 * entry lookup table that both renderers apply.
 */


const NOMINAL_MEDIAN = 0.43;
const NOMINAL_SAT = 0.6;
const EXPOSURE_NORMALISE = 0.55; // 0 = copy brightness, 1 = fully equalise median
const CAST_LIMIT = 0.05; // max colour offset from neutral per tonal range

const lumaOf = (r: number, g: number, b: number) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

function quantile(sorted: Float32Array, p: number) {
  const i = clamp(p * (sorted.length - 1), 0, sorted.length - 1);
  const lo = Math.floor(i);
  const hi = Math.min(sorted.length - 1, lo + 1);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (i - lo);
}

export interface ReferenceStats {
  width: number;
  height: number;
  median: number;
  gamma: number;
  chromaticShare: number;
  mono: boolean;
}

/**
 * Remove black letterbox bars (e.g. a phone screenshot of a photo, with a few
 * buttons floating over the bars). A row or column counts as a bar when most of
 * it is pure black, which real photographs almost never are.
 */
function contentRect(d: Uint8ClampedArray, w: number, h: number) {
  const dark = (i: number) => lumaOf(d[i], d[i + 1], d[i + 2]) < 8;
  const barRow = (y: number) => {
    let n = 0;
    for (let x = 0; x < w; x++) if (dark((y * w + x) * 4)) n++;
    return n >= w * 0.6;
  };
  const barCol = (x: number, y0: number, y1: number) => {
    let n = 0;
    for (let y = y0; y < y1; y++) if (dark((y * w + x) * 4)) n++;
    return n >= (y1 - y0) * 0.6;
  };
  let y0 = 0;
  let y1 = h;
  while (y0 < h - 1 && barRow(y0)) y0++;
  while (y1 > y0 + 1 && barRow(y1 - 1)) y1--;
  let x0 = 0;
  let x1 = w;
  while (x0 < w - 1 && barCol(x0, y0, y1)) x0++;
  while (x1 > x0 + 1 && barCol(x1 - 1, y0, y1)) x1--;
  // Ignore the trim if it would throw away almost everything (a genuinely dark photo).
  if ((x1 - x0) * (y1 - y0) < w * h * 0.2) return { x0: 0, y0: 0, x1: w, y1: h };
  return { x0, y0, x1, y1 };
}

export function analyzePixels(data: Uint8ClampedArray, w: number, h: number) {
  const r = contentRect(data, w, h);
  // Skip a thin margin: borders, vignettes and compression ringing.
  const mx = Math.round((r.x1 - r.x0) * 0.03);
  const my = Math.round((r.y1 - r.y0) * 0.03);
  const x0 = r.x0 + mx;
  const x1 = r.x1 - mx;
  const y0 = r.y0 + my;
  const y1 = r.y1 - my;
  const n = Math.max(1, (x1 - x0) * (y1 - y0));
  const L = new Float32Array(n);
  const C = [new Float32Array(n), new Float32Array(n), new Float32Array(n)];
  const sats: number[] = [];
  let k = 0;
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const i = (y * w + x) * 4;
      const rr = data[i] / 255;
      const gg = data[i + 1] / 255;
      const bb = data[i + 2] / 255;
      L[k] = lumaOf(rr, gg, bb);
      C[0][k] = rr;
      C[1][k] = gg;
      C[2][k] = bb;
      const mxv = Math.max(rr, gg, bb);
      const mnv = Math.min(rr, gg, bb);
      if (mxv > 0.15 && (mxv - mnv) / mxv > 0.12) sats.push((mxv - mnv) / mxv);
      k++;
    }
  }
  const sortedL = L.slice().sort();
  const Lq = NODE_P.map((p) => quantile(sortedL, p));
  const median = quantile(sortedL, 0.5);
  const rawGamma = Math.log(NOMINAL_MEDIAN) / Math.log(clamp(median, 0.05, 0.95));
  const gamma = 1 + EXPOSURE_NORMALISE * (clamp(rawGamma, 0.5, 2.2) - 1);

  const nodes = C.map((ch) => {
    const sorted = ch.slice().sort();
    const row = NODE_P.map((p, j) => {
      const dev = clamp(quantile(sorted, p) - Lq[j], -CAST_LIMIT, CAST_LIMIT);
      return clamp(Math.pow(clamp(Lq[j], 1e-4, 1), gamma) + dev, 0, 1);
    });
    // The tone curve must never run backwards.
    for (let j = 1; j < row.length; j++) row[j] = Math.max(row[j], row[j - 1]);
    return row.map((v) => Math.round(v * 10000) / 10000);
  });

  const chromaticShare = sats.length / n;
  let sat = 0;
  if (chromaticShare >= 0.01) {
    sats.sort((a, b) => a - b);
    const p90 = sats[Math.floor((sats.length - 1) * 0.9)];
    sat = clamp(p90 / NOMINAL_SAT, 0.6, 1.6);
  }
  const stats: ReferenceStats = { width: x1 - x0, height: y1 - y0, median, gamma, chromaticShare, mono: sat === 0 };
  const crop = { x0: r.x0 / w, y0: r.y0 / h, x1: r.x1 / w, y1: r.y1 / h };
  return { nodes, sat: Math.round(sat * 1000) / 1000, stats, crop };
}

/** Analyse a decoded photo. Works on a ~360px copy, so it takes a few milliseconds. */
export function analyzeDrawable(src: Drawable) {
  const { w, h } = sizeOf(src);
  const k = Math.min(1, 360 / Math.max(w, h));
  const cw = Math.max(8, Math.round(w * k));
  const ch = Math.max(8, Math.round(h * k));
  const c = document.createElement("canvas");
  c.width = cw;
  c.height = ch;
  const ctx = c.getContext("2d", { willReadFrequently: true })!;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(src, 0, 0, cw, ch);
  return analyzePixels(ctx.getImageData(0, 0, cw, ch).data, cw, ch);
}

/** Decode a photo the user picked, read its tone and make a square thumbnail from the photo area. */
export async function createLook(blob: Blob, name: string): Promise<SavedLook> {
  const img = await loadImage(blob);
  const { nodes, sat, crop } = analyzeDrawable(img);
  const { w, h } = sizeOf(img);
  const cw = (crop.x1 - crop.x0) * w;
  const ch = (crop.y1 - crop.y0) * h;
  const side = Math.min(cw, ch);
  const sx = crop.x0 * w + (cw - side) / 2;
  const sy = crop.y0 * h + (ch - side) / 2;
  const t = document.createElement("canvas");
  t.width = t.height = 160;
  const ctx = t.getContext("2d")!;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(img, sx, sy, side, side, 0, 0, 160, 160);
  const thumb = await canvasToBlob(t, "image/jpeg", 0.8);
  return { id: uid(), name, nodes, sat, strength: 0.85, createdAt: Date.now(), thumb };
}
