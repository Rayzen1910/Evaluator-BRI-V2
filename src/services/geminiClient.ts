import { GoogleGenAI } from "@google/genai";
import type {
  AppSettings,
  EvaluationResult,
  EvaluationSession,
} from "../types";
import {
  ApiServiceError,
  classifyApiError,
  isKeyUnusableKind,
  type ApiErrorKind,
  type ClassifiedApiError,
} from "./apiErrors";

/** Urutan model yang dicoba bergantian saat layanan sedang sibuk. */
export const GEMINI_MODEL_CHAIN = [
  "gemini-4-hydrogen",
  "gemini-helium",
  "gemini-3.8-flash",
  "gemini-3.6-flash",
] as const;

/** Ubah nama teknis model menjadi nama ramah untuk tampilan status. */
export function friendlyModelName(model: string): string {
  switch (model) {
    case "gemini-4-hydrogen":
      return "Gemini 4 Hydrogen";
    case "gemini-helium":
      return "Gemini Helium";
    case "gemini-3.8-flash":
      return "Gemini 3.8 Flash";
    case "gemini-3.6-flash":
      return "Gemini 3.6 Flash";
    case "nvidia/nemotron-3.5-lightning:free":
      return "NVIDIA Nemotron 3.5";
    case "auto/coding:free":
      return "FreeAI";
    default:
      return model;
  }
}

export interface CallWithModelFallbackOptions {
  perModelTimeoutMs?: number;
  onStatus?: (message: string) => void;
}

export interface CallWithModelFallbackResult<T> {
  result: T;
  modelUsed: string;
}

// Pesan untuk pengguna: selalu Bahasa Indonesia sehari-hari,
// tanpa singkatan teknis, kode tertentu, atau nama model.
const MSG_KEY_REQUIRED =
  "Kunci Gemini belum diisi. Silakan isi dulu di Pengaturan, lalu coba lagi.";
const MSG_KEY_INVALID =
  "Kunci Gemini yang dipakai belum dapat digunakan. Silakan periksa kembali kunci di Pengaturan, lalu coba lagi.";
const MSG_BUSY_RETRYING =
  "Layanan sedang ramai, kami mencoba cara lain sebentar ya...";
const MSG_BUSY_FINAL =
  "Maaf, layanan kami sedang sangat ramai saat ini. Silakan tunggu sebentar lalu coba lagi.";
const MSG_BAD_REQUEST =
  "Maaf, data yang dikirim belum dapat diproses. Silakan periksa kembali berkas atau catatan Anda, lalu coba lagi.";
const MSG_GENERIC =
  "Maaf, proses belum berhasil. Silakan coba lagi sebentar lagi.";
export const MSG_QUOTA_EXHAUSTED =
  "Semua API Key yang dikonfigurasi sedang mengalami batas penggunaan. Evaluasi belum bisa dilanjutkan. Silakan periksa kuota atau coba kembali nanti.";
/** Tunggu maks. Retry-After provider untuk batas laju sesaat sebelum mencoba lagi sekali. */
const MAX_RATE_LIMIT_WAIT_MS = 10_000;
const MSG_EMPTY_RESULT =
  "Maaf, hasil penilaian belum berhasil didapatkan. Silakan coba lagi.";
const MSG_FILE_NOT_READY =
  "Maaf, penyiapan rekaman terlalu lama. Silakan coba lagi sebentar lagi atau gunakan rekaman yang lebih pendek.";
const MSG_FILE_FAILED =
  "Maaf, rekaman belum dapat diproses. Silakan periksa kembali berkasnya, lalu coba lagi.";
const MSG_CANCELLED = "Proses penilaian dibatalkan. Silakan coba lagi bila ingin melanjutkan.";
const MSG_OPENROUTER_KEY_REQUIRED =
  "Kunci OpenRouter belum diisi. Silakan isi dulu di Pengaturan, lalu coba lagi.";
const MSG_OPENROUTER_KEY_INVALID =
  "Kunci OpenRouter yang dipakai belum dapat digunakan. Silakan periksa kembali kunci di Pengaturan, lalu coba lagi.";
const MSG_OPENROUTER_RATE_LIMIT =
  "Layanan tambahan sedang ramai atau sudah mencapai batas pemakaian. Silakan coba lagi dengan cara lain.";
const MSG_OPENROUTER_NETWORK =
  "Maaf, sambungan ke layanan tambahan mengalami gangguan. Silakan coba lagi sebentar lagi.";
const MSG_OPENROUTER_EMPTY =
  "Maaf, jawaban dari layanan tambahan belum berhasil didapatkan. Silakan coba lagi.";
export const OPENROUTER_NEMOTRON_MODEL = "nvidia/nemotron-3.5-lightning:free";
const MSG_FREEAI_KEY_REQUIRED =
  "Kunci FreeAI belum diisi. Silakan isi dulu di Pengaturan, lalu coba lagi.";
const MSG_FREEAI_KEY_INVALID =
  "Kunci FreeAI yang dipakai belum dapat digunakan. Silakan periksa kembali kunci di Pengaturan, lalu coba lagi.";
const MSG_FREEAI_RATE_LIMIT =
  "Layanan cadangan sedang ramai atau sudah mencapai batas pemakaian. Silakan coba lagi dengan cara lain.";
const MSG_FREEAI_NETWORK =
  "Maaf, sambungan ke layanan cadangan mengalami gangguan. Silakan coba lagi sebentar lagi.";
const MSG_FREEAI_EMPTY =
  "Maaf, jawaban dari layanan cadangan belum berhasil didapatkan. Silakan coba lagi.";
export const FREEAI_MODEL = "auto/coding:free";

const DEFAULT_TIMEOUT_MS = 120_000;
const EVALUATE_TIMEOUT_MS = 240_000;
const FOLLOW_UP_TIMEOUT_MS = 120_000;
/** Batas keras menunggu rekaman diunggah siap dipakai (menit berjalan/sebenarnya). */
export const MAX_WAIT_READY_MS = 120_000;
const FILE_POLL_INTERVAL_MS = 3_000;
const FILE_UPLOAD_TIMEOUT_MS = 300_000;
const FILE_DELETE_TIMEOUT_MS = 15_000;

class TimeoutError extends Error {
  readonly timedOut = true;
  constructor() {
    super("timeout");
    this.name = "TimeoutError";
  }
}

/** Error internal yang boleh dicoba lagi dengan cara lain. */
class RetryableError extends Error {
  readonly status = 503;
  constructor(message: string) {
    super(message);
    this.name = "RetryableError";
  }
}

function errorStatus(err: unknown): number | undefined {
  if (!err || typeof err !== "object") return undefined;
  const raw = err as { status?: unknown; statusCode?: unknown; code?: unknown };
  for (const value of [raw.status, raw.statusCode, raw.code]) {
    const n =
      typeof value === "number"
        ? value
        : typeof value === "string" && /^\d+$/.test(value)
          ? Number(value)
          : NaN;
    if (Number.isFinite(n) && n >= 100 && n < 600) return n;
  }
  const message = err instanceof Error ? err.message : String(err);
  const match = message.match(/\b(400|401|403|429|500|502|503|504)\b/);
  return match ? Number(match[1]) : undefined;
}

function errorText(err: unknown): string {
  if (err instanceof Error) return `${err.name} ${err.message}`;
  return String(err ?? "");
}

function isTimeoutError(err: unknown): boolean {
  return (
    err instanceof TimeoutError ||
    (err as { timedOut?: unknown })?.timedOut === true ||
    /\btimeout\b|timed\s*out|deadline/i.test(errorText(err))
  );
}

/**
 * Klasifikasi terpusat (lihat apiErrors.ts): status + kode/badan provider.
 * 429 polos = RATE_LIMITED, bukan otomatis kuota habis.
 */
function classifiedError(err: unknown): ClassifiedApiError {
  if (err instanceof ApiServiceError) {
    return {
      kind: err.kind,
      status: err.status,
      providerCode: err.providerCode,
      retryAfterMs: err.retryAfterMs,
    };
  }
  return classifyApiError(err);
}

/** Kesalahan kunci/izin: berhenti pada kunci ini, jangan ganti model di kunci yang sama. */
function isAuthError(err: unknown): boolean {
  return isKeyUnusableKind(classifiedError(err).kind);
}

/** Layanan sibuk/penuh/kuota: boleh dicoba dengan cara lain yang belum terlarang. */
function isRetryableError(err: unknown): boolean {
  if (isTimeoutError(err)) return true;
  const kind = classifiedError(err).kind;
  return (
    kind === "RATE_LIMITED" ||
    kind === "QUOTA_EXHAUSTED" ||
    kind === "SERVICE_UNAVAILABLE" ||
    kind === "NETWORK_ERROR"
  );
}

function friendlyMessageForKind(kind: ApiErrorKind, status?: number): string {
  switch (kind) {
    case "INVALID_KEY":
    case "PERMISSION_OR_BILLING_ERROR":
      return MSG_KEY_INVALID;
    case "QUOTA_EXHAUSTED":
      return MSG_QUOTA_EXHAUSTED;
    case "RATE_LIMITED":
    case "SERVICE_UNAVAILABLE":
    case "NETWORK_ERROR":
      return MSG_BUSY_FINAL;
    default:
      return status === 400 ? MSG_BAD_REQUEST : MSG_GENERIC;
  }
}

/** Ubah galat mentah apa pun menjadi ApiServiceError ramah (tanpa detail provider). */
function toApiServiceError(err: unknown): ApiServiceError {
  if (err instanceof ApiServiceError) return err;
  const classified = classifyApiError(err);
  const plain = new ApiServiceError(
    friendlyMessageForKind(classified.kind, classified.status),
    classified
  );
  (plain as { cause?: unknown }).cause = err;
  return plain;
}

