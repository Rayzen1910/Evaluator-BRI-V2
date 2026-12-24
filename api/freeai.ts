const FREEAI_BASE_URL = "https://www.freeai.com/api/v1";
const ALLOWED_ORIGINS = new Set(["https://evaluator-bri-v2.vercel.app"]);
const MAX_BODY_BYTES = 64 * 1024;
const RATE_LIMIT_MAX = 30;
const RATE_LIMIT_WINDOW_MS = 60_000;

const ipHits = new Map<string, { count: number; resetAt: number }>();

interface ApiRequest {
  method?: string;
  query?: Record<string, string | string[] | undefined>;
  headers: Record<string, string | string[] | undefined>;
  body?: unknown;
}

interface ApiResponse {
  status(code: number): ApiResponse;
  json(body: unknown): ApiResponse | void;
  setHeader?(name: string, value: string): ApiResponse | void;
}

function getHeader(
  headers: Record<string, string | string[] | undefined>,
  name: string
): string {
  const value = headers[name] ?? headers[name.toLowerCase()];
  if (Array.isArray(value)) return value[0] ?? "";
  return typeof value === "string" ? value : "";
}

function getAction(query?: Record<string, string | string[] | undefined>): string {
  const raw = query?.action;
  if (Array.isArray(raw)) return (raw[0] ?? "").trim();
  return typeof raw === "string" ? raw.trim() : "";
}

function isAllowedOrigin(value: string): boolean {
  if (!value) return false;
  try {
    const parsed = new URL(value);
    if (ALLOWED_ORIGINS.has(parsed.origin)) return true;
    return (
      parsed.protocol === "http:" &&
      (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1")
    );
  } catch {
    return false;
  }
}

function getClientIp(
  headers: Record<string, string | string[] | undefined>
): string {
  const forwarded = getHeader(headers, "x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0].trim() || "unknown";
  return getHeader(headers, "x-real-ip").trim() || "unknown";
}

function checkRateLimit(ip: string): { allowed: boolean; retryAfterSec: number } {
  const now = Date.now();
  const entry = ipHits.get(ip);
  if (!entry || now >= entry.resetAt) {
    if (ipHits.size > 500) {
      for (const [key, val] of ipHits) {
        if (now >= val.resetAt) ipHits.delete(key);
      }
    }
    ipHits.set(ip, { count: 1, resetAt: now + RATE_LIMIT_WINDOW_MS });
    return { allowed: true, retryAfterSec: 0 };
  }
  if (entry.count >= RATE_LIMIT_MAX) {
    return {
      allowed: false,
      retryAfterSec: Math.max(1, Math.ceil((entry.resetAt - now) / 1000)),
    };
  }
  entry.count += 1;
  return { allowed: true, retryAfterSec: 0 };
}

export default async function handler(req: ApiRequest, res: ApiResponse) {
  const origin = getHeader(req.headers, "origin").trim();
  const referer = getHeader(req.headers, "referer").trim();
  if ((origin && !isAllowedOrigin(origin)) || (!origin && referer && !isAllowedOrigin(referer))) {
    return res.status(403).json({ error: "Origin not allowed" });
  }

  const rate = checkRateLimit(getClientIp(req.headers));
  if (!rate.allowed) {
    if (typeof res.setHeader === "function") {
      res.setHeader("Retry-After", String(rate.retryAfterSec));
    }
    return res.status(429).json({ error: "Too many requests. Please try again later." });
  }

  const authHeader = getHeader(req.headers, "authorization").trim();
  if (!/^Bearer\s+\S+$/i.test(authHeader)) {
    return res.status(401).json({ error: "Missing Authorization Bearer token" });
  }

  const action = getAction(req.query);
  if (action !== "models" && action !== "chat") {
    return res.status(400).json({ error: "Invalid action. Use 'models' or 'chat'." });
  }

  const method = (req.method ?? "").toUpperCase();

  if (action === "models" && method !== "GET") {
    return res.status(405).json({ error: "Method not allowed. Use GET for action=models." });
  }
  if (action === "chat" && method !== "POST") {
    return res.status(405).json({ error: "Method not allowed. Use POST for action=chat." });
  }

  let bodyStr = "";
  if (action === "chat") {
    const contentLength = Number(getHeader(req.headers, "content-length"));
    if (Number.isFinite(contentLength) && contentLength > MAX_BODY_BYTES) {
      return res.status(413).json({ error: "Payload too large (max 64 KB)." });
    }
    bodyStr = typeof req.body === "string" ? req.body : JSON.stringify(req.body ?? {});
    if (new TextEncoder().encode(bodyStr).byteLength > MAX_BODY_BYTES) {
      return res.status(413).json({ error: "Payload too large (max 64 KB)." });
    }
  }

  try {
    const upstreamUrl =
      action === "models"
        ? `${FREEAI_BASE_URL}/models`
        : `${FREEAI_BASE_URL}/chat/completions`;

    const fetchOptions: RequestInit =
      action === "models"
        ? {
            method: "GET",
            headers: {
              Authorization: authHeader,
            },
          }
        : {
            method: "POST",
            headers: {
              Authorization: authHeader,
              "Content-Type": "application/json",
            },
            body: bodyStr,
          };

    const upstreamRes = await fetch(upstreamUrl, fetchOptions);
    const rawText = await upstreamRes.text();

    let payload: unknown;
    try {
      payload = rawText ? JSON.parse(rawText) : {};
    } catch {
      payload = { error: rawText || "Unexpected upstream response" };
    }

    // Teruskan Retry-After hulu agar klien dapat menghormati batas laju.
    const retryAfter =
      typeof upstreamRes.headers?.get === "function"
        ? upstreamRes.headers.get("retry-after")
        : null;
    if (retryAfter && typeof res.setHeader === "function") {
      res.setHeader("Retry-After", retryAfter);
    }

    return res.status(upstreamRes.status).json(payload);
  } catch {
    return res.status(502).json({ error: "Failed to reach FreeAI upstream service" });
  }
}
