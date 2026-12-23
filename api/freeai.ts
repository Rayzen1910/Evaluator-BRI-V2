const FREEAI_BASE_URL = "https://www.freeai.com/api/v1";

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

export default async function handler(req: ApiRequest, res: ApiResponse) {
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
            body: typeof req.body === "string" ? req.body : JSON.stringify(req.body ?? {}),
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
