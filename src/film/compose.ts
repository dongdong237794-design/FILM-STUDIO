import type { DevelopSettings } from "../types";
import { presetInfo } from "./selection";

/*
 * Final print composition on a 2D canvas: optional film border (35mm negative
 * rebate with sprocket holes and edge print, or an instant-film frame) and the
 * orange seven-segment date imprint of a point-and-shoot data back.
 */

// Seven-segment map: a b c d e f g
const SEG: Record<string, number[]> = {
  "0": [1, 1, 1, 1, 1, 1, 0],
  "1": [0, 1, 1, 0, 0, 0, 0],
  "2": [1, 1, 0, 1, 1, 0, 1],
  "3": [1, 1, 1, 1, 0, 0, 1],
  "4": [0, 1, 1, 0, 0, 1, 1],
  "5": [1, 0, 1, 1, 0, 1, 1],
  "6": [1, 0, 1, 1, 1, 1, 1],
  "7": [1, 1, 1, 0, 0, 0, 0],
  "8": [1, 1, 1, 1, 1, 1, 1],
  "9": [1, 1, 1, 1, 0, 1, 1],
};

function segPath(ctx: CanvasRenderingContext2D, x: number, y: number, len: number, t: number, vertical: boolean) {
  const h = t / 2;
  ctx.beginPath();
  if (vertical) {
    ctx.moveTo(x, y);
    ctx.lineTo(x + h, y + h);
    ctx.lineTo(x + h, y + len - h);
    ctx.lineTo(x, y + len);
    ctx.lineTo(x - h, y + len - h);
    ctx.lineTo(x - h, y + h);
  } else {
    ctx.moveTo(x, y);
    ctx.lineTo(x + h, y - h);
    ctx.lineTo(x + len - h, y - h);
    ctx.lineTo(x + len, y);
    ctx.lineTo(x + len - h, y + h);
    ctx.lineTo(x + h, y + h);
  }
  ctx.closePath();
  ctx.fill();
}

function drawDigit(ctx: CanvasRenderingContext2D, ch: string, x: number, y: number, h: number) {
  const w = h * 0.52;
  const t = h * 0.13;
  const g = t * 0.18; // gap between segments
  const half = h / 2;
  const s = SEG[ch];
  if (!s) return;
  if (s[0]) segPath(ctx, x + g, y, w - 2 * g, t, false);
  if (s[1]) segPath(ctx, x + w, y + g, half - 2 * g, t, true);
  if (s[2]) segPath(ctx, x + w, y + half + g, half - 2 * g, t, true);
  if (s[3]) segPath(ctx, x + g, y + h, w - 2 * g, t, false);
  if (s[4]) segPath(ctx, x, y + half + g, half - 2 * g, t, true);
  if (s[5]) segPath(ctx, x, y + g, half - 2 * g, t, true);
  if (s[6]) segPath(ctx, x + g, y + half, w - 2 * g, t, false);
}

export function formatDateStamp(ts: number) {
  const d = new Date(ts);
  const yy = String(d.getFullYear()).slice(-2);
  const mm = String(d.getMonth() + 1).padStart(2, " ");
  const dd = String(d.getDate()).padStart(2, "0");
  return `'${yy} ${mm} ${dd}`;
}

