import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { Check, Eye, RotateCcw, X } from "lucide-react";
import type { Adjustments, DevelopSettings, EffectToggles, PhotoRecord } from "../types";
import { presetInfo, resolveSelection, selectionOf } from "../film/selection";
import { useLooks } from "../lib/looks";
import { resolveUniforms } from "../film/pipeline";
import { FilmGL } from "../film/glRenderer";
import { renderCPU } from "../film/cpuRenderer";
import { composePrint } from "../film/compose";
import { developPhoto, hasWebGL, loadImage, sizeOf, type Drawable } from "../film/process";
import { PresetStrip } from "./PresetStrip";
import { Toggle } from "./ui";
import { screenVars, skinFor } from "../film/skins";

type Tab = "film" | "adjust" | "effects";

const SLIDERS: { key: keyof Adjustments; label: string; th: string; min: number; max: number }[] = [
  { key: "brightness", label: "Brightness", th: "ความสว่าง", min: -100, max: 100 },
  { key: "contrast", label: "Contrast", th: "คอนทราสต์", min: -100, max: 100 },
  { key: "highlights", label: "Highlights", th: "ไฮไลต์", min: -100, max: 100 },
  { key: "shadows", label: "Shadows", th: "เงา", min: -100, max: 100 },
  { key: "saturation", label: "Saturation", th: "ความอิ่มสี", min: -100, max: 100 },
  { key: "temperature", label: "Temperature", th: "อุณหภูมิสี", min: -100, max: 100 },
  { key: "tint", label: "Tint", th: "เขียว–ม่วง", min: -100, max: 100 },
  { key: "grain", label: "Grain", th: "เกรน", min: 0, max: 100 },
  { key: "vignette", label: "Vignette", th: "ขอบมืด", min: 0, max: 100 },
];

const EFFECTS: { key: keyof EffectToggles; label: string }[] = [
  { key: "halation", label: "Halation" },
  { key: "bloom", label: "Bloom" },
  { key: "lightLeak", label: "Light Leak" },
  { key: "vintage", label: "Vintage Color" },
  { key: "border", label: "Film Border" },
  { key: "date", label: "Date Timestamp" },
];

const PREVIEW_MAX = 1400;

interface Props {
  photo: PhotoRecord;
  onClose: () => void;
  onSave: (p: PhotoRecord) => Promise<void>;
  notify: (msg: string) => void;
}