function toPlainError(err: unknown): ApiServiceError {
  return toApiServiceError(err);
}

/**
 * Bangun galat ramah dari respons HTTP provider (fetch): klasifikasi dari
 * status + badan + Retry-After, pesan sesuai provider. Badan mentah tidak
 * pernah diteruskan ke UI.
 */
function providerErrorFromResponse(
  status: number,
  bodyText: string,
  retryAfter: string | null,
  messages: { invalid: string; busy: string; network: string }
): ApiServiceError {
  const classified = classifyApiError(null, {
    status,
    bodyText,
    retryAfter,
  });
  const message =
    classified.kind === "INVALID_KEY" ||
    classified.kind === "PERMISSION_OR_BILLING_ERROR"
      ? messages.invalid
      : classified.kind === "QUOTA_EXHAUSTED" ||
          classified.kind === "RATE_LIMITED" ||
          classified.kind === "SERVICE_UNAVAILABLE"
        ? messages.busy
        : classified.kind === "NETWORK_ERROR"
          ? messages.network
          : messages.network;
  return new ApiServiceError(message, classified);
}

/** Apakah kunci ini harus ditinggalkan demi kunci provider yang sama berikutnya? */
function shouldRotateProviderKey(kind: ApiErrorKind): boolean {
  return (
    isKeyUnusableKind(kind) ||
    kind === "QUOTA_EXHAUSTED" ||
    kind === "RATE_LIMITED" ||
    kind === "SERVICE_UNAVAILABLE"
  );
}

/**
 * Jenis akhir satu rangkaian percobaan: semua kunci kuota → kuota; campuran
 * invalid/permission/kuota tanpa alternatif tersisa → invalid; selain itu
 * jenis galat terakhir.
 */
function dominantFinalKind(kinds: ApiErrorKind[], lastError: unknown): ApiErrorKind {
  if (kinds.length > 0 && kinds.every((k) => k === "QUOTA_EXHAUSTED")) {
    return "QUOTA_EXHAUSTED";
  }
  if (
    kinds.length > 0 &&
    kinds.every(
      (k) =>
        k === "INVALID_KEY" || k === "PERMISSION_OR_BILLING_ERROR" || k === "QUOTA_EXHAUSTED"
    ) &&
    kinds.some((k) => k === "INVALID_KEY" || k === "PERMISSION_OR_BILLING_ERROR")
  ) {
    return "INVALID_KEY";
  }
  return classifiedError(lastError).kind;
}

function withTimeout<T>(work: Promise<T>, timeoutMs: number): Promise<T> {
  if (!timeoutMs || timeoutMs <= 0) return work;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new TimeoutError()), timeoutMs);
  });
  return Promise.race([work, timeout]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

/**
 * Menjalankan `fn` dengan model pertama. Jika layanan sedang sibuk/penuh
 * atau waktunya habis, otomatis lanjut ke model berikutnya. Jika kunci
 * bermasalah, langsung berhenti dan memberi tahu pengguna dengan jelas.
 */
export async function callWithModelFallback<T>(
  fn: (model: string) => Promise<T>,
  options?: CallWithModelFallbackOptions
): Promise<CallWithModelFallbackResult<T>> {
  const perModelTimeoutMs = options?.perModelTimeoutMs ?? DEFAULT_TIMEOUT_MS;
  let lastError: unknown;
  let rateLimitWaited = false;

  for (let i = 0; i < GEMINI_MODEL_CHAIN.length; i++) {
    const model = GEMINI_MODEL_CHAIN[i];
    try {
      const result = await withTimeout(fn(model), perModelTimeoutMs);
      return { result, modelUsed: model };
    } catch (err) {
      lastError = err;
      const isLast = i === GEMINI_MODEL_CHAIN.length - 1;
      const classified = classifiedError(err);

      // Kunci tidak valid/izin: berhenti, jangan buang percobaan pada kunci ini.
      if (isKeyUnusableKind(classified.kind)) {
        throw toApiServiceError(err);
      }
      // Data ditolak (400 non-kunci): berhenti.
      if (classified.kind === "UNKNOWN_ERROR" && classifiedError(err).status === 400) {
        throw toApiServiceError(err);
      }

      // Kuota model ini habis: tiap model dicoba tepat sekali, lalu berhenti.
      if (classified.kind === "QUOTA_EXHAUSTED") {
        if (isLast) throw toApiServiceError(err);
        options?.onStatus?.(MSG_BUSY_RETRYING);
        continue;
      }

      // Batas laju sesaat: model lain dulu; di model terakhir hormati
      // Retry-After (sekali, terbatas) sebelum menyerah.
      if (classified.kind === "RATE_LIMITED") {
        if (!isLast) {
          options?.onStatus?.(MSG_BUSY_RETRYING);
          continue;
        }
        const waitMs = classified.retryAfterMs;
        if (
          !rateLimitWaited &&
          waitMs !== undefined &&
          waitMs >= 0 &&
          waitMs <= MAX_RATE_LIMIT_WAIT_MS
        ) {
          rateLimitWaited = true;
          if (waitMs > 0) await sleep(waitMs);
          i--;
          continue;
        }
        throw toApiServiceError(err);
      }

      if (
        classified.kind === "SERVICE_UNAVAILABLE" ||
        classified.kind === "NETWORK_ERROR" ||
        isTimeoutError(err)
      ) {
        if (!isLast) {
          options?.onStatus?.(MSG_BUSY_RETRYING);
          continue;
        }
        throw toApiServiceError(err);
      }

      throw toApiServiceError(err);
    }
  }

  throw toPlainError(lastError);
}

/**
 * Menormalisasi daftar kunci: teks dipisah per baris/koma, lalu tiap kunci
 * dipangkas, yang kosong dibuang, dan duplikat dihilangkan (urutan tetap).
 * Menerima juga daftar yang tiap isinya masih berisi beberapa kunci
 * terpisah baris/koma (mis. hasil tempelan dari kotak pengaturan).
 */
export function normalizeApiKeys(keys?: string[] | string | null): string[] {
  if (!keys) return [];
  const parts = Array.isArray(keys) ? keys : [keys];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const part of parts) {
    if (typeof part !== "string") continue;
    for (const token of part.split(/[\n\r,]+/)) {
      const key = token.trim();
      if (!key || seen.has(key)) continue;
      seen.add(key);
      result.push(key);
    }
  }
  return result;
}

function dedupeKeys(...sources: Array<string[] | string | undefined>): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const source of sources) {
    for (const key of normalizeApiKeys(source)) {
      if (seen.has(key)) continue;
      seen.add(key);
      result.push(key);
    }
  }
  return result;
}


function resolveGeminiApiKeys(params: {
  apiKey?: string;
  apiKeys?: string[];
  settings?: Pick<AppSettings, "geminiApiKey" | "geminiApiKeys">;
}): string[] {
  const keys = dedupeKeys(
    params.apiKeys,
    params.apiKey,
    params.settings?.geminiApiKeys,
    params.settings?.geminiApiKey
  );
  if (keys.length === 0) throw new Error(MSG_KEY_REQUIRED);
  return keys;
}

function resolveOpenRouterApiKeys(params: {
  apiKey?: string;
  apiKeys?: string[];
  settings?: Pick<AppSettings, "openRouterApiKey" | "openRouterApiKeys">;
}): string[] {
  const keys = dedupeKeys(
    params.apiKeys,
    params.apiKey,
    params.settings?.openRouterApiKeys,
    params.settings?.openRouterApiKey
  );
  if (keys.length === 0) throw new Error(MSG_OPENROUTER_KEY_REQUIRED);
  return keys;
}

function resolveFreeAiApiKeys(params: {
  apiKey?: string;
  apiKeys?: string[];
  settings?: Pick<AppSettings, "freeAiApiKey" | "freeAiApiKeys">;
}): string[] {
  const keys = dedupeKeys(
    params.apiKeys,
    params.apiKey,
    params.settings?.freeAiApiKeys,
    params.settings?.freeAiApiKey
  );
  if (keys.length === 0) throw new Error(MSG_FREEAI_KEY_REQUIRED);
  return keys;
}



interface CallWithKeyAndModelOptions {
  perModelTimeoutMs?: number;
  onStatus?: (message: string) => void;
  signal?: AbortSignal;
}

/**
 * Rotasi kunci lalu model: kunci tidak valid atau habis batas pemakaiannya
 * langsung pindah ke kunci berikutnya; layanan sibuk mengikuti urutan model
 * pada kunci yang sama, baru pindah kunci setelah model habis. Semua galat
 * akhir tetap berupa pesan ramah untuk pengguna.
 */
