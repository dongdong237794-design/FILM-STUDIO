// End-to-end test with a real Chromium and a fake camera feeding tests/fixtures/scene.y4m.
// Usage: node tests/e2e.mjs [baseUrl] [outDir]
import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";
const require = createRequire("/opt/npm-tools/node_modules/x.js");
const { chromium } = require("playwright");

const BASE = process.argv[2] || "http://localhost:4173/";
const OUT = process.argv[3] || "/tmp/film-e2e";
const VIDEO = process.env.FAKE_VIDEO || path.resolve(import.meta.dirname, "fixtures/scene.y4m");
fs.mkdirSync(OUT, { recursive: true });

let pass = 0;
const fails = [];
const ok = (cond, name, extra = "") => {
  if (cond) {
    pass++;
    console.log("  ✓", name, extra);
  } else {
    fails.push(name);
    console.log("  ✗ FAIL", name, extra);
  }
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const args = [
  "--use-fake-device-for-media-stream=device-count=2",
  "--use-fake-ui-for-media-stream",
  `--use-file-for-fake-video-capture=${VIDEO}`,
  "--enable-unsafe-swiftshader",
  "--use-gl=angle",
  "--use-angle=swiftshader",
  "--ignore-gpu-blocklist",
];

const browser = await chromium.launch({ args });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, permissions: ["camera"], acceptDownloads: true });
const page = await ctx.newPage();
await page.addInitScript(() => {
  const orig = navigator.mediaDevices.enumerateDevices.bind(navigator.mediaDevices);
  navigator.mediaDevices.enumerateDevices = async () => {
    const l = await orig();
    const v = l.filter((d) => d.kind === "videoinput");
    return v.length >= 2 ? l : [...l, { kind: "videoinput", deviceId: "fake2", label: "front", groupId: "g" }];
  };
});
const errors = [];
page.on("pageerror", (e) => errors.push("pageerror: " + e.message));
page.on("console", (m) => {
  if (m.type() === "error" && !/fonts\.(googleapis|gstatic)|ERR_(NAME|INTERNET|CONNECTION|PROXY|TUNNEL)|Failed to load resource/.test(m.text())) errors.push("console: " + m.text());
});

console.log("\n[1] Camera start + live preview");
await page.goto(BASE);
await page.waitForSelector('[data-testid="camera-status"]');
await page.waitForFunction(() => document.querySelector('[data-testid="camera-status"]')?.textContent === "READY", null, { timeout: 15000 });
ok(true, "camera reaches READY via getUserMedia");
const renderer = await page.getAttribute('[data-testid="preview-canvas"]', "data-renderer");
ok(renderer === "webgl", "live preview rendered by WebGL film shader", `(renderer=${renderer})`);
await sleep(600);
const shotBuf = await page.locator('[data-testid="preview-canvas"]').screenshot();
const live = await page.evaluate(async (b64) => {
  const bin = atob(b64); const u8 = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
  const bmp = await createImageBitmap(new Blob([u8], { type: "image/png" }));
  const t = document.createElement("canvas"); t.width = 64; t.height = 48;
  const x = t.getContext("2d"); x.drawImage(bmp, 0, 0, 64, 48);
  const d = x.getImageData(0, 0, 64, 48).data;
  let s = 0, mx = 0, mn = 255;
  for (let i = 0; i < d.length; i += 4) { const v = d[i] + d[i + 1] + d[i + 2]; s += v; mx = Math.max(mx, v / 3); mn = Math.min(mn, v / 3); }
  return { mean: Math.round(s / (d.length / 4) / 3), mx: Math.round(mx), mn: Math.round(mn) };
}, shotBuf.toString("base64"));
ok(live.mx - live.mn > 60, "preview shows a real picture with tonal range", JSON.stringify(live));
await page.screenshot({ path: `${OUT}/01-camera.png` });

console.log("\n[2] Controls: exposure, zoom, flip, effects sheet");
const ev0 = await page.textContent('[data-testid="ev-value"]');
await page.focus('[data-testid="ev-dial"]');
await page.keyboard.press("ArrowRight");
await page.keyboard.press("ArrowRight");
const ev1 = await page.textContent('[data-testid="ev-value"]');
ok(ev0 !== ev1 && ev1.includes("⅔"), "exposure dial changes EV in 1/3 stops", `(${ev0} → ${ev1})`);
await page.keyboard.press("Home");
ok((await page.textContent('[data-testid="ev-value"]')) === "±0", "exposure dial resets to ±0");

ok((await page.locator('[data-testid="zoom-tele"]').count()) === 1 && (await page.locator('[data-testid="zoom-wide"]').count()) === 1, "zoom rocker (T / W) rendered");
await page.click('[data-testid="zoom-tele"]');
await sleep(200);
const zoomText = await page.locator('[data-testid="zoom-readout"]').textContent();
ok(/2\.0×/.test(zoomText), "zoom 2× applied (T)", `(${zoomText.trim().slice(0, 60)})`);
await page.click('[data-testid="zoom-wide"]');
await sleep(200);
ok(/1\.0×/.test(await page.locator('[data-testid="zoom-readout"]').textContent()), "zoom back to 1× (W)");

await page.click('[data-testid="flip-button"]');
await sleep(800);
ok((await page.textContent('[data-testid="camera-status"]')) === "READY", "flip camera keeps stream alive");
await page.click('[data-testid="flip-button"]');
await sleep(800);

// Tap to focus
const vf = await page.locator('[data-testid="viewfinder"]').boundingBox();
await page.mouse.click(vf.x + vf.width / 2, vf.y + vf.height / 2);
await sleep(100);
ok((await page.locator(".animate-focus").count()) === 1, "tap-to-focus draws focus brackets");

await page.click('[data-testid="fx-button"]');
await sleep(300);
const fxCount = await page.locator('[role="switch"]').count();
ok(fxCount === 8, "FX sheet lists all 8 effects", `(${fxCount})`);
await page.screenshot({ path: `${OUT}/02-fx.png` });
await page.keyboard.press("Escape");

console.log("\n[3] Shoot every film preset");
const ids = ["classic-chrome", "pro-400h", "portra-400", "gold-200", "ektar-100", "leica-natural", "polaroid", "cinestill-800t"];
await page.evaluate(() => {});
for (let i = 0; i < ids.length; i++) {
  await page.click(`[data-preset="${ids[i]}"]`);
  await sleep(250);
  if (i === 0) await page.screenshot({ path: `${OUT}/03-preset-${ids[i]}.png` });
  await page.click('[data-testid="shutter"]');
  if (i === 0) await sleep(120), await page.screenshot({ path: `${OUT}/03b-shutter-anim.png` });
  await page.waitForFunction(() => document.querySelector('[data-testid="camera-status"]')?.textContent === "READY", null, { timeout: 15000 });
}
await sleep(500);
const counter = await page.textContent('[data-testid="frame-counter"]');
ok(counter.trim() === "08", "frame counter shows 08", `(${counter})`);

console.log("\n[4] Gallery + persistence");
await page.click('[data-testid="gallery-button"]');
await page.waitForSelector('[data-testid="gallery-thumb"]');
ok((await page.locator('[data-testid="gallery-thumb"]').count()) === 8, "gallery shows 8 photos");
await page.screenshot({ path: `${OUT}/04-gallery.png` });
await page.reload();
await page.waitForSelector('[data-testid="camera-status"]');
await page.waitForFunction(() => document.querySelector('[data-testid="camera-status"]')?.textContent === "READY", null, { timeout: 15000 });
ok((await page.textContent('[data-testid="frame-counter"]')).trim() === "08", "roll counter persists after reload");
await page.click('[data-testid="gallery-button"]');
await page.waitForSelector('[data-testid="gallery-thumb"]');
ok((await page.locator('[data-testid="gallery-thumb"]').count()) === 8, "IndexedDB photos persist after reload");

