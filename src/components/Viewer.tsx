import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import { ChevronLeft, ChevronRight, Download, Pencil, Share2, Trash2, X } from "lucide-react";
import type { PhotoRecord } from "../types";
import { presetInfo } from "../film/selection";
import { canShareFiles, downloadBlob, errText, isNativeApp, fileName, formatBytes, formatEV, shareBlob, thaiDate, useObjectURL } from "../lib/util";
import { Confirm } from "./ui";
import { screenVars, skinFor } from "../film/skins";
import { ssLabel } from "../camera/manual";

function Slide({ photo, near }: { photo: PhotoRecord; near: boolean }) {
  const full = useObjectURL(near ? photo.processed : null);
  const thumb = useObjectURL(photo.thumb);
  return (
    <div className="flex h-full w-full shrink-0 snap-center items-center justify-center px-3">
      {(full || thumb) && (
        <img
          src={full ?? thumb ?? undefined}
          alt={`ภาพที่ ${photo.frameNo}`}
          className="max-h-full max-w-full object-contain shadow-[0_10px_40px_rgba(0,0,0,.5)]"
          draggable={false}
          data-testid={near ? "viewer-image" : undefined}
        />
      )}
    </div>
  );
}

interface Props {
  photos: PhotoRecord[];
  index: number;
  onIndex: (i: number) => void;
  onClose: () => void;
  onEdit: (p: PhotoRecord) => void;
  onDelete: (p: PhotoRecord) => Promise<void>;
  notify: (msg: string) => void;
}

