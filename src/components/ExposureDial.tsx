import { useRef, type KeyboardEvent, type PointerEvent as RPointerEvent, type ReactNode } from "react";
import { formatEV } from "../lib/util";
import { haptic, playTick } from "../camera/shutterSound";

interface Props {
  value: number;
  onChange: (ev: number) => void;
  sound: boolean;
  hardware: boolean;
}

const STEP = 1 / 3;
const MIN = -2;
const MAX = 2;
const PX = 20; // pixels per third-stop

/** Exposure compensation dial, read like the engraved scale on a top plate. */
export function ExposureDial({ value, onChange, sound, hardware }: Props) {
  const drag = useRef<{ x: number; v: number } | null>(null);
  const last = useRef(value);

  const set = (v: number) => {
    const snapped = Math.round(Math.min(MAX, Math.max(MIN, v)) / STEP) * STEP;
    const clean = Math.round(snapped * 1000) / 1000;
    if (clean !== last.current) {
      last.current = clean;
      if (sound) playTick();
      haptic(6);
      onChange(clean);
    }
  };

  const down = (e: RPointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { x: e.clientX, v: value };
    last.current = value;
  };
  const move = (e: RPointerEvent<HTMLDivElement>) => {
    if (!drag.current) return;
    const dx = e.clientX - drag.current.x;
    set(drag.current.v - (dx / PX) * STEP);
  };
  const up = () => (drag.current = null);
  const key = (e: KeyboardEvent) => {
    if (e.key === "ArrowRight" || e.key === "ArrowUp") set(value + STEP);
    else if (e.key === "ArrowLeft" || e.key === "ArrowDown") set(value - STEP);
    else if (e.key === "0" || e.key === "Home") set(0);
    else return;
    e.preventDefault();
  };

  const ticks: ReactNode[] = [];
  for (let i = -6; i <= 6; i++) {
    const ev = i * STEP;
    const major = i % 3 === 0;
    ticks.push(
      <div key={i} className="absolute top-0 flex -translate-x-1/2 flex-col items-center" style={{ left: `calc(50% + ${(ev - value) / STEP * PX}px)` }}>
        <span className={`w-px ${major ? "h-3 bg-espresso" : "h-1.5 bg-umber"}`} />
        {major && (
          <span className="mt-0.5 font-mono text-[10px] leading-none text-brown tabular-nums">
            {i === 0 ? "0" : i > 0 ? `+${i / 3}` : `−${-i / 3}`}
          </span>
        )}
      </div>,
    );
  }

  return (
    <div className="flex items-center gap-3">
      <div className="w-12 shrink-0 text-left">
        <div className="engraved text-[9px] leading-none text-umber">EV</div>
        <div className="mt-0.5 font-mono text-sm font-semibold leading-none tabular-nums text-espresso" data-testid="ev-value">
          {formatEV(value)}
        </div>
      </div>
      <div
        role="slider"
        tabIndex={0}
        aria-label="ชดเชยแสง (Exposure)"
        aria-valuemin={MIN}
        aria-valuemax={MAX}
        aria-valuenow={Math.round(value * 100) / 100}
        aria-valuetext={`${formatEV(value)} EV`}
        className="relative h-8 flex-1 cursor-ew-resize touch-none overflow-hidden"
        style={{ maskImage: "linear-gradient(90deg, transparent, #000 18%, #000 82%, transparent)", WebkitMaskImage: "linear-gradient(90deg, transparent, #000 18%, #000 82%, transparent)" }}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
        onDoubleClick={() => set(0)}
        onKeyDown={key}
        data-testid="ev-dial"
      >
        {ticks}
        <span className="absolute left-1/2 top-0 h-4 w-0.5 -translate-x-1/2 rounded-full bg-amber" />
      </div>
      <div className="w-12 shrink-0 text-right engraved text-[8px] leading-tight text-umber">{hardware ? "SENSOR" : "FILM"}</div>
    </div>
  );
}