console.log("\n[5] Each preset produces a genuinely different grade");
const stats = await page.evaluate(async () => {
  const open = indexedDB.open("film-studio");
  const db = await new Promise((r) => (open.onsuccess = () => r(open.result)));
  const all = await new Promise((r) => {
    const q = db.transaction("photos").objectStore("photos").getAll();
    q.onsuccess = () => r(q.result);
  });
  const out = [];
  for (const p of all.sort((a, b) => a.frameNo - b.frameNo)) {
    const bmp = await createImageBitmap(p.processed);
    const c = document.createElement("canvas");
    c.width = 120; c.height = 90;
    const x = c.getContext("2d");
    x.drawImage(bmp, 0, 0, 120, 90);
    const d = x.getImageData(0, 0, 120, 90).data;
    let r = 0, g = 0, b = 0, n = d.length / 4, sat = 0, lo = 255, hi = 0;
    // sample regions: sky(top-left), skin(centre), foliage(bottom-left)
    const reg = (x0, y0, x1, y1) => {
      let rr = 0, gg = 0, bb = 0, k = 0;
      for (let yy = y0; yy < y1; yy++) for (let xx = x0; xx < x1; xx++) { const i = (yy * 120 + xx) * 4; rr += d[i]; gg += d[i + 1]; bb += d[i + 2]; k++; }
      return [Math.round(rr / k), Math.round(gg / k), Math.round(bb / k)];
    };
    for (let i = 0; i < d.length; i += 4) {
      r += d[i]; g += d[i + 1]; b += d[i + 2];
      const mx = Math.max(d[i], d[i + 1], d[i + 2]), mn = Math.min(d[i], d[i + 1], d[i + 2]);
      sat += mx ? (mx - mn) / mx : 0;
      const l = 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
      lo = Math.min(lo, l); hi = Math.max(hi, l);
    }
    out.push({ preset: p.settings.preset, frame: p.frameNo, w: p.width, h: p.height, mean: [r / n, g / n, b / n].map(Math.round), sat: +(sat / n).toFixed(3), lo: Math.round(lo), hi: Math.round(hi), sky: reg(10, 8, 40, 28), skin: reg(52, 50, 68, 62), grass: reg(4, 78, 30, 88), size: p.processed.size });
  }
  return out;
});
for (const s of stats) console.log("   ", s.frame, s.preset.padEnd(15), "mean", s.mean.join(","), "sat", s.sat, "black", s.lo, "white", s.hi, "sky", s.sky.join(","), "skin", s.skin.join(","), "grass", s.grass.join(","), `${s.w}x${s.h}`);
ok(stats.length === 8 && new Set(stats.map((s) => s.preset)).size === 8, "8 photos saved, one per preset");
let minDist = 1e9, pair = "";
for (let i = 0; i < stats.length; i++)
  for (let j = i + 1; j < stats.length; j++) {
    const a = [...stats[i].sky, ...stats[i].skin, ...stats[i].grass], b = [...stats[j].sky, ...stats[j].skin, ...stats[j].grass];
    const dist = Math.sqrt(a.reduce((s, v, k) => s + (v - b[k]) ** 2, 0));
    if (dist < minDist) { minDist = dist; pair = `${stats[i].preset} vs ${stats[j].preset}`; }
  }
ok(minDist > 25, "every pair of presets differs in sky/skin/foliage colour", `(closest pair ${pair}, distance ${minDist.toFixed(1)})`);
const satRange = Math.max(...stats.map((s) => s.sat)) - Math.min(...stats.map((s) => s.sat));
ok(satRange > 0.1, "presets differ in saturation character", `(range ${satRange.toFixed(2)})`);
const blacks = stats.map((s) => s.lo);
ok(Math.max(...blacks) - Math.min(...blacks) > 10, "presets differ in black point (faded vs deep)", `(${blacks.join(",")})`);
// Foliage hue (degrees) should be pushed to different places by different films
const hueOf = ([r, g, b]) => { const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn || 1; let h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; return ((h * 60) + 360) % 360; };
const hues = stats.map((s) => hueOf(s.grass));
const hueSpread = Math.max(...hues) - Math.min(...hues);
ok(hueSpread > 15, "foliage hue is shifted differently per film", `(${hues.map(Math.round).join(", ")}°)`);

console.log("\n[6] Viewer, download, delete");
await page.locator('[data-testid="gallery-thumb"]').first().click();
await page.waitForSelector('[data-testid="viewer-image"]');
await sleep(400);
await page.screenshot({ path: `${OUT}/05-viewer.png` });
const [dl] = await Promise.all([page.waitForEvent("download"), page.click('[data-testid="viewer-download"]')]);
const dlPath = `${OUT}/download.jpg`;
await dl.saveAs(dlPath);
const buf = fs.readFileSync(dlPath);
ok(buf[0] === 0xff && buf[1] === 0xd8, "downloaded file is a JPEG", `(${dl.suggestedFilename()}, ${buf.length} bytes)`);
ok(/^FILMSTUDIO_\d{8}_\d{6}_.+_\d{2}A\.jpg$/.test(dl.suggestedFilename()), "download file name is descriptive");
// Downloaded bytes must equal the stored film-processed image, not the raw frame.
const same = await page.evaluate(async () => {
  const open = indexedDB.open("film-studio");
  const db = await new Promise((r) => (open.onsuccess = () => r(open.result)));
  const all = await new Promise((r) => { const q = db.transaction("photos").objectStore("photos").getAll(); q.onsuccess = () => r(q.result); });
  const p = all.sort((a, b) => b.createdAt - a.createdAt)[0];
  return { processed: p.processed.size, raw: p.raw.size };
});
ok(same.processed === buf.length && same.processed !== same.raw, "download == processed image (not the raw frame)", `(processed ${same.processed}, raw ${same.raw})`);
await page.click('[data-testid="viewer-delete"]');
await page.click('[data-testid="confirm-yes"]');
await sleep(500);
ok((await page.locator('[data-testid="viewer"]').count()) === 1 && (await page.locator('[data-testid="viewer"]').textContent()).includes("/7"), "after delete viewer stays open on next photo (x/7)");
await page.click('[data-testid="viewer-close"]');
ok((await page.locator('[data-testid="gallery-thumb"]').count()) === 7, "photo deleted from gallery");
const inDb = await page.evaluate(async () => {
  const open = indexedDB.open("film-studio");
  const db = await new Promise((r) => (open.onsuccess = () => r(open.result)));
  return await new Promise((r) => { const q = db.transaction("photos").objectStore("photos").count(); q.onsuccess = () => r(q.result); });
});
ok(inDb === 7, "photo deleted from IndexedDB", `(${inDb})`);

console.log("\n[7] Editor");
await page.locator('[data-testid="gallery-thumb"]').nth(2).click();
await page.waitForSelector('[data-testid="viewer-image"]');
await page.click('[data-testid="viewer-edit"]');
await page.waitForSelector('[data-testid="editor-canvas"]');
await sleep(800);
const px = async () =>
  page.evaluate(() => {
    const c = document.querySelector('[data-testid="editor-canvas"]');
    const t = document.createElement("canvas"); t.width = 40; t.height = 30;
    const x = t.getContext("2d"); x.drawImage(c, 0, 0, 40, 30);
    const d = x.getImageData(0, 0, 40, 30).data; let r = 0, g = 0, b = 0;
    for (let i = 0; i < d.length; i += 4) { r += d[i]; g += d[i + 1]; b += d[i + 2]; }
    const n = d.length / 4; return [r / n, g / n, b / n, c.width, c.height];
  });
