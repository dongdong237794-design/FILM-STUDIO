import type { PhotoRecord, SavedLook } from "../types";

/*
 * Minimal promise wrapper around IndexedDB. Photos (raw + processed blobs)
 * never leave the device.
 */

const DB_NAME = "film-studio";
const DB_VERSION = 2;
const PHOTOS = "photos";
const META = "meta";
const LOOKS = "looks";

let dbPromise: Promise<IDBDatabase> | null = null;

function open(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (!("indexedDB" in window)) {
      reject(new Error("This browser does not support IndexedDB."));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(PHOTOS)) {
        const s = db.createObjectStore(PHOTOS, { keyPath: "id" });
        s.createIndex("createdAt", "createdAt");
      }
      if (!db.objectStoreNames.contains(META)) db.createObjectStore(META);
      if (!db.objectStoreNames.contains(LOOKS)) db.createObjectStore(LOOKS, { keyPath: "id" });
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => db.close();
      resolve(db);
    };
    req.onerror = () => {
      dbPromise = null;
      reject(req.error ?? new Error("Could not open storage"));
    };
    req.onblocked = () => reject(new Error("Storage is blocked by another open tab."));
  });
  return dbPromise;
}

function tx<T>(store: string, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T> | void): Promise<T> {
  return open().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const t = db.transaction(store, mode);
        const s = t.objectStore(store);
        const req = fn(s);
        let result: T;
        if (req) req.onsuccess = () => (result = req.result);
        t.oncomplete = () => resolve(result);
        t.onerror = () => reject(t.error ?? new Error("Storage error"));
        t.onabort = () => reject(t.error ?? new Error("Storage write was aborted (device storage may be full)."));
      }),
  );
}

export const photoDB = {
  put: (p: PhotoRecord) => tx<IDBValidKey>(PHOTOS, "readwrite", (s) => s.put(p)).then(() => p),
  get: (id: string) => tx<PhotoRecord | undefined>(PHOTOS, "readonly", (s) => s.get(id)),
  delete: (id: string) => tx<undefined>(PHOTOS, "readwrite", (s) => s.delete(id)),
  /** All photos, newest first. */
  async all(): Promise<PhotoRecord[]> {
    const list = await tx<PhotoRecord[]>(PHOTOS, "readonly", (s) => s.getAll());
    return (list ?? []).sort((a, b) => b.createdAt - a.createdAt);
  },
};

export const lookDB = {
  put: (l: SavedLook) => tx<IDBValidKey>(LOOKS, "readwrite", (s) => s.put(l)).then(() => l),
  delete: (id: string) => tx<undefined>(LOOKS, "readwrite", (s) => s.delete(id)),
  async all(): Promise<SavedLook[]> {
    const list = await tx<SavedLook[]>(LOOKS, "readonly", (s) => s.getAll());
    return (list ?? []).sort((a, b) => a.createdAt - b.createdAt);
  },
};

export const metaDB = {
  get: <T>(key: string) => tx<T | undefined>(META, "readonly", (s) => s.get(key)),
  set: <T>(key: string, value: T) => tx<IDBValidKey>(META, "readwrite", (s) => s.put(value, key)),
};

/** Ask the browser not to evict our data under storage pressure. */
export async function requestPersistence() {
  try {
    if (navigator.storage?.persist && !(await navigator.storage.persisted())) await navigator.storage.persist();
  } catch {
    /* optional */
  }
}

export async function storageEstimate(): Promise<{ usage: number; quota: number } | null> {
  try {
    const e = await navigator.storage?.estimate?.();
    if (!e) return null;
    return { usage: e.usage ?? 0, quota: e.quota ?? 0 };
  } catch {
    return null;
  }
}
