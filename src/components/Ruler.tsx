import { useRef, type KeyboardEvent, type PointerEvent as RPointerEvent, type ReactNode } from "react";
import { haptic, playTick } from "../camera/shutterSound";

interface Props {
  /** Number of steps on the ladder. */
  count: number;
  index: number;
  onIndex: (i: number) => void;
  /** Label printed under a major tick; return "" for none. */
  labelAt: (i: number) => string;
  /** Which steps get a tall tick. */
  isMajor: (i: number) => boolean;
  enabled: boolean;
  sound: boolean;
  ariaLabel: string;
  valueText: string;
  testId?: string;
  param: string;
  /** Double-tap / Home jumps here. */
  homeIndex?: number;
}

const PX = 20; // pixels per step

/** Engraved scale you drag sideways: the same ruler edits SS, EV, ISO, WB or focus. */
export function Ruler({ count, index, onIndex, labelAt, isMajor, enabled, sound, ariaLabel, valueText, testId = "ruler", param, homeIndex }: Props) {
  const drag = useRef<{ x: number; i: number } | null>(null);
  const last = useRef(index);

  const set = (i: number) => {
    const c = Math.min(count - 1, Math.max(0, Math.round(i)));
    if (c !== last.current) {
      last.current = c;
      if (sound) playTick();
      haptic(6);
      onIndex(c);
    }
  };
  const down = (e: RPointerEvent<HTMLDivElement>) => {
    if (!enabled) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { x: e.clientX, i: index };
    last.current = index;
  };
  const move = (e: RPointerEvent<HTMLDivElement>) => {
    if (!drag.current) return;
    set(drag.current.i - (e.clientX - drag.current.x) / PX);
  };
  const up = () => (drag.current = null);
  const key = (e: KeyboardEvent) => {
    if (!enabled) return;
    if (e.key === "ArrowRight" || e.key === "ArrowUp") set(index + 1);
    else if (e.key === "ArrowLeft" || e.key === "ArrowDown") set(index - 1);
    else if ((e.key === "0" || e.key === "Home") && homeIndex !== undefined) set(homeIndex);
    else return;
    e.preventDefault();
  };

  const ticks: ReactNode[] = [];
  for (let i = Math.max(0, index - 9); i <= Math.min(count - 1, index + 9); i++) {
    const major = isMajor(i);
    const label = major ? labelAt(i) : "";
    ticks.push(
      <div key={i} className="absolute top-0 flex -translate-x-1/2 flex-col items-center" style={{ left: `calc(50% + ${(i - index) * PX}px)` }}>
        <span className={`w-px ${major ? "h-3 bg-[var(--sk-ink)]" : "h-1.5 bg-[var(--sk-dim)]"}`} />
        {label && <span className="sk-dim mt-0.5 whitespace-nowrap font-mono text-[10px] leading-none tabular-nums">{label}</span>}
      </div>,
    );
  }

  return (
    <div
      role="slider"
      tabIndex={enabled ? 0 : -1}
      aria-label={ariaLabel}
      aria-disabled={!enabled}
      aria-valuemin={0}
      aria-valuemax={Math.max(0, count - 1)}
      aria-valuenow={index}
      aria-valuetext={valueText}
      className={`relative h-8 w-full touch-none overflow-hidden ${enabled ? "cursor-ew-resize" : "opacity-35"}`}
      style={{ maskImage: "linear-gradient(90deg, transparent, #000 18%, #000 82%, transparent)", WebkitMaskImage: "linear-gradient(90deg, transparent, #000 18%, #000 82%, transparent)" }}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={up}
      onDoubleClick={() => enabled && homeIndex !== undefined && set(homeIndex)}
      onKeyDown={key}
      data-testid={testId}
      data-param={param}
      data-enabled={enabled ? "1" : "0"}
    >
      {ticks}
      <span className="absolute left-1/2 top-0 h-4 w-0.5 -translate-x-1/2 rounded-full bg-[var(--sk-accent)]" />
    </div>
  );
}
