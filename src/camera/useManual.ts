import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from "react";
import type { useCamera } from "./useCamera";
import {
  EV_STEPS,
  FOCUS_STEPS,
  fromExposureUnits,
  isoSteps,
  meanLuma,
  meterStep,
  nearest,
  ssLabel,
  ssSteps,
  toExposureUnits,
  wbSteps,
  wbToTemperature,
  type ExposureMode,
  type ParamId,
} from "./manual";
import { formatEV } from "../lib/util";

type Cam = ReturnType<typeof useCamera>;

const KEY = "film-studio.manual";
interface Saved {
  mode: ExposureMode;
  ss: number | null;
  iso: number | null;
  wb: number | null;
}
const read = (): Saved => {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "null");
    if (v && typeof v === "object") return { mode: ["A", "M", "S", "I"].includes(v.mode) ? v.mode : "A", ss: +v.ss || null, iso: +v.iso || null, wb: +v.wb || null };
  } catch {
    /* ignore */
  }
  return { mode: "A", ss: null, iso: null, wb: null };
};

export interface RulerCfg {
  param: ParamId;
  count: number;
  index: number;
  onIndex: (i: number) => void;
  labelAt: (i: number) => string;
  isMajor: (i: number) => boolean;
  enabled: boolean;
  ariaLabel: string;
  valueText: string;
  home?: number;
  /** Shown when the ruler is locked. */
  hint: string;
  /** Parameters that can be handed back to the camera (WB, focus). */
  auto: boolean | null;
  setAuto?: (a: boolean) => void;
}

const FULL_DEN = new Set([8000, 4000, 2000, 1000, 500, 250, 125, 60, 30, 15, 8, 4, 2]);
const FULL_ISO = new Set([50, 100, 200, 400, 800, 1600, 3200, 6400]);

/**
 * Manual camera controls behind the action plate: exposure mode (A/M/S/I), shutter speed, ISO,
 * white balance and focus. Everything is applied to the real camera when the browser lets a page
 * do so; white balance falls back to a digital shift so the control always works.
 */
