import { useCallback, useEffect, useRef, useState } from "react";

export type CameraStatus =
  | "idle"
  | "requesting"
  | "ready"
  | "denied"
  | "notfound"
  | "inuse"
  | "insecure"
  | "unsupported"
  | "error";

export type Facing = "environment" | "user";

interface Range {
  min: number;
  max: number;
  step: number;
}

export interface CameraCaps {
  zoom: Range | null;
  exposure: Range | null;
  focusModes: string[];
  focusDistance: Range | null;
  pointsOfInterest: boolean;
  /** The camera has a torch / flash LED that can be switched on. */
  torch: boolean;
  /** The phone can fire its flash with a still (ImageCapture fillLightMode "flash"). */
  fillFlash: boolean;
  /** Manual exposure / white balance ranges, when the camera lets a page set them. */
  iso: Range | null;
  exposureTime: Range | null;
  colorTemperature: Range | null;
  exposureModes: string[];
  wbModes: string[];
}

/** Image-capture constraints that lib.dom does not type yet. */
interface ExtendedCaps extends MediaTrackCapabilities {
  zoom?: Range;
  exposureCompensation?: Range;
  exposureMode?: string[];
  focusMode?: string[];
  focusDistance?: Range;
  pointsOfInterest?: unknown;
  torch?: boolean;
  iso?: Range;
  exposureTime?: Range;
  colorTemperature?: Range;
  whiteBalanceMode?: string[];
}
type ExtConstraint = MediaTrackConstraintSet & Record<string, unknown>;

const NO_CAPS: CameraCaps = { zoom: null, exposure: null, focusModes: [], focusDistance: null, pointsOfInterest: false, torch: false, fillFlash: false, iso: null, exposureTime: null, colorTemperature: null, exposureModes: [], wbModes: [] };

const MESSAGES: Record<Exclude<CameraStatus, "idle" | "requesting" | "ready">, string> = {
  denied: "เบราว์เซอร์ไม่ได้รับอนุญาตให้ใช้กล้อง กดไอคอนแม่กุญแจหรือ “aA” ที่แถบที่อยู่ เลือกอนุญาตกล้อง แล้วกดลองอีกครั้ง",
  notfound: "ไม่พบกล้องบนอุปกรณ์นี้",
  inuse: "กล้องกำลังถูกใช้งานโดยแอปหรือแท็บอื่น ปิดแอปนั้นแล้วกดลองอีกครั้ง",
  insecure: "กล้องใช้ได้เฉพาะเมื่อเปิดเว็บผ่าน HTTPS (หรือ localhost) เท่านั้น",
  unsupported: "เบราว์เซอร์นี้ไม่รองรับการเข้าถึงกล้อง ลองใช้ Safari หรือ Chrome เวอร์ชันล่าสุด",
  error: "เปิดกล้องไม่สำเร็จ",
};

export function cameraMessage(s: CameraStatus, detail?: string) {
  if (s === "idle" || s === "requesting" || s === "ready") return "";
  return detail && s === "error" ? `${MESSAGES.error}: ${detail}` : MESSAGES[s];
}

