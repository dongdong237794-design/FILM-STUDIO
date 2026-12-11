import { useRef, useState } from "react";
import { ImagePlus, Trash2 } from "lucide-react";
import type { SavedLook } from "../types";
import { Sheet } from "./ui";
import { useObjectURL } from "../lib/util";

interface Props {
  open: boolean;
  onClose: () => void;
  looks: SavedLook[];
  onImport: (files: File[]) => Promise<string | null>;
  onUpdate: (l: SavedLook) => void;
  onDelete: (id: string) => void;
  onPick: (selectionId: string) => void;
}

function Row({ look, onUpdate, onDelete, onPick }: { look: SavedLook; onUpdate: (l: SavedLook) => void; onDelete: (id: string) => void; onPick: () => void }) {
  const url = useObjectURL(look.thumb);
  const [name, setName] = useState(look.name);
  const [confirm, setConfirm] = useState(false);
  return (
    <li className="rounded-xl bg-paper/80 p-3" data-testid="look-row">
      <div className="flex items-center gap-3">
        <div className="h-14 w-14 shrink-0 overflow-hidden rounded-lg bg-beige shadow-sm">{url && <img src={url} alt="" className="h-full w-full object-cover" />}</div>
        <div className="min-w-0 flex-1">
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            onBlur={() => {
              const n = name.trim() || look.name;
              setName(n);
              if (n !== look.name) onUpdate({ ...look, name: n });
            }}
            maxLength={24}
            aria-label="ชื่อโทน"
            className="thai w-full rounded-md bg-transparent px-1 py-0.5 text-sm font-semibold text-espresso outline-none focus:bg-cream"
            data-testid="look-name"
          />
          <label className="mt-0.5 flex items-center gap-2 px-1 text-[11px] text-umber">
            <span className="thai shrink-0">ความแรง</span>
            <input
              type="range"
              className="dial"
              min={0}
              max={100}
              value={Math.round(look.strength * 100)}
              onChange={(e) => onUpdate({ ...look, strength: Number(e.target.value) / 100 })}
              aria-label="ความแรงของโทน"
              data-testid="look-strength"
            />
            <span className="w-8 shrink-0 text-right font-mono tabular-nums">{Math.round(look.strength * 100)}</span>
          </label>
        </div>
      </div>
      <div className="mt-2 flex items-center justify-between gap-2">
        {confirm ? (
          <div className="flex items-center gap-2">
            <button type="button" onClick={() => onDelete(look.id)} className="thai rounded-lg bg-danger px-3 py-1.5 text-xs font-semibold text-paper" data-testid="look-delete-yes">
              ลบโทนนี้
            </button>
            <button type="button" onClick={() => setConfirm(false)} className="thai rounded-lg px-3 py-1.5 text-xs text-brown">
              ยกเลิก
            </button>
          </div>
        ) : (
          <button type="button" onClick={() => setConfirm(true)} className="flex h-8 w-8 items-center justify-center rounded-lg text-brown hover:bg-beige" aria-label={`ลบโทน ${look.name}`} data-testid="look-delete">
            <Trash2 size={16} />
          </button>
        )}
        <button type="button" onClick={onPick} className="thai rounded-lg bg-espresso px-4 py-1.5 text-sm font-semibold text-cream" data-testid="look-use">
          ใช้โทนนี้
        </button>
      </div>
    </li>
  );
}

/** "My Looks": import a reference photo and manage saved tones. */
export function LooksSheet({ open, onClose, looks, onImport, onUpdate, onDelete, onPick }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const choose = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setBusy(true);
    setError(null);
    try {
      const id = await onImport([...files]);
      if (id) onPick(id);
      else setError("อ่านรูปนี้ไม่ได้ ลองใช้ไฟล์ JPG, PNG หรือ WebP (ไฟล์ HEIC บางเครื่องยังไม่รองรับ)");
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  };

  return (
    <Sheet open={open} onClose={onClose} title="My Looks · โทนจากรูปอ้างอิง">
      <p className="thai text-[13px] leading-relaxed text-brown">
        เลือกรูปที่มีโทนสีที่ชอบ (รูปถ่ายหรือภาพหน้าจอก็ได้) แอปจะอ่านระดับแสง คอนทราสต์ สีเงา-ไฮไลต์ และความสดของรูปนั้น แล้วใช้กับภาพที่ถ่ายและแก้ไข ประมวลผลในเครื่อง ไม่มีการอัปโหลด
      </p>
      <input ref={input} type="file" accept="image/*" multiple className="hidden" onChange={(e) => void choose(e.target.files)} data-testid="look-file" />
      <button
        type="button"
        onClick={() => input.current?.click()}
        disabled={busy}
        className="thai mt-3 flex w-full items-center justify-center gap-2 rounded-xl bg-amber px-4 py-3 text-sm font-semibold text-night disabled:opacity-60"
        data-testid="look-import"
      >
        <ImagePlus size={18} /> {busy ? "กำลังอ่านโทนสี…" : "เลือกรูปอ้างอิง"}
      </button>
      {error && (
        <p role="alert" className="thai mt-2 text-xs text-danger" data-testid="look-error">
          {error}
        </p>
      )}
      <p className="thai mt-2 text-[11px] leading-snug text-umber">
        เคล็ดลับ: รูปที่มีสีหลากหลายให้ผลแม่นกว่ารูปที่เป็นสีเดียวทั้งภาพ ถ้าโทนแรงเกินไปให้ลดความแรง
      </p>
      {looks.length > 0 && (
        <>
          <h3 className="engraved mb-2 mt-5 text-[11px] font-semibold text-umber">Saved · โทนของฉัน ({looks.length})</h3>
          <ul className="grid gap-2">
            {looks.map((l) => (
              <Row key={l.id} look={l} onUpdate={onUpdate} onDelete={onDelete} onPick={() => onPick("look:" + l.id)} />
            ))}
          </ul>
        </>
      )}
    </Sheet>
  );
}
