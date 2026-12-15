// Same sky/skin/foliage distance the e2e uses, computed on scene.png without the camera. Needs /tmp/probe-bundle.js.
import { createRequire } from "node:module";
import fs from "node:fs";
const require = createRequire("/opt/npm-tools/node_modules/x.js");
const { chromium } = require("playwright");
const browser = await chromium.launch({ args: ["--enable-unsafe-swiftshader", "--use-gl=angle", "--use-angle=swiftshader", "--ignore-gpu-blocklist"] });
const page = await browser.newPage();
await page.setContent("<body></body>");
await page.addScriptTag({ content: fs.readFileSync("/tmp/probe-bundle.js", "utf8") });
const b64 = fs.readFileSync(new URL("../tests/fixtures/scene.png", import.meta.url)).toString("base64");
const stats = await page.evaluate(async (b64) => {
  const img = new Image(); img.src = "data:image/png;base64," + b64; await img.decode();
  return window.IDS.map((id) => {
    const o = window.render(img, id);
    const c = document.createElement("canvas"); c.width = 120; c.height = 90; const x = c.getContext("2d"); x.drawImage(o, 0, 0, 120, 90);
    const d = x.getImageData(0, 0, 120, 90).data;
    const reg = (x0, y0, x1, y1) => { let r = 0, g = 0, b = 0, k = 0; for (let y = y0; y < y1; y++) for (let xx = x0; xx < x1; xx++) { const i = (y * 120 + xx) * 4; r += d[i]; g += d[i + 1]; b += d[i + 2]; k++; } return [r / k, g / k, b / k]; };
    return { id, v: [...reg(10, 8, 40, 28), ...reg(52, 50, 68, 62), ...reg(4, 78, 30, 88)] };
  });
}, b64);
await browser.close();
const rows = [];
for (let i = 0; i < stats.length; i++) for (let j = i + 1; j < stats.length; j++) rows.push([Math.sqrt(stats[i].v.reduce((s, v, k) => s + (v - stats[j].v[k]) ** 2, 0)), `${stats[i].id} vs ${stats[j].id}`]);
for (const id of ['portra-400','alpine-frost']) { const v = stats.find((x) => x.id === id).v; console.log(id, 'sky B-R', (v[2] - v[0]).toFixed(0)); }
rows.sort((a, b) => a[0] - b[0]);
rows.slice(0, 5).forEach(([d, n]) => console.log(d.toFixed(1).padStart(6), n));