function classify(err: unknown): CameraStatus {
  const name = (err as DOMException)?.name ?? "";
  if (name === "NotAllowedError" || name === "SecurityError" || name === "PermissionDeniedError") return "denied";
  if (name === "NotFoundError" || name === "DevicesNotFoundError" || name === "OverconstrainedError") return "notfound";
  if (name === "NotReadableError" || name === "TrackStartError" || name === "AbortError") return "inuse";
  return "error";
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export interface Lens {
  id: string;
  label: string;
}

const LENS_KEY = "film-studio.lens";
function readSavedLens(): string | null {
  try {
    return localStorage.getItem(LENS_KEY);
  } catch {
    return null;
  }
}
function saveLens(id: string | null) {
  try {
    if (id) localStorage.setItem(LENS_KEY, id);
    else localStorage.removeItem(LENS_KEY);
  } catch {
    /* storage unavailable */
  }
}

/** Rear cameras, main one first. Android names them "camera2 0, facing back": index 0 is the main logical camera. */
export function rearLenses(devices: MediaDeviceInfo[]): Lens[] {
  const rear = devices.filter((d) => d.kind === "videoinput" && /back|rear|environment/i.test(d.label));
  const idx = (l: string) => Number(/camera2?\s*(\d+)/i.exec(l)?.[1] ?? 99);
  return rear.sort((x, y) => idx(x.label) - idx(y.label)).map((d) => ({ id: d.deviceId, label: d.label }));
}

export function useCamera(videoRef: { current: HTMLVideoElement | null }) {
  const [status, setStatus] = useState<CameraStatus>("idle");
  const [detail, setDetail] = useState<string>("");
  const [facing, setFacing] = useState<Facing>("environment");
  const [caps, setCaps] = useState<CameraCaps>(NO_CAPS);
  const [deviceCount, setDeviceCount] = useState(0);
  const [resolution, setResolution] = useState<{ w: number; h: number } | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const facingRef = useRef<Facing>("environment");
  const [lenses, setLenses] = useState<Lens[]>([]);
  const [lensId, setLensId] = useState<string | null>(null);
  const lensRef = useRef<string | null>(readSavedLens());
  const autoLens = useRef(true);
  const reqId = useRef(0);
  const photoCapsRef = useRef<{ fillLightMode?: string[] } | null>(null);
  const wantRunning = useRef(false);
  const [photoMode, setPhotoMode] = useState(false);
  const photoTimer = useRef<number | null>(null);
  const photoRef = useRef(false);

  const stop = useCallback(() => {
    if (photoTimer.current !== null) {
      clearInterval(photoTimer.current);
      photoTimer.current = null;
    }
    photoRef.current = false;
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
  }, [videoRef]);

  const track = () => streamRef.current?.getVideoTracks()[0] ?? null;

  const start = useCallback(
    async (want: Facing = facingRef.current, lens: string | null | undefined = undefined) => {
      wantRunning.current = true;
      const deviceId = want === "environment" ? (lens === undefined ? lensRef.current : lens) : null;
      if (!window.isSecureContext) {
        setStatus("insecure");
        return;
      }
      if (!navigator.mediaDevices?.getUserMedia) {
        setStatus("unsupported");
        return;
      }
      const id = ++reqId.current;
      setStatus("requesting");
      setPhotoMode(false);
      const hadStream = !!streamRef.current;
      stop();
      const base = {
        width: { ideal: 1920 },
        height: { ideal: 1440 },
        frameRate: { ideal: 30, max: 30 },
      };
      // Try the chosen lens first, then "any camera facing this way", then anything at all.
      const attempts: MediaTrackConstraints[] = [];
      if (deviceId) attempts.push({ ...base, deviceId: { exact: deviceId } });
      attempts.push({ ...base, facingMode: { ideal: want } });
      attempts.push({});
      let stream: MediaStream | null = null;
      let lastErr: unknown = null;
      // Android releases the previous camera asynchronously: reopening at once (lens switch, flip)
      // fails with NotReadableError. Give it a moment, and retry that error before giving up.
      if (hadStream) await sleep(350);
      outer: for (const video of attempts) {
        for (let tries = 0; tries < 3; tries++) {
          if (id !== reqId.current) return;
          try {
            stream = await navigator.mediaDevices.getUserMedia({ video, audio: false });
            break outer;
          } catch (e) {
            lastErr = e;
            const k = classify(e);
            if (k === "denied") break outer;
            if (k !== "inuse") break; // other constraints may work
            await sleep(tries === 0 ? 500 : 1000);
          }
        }
      }
      if (!stream) {
        if (id !== reqId.current) return;
        setStatus(classify(lastErr));
        setDetail((lastErr as Error)?.message ?? "");
        return;
      }
      if (id !== reqId.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      streamRef.current = stream;
      facingRef.current = want;
      setFacing(want);
      const v = videoRef.current;
      if (v) {
        v.srcObject = stream;
        v.muted = true;
        v.playsInline = true;
        try {
          await v.play();
        } catch {
          /* autoplay with muted+playsInline should succeed; ignore */
        }
        if (!v.videoWidth) {
          await new Promise<void>((r) => {
            const done = () => r();
            v.addEventListener("loadedmetadata", done, { once: true });
            setTimeout(done, 1500);
          });
        }
        setResolution({ w: v.videoWidth, h: v.videoHeight });
      }
      const t = stream.getVideoTracks()[0];
      const c = ((t.getCapabilities?.() ?? {}) as ExtendedCaps) || {};
      const nextCaps: CameraCaps = {
        zoom: c.zoom && c.zoom.max > c.zoom.min ? c.zoom : null,
        exposure:
          c.exposureCompensation && c.exposureCompensation.max > c.exposureCompensation.min
            ? c.exposureCompensation
            : null,
        focusModes: c.focusMode ?? [],
        focusDistance: c.focusDistance && c.focusDistance.max > c.focusDistance.min ? c.focusDistance : null,
        pointsOfInterest: "pointsOfInterest" in c,
        torch: c.torch === true,
        fillFlash: false,
        iso: c.iso && c.iso.max > c.iso.min ? c.iso : null,
        exposureTime: c.exposureTime && c.exposureTime.max > c.exposureTime.min ? c.exposureTime : null,
        colorTemperature: c.colorTemperature && c.colorTemperature.max > c.colorTemperature.min ? c.colorTemperature : null,
        exposureModes: c.exposureMode ?? [],
        wbModes: c.whiteBalanceMode ?? [],
      };
      // Find out what the photo pipeline can do BEFORE the camera reports ready, so the very
      // first shot after opening or switching lens already knows whether a real flash exists.
      photoCapsRef.current = null;
      try {
        const ICtor = (window as unknown as { ImageCapture?: new (t: MediaStreamTrack) => { getPhotoCapabilities(): Promise<{ fillLightMode?: string[] }> } }).ImageCapture;
        if (ICtor) {
          const pc = await Promise.race([new ICtor(t).getPhotoCapabilities(), new Promise<null>((r) => setTimeout(() => r(null), 800))]);
          if (pc) {
            photoCapsRef.current = pc;
            nextCaps.fillFlash = pc.fillLightMode?.includes("flash") === true;
          }
        }
      } catch {
        /* no ImageCapture, or the camera refused to answer */
      }
      if (id !== reqId.current) {
        stream.getTracks().forEach((x) => x.stop());
        return;
      }
      setCaps(nextCaps);
      if (nextCaps.focusModes.includes("continuous")) {
        t.applyConstraints({ advanced: [{ focusMode: "continuous" } as ExtConstraint] }).catch(() => {});
      }
      try {
        const devices = await navigator.mediaDevices.enumerateDevices();
        setDeviceCount(devices.filter((d) => d.kind === "videoinput").length);
        const list = want === "environment" ? rearLenses(devices) : [];
        setLenses(list);
        const current = t.getSettings?.().deviceId ?? null;
        setLensId(current);
        // First launch on a phone with several rear cameras: open the main one, like the stock camera app.
        if (want === "environment" && autoLens.current && !lensRef.current && list.length > 1 && current && current !== list[0].id) {
          autoLens.current = false;
          lensRef.current = list[0].id;
          void start("environment", list[0].id);
          return;
        }
        autoLens.current = false;
      } catch {
        setDeviceCount(1);
      }
      t.addEventListener("ended", () => {
        if (streamRef.current?.getVideoTracks()[0] === t) {
          setStatus("error");
          setDetail("กล้องถูกตัดการเชื่อมต่อ");
        }
      });
      setDetail("");
      setStatus("ready");
    },
    [stop, videoRef],
  );

  /**
   * Use a still photo as the "camera feed". The picture is drawn on a canvas whose
   * captureStream() feeds the same <video> element, so preview, shutter, film
   * development, gallery and editor all behave exactly as with a real camera.
   * Handy where no camera is available (desktop without webcam, sandboxed preview).
   */
  const startFromImage = useCallback(
    async (blob: Blob) => {
      wantRunning.current = false;
      const id = ++reqId.current;
      setStatus("requesting");
      stop();
      let bmp: ImageBitmap | HTMLImageElement;
      let url: string | null = null;
      try {
        if ("createImageBitmap" in window) {
          bmp = await createImageBitmap(blob, { imageOrientation: "from-image" } as ImageBitmapOptions);
        } else {
          url = URL.createObjectURL(blob);
          const img = new Image();
          img.src = url;
          await img.decode();
          bmp = img;
        }
      } catch {
        if (url) URL.revokeObjectURL(url);
        if (id !== reqId.current) return;
        setStatus("error");
        setDetail("เปิดรูปนี้ไม่ได้ ลองไฟล์ JPG / PNG");
        return;
      }
      if (url) URL.revokeObjectURL(url);
      if (id !== reqId.current) return;
      const sw = bmp instanceof HTMLImageElement ? bmp.naturalWidth : bmp.width;
      const sh = bmp instanceof HTMLImageElement ? bmp.naturalHeight : bmp.height;
      // Cover-crop to the camera's 4:3 (or 3:4 for portrait pictures), max 1600px long side.
      const landscape = sw >= sh;
      const long = 1600;
      const cw = landscape ? long : Math.round((long * 3) / 4);
      const ch = landscape ? Math.round((long * 3) / 4) : long;
      const canvas = document.createElement("canvas");
      canvas.width = cw;
      canvas.height = ch;
      const ctx = canvas.getContext("2d")!;
      const k = Math.max(cw / sw, ch / sh);
      const dw = sw * k;
      const dh = sh * k;
      const draw = () => ctx.drawImage(bmp, (cw - dw) / 2, (ch - dh) / 2, dw, dh);
      draw();
      const stream = canvas.captureStream(15);
      streamRef.current = stream;
      photoRef.current = true;
      // A canvas only emits a frame when it changes; repaint to keep the feed alive.
      photoTimer.current = window.setInterval(draw, 100);
      facingRef.current = "environment";
      setFacing("environment");
      const v = videoRef.current;
      if (v) {
        v.srcObject = stream;
        v.muted = true;
        v.playsInline = true;
        try {
          await v.play();
        } catch {
          /* muted + playsInline should autoplay */
        }
        if (!v.videoWidth) {
          await new Promise<void>((r) => {
            v.addEventListener("loadedmetadata", () => r(), { once: true });
            setTimeout(r, 1500);
          });
        }
      }
      setResolution({ w: cw, h: ch });
      setCaps(NO_CAPS);
      setDeviceCount(1);
      setPhotoMode(true);
      setDetail("");
      setStatus("ready");
    },
    [stop, videoRef],
  );

  /**
   * Full-resolution still from the sensor via ImageCapture.takePhoto(). Unlike a video frame
   * (≈2 MP, heavily compressed, no HDR/denoise), this uses the phone's photo pipeline.
   * Returns null when unsupported or slow so the caller can fall back to a video frame.
   */
  const takeStill = useCallback(async (fill: "off" | "auto" | "flash" = "off"): Promise<{ blob: Blob; flashed: boolean } | null> => {
    const t = track();
    type IC = { takePhoto(o?: Record<string, unknown>): Promise<Blob> };
    const ICtor = (window as unknown as { ImageCapture?: new (t: MediaStreamTrack) => IC }).ImageCapture;
    if (!t || photoRef.current || !ICtor || t.readyState !== "live") return null;
    const withTimeout = <T,>(p: Promise<T>, ms: number) => Promise.race([p, new Promise<never>((_, rej) => setTimeout(() => rej(new Error("timeout")), ms))]);
    try {
      const ic = new ICtor(t);
      if (fill !== "off") {
        // The phone's own flash: no retry without the flash here, the caller decides what to do next.
        if (!photoCapsRef.current?.fillLightMode?.includes(fill)) return null;
        const blob = await withTimeout(ic.takePhoto({ fillLightMode: fill }), 5000);
        return blob && blob.size > 2000 ? { blob, flashed: true } : null;
      }
      const blob = await withTimeout(ic.takePhoto(), 6000);
      return blob && blob.size > 2000 ? { blob, flashed: false } : null;
    } catch {
      return null;
    }
  }, []);

  /** Switch the torch LED (continuous light) on or off. Returns false if the camera can't. */
  const setTorch = useCallback(async (on: boolean) => {
    const t = track();
    if (!t) return false;
    try {
      await t.applyConstraints({ advanced: [{ torch: on } as ExtConstraint] });
      // Some phones accept the constraint but do not light the LED; the settings tell the truth when they report it.
      const actual = (t.getSettings?.() as { torch?: boolean } | undefined)?.torch;
      return actual === undefined ? true : actual === on;
    } catch {
      return false;
    }
  }, []);

  /** Apply advanced (image-capture) constraints in one go. Resolves false when the device refuses. */
  const applyAdvanced = useCallback(async (c: Record<string, unknown>) => {
    const t = track();
    if (!t) return false;
    try {
      await t.applyConstraints({ advanced: [c as ExtConstraint] });
      return true;
    } catch {
      return false;
    }
  }, []);

  /** What the camera is actually doing right now (exposure time in 100 µs units, ISO, Kelvin, torch). */
  const readSettings = useCallback((): { exposureTime?: number; iso?: number; colorTemperature?: number; torch?: boolean } => {
    const t = track();
    return ((t?.getSettings?.() ?? {}) as { exposureTime?: number; iso?: number; colorTemperature?: number; torch?: boolean }) || {};
  }, []);

  /** Switch between the phone's rear lenses (main / ultra-wide / tele). The choice is remembered. */
  const selectLens = useCallback(
    (idToUse: string) => {
      lensRef.current = idToUse;
      saveLens(idToUse);
      return start("environment", idToUse);
    },
    [start],
  );

  const flip = useCallback(() => start(facingRef.current === "environment" ? "user" : "environment"), [start]);

  const pause = useCallback(() => {
    wantRunning.current = false;
    reqId.current++;
    stop();
    setPhotoMode(false);
    setStatus("idle");
  }, [stop]);

  /** Hardware zoom. Returns false if the device can't, so the caller can use digital zoom. */
  const setZoom = useCallback(async (z: number) => {
    const t = track();
    if (!t || !caps.zoom) return false;
    const v = Math.min(caps.zoom.max, Math.max(caps.zoom.min, z));
    try {
      await t.applyConstraints({ advanced: [{ zoom: v } as ExtConstraint] });
      return true;
    } catch {
      return false;
    }
  }, [caps.zoom]);

  /** Hardware exposure compensation. Returns false if unsupported. */
  const setExposure = useCallback(async (ev: number) => {
    const t = track();
    if (!t || !caps.exposure) return false;
    const v = Math.min(caps.exposure.max, Math.max(caps.exposure.min, ev));
    try {
      await t.applyConstraints({ advanced: [{ exposureMode: "continuous", exposureCompensation: v } as ExtConstraint] });
      return true;
    } catch {
      return false;
    }
  }, [caps.exposure]);

  /** Tap-to-focus at normalised point. Returns how it was handled. */
  const focusAt = useCallback(
    async (x: number, y: number): Promise<"point" | "refocus" | "auto"> => {
      const t = track();
      if (!t) return "auto";
      const modes = caps.focusModes;
      try {
        if (caps.pointsOfInterest) {
          const mode = modes.includes("single-shot") ? "single-shot" : modes.includes("continuous") ? "continuous" : undefined;
          await t.applyConstraints({
            advanced: [{ pointsOfInterest: [{ x, y }], ...(mode ? { focusMode: mode } : {}) } as ExtConstraint],
          });
          return "point";
        }
        if (modes.includes("single-shot")) {
          await t.applyConstraints({ advanced: [{ focusMode: "single-shot" } as ExtConstraint] });
          return "refocus";
        }
        if (modes.includes("continuous")) {
          await t.applyConstraints({ advanced: [{ focusMode: "continuous" } as ExtConstraint] });
          return "refocus";
        }
      } catch {
        /* device refused, fall back to its own AF */
      }
      return "auto";
    },
    [caps.focusModes, caps.pointsOfInterest],
  );

  /** Manual focus distance; pass null to return to autofocus. */
  const setFocusDistance = useCallback(
    async (d: number | null) => {
      const t = track();
      if (!t) return false;
      try {
        if (d === null) {
          if (caps.focusModes.includes("continuous"))
            await t.applyConstraints({ advanced: [{ focusMode: "continuous" } as ExtConstraint] });
          return true;
        }
        if (!caps.focusDistance || !caps.focusModes.includes("manual")) return false;
        await t.applyConstraints({ advanced: [{ focusMode: "manual", focusDistance: d } as ExtConstraint] });
        return true;
      } catch {
        return false;
      }
    },
    [caps.focusDistance, caps.focusModes],
  );

  // Release the camera when the tab is hidden; resume when it returns.
  useEffect(() => {
    const onVis = () => {
      if (photoRef.current) return;
      if (document.hidden) {
        if (streamRef.current) {
          reqId.current++;
          stop();
          setStatus("idle");
        }
      } else if (wantRunning.current && !streamRef.current) {
        start(facingRef.current);
      }
    };
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, [start, stop]);

  useEffect(() => () => stop(), [stop]);

  return {
    status,
    message: cameraMessage(status, detail),
    facing,
    caps,
    resolution,
    canFlip: deviceCount !== 1 && !photoMode,
    photoMode,
    lenses,
    lensId,
    selectLens,
    start,
    startFromImage,
    takeStill,
    setTorch,
    applyAdvanced,
    readSettings,
    pause,
    flip,
    setZoom,
    setExposure,
    focusAt,
    setFocusDistance,
  };
}

export type Camera = ReturnType<typeof useCamera>;
