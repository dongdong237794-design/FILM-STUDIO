import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { CameraScreen, type CameraPrefs } from "./components/CameraScreen";
import { Gallery } from "./components/Gallery";
import { Viewer } from "./components/Viewer";
import { Editor } from "./components/Editor";
import { LooksSheet } from "./components/LooksSheet";
import { Toast } from "./components/ui";
import { lookDB, metaDB, photoDB, requestPersistence } from "./storage/db";
import { DEFAULT_EFFECTS, type PhotoRecord, type RollState, type SavedLook } from "./types";
import { uid } from "./lib/util";
import { LooksContext } from "./lib/looks";
import { createLook } from "./film/look";
import { DEFAULT_SELECTION, presetInfo, resolveSelection } from "./film/selection";
import { skinFor } from "./film/skins";

const DEFAULT_PREFS: CameraPrefs = {
  preset: "portra-400",
  effects: DEFAULT_EFFECTS,
  ev: 0,
  rollSize: 36,
  sound: true,
};

const newRoll = (prefs: CameraPrefs): RollState => ({
  id: uid(),
  size: prefs.rollSize,
  shot: 0,
  preset: prefs.preset,
  startedAt: Date.now(),
});

export default function App() {
  const [loaded, setLoaded] = useState(false);
  const [prefs, setPrefsState] = useState<CameraPrefs>(DEFAULT_PREFS);
  const [roll, setRollState] = useState<RollState>(() => newRoll(DEFAULT_PREFS));
  const [photos, setPhotos] = useState<PhotoRecord[]>([]);
  const [view, setView] = useState<"camera" | "gallery">("camera");
  const [viewer, setViewer] = useState<number | null>(null);
  const [editing, setEditing] = useState<PhotoRecord | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [looks, setLooks] = useState<SavedLook[]>([]);
  const [lookSheet, setLookSheet] = useState<{ onPick: (id: string) => void } | null>(null);
  const lookTimers = useRef(new Map<string, number>());
  const toastTimer = useRef<number>(0);

  const notify = useCallback((msg: string) => {
    setToast(msg);
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), Math.min(7000, 2600 + msg.length * 35));
  }, []);

  // Load saved prefs, roll and photos from IndexedDB.
  useEffect(() => {
    (async () => {
      try {
        const [p, r, list, savedLooks] = await Promise.all([metaDB.get<CameraPrefs>("prefs"), metaDB.get<RollState>("roll"), photoDB.all(), lookDB.all()]);
        const merged = p ? { ...DEFAULT_PREFS, ...p, effects: { ...DEFAULT_EFFECTS, ...p.effects } } : DEFAULT_PREFS;
        setPrefsState(merged);
        if (r) setRollState(r);
        else {
          const fresh = newRoll(merged);
          setRollState(fresh);
          void metaDB.set("roll", fresh);
        }
        setPhotos(list);
        setLooks(savedLooks);
      } catch (e) {
        notify("เปิดพื้นที่เก็บภาพไม่ได้: " + ((e as Error)?.message ?? "") + " ภาพจะไม่ถูกบันทึก");
      } finally {
        setLoaded(true);
      }
    })();
  }, [notify]);

  const setPrefs = useCallback((p: CameraPrefs) => {
    setPrefsState(p);
    metaDB.set("prefs", p).catch(() => {});
  }, []);

  const setRoll = useCallback((r: RollState) => {
    setRollState(r);
    metaDB.set("roll", r).catch(() => {});
  }, []);

  const onCaptured = useCallback(
    async (rec: PhotoRecord) => {
      setPhotos((list) => [rec, ...list]);
      setRoll({ ...roll, shot: Math.max(roll.shot, rec.frameNo) });
      try {
        await photoDB.put(rec);
        if (rec.frameNo === 1) void requestPersistence();
      } catch (e) {
        notify("บันทึกลงเครื่องไม่สำเร็จ (พื้นที่อาจเต็ม): " + ((e as Error)?.message ?? ""));
      }
    },
    [roll, setRoll, notify],
  );

  const startNewRoll = useCallback(() => {
    setRoll(newRoll(prefs));
    notify(`ใส่ฟิล์มม้วนใหม่ ${prefs.rollSize} ภาพแล้ว`);
  }, [prefs, setRoll, notify]);

  const onDelete = useCallback(
    async (p: PhotoRecord) => {
      try {
        await photoDB.delete(p.id);
      } catch {
        notify("ลบไม่สำเร็จ");
        return;
      }
      setPhotos((list) => {
        const next = list.filter((x) => x.id !== p.id);
        setViewer((i) => (next.length === 0 ? null : Math.min(i ?? 0, next.length - 1)));
        return next;
      });
      notify("ลบภาพแล้ว");
    },
    [notify],
  );

  /** Delete several photos at once. Resolves true when all of them are gone. */
  const onDeleteMany = useCallback(
    async (list: PhotoRecord[]) => {
      const gone: string[] = [];
      for (const p of list) {
        try {
          await photoDB.delete(p.id);
          gone.push(p.id);
        } catch {
          /* keep going, report below */
        }
      }
      if (gone.length) {
        const set = new Set(gone);
        setPhotos((cur) => cur.filter((x) => !set.has(x.id)));
      }
      notify(gone.length === list.length ? `ลบ ${gone.length} รูปแล้ว` : `ลบได้ ${gone.length} จาก ${list.length} รูป`);
      return gone.length === list.length;
    },
    [notify],
  );

  const onSaveEdit = useCallback(async (p: PhotoRecord) => {
    await photoDB.put(p);
    setPhotos((list) => list.map((x) => (x.id === p.id ? p : x)));
    setEditing(null);
  }, []);

  /** Read the tone of each picked photo and save it as a look. Resolves to the selection id of the last one that worked. */
  const importLooks = useCallback(
    async (files: File[]) => {
      let lastId: string | null = null;
      let n = looks.length;
      for (const f of files) {
        try {
          n++;
          const l = await createLook(f, `โทนของฉัน ${n}`);
          await lookDB.put(l);
          setLooks((list) => [...list, l]);
          lastId = "look:" + l.id;
        } catch {
          n--;
        }
      }
      if (lastId) notify("สร้างโทนจากรูปอ้างอิงแล้ว");
      return lastId;
    },
    [looks.length, notify],
  );

  const updateLook = useCallback((l: SavedLook) => {
    setLooks((list) => list.map((x) => (x.id === l.id ? l : x)));
    const timers = lookTimers.current;
    window.clearTimeout(timers.get(l.id));
    timers.set(
      l.id,
      window.setTimeout(() => {
        lookDB.put(l).catch(() => {});
      }, 300),
    );
  }, []);

  const deleteLook = useCallback(
    async (id: string) => {
      window.clearTimeout(lookTimers.current.get(id));
      try {
        await lookDB.delete(id);
      } catch {
        notify("ลบโทนไม่สำเร็จ");
        return;
      }
      setLooks((list) => list.filter((x) => x.id !== id));
      if (prefs.preset === "look:" + id) setPrefs({ ...prefs, preset: DEFAULT_SELECTION });
      notify("ลบโทนแล้ว (ภาพที่ถ่ายไปแล้วไม่เปลี่ยน)");
    },
    [prefs, setPrefs, notify],
  );

  const looksApi = useMemo(() => ({ looks, openLooks: (onPick: (id: string) => void) => setLookSheet({ onPick }) }), [looks]);

  // The body the camera currently wears. Everything outside the viewfinder (sheets, toasts, contact sheet) follows it.
  const skin = useMemo(() => {
    const r = resolveSelection(prefs.preset, looks);
    return skinFor(presetInfo({ preset: r.preset, look: r.look }).maker);
  }, [prefs.preset, looks]);

  const cameraActive = loaded && view === "camera" && viewer === null && !editing;

  return (
    <LooksContext.Provider value={looksApi}>
    <div className="sk-root h-full w-full overflow-hidden" style={skin.vars as CSSProperties} data-skin={skin.id}>
      <div className={view === "camera" ? "h-full" : "hidden"}>
        <CameraScreen
          prefs={prefs}
          setPrefs={setPrefs}
          roll={roll}
          lastThumb={photos[0]?.thumb ?? null}
          photoCount={photos.length}
          active={cameraActive}
          onCaptured={onCaptured}
          onOpenGallery={() => setView("gallery")}
          onNewRoll={startNewRoll}
          notify={notify}
        />
      </div>
      {view === "gallery" && <Gallery photos={photos} skin={skin} onOpen={(i) => setViewer(i)} onBack={() => setView("camera")} onDeleteMany={onDeleteMany} notify={notify} />}
      {viewer !== null && photos[viewer] && (
        <Viewer
          photos={photos}
          index={viewer}
          onIndex={setViewer}
          onClose={() => setViewer(null)}
          onEdit={(p) => setEditing(p)}
          onDelete={onDelete}
          notify={notify}
        />
      )}
      {editing && <Editor photo={editing} onClose={() => setEditing(null)} onSave={onSaveEdit} notify={notify} />}
      <LooksSheet
        open={!!lookSheet}
        onClose={() => setLookSheet(null)}
        looks={looks}
        onImport={importLooks}
        onUpdate={updateLook}
        onDelete={(id) => void deleteLook(id)}
        onPick={(id) => {
          lookSheet?.onPick(id);
          setLookSheet(null);
        }}
      />
      <Toast message={toast} />
    </div>
    </LooksContext.Provider>
  );
}
