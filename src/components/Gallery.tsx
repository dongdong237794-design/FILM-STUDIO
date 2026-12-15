import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { ChevronLeft, Camera, Check, Download, Share2, Trash2, X } from "lucide-react";
import type { PhotoRecord } from "../types";
import { presetInfo } from "../film/selection";
import { canShareFiles, downloadBlobs, errText, fileName, formatBytes, saveErrorText, shareBlobs, thaiDate, useObjectURL } from "../lib/util";
import { storageEstimate } from "../storage/db";
import { screenVars, type BodySkin } from "../film/skins";
import { Confirm } from "./ui";

function Thumb({
  photo,
  selecting,
  selected,
  onOpen,
  onToggle,
  onHold,
}: {
  photo: PhotoRecord;
  selecting: boolean;
  selected: boolean;
  onOpen: () => void;
  onToggle: () => void;
  onHold: () => void;
}) {
  const url = useObjectURL(photo.thumb);
  const timer = useRef<number | null>(null);
  const held = useRef(false);
  const clear = () => {
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = null;
  };
  return (
    <button
      type="button"
      onClick={() => {
        if (held.current) {
          held.current = false;
          return;
        }
        if (selecting) onToggle();
        else onOpen();
      }}
      onPointerDown={() => {
        held.current = false;
        clear();
        if (!selecting) {
          timer.current = window.setTimeout(() => {
            held.current = true;
            onHold();
          }, 480);
        }
      }}
      onPointerUp={clear}
      onPointerLeave={clear}
      onPointerCancel={clear}
      onContextMenu={(e) => e.preventDefault()}
      className="group flex min-w-0 select-none flex-col gap-1 text-left [-webkit-touch-callout:none]"
      data-testid="gallery-thumb"
      aria-pressed={selecting ? selected : undefined}
      aria-label={`ภาพที่ ${photo.frameNo} ${presetInfo(photo.settings).name}`}
    >
      <span className={`relative block aspect-square w-full overflow-hidden rounded-[3px] bg-espresso transition ${selected ? "ring-2 ring-amber ring-offset-2 ring-offset-night" : ""}`}>
        {url && <img src={url} alt="" loading="lazy" draggable={false} className={`h-full w-full object-cover transition duration-300 group-hover:scale-[1.03] ${selected ? "opacity-70" : ""}`} />}
        {selecting && (
          <span
            className={`absolute left-1.5 top-1.5 flex h-5 w-5 items-center justify-center rounded-full border-2 ${selected ? "border-amber bg-amber text-night" : "border-white/80 bg-black/30 text-transparent"}`}
            data-testid={selected ? "thumb-checked" : "thumb-unchecked"}
          >
            <Check size={13} strokeWidth={3} />
          </span>
        )}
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
  onDeleteMany: (list: PhotoRecord[]) => Promise<boolean>;
  notify: (msg: string) => void;
}

export function Gallery({ skin, photos, onOpen, onBack, onDeleteMany, notify }: Props) {
  const [usage, setUsage] = useState<string | null>(null);
  const [selecting, setSelecting] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(() => new Set());
  const [busy, setBusy] = useState(false);
  const [askDelete, setAskDelete] = useState(false);
  const canShare = useRef(canShareFiles()).current;

  const chosen = useMemo(() => photos.filter((p) => picked.has(p.id)), [photos, picked]);
  const stopSelecting = () => {
    setSelecting(false);
    setPicked(new Set());
  };
  const toggle = (id: string) =>
    setPicked((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  const hold = (id: string) => {
    setSelecting(true);
    setPicked(new Set([id]));
  };
  const allPicked = photos.length > 0 && chosen.length === photos.length;
  const pickMany = (ids: string[], on: boolean) =>
    setPicked((s) => {
      const n = new Set(s);
      ids.forEach((id) => (on ? n.add(id) : n.delete(id)));
      return n;
    });

  // Photos can disappear while selecting (deleted from the viewer): forget ids that no longer exist.
  useEffect(() => {
    setPicked((s) => {
      const alive = new Set(photos.map((p) => p.id));
      const n = new Set([...s].filter((id) => alive.has(id)));
      return n.size === s.size ? s : n;
    });
  }, [photos]);

  const named = (list: PhotoRecord[]) => list.map((p) => ({ blob: p.processed, name: fileName(p) }));

  const doDownload = async () => {
    if (!chosen.length || busy) return;
    setBusy(true);
    notify("กำลังดาวน์โหลด");
    try {
      await downloadBlobs(named(chosen), (done, total) => {
        if (total > 1 && done < total) notify(`กำลังดาวน์โหลด ${done}/${total}`);
      });
      notify("ดาวน์โหลดเสร็จแล้ว");
      stopSelecting();
    } catch (e) {
      notify(saveErrorText(e));
    } finally {
      setBusy(false);
    }
  };
  const doShare = async () => {
    if (!chosen.length || busy) return;
    setBusy(true);
    try {
      const r = await shareBlobs(named(chosen));
      if (r === "unsupported") notify("เครื่องนี้แชร์ไม่ได้ ใช้ปุ่มดาวน์โหลดแทน");
      else if (r === "shared") stopSelecting();
    } catch (e) {
      notify(`ส่งต่อไม่สำเร็จ: ${errText(e)}`);
    } finally {
      setBusy(false);
    }
  };
  const doDelete = async () => {
    setAskDelete(false);
    if (!chosen.length || busy) return;
    setBusy(true);
    try {
      if (await onDeleteMany(chosen)) stopSelecting();
    } finally {
      setBusy(false);
    }
  };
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
        {selecting ? (
          <button type="button" onClick={stopSelecting} className="flex h-10 w-10 items-center justify-center rounded-full hover:bg-black/10" aria-label="ยกเลิกการเลือก" data-testid="select-cancel">
            <X size={22} />
          </button>
        ) : (
          <button type="button" onClick={onBack} className="flex h-10 w-10 items-center justify-center rounded-full hover:bg-black/10" aria-label="กลับไปที่กล้อง" data-testid="gallery-back">
            <ChevronLeft size={22} />
          </button>
        )}
        <div className="min-w-0 flex-1">
          {selecting ? (
            <>
              <h1 className="thai truncate text-[15px] font-semibold" data-testid="select-count">
                เลือกแล้ว {chosen.length} รูป
              </h1>
              <p className="engraved mt-1 truncate text-[8.5px] opacity-70">แตะรูปเพื่อเลือก/ยกเลิก</p>
            </>
          ) : (
            <>
              <h1 className="sk-wordmark truncate" style={{ letterSpacing: `${Math.min(skin.tracking, 0.3)}em` }}>
                CONTACT SHEET
              </h1>
              <p className="engraved mt-1 truncate text-[8.5px] opacity-70">
                {skin.wordmark} · {photos.length} เฟรม{usage ? ` · ${usage}` : ""} · เก็บในเครื่องนี้เท่านั้น
              </p>
            </>
          )}
        </div>
        {photos.length > 0 &&
          (selecting ? (
            <button type="button" onClick={() => pickMany(photos.map((p) => p.id), !allPicked)} className="thai rounded-full px-3 py-1.5 text-[13px] font-medium hover:bg-black/10" data-testid="select-all">
              {allPicked ? "ไม่เลือกเลย" : "เลือกทั้งหมด"}
            </button>
          ) : (
            <button type="button" onClick={() => setSelecting(true)} className="thai rounded-full px-3 py-1.5 text-[13px] font-medium hover:bg-black/10" data-testid="select-start">
              เลือก
            </button>
          ))}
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
                  <span className="thai flex min-w-0 items-center gap-2 text-[11px] text-sand">
                    <span className="truncate">
                      {thaiDate(first.createdAt)} · {r.items.length} เฟรม
                    </span>
                    {selecting && (
                      <button
                        type="button"
                        className="shrink-0 rounded-full border border-paper/25 px-2 py-0.5 text-[10.5px] text-cream hover:bg-paper/10"
                        onClick={() => {
                          const ids = r.items.map((x) => x.p.id);
                          pickMany(ids, !ids.every((id) => picked.has(id)));
                        }}
                        data-testid="select-roll"
                      >
                        {r.items.every((x) => picked.has(x.p.id)) ? "ไม่เลือกม้วนนี้" : "เลือกทั้งม้วน"}
                      </button>
                    )}
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-x-2 gap-y-3 sm:grid-cols-4 md:grid-cols-6">
                  {r.items.map(({ p, i }) => (
                    <Thumb key={p.id} photo={p} selecting={selecting} selected={picked.has(p.id)} onOpen={() => onOpen(i)} onToggle={() => toggle(p.id)} onHold={() => hold(p.id)} />
                  ))}
                </div>
              </section>
            );
          })
        )}
      </div>
      {selecting && (
        <div className="sk-top flex items-stretch justify-around gap-1 border-t border-paper/10 px-[max(8px,env(safe-area-inset-left))] pb-[calc(8px+env(safe-area-inset-bottom))] pt-2" data-testid="select-bar">
          <button type="button" disabled={!chosen.length || busy} onClick={doDownload} className="flex flex-1 flex-col items-center gap-1 rounded-lg px-3 py-1.5 hover:bg-paper/10 disabled:opacity-40" data-testid="select-download">
            <Download size={20} strokeWidth={1.75} />
            <span className="thai text-[11px]">ดาวน์โหลด</span>
          </button>
          {canShare && (
            <button type="button" disabled={!chosen.length || busy} onClick={doShare} className="flex flex-1 flex-col items-center gap-1 rounded-lg px-3 py-1.5 hover:bg-paper/10 disabled:opacity-40" data-testid="select-share">
              <Share2 size={20} strokeWidth={1.75} />
              <span className="thai text-[11px]">ส่งต่อ</span>
            </button>
          )}
          <button type="button" disabled={!chosen.length || busy} onClick={() => setAskDelete(true)} className="flex flex-1 flex-col items-center gap-1 rounded-lg px-3 py-1.5 hover:bg-paper/10 disabled:opacity-40" data-testid="select-delete">
            <Trash2 size={20} strokeWidth={1.75} />
            <span className="thai text-[11px]">ลบ</span>
          </button>
        </div>
      )}
      <Confirm
        open={askDelete}
        title={`ลบ ${chosen.length} รูป?`}
        body="ลบแล้วกู้คืนไม่ได้ รูปที่ดาวน์โหลดไปแล้วในแกลเลอรีเครื่องจะไม่ถูกลบ"
        confirmLabel="ลบ"
        onConfirm={doDelete}
        onCancel={() => setAskDelete(false)}
      />
    </div>
  );
}
