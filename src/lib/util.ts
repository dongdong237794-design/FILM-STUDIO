import { useEffect, useState } from "react";
import type { PhotoRecord } from "../types";
import { presetInfo } from "../film/selection";

/** Object URL for a blob, revoked automatically. */
export function useObjectURL(blob: Blob | null | undefined) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!blob) {
      setUrl(null);
      return;
    }
    const u = URL.createObjectURL(blob);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [blob]);
  return url;
}

export function uid() {
  if (crypto?.randomUUID) return crypto.randomUUID();
  return Date.now().toString(36) + Math.random().toString(36).slice(2);
}

export function fileName(p: PhotoRecord) {
  const d = new Date(p.settings.takenAt);
  const pad = (n: number) => String(n).padStart(2, "0");
  const stamp = `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
  // ASCII only: browsers and share targets can turn a Thai/emoji file name into plain "download" or reject it.
  const preset = presetInfo(p.settings).name.replace(/[^A-Za-z0-9]+/g, "") || "Look";
  return `FILMSTUDIO_${stamp}_${preset}_${pad(p.frameNo)}A.jpg`;
}

interface DownloadsApi {
  save(o: { filename: string; data: Blob }): Promise<unknown>;
}

/** Hosted previews (sandboxed iframes) ignore <a download>; they offer a `downloads` capability instead. */
async function hostDownloads(): Promise<DownloadsApi | null> {
  try {
    const c = (window as unknown as { claude?: { use?: (n: string) => Promise<unknown> } }).claude;
    if (!c?.use) return null;
    return ((await c.use("downloads")) as DownloadsApi | null) ?? null;
  } catch {
    return null;
  }
}

interface PhotoSaverApi {
  ping(): Promise<{ sdk?: number; model?: string }>;
  append(o: { id: string; data: string; first: boolean }): Promise<void>;
  commit(o: { id: string; name: string; mime: string }): Promise<{ uri?: string; path?: string } | void>;
  share(o: { id: string; name: string; mime: string }): Promise<void>;
  /** Keep a received picture under its file name so several can be shared together. */
  stage(o: { id: string; name: string }): Promise<void>;
  /** One share sheet for every staged picture (names separated by newlines). */
  shareStaged(o: { names: string; mime: string }): Promise<void>;
}

/** window.FilmNative: a plain WebView JavaScript interface added by MainActivity (strings in, strings out). */
interface FilmNativeJs {
  ping(): string;
  append(id: string, first: string, data: string): string;
  commit(id: string, name: string, mime: string): string;
  share(id: string, name: string, mime: string): string;
  stage(id: string, name: string): string;
  shareStaged(names: string, mime: string): string;
}
/** What Capacitor's native bridge puts on window.Capacitor even when @capacitor/core is not bundled. */
type CapacitorGlobal = {
  isNative?: boolean;
  platform?: string;
  isNativePlatform?: () => boolean;
  getPlatform?: () => string;
  registerPlugin?: (n: string) => unknown;
  nativePromise?: (plugin: string, method: string, options?: unknown) => Promise<unknown>;
};
type NativeWindow = { FilmNative?: FilmNativeJs; Capacitor?: CapacitorGlobal };

const nw = () => window as unknown as NativeWindow;

function viaJsInterface(js: FilmNativeJs): PhotoSaverApi {
  const check = (r: string) => {
    if (r.startsWith("ERR:")) throw new Error(r.slice(4));
    return r;
  };
  return {
    ping: async () => JSON.parse(js.ping()),
    append: async (o) => void check(js.append(o.id, o.first ? "1" : "0", o.data)),
    commit: async (o) => {
      const r = check(js.commit(o.id, o.name, o.mime));
      return { path: r.replace(/^OK:/, "") };
    },
    share: async (o) => void check(js.share(o.id, o.name, o.mime)),
    stage: async (o) => void check(js.stage(o.id, o.name)),
    shareStaged: async (o) => void check(js.shareStaged(o.names, o.mime)),
  };
}

function viaCapacitor(cap: CapacitorGlobal): PhotoSaverApi | null {
  if (typeof cap.nativePromise === "function") {
    const np = cap.nativePromise.bind(cap);
    const call = (m: string, o?: unknown) => np("PhotoSaver", m, o ?? {});
    return {
      ping: () => call("ping") as Promise<{ sdk?: number; model?: string }>,
      append: (o) => call("append", o) as Promise<void>,
      commit: (o) => call("commit", o) as Promise<{ path?: string }>,
      share: (o) => call("share", o) as Promise<void>,
      stage: (o) => call("stage", o) as Promise<void>,
      shareStaged: (o) => call("shareStaged", o) as Promise<void>,
    };
  }
  if (typeof cap.registerPlugin === "function") return cap.registerPlugin("PhotoSaver") as PhotoSaverApi;
  return null;
}

/**
 * In the Android app the picture goes straight into the phone's gallery (Pictures/Film Studio).
 * Two routes, in order: the plain JavaScript interface, then Capacitor's bridge.
 */
let saverProxy: PhotoSaverApi | null = null;
function nativeSaver(): PhotoSaverApi | null {
  try {
    if (saverProxy) return saverProxy;
    const w = nw();
    if (w.FilmNative && typeof w.FilmNative.commit === "function") return (saverProxy = viaJsInterface(w.FilmNative));
    if (w.Capacitor) return (saverProxy = viaCapacitor(w.Capacitor));
  } catch {
    /* not in the app */
  }
  return null;
}

export const isNativeApp = () => nativeSaver() !== null;

/** What the page can see of the native side, for the MENU status line when something is wrong. */
export function nativeDiag(): string {
  const w = nw();
  const cap = w.Capacitor;
  const keys = cap ? Object.keys(cap).slice(0, 8).join(",") : "-";
  return `FilmNative:${typeof w.FilmNative} Capacitor:${typeof cap} nativePromise:${typeof cap?.nativePromise} [${keys}]`;
}

export const inWebView = () => /; wv\)/.test(navigator.userAgent);

/** Is the native half of the Android app reachable? Shown in MENU so a broken install is visible. */
export async function nativePing(): Promise<string | null> {
  const n = nativeSaver();
  if (!n) return null;
  try {
    const r = await n.ping();
    return `Android SDK ${r.sdk ?? "?"} · ${r.model ?? ""}`.trim();
  } catch (e) {
    return "ERROR " + errText(e);
  }
}

export const errText = (e: unknown) => {
  const m = (e as { message?: string } | null)?.message;
  return String(m ?? e ?? "unknown").slice(0, 160);
};

const CHUNK = 512 * 1024;
const toBase64 = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(",")[1] ?? "");
    r.onerror = () => reject(r.error ?? new Error("read failed"));
    r.readAsDataURL(blob);
  });

/** Hand the picture to the native side in pieces so a big JPEG never crosses the bridge as one message. */
async function sendToNative(n: PhotoSaverApi, blob: Blob): Promise<string> {
  const id = Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
  for (let off = 0, first = true; off < blob.size; off += CHUNK, first = false) {
    await n.append({ id, data: await toBase64(blob.slice(off, off + CHUNK)), first });
  }
  return id;
}

/** Where the file ended up, so the caller can say it in plain words. */
export type SaveResult = { where: "gallery" | "download"; path?: string };

export async function downloadBlob(blob: Blob, name: string): Promise<SaveResult> {
  const native = nativeSaver();
  if (native) {
    const mime = blob.type || "image/jpeg";
    const id = await sendToNative(native, blob);
    const r = (await native.commit({ id, name, mime })) as { path?: string } | undefined;
    return { where: "gallery", path: r?.path };
  }
  const host = await hostDownloads();
  if (host) {
    await host.save({ filename: name, data: blob });
    return { where: "download" };
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
  return { where: "download" };
}

export async function shareBlob(blob: Blob, name: string): Promise<"shared" | "cancelled" | "unsupported"> {
  const native = nativeSaver();
  if (native) {
    const id = await sendToNative(native, blob);
    await native.share({ id, name, mime: blob.type || "image/jpeg" });
    return "shared";
  }
  try {
    const file = new File([blob], name, { type: blob.type || "image/jpeg" });
    if (!navigator.canShare?.({ files: [file] })) return "unsupported";
    await navigator.share({ files: [file], title: name });
    return "shared";
  } catch (e) {
    return (e as DOMException)?.name === "AbortError" ? "cancelled" : "unsupported";
  }
}

export interface NamedBlob {
  blob: Blob;
  name: string;
}

/** Share several pictures in one go (one share sheet). */
export async function shareBlobs(items: NamedBlob[]): Promise<"shared" | "cancelled" | "unsupported"> {
  if (items.length === 1) return shareBlob(items[0].blob, items[0].name);
  const native = nativeSaver();
  if (native) {
    for (const it of items) {
      const id = await sendToNative(native, it.blob);
      await native.stage({ id, name: it.name });
    }
    await native.shareStaged({ names: items.map((i) => i.name).join("\n"), mime: "image/jpeg" });
    return "shared";
  }
  try {
    const files = items.map((i) => new File([i.blob], i.name, { type: i.blob.type || "image/jpeg" }));
    if (!navigator.canShare?.({ files })) return "unsupported";
    await navigator.share({ files, title: "Film Studio" });
    return "shared";
  } catch (e) {
    return (e as DOMException)?.name === "AbortError" ? "cancelled" : "unsupported";
  }
}

/** Save several pictures one after another, reporting how many are done. */
export async function downloadBlobs(items: NamedBlob[], onProgress?: (done: number, total: number) => void): Promise<void> {
  const native = !!nativeSaver();
  for (let i = 0; i < items.length; i++) {
    await downloadBlob(items[i].blob, items[i].name);
    onProgress?.(i + 1, items.length);
    // A browser may refuse a burst of downloads, so leave a short gap between them.
    if (!native && i < items.length - 1) await new Promise((r) => setTimeout(r, 350));
  }
}

/** Short Thai reason for a failed save, with what to try next. */
export function saveErrorText(e: unknown): string {
  const m = errText(e);
  if (m === "android-too-old") return "Android รุ่นนี้เก่าเกินไป ใช้ปุ่มส่งต่อแทน";
  if (m === "storage-denied") return "ไม่ได้รับอนุญาตให้บันทึก ลองใหม่แล้วกดอนุญาต";
  return `ดาวน์โหลดไม่สำเร็จ: ${m}`;
}

export const canShareFiles = () => {
  if (isNativeApp()) return true;
  try {
    const f = new File([new Blob(["x"], { type: "image/jpeg" })], "x.jpg", { type: "image/jpeg" });
    return !!navigator.canShare?.({ files: [f] });
  } catch {
    return false;
  }
};

const TH_MONTHS = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];

export function thaiDate(ts: number, withTime = false) {
  const d = new Date(ts);
  const base = `${d.getDate()} ${TH_MONTHS[d.getMonth()]} ${d.getFullYear() + 543}`;
  if (!withTime) return base;
  return `${base} · ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

export function formatEV(ev: number) {
  const r = Math.round(ev * 3) / 3;
  if (Math.abs(r) < 0.01) return "±0";
  const sign = r > 0 ? "+" : "−";
  const a = Math.abs(r);
  const whole = Math.floor(a + 1e-6);
  const third = Math.round((a - whole) * 3);
  const frac = third === 1 ? "⅓" : third === 2 ? "⅔" : "";
  return `${sign}${whole > 0 ? whole : frac ? "" : "0"}${frac}`;
}

export function formatBytes(n: number) {
  if (n < 1024 * 1024) return `${Math.max(1, Math.round(n / 1024))} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

export const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