async function callWithKeyAndModelFallback<T>(
  keys: string[],
  fn: (key: string, model: string) => Promise<T>,
  options?: CallWithKeyAndModelOptions
): Promise<{ result: T; modelUsed: string; keyUsed: string }> {
  const perModelTimeoutMs = options?.perModelTimeoutMs ?? DEFAULT_TIMEOUT_MS;
  let lastError: unknown;
  // Kunci yang sudah ditandai tidak dapat dipakai dalam proses ini tidak
  // pernah dicoba lagi (index-based, tanpa menyimpan isi kunci).
  const deadKeyKinds = new Map<number, ApiErrorKind>();
  const rateLimitWaited = new Set<string>();

  for (let keyIndex = 0; keyIndex < keys.length; keyIndex++) {
    if (deadKeyKinds.has(keyIndex)) continue;
    if (options?.signal?.aborted) throw new Error(MSG_CANCELLED);
    const key = keys[keyIndex];
    const hasNextKey = keyIndex < keys.length - 1;
    for (let i = 0; i < GEMINI_MODEL_CHAIN.length; i++) {
      if (options?.signal?.aborted) throw new Error(MSG_CANCELLED);
      const model = GEMINI_MODEL_CHAIN[i];
      const isLastModel = i === GEMINI_MODEL_CHAIN.length - 1;
      const currentModelName = friendlyModelName(model);
      const nextModelName = !isLastModel
        ? friendlyModelName(GEMINI_MODEL_CHAIN[i + 1])
        : currentModelName;
      try {
        const result = await withTimeout(fn(key, model), perModelTimeoutMs);
        return { result, modelUsed: model, keyUsed: key };
      } catch (err) {
        lastError = err;
        if (options?.signal?.aborted || (err instanceof Error && err.message === MSG_CANCELLED)) {
          throw new Error(MSG_CANCELLED);
        }

        const classified = classifiedError(err);
        const kind = classified.kind;

        // Kunci invalid/izin atau kuota habis: kunci ini mati untuk proses
        // ini — langsung kunci berikutnya, tanpa model lain di kunci sama.
        if (isKeyUnusableKind(kind) || kind === "QUOTA_EXHAUSTED") {
          deadKeyKinds.set(keyIndex, kind);
          if (hasNextKey) {
            options?.onStatus?.(
              `Kunci #${keyIndex + 1} belum bisa dipakai, lanjut pakai kunci #${keyIndex + 2} (${currentModelName})...`
            );
          }
          break;
        }
        if (kind === "UNKNOWN_ERROR" && classified.status === 400) {
          throw toApiServiceError(err);
        }

        // Batas laju sesaat: model lain dulu (kuota bisa per-model); kunci
        // berikutnya setelah model habis; di kunci terakhir hormati
        // Retry-After sekali bila singkat.
        if (kind === "RATE_LIMITED") {
          if (options?.signal?.aborted) throw new Error(MSG_CANCELLED);
          if (!isLastModel) {
            options?.onStatus?.(
              `${currentModelName} lagi padat, pindah ke ${nextModelName} ya...`
            );
            continue;
          }
          if (hasNextKey) {
            options?.onStatus?.(
              `Kunci #${keyIndex + 1} lagi padat, lanjut pakai kunci #${keyIndex + 2} (${friendlyModelName(GEMINI_MODEL_CHAIN[0])})...`
            );
            break;
          }
          const waitKey = `${keyIndex}:${model}`;
          const waitMs = classified.retryAfterMs;
          if (
            !rateLimitWaited.has(waitKey) &&
            waitMs !== undefined &&
            waitMs >= 0 &&
            waitMs <= MAX_RATE_LIMIT_WAIT_MS
          ) {
            rateLimitWaited.add(waitKey);
            if (waitMs > 0) await sleep(waitMs, options?.signal);
            if (options?.signal?.aborted) throw new Error(MSG_CANCELLED);
            i--;
            continue;
          }
          throw toApiServiceError(err);
        }

        if (
          kind === "SERVICE_UNAVAILABLE" ||
          kind === "NETWORK_ERROR" ||
          isTimeoutError(err)
        ) {
          if (options?.signal?.aborted) throw new Error(MSG_CANCELLED);
          if (!isLastModel) {
            options?.onStatus?.(
              `${currentModelName} lagi padat, pindah ke ${nextModelName} ya...`
            );
            continue;
          }
          if (hasNextKey) {
            options?.onStatus?.(
              `Kunci #${keyIndex + 1} lagi sibuk, lanjut pakai kunci #${keyIndex + 2} (${friendlyModelName(GEMINI_MODEL_CHAIN[0])})...`
            );
            break;
          }
          throw toApiServiceError(err);
        }

        throw toApiServiceError(err);
      }
    }
  }

  const finalKind = dominantFinalKind([...deadKeyKinds.values()], lastError);
  throw new ApiServiceError(friendlyMessageForKind(finalKind, classifiedError(lastError).status), {
    kind: finalKind,
    status: classifiedError(lastError).status,
    providerCode: classifiedError(lastError).providerCode,
    retryAfterMs: classifiedError(lastError).retryAfterMs,
  });
}

function createClient(apiKey: string): GoogleGenAI {
  return new GoogleGenAI({ apiKey });
}

function inferMimeType(name: string, fallback: string): string {
  if (fallback && fallback !== "application/octet-stream") return fallback;
  const ext = name.toLowerCase().split(".").pop() ?? "";
  const map: Record<string, string> = {
    mp4: "video/mp4",
    mov: "video/quicktime",
    webm: "video/webm",
    mkv: "video/x-matroska",
    avi: "video/x-video",
    mp3: "audio/mpeg",
    wav: "audio/wav",
    m4a: "audio/mp4",
    ogg: "audio/ogg",
    aac: "audio/aac",
    flac: "audio/flac",
  };
  return map[ext] || fallback || "application/octet-stream";
}

async function blobToBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new Error(MSG_CANCELLED));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new Error(MSG_CANCELLED));
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

interface UploadedMedia {
  uri: string;
  name: string;
}

/**
 * Mengunggah rekaman lewat penyimpanan berkas, lalu menunggu sampai siap
 * dengan batas keras MAX_WAIT_READY_MS. Semua pesan ke pengguna berbahasa
 * sehari-hari, tanpa istilah teknis.
 */
async function uploadMediaAndWaitReady(
  ai: GoogleGenAI,
  media: Blob,
  mediaName: string,
  mimeType: string,
  onStatus?: (message: string) => void,
  signal?: AbortSignal
): Promise<UploadedMedia> {
  const kindWord = mimeType.startsWith("audio/") ? "audio" : "video";
  if (signal?.aborted) throw new Error(MSG_CANCELLED);
  onStatus?.("Oke, videonya diterima! Lagi diunggah dulu ya...");

  const fileToUpload =
    media instanceof File && media.type
      ? media
      : new File([media], mediaName || `rekaman.${kindWord}`, { type: mimeType });

  let uploaded: Awaited<ReturnType<typeof ai.files.upload>>;
  try {
    uploaded = await withTimeout(
      ai.files.upload({
        file: fileToUpload,
        config: {
          mimeType,
          displayName: mediaName || undefined,
          abortSignal: signal,
        },
      }),
      FILE_UPLOAD_TIMEOUT_MS
    );
  } catch (err) {
    if (signal?.aborted) throw new Error(MSG_CANCELLED);
    if (isTimeoutError(err)) throw new Error(MSG_FILE_NOT_READY);
    throw toPlainError(err);
  }

  const fileName = uploaded.name ?? "";
  const uriOf = (f: typeof uploaded) => f.uri ?? f.name ?? "";
  if (String(uploaded.state ?? "") === "ACTIVE" && uriOf(uploaded)) {
    return { uri: uriOf(uploaded), name: fileName };
  }
  if (String(uploaded.state ?? "") === "FAILED") {
    throw new Error(MSG_FILE_FAILED);
  }
  if (!fileName) throw new Error(MSG_FILE_FAILED);

  onStatus?.("Video sudah masuk, lagi disiapkan biar suara & gambarnya kebaca jelas...");
  const deadline = Date.now() + MAX_WAIT_READY_MS;
  for (;;) {
    if (signal?.aborted) throw new Error(MSG_CANCELLED);
    const remaining = deadline - Date.now();
    if (remaining <= 0) throw new Error(MSG_FILE_NOT_READY);
    await sleep(Math.min(FILE_POLL_INTERVAL_MS, remaining), signal);

    let current: typeof uploaded;
    try {
      current = await withTimeout(
        ai.files.get({ name: fileName, config: { abortSignal: signal } }),
        30_000
      );
    } catch (err) {
      if (signal?.aborted) throw new Error(MSG_CANCELLED);
      if (isAuthError(err) || errorStatus(err) === 400) throw toPlainError(err);
      // Gangguan sesaat saat memeriksa kesiapan: lanjutkan sampai batas waktu.
      continue;
    }
    const state = String(current.state ?? "");
    if (state === "ACTIVE") {
      const uri = uriOf(current);
      if (!uri) throw new Error(MSG_FILE_FAILED);
      return { uri, name: fileName };
    }
    if (state === "FAILED") throw new Error(MSG_FILE_FAILED);
  }
}

// ---------------------------------------------------------------------------
// Penilaian roleplay (satu kali proses): aturan tetap dulu,
// lalu skrip aktif & catatan penilai setelahnya.
// ---------------------------------------------------------------------------

interface ScriptLike {
  name: string;
  content: string;
}

export interface EvaluateRoleplayDirectParams {
  /** Kunci Gemini milik pengguna, misalnya dari pengaturan aplikasi. */
  apiKey?: string;
  /** Beberapa kunci: otomatis berganti saat satu kunci bermasalah/habis. */
  apiKeys?: string[];
  settings?: Pick<
    AppSettings,
    "geminiApiKey" | "geminiApiKeys" | "fastModeAudioOnly" | "unitName" | "slaLimit"
  >;
  media?: File | Blob | null;
  mediaName?: string;
  mediaMimeType?: string;
  note?: string;
  userNote?: string;
  role?: string;
  requestedRole?: string;
  selectedRole?: string;
  activeScripts?: ScriptLike[];
  unitName?: string;
  slaLimit?: string;
  durationHint?: string;
  /** Mode cepat: nilai suara & skrip saja, abaikan penilaian gambar/gerak. */
  audioOnlyFastMode?: boolean;
  audioOnly?: boolean;
  fastModeAudioOnly?: boolean;
  onStatus?: (message: string) => void;
  perModelTimeoutMs?: number;
  /** Batalkan proses (mis. keluar halaman) — dibersihkan dengan pesan ramah. */
  signal?: AbortSignal;
}