const base = await px();
const orient = await page.evaluate(() => {
  const c = document.querySelector('[data-testid="editor-canvas"]');
  const g = document.createElement("canvas"); g.width = c.width; g.height = c.height; const x = g.getContext("2d"); x.drawImage(c, 0, 0);
  const m = (y) => { const d = x.getImageData(Math.round(c.width * 0.1), Math.round(c.height * y), 20, 20).data; return (d[0] + d[1] + d[2]) / 3; };
  return { top: m(0.12), bottom: m(0.9) };
});
ok(orient.top > orient.bottom + 20, "editor shows the photo upright (bright sky on top)", JSON.stringify(orient));
await page.screenshot({ path: `${OUT}/06-editor.png` });
const setSlider = async (key, v) => {
  await page.evaluate(([k, val]) => {
    const el = document.querySelector(`[data-testid="slider-${k}"]`);
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
    set.call(el, String(val));
    el.dispatchEvent(new Event("input", { bubbles: true }));
  }, [key, v]);
  await sleep(250);
};
const lum = (p) => 0.2126 * p[0] + 0.7152 * p[1] + 0.0722 * p[2];
await setSlider("brightness", 60);
const bright = await px();
ok(lum(bright) > lum(base) + 5, "Brightness slider changes the image", `(${lum(base).toFixed(0)} → ${lum(bright).toFixed(0)})`);
await setSlider("brightness", 0);
await setSlider("temperature", 80);
const warm = await px();
ok(warm[0] - warm[2] > base[0] - base[2] + 8, "Temperature slider warms the image (R-B up)");
await setSlider("temperature", 0);
await setSlider("tint", 80);
const tint = await px();
ok((tint[0] + tint[2]) / 2 - tint[1] > (base[0] + base[2]) / 2 - base[1] + 4, "Tint slider pushes toward magenta (G falls vs R/B)");
await setSlider("tint", 0);
await setSlider("saturation", -100);
const desat = await px();
ok(Math.max(Math.abs(desat[0] - desat[1]), Math.abs(desat[1] - desat[2])) < Math.max(Math.abs(base[0] - base[1]), Math.abs(base[1] - base[2])) + 1 && Math.abs(desat[0] - desat[2]) < 20, "Saturation −100 removes colour", `(${desat.slice(0, 3).map(Math.round)})`);
await setSlider("saturation", 0);
await setSlider("contrast", 80);
await setSlider("contrast", 0);
await setSlider("highlights", -80);
const hi = await px();
ok(lum(hi) < lum(base) - 1, "Highlights −80 darkens bright areas");
await setSlider("highlights", 0);
await setSlider("shadows", 80);
const sh = await px();
ok(lum(sh) > lum(base) + 1, "Shadows +80 lifts dark areas");
await setSlider("shadows", 0);
await setSlider("vignette", 100);
const vig = await page.evaluate(() => {
  const c = document.querySelector('[data-testid="editor-canvas"]');
  const x = document.createElement("canvas"); x.width = c.width; x.height = c.height; const g = x.getContext("2d"); g.drawImage(c, 0, 0);
  const s = (px0, py0) => { const d = g.getImageData(px0, py0, 6, 6).data; return (d[0] + d[1] + d[2]) / 3; };
  return { corner: s(2, 2), centre: s(c.width / 2, c.height / 2) };
});
ok(vig.corner < 60, "Vignette 100 darkens corners", JSON.stringify(vig));
await setSlider("vignette", 0);
await setSlider("grain", 100);
await setSlider("grain", 0);
await page.click('[data-testid="tab-film"]');
await page.click('[data-testid="editor"] [data-preset="ektar-100"]');
await sleep(300);
const ektar = await px();
ok(Math.abs(ektar[0] - base[0]) + Math.abs(ektar[2] - base[2]) > 6, "switching film in the editor re-develops the photo");
await page.click('[data-testid="tab-effects"]');
await page.click('[data-testid="edit-fx-border"]');
await sleep(400);
const withBorder = await px();
ok(withBorder[3] > base[3] && withBorder[4] !== base[4], "Film Border adds the 35mm rebate", `(${base[3]}×${base[4]} → ${withBorder[3]}×${withBorder[4]})`);
await page.click('[data-testid="edit-fx-date"]');
await sleep(300);
await page.screenshot({ path: `${OUT}/07-editor-border.png` });
const before = await page.evaluate(async () => {
  const open = indexedDB.open("film-studio"); const db = await new Promise((r) => (open.onsuccess = () => r(open.result)));
  const all = await new Promise((r) => { const q = db.transaction("photos").objectStore("photos").getAll(); q.onsuccess = () => r(q.result); });
  return all.map((p) => ({ id: p.id, w: p.width, preset: p.settings.preset, size: p.processed.size }));
});
await page.click('[data-testid="editor-save"]');
await page.waitForSelector('[data-testid="editor"]', { state: "detached", timeout: 15000 });
const after = await page.evaluate(async () => {
  const open = indexedDB.open("film-studio"); const db = await new Promise((r) => (open.onsuccess = () => r(open.result)));
  const all = await new Promise((r) => { const q = db.transaction("photos").objectStore("photos").getAll(); q.onsuccess = () => r(q.result); });
  return all.map((p) => ({ id: p.id, w: p.width, preset: p.settings.preset, size: p.processed.size, border: p.settings.effects.border, date: p.settings.effects.date }));
});
const changed = after.filter((a) => { const b = before.find((x) => x.id === a.id); return b && (b.w !== a.w || b.size !== a.size); });
ok(changed.length === 1 && changed[0].preset === "ektar-100" && changed[0].border && changed[0].date, "saving re-renders and stores a new processed image", JSON.stringify(changed));
ok(after.length === 7, "editing does not duplicate photos");
const upright = await page.evaluate(async () => {
  const open = indexedDB.open("film-studio"); const db = await new Promise((r) => (open.onsuccess = () => r(open.result)));
  const all = await new Promise((r) => { const q = db.transaction("photos").objectStore("photos").getAll(); q.onsuccess = () => r(q.result); });
  const p = all.find((x) => x.settings.preset === "ektar-100" && x.settings.effects.border);
  const bmp = await createImageBitmap(p.processed);
  const c = document.createElement("canvas"); c.width = bmp.width; c.height = bmp.height; const g = c.getContext("2d"); g.drawImage(bmp, 0, 0);
  // sample inside the picture area (below the sprocket band)
  const band = Math.round(Math.min(bmp.width, bmp.height) * 0.16);
  const m = (fy) => { const d = g.getImageData(Math.round(bmp.width * 0.1), Math.round(band + (bmp.height - 2 * band) * fy), 16, 16).data; return (d[0] + d[1] + d[2]) / 3; };
  return { top: m(0.08), bottom: m(0.92) };
});
ok(upright.top > upright.bottom + 20, "edited + saved photo is stored upright", JSON.stringify(upright));
await page.screenshot({ path: `${OUT}/08-after-save.png` });

console.log("\n[8] Effects on capture (border + date)");
await page.click('[data-testid="viewer-close"]').catch(() => {});
await page.click('[data-testid="gallery-back"]').catch(() => {});
await page.waitForFunction(() => document.querySelector('[data-testid="camera-status"]')?.textContent === "READY", null, { timeout: 15000 });
await page.click('[data-testid="fx-button"]');
for (const k of ["border", "date", "lightLeak", "vintage"]) await page.click(`[data-testid="fx-${k}"]`);
await page.keyboard.press("Escape");
await page.click('[data-preset="polaroid"]');
await sleep(300);
await page.screenshot({ path: `${OUT}/09-camera-fx.png` });
await page.click('[data-testid="shutter"]');
await page.waitForFunction(() => document.querySelector('[data-testid="camera-status"]')?.textContent === "READY", null, { timeout: 15000 });
await sleep(800);
const last = await page.evaluate(async () => {
  const open = indexedDB.open("film-studio"); const db = await new Promise((r) => (open.onsuccess = () => r(open.result)));
  const all = await new Promise((r) => { const q = db.transaction("photos").objectStore("photos").getAll(); q.onsuccess = () => r(q.result); });
  const p = all.sort((a, b) => b.createdAt - a.createdAt)[0];
  const bmp = await createImageBitmap(p.processed); const rawBmp = await createImageBitmap(p.raw);
  const c = document.createElement("canvas"); c.width = bmp.width; c.height = bmp.height; c.getContext("2d").drawImage(bmp, 0, 0);
  window.__last = URL.createObjectURL(p.processed);
  return { w: bmp.width, h: bmp.height, rw: rawBmp.width, rh: rawBmp.height, fx: p.settings.effects, frame: p.frameNo };
});
ok(last.w > last.rw && last.h > last.rh, "instant-film border enlarges the print", `(${last.rw}×${last.rh} → ${last.w}×${last.h})`);
ok(last.fx.border && last.fx.date && last.fx.lightLeak && last.fx.vintage, "capture records effect toggles");
ok(last.frame === 9, "frame number advances to 9");
// Save the last print for visual inspection
const dataUrl = await page.evaluate(async () => { const b = await (await fetch(window.__last)).blob(); return await new Promise((r) => { const f = new FileReader(); f.onload = () => r(f.result); f.readAsDataURL(b); }); });
fs.writeFileSync(`${OUT}/last-print-polaroid.jpg`, Buffer.from(dataUrl.split(",")[1], "base64"));

console.log("\n[9] New roll");
await page.click('[data-testid="fx-button"]');
await page.getByText("ใส่ม้วนใหม่").first().click();
await sleep(300);
ok((await page.textContent('[data-testid="frame-counter"]')).trim() === "00", "new roll resets counter to 00");

console.log("\n[10] Camera permission denied");
const ctx2 = await browser.newContext({ viewport: { width: 390, height: 844 }, permissions: [] });
const page2 = await ctx2.newPage();
await page2.addInitScript(() => {
  navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException("Permission denied", "NotAllowedError"));
});
await page2.goto(BASE);
await page2.waitForSelector('[data-testid="camera-error"]', { timeout: 10000 });
const msg = await page2.textContent('[data-testid="camera-error"]');
ok(/อนุญาต/.test(msg), "permission denied shows a Thai help message", `(${msg.slice(0, 60)}…)`);
ok((await page2.getByRole("button", { name: "ลองอีกครั้ง" }).count()) === 1, "retry button is offered");
ok(await page2.isDisabled('[data-testid="shutter"]'), "shutter disabled without camera");
await page2.screenshot({ path: `${OUT}/10-denied.png` });
const ctx3 = await browser.newContext({ viewport: { width: 390, height: 844 } });
const page3 = await ctx3.newPage();
await page3.addInitScript(() => { navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException("none", "NotFoundError")); });
await page3.goto(BASE);
await page3.waitForSelector('[data-testid="camera-error"]');
ok(/ไม่พบกล้อง/.test(await page3.textContent('[data-testid="camera-error"]')), "no-camera error handled");

console.log("\n[11] Layout on small + large screens");
for (const [w, h, name] of [[360, 640, "small-android"], [430, 932, "iphone-pro-max"], [1280, 800, "desktop"]]) {
  const p = await ctx.newPage();
  await p.setViewportSize({ width: w, height: h });
  await p.goto(BASE);
  await p.waitForFunction(() => document.querySelector('[data-testid="camera-status"]')?.textContent === "READY", null, { timeout: 15000 });
  await sleep(500);
  const overflow = await p.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
  const shutter = await p.locator('[data-testid="shutter"]').boundingBox();
  ok(!overflow && shutter && shutter.y + shutter.height <= h + 1 && shutter.x >= 0, `${name} ${w}×${h}: no overflow, shutter visible`);
  await p.screenshot({ path: `${OUT}/11-${name}.png` });
  await p.close();
}

