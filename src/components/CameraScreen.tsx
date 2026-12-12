import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Aperture, CameraOff, Flashlight, ImagePlus, Images, RefreshCw, SlidersHorizontal, SwitchCamera, Volume2, VolumeX, Film, Zap, ZapOff } from "lucide-react";
import type { CSSProperties } from "react";
import { skinFor } from "../film/skins";
import { useCamera } from "../camera/useCamera";
import { haptic, playShutter, unlockAudio } from "../camera/shutterSound";
import { Viewfinder } from "./Viewfinder";
import { ExposureDial } from "./ExposureDial";
import { PresetStrip } from "./PresetStrip";
import { Sheet, Toggle } from "./ui";
import { presetInfo, resolveSelection } from "../film/selection";
import { useLooks } from "../lib/looks";
import { canvasToBlob, developPhoto, grabFrame, grabStill } from "../film/process";
import { formatDateStamp } from "../film/compose";
import { NEUTRAL_ADJUST, type DevelopSettings, type EffectToggles, type PhotoRecord, type RollState } from "../types";
import { formatEV, uid, useObjectURL } from "../lib/util";

export interface CameraPrefs {
  /** Built-in preset id, or "look:<id>" for a look imported from a photo. */
  preset: string;
  effects: EffectToggles;
  ev: number;
  rollSize: 24 | 36;
  sound: boolean;
}

interface Props {
  prefs: CameraPrefs;
  setPrefs: (p: CameraPrefs) => void;
  roll: RollState;
  lastThumb: Blob | null;
  photoCount: number;
  active: boolean;
  onCaptured: (p: PhotoRecord) => Promise<void>;
  onOpenGallery: () => void;
  onNewRoll: () => void;
  notify: (msg: string) => void;
}

const EFFECT_LIST: { key: keyof EffectToggles; label: string; hint: string }[] = [
  { key: "grain", label: "Film Grain", hint: "เกรนฟิล์มตามความไวแสงของฟิล์มแต่ละชนิด" },
  { key: "vignette", label: "Vignette", hint: "ขอบภาพมืดลงแบบเลนส์จริง" },
  { key: "halation", label: "Halation", hint: "แสงเรืองสีแดงรอบจุดสว่าง" },
  { key: "bloom", label: "Bloom", hint: "ไฮไลต์ฟุ้งนุ่ม" },
  { key: "lightLeak", label: "Light Leak", hint: "แสงรั่วเข้าฟิล์ม ตำแหน่งสุ่มทุกภาพ" },
  { key: "vintage", label: "Vintage Color", hint: "สีซีดอุ่นแบบปริ้นท์เก่า" },
  { key: "border", label: "Film Border", hint: "ขอบเนกาทีฟ 35mm / กรอบอินสแตนต์" },
  { key: "date", label: "Date Timestamp", hint: "ตัวเลขวันที่สีส้มแบบกล้องคอมแพกต์" },
];

type FlashMode = "off" | "auto" | "on" | "torch";
const FLASH_KEY = "film-studio.flash";
const readFlash = (): FlashMode => {
  try {
    const v = localStorage.getItem(FLASH_KEY);
    return v === "auto" || v === "on" || v === "torch" ? v : "off";
  } catch {
    return "off";
  }
};
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

const randSeed = () => Math.floor(Math.random() * 1e9);

