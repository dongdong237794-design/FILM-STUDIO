import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { ChevronLeft, Camera } from "lucide-react";
import type { PhotoRecord } from "../types";
import { presetInfo } from "../film/selection";
import { formatBytes, thaiDate, useObjectURL } from "../lib/util";
import { storageEstimate } from "../storage/db";
import { screenVars, type BodySkin } from "../film/skins";

function Thumb({ photo, onOpen }: { photo: PhotoRecord; onOpen: () => void }) {
  const url = useObjectURL(photo.thumb);
  return (
    <button type="button" onClick={onOpen} className="group flex min-w-0 flex-col gap-1 text-left" data-testid="gallery-thumb" aria-label={`ภาพที่ ${photo.frameNo} ${presetInfo(photo.settings).name}`}>
      <span className="relative block aspect-square w-full overflow-hidden rounded-[3px] bg-espresso">
        {url && <img src={url} alt="" loading="lazy" className="h-full w-full object-cover transition duration-300 group-hover:scale-[1.03]" />}
      </span>
      <span className="flex items-baseline justify-between font-mono text-[9.5px] leading-none">
        <span className="text-amber">▸{photo.frameNo}A</span>
        <span className="truncate pl-1 text-sand">{presetInfo(photo.settings).name}</span>
      </span>
    </button>
  );
}

interface Props {
  skin: BodySkin;
  photos: PhotoRecord[];
  onOpen: (index: number) => void;
  onBack: () => void;
}

export function Gallery({ skin, photos, onOpen, onBack }: Props) {
  const [usage, setUsage] = useState<string | null>(null);
  useEffect(() => {
    storageEstimate().then((e) => e && setUsage(formatBytes(e.usage)));
  }, [photos.length]);

  const rolls = useMemo(() => {
    const groups: { id: string; items: { p: PhotoRecord; i: number }[] }[] = [];
    photos.forEach((p, i) => {
      const g = groups.find((x) => x.id === p.rollId);
      if (g) g.items.push({ p, i });
      else groups.push({ id: p.rollId, items: [{ p, i }] });
    });
    return groups;
  }, [photos]);

  return (
    <div className="sk-dark mx-auto flex h-full w-full max-w-[960px] flex-col bg-night text-cream" style={screenVars(skin) as CSSProperties} data-skin={skin.id} data-testid="gallery">
      <header className="sk-top flex items-center gap-2 px-[max(12px,env(safe-area-inset-left))] pb-2.5 pt-[calc(10px+env(safe-area-inset-top))]">
        <button type="button" onClick={onBack} className="flex h-10 w-10 items-center justify-center rounded-full hover:bg-black/10" aria-label="กลับไปที่กล้อง" data-testid="gallery-back">
          <ChevronLeft size={22} />
        </button>
        <div className="min-w-0 flex-1">
          <h1 className="sk-wordmark truncate" style={{ letterSpacing: `${Math.min(skin.tracking, 0.3)}em` }}>
            CONTACT SHEET
          </h1>
          <p className="engraved mt-1 truncate text-[8.5px] opacity-70">
            {skin.wordmark} · {photos.length} เฟรม{usage ? ` · ${usage}` : ""} · เก็บในเครื่องนี้เท่านั้น
          </p>
        </div>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto px-[max(16px,env(safe-area-inset-left))] pb-[calc(24px+env(safe-area-inset-bottom))]">
        {photos.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-3 text-center">
            <Camera size={36} strokeWidth={1.25} className="text-sand" />
            <p className="thai text-sm text-sand">ม้วนนี้ยังว่าง กลับไปที่กล้องแล้วกดชัตเตอร์เพื่อถ่ายเฟรมแรก</p>
            <button type="button" onClick={onBack} className="thai rounded-full bg-amber px-4 py-2 text-sm font-semibold text-night">
              ไปที่กล้อง
            </button>
          </div>
        ) : (
          rolls.map((r, ri) => {
            const first = r.items[r.items.length - 1].p;
            return (
              <section key={r.id} className="mb-6">
                <div className="mb-2 flex items-baseline justify-between gap-2 border-b border-paper/10 pb-1.5">
                  <h2 className="font-mono text-[11px] font-semibold tracking-wider text-amber">ROLL {String(rolls.length - ri).padStart(2, "0")}</h2>
                  <span className="thai truncate text-[11px] text-sand">
                    {thaiDate(first.createdAt)} · {r.items.length} เฟรม
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-x-2 gap-y-3 sm:grid-cols-4 md:grid-cols-6">
                  {r.items.map(({ p, i }) => (
                    <Thumb key={p.id} photo={p} onOpen={() => onOpen(i)} />
                  ))}
                </div>
              </section>
            );
          })
        )}
      </div>
    </div>
  );
}
