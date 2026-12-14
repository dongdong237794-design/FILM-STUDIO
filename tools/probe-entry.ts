import { developToCanvas } from "../src/film/process";
import { PRESETS } from "../src/film/presets";
import { DEFAULT_EFFECTS, NEUTRAL_ADJUST } from "../src/types";

export const PATCHES: [string, [number, number, number]][] = [
  ["black5", [13, 13, 13]], ["gray18", [118, 118, 118]], ["gray50", [128, 128, 128]], ["gray75", [191, 191, 191]], ["white95", [242, 242, 242]],
  ["skinL", [232, 184, 154]], ["skinM", [198, 140, 100]], ["skinD", [120, 80, 55]],
  ["foliage", [94, 122, 60]], ["grass", [60, 150, 60]], ["sky", [100, 150, 210]], ["deepblue", [40, 70, 160]],
  ["red", [190, 40, 40]], ["orange", [230, 130, 40]], ["yellow", [230, 200, 50]],
  ["cyan", [60, 190, 200]], ["magenta", [190, 60, 150]], ["teal", [30, 120, 120]],
];

export function probe(presetId: string, extra: Record<string, unknown> = {}) {
  const cell = 16;
  const c = document.createElement("canvas");
  c.width = cell * PATCHES.length;
  c.height = cell;
  const g = c.getContext("2d")!;
  PATCHES.forEach(([, [r, gg, b]], i) => {
    g.fillStyle = `rgb(${r},${gg},${b})`;
    g.fillRect(i * cell, 0, cell, cell);
  });
  const settings: any = {
    preset: presetId,
    effects: { ...DEFAULT_EFFECTS, grain: false, vignette: false, halation: false, bloom: false, lightLeak: false, vintage: false },
    adjust: { ...NEUTRAL_ADJUST },
    exposure: 0, seed: 1, takenAt: 0, frameNo: 1, ...extra,
  };
  const out = developToCanvas(c, settings);
  const ctx = out.getContext("2d")!;
  const res: Record<string, number[]> = {};
  PATCHES.forEach(([name], i) => {
    const d = ctx.getImageData(i * cell + cell / 2, cell / 2, 1, 1).data;
    res[name] = [d[0], d[1], d[2]];
  });
  return res;
}
export const IDS = PRESETS.map((p) => p.id);
(window as any).probe = probe;
(window as any).IDS = IDS;
(window as any).PATCHES = PATCHES;
export function render(img: HTMLImageElement, presetId: string) {
  const c = document.createElement("canvas");
  c.width = 480; c.height = 360;
  c.getContext("2d")!.drawImage(img, 0, 0, 480, 360);
  const settings: any = {
    preset: presetId,
    effects: { ...DEFAULT_EFFECTS, grain: false, vignette: true, halation: true, bloom: true, lightLeak: false, vintage: false },
    adjust: { ...NEUTRAL_ADJUST }, exposure: 0, seed: 1, takenAt: 0, frameNo: 1,
  };
  return developToCanvas(c, settings);
}
(window as any).render = render;
