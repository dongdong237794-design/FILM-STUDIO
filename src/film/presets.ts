import type { PresetId, ReferenceLook } from "../types";

/** A hue band used for selective colour work (HSV hue in degrees). */
export interface HueBand {
  hue: number;
  width: number;
  /** Hue rotation in degrees for colours inside the band. */
  shift: number;
  /** Saturation multiplier inside the band. */
  sat: number;
  /** Value (brightness) offset inside the band, -0.2..0.2. */
  lum: number;
}

export type RGB = [number, number, number];

export interface FilmPreset {
  id: PresetId;
  name: string;
  maker: string;
  /** Code printed on the film edge / canister. */
  code: string;
  iso: number | null;
  kind: "colour negative" | "slide profile" | "lens profile" | "instant" | "cine tungsten" | "reference tone";
  /** Thai description shown in the picker. */
  note: string;
  /** Canister colours for the UI. */
  canister: { body: string; band: string; text: string };

  /** White balance shift. temp: + warm / - cool. tint: + magenta / - green. Roughly -1..1. */
  wb: { temp: number; tint: number };
  /** 3x3 channel mixer, row-major: out.r = m0*r + m1*g + m2*b ... */
  matrix: number[];
  contrast: number;
  pivot: number;
  /** Black lift (faded film base). */
  fade: number;
  /** Maximum output (paper white / print density). */
  whitePoint: number;
  /** Where highlight roll-off starts, 0.55..1 (1 = none). */
  shoulder: number;
  /** Shadow toe density, 0..0.25 (higher = deeper blacks). */
  toe: number;
  saturation: number;
  bands: [HueBand, HueBand, HueBand];
  shadowTint: RGB;
  shadowAmt: number;
  highlightTint: RGB;
  highlightAmt: number;

  /** Effect strength defaults, 0..1. */
  grain: number;
  grainSize: number;
  vignette: number;
  halation: number;
  halationColor: RGB;
  bloom: number;
  border: "35mm" | "instant";
  /** Tone curves taken from a reference photo (applied on top of the neutral base grade). */
  look?: ReferenceLook;
}

const I = [1, 0, 0, 0, 1, 0, 0, 0, 1];

const NEUTRAL_BANDS: FilmPreset["bands"] = [
  { hue: 24, width: 40, shift: 0, sat: 1, lum: 0 },
  { hue: 100, width: 55, shift: 0, sat: 1, lum: 0 },
  { hue: 212, width: 50, shift: 0, sat: 1, lum: 0 },
];

/** Grade that does nothing by itself; a reference look supplies all the character. */
const neutralBase = (): Omit<FilmPreset, "id" | "name" | "maker" | "code" | "note" | "canister" | "iso" | "kind"> => ({
  wb: { temp: 0, tint: 0 },
  matrix: [1, 0, 0, 0, 1, 0, 0, 0, 1],
  contrast: 1,
  pivot: 0.5,
  fade: 0,
  whitePoint: 1,
  shoulder: 0.985,
  toe: 0,
  saturation: 1,
  bands: NEUTRAL_BANDS,
  shadowTint: [0.5, 0.5, 0.5],
  shadowAmt: 0,
  highlightTint: [0.5, 0.5, 0.5],
  highlightAmt: 0,
  grain: 0.2,
  grainSize: 1.4,
  vignette: 0.14,
  halation: 0.08,
  halationColor: [1.0, 0.42, 0.18],
  bloom: 0.1,
  border: "35mm",
});

/** Stand-in for looks imported from the user's own photos. Name and curves come from DevelopSettings.look. */
export const CUSTOM_BASE: FilmPreset = {
  id: "custom",
  name: "My Look",
  maker: "My Look",
  code: "MY LOOK",
  iso: null,
  kind: "reference tone",
  note: "โทนจากรูปอ้างอิงของคุณ",
  canister: { body: "#e3d5bb", band: "#e58a2e", text: "#2b1d14" },
  ...neutralBase(),
};

/**
 * Curves read from the supplied reference photo with the same extractor used by
 * "My Looks" (film/look.ts): tests/fixtures/reference-alpine.jpg.
 */
const ALPINE_NODES: number[][] = [
  [0, 0, 0.0086, 0.11, 0.2573, 0.4634, 0.6377, 0.8166, 0.9399, 0.96, 0.9928],
  [0.0052, 0.0153, 0.04, 0.1414, 0.319, 0.5306, 0.6992, 0.8244, 0.9321, 0.96, 0.9889],
  [0.0092, 0.0232, 0.0596, 0.1649, 0.3573, 0.5634, 0.7377, 0.8723, 0.9517, 0.9796, 0.9967],
];

