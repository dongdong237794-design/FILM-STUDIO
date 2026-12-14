import type { DevelopSettings } from "../types";
import { getPreset, type RGB } from "./presets";
import { buildLut, lookSaturation } from "./lut";

/**
 * Flat numeric description of one development pass. The WebGL shader and the
 * CPU fallback both consume exactly this, so preview, capture and editor all
 * produce the same image.
 */
export interface FilmUniforms {
  exposure: number; // linear gain
  wbGain: RGB;
  matrix: number[]; // 9, row-major
  brightness: number; // -1..1 gamma lift
  highlights: number; // -1..1
  shadows: number; // -1..1
  contrast: number;
  pivot: number;
  toe: number;
  shoulder: number;
  fade: number;
  white: number;
  saturation: number;
  /** Six hue bands (red, orange/skin, yellow, green, cyan/teal, blue) laid out as parallel arrays. */
  bandHue: number[];
  bandWidth: number[];
  bandShift: number[];
  bandSat: number[];
  bandLum: number[];
  /** Saturation multiplier at the deep-shadow end and at the highlight end (film saturation peaks in the mid-tones). */
  satEnds: [number, number];
  shadowTint: RGB; // luma-neutral offset, already scaled by amount
  highlightTint: RGB;
  grain: number; // 0..1
  grainSize: number; // in output pixels per 1000px of short side
  vignette: number; // 0..1
  halation: number;
  halationColor: RGB;
  bloom: number;
  leak: number;
  leakPos: [number, number];
  leakColorA: RGB;
  leakColorB: RGB;
  seed: number;
  /** 256 x 1 RGBA per-channel curve from a reference look, or null. */
  lut: Uint8Array | null;
}

export interface ViewTransform {
  /** Digital zoom factor (1 = none). Crops around the centre. */
  zoom: number;
  /** Mirror horizontally (front camera preview). */
  mirror: boolean;
}

const luma = (c: RGB) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];

const tintVector = (c: RGB, amt: number): RGB => {
  const l = luma(c);
  return [(c[0] - l) * amt * 2, (c[1] - l) * amt * 2, (c[2] - l) * amt * 2];
};

/** Deterministic PRNG for seeds (mulberry32). */
export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));


export function resolveUniforms(s: DevelopSettings): FilmUniforms {
  const p = getPreset(s.preset);
  const look = s.preset === "custom" ? s.look : p.look;
  const fx = s.effects;
  const a = s.adjust;
  const vintage = fx.vintage ? 1 : 0;

  // White balance: preset character + user temperature/tint + vintage warmth.
  const temp = p.wb.temp + (a.temperature / 100) * 0.55 + vintage * 0.14;
  const tint = p.wb.tint + (a.tint / 100) * 0.45 + vintage * 0.02;
  const wbGain: RGB = [1 + 0.2 * temp + 0.1 * tint, 1 - 0.28 * tint, 1 - 0.22 * temp + 0.1 * tint];
  const norm = luma(wbGain);
  wbGain[0] /= norm;
  wbGain[1] /= norm;
  wbGain[2] /= norm;

  const contrast = p.contrast * (1 + (a.contrast / 100) * 0.55) * (1 - vintage * 0.1);
  const saturation = clamp(p.saturation * (look ? lookSaturation(look) : 1) * (1 + a.saturation / 100) * (1 - vintage * 0.2), 0, 2.5);
  const fade = clamp(p.fade + vintage * 0.07, 0, 0.3);
  const white = clamp(p.whitePoint - vintage * 0.03, 0.8, 1);

  const highlightTint = tintVector(p.highlightTint, p.highlightAmt);
  const shadowTint = tintVector(p.shadowTint, p.shadowAmt);
  if (vintage) {
    const warm = tintVector([0.66, 0.56, 0.4], 0.08);
    const teal = tintVector([0.4, 0.5, 0.5], 0.06);
    for (let i = 0; i < 3; i++) {
      highlightTint[i] += warm[i];
      shadowTint[i] += teal[i];
    }
  }

  const grain = a.grain !== null ? a.grain / 100 : fx.grain ? p.grain : 0;
  const vignette = a.vignette !== null ? a.vignette / 100 : fx.vignette ? Math.max(p.vignette, vintage * 0.35) : 0;

  // Light leak placement is derived from the seed, so a photo keeps its leak.
  const r = rng(s.seed ^ 0x9e3779b9);
  const edge = Math.floor(r() * 4);
  const along = 0.15 + r() * 0.7;
  const leakPos: [number, number] =
    edge === 0 ? [-0.05, along] : edge === 1 ? [1.05, along] : edge === 2 ? [along, -0.05] : [along, 1.05];
  const leakPalettes: [RGB, RGB][] = [
    [[1.0, 0.25, 0.05], [1.0, 0.72, 0.25]],
    [[0.95, 0.12, 0.12], [1.0, 0.55, 0.2]],
    [[1.0, 0.4, 0.1], [1.0, 0.86, 0.5]],
  ];
  const [leakColorA, leakColorB] = leakPalettes[Math.floor(r() * leakPalettes.length)];

  return {
    exposure: Math.pow(2, s.exposure),
    wbGain,
    matrix: p.matrix,
    brightness: a.brightness / 100,
    highlights: a.highlights / 100,
    shadows: a.shadows / 100,
    contrast,
    pivot: p.pivot,
    toe: p.toe,
    shoulder: p.shoulder,
    fade,
    white,
    saturation,
    bandHue: p.bands.map((b) => b.hue),
    bandWidth: p.bands.map((b) => b.width),
    bandShift: p.bands.map((b) => b.shift),
    bandSat: p.bands.map((b) => b.sat),
    bandLum: p.bands.map((b) => b.lum),
    satEnds: [p.satShadow, p.satHigh],
    shadowTint,
    highlightTint,
    grain: clamp(grain, 0, 1),
    grainSize: p.grainSize,
    vignette: clamp(vignette, 0, 1),
    halation: fx.halation ? p.halation : 0,
    halationColor: p.halationColor,
    bloom: fx.bloom ? p.bloom + vintage * 0.08 : 0,
    leak: fx.lightLeak ? 0.75 + r() * 0.25 : 0,
    leakPos,
    leakColorA,
    leakColorB,
    seed: (s.seed % 1000) / 1000,
    lut: look ? buildLut(look) : null,
  };
}
