import type { DevelopSettings, PresetId, ReferenceLook, SavedLook } from "../types";
import { getPreset, type FilmPreset } from "./presets";

/** The picker deals in plain strings: a built-in preset id, or "look:<id>" for a look imported from a photo. */
export const LOOK_PREFIX = "look:";
export const DEFAULT_SELECTION = "portra-400";

export interface Resolved {
  preset: PresetId;
  look?: ReferenceLook;
}

export function resolveSelection(id: string, looks: SavedLook[]): Resolved {
  if (id.startsWith(LOOK_PREFIX)) {
    const l = looks.find((x) => x.id === id.slice(LOOK_PREFIX.length));
    if (l) {
      const { id: lid, name, nodes, sat, strength } = l;
      return { preset: "custom", look: { id: lid, name, nodes, sat, strength } };
    }
    return { preset: DEFAULT_SELECTION as PresetId };
  }
  return { preset: (getPreset(id as PresetId).id === id ? id : DEFAULT_SELECTION) as PresetId };
}

export const selectionOf = (s: Pick<DevelopSettings, "preset" | "look">) =>
  s.preset === "custom" && s.look ? LOOK_PREFIX + s.look.id : s.preset;

/** Display facts for a photo or live setting, built-in or imported. */
export function presetInfo(s: Pick<DevelopSettings, "preset" | "look">): FilmPreset & { look?: ReferenceLook } {
  const p = getPreset(s.preset);
  if (s.preset === "custom" && s.look) {
    return { ...p, name: s.look.name, code: s.look.name.toUpperCase().slice(0, 18), look: s.look };
  }
  return p;
}