export function Editor({ photo, onClose, onSave, notify }: Props) {
  const [s, setS] = useState<DevelopSettings>(photo.settings);
  const [tab, setTab] = useState<Tab>("adjust");
  const [raw, setRaw] = useState<Drawable | null>(null);
  const [compare, setCompare] = useState(false);
  const [saving, setSaving] = useState(false);
  const display = useRef<HTMLCanvasElement>(null);
  const gl = useRef<FilmGL | null>(null);
  const work = useRef<HTMLCanvasElement | null>(null);
  const raf = useRef(0);
  const { looks } = useLooks();
  const preset = presetInfo(s);
  const skin = skinFor(preset.maker);
  const dirty = useMemo(() => JSON.stringify(s) !== JSON.stringify(photo.settings), [s, photo.settings]);

  useEffect(() => {
    let alive = true;
    loadImage(photo.raw)
      .then((img) => alive && setRaw(img))
      .catch(() => notify("เปิดไฟล์ต้นฉบับไม่สำเร็จ"));
    return () => {
      alive = false;
    };
  }, [photo.raw, notify]);

  useEffect(() => {
    if (hasWebGL()) {
      try {
        gl.current = new FilmGL(document.createElement("canvas"));
      } catch {
        gl.current = null;
      }
    }
    work.current = document.createElement("canvas");
    return () => {
      gl.current?.dispose();
      gl.current = null;
    };
  }, []);

  // Re-develop the preview whenever settings change (coalesced to one per frame).
  useEffect(() => {
    if (!raw) return;
    cancelAnimationFrame(raf.current);
    raf.current = requestAnimationFrame(() => {
      const out = display.current;
      if (!out) return;
      const { w, h } = sizeOf(raw);
      const k = Math.min(1, PREVIEW_MAX / Math.max(w, h));
      const pw = Math.round(w * k);
      const ph = Math.round(h * k);
      if (compare) {
        out.width = pw;
        out.height = ph;
        out.getContext("2d")!.drawImage(raw, 0, 0, pw, ph);
        return;
      }
      const u = resolveUniforms(s);
      const film = work.current!;
      if (gl.current) {
        gl.current.render(raw, u, { zoom: 1, mirror: false }, pw, ph, 0);
        film.width = pw;
        film.height = ph;
        film.getContext("2d")!.drawImage(gl.current.canvas, 0, 0);
      } else {
        const ck = Math.min(1, 900 / Math.max(pw, ph));
        renderCPU(raw, u, { zoom: 1, mirror: false }, film, Math.round(pw * ck), Math.round(ph * ck), 0);
      }
      const print = composePrint(film, s);
      out.width = print.width;
      out.height = print.height;
      out.getContext("2d")!.drawImage(print, 0, 0);
    });
    return () => cancelAnimationFrame(raf.current);
  }, [raw, s, compare]);

  const value = (key: keyof Adjustments): number => {
    const v = s.adjust[key];
    if (v !== null) return v;
    if (key === "grain") return s.effects.grain ? Math.round(preset.grain * 100) : 0;
    if (key === "vignette") return s.effects.vignette ? Math.round(preset.vignette * 100) : 0;
    return 0;
  };
  const setAdjust = (key: keyof Adjustments, v: number) => setS((p) => ({ ...p, adjust: { ...p.adjust, [key]: v } }));
  const resetOne = (key: keyof Adjustments) =>
    setS((p) => ({ ...p, adjust: { ...p.adjust, [key]: key === "grain" || key === "vignette" ? null : 0 } }));

  const save = async () => {
    if (!raw || saving) return;
    setSaving(true);
    try {
      const dev = await developPhoto(raw, s);
      await onSave({ ...photo, settings: s, processed: dev.processed, thumb: dev.thumb, width: dev.width, height: dev.height, updatedAt: Date.now() });
      notify("บันทึกการแก้ไขแล้ว");
    } catch (e) {
      notify("บันทึกไม่สำเร็จ: " + ((e as Error)?.message ?? ""));
    } finally {
      setSaving(false);
    }
  };

  const tabBtn = (t: Tab, label: string) => (
    <button
      type="button"
      role="tab"
      aria-selected={tab === t}
      onClick={() => setTab(t)}
      className={`engraved flex-1 border-b-2 py-2.5 text-[10.5px] font-semibold transition ${tab === t ? "border-amber text-amber-soft" : "border-transparent text-sand"}`}
      data-testid={`tab-${t}`}
    >
      {label}
    </button>
  );

  return (
    <div className="sk-dark fixed inset-0 z-30 flex flex-col bg-night text-cream" style={screenVars(skin) as CSSProperties} data-skin={skin.id} role="dialog" aria-label="แก้ไขภาพ" data-testid="editor">
      <header className="sk-top flex items-center gap-2 px-[max(8px,env(safe-area-inset-left))] pb-2 pt-[calc(8px+env(safe-area-inset-top))]">
        <button type="button" onClick={onClose} className="flex h-10 w-10 items-center justify-center rounded-full hover:bg-black/10" aria-label="ปิดโดยไม่บันทึก">
          <X size={22} />
        </button>
        <div className="min-w-0 flex-1 text-center">
          <div className="sk-wordmark truncate" style={{ letterSpacing: `${Math.min(skin.tracking, 0.3)}em` }}>
            DARKROOM
          </div>
          <div className="engraved mt-1 truncate text-[8.5px] opacity-70">
            ▸{photo.frameNo}A · {preset.maker} {preset.name}
          </div>
        </div>
        <button
          type="button"
          onClick={() => setS(photo.original)}
          className="flex h-10 w-10 items-center justify-center rounded-full hover:bg-black/10"
          aria-label="กลับเป็นค่าตอนถ่าย"
          title="กลับเป็นค่าตอนถ่าย"
        >
          <RotateCcw size={19} />
        </button>
        <button
          type="button"
          onClick={save}
          disabled={!raw || saving || !dirty}
          className="thai flex h-9 items-center gap-1.5 rounded-full bg-amber px-3.5 text-sm font-semibold text-night disabled:opacity-40"
          data-testid="editor-save"
        >
          <Check size={16} /> {saving ? "กำลังล้าง…" : "บันทึก"}
        </button>
      </header>

      <div className="relative min-h-0 flex-1 px-3">
        <canvas ref={display} className="h-full w-full object-contain" data-testid="editor-canvas" aria-label="ตัวอย่างภาพที่แก้ไข" />
        {!raw && <div className="thai absolute inset-0 flex items-center justify-center text-sm text-sand">กำลังโหลดต้นฉบับ…</div>}
        <button
          type="button"
          onPointerDown={() => setCompare(true)}
          onPointerUp={() => setCompare(false)}
          onPointerLeave={() => setCompare(false)}
          onPointerCancel={() => setCompare(false)}
          className="thai absolute bottom-3 right-5 flex items-center gap-1.5 rounded-full bg-night/70 px-3 py-1.5 text-xs text-cream backdrop-blur-sm"
          aria-label="กดค้างเพื่อดูภาพต้นฉบับ"
        >
          <Eye size={14} /> {compare ? "ต้นฉบับ" : "กดค้างเทียบ"}
        </button>
      </div>

      <div className="mx-auto w-full max-w-[640px] pb-[calc(8px+env(safe-area-inset-bottom))]">
        <div role="tablist" className="flex px-4">
          {tabBtn("film", "Film")}
          {tabBtn("adjust", "Adjust")}
          {tabBtn("effects", "Effects")}
        </div>
        <div className="h-[210px] overflow-y-auto pt-3">
          {tab === "film" && (
            <div>
              <PresetStrip
                value={selectionOf(s)}
                onChange={(id) => {
                  const r = resolveSelection(id, looks);
                  setS((p) => ({ ...p, preset: r.preset, look: r.look }));
                }}
                tone="dark"
              />
              {s.preset === "custom" && s.look && (
                <label className="mx-4 mt-2 flex items-center gap-3 text-[11px]">
                  <span className="thai shrink-0 text-sand">ความแรงของโทน</span>
                  <input
                    type="range"
                    className="dial"
                    min={0}
                    max={100}
                    value={Math.round(s.look.strength * 100)}
                    onChange={(e) => setS((p) => (p.look ? { ...p, look: { ...p.look, strength: Number(e.target.value) / 100 } } : p))}
                    data-testid="editor-look-strength"
                    aria-label="ความแรงของโทน"
                  />
                  <span className="w-8 shrink-0 text-right font-mono tabular-nums text-amber-soft">{Math.round(s.look.strength * 100)}</span>
                </label>
              )}
              <p className="thai mt-2 px-4 text-xs text-sand">{preset.note}</p>
            </div>
          )}
          {tab === "adjust" && (
            <div className="grid gap-x-6 gap-y-1 px-4 sm:grid-cols-2">
              {SLIDERS.map((sl) => {
                const v = value(sl.key);
                return (
                  <label key={sl.key} className="block" onDoubleClick={() => resetOne(sl.key)}>
                    <span className="flex items-baseline justify-between text-[11px]">
                      <span>
                        <span className="font-semibold text-cream">{sl.label}</span> <span className="thai text-sand">{sl.th}</span>
                      </span>
                      <span className="font-mono tabular-nums text-amber-soft">{sl.min < 0 && v > 0 ? `+${v}` : v}</span>
                    </span>
                    <input
                      type="range"
                      className="dial"
                      min={sl.min}
                      max={sl.max}
                      step={1}
                      value={v}
                      onChange={(e) => setAdjust(sl.key, Number(e.target.value))}
                      data-testid={`slider-${sl.key}`}
                    />
                  </label>
                );
              })}
            </div>
          )}
          {tab === "effects" && (
            <div className="grid gap-1.5 px-4 sm:grid-cols-2">
              {EFFECTS.map((e) => (
                <Toggle
                  key={e.key}
                  tone="dark"
                  label={e.label}
                  checked={s.effects[e.key]}
                  onChange={(v) => setS((p) => ({ ...p, effects: { ...p.effects, [e.key]: v } }))}
                  testId={`edit-fx-${e.key}`}
                />
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