const STATIC_EVALUATION_RULES = `Anda adalah penilai roleplay layanan BRI yang objektif, teliti, dan konstruktif.
Tugas Anda menilai sesi roleplay layanan perbankan BRI (Teller, Customer Service/CS, Mantri, Satpam, atau UB) berdasarkan rekaman aktual dan panduan skrip aktif yang diberikan pada bagian setelah aturan ini.

URUTAN KERJA WAJIB (EVIDENCE-FIRST — SATU KALI PROSES):
LANGKAH 1 — TRANSKRIP VERBATIM DULU (WAJIB SEBELUM MENILAI):
- Isi field \`transcript\` terlebih dahulu: transkripsikan seluruh percakapan audio secara **verbatim, giliran demi giliran**, menangkap SEMUA pembicara yang terdengar (mis. \`Teller\`/\`CS\`/\`Satpam\`/\`UB\`, \`Nasabah\`, dan \`SOL\`).
- JANGAN PERNAH meringkas, memadatkan, atau memotong percakapan menjadi hanya 6-10 baris sorotan. Roleplay berdurasi 3-4 menit umumnya memiliki 25-60+ baris transkrip.
- JANGAN PERNAH menyalin, mengarang, atau melengkapi kalimat dari skrip/panduan yang diunggah. Skrip aktif HANYA digunakan pada LANGKAH 2.
- Gunakan timestamp \`[MM:SS]\` nyata yang sesuai dengan detik dimulainya setiap giliran bicara di audio. Jangan melompati jeda dialog yang terdengar.
- Jika ada kata yang tertutup suara bising atau tidak jelas, tulis \`[tidak terdengar jelas]\` alih-alih menebak dari skrip.

LANGKAH 2 — PENILAIAN CHECKLIST BERBASIS BUKTI TRANSKRIP:
- Isi field \`checklist\` HANYA berdasarkan bukti nyata yang benar-benar muncul di \`transcript\` LANGKAH 1 (bukan dari isi skrip).
- Setiap poin \`checklist\` yang dinilai terpenuhi (\`passed: true\`) atau terlewat (\`passed: false\`) WAJIB mencantumkan:
  - \`timestamp\`: waktu kejadian nyata \`MM:SS\` dari \`transcript\` (atau \`""\` bila benar-benar tidak ada).
  - \`note\`: kutipan verbatim dari \`transcript\` beserta \`[MM:SS]\`, mis. \`Bukti [00:12]: "Selamat pagi, saya..."\`. Untuk poin terlewat, sebutkan bukti ketiadaan atau segmen \`[MM:SS]\` terdekat.
- Jika audio tidak jelas (\`[tidak terdengar jelas]\`), terpotong, atau bukti tidak cukup untuk memastikan terpenuhi/terlewat, JANGAN menebak dari skrip: set \`passed: false\` dan awali \`note\` dengan \`"Perlu Cek Manual: "\` diikuti alasan singkat dan \`[MM:SS]\` terkait.
- Nilai ketepatan salam, penyebutan nama nasabah/staf, dan nominal transaksi secara eksplisit berdasarkan **transkrip aktual yang benar-benar terucap**, bukan berdasarkan isi skrip.

Aturan penilaian:
1. Gunakan Bahasa Indonesia yang profesional, lugas, dan mudah dipahami staf unit kerja.
2. Selalu rujuk waktu kejadian yang akurat dengan format [MM:SS] bila menilai rekaman atau bila transkrip mencantumkan waktu.
3. Bandingkan setiap tahapan dari transkrip aktual dengan skrip aktif dan batas waktu layanan yang diberikan.
4. Tetapkan status keseluruhan:
   - "Sesuai Standar": minimal 85% poin penilaian terpenuhi, tidak ada poin "Perlu Cek Manual" yang menentukan, dan batas waktu utama aman.
   - "Perlu Perbaikan": 60%-84% poin penilaian terpenuhi, atau ada batas waktu terlampaui / salam penting terlewat / poin "Perlu Cek Manual".
   - "Kurang Standar": kurang dari 60% poin penilaian terpenuhi, atau ada pelanggaran standar utama.
5. Bila mode hanya suara dipilih atau input hanya berupa teks, jelaskan pada catatan gambar & gerak bahwa penilaian tersebut dilewati sesuai mode yang dipilih.
6. Angka poin penilaian pada ringkasan angka harus cocok persis dengan jumlah terpenuhi/total dari daftar penilaian.
7. Jangan mengarang kejadian yang tidak terlihat/terdengar. Bila tidak terdengar, nyatakan tidak terdengar atau tulis \`[tidak terdengar jelas]\`.`;

const EVALUATION_SCHEMA = {
  type: "object",
  properties: {
    staffName: { type: "string", description: "Nama staf yang dinilai jika terdeteksi, atau 'Staf' jika tidak disebut." },
    role: { type: "string", description: "Role yang terdeteksi, mis. 'Teller', 'CS', 'Mantri', 'Satpam', atau 'Satpam CS'." },
    unitName: { type: "string", description: "Nama unit kerja BRI." },
    duration: { type: "string", description: "Durasi sesi dalam format MM:SS." },
    // Transcript ditempatkan sebelum checklist agar model menyelesaikan bukti verbatim terlebih dahulu.
    transcript: {
      type: "array",
      description: "LANGKAH 1: Transkrip lengkap verbatim giliran demi giliran untuk semua pembicara (Teller/CS/Satpam/UB, Nasabah, SOL) dengan timestamp [MM:SS] nyata. Jangan diringkas dan jangan disalin dari skrip.",
      items: {
        type: "object",
        properties: {
          timestamp: { type: "string" },
          speaker: { type: "string" },
          text: { type: "string" },
          flagged: { type: "boolean" },
        },
        required: ["timestamp", "speaker", "text"],
      },
    },
    checklist: {
      type: "array",
      description: "LANGKAH 2: Daftar poin penilaian sesuai skrip aktif (6-12 poin), wajib berlandaskan kutipan verbatim & [MM:SS] dari transcript.",
      items: {
        type: "object",
        properties: {
          item: { type: "string" },
          passed: { type: "boolean" },
          timestamp: {
            type: "string",
            description: "Timestamp bukti dari transcript dengan format MM:SS (kosongkan jika benar-benar tidak muncul).",
          },
          note: {
            type: "string",
            description: "Wajib berisi kutipan verbatim + [MM:SS] dari transcript (mis. Bukti [00:12]: \"...\"). Jika audio tidak jelas/bukti kurang, awali dengan \"Perlu Cek Manual: \".",
          },
        },
        required: ["item", "passed", "note"],
      },
    },
    overallStatus: {
      type: "string",
      enum: ["Sesuai Standar", "Perlu Perbaikan", "Kurang Standar"],
    },
    summary: { type: "string", description: "Ringkasan 2-3 kalimat tentang performa dan temuan utama berdasarkan bukti transkrip." },
    kpis: {
      type: "array",
      description: "Maksimal 3 metrik ringkas seperti batas waktu layanan dan poin penilaian.",
      items: {
        type: "object",
        properties: {
          label: { type: "string" },
          value: { type: "string" },
          status: { type: "string", enum: ["ok", "warning", "danger", "neutral"] },
        },
        required: ["label", "value", "status"],
      },
    },
    visualNotes: { type: "string", description: "Catatan kontak mata, senyum, sikap tubuh, atau alasan bila dilewati." },
    fullExplanation: { type: "string", description: "Penjelasan pembinaan lengkap dan langkah perbaikan yang konkret." },
  },
  required: [
    "staffName",
    "role",
    "unitName",
    "duration",
    "transcript",
    "checklist",
    "overallStatus",
    "summary",
    "kpis",
    "visualNotes",
    "fullExplanation",
  ],
} as const;

function safeParseJsonObject(rawText: string): unknown | null {
  const trimmed = rawText.trim();
  if (!trimmed) return null;
  try {
    return JSON.parse(trimmed);
  } catch {
    // Fallback untuk respons yang dibungkus pagar markdown atau teks pengantar.
  }
  const fenceMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
  if (fenceMatch?.[1]) {
    try {
      return JSON.parse(fenceMatch[1].trim());
    } catch {
      // Lanjut coba ekstrak kurung kurawal terluar.
    }
  }
  const firstBrace = trimmed.indexOf("{");
  const lastBrace = trimmed.lastIndexOf("}");
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    try {
      return JSON.parse(trimmed.slice(firstBrace, lastBrace + 1));
    } catch {
      return null;
    }
  }
  return null;
}