export function Viewer({ photos, index, onIndex, onClose, onEdit, onDelete, notify }: Props) {
  const scroller = useRef<HTMLDivElement>(null);
  const [confirm, setConfirm] = useState(false);
  const photo = photos[index];
  const canShare = useRef(canShareFiles()).current;
  const nativeApp = useRef(isNativeApp()).current;

  // Keep scroll position in sync with index.
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const target = index * el.clientWidth;
    if (Math.abs(el.scrollLeft - target) > 2) el.scrollTo({ left: target, behavior: "instant" as ScrollBehavior });
  }, [index, photos.length]);

  const onScroll = () => {
    const el = scroller.current;
    if (!el) return;
    const i = Math.round(el.scrollLeft / el.clientWidth);
    if (i !== index && i >= 0 && i < photos.length) onIndex(i);
  };

  const go = useCallback(
    (d: number) => {
      const i = Math.min(photos.length - 1, Math.max(0, index + d));
      scroller.current?.scrollTo({ left: i * scroller.current.clientWidth, behavior: "smooth" });
      onIndex(i);
    },
    [index, photos.length, onIndex],
  );

  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (confirm) return;
      if (e.key === "ArrowLeft") go(-1);
      else if (e.key === "ArrowRight") go(1);
      else if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [go, onClose, confirm]);

  if (!photo) return null;
  const preset = presetInfo(photo.settings);
  const skin = skinFor(preset.maker);
  const shot = photo.settings.shot;
  const dash = "—";
  const cells: { k: string; v: string; on?: boolean; wide?: boolean }[] = [
    { k: "FILM", v: preset.name, wide: true },
    { k: "MODE", v: shot?.mode ?? dash },
    { k: "SS", v: shot?.ss ? ssLabel(shot.ss) : shot ? "AUTO" : dash },
    { k: "ISO", v: shot?.iso ? String(shot.iso) : shot ? "AUTO" : dash },
    { k: "EV", v: formatEV(photo.settings.exposure), on: Math.abs(photo.settings.exposure) > 0.04 },
    { k: "WB", v: shot ? (shot.wb ? `${shot.wb}K` : "AUTO") : dash },
    { k: "FLASH", v: shot ? (shot.flash ? "ON" : "OFF") : dash, on: !!shot?.flash },
  ];


  const download = async () => {
    try {
      const r = await downloadBlob(photo.processed, fileName(photo));
      notify(r.where === "gallery" ? `บันทึกแล้ว · ${r.path ?? "Pictures/Film Studio"} (เปิดแอปแกลเลอรี > อัลบั้ม Film Studio)` : "กำลังดาวน์โหลดภาพที่ล้างฟิล์มแล้ว");
    } catch (e) {
      const m = errText(e);
      notify(m === "android-too-old" ? "Android รุ่นนี้เก่าเกินไปสำหรับบันทึกอัตโนมัติ ใช้ปุ่มส่งต่อแทน" : m === "storage-denied" ? "ไม่ได้รับอนุญาตให้บันทึกรูป ลองใหม่แล้วกดอนุญาต หรือใช้ปุ่มส่งต่อ" : `บันทึกไม่สำเร็จ: ${m} · ลองปุ่มส่งต่อ`);
    }
  };
  const share = async () => {
    try {
      const r = await shareBlob(photo.processed, fileName(photo));
      if (r === "unsupported") void download();
    } catch (e) {
      notify(`ส่งต่อไม่สำเร็จ: ${errText(e)}`);
    }
  };

  const btn = "flex flex-col items-center gap-1 rounded-lg px-3 py-1.5 text-cream hover:bg-paper/10";

  return (
    <div className="sk-dark fixed inset-0 z-30 flex flex-col bg-night text-cream" style={screenVars(skin) as CSSProperties} data-skin={skin.id} role="dialog" aria-label="ดูภาพเต็มจอ" data-testid="viewer">
      <header className="sk-top flex items-center gap-2 px-[max(8px,env(safe-area-inset-left))] pb-2 pt-[calc(8px+env(safe-area-inset-top))]">
        <button type="button" onClick={onClose} className="flex h-10 w-10 items-center justify-center rounded-full hover:bg-black/10" aria-label="ปิด" data-testid="viewer-close">
          <X size={22} />
        </button>
        <div className="min-w-0 flex-1 text-center">
          <div className="sk-wordmark truncate" style={{ letterSpacing: `${Math.min(skin.tracking, 0.3)}em` }}>
            {skin.wordmark}
          </div>
          <div className="engraved mt-1 truncate text-[8.5px] opacity-70" data-testid="viewer-film">
            ▸{photo.frameNo}A · {preset.maker} {preset.name}
          </div>
        </div>
        <div className="sk-lcd flex h-9 min-w-[56px] items-center justify-center rounded-md px-2 font-mono text-[12px] text-amber-soft" data-testid="viewer-counter">
          {index + 1}/{photos.length}
        </div>
      </header>

      <div className="relative min-h-0 flex-1">
        <div ref={scroller} onScroll={onScroll} className="no-scrollbar flex h-full snap-x snap-mandatory overflow-x-auto overflow-y-hidden">
          {photos.map((p, i) => (
            <Slide key={p.id} photo={p} near={Math.abs(i - index) <= 1} />
          ))}
        </div>
        {index > 0 && (
          <button type="button" onClick={() => go(-1)} className="absolute left-2 top-1/2 hidden h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full bg-night/60 hover:bg-night sm:flex" aria-label="ภาพก่อนหน้า">
            <ChevronLeft size={22} />
          </button>
        )}
        {index < photos.length - 1 && (
          <button type="button" onClick={() => go(1)} className="absolute right-2 top-1/2 hidden h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full bg-night/60 hover:bg-night sm:flex" aria-label="ภาพถัดไป">
            <ChevronRight size={22} />
          </button>
        )}
      </div>

      {/* Data back: how the frame was made, like the back of a film camera */}
      <section className="sk-plate px-[max(12px,env(safe-area-inset-left))] pb-1 pt-2.5" aria-label="ข้อมูลเฟรม" data-testid="data-back">
        <div className="mx-auto grid max-w-[560px] grid-cols-4 gap-1.5">
          {cells.map((c) => (
            <div key={c.k} className={`sk-cell ${c.wide ? "col-span-2" : ""}`} data-on={c.on ? "true" : undefined} data-testid={`db-${c.k.toLowerCase().replace(/\s/g, "-")}`}>
              <span className="k engraved">{c.k}</span>
              <span className="v">{c.v}</span>
            </div>
          ))}
        </div>
        <p className="thai mx-auto mt-1.5 max-w-[560px] truncate text-center text-[10.5px] text-sand" data-testid="viewer-meta">
          {thaiDate(photo.settings.takenAt, true)} · {photo.width}×{photo.height} px · {formatBytes(photo.processed.size)}{shot?.lens ? ` · เลนส์ ${shot.lens}` : ""}
        </p>
      </section>

      <footer className="sk-plate flex items-center justify-around px-4 pb-[calc(10px+env(safe-area-inset-bottom))] pt-1.5" style={{ boxShadow: "inset 0 1px 0 var(--sk-line)" }}>
        <button type="button" className={btn} onClick={() => onEdit(photo)} data-testid="viewer-edit">
          <Pencil size={20} strokeWidth={1.75} />
          <span className="thai text-[11px]">ห้องมืด</span>
        </button>
        <button type="button" className={btn} onClick={download} data-testid="viewer-download">
          <Download size={20} strokeWidth={1.75} />
          <span className="thai text-[11px]" data-testid="save-label">{nativeApp ? "บันทึกลงแกลเลอรี" : "บันทึกไฟล์"}</span>
        </button>
        {canShare && (
          <button type="button" className={btn} onClick={share} data-testid="viewer-share">
            <Share2 size={20} strokeWidth={1.75} />
            <span className="thai text-[11px]" data-testid="share-label">ส่งต่อ</span>
          </button>
        )}
        <button type="button" className={btn} onClick={() => setConfirm(true)} data-testid="viewer-delete">
          <Trash2 size={20} strokeWidth={1.75} />
          <span className="thai text-[11px]">ทิ้งเฟรม</span>
        </button>
      </footer>

      <Confirm
        open={confirm}
        title="ลบภาพนี้?"
        body="ภาพจะถูกลบออกจากเครื่องนี้ถาวร กู้คืนไม่ได้"
        confirmLabel="ลบภาพ"
        onCancel={() => setConfirm(false)}
        onConfirm={async () => {
          setConfirm(false);
          await onDelete(photo);
        }}
      />
    </div>
  );
}