/** Draw the date imprint into the bottom-right of the image rectangle. */
export function drawDateStamp(ctx: CanvasRenderingContext2D, ts: number, ix: number, iy: number, iw: number, ih: number) {
  const text = formatDateStamp(ts);
  const short = Math.min(iw, ih);
  const h = Math.max(10, short * 0.034);
  const adv = h * 0.78;
  const space = h * 0.42;
  let width = 0;
  for (const c of text) width += c === " " ? space : c === "'" ? h * 0.3 : adv;
  let x = ix + iw - width - short * 0.045;
  const y = iy + ih - h - short * 0.045;

  ctx.save();
  // Skew like the LED data-back digits.
  ctx.translate(x, y);
  ctx.transform(1, 0, -0.1, 1, 0, 0);
  ctx.translate(-x, -y);
  const draw = () => {
    let cx = x;
    for (const c of text) {
      if (c === " ") {
        cx += space;
      } else if (c === "'") {
        ctx.fillRect(cx, y - h * 0.02, h * 0.1, h * 0.26);
        cx += h * 0.3;
      } else {
        drawDigit(ctx, c, cx, y, h);
        cx += adv;
      }
    }
  };
  ctx.globalCompositeOperation = "screen";
  ctx.shadowColor = "rgba(255,120,30,0.9)";
  ctx.shadowBlur = h * 0.55;
  ctx.fillStyle = "rgba(255,110,25,0.75)";
  draw();
  ctx.shadowBlur = 0;
  ctx.fillStyle = "rgba(255,196,120,0.95)";
  ctx.globalCompositeOperation = "source-over";
  ctx.globalAlpha = 0.85;
  draw();
  ctx.restore();
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function frameLabel(n: number) {
  return `${n}`;
}

/** Compose the final print. Returns a new canvas. */
export function composePrint(film: HTMLCanvasElement, s: DevelopSettings): HTMLCanvasElement {
  const preset = presetInfo(s);
  const iw = film.width;
  const ih = film.height;
  const out = document.createElement("canvas");
  const ctx = () => out.getContext("2d")!;

  if (!s.effects.border) {
    out.width = iw;
    out.height = ih;
    const c = ctx();
    c.drawImage(film, 0, 0);
    if (s.effects.date) drawDateStamp(c, s.takenAt, 0, 0, iw, ih);
    return out;
  }

  const short = Math.min(iw, ih);

  if (preset.border === "instant") {
    const side = Math.round(short * 0.065);
    const top = side;
    const bottom = Math.round(short * 0.26);
    const portraitish = ih >= iw;
    out.width = iw + side * 2;
    out.height = ih + top + (portraitish ? bottom : bottom * 0.85);
    const c = ctx();
    const grd = c.createLinearGradient(0, 0, 0, out.height);
    grd.addColorStop(0, "#f7f3ea");
    grd.addColorStop(1, "#efe8da");
    c.fillStyle = grd;
    c.fillRect(0, 0, out.width, out.height);
    // Paper tooth
    const img = c.getImageData(0, 0, out.width, out.height);
    let seed = 1234567;
    for (let i = 0; i < img.data.length; i += 4) {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      const n = ((seed >>> 24) - 128) / 128;
      img.data[i] += n * 4;
      img.data[i + 1] += n * 4;
      img.data[i + 2] += n * 4;
    }
    c.putImageData(img, 0, 0);
    c.drawImage(film, side, top);
    // Inner edge shadow where the image sits under the frame
    c.save();
    c.strokeStyle = "rgba(40,28,18,0.35)";
    c.lineWidth = Math.max(1, short * 0.003);
    c.strokeRect(side, top, iw, ih);
    c.restore();
    if (s.effects.date) drawDateStamp(c, s.takenAt, side, top, iw, ih);
    return out;
  }

  // 35mm negative rebate. Sprockets run along the long side.
  const horizontal = iw >= ih;
  const band = Math.round(short * 0.16);
  const edge = Math.round(short * 0.035);
  out.width = horizontal ? iw + edge * 2 : iw + band * 2;
  out.height = horizontal ? ih + band * 2 : ih + edge * 2;
  const c = ctx();
  c.fillStyle = "#17110d";
  c.fillRect(0, 0, out.width, out.height);
  const ix = horizontal ? edge : band;
  const iy = horizontal ? band : edge;
  c.drawImage(film, ix, iy);
  c.strokeStyle = "rgba(0,0,0,0.6)";
  c.lineWidth = Math.max(1, short * 0.004);
  c.strokeRect(ix, iy, iw, ih);

  // Sprocket holes: lit from behind like a scanner backlight.
  const long = horizontal ? out.width : out.height;
  const holeL = band * 0.36;
  const holeS = band * 0.26;
  const pitch = holeL * 1.85;
  const count = Math.floor(long / pitch);
  const start = (long - count * pitch) / 2 + (pitch - holeL) / 2;
  c.fillStyle = "#f3e6cc";
  for (let i = 0; i < count; i++) {
    const p = start + i * pitch;
    for (const side of [0, 1]) {
      const off = side === 0 ? band * 0.2 : (horizontal ? out.height : out.width) - band * 0.2 - holeS;
      if (horizontal) roundRect(c, p, off, holeL, holeS, holeS * 0.22);
      else roundRect(c, off, p, holeS, holeL, holeS * 0.22);
      c.fill();
    }
  }

  // Edge print (amber, like a latent-image edge marking).
  const fs = Math.max(9, band * 0.2);
  c.fillStyle = "rgba(240,150,60,0.92)";
  c.font = `600 ${fs}px "IBM Plex Mono", ui-monospace, monospace`;
  c.textBaseline = "middle";
  const n = s.frameNo;
  const labels: [string, number][] = [
    [preset.code, 0.1],
    [`▸ ${frameLabel(n)}`, 0.42],
    [`${frameLabel(n)}A`, 0.52],
    [preset.code, 0.7],
  ];
  const lineOff = band * 0.79;
  c.save();
  if (horizontal) {
    for (const [t, at] of labels) c.fillText(t, out.width * at, lineOff);
  } else {
    c.translate(out.width - lineOff, 0);
    c.rotate(Math.PI / 2);
    for (const [t, at] of labels) c.fillText(t, out.height * at, 0);
  }
  c.restore();

  if (s.effects.date) drawDateStamp(c, s.takenAt, ix, iy, iw, ih);
  return out;
}
