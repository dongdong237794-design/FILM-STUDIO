// Renders scene.png through every film preset into one contact sheet PNG. Usage: node tools/contact.mjs [out.png]
import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";
const require = createRequire("/opt/npm-tools/node_modules/x.js");
const { chromium } = require("playwright");
const root = path.resolve(import.meta.dirname, "..");
const browser = await chromium.launch({ args: ["--enable-unsafe-swiftshader", "--use-gl=angle", "--use-angle=swiftshader", "--ignore-gpu-blocklist"] });
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
await page.setContent("<body style='margin:0;background:#111;color:#eee;font:12px sans-serif'><div id=g style='display:grid;grid-template-columns:repeat(3,1fr);gap:6px;padding:6px'></div></body>");
await page.addScriptTag({ content: fs.readFileSync("/tmp/probe-bundle.js", "utf8") });
const b64 = fs.readFileSync(path.join(root, "tests/fixtures/scene.png")).toString("base64");
await page.evaluate(async (b64) => {
  const img = new Image(); img.src = "data:image/png;base64," + b64; await img.decode();
  const g = document.getElementById("g");
  for (const id of ["original", ...window.IDS]) {
    const cv = id === "original" ? (() => { const c = document.createElement("canvas"); c.width = 480; c.height = 360; c.getContext("2d").drawImage(img, 0, 0, 480, 360); return c; })() : window.render(img, id);
    cv.style.width = "100%"; const d = document.createElement("div"); d.appendChild(cv); const t = document.createElement("div"); t.textContent = id; d.appendChild(t); g.appendChild(d);
  }
}, b64);
await page.screenshot({ path: process.argv[2] || "/tmp/contact.png", fullPage: true });
await browser.close();