console.log("\n[13] Alpine Frost + My Looks (import a reference photo)");
const REF_SHOT = path.resolve(import.meta.dirname, "fixtures/reference-alpine-screenshot.png");
const newest = async (n = 0) =>
  page.evaluate(async (idx) => {
    const open = indexedDB.open("film-studio"); const db = await new Promise((r) => (open.onsuccess = () => r(open.result)));
    const all = await new Promise((r) => { const q = db.transaction("photos").objectStore("photos").getAll(); q.onsuccess = () => r(q.result); });
    const p = all.sort((a, b) => b.createdAt - a.createdAt)[idx];
    const bmp = await createImageBitmap(p.processed);
    const c = document.createElement("canvas"); c.width = 120; c.height = 90; const x = c.getContext("2d"); x.drawImage(bmp, 0, 0, 120, 90);
    const d = x.getImageData(0, 0, 120, 90).data;
    const reg = (x0, y0, x1, y1) => { let r = 0, g = 0, b = 0, k = 0; for (let yy = y0; yy < y1; yy++) for (let xx = x0; xx < x1; xx++) { const i = (yy * 120 + xx) * 4; r += d[i]; g += d[i + 1]; b += d[i + 2]; k++; } return [r / k, g / k, b / k].map(Math.round); };
    const ls = []; for (let i = 0; i < d.length; i += 4) ls.push(0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]); ls.sort((a, b) => a - b);
    return { preset: p.settings.preset, look: p.settings.look ? { name: p.settings.look.name, strength: p.settings.look.strength } : null, w: p.width, sky: reg(10, 8, 40, 28), skin: reg(52, 50, 68, 62), grass: reg(4, 78, 30, 88), spread: ls[Math.floor(ls.length * 0.9)] - ls[Math.floor(ls.length * 0.1)] };
  }, n);
const dist = (a, b) => Math.sqrt([...a.sky, ...a.skin, ...a.grass].reduce((s, v, k) => s + (v - [...b.sky, ...b.skin, ...b.grass][k]) ** 2, 0));
const photoCount = () =>
  page.evaluate(async () => {
    const open = indexedDB.open("film-studio"); const db = await new Promise((r) => (open.onsuccess = () => r(open.result)));
    return await new Promise((r) => { const q = db.transaction("photos").objectStore("photos").count(); q.onsuccess = () => r(q.result); });
  });
const shootAndWait = async () => {
  const n0 = await photoCount();
  await page.click('[data-testid="shutter"]');
  for (let i = 0; i < 80 && (await photoCount()) <= n0; i++) await sleep(250); // wait until the frame is actually saved
  await page.waitForFunction(() => document.querySelector('[data-testid="camera-status"]')?.textContent === "READY", null, { timeout: 15000 });
  await sleep(500);
};
await page.reload();
await page.waitForFunction(() => document.querySelector('[data-testid="camera-status"]')?.textContent === "READY", null, { timeout: 15000 });
// reload landed on the camera with an unused roll position; restore defaults used by this section
// section [8] left border/date/light leak/vintage switched on and prefs persist: the colour checks below need a bare frame
await page.click('[data-testid="fx-button"]');
await page.evaluate(() => { for (const k of ["border", "date", "lightLeak", "vintage"]) { const el = document.querySelector(`[data-testid="fx-${k}"]`); if (el && el.getAttribute("aria-checked") === "true") el.click(); } });
await sleep(200);
await page.keyboard.press("Escape");
await sleep(300);
await page.click('[data-preset="portra-400"]');
await shootAndWait();
const portra = await newest();
await page.click('[data-preset="alpine-frost"]');
await sleep(200);
await shootAndWait();
const alpine = await newest();
ok(alpine.preset === "alpine-frost", "built-in Alpine Frost tone appears in the film strip and can shoot");
ok(dist(alpine, portra) > 30, "Alpine Frost looks different from Portra", `(distance ${dist(alpine, portra).toFixed(0)})`);
ok(alpine.sky[2] - alpine.sky[0] > portra.sky[2] - portra.sky[0] + 10, "Alpine Frost gives a cooler / bluer sky", `(B-R ${alpine.sky[2] - alpine.sky[0]} vs ${portra.sky[2] - portra.sky[0]})`);
ok(alpine.spread > portra.spread + 10, "Alpine Frost is punchier (wider tonal spread)", `(${alpine.spread.toFixed(0)} vs ${portra.spread.toFixed(0)})`);
await page.screenshot({ path: `${OUT}/12-alpine-camera.png` });

await page.click('[data-testid="open-looks"]');
await page.waitForSelector('[data-testid="look-import"]');
await page.screenshot({ path: `${OUT}/13-looks-empty.png` });
// a non-image must fail politely
fs.writeFileSync(`${OUT}/not-an-image.txt`, "hello");
await page.setInputFiles('[data-testid="look-file"]', `${OUT}/not-an-image.txt`);
await page.waitForSelector('[data-testid="look-error"]', { timeout: 8000 });
ok(true, "non-image file shows an error instead of crashing");
// the real thing: the supplied screenshot (photo with black bars and floating buttons)
await page.setInputFiles('[data-testid="look-file"]', REF_SHOT);
await page.waitForSelector('[data-preset^="look:"]', { timeout: 15000 });
await sleep(400);
ok((await page.locator('[data-testid="look-import"]').count()) === 0, "sheet closes and the new look is selected");
ok((await page.locator('[data-preset^="look:"][aria-checked="true"]').count()) === 1, "imported look is the active film");
const saved = await page.evaluate(async () => {
  const open = indexedDB.open("film-studio"); const db = await new Promise((r) => (open.onsuccess = () => r(open.result)));
  const all = await new Promise((r) => { const q = db.transaction("looks").objectStore("looks").getAll(); q.onsuccess = () => r(q.result); });
  return all.map((l) => ({ name: l.name, strength: l.strength, sat: l.sat, n: l.nodes.length, k: l.nodes[0].length, thumb: l.thumb.size, mid: l.nodes[0][5] }));
});
ok(saved.length === 1 && saved[0].n === 3 && saved[0].k === 11 && saved[0].thumb > 500, "look saved in IndexedDB with curves and thumbnail", JSON.stringify(saved[0]));
ok(saved[0].mid > 0.3 && saved[0].mid < 0.6, "black bars and buttons were trimmed before analysis (median curve point is sane)", `(R@median ${saved[0].mid})`);
await page.screenshot({ path: `${OUT}/14-look-selected.png` });
await shootAndWait();
const mine = await newest();
ok(mine.preset === "custom" && mine.look?.name === "โทนของฉัน 1", "photo taken with the imported look records the look", JSON.stringify(mine.look));
ok(dist(mine, portra) > 30, "imported look changes the photo vs Portra", `(distance ${dist(mine, portra).toFixed(0)})`);
ok(dist(mine, alpine) < dist(mine, portra), "look from the Alpine photo lands closer to Alpine Frost than to Portra", `(${dist(mine, alpine).toFixed(0)} vs ${dist(mine, portra).toFixed(0)})`);

// persists across reload
await page.reload();
await page.waitForSelector('[data-preset^="look:"]', { timeout: 15000 });
ok(true, "imported look survives a reload");

// strength slider in the My Looks sheet
await page.click('[data-testid="open-looks"]');
await page.waitForSelector('[data-testid="look-row"]');
await page.evaluate(() => {
  const el = document.querySelector('[data-testid="look-strength"]');
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(el, "30");
  el.dispatchEvent(new Event("input", { bubbles: true }));
});
await sleep(600);
const st = await page.evaluate(async () => {
  const open = indexedDB.open("film-studio"); const db = await new Promise((r) => (open.onsuccess = () => r(open.result)));
  const all = await new Promise((r) => { const q = db.transaction("looks").objectStore("looks").getAll(); q.onsuccess = () => r(q.result); });
  return all[0].strength;
});
ok(Math.abs(st - 0.3) < 0.01, "look strength slider is saved", `(${st})`);
await page.fill('[data-testid="look-name"]', "Snow Day");
await page.locator('[data-testid="look-name"]').blur();
await sleep(500);
await page.screenshot({ path: `${OUT}/15-looks-list.png` });
await page.click('[data-testid="look-use"]');
await sleep(400);
ok((await page.locator('[data-preset^="look:"]').textContent()).includes("Snow Day"), "renamed look shows its new name in the strip");

// the editor can apply it too, and photo keeps a snapshot of the look
await page.click('[data-testid="gallery-button"]');
await page.waitForSelector('[data-testid="gallery-thumb"]');
await page.locator('[data-testid="gallery-thumb"]').first().click();
await page.waitForSelector('[data-testid="viewer-image"]');
await page.click('[data-testid="viewer-edit"]');
await page.waitForSelector('[data-testid="editor-canvas"]');
await sleep(700);
await page.click('[data-testid="tab-film"]');
ok((await page.locator('[data-testid="editor-look-strength"]').count()) === 1, "editor shows the look strength slider for a look photo");
const edPx = async () => page.evaluate(() => {
  const c = document.querySelector('[data-testid="editor-canvas"]');
  const t = document.createElement("canvas"); t.width = 40; t.height = 30; const x = t.getContext("2d"); x.drawImage(c, 0, 0, 40, 30);
  const d = x.getImageData(0, 0, 40, 30).data; let r = 0, g = 0, b = 0; for (let i = 0; i < d.length; i += 4) { r += d[i]; g += d[i + 1]; b += d[i + 2]; }
  const n = d.length / 4; return [r / n, g / n, b / n];
});
const withLook = await edPx();
await page.evaluate(() => {
  const el = document.querySelector('[data-testid="editor-look-strength"]');
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(el, "0");
  el.dispatchEvent(new Event("input", { bubbles: true }));
});
await sleep(400);
const noLook = await edPx();
ok(Math.abs(withLook[0] - noLook[0]) + Math.abs(withLook[2] - noLook[2]) > 6, "strength 0 in the editor removes the look's effect", `(${withLook.map(Math.round)} → ${noLook.map(Math.round)})`);
await page.click('[data-testid="editor"] [data-preset="alpine-frost"]');
await sleep(400);
const swapped = await edPx();
ok(Math.abs(swapped[2] - noLook[2]) > 4 || Math.abs(swapped[0] - noLook[0]) > 4, "editor can switch the photo to the built-in Alpine Frost");
await page.screenshot({ path: `${OUT}/16-editor-look.png` });
await page.click('button[aria-label="ปิดโดยไม่บันทึก"]');

