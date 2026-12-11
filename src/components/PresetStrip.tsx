import { useEffect, useRef } from "react";
import { Plus } from "lucide-react";
import { PRESETS } from "../film/presets";
import type { SavedLook } from "../types";
import { useLooks } from "../lib/looks";
import { useObjectURL } from "../lib/util";

interface Props {
  value: string;
  onChange: (id: string) => void;
  tone?: "light" | "dark";
}

function LookTile({ look, active, dark, onPick }: { look: SavedLook; active: boolean; dark: boolean; onPick: () => void }) {
  const url = useObjectURL(look.thumb);
  return (
    <button
      type="button"
      role="radio"
      aria-checked={active}
      data-preset={"look:" + look.id}
      onClick={onPick}
      className={`group flex w-[74px] shrink-0 snap-center flex-col items-center gap-1 rounded-md pb-1 pt-1.5 transition ${active ? (dark ? "bg-paper/10" : "bg-paper/80 shadow-sm") : ""}`}
    >
      <span
        className={`relative flex h-11 w-9 items-center justify-center overflow-hidden rounded-[5px] bg-beige transition-transform ${active ? "-translate-y-0.5" : "opacity-90 group-hover:opacity-100"}`}
        style={{ boxShadow: active ? "0 0 0 1.5px var(--color-amber), 0 3px 6px rgba(43,29,20,.35)" : "0 1px 3px rgba(43,29,20,.3)" }}
      >
        {url && <img src={url} alt="" className="absolute inset-0 h-full w-full object-cover" />}
        <span className="absolute inset-x-0 bottom-0 h-1.5 bg-amber" />
      </span>
      <span className={`text-center text-[10px] leading-[1.15] ${dark ? "text-cream" : "text-espresso"}`}>
        <span className={`block engraved text-[7.5px] ${dark ? "text-sand" : "text-umber"}`}>My Look</span>
        <span className={`block max-w-[70px] truncate font-semibold [font-stretch:88%] ${active ? (dark ? "text-amber-soft" : "text-espresso") : ""}`}>{look.name}</span>
      </span>
    </button>
  );
}

/** Film picker: a row of 35mm canisters, then the looks imported from the user's own photos. */
export function PresetStrip({ value, onChange, tone = "light" }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const { looks, openLooks } = useLooks();

  useEffect(() => {
    const el = ref.current?.querySelector<HTMLElement>(`[data-preset="${value}"]`);
    el?.scrollIntoView({ inline: "center", block: "nearest", behavior: "smooth" });
  }, [value]);

  const dark = tone === "dark";
  return (
    <div
      ref={ref}
      className="no-scrollbar flex snap-x snap-mandatory gap-2.5 overflow-x-auto px-[max(16px,env(safe-area-inset-left))] py-1"
      role="radiogroup"
      aria-label="เลือกฟิล์ม"
      data-testid="preset-strip"
    >
      {PRESETS.map((p) => {
        const active = p.id === value;
        return (
          <button
            key={p.id}
            type="button"
            role="radio"
            aria-checked={active}
            data-preset={p.id}
            onClick={() => onChange(p.id)}
            className={`group flex w-[74px] shrink-0 snap-center flex-col items-center gap-1 rounded-md pb-1 pt-1.5 transition ${
              active ? (dark ? "bg-paper/10" : "bg-paper/80 shadow-sm") : ""
            }`}
          >
            <span
              className={`relative flex h-11 w-9 items-center justify-center overflow-hidden rounded-[5px] transition-transform ${
                active ? "-translate-y-0.5" : "opacity-85 group-hover:opacity-100"
              }`}
              style={{
                background: `linear-gradient(90deg, rgba(0,0,0,.28), rgba(255,255,255,.22) 35%, rgba(0,0,0,.08) 60%, rgba(0,0,0,.3)), ${p.canister.body}`,
                boxShadow: active ? "0 0 0 1.5px var(--color-amber), 0 3px 6px rgba(43,29,20,.35)" : "0 1px 3px rgba(43,29,20,.3)",
              }}
            >
              <span className="absolute inset-x-0 top-0 h-1.5 bg-gradient-to-b from-black/35 to-black/10" />
              <span className="absolute inset-x-0 bottom-0 h-1.5 bg-gradient-to-t from-black/35 to-black/10" />
              <span className="absolute inset-x-0 top-[38%] h-2.5" style={{ background: p.canister.band }} />
              <span
                className="relative mt-4 font-mono text-[8px] font-semibold leading-none"
                style={{ color: p.canister.text }}
              >
                {p.iso ?? "—"}
              </span>
            </span>
            <span className={`text-center text-[10px] leading-[1.15] ${dark ? "text-cream" : "text-espresso"}`}>
              <span className={`block engraved text-[7.5px] ${dark ? "text-sand" : "text-umber"}`}>{p.maker}</span>
              <span className={`block font-semibold [font-stretch:88%] ${active ? (dark ? "text-amber-soft" : "text-espresso") : ""}`}>
                {p.name}
              </span>
            </span>
          </button>
        );
      })}
      {looks.map((l) => (
        <LookTile key={l.id} look={l} dark={dark} active={value === "look:" + l.id} onPick={() => onChange("look:" + l.id)} />
      ))}
      <button
        type="button"
        onClick={() => openLooks(onChange)}
        className="group flex w-[74px] shrink-0 snap-center flex-col items-center gap-1 rounded-md pb-1 pt-1.5"
        data-testid="open-looks"
        aria-label="นำเข้าโทนจากรูปอ้างอิง"
      >
        <span className={`flex h-11 w-9 items-center justify-center rounded-[5px] border border-dashed ${dark ? "border-sand text-sand" : "border-umber text-umber"} group-hover:border-amber group-hover:text-amber`}>
          <Plus size={18} />
        </span>
        <span className={`text-center text-[10px] leading-[1.15] ${dark ? "text-cream" : "text-espresso"}`}>
          <span className={`block engraved text-[7.5px] ${dark ? "text-sand" : "text-umber"}`}>My Look</span>
          <span className="thai block font-semibold">นำเข้าโทน</span>
        </span>
      </button>
    </div>
  );
}
