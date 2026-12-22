import type { EvaluationSession, ScriptFile } from "../types";

const DB_NAME = "evaluator_bri_v2";
const STORE_NAME = "kv";
const DB_VERSION = 1;

const SESSIONS_KEY = "sessions";
const SCRIPTS_KEY = "scripts";

// Newest first: current localStorage keys, then the legacy v3 keys.
const LEGACY_SESSION_KEYS = [
  "bri_roleplay_sessions_v4",
  "bri_roleplay_sessions_v3",
];
const LEGACY_SCRIPT_KEYS = [
  "bri_roleplay_scripts_v4",
  "bri_roleplay_scripts_v3",
];

function idbAvailable(): boolean {
  return typeof window !== "undefined" && "indexedDB" in window;
}

let dbPromise: Promise<IDBDatabase | null> | null = null;

function openDb(): Promise<IDBDatabase | null> {
  if (!dbPromise) {
    dbPromise = new Promise<IDBDatabase | null>((resolve) => {
      if (!idbAvailable()) {
        resolve(null);
        return;
      }
      let request: IDBOpenDBRequest;
      try {
        request = window.indexedDB.open(DB_NAME, DB_VERSION);
      } catch {
        resolve(null);
        return;
      }
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
      request.onblocked = () => resolve(null);
    });
    // Allow a retry on a later call if opening failed (e.g. transient block).
    void dbPromise.then((db) => {
      if (!db) dbPromise = null;
    });
  }
  return dbPromise;
}

function idbGet<T>(key: string): Promise<T | undefined> {
  return openDb().then(
    (db) =>
      new Promise<T | undefined>((resolve) => {
        if (!db) {
          resolve(undefined);
          return;
        }
        try {
          const tx = db.transaction(STORE_NAME, "readonly");
          const req = tx.objectStore(STORE_NAME).get(key);
          req.onsuccess = () => resolve(req.result as T | undefined);
          req.onerror = () => resolve(undefined);
        } catch {
          resolve(undefined);
        }
      })
  );
}

function idbSet(key: string, value: unknown): Promise<boolean> {
  return openDb().then(
    (db) =>
      new Promise<boolean>((resolve) => {
        if (!db) {
          resolve(false);
          return;
        }
        try {
          const tx = db.transaction(STORE_NAME, "readwrite");
          tx.objectStore(STORE_NAME).put(value, key);
          tx.oncomplete = () => resolve(true);
          tx.onerror = () => resolve(false);
          tx.onabort = () => resolve(false);
        } catch {
          resolve(false);
        }
      })
  );
}

// Serialize writes so a slow earlier save cannot overwrite a later one.
let writeQueue: Promise<void> = Promise.resolve();
function enqueueWrite(task: () => Promise<boolean>): Promise<boolean> {
  const run = writeQueue.then(task, task);
  writeQueue = run.then(
    () => undefined,
    () => undefined
  );
  return run;
}

function loadFromLocalStorage<T>(keys: string[]): T | null {
  try {
    for (const key of keys) {
      const raw = window.localStorage.getItem(key);
      if (!raw) continue;
      const parsed = JSON.parse(raw) as T;
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {
    return null;
  }
  return null;
}

function saveToLocalStorage(key: string, value: unknown): boolean {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

function removeLegacyKeys(keys: string[]): void {
  try {
    for (const key of keys) window.localStorage.removeItem(key);
  } catch {
    // Ignore: migration already succeeded in IndexedDB.
  }
}

async function loadStored<T>(
  idbKey: string,
  legacyKeys: string[]
): Promise<T[] | null> {
  if (idbAvailable()) {
    const stored = await idbGet<T[]>(idbKey);
    if (Array.isArray(stored)) return stored;
    // IndexedDB empty: one-time migration from localStorage, if present.
    const legacy = loadFromLocalStorage<T[]>(legacyKeys);
    if (legacy) {
      if (await enqueueWrite(() => idbSet(idbKey, legacy))) {
        removeLegacyKeys(legacyKeys);
      }
      return legacy;
    }
    return null;
  }
  // IndexedDB unavailable (e.g. private browsing): localStorage fallback.
  return loadFromLocalStorage<T[]>(legacyKeys);
}

async function saveStored<T>(
  idbKey: string,
  legacyKeys: string[],
  value: T[]
): Promise<void> {
  if (idbAvailable()) {
    const saved = await enqueueWrite(() => idbSet(idbKey, value));
    if (saved) return;
  }
  saveToLocalStorage(legacyKeys[0], value);
}

export function loadStoredSessions(): Promise<EvaluationSession[] | null> {
  return loadStored<EvaluationSession>(SESSIONS_KEY, LEGACY_SESSION_KEYS);
}

export function saveStoredSessions(sessions: EvaluationSession[]): Promise<void> {
  return saveStored(SESSIONS_KEY, LEGACY_SESSION_KEYS, sessions);
}

export function loadStoredScripts(): Promise<ScriptFile[] | null> {
  return loadStored<ScriptFile>(SCRIPTS_KEY, LEGACY_SCRIPT_KEYS);
}

export function saveStoredScripts(scripts: ScriptFile[]): Promise<void> {
  return saveStored(SCRIPTS_KEY, LEGACY_SCRIPT_KEYS, scripts);
}
