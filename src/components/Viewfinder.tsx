import { useEffect, useMemo, useRef, useState, type ReactNode, type PointerEvent as RPointerEvent } from "react";
import { FilmGL } from "../film/glRenderer";
import { renderCPU } from "../film/cpuRenderer";
import { resolveUniforms } from "../film/pipeline";
import { hasWebGL } from "../film/process";
import type { DevelopSettings } from "../types";

interface Props {
  video: HTMLVideoElement | null;
  live: boolean;
  settings: DevelopSettings;
  digitalZoom: number;
  mirror: boolean;
  onFocus: (sensorX: number, sensorY: number) => void;
  onPinchStart: () => void;
  onPinch: (scale: number) => void;
  shotKey: number;
  /** Drawn exactly over the picture area (inside any letterbox). */
  imageOverlay?: ReactNode;
  children?: ReactNode;
}

const MAX_PREVIEW = 1440;

/** Live film preview: every camera frame goes through the same pipeline as the final photo. */
export function Viewfinder({ video, live, settings, digitalZoom, mirror, onFocus, onPinchStart, onPinch, shotKey, imageOverlay, children }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const glRef = useRef<FilmGL | null>(null);
  const [cpu, setCpu] = useState(false);
  const [focus, setFocus] = useState<{ x: number; y: number; k: number } | null>(null);
  const [rendering, setRendering] = useState(false);
  const [imgBox, setImgBox] = useState<{ l: number; t: number; w: number; h: number } | null>(null);

  const uniforms = useMemo(() => resolveUniforms(settings), [settings]);
  const uRef = useRef(uniforms);
  uRef.current = uniforms;
  const viewRef = useRef({ zoom: digitalZoom, mirror });
  viewRef.current = { zoom: digitalZoom, mirror };

  useEffect(() => {
    const c = canvasRef.current!;
    if (!hasWebGL()) {
      setCpu(true);
      return;
    }
    try {
      glRef.current = new FilmGL(c);
    } catch {
      setCpu(true);
    }
    return () => {
      glRef.current?.dispose();
      glRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!live || !video) {
      setRendering(false);
      return;
    }
    let stopped = false;
    let raf = 0;
    let vfc = 0;
    let frame = 0;
    let lastCpu = 0;
    let lastW = 0;
    let lastH = 0;
    const updateRect = () => {
      const cw = canvas.width || 1;
      const ch = canvas.height || 1;
      const k = Math.min(box.clientWidth / cw, box.clientHeight / ch);
      const w = cw * k;
      const h = ch * k;
      setImgBox({ l: (box.clientWidth - w) / 2, t: (box.clientHeight - h) / 2, w, h });
    };

    const canvas = canvasRef.current!;
    const box = boxRef.current!;
    const ro = new ResizeObserver(() => updateRect());
    ro.observe(box);
    const useVFC = "requestVideoFrameCallback" in HTMLVideoElement.prototype;

    const draw = () => {
      if (stopped) return;
      if (video.readyState >= 2 && video.videoWidth > 0) {
        const vw = video.videoWidth;
        const vh = video.videoHeight;
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const bw = box.clientWidth * dpr;
        const bh = box.clientHeight * dpr;
        const fit = Math.min(bw / vw, bh / vh, 1, MAX_PREVIEW / Math.max(vw, vh));
        let w = Math.max(2, Math.round(vw * fit));
        let h = Math.max(2, Math.round(vh * fit));
        frame++;
        const time = (frame % 997) * 0.1373;
        if (glRef.current && !cpu) {
          glRef.current.render(video, uRef.current, viewRef.current, w, h, time);
        } else {
          const now = performance.now();
          if (now - lastCpu > 90) {
            lastCpu = now;
            const k = Math.min(1, 360 / Math.max(w, h));
            w = Math.round(w * k);
            h = Math.round(h * k);
            renderCPU(video, uRef.current, viewRef.current, canvas, w, h, time);
          }
        }
        if (frame === 2) setRendering(true);
        if (canvas.width !== lastW || canvas.height !== lastH) {
          lastW = canvas.width;
          lastH = canvas.height;
          updateRect();
        }
      }
      schedule();
    };
    let guard = 0;
    const schedule = () => {
      if (stopped) return;
      if (useVFC && !cpu) {
        // Some browsers never fire the frame callback (paused/backgrounded video): fall back to rAF.
        window.clearTimeout(guard);
        let fired = false;
        vfc = video.requestVideoFrameCallback(() => {
          fired = true;
          window.clearTimeout(guard);
          draw();
        });
        guard = window.setTimeout(() => {
          if (fired || stopped) return;
          video.cancelVideoFrameCallback(vfc);
          raf = requestAnimationFrame(draw);
        }, 250);
      } else raf = requestAnimationFrame(draw);
    };
    schedule();
    return () => {
      stopped = true;
      ro.disconnect();
      window.clearTimeout(guard);
      cancelAnimationFrame(raf);
      if (useVFC && vfc) video.cancelVideoFrameCallback(vfc);
    };
  }, [live, video, cpu]);

  // ---- gestures: tap to focus, pinch to zoom --------------------------------
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pinchStart = useRef(0);
  const moved = useRef(false);

  const imageRect = () => {
    const canvas = canvasRef.current!;
    const box = boxRef.current!.getBoundingClientRect();
    const cw = canvas.width || 1;
    const ch = canvas.height || 1;
    const s = Math.min(box.width / cw, box.height / ch);
    const w = cw * s;
    const h = ch * s;
    return { left: box.left + (box.width - w) / 2, top: box.top + (box.height - h) / 2, w, h, box };
  };

  const onPointerDown = (e: RPointerEvent) => {
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    moved.current = false;
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      pinchStart.current = Math.hypot(a.x - b.x, a.y - b.y);
      onPinchStart();
    }
  };
  const onPointerMove = (e: RPointerEvent) => {
    if (!pointers.current.has(e.pointerId)) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size === 2 && pinchStart.current > 0) {
      const [a, b] = [...pointers.current.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      moved.current = true;
      onPinch(d / pinchStart.current);
    }
  };
  const onPointerUp = (e: RPointerEvent) => {
    const wasPinch = pointers.current.size > 1 || moved.current;
    pointers.current.delete(e.pointerId);
    if (pointers.current.size < 2) pinchStart.current = 0;
    if (wasPinch || pointers.current.size > 0 || !live) return;
    const r = imageRect();
    const x = (e.clientX - r.left) / r.w;
    const y = (e.clientY - r.top) / r.h;
    if (x < 0 || x > 1 || y < 0 || y > 1) return;
    setFocus({ x: e.clientX - r.box.left, y: e.clientY - r.box.top, k: Date.now() });
    let sx = 0.5 + (x - 0.5) / digitalZoom;
    const sy = 0.5 + (y - 0.5) / digitalZoom;
    if (mirror) sx = 1 - sx;
    onFocus(sx, sy);
  };

  return (
    <div
      ref={boxRef}
      className="relative h-full w-full touch-none select-none overflow-hidden"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      data-testid="viewfinder"
    >
      <canvas
        ref={canvasRef}
        className={`absolute inset-0 h-full w-full object-contain transition-opacity duration-300 ${rendering ? "opacity-100" : "opacity-0"}`}
        data-testid="preview-canvas"
        data-renderer={cpu ? "cpu" : "webgl"}
        aria-label="ภาพจากกล้องแบบเรียลไทม์ผ่านฟิล์มที่เลือก"
      />
      {imgBox && imageOverlay && (
        <div className="pointer-events-none absolute" style={{ left: imgBox.l, top: imgBox.t, width: imgBox.w, height: imgBox.h }}>
          {imageOverlay}
        </div>
      )}
      {focus && (
        <div
          key={focus.k}
          className="pointer-events-none absolute h-16 w-16 animate-focus rounded-sm border border-amber-soft/90"
          style={{ left: focus.x, top: focus.y }}
        >
          <span className="absolute left-1/2 top-0 h-2 w-px -translate-x-1/2 bg-amber-soft/90" />
          <span className="absolute bottom-0 left-1/2 h-2 w-px -translate-x-1/2 bg-amber-soft/90" />
          <span className="absolute left-0 top-1/2 h-px w-2 -translate-y-1/2 bg-amber-soft/90" />
          <span className="absolute right-0 top-1/2 h-px w-2 -translate-y-1/2 bg-amber-soft/90" />
        </div>
      )}
      {shotKey > 0 && (
        <div key={shotKey} className="pointer-events-none absolute inset-0">
          <div className="absolute inset-x-0 top-0 h-1/2 origin-top animate-curtain bg-night" />
          <div className="absolute inset-x-0 bottom-0 h-1/2 origin-bottom animate-curtain bg-night" />
          <div className="absolute inset-0 animate-flash bg-paper" />
        </div>
      )}
      {children}
    </div>
  );
}
