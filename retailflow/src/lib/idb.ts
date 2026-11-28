/** Minimal promise wrapper over IndexedDB for the offline demo. Stores only fictional demo transactions.
 * Preserves legacy `retailflow-offline-demo` records automatically on first open so demo data is never lost.
 */
const DB = "velnora-offline-demo";
const LEGACY_DB = "retailflow-offline-demo";
const STORES = ["queue", "server"] as const;
export type StoreName = (typeof STORES)[number];

let migrated = false;

function openDb(name: string): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(name, 1);
    req.onupgradeneeded = () => {
      STORES.forEach((s) => {
        if (!req.result.objectStoreNames.contains(s)) {
          req.result.createObjectStore(s, { keyPath: "key" });
        }
      });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function migrateLegacyIfNeeded() {
  if (migrated || typeof indexedDB === "undefined") return;
  migrated = true;
  try {
    if (typeof indexedDB.databases === "function") {
      const dbs = await indexedDB.databases();
      if (!dbs.some((d) => d.name === LEGACY_DB)) return;
    } else {
      return;
    }
    const oldDb = await openDb(LEGACY_DB);
    const newDb = await openDb(DB);
    for (const store of STORES) {
      if (!oldDb.objectStoreNames.contains(store)) continue;
      const items = await new Promise<unknown[]>((resolve, reject) => {
        const t = oldDb.transaction(store, "readonly");
        const r = t.objectStore(store).getAll();
        t.oncomplete = () => resolve(r.result ?? []);
        t.onerror = () => reject(t.error);
      });
      if (items.length > 0) {
        await new Promise<void>((resolve, reject) => {
          const t = newDb.transaction(store, "readwrite");
          const os = t.objectStore(store);
          items.forEach((item) => os.put(item));
          t.oncomplete = () => resolve();
          t.onerror = () => reject(t.error);
        });
      }
    }
    oldDb.close();
    newDb.close();
  } catch {
    // Non-fatal: continue with fresh Velnora IndexedDB store
  }
}

async function tx<T>(store: StoreName, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  await migrateLegacyIfNeeded();
  const db = await openDb(DB);
  return new Promise((resolve, reject) => {
    const t = db.transaction(store, mode);
    const r = fn(t.objectStore(store));
    t.oncomplete = () => { db.close(); resolve(r.result); };
    t.onerror = () => { db.close(); reject(t.error); };
  });
}

export const idbAll = <T,>(s: StoreName) => tx<T[]>(s, "readonly", (o) => o.getAll() as IDBRequest<T[]>);
export const idbPut = <T,>(s: StoreName, v: T) => tx(s, "readwrite", (o) => o.put(v));
export const idbClear = (s: StoreName) => tx(s, "readwrite", (o) => o.clear());
export const idbDelete = (s: StoreName, key: string) => tx(s, "readwrite", (o) => o.delete(key));
