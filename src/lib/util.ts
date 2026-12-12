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
  const preset = presetInfo(p.settings).name.replace(/[^\p{L}\p{M}\p{N}]+/gu, "");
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

export async function downloadBlob(blob: Blob, name: string): Promise<void> {
  const host = await hostDownloads();
  if (host) {
    await host.save({ filename: name, data: blob });
    return;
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
}

export async function shareBlob(blob: Blob, name: string): Promise<"shared" | "cancelled" | "unsupported"> {
  try {
    const file = new File([blob], name, { type: blob.type || "image/jpeg" });
    if (!navigator.canShare?.({ files: [file] })) return "unsupported";
    await navigator.share({ files: [file], title: name });
    return "shared";
  } catch (e) {
    return (e as DOMException)?.name === "AbortError" ? "cancelled" : "unsupported";
  }
}

export const canShareFiles = () => {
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
