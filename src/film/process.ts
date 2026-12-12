import type { DevelopSettings } from "../types";
import { FilmGL, webglAvailable } from "./glRenderer";
import { renderCPU } from "./cpuRenderer";
import { resolveUniforms } from "./pipeline";
import { composePrint } from "./compose";

let shared: FilmGL | null = null;
let glChecked = false;
let glOk = false;

export function hasWebGL() {
  if (!glChecked) {
    glOk = webglAvailable();
    glChecked = true;
  }
  return glOk;
}

/** Shared full-resolution renderer used for capture and editor export. */
function sharedRenderer(): FilmGL | null {
  if (!hasWebGL()) return null;
  if (shared && !shared.lost) return shared;
  try {
    shared = new FilmGL(document.createElement("canvas"), { preserve: true });
  } catch {
    shared = null;
    glOk = false;
  }
  return shared;
}

export function maxOutputSize() {
  return sharedRenderer()?.maxSize ?? 2048;
}

export type Drawable = HTMLImageElement | HTMLCanvasElement | ImageBitmap | HTMLVideoElement;

export function sizeOf(src: Drawable) {
  if (src instanceof HTMLVideoElement) return { w: src.videoWidth, h: src.videoHeight };
  if (src instanceof HTMLImageElement) return { w: src.naturalWidth, h: src.naturalHeight };
  return { w: src.width, h: src.height };
}

/** Run the film pipeline on an image and return a canvas with the developed (borderless) frame. */
export function developToCanvas(src: Drawable, settings: DevelopSettings, maxSize?: number): HTMLCanvasElement {
  const { w, h } = sizeOf(src);
  const limit = Math.min(maxSize ?? Infinity, maxOutputSize());
  const k = Math.min(1, limit / Math.max(w, h));
  const ow = Math.max(1, Math.round(w * k));
  const oh = Math.max(1, Math.round(h * k));
  const u = resolveUniforms(settings);
  const view = { zoom: 1, mirror: false };
  const out = document.createElement("canvas");
  out.width = ow;
  out.height = oh;
  const r = sharedRenderer();
  if (r) {
    r.render(src, u, view, ow, oh, 0);
    out.getContext("2d")!.drawImage(r.canvas, 0, 0);
  } else {
    renderCPU(src, u, view, out, ow, oh, 0);
  }
  return out;
}

export function canvasToBlob(c: HTMLCanvasElement, type = "image/jpeg", quality = 0.92): Promise<Blob> {
  return new Promise((resolve, reject) => {
    c.toBlob((b) => (b ? resolve(b) : reject(new Error("Could not encode image"))), type, quality);
  });
}

export async function loadImage(blob: Blob): Promise<Drawable> {
  // Always hand back a plain canvas: WebGL ignores UNPACK_FLIP_Y for ImageBitmap,
  // which would develop the photo upside down.
  let bmp: ImageBitmap | HTMLImageElement | null = null;
  if ("createImageBitmap" in window) {
    try {
      bmp = await createImageBitmap(blob);
    } catch {
      bmp = null;
    }
  }
  let url: string | null = null;
  if (!bmp) {
    url = URL.createObjectURL(blob);
    const img = new Image();
    img.decoding = "async";
    img.src = url;
    await img.decode();
    bmp = img;
  }
  const w = bmp instanceof HTMLImageElement ? bmp.naturalWidth : bmp.width;
  const h = bmp instanceof HTMLImageElement ? bmp.naturalHeight : bmp.height;
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  c.getContext("2d")!.drawImage(bmp, 0, 0);
  if (bmp instanceof ImageBitmap) bmp.close();
  if (url) URL.revokeObjectURL(url);
  return c;
}

export function makeThumb(src: HTMLCanvasElement, size = 480): HTMLCanvasElement {
  const k = Math.min(1, size / Math.max(src.width, src.height));
  const c = document.createElement("canvas");
  c.width = Math.round(src.width * k);
  c.height = Math.round(src.height * k);
  const ctx = c.getContext("2d")!;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(src, 0, 0, c.width, c.height);
  return c;
}

export interface Developed {
  processed: Blob;
  thumb: Blob;
  width: number;
  height: number;
}

/** Develop a raw frame to the final print (film look + border + date). */
export async function developPhoto(raw: Drawable, settings: DevelopSettings): Promise<Developed> {
  const film = developToCanvas(raw, settings);
  const print = composePrint(film, settings);
  const [processed, thumb] = await Promise.all([
    canvasToBlob(print, "image/jpeg", 0.92),
    canvasToBlob(makeThumb(print), "image/jpeg", 0.82),
  ]);
  return { processed, thumb, width: print.width, height: print.height };
}

/**
 * Grab the current camera frame at full sensor resolution, with digital zoom
 * crop and front-camera mirroring baked in, so the photo matches the viewfinder.
 */
export function grabFrame(video: HTMLVideoElement, digitalZoom: number, mirror: boolean): HTMLCanvasElement {
  const vw = video.videoWidth;
  const vh = video.videoHeight;
  const z = Math.max(1, digitalZoom);
  const cw = Math.round(vw / z);
  const ch = Math.round(vh / z);
  const c = document.createElement("canvas");
  c.width = cw;
  c.height = ch;
  const ctx = c.getContext("2d")!;
  if (mirror) {
    ctx.translate(cw, 0);
    ctx.scale(-1, 1);
  }
  ctx.drawImage(video, (vw - cw) / 2, (vh - ch) / 2, cw, ch, 0, 0, cw, ch);
  return c;
}

/**
 * Turn a full-resolution still (from ImageCapture.takePhoto) into the canvas the pipeline develops.
 * Crops to the preview's aspect ratio so the photo matches the framing, applies digital zoom and
 * mirroring like grabFrame, and caps the long side to keep phones within WebGL texture limits.
 */
export async function grabStill(blob: Blob, aspect: number, digitalZoom: number, mirror: boolean, maxSide = 4096): Promise<HTMLCanvasElement> {
  const bmp = await createImageBitmap(blob, { imageOrientation: "from-image" } as ImageBitmapOptions);
  try {
    // Largest crop of the still with the preview's aspect, then zoom in further if asked.
    let sw = bmp.width;
    let sh = Math.round(sw / aspect);
    if (sh > bmp.height) {
      sh = bmp.height;
      sw = Math.round(sh * aspect);
    }
    const z = Math.max(1, digitalZoom);
    sw = Math.round(sw / z);
    sh = Math.round(sh / z);
    const k = Math.min(1, maxSide / Math.max(sw, sh));
    const cw = Math.max(1, Math.round(sw * k));
    const ch = Math.max(1, Math.round(sh * k));
    const c = document.createElement("canvas");
    c.width = cw;
    c.height = ch;
    const ctx = c.getContext("2d")!;
    if (mirror) {
      ctx.translate(cw, 0);
      ctx.scale(-1, 1);
    }
    ctx.drawImage(bmp, (bmp.width - sw) / 2, (bmp.height - sh) / 2, sw, sh, 0, 0, cw, ch);
    return c;
  } finally {
    bmp.close();
  }
}