export const PRESETS: FilmPreset[] = [
  {
    id: "alpine-frost",
    name: "Alpine Frost",
    maker: "Reference",
    code: "ALPINE FROST",
    iso: null,
    kind: "reference tone",
    note: "โทนจากรูปอ้างอิงของคุณ: ฟ้าสด เย็น เงาเข้ม คอนทราสต์ชัด",
    canister: { body: "#dfe9f2", band: "#2d6fb7", text: "#10243a" },
    ...neutralBase(),
    grain: 0.2,
    grainSize: 1.3,
    vignette: 0.12,
    halation: 0.06,
    bloom: 0.1,
    look: { id: "builtin-alpine-frost", name: "Alpine Frost", nodes: ALPINE_NODES, sat: 1.029, strength: 0.85 },
  },
  {
    id: "portra-400",
    name: "Portra 400",
    maker: "Kodak",
    code: "PORTRA 400 · 5",
    iso: 400,
    kind: "colour negative",
    note: "ผิวอุ่นนวล ไฮไลต์นุ่ม เขียวออกมะกอก",
    canister: { body: "#e9d7a8", band: "#c9862e", text: "#3a2412" },
    wb: { temp: 0.12, tint: 0.03 },
    matrix: [1.02, -0.01, -0.01, 0.0, 0.99, 0.01, -0.02, 0.03, 0.99],
    contrast: 0.94,
    pivot: 0.46,
    fade: 0.035,
    whitePoint: 0.975,
    shoulder: 0.66,
    toe: 0.04,
    saturation: 0.9,
    bands: [
      { hue: 24, width: 40, shift: 3, sat: 0.93, lum: 0.03 },
      { hue: 100, width: 55, shift: -14, sat: 0.74, lum: -0.02 },
      { hue: 212, width: 50, shift: -8, sat: 0.84, lum: 0.0 },
    ],
    shadowTint: [0.55, 0.47, 0.4],
    shadowAmt: 0.06,
    highlightTint: [0.62, 0.55, 0.45],
    highlightAmt: 0.05,
    grain: 0.32,
    grainSize: 1.5,
    vignette: 0.22,
    halation: 0.18,
    halationColor: [1.0, 0.42, 0.18],
    bloom: 0.18,
    border: "35mm",
  },
  {
    id: "gold-200",
    name: "Gold 200",
    maker: "Kodak",
    code: "GOLD 200 · 6",
    iso: 200,
    kind: "colour negative",
    note: "แดดบ่ายสีทอง อิ่มสีอบอุ่น ฟ้าอมเขียว",
    canister: { body: "#f2c230", band: "#b8231b", text: "#3b1607" },
    wb: { temp: 0.26, tint: -0.02 },
    matrix: [1.05, -0.02, -0.03, 0.02, 1.0, -0.02, -0.03, 0.02, 0.96],
    contrast: 1.06,
    pivot: 0.48,
    fade: 0.03,
    whitePoint: 0.97,
    shoulder: 0.7,
    toe: 0.06,
    saturation: 1.1,
    bands: [
      { hue: 28, width: 42, shift: 4, sat: 1.15, lum: 0.02 },
      { hue: 95, width: 55, shift: -18, sat: 0.92, lum: 0.0 },
      { hue: 210, width: 50, shift: -10, sat: 0.9, lum: 0.02 },
    ],
    shadowTint: [0.5, 0.44, 0.42],
    shadowAmt: 0.05,
    highlightTint: [0.68, 0.58, 0.32],
    highlightAmt: 0.11,
    grain: 0.4,
    grainSize: 1.7,
    vignette: 0.25,
    halation: 0.2,
    halationColor: [1.0, 0.48, 0.16],
    bloom: 0.2,
    border: "35mm",
  },
  {
    id: "ektar-100",
    name: "Ektar 100",
    maker: "Kodak",
    code: "EKTAR 100 · 8",
    iso: 100,
    kind: "colour negative",
    note: "สีจัดจ้าน แดงสด ฟ้าลึก เกรนละเอียดมาก",
    canister: { body: "#f4efe4", band: "#d0251f", text: "#1e1a18" },
    wb: { temp: 0.05, tint: 0.02 },
    matrix: [1.05, -0.03, -0.02, -0.02, 1.04, -0.02, -0.01, -0.04, 1.05],
    contrast: 1.1,
    pivot: 0.47,
    fade: 0.0,
    whitePoint: 1.0,
    shoulder: 0.78,
    toe: 0.1,
    saturation: 1.14,
    bands: [
      { hue: 8, width: 38, shift: -3, sat: 1.12, lum: -0.02 },
      { hue: 115, width: 50, shift: 4, sat: 1.05, lum: -0.03 },
      { hue: 218, width: 45, shift: 6, sat: 1.1, lum: -0.05 },
    ],
    shadowTint: [0.45, 0.46, 0.55],
    shadowAmt: 0.04,
    highlightTint: [0.55, 0.52, 0.5],
    highlightAmt: 0.02,
    grain: 0.12,
    grainSize: 1.0,
    vignette: 0.18,
    halation: 0.1,
    halationColor: [1.0, 0.36, 0.14],
    bloom: 0.1,
    border: "35mm",
  },
  {
    id: "pro-400h",
    name: "Pro 400H",
    maker: "Fujifilm",
    code: "PRO 400H · 2",
    iso: 400,
    kind: "colour negative",
    note: "พาสเทลโปร่ง เขียวมินต์ เงาอมฟ้า",
    canister: { body: "#dfe9e3", band: "#2f7d5c", text: "#13281f" },
    wb: { temp: -0.06, tint: -0.06 },
    matrix: [0.97, 0.03, 0.0, -0.01, 1.0, 0.01, 0.0, 0.04, 0.96],
    contrast: 0.86,
    pivot: 0.44,
    fade: 0.065,
    whitePoint: 0.985,
    shoulder: 0.62,
    toe: 0.02,
    saturation: 0.9,
    bands: [
      { hue: 18, width: 40, shift: -4, sat: 0.86, lum: 0.05 },
      { hue: 110, width: 60, shift: 22, sat: 0.88, lum: 0.03 },
      { hue: 200, width: 55, shift: -12, sat: 0.9, lum: 0.04 },
    ],
    shadowTint: [0.4, 0.52, 0.55],
    shadowAmt: 0.1,
    highlightTint: [0.5, 0.56, 0.54],
    highlightAmt: 0.05,
    grain: 0.3,
    grainSize: 1.4,
    vignette: 0.15,
    halation: 0.12,
    halationColor: [1.0, 0.5, 0.35],
    bloom: 0.24,
    border: "35mm",
  },
  {
    id: "classic-chrome",
    name: "Classic Chrome",
    maker: "Fujifilm",
    code: "CLASSIC CHROME",
    iso: null,
    kind: "slide profile",
    note: "สีหม่นแบบนิตยสาร เงาเข้ม ฟ้าอมเทา",
    canister: { body: "#3b3a36", band: "#9aa39b", text: "#ece6d8" },
    wb: { temp: 0.02, tint: 0.0 },
    matrix: [1.0, 0.02, -0.02, 0.01, 0.98, 0.01, 0.0, 0.05, 0.95],
    contrast: 1.14,
    pivot: 0.5,
    fade: 0.015,
    whitePoint: 0.98,
    shoulder: 0.72,
    toe: 0.12,
    saturation: 0.78,
    bands: [
      { hue: 12, width: 40, shift: 5, sat: 0.88, lum: -0.02 },
      { hue: 95, width: 55, shift: -10, sat: 0.66, lum: -0.04 },
      { hue: 210, width: 55, shift: -14, sat: 0.62, lum: -0.03 },
    ],
    shadowTint: [0.38, 0.5, 0.52],
    shadowAmt: 0.08,
    highlightTint: [0.58, 0.55, 0.48],
    highlightAmt: 0.04,
    grain: 0.22,
    grainSize: 1.2,
    vignette: 0.2,
    halation: 0.05,
    halationColor: [1.0, 0.45, 0.25],
    bloom: 0.08,
    border: "35mm",
  },
  {
    id: "leica-natural",
    name: "Natural Color",
    maker: "Leica",
    code: "LEICA NAT · M",
    iso: null,
    kind: "lens profile",
    note: "สีเป็นธรรมชาติ ดำลึก มิติคมแบบเลนส์ M",
    canister: { body: "#1d1c1b", band: "#c3241f", text: "#efe9df" },
    wb: { temp: 0.03, tint: 0.0 },
    matrix: [1.03, -0.02, -0.01, -0.01, 1.02, -0.01, -0.01, -0.01, 1.02],
    contrast: 1.1,
    pivot: 0.45,
    fade: 0.0,
    whitePoint: 1.0,
    shoulder: 0.8,
    toe: 0.14,
    saturation: 1.02,
    bands: [
      { hue: 22, width: 40, shift: 2, sat: 1.0, lum: 0.02 },
      { hue: 105, width: 55, shift: -4, sat: 0.94, lum: -0.02 },
      { hue: 215, width: 50, shift: 0, sat: 1.02, lum: -0.02 },
    ],
    shadowTint: [0.5, 0.49, 0.48],
    shadowAmt: 0.03,
    highlightTint: [0.53, 0.51, 0.48],
    highlightAmt: 0.02,
    grain: 0.08,
    grainSize: 1.0,
    vignette: 0.3,
    halation: 0.0,
    halationColor: [1.0, 0.45, 0.25],
    bloom: 0.06,
    border: "35mm",
  },
  {
    id: "polaroid",
    name: "Vintage Instant",
    maker: "Polaroid",
    code: "INSTANT 600",
    iso: 600,
    kind: "instant",
    note: "ซีดจางนุ่ม เงาเขียวฟ้า ไฮไลต์ครีม",
    canister: { body: "#f5f0e6", band: "#2a2826", text: "#2a2826" },
    wb: { temp: 0.1, tint: -0.05 },
    matrix: [0.94, 0.06, 0.0, 0.03, 0.92, 0.05, 0.04, 0.08, 0.88],
    contrast: 0.8,
    pivot: 0.5,
    fade: 0.13,
    whitePoint: 0.93,
    shoulder: 0.6,
    toe: 0.0,
    saturation: 0.8,
    bands: [
      { hue: 15, width: 40, shift: 10, sat: 0.95, lum: 0.02 },
      { hue: 105, width: 60, shift: 25, sat: 0.8, lum: 0.0 },
      { hue: 210, width: 55, shift: -18, sat: 0.72, lum: 0.03 },
    ],
    shadowTint: [0.36, 0.52, 0.5],
    shadowAmt: 0.16,
    highlightTint: [0.66, 0.6, 0.46],
    highlightAmt: 0.12,
    grain: 0.28,
    grainSize: 1.8,
    vignette: 0.45,
    halation: 0.06,
    halationColor: [1.0, 0.6, 0.4],
    bloom: 0.3,
    border: "instant",
  },
  {
    id: "cinestill-800t",
    name: "800T",
    maker: "Cinestill",
    code: "800T · TUNGSTEN",
    iso: 800,
    kind: "cine tungsten",
    note: "ฟิล์มหนังกลางคืน โทนเย็น แสงไฟเรืองแดง",
    canister: { body: "#1b2430", band: "#e2402b", text: "#f2ece0" },
    wb: { temp: -0.34, tint: -0.04 },
    matrix: [1.04, -0.02, -0.02, -0.02, 1.02, 0.0, -0.02, 0.0, 1.04],
    contrast: 1.06,
    pivot: 0.42,
    fade: 0.03,
    whitePoint: 0.98,
    shoulder: 0.64,
    toe: 0.07,
    saturation: 1.02,
    bands: [
      { hue: 10, width: 40, shift: -4, sat: 1.18, lum: 0.0 },
      { hue: 110, width: 55, shift: 15, sat: 0.82, lum: -0.03 },
      { hue: 205, width: 55, shift: -6, sat: 1.06, lum: 0.0 },
    ],
    shadowTint: [0.38, 0.48, 0.58],
    shadowAmt: 0.12,
    highlightTint: [0.64, 0.52, 0.42],
    highlightAmt: 0.06,
    grain: 0.5,
    grainSize: 1.9,
    vignette: 0.25,
    halation: 0.75,
    halationColor: [1.0, 0.18, 0.08],
    bloom: 0.26,
    border: "35mm",
  },
];

export const PRESET_MAP: Record<PresetId, FilmPreset> = Object.fromEntries(
  [...PRESETS, CUSTOM_BASE].map((p) => [p.id, p]),
) as Record<PresetId, FilmPreset>;

export const getPreset = (id: PresetId): FilmPreset => PRESET_MAP[id] ?? PRESET_MAP["portra-400"];

export const IDENTITY_MATRIX = I;
