// Prints how each film preset moves a chart of known patches. Usage: node tools/probe.mjs [presetId ...]
import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";
const require = createRequire("/opt/npm-tools/node_modules/x.js");
const { chromium } = require("playwright");
const { build } = require("esbuild");
const root = path.resolve(import.meta.dirname, "..");
const outFile = "/tmp/probe-bundle.js";
await build({ entryPoints: [path.join(root, "tools/probe-entry.ts")], bundle: true, outfile: outFile, format: "iife", logLevel: "error" });
const browser = await chromium.launch({ args: ["--enable-unsafe-swiftshader", "--use-gl=angle", "--use-angle=swiftshader", "--ignore-gpu-blocklist"] });
const page = await browser.newPage();
await page.setContent("<html><body></body></html>");
await page.addScriptTag({ content: fs.readFileSync(outFile, "utf8") });
const want = process.argv.slice(2);
const data = await page.evaluate((want) => {
  const ids = want.length ? want : window.IDS;
  const o = {};
  for (const id of ids) o[id] = window.probe(id);
  o.__ids = ids; o.__patches = window.PATCHES.map((p) => p[0]); o.__in = Object.fromEntries(window.PATCHES);
  return o;
}, want);
await browser.close();
fs.writeFileSync("/tmp/probe.json", JSON.stringify(data));
const hsv = ([r, g, b]) => { r/=255; g/=255; b/=255; const mx=Math.max(r,g,b), mn=Math.min(r,g,b), d=mx-mn; let h=0; if(d>1e-9){ if(mx===r) h=((g-b)/d)%6; else if(mx===g) h=(b-r)/d+2; else h=(r-g)/d+4; h*=60; if(h<0) h+=360;} return [h, mx?d/mx:0, mx]; };
const luma = ([r,g,b]) => 0.2126*r+0.7152*g+0.0722*b;
for (const id of data.__ids) {
  console.log(`\n== ${id}`);
  console.log("patch      in→out RGB                  ΔL    hue(in→out)   sat(in→out)");
  for (const p of data.__patches) {
    const i = data.__in[p], o = data[id][p];
    const hi = hsv(i), ho = hsv(o);
    let dh = ho[0]-hi[0]; if (dh>180) dh-=360; if (dh<-180) dh+=360;
    console.log(p.padEnd(9), `${i.join(",").padEnd(12)}→ ${o.join(",").padEnd(12)}`, (luma(o)-luma(i)).toFixed(0).padStart(5), `  ${hi[0].toFixed(0).padStart(3)}→${ho[0].toFixed(0).padStart(3)} (${dh>=0?"+":""}${dh.toFixed(0)})`, `  ${(hi[1]*100).toFixed(0).padStart(3)}→${(ho[1]*100).toFixed(0).padStart(3)}`);
  }
}