// delete the look: the strip entry goes, existing photos keep working
await page.keyboard.press("Escape");
await page.click('[data-testid="viewer-close"]').catch(() => {});
await page.click('[data-testid="gallery-back"]').catch(() => {});
await page.waitForFunction(() => document.querySelector('[data-testid="camera-status"]')?.textContent === "READY", null, { timeout: 15000 });
await page.click('[data-testid="open-looks"]');
await page.waitForSelector('[data-testid="look-row"]');
await page.click('[data-testid="look-delete"]');
await page.click('[data-testid="look-delete-yes"]');
await sleep(600);
ok((await page.locator('[data-testid="look-row"]').count()) === 0, "look deleted from the sheet");
const afterDel = await page.evaluate(async () => {
  const open = indexedDB.open("film-studio"); const db = await new Promise((r) => (open.onsuccess = () => r(open.result)));
  const cnt = (s) => new Promise((r) => { const q = db.transaction(s).objectStore(s).count(); q.onsuccess = () => r(q.result); });
  return { looks: await cnt("looks"), photos: await cnt("photos") };
});
ok(afterDel.looks === 0 && afterDel.photos >= 9, "look removed from IndexedDB, photos kept", JSON.stringify(afterDel));
await page.keyboard.press("Escape");
await sleep(300);
ok((await page.locator('[data-preset^="look:"]').count()) === 0, "deleted look disappears from the film strip");
await page.click('[data-testid="gallery-button"]');
await page.locator('[data-testid="gallery-thumb"]').nth(0).click();
await page.click('[data-testid="viewer-edit"]');
await page.waitForSelector('[data-testid="editor-canvas"]');
await sleep(700);
const orphan = await edPx();
ok(orphan[0] > 5, "a photo taken with a since-deleted look still opens and renders in the editor");
await page.click('button[aria-label="ปิดโดยไม่บันทึก"]');
await page.click('[data-testid="viewer-close"]').catch(() => {});
await page.click('[data-testid="gallery-back"]').catch(() => {});

console.log("\n[14] Photo mode (no camera) + hosted downloads capability");
{
  const c2 = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
  const p2 = await c2.newPage();
  const errs2 = [];
  p2.on("pageerror", (e) => errs2.push(e.message));
  await p2.addInitScript(() => {
    // no camera at all, as in a sandboxed preview
    Object.defineProperty(navigator, "mediaDevices", { value: undefined, configurable: true });
    window.__saved = [];
    window.claude = { use: async (n) => (n === "downloads" ? { save: async (o) => { window.__saved.push({ filename: o.filename, size: o.data.size, type: o.data.type }); } } : null) };
  });
  await p2.goto(BASE);
  await p2.waitForSelector('[data-testid="camera-overlay"]');
  await p2.waitForSelector('[data-testid="photo-mode"]', { timeout: 5000 }).catch(() => {});
  ok(await p2.locator('[data-testid="photo-mode"]').isVisible(), "no-camera overlay offers 'use a photo instead'");
  await p2.setInputFiles('[data-testid="photo-file"]', path.resolve(import.meta.dirname, "fixtures/scene.png"));
  await p2.waitForFunction(() => document.querySelector('[data-testid="camera-status"]')?.textContent === "PHOTO", null, { timeout: 15000 });
  ok(true, "photo becomes the camera feed (status PHOTO)");
  await sleep(600);
  const shot2 = await p2.locator('[data-testid="preview-canvas"]').screenshot();
  const lit = await p2.evaluate(async (b64) => {
    const bmp = await createImageBitmap(await (await fetch("data:image/png;base64," + b64)).blob());
    const c = document.createElement("canvas"); c.width = 40; c.height = 40; const x = c.getContext("2d"); x.drawImage(bmp, 0, 0, 40, 40);
    const d = x.getImageData(0, 0, 40, 40).data; let s = 0; for (let i = 0; i < d.length; i += 4) s += d[i] + d[i + 1] + d[i + 2]; return s / (1600 * 3);
  }, shot2.toString("base64"));
  ok(lit > 15, "live preview shows the picture", `mean=${lit.toFixed(0)}`);
  await p2.click('[data-testid="shutter"]');
  await p2.waitForFunction(() => document.querySelector('[data-testid="camera-status"]')?.textContent === "PHOTO", null, { timeout: 15000 });
  await sleep(700);
  ok((await p2.textContent('[data-testid="frame-counter"]')).includes("01"), "shutter works in photo mode (frame 01)", await p2.textContent('[data-testid="frame-counter"]'));
  await p2.click('[data-testid="gallery-button"]');
  await p2.waitForSelector('[data-testid="gallery-thumb"]');
  await p2.locator('[data-testid="gallery-thumb"]').nth(0).click();
  await p2.click('[data-testid="viewer-download"]');
  await sleep(600);
  const saved = await p2.evaluate(() => window.__saved);
  ok(saved.length === 1 && /^FILMSTUDIO_.*\.jpg$/.test(saved[0].filename) && saved[0].size > 5000 && saved[0].type === "image/jpeg", "download goes through host `downloads` capability", JSON.stringify(saved));
  ok(errs2.length === 0, "no page errors in photo mode", errs2.join("; "));
  await p2.screenshot({ path: `${OUT}/14-photo-mode.png` });
  await c2.close();
}

console.log("\n[15] Full-resolution still via ImageCapture.takePhoto");
{
  await page.reload();
  await page.waitForFunction(() => document.querySelector('[data-testid="camera-status"]')?.textContent === "READY", null, { timeout: 15000 });
  await page.evaluate(() => {
    window.__stillCalls = 0;
    window.ImageCapture = class {
      constructor(t) { this.t = t; }
      async takePhoto() {
        window.__stillCalls++;
        const c = document.createElement("canvas"); c.width = 3264; c.height = 2448;
        const x = c.getContext("2d");
        const g = x.createLinearGradient(0, 0, 3264, 0); g.addColorStop(0, "#2a6fb0"); g.addColorStop(1, "#d8a030");
        x.fillStyle = g; x.fillRect(0, 0, 3264, 2448);
        x.fillStyle = "#c03020"; x.fillRect(100, 100, 600, 600); // red block, top-left
        return await new Promise((r) => c.toBlob(r, "image/jpeg", 0.92));
      }
    };
  });
  const widthOfNewest = () => page.evaluate(async () => {
    const open = indexedDB.open("film-studio"); const db = await new Promise((r) => (open.onsuccess = () => r(open.result)));
    const all = await new Promise((r) => { const q = db.transaction("photos").objectStore("photos").getAll(); q.onsuccess = () => r(q.result); });
    const p = all.sort((a, b) => b.createdAt - a.createdAt)[0];
    const bmp = await createImageBitmap(p.raw);
    return { w: bmp.width, h: bmp.height };
  });
  const count = () => page.evaluate(async () => {
    const open = indexedDB.open("film-studio"); const db = await new Promise((r) => (open.onsuccess = () => r(open.result)));
    return await new Promise((r) => { const q = db.transaction("photos").objectStore("photos").count(); q.onsuccess = () => r(q.result); });
  });
  const shootSaved = async () => {
    const n0 = await count();
    await page.click('[data-testid="shutter"]');
    for (let i = 0; i < 60 && (await count()) <= n0; i++) await sleep(250);
    await sleep(300);
  };
  await shootSaved();
  const hi = await widthOfNewest();
  const calls = await page.evaluate(() => window.__stillCalls);
  ok(calls === 1 && hi.w >= 3000, "shutter takes the sensor's full-resolution still", `calls=${calls} ${hi.w}×${hi.h}`);
  ok(Math.abs(hi.w / hi.h - 4 / 3) < 0.03 || Math.abs(hi.w / hi.h - 3 / 4) < 0.03, "still is cropped to the viewfinder's aspect ratio", (hi.w / hi.h).toFixed(3));
  // A failing takePhoto must fall back to a video frame, not lose the shot.
  await page.evaluate(() => { window.ImageCapture = class { async takePhoto() { throw new Error("nope"); } }; });
  await sleep(700);
  await shootSaved();
  const lo = await widthOfNewest();
  ok(lo.w > 300 && lo.w < 2600, "takePhoto failure falls back to a video frame", `${lo.w}×${lo.h}`);
  await page.evaluate(() => { delete window.ImageCapture; });
}

