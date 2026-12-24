import type { EvaluationSession, ScriptFile } from "../types";

const DB_NAME = "evaluator_bri_v2";
const STORE_NAME = "kv";
const DB_VERSION = 1;

const SESSIONS_KEY = "sessions";
const SCRIPTS_KEY = "scripts";
const FAILED_EVALUATIONS_KEY = "failed_evaluations";

export interface StoredFailedEvaluation {
  id: string;
  rawInputText: string;
  noteToSend: string;
  fileName?: string;
  duration?: string;
  role: string;
  activeScripts: { name: string; content: string }[];
  errorMessage: string;
  attempts: number;
  failedAt: number;
  skipAudioExtraction?: boolean;
}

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

const META_KEY = "evaluator_bri_v2_meta";

type StoredMetaEntry = { idbTs?: number; lsTs?: number };
type StoredMeta = Record<string, StoredMetaEntry>;

function readMeta(idbKey: string): StoredMetaEntry {
  try {
    const raw = window.localStorage.getItem(META_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as StoredMeta;
    const entry = parsed?.[idbKey];
    if (!entry || typeof entry !== "object") return {};
    return {
      idbTs: typeof entry.idbTs === "number" ? entry.idbTs : 0,
      lsTs: typeof entry.lsTs === "number" ? entry.lsTs : 0,
    };
  } catch {
    return {};
  }
}

function writeMeta(idbKey: string, entry: StoredMetaEntry): void {
  try {
    const raw = window.localStorage.getItem(META_KEY);
    const parsed = raw ? (JSON.parse(raw) as StoredMeta) : {};
    const next: StoredMeta =
      parsed && typeof parsed === "object" ? { ...parsed } : {};
    next[idbKey] = entry;
    window.localStorage.setItem(META_KEY, JSON.stringify(next));
  } catch {
    // Ignore quota errors for metadata
  }
}

async function loadStored<T>(
  idbKey: string,
  legacyKeys: string[]
): Promise<T[] | null> {
  if (idbAvailable()) {
    const stored = await idbGet<T[]>(idbKey);
    const hasIdb = Array.isArray(stored);
    const lsData = loadFromLocalStorage<T[]>(legacyKeys);
    const hasLs = Array.isArray(lsData);
    const meta = readMeta(idbKey);

    // If a newer write fell back to localStorage, prefer it over stale IndexedDB.
    if (hasLs && (meta.lsTs ?? 0) > (meta.idbTs ?? 0)) {
      if (await enqueueWrite(() => idbSet(idbKey, lsData))) {
        writeMeta(idbKey, { idbTs: Date.now(), lsTs: 0 });
        removeLegacyKeys(legacyKeys);
      }
      return lsData;
    }

    if (hasIdb) return stored;

    // IndexedDB empty: one-time migration from localStorage, if present.
    if (hasLs) {
      if (await enqueueWrite(() => idbSet(idbKey, lsData))) {
        writeMeta(idbKey, { idbTs: Date.now(), lsTs: 0 });
        removeLegacyKeys(legacyKeys);
      }
      return lsData;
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
  const now = Date.now();
  if (idbAvailable()) {
    const saved = await enqueueWrite(() => idbSet(idbKey, value));
    if (saved) {
      writeMeta(idbKey, { idbTs: now, lsTs: 0 });
      removeLegacyKeys(legacyKeys);
      return;
    }
  }
  if (saveToLocalStorage(legacyKeys[0], value)) {
    const prev = readMeta(idbKey);
    writeMeta(idbKey, { idbTs: prev.idbTs ?? 0, lsTs: now });
  }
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

export async function loadStoredFailedEvaluations(): Promise<
  StoredFailedEvaluation[] | null
> {
  if (!idbAvailable()) return null;
  const stored = await idbGet<StoredFailedEvaluation[]>(FAILED_EVALUATIONS_KEY);
  return Array.isArray(stored) ? stored : null;
}

export async function saveStoredFailedEvaluations(
  items: StoredFailedEvaluation[]
): Promise<void> {
  if (!idbAvailable()) return;
  const now = Date.now();
  const saved = await enqueueWrite(() => idbSet(FAILED_EVALUATIONS_KEY, items));
  if (saved) {
    writeMeta(FAILED_EVALUATIONS_KEY, { idbTs: now, lsTs: 0 });
  }
}
