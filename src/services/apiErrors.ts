/**
 * Klasifikasi galat layanan AI berbasis status HTTP, kode provider, dan isi
 * badan tanggapan — bukan sekadar kode status. HTTP 429 saja tidak selalu
 * berarti kuota habis; bisa jadi batas laju sesaat (RATE_LIMITED).
 */

export type ApiErrorKind =
  | "QUOTA_EXHAUSTED"
  | "RATE_LIMITED"
  | "INVALID_KEY"
  | "PERMISSION_OR_BILLING_ERROR"
  | "SERVICE_UNAVAILABLE"
  | "NETWORK_ERROR"
  | "UNKNOWN_ERROR";

export interface ClassifiedApiError {
  kind: ApiErrorKind;
  status?: number;
  /** Kode dari provider (internal saja, tidak ditampilkan ke pengguna). */
  providerCode?: string;
  retryAfterMs?: number;
}

/** Galat ramah-pengguna yang tetap membawa jenis klasifikasinya untuk UI. */
export class ApiServiceError extends Error {
  readonly kind: ApiErrorKind;
  readonly status?: number;
  readonly providerCode?: string;
  readonly retryAfterMs?: number;
  constructor(message: string, classified: ClassifiedApiError) {
    super(message);
    this.name = "ApiServiceError";
    this.kind = classified.kind;
    this.status = classified.status;
    this.providerCode = classified.providerCode;
    this.retryAfterMs = classified.retryAfterMs;
  }
}

export function getApiErrorKind(err: unknown): ApiErrorKind | undefined {
  if (err instanceof ApiServiceError) return err.kind;
  if (err && typeof err === "object") {
    const kind = (err as { kind?: unknown }).kind;
    if (typeof kind === "string" && API_ERROR_KINDS.has(kind as ApiErrorKind)) {
      return kind as ApiErrorKind;
    }
    // Galat mentah dari provider: klasifikasikan sekilas agar pemanggil
    // tetap bisa membedakan kuota/invalid tanpa menyentuh pesan mentah.
    return classifyApiError(err).kind;
  }
  return undefined;
}

const API_ERROR_KINDS = new Set<ApiErrorKind>([
  "QUOTA_EXHAUSTED",
  "RATE_LIMITED",
  "INVALID_KEY",
  "PERMISSION_OR_BILLING_ERROR",
  "SERVICE_UNAVAILABLE",
  "NETWORK_ERROR",
  "UNKNOWN_ERROR",
]);

type AnyRecord = Record<string, unknown>;

function record(v: unknown): AnyRecord | undefined {
  return v && typeof v === "object" ? (v as AnyRecord) : undefined;
}

function stringProp(obj: AnyRecord | undefined, key: string): string {
  const v = obj?.[key];
  return typeof v === "string" ? v : "";
}

/** Kumpulkan teks/status/kode dari berbagai bentuk galat provider & fetch. */
function collectSignals(err: unknown): {
  status?: number;
  texts: string[];
  providerCode?: string;
} {
  const texts: string[] = [];
  let status: number | undefined;
  let providerCode: string | undefined;

  const visit = (value: unknown, depth: number) => {
    if (value === null || value === undefined || depth > 4) return;
    if (typeof value === "string") {
      texts.push(value);
      return;
    }
    const obj = record(value);
    if (!obj) return;
    for (const field of ["status", "statusCode", "httpStatus", "code"]) {
      const raw = obj[field];
      const n =
        typeof raw === "number"
          ? raw
          : typeof raw === "string" && /^\d{3}$/.test(raw.trim())
            ? Number(raw)
            : NaN;
      if (status === undefined && Number.isFinite(n) && n >= 100 && n < 600) {
        status = n;
      }
      if (field === "code" && typeof raw === "string" && raw.trim()) {
        providerCode ??= raw.trim();
      }
    }
    if (typeof obj.status === "string" && obj.status.trim()) {
      providerCode ??= obj.status.trim();
    }
    for (const field of ["name", "message", "statusText", "reason", "type"]) {
      const t = stringProp(obj, field);
      if (t) texts.push(t);
    }
    if (Array.isArray(obj.details)) {
      for (const d of obj.details) visit(d, depth + 1);
    }
    for (const field of ["error", "response", "body", "data", "cause"]) {
      if (obj[field] !== undefined) visit(obj[field], depth + 1);
    }
  };

  if (err instanceof Error) texts.push(err.name, err.message);
  visit(err, 0);
  // Badan tanggapan JSON (fetch OpenRouter/FreeAI/Gemini key-test) diurai
  // pemanggil menjadi teks; teruskan juga sebagai sinyal.
  const joined = texts.join(" ").slice(0, 4000);
  return { status, texts: [joined], providerCode };
}