console.log("\n[16] Rear lens selection (main camera first, switchable, remembered)");
{
  const c3 = await browser.newContext({ viewport: { width: 390, height: 844 }, permissions: ["camera"] });
  const p3 = await c3.newPage();
  const errs3 = [];
  p3.on("pageerror", (e) => errs3.push(e.message));
  await p3.addInitScript(() => {
    window.__gum = [];
    const mk = (deviceId, label) => ({ kind: "videoinput", deviceId, label, groupId: "g" + deviceId });
    navigator.mediaDevices.enumerateDevices = async () => [mk("L2", "camera2 2, facing back"), mk("F1", "camera2 1, facing front"), mk("L0", "camera2 0, facing back")];
    const orig = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = async (c) => {
      const v = c.video || {};
      const exact = v.deviceId && v.deviceId.exact;
      window.__gum.push(exact || (v.facingMode && v.facingMode.ideal) || "any");
      const s = await orig({ video: true, audio: false });
      const asked = exact || "L2"; // the browser's default rear pick is the wrong lens
      s.getVideoTracks().forEach((t) => { const g = t.getSettings.bind(t); t.getSettings = () => ({ ...g(), deviceId: asked }); });
      return s;
    };
  });
  await p3.goto(BASE);
  await p3.waitForFunction(() => document.querySelector('[data-testid="camera-status"]')?.textContent === "READY" && document.querySelector('[data-testid="lens-button"]'), null, { timeout: 20000 });
  let gum = await p3.evaluate(() => window.__gum);
  ok(gum[0] === "environment" && gum.includes("L0"), "phone opens on the main rear lens (camera2 0), not the browser's default pick", JSON.stringify(gum));
  ok((await p3.textContent('[data-testid="lens-button"]')).replace(/\s/g, "").includes("1/2"), "lens button shows 1/2", await p3.textContent('[data-testid="lens-button"]'));
  await p3.click('[data-testid="lens-button"]');
  await p3.waitForFunction(() => window.__gum.includes("L2") && document.querySelector('[data-testid="camera-status"]')?.textContent === "READY", null, { timeout: 15000 });
  await sleep(500);
  ok((await p3.textContent('[data-testid="lens-button"]')).replace(/\s/g, "").includes("2/2"), "tapping switches to lens 2/2", await p3.textContent('[data-testid="lens-button"]'));
  await p3.reload();
  await p3.waitForFunction(() => document.querySelector('[data-testid="camera-status"]')?.textContent === "READY", null, { timeout: 20000 });
  gum = await p3.evaluate(() => window.__gum);
  ok(gum[0] === "L2", "chosen lens is remembered after reload", JSON.stringify(gum));
  ok(errs3.length === 0, "no page errors with lens switching", errs3.join("; "));
  await c3.close();
}

console.log("\n[17] Camera still releasing (NotReadableError) is retried");
{
  const c4 = await browser.newContext({ viewport: { width: 390, height: 844 }, permissions: ["camera"] });
  const p4 = await c4.newPage();
  await p4.addInitScript(() => {
    window.__tries = 0;
    const orig = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = async (c) => {
      window.__tries++;
      if (window.__tries <= 2) throw new DOMException("Could not start video source", "NotReadableError");
      return orig(c);
    };
  });
  await p4.goto(BASE);
  await p4.waitForFunction(() => document.querySelector('[data-testid="camera-status"]')?.textContent === "READY", null, { timeout: 20000 });
  ok((await p4.evaluate(() => window.__tries)) === 3, "two NotReadableErrors are retried, camera then opens", String(await p4.evaluate(() => window.__tries)));
  await p4.close();
  const p5 = await c4.newPage();
  await p5.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = async () => { throw new DOMException("busy", "NotReadableError"); };
  });
  await p5.goto(BASE);
  await p5.waitForSelector('[data-testid="camera-error"]', { timeout: 20000 });
  ok(/ถูกใช้งาน/.test(await p5.textContent('[data-testid="camera-error"]')), "a camera that stays busy still reports 'in use'");
  await c4.close();
}

console.log("\n[18] Flash: real flash, torch, torch pulse, screen flash (front)");
{
  const mkCtx = async (fill) => {
    const c = await browser.newContext({ viewport: { width: 390, height: 844 }, permissions: ["camera"] });
    const pg = await c.newPage();
    await pg.addInitScript((fillModes) => {
      window.__torch = []; window.__photoOpts = [];
      const origCaps = MediaStreamTrack.prototype.getCapabilities;
      MediaStreamTrack.prototype.getCapabilities = function () { return { ...origCaps.call(this), torch: true }; };
      const origApply = MediaStreamTrack.prototype.applyConstraints;
      MediaStreamTrack.prototype.applyConstraints = function (c) {
        const adv = (c && c.advanced) || [];
        adv.forEach((a) => { if ("torch" in a) window.__torch.push(a.torch); });
        return Promise.resolve();
      };
      window.ImageCapture = class {
        constructor(t) { this.t = t; }
        async getPhotoCapabilities() { return { fillLightMode: fillModes }; }
        async takePhoto(o) {
          window.__photoOpts.push(o ? o.fillLightMode : null);
          const c = document.createElement("canvas"); c.width = 800; c.height = 600; const x = c.getContext("2d"); x.fillStyle = "#789"; x.fillRect(0, 0, 800, 600);
          return await new Promise((r) => c.toBlob(r, "image/jpeg", 0.9));
        }
      };
      const orig = navigator.mediaDevices.enumerateDevices.bind(navigator.mediaDevices);
      navigator.mediaDevices.enumerateDevices = async () => { const l = await orig(); const v = l.filter((d) => d.kind === "videoinput"); return v.length >= 2 ? l : [...l, { kind: "videoinput", deviceId: "fake2", label: "front", groupId: "g" }]; };
    }, fill);
    await pg.goto(BASE);
    await pg.waitForFunction(() => document.querySelector('[data-testid="camera-status"]')?.textContent === "READY", null, { timeout: 20000 });
    return { c, pg };
  };
  const shootN = async (pg) => {
    const n0 = await pg.evaluate(async () => { const o = indexedDB.open("film-studio"); const db = await new Promise((r) => (o.onsuccess = () => r(o.result))); return await new Promise((r) => { const q = db.transaction("photos").objectStore("photos").count(); q.onsuccess = () => r(q.result); }); });
    await pg.click('[data-testid="shutter"]');
    for (let i = 0; i < 60; i++) {
      await sleep(250);
      const n = await pg.evaluate(async () => { const o = indexedDB.open("film-studio"); const db = await new Promise((r) => (o.onsuccess = () => r(o.result))); return await new Promise((r) => { const q = db.transaction("photos").objectStore("photos").count(); q.onsuccess = () => r(q.result); }); });
      if (n > n0) break;
    }
    await sleep(400);
  };
  const flashLabel = (pg) => pg.getAttribute('[data-testid="flash-button"]', "data-flash");

  // A: phone with a real flash in the photo pipeline
  {
    const { c, pg } = await mkCtx(["off", "auto", "flash"]);
    await pg.waitForSelector('[data-testid="flash-button"]', { timeout: 10000 });
    ok((await flashLabel(pg)) === "off", "flash button starts OFF");
    await pg.click('[data-testid="flash-button"]'); await pg.click('[data-testid="flash-button"]');
    ok((await flashLabel(pg)) === "on", "flash cycles OFF → AUTO → ON");
    await shootN(pg);
    const o = await pg.evaluate(() => window.__photoOpts);
    ok(o.length === 1 && o[0] === "flash", "ON asks the phone to fire its flash (fillLightMode=flash)", JSON.stringify(o));
    await pg.click('[data-testid="flash-button"]');
    ok((await flashLabel(pg)) === "torch", "next mode is TORCH");
    await sleep(300);
    ok((await pg.evaluate(() => window.__torch)).slice(-1)[0] === true, "TORCH turns the LED on continuously", JSON.stringify(await pg.evaluate(() => window.__torch)));
    await pg.click('[data-testid="flash-button"]');
    await sleep(300);
    ok((await flashLabel(pg)) === "off" && (await pg.evaluate(() => window.__torch)).slice(-1)[0] === false, "back to OFF turns the LED off");
    await c.close();
  }
  // B: torch only (no flash in takePhoto): ON pulses the torch around the shot
  {
    const { c, pg } = await mkCtx(["off"]);
    await pg.waitForSelector('[data-testid="flash-button"]', { timeout: 10000 });
    await pg.click('[data-testid="flash-button"]'); await pg.click('[data-testid="flash-button"]');
    await pg.evaluate(() => { window.__torch.length = 0; });
    await shootN(pg);
    const t = await pg.evaluate(() => window.__torch);
    const o = await pg.evaluate(() => window.__photoOpts);
    ok(t.length >= 2 && t[0] === true && t[t.length - 1] === false, "torch-only phone: ON lights the torch for the shot, then switches it off", JSON.stringify(t));
    ok(o.length === 1 && o[0] === null, "photo itself taken without fillLightMode", JSON.stringify(o));
    await c.close();
  }
  // C: front camera uses the screen as flash
  {
    const { c, pg } = await mkCtx(["off"]);
    await pg.click('[data-testid="flip-button"]');
    await pg.waitForFunction(() => document.querySelector('[data-testid="camera-status"]')?.textContent === "READY", null, { timeout: 15000 });
    await sleep(600);
    await pg.waitForSelector('[data-testid="flash-button"]', { timeout: 10000 });
    await pg.click('[data-testid="flash-button"]');
    ok((await flashLabel(pg)) === "on", "front camera offers OFF / ON (screen flash)");
    await pg.evaluate(() => {
      window.__sawFlash = false;
      const el = document.querySelector('[data-testid="screen-flash"]');
      new MutationObserver(() => { if (el.getAttribute("data-on") === "1") window.__sawFlash = true; }).observe(el, { attributes: true });
    });
    await shootN(pg);
    ok(await pg.evaluate(() => window.__sawFlash), "screen turns white during the shot");
    ok((await pg.getAttribute('[data-testid="screen-flash"]', "data-on")) === "0", "screen flash switches off afterwards");
    await c.close();
  }
  // D: a camera with no flash shows no flash button
  {
    const c = await browser.newContext({ viewport: { width: 390, height: 844 }, permissions: ["camera"] });
    const pg = await c.newPage();
    await pg.goto(BASE);
    await pg.waitForFunction(() => document.querySelector('[data-testid="camera-status"]')?.textContent === "READY", null, { timeout: 20000 });
    await sleep(800);
    ok((await pg.locator('[data-testid="flash-button"]').count()) === 0, "back camera without a flash hides the flash button");
    await c.close();
  }
}

