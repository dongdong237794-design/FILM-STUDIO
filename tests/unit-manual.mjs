// Unit tests for src/camera/manual.ts (pure maths). Run: node tests/unit-manual.mjs
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
const esbuild = createRequire(import.meta.url)(process.env.ESBUILD ?? "/opt/npm-tools/node_modules/esbuild");
const out = path.join(os.tmpdir(), "manual.test.mjs");
await esbuild.build({ entryPoints: [new URL("../src/camera/manual.ts", import.meta.url).pathname], bundle: true, format: "esm", outfile: out, logLevel: "silent" });
const m = await import(pathToFileURL(out).href + "?" + Date.now());
let pass = 0, fail = 0;
const ok = (c, n, d = "") => (c ? (pass++, console.log("  ✓", n, d)) : (fail++, console.log("  ✗", n, d)));

// ladders respect the camera's range (exposureTime in 100 µs units: 1..2000 = 1/10000 s .. 0.2 s)
const ss = m.ssSteps({ min: 1, max: 2000 });
ok(ss[0] === 1 / 8000 && ss[ss.length - 1] <= 0.2 + 1e-9, "SS ladder clipped to the hardware range", `${m.ssLabel(ss[0])} … ${m.ssLabel(ss[ss.length - 1])}`);
ok(m.ssSteps(null).length === 0, "no exposureTime range → no SS ladder");
ok(m.isoSteps({ min: 50, max: 3200 }).join() === "50,64,80,100,125,160,200,250,320,400,500,640,800,1000,1250,1600,2000,2500,3200", "ISO ladder in 1/3 stops");
ok(m.ssLabel(1 / 125) === "1/125" && m.ssLabel(0.5) === '0.5"' && m.ssLabel(2) === "2s" && m.ssLabel(1 / 4000) === "1/4000", "shutter labels");
ok(m.toExposureUnits(1 / 125) === 80 && Math.abs(m.fromExposureUnits(80) - 0.008) < 1e-12, "exposureTime uses 100 µs units");
ok(m.wbSteps({ min: 2850, max: 7600 }).join() === "3000,3250,3500,3750,4000,4250,4500,4750,5000,5250,5500,5750,6000,6250,6500,6750,7000,7250,7500", "WB ladder in 250 K steps");
ok(m.wbToTemperature(5500) === 0 && m.wbToTemperature(8500) === 100 && m.wbToTemperature(2500) === -100, "software WB maps Kelvin to editor temperature");
ok(m.nearest(ss, 1 / 130) === ss.indexOf(1 / 125), "nearest step");

// metering: the free parameter converges on the target brightness (display luma ~ exposure^(1/2.2))
const sim = (start, ev, scene) => {
  let cur = start;
  for (let i = 0; i < 60; i++) {
    const luma = Math.min(1, Math.pow(cur * scene, 1 / 2.2));
    const n = m.meterStep({ luma, ev, current: cur, min: 50, max: 3200 });
    if (n === null) break;
    cur = n;
  }
  return Math.min(1, Math.pow(cur * scene, 1 / 2.2));
};
const target = (ev) => 0.4 * Math.pow(2, ev / 2.2);
const dark = sim(100, 0, 0.0004), bright = sim(3200, 0, 0.00005);
ok(Math.abs(dark - target(0)) < 0.06, "dark scene: ISO rises until the picture reaches the target", dark.toFixed(2));
ok(Math.abs(bright - target(0)) < 0.06, "bright start: ISO falls to the target", bright.toFixed(2));
ok(sim(400, 1, 0.0009) > sim(400, -1, 0.0009), "EV bias moves the metered result");
ok(m.meterStep({ luma: 0.4, ev: 0, current: 400, min: 50, max: 3200 }) === null, "on target → no change (no hunting)");
ok(m.meterStep({ luma: 0.01, ev: 0, current: 3200, min: 50, max: 3200 }) === null, "already at the ISO ceiling → no change");
const mean = m.meanLuma(new Uint8ClampedArray([255, 255, 255, 255, 0, 0, 0, 255]));
ok(Math.abs(mean - 0.5) < 1e-9, "mean luma");
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