function normalizeEvaluation(raw: unknown, fallbackRole: string): EvaluationResult {
  const data = (raw ?? {}) as Partial<EvaluationResult>;
  const rawChecklist = Array.isArray(data.checklist) ? data.checklist : [];

  // Kompatibel mundur dengan evaluasi lama di IndexedDB sekaligus mendukung catatan bukti baru.
  const checklist: EvaluationResult["checklist"] = rawChecklist
    .filter((entry) => entry && typeof entry === "object")
    .map((entry) => {
      const rec = entry as unknown as Record<string, unknown>;
      const rawNote = typeof rec.note === "string" ? rec.note.trim() : "";
      const rawQuote = typeof rec.quote === "string" ? rec.quote.trim() : "";
      const rawStatus = typeof rec.status === "string" ? rec.status.trim() : "";
      const rawTs = typeof rec.timestamp === "string"
        ? rec.timestamp.replace(/^\[|\]$/g, "").trim()
        : "";
      const isManualCheck =
        /perlu cek manual/i.test(rawStatus) || /^perlu cek manual/i.test(rawNote);

      let note = rawNote;
      if (rawQuote && !note.includes(rawQuote)) {
        const tsPrefix = rawTs ? `[${rawTs}] ` : "";
        note = note ? `${note} (${tsPrefix}"${rawQuote}")` : `Bukti ${tsPrefix}"${rawQuote}"`;
      }
      if (isManualCheck && !/^perlu cek manual/i.test(note)) {
        note = note ? `Perlu Cek Manual: ${note}` : "Perlu Cek Manual: bukti audio kurang jelas atau belum lengkap.";
      }

      const passed = isManualCheck ? false : Boolean(rec.passed);
      return {
        item: String(rec.item ?? ""),
        passed,
        ...(rawTs ? { timestamp: rawTs } : {}),
        ...(note ? { note } : {}),
      };
    });

  const passed = checklist.filter((c) => c.passed).length;

  const statuses: EvaluationResult["overallStatus"][] = [
    "Sesuai Standar",
    "Perlu Perbaikan",
    "Kurang Standar",
  ];
  const overallStatus = statuses.includes(data.overallStatus as never)
    ? (data.overallStatus as EvaluationResult["overallStatus"])
    : passed / Math.max(checklist.length, 1) >= 0.85
      ? "Sesuai Standar"
      : passed / Math.max(checklist.length, 1) >= 0.6
        ? "Perlu Perbaikan"
        : "Kurang Standar";

  const kpis = (Array.isArray(data.kpis) ? data.kpis : []).map((kpi) => {
    const isChecklistKpi = /poin|checklist/i.test(kpi?.label ?? "");
    return {
      label: String(kpi?.label ?? ""),
      value: isChecklistKpi ? `${passed}/${checklist.length}` : String(kpi?.value ?? ""),
      status: (["ok", "warning", "danger", "neutral"].includes(kpi?.status as string)
        ? kpi.status
        : "neutral") as EvaluationResult["kpis"][number]["status"],
    };
  });

  const transcript: EvaluationResult["transcript"] = (
    Array.isArray(data.transcript) ? data.transcript : []
  )
    .filter((entry) => entry && typeof entry === "object")
    .map((entry) => ({
      timestamp: String(entry.timestamp ?? "").replace(/^\[|\]$/g, "").trim(),
      speaker: String(entry.speaker ?? ""),
      text: String(entry.text ?? ""),
      ...(typeof entry.flagged === "boolean" ? { flagged: entry.flagged } : {}),
    }));

  return {
    staffName: String(data.staffName || "Staf"),
    role: String(data.role || fallbackRole || "Otomatis"),
    unitName: String(data.unitName || ""),
    duration: String(data.duration || ""),
    overallStatus,
    summary: String(data.summary || ""),
    kpis,
    transcript,
    checklist,
    visualNotes: String(data.visualNotes || ""),
    fullExplanation: String(data.fullExplanation || ""),
  };
}

/**
 * Menilai satu roleplay dalam satu kali proses langsung dari peramban.
 * Mengembalikan hasil dengan bentuk yang sama seperti selama ini.
 */
export async function evaluateRoleplayDirect(
  params: EvaluateRoleplayDirectParams
): Promise<EvaluationResult> {
  const apiKeys = resolveGeminiApiKeys({
    apiKey: params.apiKey,
    apiKeys: params.apiKeys,
    settings: params.settings,
  });

  const audioOnlyFastMode = Boolean(
    params.audioOnlyFastMode ??
      params.audioOnly ??
      params.fastModeAudioOnly ??
      params.settings?.fastModeAudioOnly ??
      false
  );
  const note = (params.note ?? params.userNote ?? "").trim();
  const requestedRole = (
    params.role ??
    params.requestedRole ??
    params.selectedRole ??
    "Otomatis"
  ).trim();
  const unitName = (params.unitName ?? params.settings?.unitName ?? "Unit Sukorame").trim();
  const slaLimit = (params.slaLimit ?? params.settings?.slaLimit ?? "02:00").trim();
  const activeScripts = (params.activeScripts ?? []).slice(0, 10);

  if (!params.media && !note) {
    throw new Error(
      "Lampirkan rekaman roleplay atau tulis catatan/transkrip terlebih dahulu."
    );
  }

  // Bagian dinamis (skrip aktif, lalu catatan penilai) selalu setelah aturan tetap.
  const scriptsBlock =
    activeScripts.length > 0
      ? activeScripts
          .map((s, i) => `### Skrip Aktif ${i + 1}: ${s.name}\n${String(s.content ?? "").slice(0, 8000)}`)
          .join("\n\n")
      : "Tidak ada berkas skrip khusus yang diunggah. Gunakan standar umum kualitas layanan perbankan BRI (salam pembuka, verifikasi kebutuhan, solusi akurat sesuai batas waktu, tawaran bantuan lanjutan, dan salam penutup).";

  const mediaName =
    params.mediaName ??
    (params.media instanceof File ? params.media.name : "") ??
    "rekaman roleplay";
  const mimeType = params.media
    ? inferMimeType(mediaName, params.mediaMimeType ?? params.media.type)
    : "application/octet-stream";

  const dynamicPrompt = [
    `=== SKRIP & PANDUAN AKTIF ===`,
    scriptsBlock,
    ``,
    `=== DATA PENILAIAN (setelah skrip di atas) ===`,
    `- Role pilihan: ${requestedRole}`,
    `- Unit kerja: ${unitName}`,
    `- Target batas waktu layanan: ${slaLimit}`,
    `- Mode penilaian: ${audioOnlyFastMode ? "Mode Cepat (hanya suara & skrip, tanpa penilaian gambar/gerak)" : mimeType.startsWith("video/") ? "Lengkap (rekaman, suara & skrip)" : "Suara / teks & skrip"}`,
    params.durationHint ? `- Durasi rekaman: ${params.durationHint}` : "",
    params.media ? `- Nama berkas: ${mediaName}` : "- Input: catatan / skenario roleplay",
    note
      ? `- Catatan/instruksi tambahan penilai: ${note}`
      : "- Catatan tambahan: Evaluasi menyeluruh sesuai standar BRI.",
  ]
    .filter(Boolean)
    .join("\n");

  type TextPart = { type: "text"; text: string };
  type MediaPart =
    | { type: "video"; mime_type: string; data?: string; uri?: string }
    | { type: "audio"; mime_type: string; data?: string; uri?: string };

  // Rekaman selalu diunggah lewat penyimpanan berkas bila tersedia (termasuk
  // video besar), bukan ditempel sebagai data langsung, supaya tidak kena
  // batas ukuran data tempel. Data langsung hanya untuk berkas lain yang kecil.
  // Catatan: pada audioOnlyFastMode untuk file video, ekstraksi audio di sisi
  // browser tidak dilakukan (butuh ffmpeg), jadi video tetap diunggah utuh dan
  // prompt mengarahkan model menilai suara & skrip saja.
  const isVideoOrAudio =
    mimeType.startsWith("video/") || mimeType.startsWith("audio/");
  // Semua video/audio diunggah lewat penyimpanan berkas (bukan data tempel),
  // terutama berkas besar di atas 4 MB.
  const useFileApi = Boolean(params.media && isVideoOrAudio);
  const inlineBase64Data =
    params.media && !useFileApi ? await blobToBase64(params.media) : undefined;
  const perModelTimeoutMs = params.perModelTimeoutMs ?? EVALUATE_TIMEOUT_MS;
  let lastError: unknown;
  const deadKeyKinds = new Map<number, ApiErrorKind>();
  const rateLimitWaited = new Set<string>();

  for (let keyIndex = 0; keyIndex < apiKeys.length; keyIndex++) {
    if (deadKeyKinds.has(keyIndex)) continue;
    if (params.signal?.aborted) throw new Error(MSG_CANCELLED);
    const key = apiKeys[keyIndex];
    const hasNextKey = keyIndex < apiKeys.length - 1;
    const ai = createClient(key);
    let uploadedFileName: string | null = null;
    const keyInputContent: Array<TextPart | MediaPart> = [];

    try {
      if (params.media && useFileApi) {
        const uploaded = await uploadMediaAndWaitReady(
          ai,
          params.media,
          mediaName,
          mimeType,
          params.onStatus,
          params.signal
        );
        uploadedFileName = uploaded.name || null;
        if (mimeType.startsWith("audio/")) {
          keyInputContent.push({ type: "audio", mime_type: mimeType, uri: uploaded.uri });
        } else {
          keyInputContent.push({ type: "video", mime_type: mimeType, uri: uploaded.uri });
        }
      } else if (inlineBase64Data) {
        if (mimeType.startsWith("audio/")) {
          keyInputContent.push({ type: "audio", mime_type: mimeType, data: inlineBase64Data });
        } else if (mimeType.startsWith("video/")) {
          keyInputContent.push({ type: "video", mime_type: mimeType, data: inlineBase64Data });
        }
      }
      keyInputContent.push({ type: "text", text: dynamicPrompt });

      if (params.signal?.aborted) throw new Error(MSG_CANCELLED);
      params.onStatus?.(
        `Lagi dengerin percakapan & nyocokin skrip pakai ${friendlyModelName(GEMINI_MODEL_CHAIN[0])}...`
      );

      for (let i = 0; i < GEMINI_MODEL_CHAIN.length; i++) {
        if (params.signal?.aborted) throw new Error(MSG_CANCELLED);
        const model = GEMINI_MODEL_CHAIN[i];
        const isLastModel = i === GEMINI_MODEL_CHAIN.length - 1;
        const currentModelName = friendlyModelName(model);
        const nextModelName = !isLastModel
          ? friendlyModelName(GEMINI_MODEL_CHAIN[i + 1])
          : currentModelName;
        try {
          const result = await withTimeout(
            (async () => {
              if (params.signal?.aborted) throw new Error(MSG_CANCELLED);
              const interaction = await ai.interactions.create(
                {
                  model,
                  system_instruction: STATIC_EVALUATION_RULES,
                  input: keyInputContent,
                  store: false,
                  generation_config: {
                    max_output_tokens: 16384,
                  },
                  response_format: {
                    type: "text",
                    mime_type: "application/json",
                    schema: EVALUATION_SCHEMA,
                  },
                },
                { signal: params.signal }
              );
              if (params.signal?.aborted) throw new Error(MSG_CANCELLED);
              const rawText = interaction.output_text?.trim();
              if (!rawText) throw new RetryableError(MSG_EMPTY_RESULT);
              const parsed = safeParseJsonObject(rawText);
              if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
                throw new RetryableError(MSG_EMPTY_RESULT);
              }
              return normalizeEvaluation(parsed, requestedRole);
            })(),
            perModelTimeoutMs
          );
          return result;
        } catch (err) {
          lastError = err;
          if (params.signal?.aborted || (err instanceof Error && err.message === MSG_CANCELLED)) {
            throw new Error(MSG_CANCELLED);
          }

          const classified = classifiedError(err);
          const kind = classified.kind;

          // Kunci invalid/izin atau kuota habis: mati untuk proses ini.
          if (isKeyUnusableKind(kind) || kind === "QUOTA_EXHAUSTED") {
            deadKeyKinds.set(keyIndex, kind);
            if (hasNextKey) {
              params.onStatus?.(
                `Kunci #${keyIndex + 1} belum bisa dipakai, lanjut pakai kunci #${keyIndex + 2} (${currentModelName})...`
              );
            }
            break;
          }
          if (kind === "UNKNOWN_ERROR" && classified.status === 400) {
            throw toApiServiceError(err);
          }

          if (kind === "RATE_LIMITED") {
            if (!isLastModel) {
              params.onStatus?.(
                `${currentModelName} lagi padat, pindah ke ${nextModelName} ya...`
              );
              continue;
            }
            if (hasNextKey) {
              params.onStatus?.(
                `Kunci #${keyIndex + 1} lagi padat, lanjut pakai kunci #${keyIndex + 2} (${friendlyModelName(GEMINI_MODEL_CHAIN[0])})...`
              );
              break;
            }
            const waitKey = `${keyIndex}:${model}`;
            const waitMs = classified.retryAfterMs;
            if (
              !rateLimitWaited.has(waitKey) &&
              waitMs !== undefined &&
              waitMs >= 0 &&
              waitMs <= MAX_RATE_LIMIT_WAIT_MS
            ) {
              rateLimitWaited.add(waitKey);
              if (waitMs > 0) await sleep(waitMs, params.signal);
              i--;
              continue;
            }
            throw toApiServiceError(err);
          }

          if (
            kind === "SERVICE_UNAVAILABLE" ||
            kind === "NETWORK_ERROR" ||
            isTimeoutError(err)
          ) {
            if (!isLastModel) {
              params.onStatus?.(
                `${currentModelName} lagi padat, pindah ke ${nextModelName} ya...`
              );
              continue;
            }
            if (hasNextKey) {
              params.onStatus?.(
                `Kunci #${keyIndex + 1} lagi sibuk, lanjut pakai kunci #${keyIndex + 2} (${friendlyModelName(GEMINI_MODEL_CHAIN[0])})...`
              );
              break;
            }
            throw toApiServiceError(err);
          }

          throw toApiServiceError(err);
        }
      }
    } catch (err) {
      lastError = err;
      if (params.signal?.aborted || (err instanceof Error && err.message === MSG_CANCELLED)) {
        throw new Error(MSG_CANCELLED);
      }
      const classified = classifiedError(err);
      const kind = classified.kind;
      const rotatable =
        isKeyUnusableKind(kind) ||
        kind === "QUOTA_EXHAUSTED" ||
        kind === "RATE_LIMITED" ||
        kind === "SERVICE_UNAVAILABLE";
      if (hasNextKey && rotatable) {
        if (isKeyUnusableKind(kind) || kind === "QUOTA_EXHAUSTED") {
          deadKeyKinds.set(keyIndex, kind);
        }
        params.onStatus?.(
          `Kunci #${keyIndex + 1} belum bisa dipakai, lanjut pakai kunci #${keyIndex + 2} (${friendlyModelName(GEMINI_MODEL_CHAIN[0])})...`
        );
        continue;
      }
      // Pertahankan ApiServiceError (berjenis) dari tahap model; galat
      // tahap unggah yang tidak terklasifikasi diubah menjadi ramah.
      throw err instanceof ApiServiceError ? err : toApiServiceError(err);
    } finally {
      // Pembersihan terbaik saja: jangan gagalkan penilaian bila gagal menghapus.
      if (uploadedFileName) {
        try {
          await withTimeout(
            ai.files.delete({ name: uploadedFileName }),
            FILE_DELETE_TIMEOUT_MS
          );
        } catch {
          // Abaikan: berkas akan kedaluwarsa sendiri di sisi layanan.
        }
      }
    }
  }

  const finalKind = dominantFinalKind([...deadKeyKinds.values()], lastError);
  const lastClassified = classifiedError(lastError);
  throw new ApiServiceError(
    friendlyMessageForKind(finalKind, lastClassified.status),
    {
      kind: finalKind,
      status: lastClassified.status,
      providerCode: lastClassified.providerCode,
      retryAfterMs: lastClassified.retryAfterMs,
    }
  );
}

