/**
 * Manual-camera maths: value ladders for SS / ISO / WB / focus, shutter-speed
 * labels, and the metering step used by shutter- and ISO-priority modes.
 * Pure functions, no DOM, so they can be unit-tested in Node.
 */

export type ParamId = "ss" | "ev" | "iso" | "wb" | "focus";
/** A = auto exposure, M = manual, S = shutter priority, I = ISO priority. */
export type ExposureMode = "A" | "M" | "S" | "I";

/** W3C Image Capture: exposureTime is expressed in units of 100 µs. */
export const SS_UNIT = 1e-4;

const SS_TABLE = [
  1 / 8000, 1 / 6400, 1 / 5000, 1 / 4000, 1 / 3200, 1 / 2500, 1 / 2000, 1 / 1600, 1 / 1250, 1 / 1000, 1 / 800, 1 / 640, 1 / 500, 1 / 400, 1 / 320, 1 / 250,
  1 / 200, 1 / 160, 1 / 125, 1 / 100, 1 / 80, 1 / 60, 1 / 50, 1 / 40, 1 / 30, 1 / 25, 1 / 20, 1 / 15, 1 / 13, 1 / 10, 1 / 8, 1 / 6, 1 / 5, 1 / 4, 0.3, 0.4, 0.5,
  0.6, 0.8, 1, 1.3, 1.6, 2, 2.5, 3, 4, 5, 6, 8, 10,
];
const ISO_TABLE = [25, 32, 40, 50, 64, 80, 100, 125, 160, 200, 250, 320, 400, 500, 640, 800, 1000, 1250, 1600, 2000, 2500, 3200, 4000, 5000, 6400, 8000, 10000, 12800];

export interface Range {
  min: number;
  max: number;
}

const within = (list: number[], r: Range | null | undefined, scale = 1) => (r ? list.filter((v) => v >= r.min * scale * 0.98 && v <= r.max * scale * 1.02) : []);

/** Shutter speeds (seconds) the camera can do, from its exposureTime range (100 µs units). */
export function ssSteps(range: Range | null | undefined): number[] {
  return within(SS_TABLE, range, SS_UNIT);
}
export function isoSteps(range: Range | null | undefined): number[] {
  return within(ISO_TABLE, range);
}
/** Colour temperatures in 250 K steps; falls back to a software range when the camera has none. */
export function wbSteps(range: Range | null | undefined): number[] {
  const lo = Math.max(2000, Math.ceil((range?.min ?? 3000) / 250) * 250);
  const hi = Math.min(10000, Math.floor((range?.max ?? 8000) / 250) * 250);
  const out: number[] = [];
  for (let k = lo; k <= hi; k += 250) out.push(k);
  return out;
}
/** 0..100 position along the focus range, nearest first. */
export const FOCUS_STEPS = Array.from({ length: 21 }, (_, i) => i * 5);

export const EV_STEPS = Array.from({ length: 13 }, (_, i) => Math.round(((i - 6) / 3) * 1000) / 1000);

export function ssLabel(sec: number): string {
  if (sec >= 0.95) return `${Math.round(sec * 10) / 10}s`;
  if (sec >= 0.28) return `${Math.round(sec * 10) / 10}"`;
  const d = 1 / sec;
  return `1/${d >= 1000 ? Math.round(d / 100) * 100 : d >= 100 ? Math.round(d / 5) * 5 : Math.round(d)}`;
}

/** Nearest index in an ascending ladder. */
export function nearest(list: number[], v: number): number {
  let best = 0;
  let d = Infinity;
  list.forEach((x, i) => {
    const e = Math.abs(Math.log((x || 1e-9) / (v || 1e-9)));
    if (e < d) {
      d = e;
      best = i;
    }
  });
  return best;
}

export const toExposureUnits = (sec: number) => Math.round(sec / SS_UNIT);
export const fromExposureUnits = (u: number) => u * SS_UNIT;

/** Software white balance when the camera cannot set one: Kelvin -> editor temperature (-100..100). */
export const wbToTemperature = (k: number) => Math.max(-100, Math.min(100, Math.round(((k - 5500) / 3000) * 100)));

/** Mean brightness 0..1 of an RGBA buffer (sRGB-encoded). */
export function meanLuma(rgba: Uint8ClampedArray): number {
  let s = 0;
  const n = rgba.length / 4;
  for (let i = 0; i < rgba.length; i += 4) s += 0.2126 * rgba[i] + 0.7152 * rgba[i + 1] + 0.0722 * rgba[i + 2];
  return n ? s / n / 255 : 0;
}

export interface MeterInput {
  /** Measured mean brightness of the preview, 0..1. */
  luma: number;
  /** User exposure bias in stops. */
  ev: number;
  /** Current value of the parameter the camera is free to move. */
  current: number;
  min: number;
  max: number;
}

/**
 * One metering step for shutter/ISO priority. Display brightness grows about as
 * exposure^(1/2.2), so the error in stops is 2.2 * log2(target / luma). The free
 * parameter moves by half of that error (damped) and stays inside the camera's range.
 * Returns null when the picture is already close enough.
 */
export function meterStep({ luma, ev, current, min, max }: MeterInput): number | null {
  const l = Math.max(0.01, luma);
  const target = 0.4 * Math.pow(2, ev / 2.2);
  const err = 2.2 * Math.log2(Math.min(0.95, target) / l);
  if (Math.abs(err) < 0.15) return null;
  const next = Math.min(max, Math.max(min, current * Math.pow(2, err * 0.5)));
  if (Math.abs(next / current - 1) < 0.02) return null;
  return next;
}