function findStatusInText(text: string): number | undefined {
  const m = text.match(/\b(400|401|402|403|404|408|409|422|429|500|502|503|504)\b/);
  return m ? Number(m[1]) : undefined;
}

/** Durasi ala Google ("41s", "1.5m") atau header Retry-After (detik/tanggal). */
export function parseRetryAfterMs(value: string | null | undefined): number | undefined {
  if (!value) return undefined;
  const trimmed = value.trim();
  if (/^\d+$/.test(trimmed)) return Number(trimmed) * 1000;
  const dur = trimmed.match(/^(\d+(?:\.\d+)?)(ms|s|m|h)$/i);
  if (dur) {
    const n = Number(dur[1]);
    const mult = { ms: 1, s: 1000, m: 60_000, h: 3_600_000 }[dur[2].toLowerCase() as "s"];
    return Math.round(n * (mult ?? 1000));
  }
  const date = Date.parse(trimmed);
  if (!Number.isNaN(date)) return Math.max(0, date - Date.now());
  return undefined;
}

function extractRetryAfterMs(err: unknown, text: string): number | undefined {
  // Dari header fetch bila tersedia.
  const headers = record(err)?.headers ?? record(record(err)?.response)?.headers;
  const get =
    headers && typeof (headers as { get?: unknown }).get === "function"
      ? (headers as { get: (n: string) => string | null }).get.bind(headers)
      : undefined;
  const headerValue = get
    ? get("retry-after") ?? get("Retry-After")
    : typeof record(headers)?.["retry-after"] === "string"
      ? (record(headers)?.["retry-after"] as string)
      : undefined;
  const fromHeader = parseRetryAfterMs(headerValue);
  if (fromHeader !== undefined) return fromHeader;

  // Dari rincian RetryInfo Google: "retryDelay":"41s"
  const info = text.match(/retryDelay["']?\s*[:=]\s*["']?(\d+(?:\.\d+)?(?:ms|s|m|h))/i);
  if (info) return parseRetryAfterMs(info[1]);
  // Dari pesan bebas: "retry after 30 seconds" / "try again in 30s".
  const prose = text.match(
    /(?:retry(?:\s+after|\s+in)?|try again in)\s+(\d+(?:\.\d+)?)\s*(ms|s|sec|seconds?|m|min|minutes?|h|hours?)\b/i
  );
  if (prose) {
    const mult: Record<string, number> = {
      ms: 1, s: 1000, sec: 1000, second: 1000, seconds: 1000,
      m: 60_000, min: 60_000, minute: 60_000, minutes: 60_000,
      h: 3_600_000, hour: 3_600_000, hours: 3_600_000,
    };
    return Math.round(Number(prose[1]) * (mult[prose[2].toLowerCase()] ?? 1000));
  }
  return undefined;
}

const RE_INVALID_KEY =
  /api[_ ]?key[_ ]?(invalid|not valid|rejected)|invalid.*api[_ ]?key|incorrect api key|invalid authentication|unauthenticated|api_key_invalid|invalid[_ ]?x-api-key/i;
const RE_BILLING_PERMISSION =
  /billing|insufficient.*(?:credit|fund|balance|quota)|payment required|service[_ ]disabled|api.*not enabled|has not been used|permission denied|permission_denied|does not have permission|forbidden/i;
const RE_QUOTA_EXPLICIT =
  /quota[_ ]?(exceeded|exhausted|limit)|exceeded.*quota|insufficient_quota|out of (?:credits?|quota)|credit balance|insufficient.*credits?|quota.*(?:habis|penuh)|daily.*quota|monthly.*quota|total.*quota.*exceeded/i;
const RE_RATE_LIMIT_EXPLICIT =
  /rate[_ ]?(limit|limit_exceeded)|too many requests|requests per (?:minute|second)|per[- ]minute|resource_exhausted|rateLimitExceeded/i;

/**
 * Klasifikasikan galat provider. Urutan penting: sinyal eksplisit dari badan
 * tanggapan didahulukan atas status. 429 polos → RATE_LIMITED (bukan kuota).
 * `hints.bodyText`/`hints.status`/`hints.retryAfter` untuk respons fetch yang
 * sudah dibaca pemanggil.
 */
export function classifyApiError(
  err: unknown,
  hints?: { status?: number; bodyText?: string; retryAfter?: string | null }
): ClassifiedApiError {
  const { status: sigStatus, texts, providerCode } = collectSignals(err);
  const text = [texts[0] ?? "", hints?.bodyText ?? ""].join(" ").slice(0, 6000);
  const lower = text.toLowerCase();
  const status = hints?.status ?? sigStatus ?? findStatusInText(text);
  const retryAfterMs =
    parseRetryAfterMs(hints?.retryAfter) ?? extractRetryAfterMs(err, text);
  const has = (re: RegExp) => re.test(text);

  // 1) Kunci tidak valid (termasuk Gemini 400 API_KEY_INVALID).
  if (has(RE_INVALID_KEY) || status === 401) {
    return { kind: "INVALID_KEY", status, providerCode, retryAfterMs };
  }

  // 2) Kuota eksplisit habis. Bedakan kuota per-model Google lewat quotaId:
  //    PerMinute/PerSecond → laju sesaat; PerDay/PerMonth/total → kuota habis.
  const quotaId = lower.match(/quotaid["']?\s*[:=]\s*["']?([a-z0-9_.-]+)/i)?.[1] ?? "";
  const perMinute = /perminute|persecond|per[- ]minute|rate_limit/i.test(quotaId);
  if (!perMinute && (has(RE_QUOTA_EXPLICIT) || (/quota_?id/.test(lower) && /perday|permonth|monthly|dailymonth/.test(quotaId)))) {
    return { kind: "QUOTA_EXHAUSTED", status, providerCode, retryAfterMs };
  }
  if (status === 402 || (/insufficient_quota|billing/i.test(lower) && /(quota|credit|balance|exceeded|insufficient)/.test(lower))) {
    return { kind: "QUOTA_EXHAUSTED", status, providerCode, retryAfterMs };
  }

  // 3) Izin/tagihan (403 non-kunci-invalid, 402 sisa).
  if (has(RE_BILLING_PERMISSION) && (status === 402 || status === 403)) {
    return { kind: "PERMISSION_OR_BILLING_ERROR", status, providerCode, retryAfterMs };
  }
  if (status === 403) {
    return { kind: "PERMISSION_OR_BILLING_ERROR", status, providerCode, retryAfterMs };
  }

  // 4) Batas laju sesaat: 429 tanpa sinyal kuota yang jelas.
  if (status === 429 || has(RE_RATE_LIMIT_EXPLICIT)) {
    return { kind: "RATE_LIMITED", status, providerCode, retryAfterMs };
  }
  if (/quota/i.test(lower)) {
    // Kata "quota" tanpa konteks habis/laju di atas: perlakukan sebagai
    // kuota hanya bila statusnya 429 (sudah ditangani) — selain itu laju.
    return { kind: "RATE_LIMITED", status, providerCode, retryAfterMs };
  }

  // 5) Layanan sibuk/gangguan sisi provider + timeout.
  if (
    (status !== undefined && status >= 500) ||
    /\btimeout\b|timed\s*out|deadline|overloaded|high demand|service unavailable|unavailable|try again later/i.test(text)
  ) {
    return { kind: "SERVICE_UNAVAILABLE", status, providerCode, retryAfterMs };
  }

  // 6) Gangguan jaringan/urutan fetch.
  if (
    err instanceof TypeError ||
    /failed to fetch|networkerror|network error|fetch failed|load failed|connection (?:reset|closed|refused)|econnreset|enotfound|err_network|net::/i.test(text)
  ) {
    return { kind: "NETWORK_ERROR", status, providerCode, retryAfterMs };
  }

  return { kind: "UNKNOWN_ERROR", status, providerCode, retryAfterMs };
}

export function isKeyUnusableKind(kind: ApiErrorKind): boolean {
  return kind === "INVALID_KEY" || kind === "PERMISSION_OR_BILLING_ERROR";
}

export function isKeyExhaustedKind(kind: ApiErrorKind): boolean {
  return kind === "QUOTA_EXHAUSTED";
}