// ---------------------------------------------------------------------------
// Pertanyaan lanjutan atas hasil penilaian
// ---------------------------------------------------------------------------

export interface FollowUpDirectParams {
  apiKey?: string;
  /** Beberapa kunci: otomatis berganti saat satu kunci bermasalah/habis. */
  apiKeys?: string[];
  settings?: Pick<AppSettings, "geminiApiKey" | "geminiApiKeys">;
  session?: Pick<EvaluationSession, "evaluation"> | { evaluation: EvaluationResult };
  evaluation?: EvaluationResult;
  question: string;
  activeScripts?: ScriptLike[];
  onStatus?: (message: string) => void;
  perModelTimeoutMs?: number;
  signal?: AbortSignal;
}

const STATIC_FOLLOW_UP_RULES = `Anda adalah penilai roleplay BRI yang menjawab pertanyaan lanjutan mengenai hasil penilaian roleplay.
Jawab singkat, jelas, langsung ke inti, dan dalam Bahasa Indonesia yang santun.
Sebutkan waktu kejadian [MM:SS] persis dari data penilaian bila relevan.
Jangan mengarang informasi di luar data penilaian dan skrip yang diberikan setelah aturan ini.
Batasan cakupan ketat: jika pengguna menanyakan hal apa pun di luar evaluasi roleplay layanan BRI, skrip aktif, SLA, daftar penilaian, atau transkrip (termasuk teks acak/tidak jelas), jawab singkat dan sopan persis dengan kalimat ini:
"Maaf, saya hanya diprogram untuk membantu evaluasi dan tanya-jawab seputar roleplay layanan BRI berdasarkan video serta skrip aktif."`;

/** Menjawab satu pertanyaan lanjutan langsung dari peramban. */
export async function followUpDirect(
  params: FollowUpDirectParams
): Promise<string> {
  const apiKeys = resolveGeminiApiKeys({
    apiKey: params.apiKey,
    apiKeys: params.apiKeys,
    settings: params.settings,
  });

  const question = (params.question ?? "").trim();
  if (!question) throw new Error("Pertanyaan tidak boleh kosong.");
  const evaluation = params.evaluation ?? params.session?.evaluation;
  if (!evaluation) throw new Error("Data hasil penilaian tidak ditemukan.");
  if (params.signal?.aborted) throw new Error(MSG_CANCELLED);

  const scriptsContext =
    params.activeScripts && params.activeScripts.length > 0
      ? params.activeScripts
          .slice(0, 5)
          .map((s) => `- ${s.name}: ${String(s.content ?? "").slice(0, 2000)}`)
          .join("\n")
      : "Tidak ada skrip tambahan.";

  // Data hasil penilaian & pertanyaan selalu setelah aturan tetap.
  const dynamicPrompt = [
    `=== DATA HASIL PENILAIAN ===`,
    JSON.stringify(evaluation, null, 2),
    ``,
    `=== RINGKASAN SKRIP AKTIF ===`,
    scriptsContext,
    ``,
    `=== PERTANYAAN PENILAI ===`,
    question,
  ].join("\n");

  params.onStatus?.(
    `Lagi nyiapin jawaban pakai ${friendlyModelName(GEMINI_MODEL_CHAIN[0])}...`
  );

  const { result } = await callWithKeyAndModelFallback(
    apiKeys,
    async (key, model) => {
      if (params.signal?.aborted) throw new Error(MSG_CANCELLED);
      const ai = createClient(key);
      const interaction = await ai.interactions.create(
        {
          model,
          system_instruction: STATIC_FOLLOW_UP_RULES,
          input: dynamicPrompt,
          store: false,
        },
        { signal: params.signal }
      );
      if (params.signal?.aborted) throw new Error(MSG_CANCELLED);
      const answer = interaction.output_text?.trim();
      if (!answer) throw new RetryableError(MSG_EMPTY_RESULT);
      return answer;
    },
    {
      perModelTimeoutMs: params.perModelTimeoutMs ?? FOLLOW_UP_TIMEOUT_MS,
      onStatus: params.onStatus,
      signal: params.signal,
    }
  );

  return result;
}

// ---------------------------------------------------------------------------
// Pertanyaan lanjutan lewat OpenRouter (Nemotron 3.5 Lightning)
// ---------------------------------------------------------------------------

const PRIVACY_SETTINGS_STORAGE_KEYS = [
  "bri_roleplay_settings_v4",
  "bri_roleplay_settings_v3",
] as const;

