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
  /** Six hue bands in this order: red, orange (skin), yellow, green, cyan/teal, blue. Hue centres are fixed; each film tunes shift, sat, lum. */
  bands: [HueBand, HueBand, HueBand, HueBand, HueBand, HueBand];
  /** Saturation multiplier in the deepest shadows / brightest highlights (1 = same as the mid-tones). */
  satShadow: number;
  satHigh: number;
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

const HUES = [4, 28, 58, 112, 182, 226] as const;
const WIDTHS = [30, 30, 34, 52, 44, 50] as const;
/** Build the six bands from per-band [shift, sat, lum] triples (red, orange, yellow, green, cyan, blue). */
const bands = (v: [number, number, number][]): FilmPreset["bands"] =>
  v.map(([shift, sat, lum], i) => ({ hue: HUES[i], width: WIDTHS[i], shift, sat, lum })) as FilmPreset["bands"];

const NEUTRAL_BANDS: FilmPreset["bands"] = bands([[0, 1, 0], [0, 1, 0], [0, 1, 0], [0, 1, 0], [0, 1, 0], [0, 1, 0]]);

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
  satShadow: 1,
  satHigh: 1,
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
    note: "ผิวอุ่นนวลเหมือนมีแสงเรือง คอนทราสต์นุ่ม เขียวอมมะกอก ไฮไลต์ไม่ไหม้",
    canister: { body: "#e9d7a8", band: "#c9862e", text: "#3a2412" },
    wb: { temp: 0.14, tint: 0.02 },
    matrix: [1.02, -0.01, -0.01, 0.0, 0.99, 0.01, -0.02, 0.03, 0.99],
    contrast: 0.95,
    pivot: 0.47,
    fade: 0.03,
    whitePoint: 1.0,
    shoulder: 0.8,
    toe: 0.03,
    saturation: 1.08,
    satShadow: 0.92,
    satHigh: 0.9,
    bands: bands([
      [2, 0.95, 0],
      [2, 0.94, 0.02],
      [-4, 0.9, 0],
      [-14, 0.8, 0.0],
      [-6, 0.85, 0],
      [-6, 0.88, 0.0],
    ]),
    shadowTint: [0.55, 0.48, 0.42],
    shadowAmt: 0.05,
    highlightTint: [0.6, 0.54, 0.5],
    highlightAmt: 0.045,
    grain: 0.3,
    grainSize: 1.4,
    vignette: 0.18,
    halation: 0.07,
    halationColor: [1.0, 0.45, 0.2],
    bloom: 0.1,
    border: "35mm",
  },
  {
    id: "gold-200",
    name: "Gold 200",
    maker: "Kodak",
    code: "GOLD 200 · 6",
    iso: 200,
    kind: "colour negative",
    note: "แดดบ่ายสีทอง ขาวอมเหลือง แดง/ส้มจัด เขียวสด ฟ้าสว่างอมเขียว เกรนเด่น",
    canister: { body: "#f2c230", band: "#b8231b", text: "#3b1607" },
    wb: { temp: 0.21, tint: -0.01 },
    matrix: [1.05, -0.02, -0.03, 0.02, 1.0, -0.02, -0.03, 0.02, 0.96],
    contrast: 1.05,
    pivot: 0.48,
    fade: 0.025,
    whitePoint: 0.98,
    shoulder: 0.72,
    toe: 0.06,
    saturation: 1.06,
    satShadow: 0.9,
    satHigh: 0.88,
    bands: bands([
      [0, 1.1, -0.01],
      [2, 1.07, 0.01],
      [0, 1.08, 0.01],
      [-12, 1.0, -0.01],
      [-4, 0.95, 0.02],
      [-8, 0.92, 0.03],
    ]),
    shadowTint: [0.5, 0.45, 0.42],
    shadowAmt: 0.04,
    highlightTint: [0.68, 0.58, 0.32],
    highlightAmt: 0.07,
    grain: 0.4,
    grainSize: 1.7,
    vignette: 0.24,
    halation: 0.1,
    halationColor: [1.0, 0.48, 0.16],
    bloom: 0.16,
    border: "35mm",
  },
  {
    id: "ektar-100",
    name: "Ektar 100",
    maker: "Kodak",
    code: "EKTAR 100 · 8",
    iso: 100,
    kind: "colour negative",
    note: "สีจัดแต่ไม่ฉูดฉาด แดงสด ฟ้าลึก ดำเข้ม คอนทราสต์สูง เกรนแทบไม่เห็น",
    canister: { body: "#f4efe4", band: "#d0251f", text: "#1e1a18" },
    wb: { temp: 0.03, tint: 0.01 },
    matrix: [1.05, -0.03, -0.02, -0.02, 1.04, -0.02, -0.01, -0.04, 1.05],
    contrast: 1.12,
    pivot: 0.47,
    fade: 0.0,
    whitePoint: 1.0,
    shoulder: 0.78,
    toe: 0.1,
    saturation: 1.1,
    satShadow: 0.92,
    satHigh: 0.9,
    bands: bands([
      [-3, 1.04, -0.02],
      [-4, 1.05, 0],
      [-2, 1.08, 0],
      [2, 1.08, -0.03],
      [2, 1.08, -0.03],
      [4, 1.12, -0.05],
    ]),
    shadowTint: [0.45, 0.46, 0.55],
    shadowAmt: 0.035,
    highlightTint: [0.55, 0.52, 0.5],
    highlightAmt: 0.02,
    grain: 0.1,
    grainSize: 1.0,
    vignette: 0.16,
    halation: 0.04,
    halationColor: [1.0, 0.36, 0.14],
    bloom: 0.08,
    border: "35mm",
  },
  {
    id: "pro-400h",
    name: "Pro 400H",
    maker: "Fujifilm",
    code: "PRO 400H · 2",
    iso: 400,
    kind: "colour negative",
    note: "เป็นกลาง โปร่ง พาสเทล ผิวซีดเย็น เขียวมินต์ ฟ้าลึก เงาอมเขียวฟ้า",
    canister: { body: "#dfe9e3", band: "#2f7d5c", text: "#13281f" },
    wb: { temp: -0.04, tint: -0.04 },
    matrix: [0.98, 0.02, 0.0, -0.01, 1.0, 0.01, 0.0, 0.03, 0.97],
    contrast: 0.96,
    pivot: 0.6,
    fade: 0.03,
    whitePoint: 1.0,
    shoulder: 0.88,
    toe: 0.02,
    saturation: 1.06,
    satShadow: 0.88,
    satHigh: 0.8,
    bands: bands([
      [-2, 0.9, 0.02],
      [-3, 0.82, 0.04],
      [4, 0.9, 0.03],
      [14, 1.0, -0.02],
      [2, 1.0, -0.02],
      [-6, 1.05, -0.03],
    ]),
    shadowTint: [0.4, 0.52, 0.55],
    shadowAmt: 0.09,
    highlightTint: [0.5, 0.56, 0.54],
    highlightAmt: 0.04,
    grain: 0.26,
    grainSize: 1.2,
    vignette: 0.14,
    halation: 0.05,
    halationColor: [1.0, 0.5, 0.35],
    bloom: 0.2,
    border: "35mm",
  },
  {
    id: "classic-chrome",
    name: "Classic Chrome",
    maker: "Fujifilm",
    code: "CLASSIC CHROME",
    iso: null,
    kind: "slide profile",
    note: "ลุคนิตยสารยุคเก่า สีหม่นนิ่ง มาเจนต้าถูกกด เงาเย็น โทนแข็ง",
    canister: { body: "#3b3a36", band: "#9aa39b", text: "#ece6d8" },
    wb: { temp: -0.04, tint: -0.03 },
    matrix: [1.0, 0.02, -0.02, 0.01, 0.98, 0.01, 0.0, 0.05, 0.95],
    contrast: 1.22,
    pivot: 0.52,
    fade: 0.012,
    whitePoint: 0.985,
    shoulder: 0.74,
    toe: 0.12,
    saturation: 0.9,
    satShadow: 0.9,
    satHigh: 0.85,
    bands: bands([
      [3, 0.92, -0.03],
      [2, 0.85, -0.02],
      [-4, 0.7, -0.02],
      [-8, 0.52, -0.07],
      [-6, 0.7, -0.03],
      [-4, 0.84, -0.05],
    ]),
    shadowTint: [0.4, 0.5, 0.54],
    shadowAmt: 0.08,
    highlightTint: [0.56, 0.55, 0.5],
    highlightAmt: 0.03,
    grain: 0.2,
    grainSize: 1.2,
    vignette: 0.2,
    halation: 0.02,
    halationColor: [1.0, 0.45, 0.25],
    bloom: 0.06,
    border: "35mm",
  },
  {
    id: "leica-natural",
    name: "Natural Color",
    maker: "Leica",
    code: "LEICA NAT · M",
    iso: null,
    kind: "lens profile",
    note: "สีเป็นธรรมชาติ ดำลึก คมแบบเลนส์ M ไม่แต่งเกินจริง",
    canister: { body: "#1d1c1b", band: "#c3241f", text: "#efe9df" },
    wb: { temp: 0.03, tint: 0.0 },
    matrix: [1.03, -0.02, -0.01, -0.01, 1.02, -0.01, -0.01, -0.01, 1.02],
    contrast: 1.1,
    pivot: 0.45,
    fade: 0.0,
    whitePoint: 1.0,
    shoulder: 0.82,
    toe: 0.14,
    saturation: 0.96,
    satShadow: 0.95,
    satHigh: 0.92,
    bands: bands([
      [0, 1.02, 0],
      [1, 1.0, 0.01],
      [0, 0.98, 0],
      [-3, 0.95, -0.02],
      [0, 1.0, -0.02],
      [0, 1.03, -0.03],
    ]),
    shadowTint: [0.5, 0.49, 0.48],
    shadowAmt: 0.03,
    highlightTint: [0.53, 0.51, 0.48],
    highlightAmt: 0.02,
    grain: 0.08,
    grainSize: 1.0,
    vignette: 0.3,
    halation: 0.0,
    halationColor: [1.0, 0.45, 0.25],
    bloom: 0.05,
    border: "35mm",
  },
  {
    id: "polaroid",
    name: "Vintage Instant",
    maker: "Polaroid",
    code: "INSTANT 600",
    iso: 600,
    kind: "instant",
    note: "คอนทราสต์จัดแต่ช่วงสีแคบ ไฮไลต์อมชมพู เงาอมเขียว อุ่น มีฝ้านุ่ม",
    canister: { body: "#f5f0e6", band: "#2a2826", text: "#2a2826" },
    wb: { temp: 0.16, tint: -0.02 },
    matrix: [0.95, 0.05, 0.0, 0.03, 0.93, 0.04, 0.03, 0.07, 0.9],
    contrast: 1.08,
    pivot: 0.5,
    fade: 0.1,
    whitePoint: 0.95,
    shoulder: 0.6,
    toe: 0.08,
    saturation: 1.08,
    satShadow: 0.85,
    satHigh: 0.85,
    bands: bands([
      [4, 0.95, 0],
      [7, 1.0, 0.03],
      [2, 0.9, 0],
      [24, 0.85, 0.02],
      [-4, 0.8, 0.02],
      [-14, 0.85, 0.05],
    ]),
    shadowTint: [0.36, 0.52, 0.48],
    shadowAmt: 0.14,
    highlightTint: [0.68, 0.56, 0.5],
    highlightAmt: 0.12,
    grain: 0.26,
    grainSize: 1.8,
    vignette: 0.42,
    halation: 0.03,
    halationColor: [1.0, 0.6, 0.4],
    bloom: 0.2,
    border: "instant",
  },
  {
    id: "cinestill-800t",
    name: "800T",
    maker: "Cinestill",
    code: "800T · TUNGSTEN",
    iso: 800,
    kind: "cine tungsten",
    note: "ฟิล์มหนังกลางคืน เย็นอมฟ้าเขียวในแสงวัน โทนนุ่มละเอียด ไฟมีรัศมีแดง",
    canister: { body: "#1b2430", band: "#e2402b", text: "#f2ece0" },
    wb: { temp: -0.3, tint: -0.03 },
    matrix: [1.04, -0.02, -0.02, -0.02, 1.02, 0.0, -0.02, 0.0, 1.04],
    contrast: 0.98,
    pivot: 0.44,
    fade: 0.03,
    whitePoint: 0.98,
    shoulder: 0.64,
    toe: 0.05,
    saturation: 1.0,
    satShadow: 0.9,
    satHigh: 0.85,
    bands: bands([
      [-3, 1.15, 0],
      [0, 1.0, 0],
      [6, 0.9, -0.02],
      [14, 0.85, -0.02],
      [0, 1.0, 0],
      [-4, 1.05, 0],
    ]),
    shadowTint: [0.38, 0.5, 0.6],
    shadowAmt: 0.1,
    highlightTint: [0.64, 0.52, 0.42],
    highlightAmt: 0.06,
    grain: 0.45,
    grainSize: 1.8,
    vignette: 0.25,
    halation: 0.8,
    halationColor: [1.0, 0.15, 0.06],
    bloom: 0.24,
    border: "35mm",
  },
];

export const PRESET_MAP: Record<PresetId, FilmPreset> = Object.fromEntries(
  [...PRESETS, CUSTOM_BASE].map((p) => [p.id, p]),
) as Record<PresetId, FilmPreset>;

export const getPreset = (id: PresetId): FilmPreset => PRESET_MAP[id] ?? PRESET_MAP["portra-400"];

export const IDENTITY_MATRIX = I;