console.log("\n[19] Camera body follows the film's maker");
{
  const expect = [["classic-chrome", "fuji", "FUJIFILM"], ["gold-200", "kodak", "KODAK"], ["leica-natural", "leica", "LEICA"], ["polaroid", "polaroid", "POLAROID"], ["cinestill-800t", "cinestill", "CINESTILL"], ["alpine-frost", "studio", "FILM STUDIO"]];
  await page.reload();
  await page.waitForFunction(() => document.querySelector('[data-testid="camera-status"]')?.textContent === "READY", null, { timeout: 15000 });
  for (const [id, skin, word] of expect) {
    await page.locator(`[data-testid="preset-strip"] [data-preset="${id}"]`).click();
    await sleep(250);
    const got = await page.getAttribute("[data-skin]", "data-skin");
    const wm = await page.textContent('[data-testid="brand"]');
    ok(got === skin && wm === word, `${id} → ${skin} body, "${word}" engraved`, `${got} / ${wm}`);
  }
}

console.log("\n[20] One skin across every screen");
{
  await page.reload();
  await page.waitForFunction(() => document.querySelector('[data-testid="camera-status"]')?.textContent === "READY", null, { timeout: 15000 });
  await page.locator('[data-testid="preset-strip"] [data-preset="gold-200"]').click();
  await sleep(300);
  await shootAndWait();
  await page.click('[data-testid="fx-button"]');
  await sleep(400);
  ok((await page.locator('[data-testid="body-caps"]').count()) === 1, "MENU lists what this phone's camera body can do");
  ok(/Kodak|KODAK/.test(await page.locator(".sk-panel").first().textContent()), "MENU title carries the body's maker");
  const ink = await page.evaluate(() => getComputedStyle(document.querySelector(".sk-panel")).color);
  ok(ink === "rgb(244, 239, 225)", "MENU panel uses the Kodak body ink", ink);
  await page.keyboard.press("Escape");
  await sleep(300);
  await page.click('[data-testid="gallery-button"]');
  await sleep(400);
  ok((await page.getAttribute('[data-testid="gallery"]', "data-skin")) === "kodak", "contact sheet wears the Kodak body");
  await page.locator('[data-testid="gallery-thumb"]').first().click();
  await page.waitForSelector('[data-testid="viewer-image"]');
  ok((await page.getAttribute('[data-testid="viewer"]', "data-skin")) === "kodak", "viewer wears the photo's body");
  ok((await page.locator('[data-testid="db-mode"] .v').textContent()) === "A", "data back shows the exposure mode");
  ok((await page.locator('[data-testid="db-flash"] .v').textContent()) === "OFF", "data back shows flash state");
  ok(/Gold/.test(await page.locator('[data-testid="db-film"] .v').textContent()), "data back shows the film");
  await page.click('[data-testid="viewer-edit"]');
  await page.waitForSelector('[data-testid="editor-canvas"]');
  ok((await page.getAttribute('[data-testid="editor"]', "data-skin")) === "kodak", "darkroom starts in the photo's body");
  await page.click('[data-testid="tab-film"]');
  await page.locator('[data-testid="editor"] [data-preset="polaroid"]').click();
  await sleep(300);
  ok((await page.getAttribute('[data-testid="editor"]', "data-skin")) === "polaroid", "picking another film in the darkroom swaps the body");
  await page.click('[data-testid="editor"] button[aria-label="ปิดโดยไม่บันทึก"]');
  await page.click('[data-testid="viewer-close"]').catch(() => {});
  await page.click('[data-testid="gallery-back"]').catch(() => {});
}

console.log("\n[21] Android app: save to the phone's gallery (window.FilmNative bridge)");
{
  const pg = await ctx.newPage();
  await pg.addInitScript(() => {
    window.__saved = [];
    window.__shared = [];
    window.__chunks = [];
    const parts = {};
    window.FilmNative = {
      ping: () => JSON.stringify({ sdk: 34, model: "Pixel Test" }),
      append: (id, first, data) => { parts[id] = (first === "1" ? "" : parts[id] || "") + data; window.__chunks.push(data.length); return "ok"; },
      commit: (id, name, mime) => { const d = parts[id]; window.__saved.push({ name, mime, len: d.length, head: d.slice(0, 4) }); return "OK:Pictures/Film Studio/" + name; },
      share: (id, name) => { window.__shared.push({ name, len: parts[id].length }); return "ok"; },
    };
  });
  pg.on("pageerror", (e) => errors.push("pageerror(native): " + e.message));
  await pg.goto(BASE);
  await pg.waitForFunction(() => document.querySelector('[data-testid="camera-status"]')?.textContent === "READY", null, { timeout: 20000 });
  await pg.click('[data-testid="gallery-button"]');
  await pg.locator('[data-testid="gallery-thumb"]').first().click();
  await pg.waitForSelector('[data-testid="viewer-image"]');
  ok(/แกลเลอรี/.test(await pg.locator('[data-testid="save-label"]').textContent()), "button says it saves to the gallery inside the app");
  ok((await pg.locator('[data-testid="viewer-share"]').count()) === 1, "share button is present inside the app");
  await pg.click('[data-testid="viewer-download"]');
  await pg.waitForFunction(() => window.__saved.length === 1, null, { timeout: 8000 });
  const saved = await pg.evaluate(() => window.__saved[0]);
  ok(/\.jpg$/.test(saved.name) && saved.mime === "image/jpeg" && saved.head === "/9j/" && saved.len > 1000, "native side receives a JPEG with a proper name", JSON.stringify(saved));
  ok((await pg.locator('[data-testid="toast"]').textContent()).trim() === "ดาวน์โหลดเสร็จแล้ว", "toast is short: ดาวน์โหลดเสร็จแล้ว");
  ok((await pg.evaluate(() => window.__chunks.length)) >= 1, "picture is sent to the native side in pieces");
  await pg.click('[data-testid="viewer-share"]');
  await pg.waitForFunction(() => window.__shared.length === 1, null, { timeout: 8000 });
  ok((await pg.evaluate(() => window.__shared[0].len)) > 1000, "share sheet route sends the whole picture too");
  await pg.click('[data-testid="viewer-close"]');
  await pg.click('[data-testid="gallery-back"]');
  await pg.click('[data-testid="fx-button"]');
  await pg.waitForSelector('[data-testid="native-info"]', { timeout: 5000 });
  ok(/SDK 34/.test(await pg.locator('[data-testid="native-info"]').textContent()), "MENU shows the native side is reachable");
  await pg.close();
}

console.log("\n[22] Android app: only Capacitor's bare bridge exists (no @capacitor/core, no registerPlugin)");
{
  const pg = await ctx.newPage();
  await pg.addInitScript(() => {
    window.__calls = [];
    const parts = {};
    // This is all the native bridge injects when the web app does not bundle @capacitor/core.
    window.Capacitor = {
      isNative: true,
      platform: "android",
      PluginHeaders: [],
      nativePromise: async (plugin, method, o) => {
        window.__calls.push(plugin + "." + method);
        if (plugin !== "PhotoSaver") throw new Error("unknown plugin");
        if (method === "ping") return { sdk: 33, model: "Bare" };
        if (method === "append") { parts[o.id] = (o.first ? "" : parts[o.id] || "") + o.data; return; }
        if (method === "commit") return { path: "Pictures/Film Studio/" + o.name };
        if (method === "share") return;
        throw new Error("method not implemented");
      },
    };
  });
  await pg.goto(BASE);
  await pg.waitForFunction(() => document.querySelector('[data-testid="camera-status"]')?.textContent === "READY", null, { timeout: 20000 });
  await pg.click('[data-testid="gallery-button"]');
  await pg.locator('[data-testid="gallery-thumb"]').first().click();
  await pg.waitForSelector('[data-testid="viewer-image"]');
  ok(/แกลเลอรี/.test(await pg.locator('[data-testid="save-label"]').textContent()), "app is detected from the bare bridge");
  await pg.click('[data-testid="viewer-download"]');
  await pg.waitForFunction(() => window.__calls.includes("PhotoSaver.commit"), null, { timeout: 8000 });
  ok(true, "save goes through nativePromise");
  await pg.close();
}