export function useManual(cam: Cam, videoRef: RefObject<HTMLVideoElement | null>, ev: number, ready: boolean) {
  const saved = useRef(read()).current;
  const [mode, setModeState] = useState<ExposureMode>(saved.mode);
  const [ss, setSs] = useState<number | null>(saved.ss);
  const [iso, setIso] = useState<number | null>(saved.iso);
  const [wb, setWb] = useState<number | null>(saved.wb);
  const [focus, setFocus] = useState<number | null>(null);
  const [live, setLive] = useState<{ ss?: number; iso?: number; wb?: number }>({});
  const { caps, applyAdvanced, readSettings, setFocusDistance } = cam;

  useEffect(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify({ mode, ss, iso, wb }));
    } catch {
      /* storage unavailable */
    }
  }, [mode, ss, iso, wb]);

  const ssList = useMemo(() => ssSteps(caps.exposureTime), [caps.exposureTime]);
  const isoList = useMemo(() => isoSteps(caps.iso), [caps.iso]);
  const hwWB = caps.wbModes.includes("manual") && !!caps.colorTemperature;
  const wbList = useMemo(() => wbSteps(hwWB ? caps.colorTemperature : null), [hwWB, caps.colorTemperature]);
  const canManual = caps.exposureModes.includes("manual") && ssList.length > 1 && isoList.length > 1;
  const hwFocus = !!caps.focusDistance && caps.focusModes.includes("manual");
  const modeEff: ExposureMode = canManual ? mode : "A";

  const ssNow = ss ?? ssList[nearest(ssList, 1 / 125)] ?? 1 / 125;
  const isoNow = iso ?? isoList[nearest(isoList, 200)] ?? 200;

  const setMode = useCallback(
    (m: ExposureMode) => {
      if (m !== "A" && !canManual) return false;
      if (m !== "A") {
        // Start from what the camera is doing now, so the picture does not jump.
        const r = readSettings();
        if (ss === null) setSs(r.exposureTime ? ssList[nearest(ssList, fromExposureUnits(r.exposureTime))] : null);
        if (iso === null) setIso(r.iso ? isoList[nearest(isoList, r.iso)] : null);
      }
      setModeState(m);
      return true;
    },
    [canManual, readSettings, ss, iso, ssList, isoList],
  );

  // ---- Exposure: push mode + values to the camera --------------------------------------
  const free = useRef<number | null>(null); // value the meter moves: ISO (S mode) or exposureTime units (I mode)
  const prevMode = useRef<ExposureMode>("A");
  useEffect(() => {
    if (!ready) return;
    const was = prevMode.current;
    prevMode.current = modeEff;
    if (modeEff === "A") {
      free.current = null;
      if (was !== "A") void applyAdvanced({ exposureMode: "continuous" });
      return;
    }
    const r = readSettings();
    if (modeEff === "M") void applyAdvanced({ exposureMode: "manual", exposureTime: toExposureUnits(ssNow), iso: isoNow });
    if (modeEff === "S") {
      free.current = free.current ?? r.iso ?? isoNow;
      void applyAdvanced({ exposureMode: "manual", exposureTime: toExposureUnits(ssNow), iso: Math.round(free.current) });
    }
    if (modeEff === "I") {
      free.current = free.current ?? r.exposureTime ?? toExposureUnits(ssNow);
      void applyAdvanced({ exposureMode: "manual", iso: isoNow, exposureTime: Math.round(free.current) });
    }
  }, [ready, modeEff, ssNow, isoNow, applyAdvanced, readSettings]);

  // ---- Shutter / ISO priority: a small light meter keeps exposure on target ------------
  const canvas = useRef<HTMLCanvasElement | null>(null);
  useEffect(() => {
    if (!ready || (modeEff !== "S" && modeEff !== "I")) return;
    const id = window.setInterval(() => {
      const v = videoRef.current;
      if (!v || !v.videoWidth || free.current === null) return;
      const c = (canvas.current ??= document.createElement("canvas"));
      c.width = 24;
      c.height = 18;
      const ctx = c.getContext("2d", { willReadFrequently: true });
      if (!ctx) return;
      ctx.drawImage(v, 0, 0, 24, 18);
      const luma = meanLuma(ctx.getImageData(0, 0, 24, 18).data);
      const r = modeEff === "S" ? caps.iso : caps.exposureTime;
      if (!r) return;
      const next = meterStep({ luma, ev, current: free.current, min: r.min, max: r.max });
      if (next === null) return;
      free.current = next;
      void applyAdvanced(modeEff === "S" ? { exposureMode: "manual", iso: Math.round(next) } : { exposureMode: "manual", exposureTime: Math.round(next) });
    }, 380);
    return () => clearInterval(id);
  }, [ready, modeEff, ev, caps.iso, caps.exposureTime, applyAdvanced, videoRef]);

  // ---- White balance ---------------------------------------------------------------------
  useEffect(() => {
    if (!ready || !hwWB) return;
    void applyAdvanced(wb === null ? { whiteBalanceMode: "continuous" } : { whiteBalanceMode: "manual", colorTemperature: wb });
  }, [ready, hwWB, wb, applyAdvanced]);

  // ---- Focus ---------------------------------------------------------------------------
  useEffect(() => {
    if (!ready) return;
    if (focus === null) {
      void setFocusDistance(null);
      return;
    }
    const f = caps.focusDistance;
    if (f) void setFocusDistance(f.min + ((f.max - f.min) * focus) / 100);
  }, [ready, focus, caps.focusDistance, setFocusDistance]);
  // A new camera or lens starts in autofocus again.
  useEffect(() => {
    if (!ready) setFocus(null);
  }, [ready, cam.facing, cam.lensId]);

  // ---- Live readings (what the camera is really doing) ----------------------------------
  useEffect(() => {
    if (!ready) return;
    const tick = () => {
      const r = readSettings();
      const next = { ss: r.exposureTime ? fromExposureUnits(r.exposureTime) : undefined, iso: r.iso ? Math.round(r.iso) : undefined, wb: r.colorTemperature ? Math.round(r.colorTemperature) : undefined };
      setLive((p) => (p.ss === next.ss && p.iso === next.iso && p.wb === next.wb ? p : next));
    };
    tick();
    const id = window.setInterval(tick, 600);
    return () => clearInterval(id);
  }, [ready, readSettings]);

  // ---- Display values ---------------------------------------------------------------------
  const ssText = modeEff === "M" || modeEff === "S" ? ssLabel(ssNow) : live.ss ? ssLabel(live.ss) : "AUTO";
  const isoText = modeEff === "M" || modeEff === "I" ? String(isoNow) : live.iso ? String(live.iso) : "AUTO";
  const wbText = wb === null ? (live.wb ? `${live.wb}K` : "AWB") : `${wb}K`;
  const focusText = focus === null ? "AF" : "MF";
  const softTemperature = !hwWB && wb !== null ? wbToTemperature(wb) : 0;
  /** Exposure compensation shifts the film exposure in software only in auto mode. */
  const evSoftware = modeEff === "A";

  const rulerFor = useCallback(
    (p: ParamId): RulerCfg => {
      switch (p) {
        case "ev": {
          const idx = nearest(EV_STEPS.map((x) => x + 10), ev + 10);
          return {
            param: p,
            count: EV_STEPS.length,
            index: idx,
            onIndex: () => {},
            labelAt: (i) => (i === 6 ? "0" : i > 6 ? `+${(i - 6) / 3}` : `−${(6 - i) / 3}`),
            isMajor: (i) => i % 3 === 0,
            enabled: modeEff !== "M",
            ariaLabel: "ชดเชยแสง (EV)",
            valueText: `${formatEV(ev)} EV`,
            home: 6,
            hint: "โหมด M ไม่ใช้ EV",
            auto: null,
          };
        }
        case "ss":
          return {
            param: p,
            count: ssList.length,
            index: Math.max(0, nearest(ssList, ssNow)),
            onIndex: (i) => setSs(ssList[i]),
            labelAt: (i) => ssLabel(ssList[i]),
            isMajor: (i) => {
              const v = ssList[i];
              return v >= 0.45 ? true : FULL_DEN.has(Math.round(1 / v));
            },
            enabled: canManual && (modeEff === "M" || modeEff === "S"),
            ariaLabel: "ความเร็วชัตเตอร์",
            valueText: ssText,
            hint: canManual ? "ตั้งได้ในโหมด M / S" : "เครื่องนี้ไม่เปิดให้ตั้งชัตเตอร์",
            auto: null,
          };
        case "iso":
          return {
            param: p,
            count: isoList.length,
            index: Math.max(0, nearest(isoList, isoNow)),
            onIndex: (i) => setIso(isoList[i]),
            labelAt: (i) => String(isoList[i]),
            isMajor: (i) => FULL_ISO.has(isoList[i]),
            enabled: canManual && (modeEff === "M" || modeEff === "I"),
            ariaLabel: "ISO",
            valueText: isoText,
            hint: canManual ? "ตั้งได้ในโหมด M / I" : "เครื่องนี้ไม่เปิดให้ตั้ง ISO",
            auto: null,
          };
        case "wb":
          return {
            param: p,
            count: wbList.length,
            index: wb === null ? Math.max(0, nearest(wbList, live.wb ?? 5500)) : Math.max(0, nearest(wbList, wb)),
            onIndex: (i) => setWb(wbList[i]),
            labelAt: (i) => `${wbList[i] / 1000}K`,
            isMajor: (i) => wbList[i] % 1000 === 0,
            enabled: wb !== null,
            ariaLabel: "สมดุลแสงขาว (WB)",
            valueText: wbText,
            hint: "AWB · กด AUTO เพื่อตั้งเอง",
            auto: wb === null,
            setAuto: (a) => setWb(a ? null : wbList[nearest(wbList, live.wb ?? 5500)]),
          };
        case "focus":
        default:
          return {
            param: "focus",
            count: FOCUS_STEPS.length,
            index: Math.max(0, nearest(FOCUS_STEPS.map((x) => x + 1), (focus ?? 50) + 1)),
            onIndex: (i) => setFocus(FOCUS_STEPS[i]),
            labelAt: (i) => (i === 0 ? "NEAR" : i === FOCUS_STEPS.length - 1 ? "FAR" : String(FOCUS_STEPS[i])),
            isMajor: (i) => i % 4 === 0,
            enabled: hwFocus && focus !== null,
            ariaLabel: "ระยะโฟกัส",
            valueText: focusText,
            hint: hwFocus ? "AF · กด AUTO เพื่อโฟกัสเอง" : "เครื่องนี้ไม่เปิดให้โฟกัสเอง",
            auto: hwFocus ? focus === null : null,
            setAuto: (a) => setFocus(a ? null : 50),
          };
      }
    },
    [ev, ssList, isoList, wbList, ssNow, isoNow, wb, focus, canManual, modeEff, hwFocus, ssText, isoText, wbText, focusText, live.wb],
  );

  return {
    mode: modeEff,
    modeRequested: mode,
    setMode,
    canManual,
    hwWB,
    hwFocus,
    ssText,
    isoText,
    wbText,
    focusText,
    ssNow,
    isoNow,
    wb,
    focus,
    live,
    softTemperature,
    evSoftware,
    rulerFor,
  };
}