const MSG_FREEAI_DISABLED =
  "FreeAI dimatikan demi keamanan data. Aktifkan di Pengaturan jika memang perlu.";

/**
 * Menyamarkan deretan angka panjang (8 digit ke atas: nomor rekening, NIK,
 * nomor HP) menjadi [DISAMARKAN] sebelum teks dikirim ke penyedia luar.
 * Tanggal ISO (YYYY-MM-DD) dan waktu pendek (MM:SS) tetap dibiarkan terbaca.
 */
export function redactSensitiveText(text: string): string {
  if (!text) return text;
  return text.replace(/(?<!\d)\+?(?:\d[ -]?){7,}\d(?!\d)/g, (match) => {
    if (/^\d{4}-\d{2}-\d{2}$/.test(match)) return match;
    const digitCount = match.replace(/\D/g, "").length;
    return digitCount >= 8 ? "[DISAMARKAN]" : match;
  });
}

function readPrivacyFlags(
  settings?: Pick<AppSettings, "enableFreeAiFollowUp" | "redactSensitiveNumbers">
): { enableFreeAiFollowUp: boolean; redactSensitiveNumbers: boolean } {
  let stored: Partial<AppSettings> = {};
  if (typeof window !== "undefined" && window.localStorage) {
    for (const key of PRIVACY_SETTINGS_STORAGE_KEYS) {
      try {
        const raw = window.localStorage.getItem(key);
        if (raw) {
          stored = JSON.parse(raw) as Partial<AppSettings>;
          break;
        }
      } catch {
        // Abaikan jika penyimpanan browser tidak terbaca.
      }
    }
  }
  const enableFreeAi =
    settings?.enableFreeAiFollowUp ?? stored.enableFreeAiFollowUp ?? false;
  const redactNumbers =
    settings?.redactSensitiveNumbers ?? stored.redactSensitiveNumbers ?? true;
  return {
    enableFreeAiFollowUp: enableFreeAi === true,
    redactSensitiveNumbers: redactNumbers !== false,
  };
}

export interface FollowUpWithOpenRouterParams {
  apiKey?: string;
  /** Beberapa kunci: otomatis berganti saat satu kunci bermasalah/habis. */
  apiKeys?: string[];
  settings?: Pick<
    AppSettings,
    "openRouterApiKey" | "openRouterApiKeys" | "redactSensitiveNumbers"
  >;
  session: Pick<EvaluationSession, "evaluation"> | { evaluation: EvaluationResult };
  scripts: ScriptLike[];
  question: string;
  signal?: AbortSignal;
  onStatus?: (message: string) => void;
  /** Alias opsional agar mudah dipakai pemanggil yang memakai nama lama. */
  evaluation?: EvaluationResult;
  activeScripts?: ScriptLike[];
}

/**
 * Menjawab pertanyaan lanjutan lewat OpenRouter dengan model
 * nvidia/nemotron-3.5-lightning:free, terbatas pada sesi penilaian aktif
 * dan skrip aktif yang diberikan. Jika beberapa kunci diisi, otomatis
 * berganti ke kunci berikutnya saat terjadi gangguan batas pemakaian,
 * layanan sibuk, atau kunci tidak valid.
 */
export async function followUpWithOpenRouter(
  params: FollowUpWithOpenRouterParams
): Promise<string> {
  const apiKeys = resolveOpenRouterApiKeys({
    apiKey: params.apiKey,
    apiKeys: params.apiKeys,
    settings: params.settings,
  });

  const question = (params.question ?? "").trim();
  if (!question) throw new Error("Pertanyaan tidak boleh kosong.");
  const evaluation = params.evaluation ?? params.session?.evaluation;
  if (!evaluation) throw new Error("Data hasil penilaian tidak ditemukan.");

  if (params.signal?.aborted) throw new Error(MSG_CANCELLED);

  const { redactSensitiveNumbers } = readPrivacyFlags(params.settings);
  const scripts = (params.scripts ?? params.activeScripts ?? []).slice(0, 5);
  const scriptsContext =
    scripts.length > 0
      ? scripts
          .map((s) => `- ${s.name}: ${String(s.content ?? "").slice(0, 2000)}`)
          .join("\n")
      : "Tidak ada skrip tambahan.";

  const rawContextPrompt = [
    `=== DATA HASIL PENILAIAN ===`,
    JSON.stringify(evaluation, null, 2),
    ``,
    `=== RINGKASAN SKRIP AKTIF ===`,
    scriptsContext,
    ``,
    `=== PERTANYAAN PENILAI ===`,
    question,
  ].join("\n");
  const contextPrompt = redactSensitiveNumbers
    ? redactSensitiveText(rawContextPrompt)
    : rawContextPrompt;

  let lastError: ApiServiceError = new ApiServiceError(MSG_OPENROUTER_NETWORK, {
    kind: "NETWORK_ERROR",
  });

  for (let keyIndex = 0; keyIndex < apiKeys.length; keyIndex++) {
    if (params.signal?.aborted) throw new Error(MSG_CANCELLED);
    const apiKey = apiKeys[keyIndex];
    const hasNextKey = keyIndex < apiKeys.length - 1;
    const orName = friendlyModelName(OPENROUTER_NEMOTRON_MODEL);
    if (keyIndex === 0) {
      params.onStatus?.(`Lagi nyiapin jawaban pakai ${orName}...`);
    }

    // Gabungkan sinyal pemanggil dengan batas waktu agar tidak menggantung.
    const controller = new AbortController();
    let timedOut = false;
    const onOuterAbort = () => controller.abort();
    if (params.signal) {
      if (params.signal.aborted) controller.abort();
      else params.signal.addEventListener("abort", onOuterAbort, { once: true });
    }
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, FOLLOW_UP_TIMEOUT_MS);

    try {
      let response: Response;
      try {
        response = await fetch("https://openrouter.ai/api/v1/chat/completions", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${apiKey}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            model: OPENROUTER_NEMOTRON_MODEL,
            messages: [
              { role: "system", content: STATIC_FOLLOW_UP_RULES },
              { role: "user", content: contextPrompt },
            ],
          }),
          signal: controller.signal,
        });
      } catch (err) {
        if (params.signal?.aborted) throw new Error(MSG_CANCELLED);
        if (timedOut) {
          lastError = new ApiServiceError(MSG_OPENROUTER_RATE_LIMIT, {
            kind: "SERVICE_UNAVAILABLE",
          });
          if (hasNextKey) {
            params.onStatus?.(
              `Kunci #${keyIndex + 1} lagi sibuk, lanjut pakai kunci #${keyIndex + 2} (${orName})...`
            );
            continue;
          }
          throw lastError;
        }
        const networkError = new ApiServiceError(MSG_OPENROUTER_NETWORK, {
          kind: "NETWORK_ERROR",
        });
        (networkError as { cause?: unknown }).cause = err;
        throw networkError;
      }

      if (!response.ok) {
        // Badan dibaca hanya untuk klasifikasi internal (kuota vs laju vs
        // invalid); pesan ke pengguna selalu ramah dan generik.
        let bodyText = "";
        try {
          bodyText = await response.text();
        } catch {
          // Abaikan: status HTTP sudah cukup sebagai penanda kegagalan.
        }
        lastError = providerErrorFromResponse(
          response.status,
          bodyText,
          response.headers.get("retry-after"),
          {
            invalid: MSG_OPENROUTER_KEY_INVALID,
            busy: MSG_OPENROUTER_RATE_LIMIT,
            network: MSG_OPENROUTER_NETWORK,
          }
        );
        if (hasNextKey && shouldRotateProviderKey(lastError.kind)) {
          params.onStatus?.(
            `Kunci #${keyIndex + 1} belum bisa dipakai, lanjut pakai kunci #${keyIndex + 2} (${orName})...`
          );
          continue;
        }
        throw lastError;
      }

      let data: {
        choices?: Array<{
          message?: {
            content?: string | Array<{ type?: string; text?: string }>;
          };
        }>;
      };
      try {
        data = (await response.json()) as typeof data;
      } catch {
        throw new Error(MSG_OPENROUTER_EMPTY);
      }

      const content = data.choices?.[0]?.message?.content;
      const answer =
        typeof content === "string"
          ? content.trim()
          : Array.isArray(content)
            ? content
                .map((part) => (typeof part?.text === "string" ? part.text : ""))
                .join("")
                .trim()
            : "";
      if (!answer) throw new Error(MSG_OPENROUTER_EMPTY);
      return answer;
    } finally {
      clearTimeout(timer);
      if (params.signal) params.signal.removeEventListener("abort", onOuterAbort);
    }
  }

  throw lastError;
}

// ---------------------------------------------------------------------------
// Pertanyaan lanjutan lewat FreeAI (cadangan kedua setelah OpenRouter)
// ---------------------------------------------------------------------------

export interface FollowUpWithFreeAiParams {
  apiKey?: string;
  /** Beberapa kunci: otomatis berganti saat satu kunci bermasalah/habis. */
  apiKeys?: string[];
  settings?: Pick<
    AppSettings,
    | "freeAiApiKey"
    | "freeAiApiKeys"
    | "enableFreeAiFollowUp"
    | "redactSensitiveNumbers"
  >;
  session: Pick<EvaluationSession, "evaluation"> | { evaluation: EvaluationResult };
  scripts: ScriptLike[];
  question: string;
  signal?: AbortSignal;
  onStatus?: (message: string) => void;
  /** Alias opsional agar mudah dipakai pemanggil yang memakai nama lama. */
  evaluation?: EvaluationResult;
  activeScripts?: ScriptLike[];
}

