// Checks every film preset against the traits documented for the real stock (see README, "Colour science").
// Needs /tmp/probe.json from `node tools/probe.mjs`. Usage: node tools/grade-spec.mjs
import fs from "node:fs";
const D = JSON.parse(fs.readFileSync("/tmp/probe.json", "utf8"));
const IN = D.__in;
const luma = ([r, g, b]) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
const hsv = ([r, g, b]) => { r /= 255; g /= 255; b /= 255; const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn; let h = 0; if (d > 1e-9) { if (mx === r) h = ((g - b) / d) % 6; else if (mx === g) h = (b - r) / d + 2; else h = (r - g) / d + 4; h *= 60; if (h < 0) h += 360; } return [h, mx ? d / mx : 0, mx]; };
const CHROMA = ["skinL", "skinM", "skinD", "foliage", "grass", "sky", "deepblue", "red", "orange", "yellow", "cyan", "magenta", "teal"];
const meanSat = (p) => CHROMA.reduce((a, k) => a + hsv(p[k])[1] / hsv(IN[k])[1], 0) / CHROMA.length;
const m = (id) => {
  const p = D[id];
  const cast = (k) => p[k][0] - p[k][2];
  return {
    black: luma(p.black5), white: luma(p.white95), g18: luma(p.gray18), spread: luma(p.gray75) - luma(p.gray18),
    castB: cast("black5"), castM: cast("gray50"), castW: cast("white95"),
    blackBR: p.black5[2] - p.black5[0], blackGR: p.black5[1] - p.black5[0], whiteRG: p.white95[0] - p.white95[1],
    skinH: hsv(p.skinM)[0], skinS: hsv(p.skinM)[1] * 100, skinPale: hsv(p.skinM)[1] / hsv(IN.skinM)[1],
    folH: hsv(p.foliage)[0], grassH: hsv(p.grass)[0], folS: hsv(p.foliage)[1] / hsv(IN.foliage)[1], grassS: hsv(p.grass)[1] / hsv(IN.grass)[1],
    skyS: hsv(p.sky)[1] / hsv(IN.sky)[1], skyH: hsv(p.sky)[0], blueS: hsv(p.deepblue)[1] / hsv(IN.deepblue)[1],
    redS: hsv(p.red)[1] * 100, orangeS: hsv(p.orange)[1] * 100, sat: meanSat(p),
  };
};
const IN_SPREAD = luma(IN.gray75) - luma(IN.gray18);
const R = (lo, hi) => [lo, hi];
const SPEC = {
  "portra-400": { black: R(16, 30), white: R(232, 248), g18: R(112, 128), castM: R(0, 8), castW: R(0, 10), skinH: R(22, 28), skinS: R(36, 48), folH: R(-999, 82), folS: R(0, 0.88), skyS: R(0, 0.88), sat: R(0.78, 0.98) },
  "gold-200": { white: R(232, 248), castW: R(18, 34), castM: R(6, 14), skinH: R(26, 32), skinS: R(55, 80), redS: R(80, 95), grassS: R(0.95, 1.3), skyH: R(0, 208), sat: R(1.0, 1.2) },
  "ektar-100": { black: R(0, 14), white: R(240, 256), skinH: R(18, 25), redS: R(82, 96), blueS: R(1.0, 1.4), sat: R(1.1, 1.32), spread: R(IN_SPREAD * 1.05, 999) },
  "pro-400h": { black: R(16, 32), white: R(238, 256), castM: R(-5, 2), skinS: R(25, 42), skinH: R(20, 26), folH: R(92, 999), grassH: R(124, 999), blackBR: R(2, 99), sat: R(0.8, 1.0) },
  "classic-chrome": { black: R(0, 16), white: R(236, 256), castM: R(-4, 4), blackBR: R(2, 99), sat: R(0.6, 0.9), grassS: R(0, 0.62), blueS: R(0, 0.95), spread: R(IN_SPREAD * 1.08, 999) },
  "leica-natural": { black: R(0, 12), white: R(242, 256), castM: R(-6, 6), skinH: R(22, 27), sat: R(0.95, 1.1) },
  polaroid: { black: R(28, 50), white: R(225, 245), blackGR: R(3, 99), whiteRG: R(6, 99), sat: R(0.75, 0.92) },
  "cinestill-800t": { castM: R(-99, -10), folH: R(100, 999), blackBR: R(6, 99), white: R(225, 246), spread: R(0, IN_SPREAD * 1.0) },
};
let bad = 0, total = 0;
for (const id of D.__ids) {
  const s = SPEC[id];
  if (!s) continue;
  const v = m(id);
  const lines = [];
  for (const [k, [lo, hi]] of Object.entries(s)) {
    total++;
    const ok = v[k] >= lo && v[k] <= hi;
    if (!ok) { bad++; lines.push(`  ✗ ${k} = ${v[k].toFixed(2)} (want ${lo > -900 ? lo.toFixed(2) : "…"}–${hi < 900 ? hi.toFixed(2) : "…"})`); }
  }
  console.log(`${lines.length ? "✗" : "✓"} ${id}  black ${v.black.toFixed(0)} white ${v.white.toFixed(0)} cast(B/M/W) ${v.castB.toFixed(0)}/${v.castM.toFixed(0)}/${v.castW.toFixed(0)} skin ${v.skinH.toFixed(0)}°/${v.skinS.toFixed(0)}% sat× ${v.sat.toFixed(2)}`);
  lines.forEach((l) => console.log(l));
}
console.log(`\n${total - bad}/${total} trait checks pass`);
process.exit(bad ? 1 : 0);
