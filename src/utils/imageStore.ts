export const IDB_IMAGE_PREFIX = 'idb://';

const DB_NAME = 'journal_obsidian_media';
const STORE_NAME = 'images';
const DB_VERSION = 1;

let dbPromise: Promise<IDBDatabase | null> | null = null;
let idbAvailable = typeof window !== 'undefined' && typeof window.indexedDB !== 'undefined';

// Tracks in-flight writes so storage metrics always read settled data
const pendingOps = new Set<Promise<unknown>>();

// Tracks keys and last persisted string references in IndexedDB so cleared screenshots are pruned
// and unchanged images are not redundantly re-written on every journal save
const knownIdbValues = new Map<string, string>();
let hasSyncedKnownKeys = false;

function trackOp<T>(promise: Promise<T>): Promise<T> {
  pendingOps.add(promise);
  promise.finally(() => {
    pendingOps.delete(promise);
  });
  return promise;
}

export function isIdbImagePointer(value: string | null | undefined): boolean {
  return typeof value === 'string' && value.startsWith(IDB_IMAGE_PREFIX);
}

export function toIdbImagePointer(key: string): string {
  return `${IDB_IMAGE_PREFIX}${key}`;
}

export function extractIdbImageKey(pointer: string): string {
  return pointer.startsWith(IDB_IMAGE_PREFIX) ? pointer.slice(IDB_IMAGE_PREFIX.length) : pointer;
}

export function canOffloadImagesToIdb(): boolean {
  return idbAvailable;
}

export function getKnownIdbKeys(): string[] {
  return Array.from(knownIdbValues.keys());
}

export function hasLoadedKnownIdbKeys(): boolean {
  return hasSyncedKnownKeys;
}

function openImageDb(): Promise<IDBDatabase | null> {
  if (!idbAvailable) return Promise.resolve(null);
  if (dbPromise) return dbPromise;

  dbPromise = new Promise<IDBDatabase | null>((resolve) => {
    try {
      const request = window.indexedDB.open(DB_NAME, DB_VERSION);

      request.onupgradeneeded = () => {
        try {
          const db = request.result;
          if (!db.objectStoreNames.contains(STORE_NAME)) {
            db.createObjectStore(STORE_NAME);
          }
        } catch {
          // Ignore upgrade errors; handled via onerror
        }
      };

      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => {
          db.close();
          dbPromise = null;
        };
        db.onclose = () => {
          dbPromise = null;
        };
        resolve(db);
      };

      request.onerror = () => {
        idbAvailable = false;
        dbPromise = null;
        resolve(null);
      };

      request.onblocked = () => {
        dbPromise = null;
        resolve(null);
      };
    } catch {
      idbAvailable = false;
      dbPromise = null;
      resolve(null);
    }
  });

  return dbPromise;
}

export async function waitForPendingIdbWrites(): Promise<void> {
  if (pendingOps.size === 0) return;
  await Promise.allSettled(Array.from(pendingOps));
}

export function saveImageToIdb(key: string, dataUrl: string): Promise<void> {
  if (knownIdbValues.get(key) === dataUrl) {
    return Promise.resolve();
  }
  knownIdbValues.set(key, dataUrl);
  return trackOp(
    (async () => {
      const db = await openImageDb();
      if (!db) return;

      await new Promise<void>((resolve) => {
        try {
          const tx = db.transaction(STORE_NAME, 'readwrite');
          const store = tx.objectStore(STORE_NAME);
          store.put(dataUrl, key);
          tx.oncomplete = () => resolve();
          tx.onerror = () => resolve();
          tx.onabort = () => resolve();
        } catch {
          resolve();
        }
      });
    })()
  );
}

export async function getAllImagesFromIdb(): Promise<Record<string, string>> {
  await waitForPendingIdbWrites();
  const db = await openImageDb();
  if (!db) return {};

  return new Promise<Record<string, string>>((resolve) => {
    const result: Record<string, string> = {};
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const cursorReq = store.openCursor();

      cursorReq.onsuccess = () => {
        const cursor = cursorReq.result;
        if (cursor) {
          const key = String(cursor.key);
          const val = cursor.value;
          if (typeof val === 'string') {
            result[key] = val;
            knownIdbValues.set(key, val);
          }
          cursor.continue();
        } else {
          hasSyncedKnownKeys = true;
          resolve(result);
        }
      };

      cursorReq.onerror = () => resolve(result);
      tx.onabort = () => resolve(result);
    } catch {
      resolve(result);
    }
  });
}

export function deleteImageFromIdb(key: string): Promise<void> {
  knownIdbValues.delete(key);
  return trackOp(
    (async () => {
      const db = await openImageDb();
      if (!db) return;

      await new Promise<void>((resolve) => {
        try {
          const tx = db.transaction(STORE_NAME, 'readwrite');
          const store = tx.objectStore(STORE_NAME);
          store.delete(key);
          tx.oncomplete = () => resolve();
          tx.onerror = () => resolve();
          tx.onabort = () => resolve();
        } catch {
          resolve();
        }
      });
    })()
  );
}

export function clearAllImagesFromIdb(): Promise<void> {
  knownIdbValues.clear();
  return trackOp(
    (async () => {
      const db = await openImageDb();
      if (!db) return;

      await new Promise<void>((resolve) => {
        try {
          const tx = db.transaction(STORE_NAME, 'readwrite');
          const store = tx.objectStore(STORE_NAME);
          store.clear();
          tx.oncomplete = () => resolve();
          tx.onerror = () => resolve();
          tx.onabort = () => resolve();
        } catch {
          resolve();
        }
      });
    })()
  );
}

export async function getIdbImagesTotalBytes(): Promise<number> {
  await waitForPendingIdbWrites();
  const db = await openImageDb();
  if (!db) return 0;

  return new Promise<number>((resolve) => {
    let totalBytes = 0;
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const cursorReq = store.openCursor();

      cursorReq.onsuccess = () => {
        const cursor = cursorReq.result;
        if (cursor) {
          const val = cursor.value;
          if (typeof val === 'string') {
            totalBytes += new Blob([val]).size;
          }
          cursor.continue();
        } else {
          resolve(totalBytes);
        }
      };

      cursorReq.onerror = () => resolve(totalBytes);
      tx.onabort = () => resolve(totalBytes);
    } catch {
      resolve(totalBytes);
    }
  });
}
