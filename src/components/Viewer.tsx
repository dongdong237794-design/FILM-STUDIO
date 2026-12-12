import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Download, Pencil, Share2, Trash2, X } from "lucide-react";
import type { PhotoRecord } from "../types";
import { presetInfo } from "../film/selection";
import { canShareFiles, downloadBlob, fileName, formatBytes, formatEV, shareBlob, thaiDate, useObjectURL } from "../lib/util";
import { Confirm } from "./ui";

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

  const download = async () => {
    try {
      await downloadBlob(photo.processed, fileName(photo));
      notify("กำลังดาวน์โหลดภาพที่ผ่านการล้างฟิล์มแล้ว");
    } catch {
      notify("ไม่ได้บันทึกไฟล์ (ถูกยกเลิก)");
    }
  };
  const share = async () => {
    const r = await shareBlob(photo.processed, fileName(photo));
    if (r === "unsupported") download();
  };

  const btn = "flex flex-col items-center gap-1 rounded-lg px-3 py-1.5 text-cream hover:bg-paper/10";

  return (
    <div className="fixed inset-0 z-30 flex flex-col bg-night text-cream" role="dialog" aria-label="ดูภาพเต็มจอ" data-testid="viewer">
      <header className="flex items-center gap-2 px-[max(8px,env(safe-area-inset-left))] pb-2 pt-[calc(8px+env(safe-area-inset-top))]">
        <button type="button" onClick={onClose} className="flex h-10 w-10 items-center justify-center rounded-full hover:bg-paper/10" aria-label="ปิด" data-testid="viewer-close">
          <X size={22} />
        </button>
        <div className="min-w-0 flex-1 text-center">
          <div className="font-mono text-xs font-semibold text-amber-soft">
            ▸{photo.frameNo}A · {preset.maker} {preset.name}
          </div>
          <div className="thai truncate text-[11px] text-sand">
            {thaiDate(photo.settings.takenAt, true)} · {photo.width}×{photo.height} · {formatBytes(photo.processed.size)} · EV {formatEV(photo.settings.exposure)}
          </div>
        </div>
        <div className="w-10 text-right font-mono text-[11px] text-sand">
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

      <footer className="flex items-center justify-around px-4 pb-[calc(10px+env(safe-area-inset-bottom))] pt-2">
        <button type="button" className={btn} onClick={() => onEdit(photo)} data-testid="viewer-edit">
          <Pencil size={20} strokeWidth={1.75} />
          <span className="thai text-[11px]">แก้ไข</span>
        </button>
        <button type="button" className={btn} onClick={download} data-testid="viewer-download">
          <Download size={20} strokeWidth={1.75} />
          <span className="thai text-[11px]">ดาวน์โหลด</span>
        </button>
        {canShare && (
          <button type="button" className={btn} onClick={share}>
            <Share2 size={20} strokeWidth={1.75} />
            <span className="thai text-[11px]">แชร์ / บันทึกลงรูปภาพ</span>
          </button>
        )}
        <button type="button" className={btn} onClick={() => setConfirm(true)} data-testid="viewer-delete">
          <Trash2 size={20} strokeWidth={1.75} />
          <span className="thai text-[11px]">ลบ</span>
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