/**
 * Menjawab pertanyaan lanjutan lewat FreeAI (https://www.freeai.com) dengan
 * model auto/coding:free sebagai cadangan kedua setelah OpenRouter sebelum
 * beralih ke Gemini. Jika beberapa kunci diisi, otomatis berganti ke kunci
 * berikutnya saat terjadi batas pemakaian, layanan sibuk, atau kunci tidak
 * valid.
 */
export async function followUpWithFreeAi(
  params: FollowUpWithFreeAiParams
): Promise<string> {
  const { enableFreeAiFollowUp, redactSensitiveNumbers } = readPrivacyFlags(
    params.settings
  );
  if (!enableFreeAiFollowUp) {
    throw new ApiServiceError(MSG_FREEAI_DISABLED, {
      kind: "SERVICE_UNAVAILABLE",
    });
  }

  const apiKeys = resolveFreeAiApiKeys({
    apiKey: params.apiKey,
    apiKeys: params.apiKeys,
    settings: params.settings,
  });

  const question = (params.question ?? "").trim();
  if (!question) throw new Error("Pertanyaan tidak boleh kosong.");
  const evaluation = params.evaluation ?? params.session?.evaluation;
  if (!evaluation) throw new Error("Data hasil penilaian tidak ditemukan.");

  if (params.signal?.aborted) throw new Error(MSG_CANCELLED);

  const scripts = (params.scripts ?? params.activeScripts ?? []).slice(0, 5);
  const scriptsContext =
    scripts.length > 0
      ? scripts
          .map((s) => `- ${s.name}: ${String(s.content ?? "").slice(0, 2000)}`)
          .join("\n")
      : "Tidak ada skrip tambahan.";

  const rawContextPrompt = [
    `=== DATA HASIL PENILAIAN ===`,
    JSON.stringify(evaluation, null, 2),
    ``,
    `=== RINGKASAN SKRIP AKTIF ===`,
    scriptsContext,
    ``,
    `=== PERTANYAAN PENILAI ===`,
    question,
  ].join("\n");
  const contextPrompt = redactSensitiveNumbers
    ? redactSensitiveText(rawContextPrompt)
    : rawContextPrompt;

  let lastError: ApiServiceError = new ApiServiceError(MSG_FREEAI_NETWORK, {
    kind: "NETWORK_ERROR",
  });

  for (let keyIndex = 0; keyIndex < apiKeys.length; keyIndex++) {
    if (params.signal?.aborted) throw new Error(MSG_CANCELLED);
    const apiKey = apiKeys[keyIndex];
    const hasNextKey = keyIndex < apiKeys.length - 1;
    const freeAiName = friendlyModelName(FREEAI_MODEL);
    if (keyIndex === 0) {
      params.onStatus?.(`Lagi nyiapin jawaban pakai ${freeAiName}...`);
    }

    const controller = new AbortController();
    let timedOut = false;
    const onOuterAbort = () => controller.abort();
    if (params.signal) {
      if (params.signal.aborted) controller.abort();
      else params.signal.addEventListener("abort", onOuterAbort, { once: true });
    }
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, FOLLOW_UP_TIMEOUT_MS);

    try {
      let response: Response;
      try {
        response = await fetch("/api/freeai?action=chat", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${apiKey}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            model: FREEAI_MODEL,
            messages: [
              { role: "system", content: STATIC_FOLLOW_UP_RULES },
              { role: "user", content: contextPrompt },
            ],
          }),
          signal: controller.signal,
        });
      } catch (err) {
        if (params.signal?.aborted) throw new Error(MSG_CANCELLED);
        if (timedOut) {
          lastError = new ApiServiceError(MSG_FREEAI_RATE_LIMIT, {
            kind: "SERVICE_UNAVAILABLE",
          });
          if (hasNextKey) {
            params.onStatus?.(
              `Kunci #${keyIndex + 1} lagi sibuk, lanjut pakai kunci #${keyIndex + 2} (${freeAiName})...`
            );
            continue;
          }
          throw lastError;
        }
        const networkError = new ApiServiceError(MSG_FREEAI_NETWORK, {
          kind: "NETWORK_ERROR",
        });
        (networkError as { cause?: unknown }).cause = err;
        throw networkError;
      }

      if (!response.ok) {
        let errorBody = "";
        try {
          errorBody = await response.text();
        } catch {
          // Abaikan: status HTTP sudah cukup sebagai penanda kegagalan.
        }
        lastError = providerErrorFromResponse(
          response.status,
          errorBody,
          response.headers.get("retry-after"),
          {
            invalid: MSG_FREEAI_KEY_INVALID,
            busy: MSG_FREEAI_RATE_LIMIT,
            network: MSG_FREEAI_NETWORK,
          }
        );
        if (hasNextKey && shouldRotateProviderKey(lastError.kind)) {
          params.onStatus?.(
            `Kunci #${keyIndex + 1} belum bisa dipakai, lanjut pakai kunci #${keyIndex + 2} (${freeAiName})...`
          );
          continue;
        }
        throw lastError;
      }

      let data: {
        choices?: Array<{
          message?: {
            content?: string | Array<{ type?: string; text?: string }>;
          };
        }>;
      };
      try {
        data = (await response.json()) as typeof data;
      } catch {
        throw new Error(MSG_FREEAI_EMPTY);
      }

      const content = data.choices?.[0]?.message?.content;
      const answer =
        typeof content === "string"
          ? content.trim()
          : Array.isArray(content)
            ? content
                .map((part) => (typeof part?.text === "string" ? part.text : ""))
                .join("")
                .trim()
            : "";
      if (!answer) throw new Error(MSG_FREEAI_EMPTY);
      return answer;
    } finally {
      clearTimeout(timer);
      if (params.signal) params.signal.removeEventListener("abort", onOuterAbort);
    }
  }

  throw lastError;
}

// ---------------------------------------------------------------------------
// Tes cepat status semua kunci (tanpa memakan kuota chat)
// ---------------------------------------------------------------------------

export type KeyTestResult = {
  provider: "gemini" | "openrouter" | "freeai";
  key: string;
  masked: string;
  ok: boolean;
  status: "active" | "rate_limited" | "invalid" | "error";
  label: string;
};

const KEY_TEST_TIMEOUT_MS = 10_000;

function maskKeyForTest(key: string): string {
  const trimmed = key.trim();
  if (trimmed.length <= 6) return "••••";
  if (trimmed.length <= 10) return `${trimmed.slice(0, 2)}••••${trimmed.slice(-2)}`;
  return `${trimmed.slice(0, 4)}••••${trimmed.slice(-4)}`;
}

async function testSingleApiKey(
  provider: KeyTestResult["provider"],
  key: string
): Promise<KeyTestResult> {
  const masked = maskKeyForTest(key);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), KEY_TEST_TIMEOUT_MS);

  try {
    let url: string;
    const headers: Record<string, string> = {};

    if (provider === "gemini") {
      url = "https://generativelanguage.googleapis.com/v1beta/models";
      headers["x-goog-api-key"] = key;
    } else if (provider === "openrouter") {
      url = "https://openrouter.ai/api/v1/auth/key";
      headers.Authorization = `Bearer ${key}`;
    } else {
      url = "/api/freeai?action=models";
      headers.Authorization = `Bearer ${key}`;
    }

    const response = await fetch(url, {
      method: "GET",
      headers,
      signal: controller.signal,
    });

    if (response.ok) {
      return {
        provider,
        key,
        masked,
        ok: true,
        status: "active",
        label: "Aktif",
      };
    }

    // Klasifikasi dari badan tanggapan (bukan status semata): 429 polos
    // belum tentu kuota habis.
    let bodyText = "";
    try {
      bodyText = await response.text();
    } catch {
      // Abaikan: klasifikasi tetap memakai status & header.
    }
    const classified = classifyApiError(null, {
      status: response.status,
      bodyText,
      retryAfter: response.headers.get("retry-after"),
    });
    if (classified.kind === "INVALID_KEY" || classified.kind === "PERMISSION_OR_BILLING_ERROR") {
      return {
        provider,
        key,
        masked,
        ok: false,
        status: "invalid",
        label: "Tidak Valid",
      };
    }
    if (classified.kind === "QUOTA_EXHAUSTED") {
      return {
        provider,
        key,
        masked,
        ok: false,
        status: "rate_limited",
        label: "Kuota Habis",
      };
    }
    if (
      classified.kind === "RATE_LIMITED" ||
      classified.kind === "SERVICE_UNAVAILABLE"
    ) {
      return {
        provider,
        key,
        masked,
        ok: false,
        status: "rate_limited",
        label: "Limit / Sibuk",
      };
    }

    return {
      provider,
      key,
      masked,
      ok: false,
      status: "error",
      label: "Gagal Cek",
    };
  } catch {
    return {
      provider,
      key,
      masked,
      ok: false,
      status: "error",
      label: "Gagal Cek",
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function testAllApiKeys(params: {
  geminiKeys?: string[];
  openRouterKeys?: string[];
  freeAiKeys?: string[];
}): Promise<KeyTestResult[]> {
  const tasks: Array<Promise<KeyTestResult>> = [];
  for (const key of normalizeApiKeys(params.geminiKeys)) {
    tasks.push(testSingleApiKey("gemini", key));
  }
  for (const key of normalizeApiKeys(params.openRouterKeys)) {
    tasks.push(testSingleApiKey("openrouter", key));
  }
  for (const key of normalizeApiKeys(params.freeAiKeys)) {
    tasks.push(testSingleApiKey("freeai", key));
  }
  if (tasks.length === 0) return [];
  const settled = await Promise.allSettled(tasks);
  return settled
    .filter(
      (item): item is PromiseFulfilledResult<KeyTestResult> =>
        item.status === "fulfilled"
    )
    .map((item) => item.value);
}
