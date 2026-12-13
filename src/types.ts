export type PresetId =
  | "classic-chrome"
  | "pro-400h"
  | "portra-400"
  | "gold-200"
  | "ektar-100"
  | "leica-natural"
  | "polaroid"
  | "cinestill-800t"
  | "alpine-frost"
  | "custom";

/**
 * A tone extracted from a reference photo: per-channel tone curves sampled at
 * fixed input levels (see film/look.ts) plus a saturation factor.
 */
export interface ReferenceLook {
  id: string;
  name: string;
  /** 3 channels (R,G,B) x NODE_X.length output levels, 0..1 */
  nodes: number[][];
  /** Saturation multiplier at full strength; 0 means the reference is black & white. */
  sat: number;
  /** 0..1 blend between untouched and fully matched */
  strength: number;
}

/** A look the user saved from one of their own reference photos. */
export interface SavedLook extends ReferenceLook {
  createdAt: number;
  /** Small JPEG of the reference photo, shown on the film canister. */
  thumb: Blob;
}

/** Effects that can be toggled on the camera and in the editor. */
export interface EffectToggles {
  grain: boolean;
  vignette: boolean;
  halation: boolean;
  lightLeak: boolean;
  bloom: boolean;
  vintage: boolean;
  border: boolean;
  date: boolean;
}

/** Post-capture adjustments. All are -100..100 (0 = neutral) except grain/vignette which are 0..100 absolute. */
export interface Adjustments {
  brightness: number;
  contrast: number;
  saturation: number;
  temperature: number;
  tint: number;
  highlights: number;
  shadows: number;
  /** null = use the film preset default */
  grain: number | null;
  vignette: number | null;
}

/** How the shot was made, shown in the viewer like the data back of a camera. */
export interface ShotInfo {
  mode: "A" | "M" | "S" | "I";
  /** Shutter speed in seconds, when known. */
  ss?: number;
  iso?: number;
  /** White balance in Kelvin; null = auto. */
  wb?: number | null;
  flash?: boolean;
  lens?: string;
}

/** Everything needed to reproduce a processed photo from its raw frame. */
export interface DevelopSettings {
  /** Camera settings at the moment of the shot (display only). */
  shot?: ShotInfo;
  preset: PresetId;
  /** Present when preset === "custom": snapshot of the look so old photos stay editable if the look is deleted. */
  look?: ReferenceLook;
  effects: EffectToggles;
  adjust: Adjustments;
  /** Exposure compensation in EV applied in software (hardware EV is already in the raw frame). */
  exposure: number;
  /** Random seed so grain / light leak are stable for a given photo. */
  seed: number;
  /** Capture date used for the timestamp. */
  takenAt: number;
  frameNo: number;
}

export interface PhotoRecord {
  id: string;
  createdAt: number;
  updatedAt: number;
  rollId: string;
  frameNo: number;
  width: number;
  height: number;
  settings: DevelopSettings;
  /** Unprocessed camera frame (JPEG). Kept so the photo can be re-developed in the editor. */
  raw: Blob;
  /** Final film-processed image (JPEG). This is what is downloaded. */
  processed: Blob;
  thumb: Blob;
  /** Settings at capture time, so the editor can revert. */
  original: DevelopSettings;
}

export interface RollState {
  id: string;
  size: number;
  shot: number;
  preset: string;
  startedAt: number;
}

export const DEFAULT_EFFECTS: EffectToggles = {
  grain: true,
  vignette: true,
  halation: true,
  lightLeak: false,
  bloom: true,
  vintage: false,
  border: false,
  date: false,
};

export const NEUTRAL_ADJUST: Adjustments = {
  brightness: 0,
  contrast: 0,
  saturation: 0,
  temperature: 0,
  tint: 0,
  highlights: 0,
  shadows: 0,
  grain: null,
  vignette: null,
};