export function CameraScreen({ prefs, setPrefs, roll, lastThumb, photoCount, active, onCaptured, onOpenGallery, onNewRoll, notify }: Props) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [videoEl, setVideoEl] = useState<HTMLVideoElement | null>(null);
  const cam = useCamera(videoRef);
  const photoInput = useRef<HTMLInputElement>(null);
  const [flash, setFlashState] = useState<FlashMode>(readFlash);
  const [screenFlash, setScreenFlash] = useState(false);
  const [zoom, setZoomState] = useState(1);
  const pinchBase = useRef(1);
  const [hwExposure, setHwExposure] = useState(false);
  const [mf, setMf] = useState<number | null>(null);
  const [fxOpen, setFxOpen] = useState(false);
  const [shotKey, setShotKey] = useState(0);
  const [winding, setWinding] = useState(false);
  const [nextSeed, setNextSeed] = useState(randSeed);
  const [pressed, setPressed] = useState(false);
  const thumbUrl = useObjectURL(lastThumb);
  const { looks } = useLooks();
  const sel = useMemo(() => resolveSelection(prefs.preset, looks), [prefs.preset, looks]);
  const preset = presetInfo(sel);
  const mirror = cam.facing === "user";
  const hwZoom = !!cam.caps.zoom;
  const digitalZoom = hwZoom ? 1 : zoom;
  const rollFull = roll.shot >= roll.size;

  useEffect(() => setVideoEl(videoRef.current), []);

  // Run the camera only while this screen is visible.
  const { start, pause } = cam;
  useEffect(() => {
    if (active) start();
    else pause();
  }, [active, start, pause]);

  // Reset zoom / exposure routing when the camera changes.
  useEffect(() => {
    if (cam.status !== "ready") return;
    const z = cam.caps.zoom ? Math.max(cam.caps.zoom.min, 1) : 1;
    setZoomState(z);
    setMf(null);
    if (cam.caps.zoom) void cam.setZoom(z);
  }, [cam.status, cam.caps, cam.facing]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (cam.status !== "ready") return;
    let alive = true;
    cam.setExposure(prefs.ev).then((ok) => alive && setHwExposure(ok));
    return () => {
      alive = false;
    };
  }, [prefs.ev, cam.status, cam.caps.exposure]); // eslint-disable-line react-hooks/exhaustive-deps

  const applyZoom = useCallback(
    (z: number) => {
      const min = cam.caps.zoom?.min ?? 1;
      const max = cam.caps.zoom ? Math.min(cam.caps.zoom.max, 10) : 4;
      const v = Math.round(Math.min(max, Math.max(min, z)) * 10) / 10;
      setZoomState(v);
      if (cam.caps.zoom) void cam.setZoom(v);
    },
    [cam],
  );

  const zoomStops = useMemo(() => {
    if (!cam.caps.zoom) return [1, 2, 3];
    const { min, max } = cam.caps.zoom;
    const stops = [min < 1 ? min : 1, 2, 3, 5].filter((v) => v >= min && v <= max);
    return [...new Set(stops.map((v) => Math.round(v * 10) / 10))];
  }, [cam.caps.zoom]);

  const skin = useMemo(() => skinFor(preset.maker), [preset.maker]);
  const stepZoom = useCallback(
    (dir: 1 | -1) => {
      const stops = [...zoomStops].sort((a, b) => a - b);
      const next = dir > 0 ? stops.find((z) => z > zoom + 0.05) ?? stops[stops.length - 1] : [...stops].reverse().find((z) => z < zoom - 0.05) ?? stops[0];
      applyZoom(next);
    },
    [zoomStops, zoom, applyZoom],
  );

  const preview: DevelopSettings = useMemo(
    () => ({
      preset: sel.preset,
      look: sel.look,
      effects: prefs.effects,
      adjust: NEUTRAL_ADJUST,
      exposure: hwExposure ? 0 : prefs.ev,
      seed: nextSeed,
      takenAt: Date.now(),
      frameNo: roll.shot + 1,
    }),
    [sel, prefs.effects, prefs.ev, hwExposure, nextSeed, roll.shot],
  );

  const shoot = useCallback(async () => {
    const v = videoRef.current;
    if (!v || cam.status !== "ready" || winding || rollFull || !v.videoWidth) return;
    unlockAudio();
    if (prefs.sound) playShutter();
    haptic(30);
    setShotKey((k) => k + 1);
    setWinding(true);
    const t0 = performance.now();
    const settings: DevelopSettings = { ...preview, takenAt: Date.now(), seed: nextSeed };
    try {
      const front = cam.facing === "user";
      const wantFlash = flash === "on" || flash === "auto";
      // Front camera: light the subject with the screen. Back camera: the phone's own flash.
      if (front && flash === "on") {
        setScreenFlash(true);
        await sleep(380);
      }
      let torchPulse = false;
      if (!front && flash === "on" && !cam.caps.fillFlash && cam.caps.torch) {
        torchPulse = (await cam.setTorch(true)) === true;
        if (torchPulse) await sleep(380);
      }
      // Prefer the sensor's real still (sharper, HDR/denoised); fall back to a video frame.
      let raw: HTMLCanvasElement | null = null;
      const still = await cam.takeStill(!front && wantFlash && (flash === "auto" || cam.caps.fillFlash) ? flash : "off");
      if (still) {
        try {
          raw = await grabStill(still.blob, v.videoWidth / v.videoHeight, digitalZoom, mirror);
        } catch (err) {
          console.warn("[film] full-resolution still unusable, using video frame:", err);
          raw = null;
        }
      } else {
        console.info("[film] no sensor still available, using video frame");
      }
      if (!raw) raw = grabFrame(v, digitalZoom, mirror);
      if (torchPulse && flash === "on") void cam.setTorch(false);
      if (front) setTimeout(() => setScreenFlash(false), 220);
      const [rawBlob, dev] = await Promise.all([canvasToBlob(raw, "image/jpeg", 0.95), developPhoto(raw, settings)]);
      const now = Date.now();
      const rec: PhotoRecord = {
        id: uid(),
        createdAt: now,
        updatedAt: now,
        rollId: roll.id,
        frameNo: settings.frameNo,
        width: dev.width,
        height: dev.height,
        settings,
        original: settings,
        raw: rawBlob,
        processed: dev.processed,
        thumb: dev.thumb,
      };
      await onCaptured(rec);
    } catch (e) {
      notify("บันทึกภาพไม่สำเร็จ: " + ((e as Error)?.message ?? "ข้อผิดพลาดไม่ทราบสาเหตุ"));
    } finally {
      setNextSeed(randSeed());
      const wait = Math.max(0, 420 - (performance.now() - t0));
      setTimeout(() => setWinding(false), wait);
    }
  }, [cam.status, cam.takeStill, cam.setTorch, cam.caps.torch, cam.caps.fillFlash, cam.facing, flash, winding, rollFull, prefs.sound, preview, nextSeed, digitalZoom, mirror, roll.id, onCaptured, notify]);

  const setFlash = useCallback((f: FlashMode) => {
    setFlashState(f);
    try {
      localStorage.setItem(FLASH_KEY, f);
    } catch {
      /* storage unavailable */
    }
  }, []);

  // Continuous torch follows the flash mode; every other mode keeps the LED off between shots.
  const { status: camStatus, facing: camFacing, setTorch: camSetTorch } = cam;
  const canTorch = cam.caps.torch;
  useEffect(() => {
    if (camStatus !== "ready" || !canTorch) return;
    void camSetTorch(flash === "torch" && camFacing === "environment");
  }, [camStatus, camFacing, canTorch, flash, camSetTorch]);

  const flashModes: FlashMode[] = useMemo(() => {
    if (cam.facing === "user") return ["off", "on"];
    const m: FlashMode[] = ["off"];
    if (cam.caps.fillFlash || cam.caps.torch) m.push("auto", "on");
    if (cam.caps.torch) m.push("torch");
    return m;
  }, [cam.facing, cam.caps.fillFlash, cam.caps.torch]);
  const flashShown: FlashMode = flashModes.includes(flash) ? flash : "off";
  const flashAvailable = cam.status === "ready" && !cam.photoMode && flashModes.length > 1;

  // Keyboard shutter (desktop): Space / Enter when nothing else is focused.
  useEffect(() => {
    if (!active) return;
    const k = (e: KeyboardEvent) => {
      if (fxOpen) return;
      const tag = (e.target as HTMLElement)?.tagName;
      if ((e.code === "Space" || e.key === "Enter") && (tag === "BODY" || (e.target as HTMLElement)?.dataset.shutter)) {
        e.preventDefault();
        void shoot();
      }
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [active, shoot, fxOpen]);

  const onFocus = useCallback(
    async (x: number, y: number) => {
      if (mf !== null) return;
      const how = await cam.focusAt(x, y);
      if (prefs.sound) haptic(8);
      if (how === "auto") {
        // Device does not expose focus control; it keeps continuous AF.
      }
    },
    [cam, mf, prefs.sound],
  );

  const setEffects = (k: keyof EffectToggles, v: boolean) => setPrefs({ ...prefs, effects: { ...prefs.effects, [k]: v } });

  const statusLabel =
    cam.status === "ready" ? (winding ? "WINDING" : rollFull ? "ROLL END" : cam.photoMode ? "PHOTO" : "READY") : cam.status === "requesting" ? "LOADING" : cam.status === "idle" ? "STANDBY" : "NO SIGNAL";
  const statusColor = cam.status === "ready" && !rollFull ? (winding ? "bg-amber" : "bg-[#7fb069]") : cam.status === "requesting" || cam.status === "idle" ? "bg-amber" : "bg-danger";
  const manualFocus = !!cam.caps.focusDistance && cam.caps.focusModes.includes("manual");
  const focusLabel = mf !== null ? "MF" : cam.caps.pointsOfInterest || cam.caps.focusModes.length ? "AF-S" : "AF";

  const ringPct = Math.min(100, Math.round((roll.shot / Math.max(1, roll.size)) * 100));
  const flashLabel = { off: "OFF", auto: "AUTO", on: "ON", torch: "TORCH" }[flashShown];
  const lensIdx = Math.max(0, cam.lenses.findIndex((l) => l.id === cam.lensId));
  const showLens = cam.status === "ready" && cam.facing === "environment" && !cam.photoMode && cam.lenses.length > 1;

  return (
    <div className="sk-root mx-auto flex h-full w-full max-w-[560px] flex-col" style={skin.vars as CSSProperties} data-skin={skin.id}>
      <video ref={videoRef} className="pointer-events-none absolute left-0 top-0 h-px w-px opacity-0" playsInline muted autoPlay aria-hidden="true" />

      {/* Top plate: film ring, maker wordmark, frame counter */}
      <header className="sk-top relative z-10 px-[max(16px,env(safe-area-inset-left))] pb-2.5 pt-[calc(10px+env(safe-area-inset-top))]">
        <div className="flex items-center gap-3">
          <div
            className="sk-ring"
            style={{ background: `conic-gradient(var(--sk-accent) ${ringPct}%, rgba(0,0,0,.28) 0)` }}
            aria-label={`ฟิล์ม ${preset.name} ใช้ไป ${roll.shot} จาก ${roll.size} ภาพ`}
          >
            <span>{preset.iso ?? "—"}</span>
          </div>
          <div className="min-w-0 flex-1">
            <div className="sk-wordmark truncate" style={{ letterSpacing: `${skin.tracking}em` }} data-testid="brand">
              {skin.wordmark}
            </div>
            <div className="engraved mt-1 truncate text-[8.5px] opacity-70" data-testid="film-name">
              {preset.maker} {preset.name} · {preset.kind}
            </div>
          </div>
          {/* Frame counter window */}
          <div className="sk-lcd flex h-11 min-w-[64px] flex-col items-center justify-center rounded-md px-2" aria-label={`ถ่ายไปแล้ว ${roll.shot} จาก ${roll.size} ภาพ`}>
            <div className="lcd text-xl font-semibold leading-none" data-testid="frame-counter">
              {String(roll.shot).padStart(2, "0")}
            </div>
            <div className="font-mono text-[8px] leading-none text-sand">/{roll.size} EXP</div>
          </div>
        </div>
      </header>

      {/* Screen in its bezel */}
      <main className="relative min-h-0 flex-1 px-3 pt-3">
        <div className="sk-bezel h-full w-full">
          <div className="sk-screen relative h-full w-full overflow-hidden bg-black shadow-[inset_0_0_0_1px_rgba(0,0,0,.6),inset_0_0_24px_rgba(0,0,0,.7)]">
            <Viewfinder
              video={videoEl}
              live={active && cam.status === "ready"}
              settings={preview}
              digitalZoom={digitalZoom}
              mirror={mirror}
              onFocus={onFocus}
              onPinchStart={() => (pinchBase.current = zoom)}
              onPinch={(s) => applyZoom(pinchBase.current * s)}
              shotKey={shotKey}
              imageOverlay={
                cam.status === "ready" ? (
                  <>
                    <div className="absolute inset-[6%]">
                      {["left-0 top-0 border-l border-t", "right-0 top-0 border-r border-t", "left-0 bottom-0 border-l border-b", "right-0 bottom-0 border-r border-b"].map((c) => (
                        <span key={c} className={`absolute h-5 w-5 border-paper/70 ${c}`} />
                      ))}
                    </div>
                    {prefs.effects.date && (
                      <div className="lcd absolute bottom-[8%] right-[8%] text-sm font-semibold italic text-amber-soft/90">{formatDateStamp(Date.now())}</div>
                    )}
                  </>
                ) : null
              }
            >
            {/* Status + focus mode */}
            <div className="pointer-events-none absolute left-3 top-3 flex items-center gap-2 rounded-full bg-black/50 px-2.5 py-1 font-mono text-[10px] font-semibold tabular-nums text-white/90 backdrop-blur-sm">
              <span className={`h-1.5 w-1.5 rounded-full ${statusColor}`} />
              <span data-testid="camera-status">{statusLabel}</span>
              <span className="opacity-60">{focusLabel}</span>
            </div>
            {cam.status === "ready" && (
              <div className="pointer-events-none absolute bottom-3 left-1/2 -translate-x-1/2 rounded-full bg-black/50 px-3 py-1 font-mono text-[11px] font-semibold tabular-nums text-white/90 backdrop-blur-sm" data-testid="zoom-readout">
                {zoom.toFixed(1)}×
              </div>
            )}
            {/* Manual focus */}
            {cam.status === "ready" && manualFocus && (
              <div
                className="absolute right-2 top-1/2 flex -translate-y-1/2 flex-col items-center gap-2 rounded-full bg-night/55 px-1.5 py-2 backdrop-blur-sm"
                onPointerDown={(e) => e.stopPropagation()}
                onPointerUp={(e) => e.stopPropagation()}
              >
                <button
                  type="button"
                  onClick={() => {
                    const next = mf === null ? cam.caps.focusDistance!.min : null;
                    setMf(next);
                    void cam.setFocusDistance(next);
                  }}
                  className={`rounded-full px-1.5 py-0.5 font-mono text-[10px] font-semibold ${mf !== null ? "bg-amber text-night" : "text-cream"}`}
                >
                  {mf !== null ? "MF" : "AF"}
                </button>
                {mf !== null && (
                  <input
                    type="range"
                    aria-label="ระยะโฟกัส"
                    min={cam.caps.focusDistance!.min}
                    max={cam.caps.focusDistance!.max}
                    step={cam.caps.focusDistance!.step || 0.01}
                    value={mf}
                    onChange={(e) => {
                      const d = Number(e.target.value);
                      setMf(d);
                      void cam.setFocusDistance(d);
                    }}
                    className="dial h-32 w-6 [writing-mode:vertical-lr] [direction:rtl]"
                  />
                )}
              </div>
            )}
            <input
              ref={photoInput}
              type="file"
              accept="image/*"
              className="hidden"
              data-testid="photo-file"
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (f) void cam.startFromImage(f);
              }}
            />
            {/* Camera states */}
            {cam.status !== "ready" && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 px-8 text-center" data-testid="camera-overlay">
                {cam.status === "requesting" || cam.status === "idle" ? (
                  <>
                    <Aperture className="animate-spin text-sand [animation-duration:3s]" size={34} strokeWidth={1.25} />
                    <p className="thai text-sm text-sand">กำลังเปิดกล้อง… หากมีหน้าต่างขอสิทธิ์ ให้กด “อนุญาต”</p>
                  </>
                ) : (
                  <>
                    <CameraOff className="text-sand" size={34} strokeWidth={1.25} />
                    <p className="thai max-w-xs text-sm leading-relaxed text-cream" data-testid="camera-error">
                      {cam.message}
                    </p>
                    {cam.status !== "insecure" && cam.status !== "unsupported" && (
                      <button
                        type="button"
                        onClick={() => cam.start()}
                        className="thai flex items-center gap-2 rounded-full bg-paper px-4 py-2 text-sm font-semibold text-espresso"
                      >
                        <RefreshCw size={15} /> ลองอีกครั้ง
                      </button>
                    )}
                  </>
                )}
                {cam.status !== "requesting" && cam.status !== "idle" && (
                  <button
                    type="button"
                    onClick={() => photoInput.current?.click()}
                    className="thai flex items-center gap-2 rounded-full border border-sand/50 px-4 py-2 text-sm text-cream hover:bg-paper/10"
                    data-testid="photo-mode"
                  >
                    <ImagePlus size={15} /> ใช้รูปจากเครื่องแทนกล้อง
                  </button>
                )}
              </div>
            )}
            {cam.status === "ready" && rollFull && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-night/70 px-8 text-center backdrop-blur-[2px]">
                <Film className="text-amber-soft" size={32} strokeWidth={1.25} />
                <p className="thai text-sm text-cream">ฟิล์มม้วนนี้ครบ {roll.size} ภาพแล้ว</p>
                <button
                  type="button"
                  onPointerDown={(e) => e.stopPropagation()}
                  onPointerUp={(e) => e.stopPropagation()}
                  onClick={onNewRoll}
                  className="thai rounded-full bg-amber px-4 py-2 text-sm font-semibold text-night"
                  data-testid="new-roll"
                >
                  กรอฟิล์ม · ใส่ม้วนใหม่
                </button>
              </div>
            )}
          </Viewfinder>
          </div>
        </div>
      </main>

      {/* Button row under the screen */}
      <div className="flex items-center justify-between gap-2 px-[max(16px,env(safe-area-inset-left))] pb-2 pt-2.5">
        <div className="flex items-center gap-2">
          {flashAvailable && (
            <button
              type="button"
              className="sk-icon"
              data-testid="flash-button"
              data-flash={flashShown}
              data-active={flashShown !== "off"}
              onClick={() => setFlash(flashModes[(flashModes.indexOf(flashShown) + 1) % flashModes.length])}
              aria-label={`แฟลช: ${{ off: "ปิด", auto: "อัตโนมัติ", on: "เปิดทุกภาพ", torch: "ไฟค้าง" }[flashShown]}`}
            >
              {flashShown === "off" ? <ZapOff size={16} strokeWidth={2} /> : flashShown === "torch" ? <Flashlight size={16} strokeWidth={2} /> : <Zap size={16} strokeWidth={2} />}
              {flashLabel}
            </button>
          )}
          {showLens && (
            <button
              type="button"
              className="sk-icon thai"
              data-testid="lens-button"
              onClick={() => {
                const next = cam.lenses[(lensIdx + 1) % cam.lenses.length];
                setZoomState(1);
                void cam.selectLens(next.id);
              }}
              aria-label="สลับเลนส์กล้องหลัง"
            >
              เลนส์ {lensIdx + 1}/{cam.lenses.length}
            </button>
          )}
          <button
            type="button"
            className="sk-icon"
            onClick={() => {
              setZoomState(1);
              void cam.flip();
            }}
            disabled={!cam.canFlip || cam.status === "requesting"}
            aria-label={cam.facing === "user" ? "สลับเป็นกล้องหลัง" : "สลับเป็นกล้องหน้า"}
            data-testid="flip-button"
          >
            <SwitchCamera size={18} strokeWidth={1.75} />
          </button>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            className="sk-icon"
            onClick={() => setPrefs({ ...prefs, sound: !prefs.sound })}
            aria-label={prefs.sound ? "ปิดเสียงชัตเตอร์" : "เปิดเสียงชัตเตอร์"}
            aria-pressed={prefs.sound}
          >
            {prefs.sound ? <Volume2 size={18} strokeWidth={1.75} /> : <VolumeX size={18} strokeWidth={1.75} />}
          </button>
          <button type="button" className="sk-icon" onClick={() => setFxOpen(true)} aria-label="เอฟเฟกต์ฟิล์มและการตั้งค่าม้วน" data-testid="fx-button">
            <SlidersHorizontal size={16} strokeWidth={1.75} />
            MENU
          </button>
        </div>
      </div>

      {/* Control plate: readouts, EV scale, film canisters, shutter */}
      <section className="sk-plate rounded-t-[26px] px-0 pb-[calc(12px+env(safe-area-inset-bottom))] pt-3.5">
        <div className="flex gap-4 px-[max(20px,env(safe-area-inset-left))]" data-testid="data-strip">
          <div className="sk-readout">
            <span className="v">AUTO</span>
            <span className="k">SS</span>
          </div>
          <div className="sk-readout">
            <span className="v" data-testid="ev-value">
              {formatEV(prefs.ev)}
            </span>
            <span className="k">EV{hwExposure ? " · SENSOR" : ""}</span>
          </div>
          <div className="sk-readout">
            <span className="v">{preset.iso ?? "AUTO"}</span>
            <span className="k">ISO</span>
          </div>
          <div className="sk-readout">
            <span className="v">{zoom.toFixed(1)}×</span>
            <span className="k">ZOOM</span>
          </div>
        </div>
        <div className="mt-2.5 px-[max(20px,env(safe-area-inset-left))]">
          <ExposureDial value={prefs.ev} onChange={(ev) => setPrefs({ ...prefs, ev })} sound={prefs.sound} hardware={hwExposure} />
        </div>
        <div className="mt-1">
          <PresetStrip value={prefs.preset} onChange={(id) => setPrefs({ ...prefs, preset: id })} tone={skin.light ? "light" : "dark"} />
        </div>
        <div className="mt-2 flex items-center justify-between px-[max(24px,env(safe-area-inset-left))]">
          <button
            type="button"
            onClick={onOpenGallery}
            className="relative h-14 w-14 overflow-hidden rounded-2xl border border-[var(--sk-line)] bg-black/30 shadow-md"
            aria-label={`คลังภาพ (${photoCount} ภาพ)`}
            data-testid="gallery-button"
          >
            {thumbUrl ? <img src={thumbUrl} alt="" className="h-full w-full object-cover" /> : <Images className="sk-dim mx-auto" size={22} strokeWidth={1.5} />}
            {photoCount > 0 && <span className="absolute bottom-0.5 right-0.5 rounded bg-black/70 px-1 font-mono text-[9px] leading-tight text-white">{photoCount}</span>}
          </button>

          <div
            aria-hidden
            data-testid="screen-flash"
            data-on={screenFlash ? "1" : "0"}
            className={`pointer-events-none fixed inset-0 z-50 bg-[#fff3d6] transition-opacity duration-150 ${screenFlash ? "opacity-100" : "opacity-0"}`}
          />
          {/* Shutter */}
          <button
            type="button"
            data-shutter="1"
            data-testid="shutter"
            data-finish={skin.shutter}
            onPointerDown={() => setPressed(true)}
            onPointerUp={() => setPressed(false)}
            onPointerLeave={() => setPressed(false)}
            onClick={() => void shoot()}
            disabled={cam.status !== "ready" || rollFull}
            aria-label="ถ่ายภาพ"
            aria-busy={winding}
            className="sk-shutter disabled:opacity-50"
          >
            <span className="sk-knob" style={{ transform: pressed ? "scale(.94)" : undefined, filter: pressed ? "brightness(.9)" : undefined }} />
            <span className={`absolute h-2.5 w-2.5 rounded-full ${winding ? "animate-pulse bg-amber" : "bg-[var(--sk-accent)]"}`} style={{ boxShadow: "0 0 0 2px rgba(0,0,0,.25)" }} />
          </button>

          {/* Zoom rocker */}
          <div className="sk-rocker" data-testid="zoom-rocker">
            <button type="button" data-testid="zoom-tele" onClick={() => stepZoom(1)} disabled={cam.status !== "ready"} aria-label="ซูมเข้า (T)">
              T
            </button>
            <i />
            <button type="button" data-testid="zoom-wide" onClick={() => stepZoom(-1)} disabled={cam.status !== "ready"} aria-label="ซูมออก (W)">
              W
            </button>
          </div>
        </div>
      </section>

      <Sheet open={fxOpen} onClose={() => setFxOpen(false)} title="Film Effects · เอฟเฟกต์ฟิล์ม">
        <div className="grid gap-1.5 sm:grid-cols-2">
          {EFFECT_LIST.map((e) => (
            <Toggle key={e.key} label={e.label} hint={e.hint} checked={prefs.effects[e.key]} onChange={(v) => setEffects(e.key, v)} testId={`fx-${e.key}`} />
          ))}
        </div>
        <h3 className="engraved mb-2 mt-5 text-[11px] font-semibold text-umber">Roll · ม้วนฟิล์ม</h3>
        <div className="flex items-center gap-2">
          {([24, 36] as const).map((n) => (
            <button
              key={n}
              type="button"
              onClick={() => setPrefs({ ...prefs, rollSize: n })}
              className={`rounded-lg px-4 py-2 font-mono text-sm font-semibold ${prefs.rollSize === n ? "bg-espresso text-cream" : "bg-paper/70 text-espresso"}`}
              aria-pressed={prefs.rollSize === n}
            >
              {n} EXP
            </button>
          ))}
          <button
            type="button"
            onClick={() => {
              onNewRoll();
              setFxOpen(false);
            }}
            className="thai ml-auto rounded-lg border border-sand px-3 py-2 text-sm text-espresso"
          >
            ใส่ม้วนใหม่
          </button>
        </div>
        <p className="thai mt-2 text-[11px] leading-snug text-umber">ขนาดม้วนใหม่จะมีผลเมื่อใส่ม้วนถัดไป ภาพทั้งหมดเก็บในเครื่องนี้เท่านั้น ไม่มีการอัปโหลด</p>
      </Sheet>
    </div>
  );
}