console.log("\n[23] Gallery: select many photos, then download / share / delete");
{
  const pg = await ctx.newPage();
  await pg.addInitScript(() => {
    window.__saved = [];
    window.__staged = [];
    window.__shared = [];
    const parts = {};
    window.FilmNative = {
      ping: () => JSON.stringify({ sdk: 34, model: "Pixel Test" }),
      append: (id, first, data) => { parts[id] = (first === "1" ? "" : parts[id] || "") + data; return "ok"; },
      commit: (id, name) => { window.__saved.push(name); return "OK:Pictures/Film Studio/" + name; },
      share: () => "ok",
      stage: (id, name) => { window.__staged.push({ name, len: parts[id].length }); return "ok"; },
      shareStaged: (names, mime) => { window.__shared.push({ names: names.split("\n"), mime }); return "ok"; },
    };
  });
  pg.on("pageerror", (e) => errors.push("pageerror(select): " + e.message));
  await pg.goto(BASE);
  await pg.waitForFunction(() => document.querySelector('[data-testid="camera-status"]')?.textContent === "READY", null, { timeout: 20000 });
  await pg.click('[data-testid="gallery-button"]');
  await pg.waitForSelector('[data-testid="gallery-thumb"]');
  const total = await pg.locator('[data-testid="gallery-thumb"]').count();
  ok(total >= 6, "gallery has photos to select", `(${total})`);
  ok((await pg.locator('[data-testid="select-bar"]').count()) === 0, "no action bar until selecting");
  await pg.click('[data-testid="select-start"]');
  ok((await pg.locator('[data-testid="select-bar"]').count()) === 1, "action bar appears in select mode");
  ok(await pg.locator('[data-testid="select-download"]').isDisabled(), "actions are disabled with nothing selected");
  await pg.locator('[data-testid="gallery-thumb"]').nth(0).click();
  await pg.locator('[data-testid="gallery-thumb"]').nth(2).click();
  await pg.locator('[data-testid="gallery-thumb"]').nth(3).click();
  ok(/3/.test(await pg.locator('[data-testid="select-count"]').textContent()), "tapping photos selects them (3)");
  await pg.locator('[data-testid="gallery-thumb"]').nth(2).click();
  ok(/2/.test(await pg.locator('[data-testid="select-count"]').textContent()), "tapping again unselects (2)");
  ok((await pg.locator('[data-testid="viewer"]').count()) === 0, "taps do not open the viewer while selecting");
  await pg.click('[data-testid="select-all"]');
  ok((await pg.locator('[data-testid="thumb-checked"]').count()) === total, "select all checks every photo");
  await pg.click('[data-testid="select-all"]');
  ok((await pg.locator('[data-testid="thumb-checked"]').count()) === 0, "select all again clears");
  await pg.locator('[data-testid="select-roll"]').first().click();
  ok((await pg.locator('[data-testid="thumb-checked"]').count()) >= 1, "select a whole roll");
  await pg.click('[data-testid="select-all"]');
  await pg.click('[data-testid="select-all"]');
  // download two
  await pg.locator('[data-testid="gallery-thumb"]').nth(0).click();
  await pg.locator('[data-testid="gallery-thumb"]').nth(1).click();
  await pg.click('[data-testid="select-download"]');
  await pg.waitForFunction(() => window.__saved.length === 2, null, { timeout: 10000 });
  ok(new Set(await pg.evaluate(() => window.__saved)).size === 2, "both photos are saved to the phone gallery under different names");
  await pg.waitForFunction(() => document.querySelector('[data-testid="toast"]')?.textContent.trim() === "ดาวน์โหลดเสร็จแล้ว", null, { timeout: 5000 });
  ok(true, "toast says ดาวน์โหลดเสร็จแล้ว");
  ok((await pg.locator('[data-testid="select-bar"]').count()) === 0, "select mode ends after downloading");
  // share three together
  await pg.click('[data-testid="select-start"]');
  for (const i of [0, 1, 2]) await pg.locator('[data-testid="gallery-thumb"]').nth(i).click();
  await pg.click('[data-testid="select-share"]');
  await pg.waitForFunction(() => window.__shared.length === 1, null, { timeout: 10000 });
  const sh = await pg.evaluate(() => ({ s: window.__shared[0], st: window.__staged }));
  ok(sh.s.names.length === 3 && sh.st.length === 3 && sh.st.every((x) => x.len > 1000), "share sends all 3 photos in ONE share sheet");
  // long press starts selecting
  await pg.locator('[data-testid="gallery-thumb"]').nth(4).hover();
  await pg.mouse.down();
  await sleep(700);
  await pg.mouse.up();
  ok(/1/.test(await pg.locator('[data-testid="select-count"]').textContent().catch(() => "")), "pressing and holding a photo starts selecting it");
  ok((await pg.locator('[data-testid="viewer"]').count()) === 0, "long press does not also open the viewer");
  await pg.click('[data-testid="select-cancel"]');
  ok((await pg.locator('[data-testid="select-bar"]').count()) === 0, "✕ leaves select mode");
  // delete two with confirmation
  await pg.click('[data-testid="select-start"]');
  await pg.locator('[data-testid="gallery-thumb"]').nth(0).click();
  await pg.locator('[data-testid="gallery-thumb"]').nth(1).click();
  await pg.click('[data-testid="select-delete"]');
  ok((await pg.locator('[role="alertdialog"]').count()) === 1, "delete asks first");
  await pg.locator('[role="alertdialog"] button', { hasText: /^ยกเลิก$/ }).click();
  ok((await pg.locator('[data-testid="gallery-thumb"]').count()) === total, "cancel keeps the photos");
  await pg.click('[data-testid="select-delete"]');
  await pg.locator('[role="alertdialog"] button', { hasText: /^ลบ$/ }).click();
  await pg.waitForFunction((n) => document.querySelectorAll('[data-testid="gallery-thumb"]').length === n, total - 2, { timeout: 8000 });
  ok(true, "confirming deletes both photos");
  ok((await pg.locator('[data-testid="toast"]').textContent()).includes("ลบ 2 รูปแล้ว"), "toast: ลบ 2 รูปแล้ว");
  await pg.reload();
  await pg.waitForFunction(() => document.querySelector('[data-testid="camera-status"]')?.textContent === "READY", null, { timeout: 20000 });
  await pg.click('[data-testid="gallery-button"]');
  await pg.waitForSelector('[data-testid="gallery-thumb"]');
  ok((await pg.locator('[data-testid="gallery-thumb"]').count()) === total - 2, "deleted photos stay deleted after reload");
  await pg.close();
}

console.log("\n[24] Gallery in a normal browser: several downloads");
{
  const pg = await ctx.newPage();
  pg.on("pageerror", (e) => errors.push("pageerror(select-web): " + e.message));
  await pg.addInitScript(() => {
    const orig = HTMLAnchorElement.prototype.click;
    window.__anchors = [];
    HTMLAnchorElement.prototype.click = function () { window.__anchors.push({ d: this.download, t: this.href.slice(0, 20) }); return orig.apply(this, arguments); };
  });
  await pg.goto(BASE);
  await pg.waitForFunction(() => document.querySelector('[data-testid="camera-status"]')?.textContent === "READY", null, { timeout: 20000 });
  await pg.click('[data-testid="gallery-button"]');
  await pg.waitForSelector('[data-testid="gallery-thumb"]');
  const names = [];
  pg.on("download", (d) => names.push(d.suggestedFilename()));
  await pg.click('[data-testid="select-start"]');
  await pg.locator('[data-testid="gallery-thumb"]').nth(0).click();
  await pg.locator('[data-testid="gallery-thumb"]').nth(1).click();
  await pg.locator('[data-testid="gallery-thumb"]').nth(2).click();
  await pg.click('[data-testid="select-download"]');
  await pg.waitForFunction(() => document.querySelector('[data-testid="toast"]')?.textContent.trim() === "ดาวน์โหลดเสร็จแล้ว", null, { timeout: 10000 });
  ok(names.length === 3 && new Set(names).size === 3 && names.every((n) => /\.jpg$/.test(n)), "3 files are downloaded with different names", names.join(", ") + " :: " + JSON.stringify(await pg.evaluate(() => window.__anchors)));
  await pg.close();
}

console.log("\n[12] Runtime errors");
ok(errors.length === 0, "no uncaught errors in console", errors.length ? "\n" + errors.join("\n") : "");

await browser.close();
console.log(`\n${pass} passed, ${fails.length} failed`);
if (fails.length) {
  console.log("Failed:\n - " + fails.join("\n - "));
  process.exit(1);
}
