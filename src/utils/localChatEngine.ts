export type LocalTone = "casual" | "formal";

export interface LocalChatTurn {
  intent: LocalChatCategory;
  topic: string | null;
  entity: string | null;
  replyId: string;
}

export interface LocalChatMemoryState {
  lastIntent: LocalChatCategory | null;
  lastTopic: string | null;
  lastMathResult: number | null;
  lastEntity: string | null;
  recentReplyIds: string[];
  lastMathExpr: string | null;
  lastMathSpoken: string | null;
  lastMathDivideByZero: boolean;
  lastTone: LocalTone;
  turnCount: number;
  lastFallbackMenuTurn: number | null;
  turns: LocalChatTurn[];
}

export interface LocalChatContext {
  activeScriptCount: number;
  hasFailedQueue?: boolean;
  lastReplyKey?: string;
  // Live app-state awareness (optional, safely guarded)
  hasApiKey?: boolean;
  activeScriptsCount?: number;
  sessionCount?: number;
  fastModeAudioOnly?: boolean;
  unitName?: string;
  slaLimit?: string;
  memory?: Partial<LocalChatMemoryState>;
}

export type LocalChatCategory =
  | "ping"
  | "testing_identity"
  | "confusion"
  | "frustration_banter"
  | "mood_laughter"
  | "closing_agreement"
  | "ffmpeg_info"
  | "backup_json"
  | "greeting"
  | "math"
  | "help"
  | "eval_steps"
  | "mode_comparison"
  | "checklist_sla"
  | "wa_format"
  | "troubleshoot_api"
  | "troubleshoot_upload"
  | "script_rules"
  | "privacy_masking"
  | "premature_grading"
  | "thanks"
  | "refusal"
  | "annoyance"
  | "tired"
  | "where_going"
  | "bot_banter"
  | "offtopic"
  | "fallback";

export interface LocalChatReply {
  reply: string;
  category: LocalChatCategory;
  key: string;
  confidence: number;
  suggestions?: string[];
  memory: LocalChatMemoryState;
}

export interface NormalizedInput {
  raw: string;
  cleaned: string;
  tokens: string[];
  hasNegation: boolean;
  negatedTerms: Set<string>;
}

export interface MathResult {
  kind: "arithmetic" | "percentage" | "sla_duration";
  expression: string;
  spoken: string;
  value: number | null;
  formatted: string;
  divideByZero: boolean;
}

export interface IntentScoreDetail {
  category: Exclude<LocalChatCategory, "math" | "fallback">;
  score: number;
  matchedPhrases: string[];
  matchedTokens: string[];
  fuzzyMatches: Array<{ input: string; target: string; distance: number }>;
  negated: boolean;
}

type ReplyTemplate = string | ((ctx: LocalChatContext) => string);

const MAX_MEMORY_TURNS = 5;

function createEmptyMemoryState(): LocalChatMemoryState {
  return {
    lastIntent: null,
    lastTopic: null,
    lastMathResult: null,
    lastEntity: null,
    recentReplyIds: [],
    lastMathExpr: null,
    lastMathSpoken: null,
    lastMathDivideByZero: false,
    lastTone: "casual",
    turnCount: 0,
    lastFallbackMenuTurn: null,
    turns: [],
  };
}

function hydrateMemoryState(
  base: LocalChatMemoryState,
  override?: Partial<LocalChatMemoryState>
): LocalChatMemoryState {
  if (!override) return base;
  return {
    lastIntent: override.lastIntent !== undefined ? override.lastIntent : base.lastIntent,
    lastTopic: override.lastTopic !== undefined ? override.lastTopic : base.lastTopic,
    lastMathResult:
      typeof override.lastMathResult === "number" && Number.isFinite(override.lastMathResult)
        ? override.lastMathResult
        : override.lastMathResult === null
          ? null
          : base.lastMathResult,
    lastEntity: override.lastEntity !== undefined ? override.lastEntity : base.lastEntity,
    recentReplyIds: Array.isArray(override.recentReplyIds)
      ? override.recentReplyIds.slice(-MAX_MEMORY_TURNS)
      : [...base.recentReplyIds],
    lastMathExpr:
      override.lastMathExpr !== undefined ? override.lastMathExpr : base.lastMathExpr,
    lastMathSpoken:
      override.lastMathSpoken !== undefined ? override.lastMathSpoken : base.lastMathSpoken,
    lastMathDivideByZero:
      typeof override.lastMathDivideByZero === "boolean"
        ? override.lastMathDivideByZero
        : base.lastMathDivideByZero,
    lastTone: override.lastTone === "formal" || override.lastTone === "casual"
      ? override.lastTone
      : base.lastTone,
    turnCount:
      typeof override.turnCount === "number" && Number.isFinite(override.turnCount)
        ? override.turnCount
        : base.turnCount,
    lastFallbackMenuTurn:
      override.lastFallbackMenuTurn === null ||
      (typeof override.lastFallbackMenuTurn === "number" &&
        Number.isFinite(override.lastFallbackMenuTurn))
        ? override.lastFallbackMenuTurn
        : base.lastFallbackMenuTurn,
    turns: Array.isArray(override.turns)
      ? override.turns.slice(-MAX_MEMORY_TURNS)
      : [...base.turns],
  };
}

function appendRecentReplyId(ids: readonly string[], id: string): string[] {
  const next = ids.filter((item) => item !== id);
  next.push(id);
  return next.slice(-MAX_MEMORY_TURNS);
}

function pushMemoryTurn(
  prev: LocalChatMemoryState,
  patch: {
    intent: LocalChatCategory;
    topic: string | null;
    entity: string | null;
    replyId: string;
    tone: LocalTone;
    mathResult?: number | null;
    mathExpr?: string | null;
    mathSpoken?: string | null;
    mathDivideByZero?: boolean;
  }
): LocalChatMemoryState {
  const recentReplyIds = appendRecentReplyId(prev.recentReplyIds, patch.replyId);
  const turns: LocalChatTurn[] = [
    ...prev.turns,
    {
      intent: patch.intent,
      topic: patch.topic,
      entity: patch.entity,
      replyId: patch.replyId,
    },
  ].slice(-MAX_MEMORY_TURNS);

  return {
    lastIntent: patch.intent,
    lastTopic: patch.topic,
    lastEntity: patch.entity,
    lastMathResult:
      patch.mathResult !== undefined ? patch.mathResult : prev.lastMathResult,
    recentReplyIds,
    lastMathExpr: patch.mathExpr !== undefined ? patch.mathExpr : prev.lastMathExpr,
    lastMathSpoken:
      patch.mathSpoken !== undefined ? patch.mathSpoken : prev.lastMathSpoken,
    lastMathDivideByZero:
      patch.mathDivideByZero !== undefined
        ? patch.mathDivideByZero
        : prev.lastMathDivideByZero,
    lastTone: patch.tone,
    turnCount: prev.turnCount,
    lastFallbackMenuTurn: prev.lastFallbackMenuTurn,
    turns,
  };
}

// 5-turn sliding context memory
let moduleMemoryState: LocalChatMemoryState = createEmptyMemoryState();

export function getLocalChatMemory(): LocalChatMemoryState {
  return {
    ...moduleMemoryState,
    recentReplyIds: [...moduleMemoryState.recentReplyIds],
    turns: moduleMemoryState.turns.map((t) => ({ ...t })),
  };
}

export function resetLocalChatState(): void {
  moduleMemoryState = createEmptyMemoryState();
}

export function getTimeGreeting(date: Date = new Date()): string {
  const hour = date.getHours();
  if (hour >= 4 && hour <= 10) return "pagi";
  if (hour >= 11 && hour <= 14) return "siang";
  if (hour >= 15 && hour <= 17) return "sore";
  return "malam";
}

function capitalize(word: string): string {
  return word.length > 0 ? word[0].toUpperCase() + word.slice(1) : word;
}

function formatNumber(value: number): string {
  if (Number.isInteger(value)) return String(value);
  return String(Number(value.toFixed(4)));
}

function formatMmSs(totalSeconds: number): string {
  const abs = Math.max(0, Math.round(Math.abs(totalSeconds)));
  const minutes = Math.floor(abs / 60);
  const seconds = abs % 60;
  const sign = totalSeconds < 0 ? "-" : "";
  return `${sign}${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

/* -------------------------------------------------------------------------- */
/*  Indonesian NLU Normalizer                                                 */
/* -------------------------------------------------------------------------- */

const NEGATION_TOKENS = new Set<string>([
  "tidak",
  "bukan",
  "jangan",
  "belum",
  "tanpa",
]);

const FILLER_TOKENS = new Set<string>([
  "sih",
  "dong",
  "deh",
  "nih",
  "tuh",
  "kok",
  "lah",
  "kan",
  "yah",
  "eh",
  "em",
  "uh",
  "hm",
  "anu",
  "pun",
]);

// Keys are matched after lowercase + repeated-letter collapse.
const SLANG_MAP: Readonly<Record<string, string>> = {
  // Required mappings
  gak: "tidak",
  ngak: "tidak",
  ga: "tidak",
  gk: "tidak",
  nga: "tidak",
  enga: "tidak",
  engak: "tidak",
  kagak: "tidak",
  nda: "tidak",
  ndak: "tidak",
  tdk: "tidak",
  gmn: "bagaimana",
  gmna: "bagaimana",
  gimana: "bagaimana",
  gmana: "bagaimana",
  bgmn: "bagaimana",
  brp: "berapa",
  brpa: "berapa",
  brapa: "berapa",
  eval: "evaluasi",
  evaluas: "evaluasi",
  nilai: "evaluasi",
  nilaian: "evaluasi",
  penilaian: "evaluasi",
  kunci: "api key",
  script: "skrip",
  skript: "skrip",
  scrip: "skrip",
  scrit: "skrip",

  // Common Indonesian chat slang & typos
  yg: "yang",
  jg: "juga",
  dgn: "dengan",
  lg: "lagi",
  bgt: "banget",
  gpp: "tidak apa",
  lu: "kamu",
  lo: "kamu",
  skrg: "sekarang",
  jd: "jadi",
  utk: "untuk",
  krn: "karena",
  krna: "karena",
  sdh: "sudah",
  udh: "sudah",
  udah: "sudah",
  blm: "belum",
  blum: "belum",
  bkn: "bukan",
  jgn: "jangan",
  bs: "bisa",
  knp: "kenapa",
  knpa: "kenapa",
  kmn: "kemana",
  aja: "saja",
  aj: "saja",
  tp: "tapi",
  tpi: "tapi",
  dr: "dari",
  dl: "dulu",
  tlg: "tolong",
  tlng: "tolong",
  gw: "saya",
  gue: "saya",
  aku: "saya",
  sy: "saya",
  wa: "whatsapp",
  watsap: "whatsapp",
  wasap: "whatsapp",
  whatsap: "whatsapp",
  vid: "video",
  vidio: "video",
  vdo: "video",
  aud: "audio",
  ceklis: "checklist",
  ceklist: "checklist",
  cheklis: "checklist",
  mks: "terimakasih",
  mksh: "terimakasih",
  makasih: "terimakasih",
  trims: "terimakasih",
  thx: "terimakasih",
  thanks: "terimakasih",
  teler: "teller",
  satpm: "satpam",
  kuot: "kuota",
  limit: "kuota",
  privasi: "privasi",
  rahasia: "privasi",
  rek: "rekening",
  ktp: "nik",
  hp: "telepon",
  telp: "telepon",
  uplaod: "upload",
  uplod: "upload",
  unggah: "upload",
  eror: "error",
  halo: "halo",
  helo: "halo",
  hai: "halo",
  hi: "halo",
  hey: "halo",
  oky: "oke",
  okey: "oke",
  okay: "oke",
  ok: "oke",
  gamau: "tidak mau",
  gausa: "tidak usah",
  gausah: "tidak usah",
  ngerti: "paham",
  mager: "malas",
  males: "malas",
  ntar: "nanti",
  brisik: "berisik",
  bcot: "bacot",
  apasi: "apaan",
  diem: "diam",
  cape: "capek",
  bosen: "bosan",
};

/**
 * Collapse consecutive duplicate ASCII letters ("haalloo" -> "halo", "gaaak" -> "gak").
 */
export function collapseRepeatedLetters(word: string): string {
  return word.replace(/([a-z])\1+/gi, "$1");
}

function expandNormalizedToken(rawToken: string): string[] {
  const collapsed = collapseRepeatedLetters(rawToken);
  const mapped = SLANG_MAP[rawToken] ?? SLANG_MAP[collapsed];
  if (mapped) {
    return mapped.split(" ").filter(Boolean);
  }
  return [collapsed];
}

export function normalizeIndonesianText(rawText: string): NormalizedInput {
  const raw = rawText.trim().replace(/\s+/g, " ");
  if (!raw) {
    return {
      raw: "",
      cleaned: "",
      tokens: [],
      hasNegation: false,
      negatedTerms: new Set<string>(),
    };
  }

  // Strip punctuation (keep letters, numbers, and whitespace)
  const stripped = raw
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();

  const rawTokens = stripped ? stripped.split(" ") : [];
  const tokens: string[] = [];

  for (const token of rawTokens) {
    if (!token) continue;
    const expanded = expandNormalizedToken(token);
    for (const word of expanded) {
      if (!FILLER_TOKENS.has(word)) {
        tokens.push(word);
      }
    }
  }

  const negatedTerms = new Set<string>();
  let hasNegation = false;
  for (let i = 0; i < tokens.length; i++) {
    if (NEGATION_TOKENS.has(tokens[i])) {
      hasNegation = true;
      // Track up to 2 tokens immediately following the negation marker
      for (let offset = 1; offset <= 2 && i + offset < tokens.length; offset++) {
        negatedTerms.add(tokens[i + offset]);
      }
    }
  }

  return {
    raw,
    cleaned: tokens.join(" "),
    tokens,
    hasNegation,
    negatedTerms,
  };
}

/* -------------------------------------------------------------------------- */
/*  Lightweight Bounded Edit Distance (Levenshtein)                           */
/* -------------------------------------------------------------------------- */

export function editDistance(a: string, b: string, maxDist = 2): number {
  if (a === b) return 0;
  const lenA = a.length;
  const lenB = b.length;
  if (Math.abs(lenA - lenB) > maxDist) return maxDist + 1;
  if (lenA === 0) return lenB;
  if (lenB === 0) return lenA;

  let prev = new Array<number>(lenB + 1);
  let curr = new Array<number>(lenB + 1);
  for (let j = 0; j <= lenB; j++) prev[j] = j;

  for (let i = 1; i <= lenA; i++) {
    curr[0] = i;
    let rowMin = curr[0];
    for (let j = 1; j <= lenB; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      const val = Math.min(
        prev[j] + 1,
        curr[j - 1] + 1,
        prev[j - 1] + cost
      );
      curr[j] = val;
      if (val < rowMin) rowMin = val;
    }
    if (rowMin > maxDist) return maxDist + 1;
    const tmp = prev;
    prev = curr;
    curr = tmp;
  }
  return prev[lenB];
}

function fuzzyMaxDistance(wordLength: number): number {
  if (wordLength < 5) return 0;
  if (wordLength <= 6) return 1;
  return 2;
}

/* -------------------------------------------------------------------------- */
/*  Safe Offline Math & BRI SLA Duration Parser (no eval / no Function)       */
/* -------------------------------------------------------------------------- */

function parseLocaleNumber(rawNum: string): number {
  // Handle Indonesian thousand separators like "150.000" or "1.250.000"
  if (/^\d{1,3}(?:\.\d{3})+(?:,\d+)?$/.test(rawNum)) {
    return Number(rawNum.replace(/\./g, "").replace(",", "."));
  }
  return Number(rawNum.replace(",", "."));
}

function parseDurationToSeconds(token: string): number | null {
  const parts = token.split(":").map((p) => Number(p));
  if (parts.some((p) => !Number.isFinite(p) || p < 0)) return null;
  if (parts.length === 2) {
    const [m, s] = parts;
    if (s >= 60) return null;
    return m * 60 + s;
  }
  if (parts.length === 3) {
    const [h, m, s] = parts;
    if (m >= 60 || s >= 60) return null;
    return h * 3600 + m * 60 + s;
  }
  return null;
}

function solveSlaDuration(rawText: string): MathResult | null {
  const text = rawText.toLowerCase().trim();

  // "02:15 - 01:40" or "02:15 + 00:35" or "selisih 02:15 dan 01:40"
  const pairMatch = text.match(
    /(\d{1,2}:\d{2}(?::\d{2})?)\s*([+\-]|ke|sampai|hingga|dan)\s*(\d{1,2}:\d{2}(?::\d{2})?)/i
  );
  if (pairMatch) {
    const secA = parseDurationToSeconds(pairMatch[1]);
    const secB = parseDurationToSeconds(pairMatch[3]);
    if (secA === null || secB === null) return null;

    const op = pairMatch[2];
    if (op === "+") {
      const total = secA + secB;
      return {
        kind: "sla_duration",
        expression: `${pairMatch[1]} + ${pairMatch[3]}`,
        spoken: `penjumlahan ${pairMatch[1]} dan ${pairMatch[3]}`,
        value: total,
        formatted: `${total} detik (${formatMmSs(total)})`,
        divideByZero: false,
      };
    }

    const diff = op === "ke" || op === "sampai" || op === "hingga" ? secB - secA : secA - secB;
    const absDiff = Math.abs(diff);
    return {
      kind: "sla_duration",
      expression: `${pairMatch[1]} - ${pairMatch[3]}`,
      spoken: `selisih ${pairMatch[1]} dan ${pairMatch[3]}`,
      value: diff,
      formatted: `${diff < 0 ? "-" : ""}${absDiff} detik (${formatMmSs(diff)})`,
      divideByZero: false,
    };
  }

  // "135 detik ke menit" / "135 dtk berapa mnt"
  const secToMinMatch = text.match(
    /(\d+(?:[.,]\d+)?)\s*(?:detik|dtk|sec)\s*(?:ke|jadi|sama\s+dengan|berapa|brp|=)\s*(?:menit|mnt|min)/i
  );
  if (secToMinMatch) {
    const totalSec = parseLocaleNumber(secToMinMatch[1]);
    if (!Number.isFinite(totalSec)) return null;
    const mins = Math.floor(totalSec / 60);
    const remSec = Math.round(totalSec - mins * 60);
    const decimalMin = formatNumber(totalSec / 60);
    const human =
      remSec > 0 ? `${mins} menit ${remSec} detik` : `${mins} menit`;
    return {
      kind: "sla_duration",
      expression: `${secToMinMatch[1]} detik → menit`,
      spoken: `${secToMinMatch[1]} detik ke menit`,
      value: totalSec / 60,
      formatted: `${human} (${formatMmSs(totalSec)} / ${decimalMin} menit)`,
      divideByZero: false,
    };
  }

  // "2.5 menit ke detik" / "3 mnt berapa detik"
  const minToSecMatch = text.match(
    /(\d+(?:[.,]\d+)?)\s*(?:menit|mnt|min)\s*(?:ke|jadi|sama\s+dengan|berapa|brp|=)\s*(?:detik|dtk|sec)/i
  );
  if (minToSecMatch) {
    const mins = parseLocaleNumber(minToSecMatch[1]);
    if (!Number.isFinite(mins)) return null;
    const totalSec = mins * 60;
    return {
      kind: "sla_duration",
      expression: `${minToSecMatch[1]} menit → detik`,
      spoken: `${minToSecMatch[1]} menit ke detik`,
      value: totalSec,
      formatted: `${formatNumber(totalSec)} detik`,
      divideByZero: false,
    };
  }

  // "02:15 ke detik"
  const mmssToSecMatch = text.match(
    /(\d{1,2}:\d{2}(?::\d{2})?)\s*(?:ke|jadi|berapa|brp|=)\s*(?:detik|dtk|sec)/i
  );
  if (mmssToSecMatch) {
    const totalSec = parseDurationToSeconds(mmssToSecMatch[1]);
    if (totalSec === null) return null;
    return {
      kind: "sla_duration",
      expression: `${mmssToSecMatch[1]} → detik`,
      spoken: `${mmssToSecMatch[1]} ke detik`,
      value: totalSec,
      formatted: `${totalSec} detik`,
      divideByZero: false,
    };
  }

  return null;
}

function solvePercentage(rawText: string): MathResult | null {
  const text = rawText.toLowerCase().trim();

  // "20% dari 150000" / "12.5% of 80.000"
  const pctOfMatch = text.match(
    /(-?\d+(?:[.,]\d+)?)\s*%\s*(?:dari|of|x|×|\*)\s*(-?\d+(?:\.\d{3})*(?:,\d+)?|-?\d+(?:[.,]\d+)?)/i
  );
  if (pctOfMatch) {
    const pct = parseLocaleNumber(pctOfMatch[1]);
    const base = parseLocaleNumber(pctOfMatch[2]);
    if (!Number.isFinite(pct) || !Number.isFinite(base)) return null;
    const value = (pct / 100) * base;
    return {
      kind: "percentage",
      expression: `${pctOfMatch[1]}% × ${pctOfMatch[2]}`,
      spoken: `${pctOfMatch[1]}% dari ${pctOfMatch[2]}`,
      value,
      formatted: formatNumber(value),
      divideByZero: false,
    };
  }

  // "150000 + 10%" / "150000 - 20%"
  const pctAdjustMatch = text.match(
    /(-?\d+(?:\.\d{3})*(?:,\d+)?|-?\d+(?:[.,]\d+)?)\s*([+\-])\s*(\d+(?:[.,]\d+)?)\s*%/i
  );
  if (pctAdjustMatch) {
    const base = parseLocaleNumber(pctAdjustMatch[1]);
    const op = pctAdjustMatch[2];
    const pct = parseLocaleNumber(pctAdjustMatch[3]);
    if (!Number.isFinite(base) || !Number.isFinite(pct)) return null;
    const delta = (pct / 100) * base;
    const value = op === "+" ? base + delta : base - delta;
    return {
      kind: "percentage",
      expression: `${pctAdjustMatch[1]} ${op} ${pctAdjustMatch[3]}%`,
      spoken: `${pctAdjustMatch[1]} ${op === "+" ? "ditambah" : "dikurang"} ${pctAdjustMatch[3]}%`,
      value,
      formatted: formatNumber(value),
      divideByZero: false,
    };
  }

  return null;
}

type MathToken =
  | { type: "number"; value: number }
  | { type: "op"; value: "+" | "-" | "*" | "/" | "%" | "^" }
  | { type: "lparen" }
  | { type: "rparen" };

function tokenizeArithmetic(expr: string): MathToken[] | null {
  const tokens: MathToken[] = [];
  let i = 0;
  while (i < expr.length) {
    const ch = expr[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (/\d/.test(ch) || (ch === "." && i + 1 < expr.length && /\d/.test(expr[i + 1]))) {
      let j = i;
      while (j < expr.length && /[\d.,]/.test(expr[j])) j++;
      const numStr = expr.slice(i, j);
      const val = parseLocaleNumber(numStr);
      if (!Number.isFinite(val)) return null;
      tokens.push({ type: "number", value: val });
      i = j;
      continue;
    }
    if (ch === "(") {
      tokens.push({ type: "lparen" });
      i++;
      continue;
    }
    if (ch === ")") {
      tokens.push({ type: "rparen" });
      i++;
      continue;
    }
    if (ch === "+" || ch === "-" || ch === "*" || ch === "/" || ch === "%" || ch === "^") {
      tokens.push({ type: "op", value: ch });
      i++;
      continue;
    }
    if (ch === "x" || ch === "×") {
      tokens.push({ type: "op", value: "*" });
      i++;
      continue;
    }
    if (ch === "÷") {
      tokens.push({ type: "op", value: "/" });
      i++;
      continue;
    }
    return null;
  }
  return tokens;
}

function evaluateMathTokens(tokens: MathToken[]): { value: number | null; divideByZero: boolean } | null {
  let pos = 0;
  let divideByZero = false;

  function peek(): MathToken | undefined {
    return tokens[pos];
  }

  function consume(): MathToken {
    return tokens[pos++];
  }

  function parseExpression(): number | null {
    let left = parseTerm();
    if (left === null) return null;
    while (true) {
      const tok = peek();
      if (tok && tok.type === "op" && (tok.value === "+" || tok.value === "-")) {
        consume();
        const right = parseTerm();
        if (right === null) return null;
        left = tok.value === "+" ? left + right : left - right;
      } else {
        break;
      }
    }
    return left;
  }

  function parseTerm(): number | null {
    let left = parsePower();
    if (left === null) return null;
    while (true) {
      const tok = peek();
      if (
        tok &&
        tok.type === "op" &&
        (tok.value === "*" || tok.value === "/" || tok.value === "%")
      ) {
        consume();
        const right = parsePower();
        if (right === null) return null;
        if (tok.value === "*") {
          left = left * right;
        } else if (tok.value === "/") {
          if (right === 0) {
            divideByZero = true;
            return null;
          }
          left = left / right;
        } else {
          if (right === 0) {
            divideByZero = true;
            return null;
          }
          left = left % right;
        }
      } else {
        break;
      }
    }
    return left;
  }

  function parsePower(): number | null {
    const base = parseUnary();
    if (base === null) return null;
    const tok = peek();
    if (tok && tok.type === "op" && tok.value === "^") {
      consume();
      const exponent = parsePower(); // right-associative
      if (exponent === null) return null;
      if (Math.abs(exponent) > 1000) return null;
      const res = Math.pow(base, exponent);
      return Number.isFinite(res) ? res : null;
    }
    return base;
  }

  function parseUnary(): number | null {
    const tok = peek();
    if (tok && tok.type === "op" && (tok.value === "+" || tok.value === "-")) {
      consume();
      const operand = parseUnary();
      if (operand === null) return null;
      return tok.value === "-" ? -operand : operand;
    }
    return parsePrimary();
  }

  function parsePrimary(): number | null {
    const tok = peek();
    if (!tok) return null;
    if (tok.type === "number") {
      consume();
      return tok.value;
    }
    if (tok.type === "lparen") {
      consume();
      const inner = parseExpression();
      const close = peek();
      if (inner === null || !close || close.type !== "rparen") return null;
      consume();
      return inner;
    }
    return null;
  }

  const result = parseExpression();
  if (divideByZero) return { value: null, divideByZero: true };
  if (result === null || pos !== tokens.length || !Number.isFinite(result)) {
    return null;
  }
  return { value: result, divideByZero: false };
}

function solveArithmetic(rawText: string): MathResult | null {
  if (rawText.length > 160) return null;

  // Strip common conversational Indonesian lead-ins/trailers around math expressions
  const cleaned = rawText
    .toLowerCase()
    .replace(
      /\b(?:tolong|coba|hitung(?:kan|in)?|berapa|brp|hasil(?:nya)?|sama\s+dengan|dong|ya+|nih|sih|kah)\b/gi,
      " "
    )
    .replace(/[?=]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  if (!cleaned) return null;
  // Must contain at least one arithmetic operator to be treated as math
  if (!/[+\-*/x×÷%^]/.test(cleaned)) return null;
  // Must only contain allowed math characters (prevents accidental triggers on prose)
  if (!/^[\d\s.,()+\-*/x×÷%^]+$/.test(cleaned)) return null;

  const tokens = tokenizeArithmetic(cleaned);
  if (!tokens || tokens.length < 3) return null;
  const hasBinaryOp = tokens.some((t) => t.type === "op");
  const numCount = tokens.filter((t) => t.type === "number").length;
  if (!hasBinaryOp || numCount < 2) return null;

  const evalRes = evaluateMathTokens(tokens);
  if (!evalRes) return null;

  const displayExpr = cleaned.replace(/\*/g, "×").replace(/\//g, "÷");
  return {
    kind: "arithmetic",
    expression: displayExpr,
    spoken: displayExpr,
    value: evalRes.value,
    formatted: evalRes.divideByZero ? "" : formatNumber(evalRes.value ?? 0),
    divideByZero: evalRes.divideByZero,
  };
}

export function solveOfflineMath(rawText: string): MathResult | null {
  return (
    solveSlaDuration(rawText) ??
    solvePercentage(rawText) ??
    solveArithmetic(rawText)
  );
}

/* -------------------------------------------------------------------------- */
/*  Weighted Intent Scoring with Fuzzy Matching & Negation Awareness          */
/* -------------------------------------------------------------------------- */

interface IntentDefinition {
  category: Exclude<LocalChatCategory, "math" | "fallback">;
  phrases: string[];
  keywords: string[];
  /** If true, negation words ("tidak jalan", "gagal") are part of the problem signal, not a rejection. */
  negationIsSignal?: boolean;
  /** Minimum weight boost for disambiguation when scores tie. */
  priority?: number;
}

const INTENT_DEFINITIONS: readonly IntentDefinition[] = [
  {
    category: "ffmpeg_info",
    phrases: ["ffmpeg", "ekstrak audio", "ambil suara", "pisah suara", "kompres video"],
    keywords: ["ffmpeg", "ekstrak", "kompres", "konversi", "mp3"],
    priority: 9,
  },
  {
    category: "backup_json",
    phrases: ["backup json", "restore json", "cadangan riwayat", "ekspor riwayat", "impor riwayat", "data dan riwayat"],
    keywords: ["backup", "restore", "cadangan", "json"],
    priority: 9,
  },
  {
    category: "confusion",
    phrases: ["tidak paham", "ga paham", "gak paham", "kurang paham", "gimana sih", "kok gitu"],
    keywords: ["bingung", "apaan", "maksudnya"],
    negationIsSignal: true,
    priority: 8,
  },
  {
    category: "mood_laughter",
    phrases: ["lagi gabut", "capek banget", "pusing banget"],
    keywords: ["wkwk", "haha", "hehe", "ngakak", "gabut", "bosan", "bete", "capek", "pusing", "mantap", "keren", "gg"],
    priority: 6,
  },
  {
    category: "closing_agreement",
    phrases: ["terima kasih", "tidak apa", "gak apa", "ga apa", "sampai jumpa"],
    keywords: ["oke", "sip", "siap", "gas", "yoi", "lanjut", "batal", "skip", "terimakasih", "maaf", "gpp", "bye", "dadah"],
    priority: 5,
  },
  {
    category: "annoyance",
    phrases: ["jangan ngatur", "tidak usah ngatur", "diam dulu", "apaan sih"],
    keywords: ["ngatur", "nyocot", "bacot", "bawel", "cerewet", "berisik", "diam", "nyebelin", "resek", "ganggu", "apaan"],
    priority: 10,
  },
  {
    category: "bot_banter",
    phrases: ["tidak jelas", "ai aneh", "bot aneh", "error ya"],
    keywords: ["ngaco", "halu", "ngelantur", "random"],
    priority: 9,
  },
  {
    category: "where_going",
    phrases: ["mau kemana", "mo kemana", "pergi kemana"],
    keywords: ["kemana", "pergi"],
    priority: 8,
  },
  {
    category: "refusal",
    phrases: ["tidak mau", "tidak jadi", "tidak dulu", "nanti dulu", "nanti saja", "besok saja", "skip dulu", "tidak usah"],
    keywords: ["ogah", "malas", "nanti", "skip"],
    negationIsSignal: true,
    priority: 8,
  },
  {
    category: "tired",
    phrases: ["capek banget", "pusing banget", "lagi gabut", "lagi ngantuk"],
    keywords: ["capek", "lelah", "penat", "bosan", "gabut", "ngantuk", "mengantuk", "pusing", "mumet", "burnout", "letih", "tepar"],
    priority: 7,
  },
  {
    category: "mode_comparison",
    phrases: [
      "mode cepat vs lengkap",
      "cepat vs lengkap",
      "beda mode cepat",
      "perbedaan mode",
      "mode cepat",
      "mode lengkap",
      "hanya suara",
    ],
    keywords: ["cepat", "lengkap", "beda", "perbedaan", "banding", "mode"],
    priority: 9,
  },
  {
    category: "privacy_masking",
    phrases: [
      "data sensitif",
      "nomor rekening",
      "samarkan nomor",
      "penyamaran nomor",
      "privasi data",
      "keamanan data",
      "backup tanpa kunci",
      "ekspor tanpa api key",
    ],
    keywords: ["privasi", "sensitif", "masking", "samarkan", "rekening", "nik", "telepon", "aman", "keamanan", "bocor"],
    priority: 9,
  },
  {
    category: "troubleshoot_api",
    phrases: [
      "api key",
      "api key error",
      "api key tidak jalan",
      "kuota habis",
      "kena 503",
      "kena 429",
      "error 503",
      "error 429",
      "server sibuk",
      "terlalu banyak permintaan",
      "gagal terus",
      "ulangi yang gagal",
    ],
    keywords: ["api", "key", "kuota", "503", "429", "timeout", "sibuk", "error", "rotasi", "batas", "habis", "antrean"],
    negationIsSignal: true,
    priority: 10,
  },
  {
    category: "troubleshoot_upload",
    phrases: [
      "upload gagal",
      "gagal upload",
      "tidak bisa upload",
      "file terlalu besar",
      "video tidak terbaca",
      "audio tidak terbaca",
      "format tidak didukung",
      "file rusak",
    ],
    keywords: ["upload", "ukuran", "besar", "rusak", "format", "mp4", "mov", "webm", "mp3", "wav", "m4a", "gagal"],
    negationIsSignal: true,
    priority: 9,
  },
  {
    category: "wa_format",
    phrases: [
      "format whatsapp",
      "ringkasan whatsapp",
      "salin whatsapp",
      "rekap excel",
      "unduh excel",
      "export excel",
      "format pesan",
    ],
    keywords: ["whatsapp", "salin", "ringkasan", "rekap", "excel", "xlsx", "unduh", "download"],
    priority: 8,
  },
  {
    category: "checklist_sla",
    phrases: [
      "tips checklist",
      "tips sla",
      "ubah manual",
      "perlu cek manual",
      "cek manual",
      "bukti waktu",
      "standar sla",
      "ambang sla",
    ],
    keywords: ["checklist", "sla", "manual", "override", "timestamp", "waktu", "transkrip", "bukti", "ambang", "durasi"],
    priority: 8,
  },
  {
    category: "script_rules",
    phrases: [
      "aturan skrip",
      "paket skrip",
      "skrip aktif",
      "ekspor skrip",
      "impor skrip",
      "skrip duplikat",
      "unggah skrip",
      "cara tambah skrip",
    ],
    keywords: ["skrip", "panduan", "duplikat", "paket", "ekspor", "impor", "pdf", "docx", "txt", "backup", "restore"],
    priority: 8,
  },
  {
    category: "eval_steps",
    phrases: [
      "langkah evaluasi",
      "cara evaluasi",
      "cara mulai evaluasi",
      "alur evaluasi",
      "evaluasi video",
      "evaluasi audio",
      "bagaimana cara evaluasi",
      "cara pakai",
    ],
    keywords: ["langkah", "alur", "mulai", "tahap", "tutorial", "cara", "bagaimana"],
    priority: 7,
  },
  {
    category: "help",
    phrases: ["bisa apa", "ada fitur apa", "butuh bantuan", "menu apa saja"],
    keywords: ["bantuan", "help", "fitur", "fungsi", "menu", "info", "petunjuk"],
    priority: 6,
  },
  {
    category: "premature_grading",
    phrases: ["tolong evaluasi", "evaluasi ini", "cek video ini", "cek roleplay"],
    keywords: [
      "evaluasi",
      "skor",
      "score",
      "audit",
      "review",
      "periksa",
      "analisis",
      "analisa",
      "teller",
      "cs",
      "customer",
      "satpam",
      "security",
      "gm",
      "banker",
      "roleplay",
      "rekaman",
      "video",
      "audio",
    ],
    priority: 5,
  },
  {
    category: "greeting",
    phrases: ["selamat pagi", "selamat siang", "selamat sore", "selamat malam", "om swastiastu"],
    keywords: ["halo", "pagi", "siang", "sore", "malam", "assalamualaikum", "salam", "shalom", "ping"],
    priority: 4,
  },
  {
    category: "thanks",
    phrases: ["terima kasih", "bagus banget", "good job"],
    keywords: ["terimakasih", "mantap", "mantul", "keren", "jos", "terbaik", "sip", "siap", "oke", "noted", "baik"],
    priority: 3,
  },
  {
    category: "offtopic",
    phrases: ["siapa kamu", "kamu siapa", "nama kamu"],
    keywords: [
      "makan", "lapar", "kopi", "teh", "bakso", "mie", "nasi", "resep", "masak", "cemilan",
      "jajan", "cuaca", "hujan", "panas", "dingin", "mendung", "gerah", "joke", "lucu", "ngakak",
      "pantun", "tebak", "coding", "python", "javascript", "typescript", "react", "html", "css",
      "pacar", "jomblo", "curhat", "cinta", "galau", "bola", "timnas", "game", "film", "nonton",
      "lagu", "musik", "tidur", "skincare", "saham", "crypto", "ramalan", "zodiak", "liburan",
    ],
    priority: 2,
  },
];

const MIN_INTENT_SCORE = 3.0;

export function scoreIntents(input: NormalizedInput): IntentScoreDetail[] {
  if (input.tokens.length === 0) return [];
  const paddedCleaned = ` ${input.cleaned} `;
  const results: IntentScoreDetail[] = [];

  for (const intent of INTENT_DEFINITIONS) {
    let score = 0;
    const matchedPhrases: string[] = [];
    const matchedTokens: string[] = [];
    const fuzzyMatches: Array<{ input: string; target: string; distance: number }> = [];
    const seenInputTokens = new Set<string>();
    let phraseNegated = false;

    // 1. Exact phrase matches (highest weight)
    for (const phrase of intent.phrases) {
      const normalizedPhrase = normalizeIndonesianText(phrase).cleaned;
      if (!normalizedPhrase) continue;
      if (paddedCleaned.includes(` ${normalizedPhrase} `)) {
        const phraseTokens = normalizedPhrase.split(" ");
        const weight = 10 + Math.min(phraseTokens.length - 1, 3) * 2;
        score += weight;
        matchedPhrases.push(normalizedPhrase);
        for (const pt of phraseTokens) seenInputTokens.add(pt);

        // Check if negated right before this phrase (e.g. "tidak mau mode cepat")
        if (!intent.negationIsSignal) {
          const phraseIdx = input.tokens.indexOf(phraseTokens[0]);
          if (phraseIdx > 0 && NEGATION_TOKENS.has(input.tokens[phraseIdx - 1])) {
            phraseNegated = true;
          }
        }
      }
    }

    // 2. Exact normalized token overlap (+3 per keyword)
    let tokenNegated = false;
    for (const kw of intent.keywords) {
      const normKw = collapseRepeatedLetters(kw.toLowerCase());
      if (input.tokens.includes(normKw)) {
        if (!seenInputTokens.has(normKw)) {
          score += 3;
          matchedTokens.push(normKw);
          seenInputTokens.add(normKw);
        }
        if (!intent.negationIsSignal && input.negatedTerms.has(normKw)) {
          tokenNegated = true;
        }
        continue;
      }

      // 3. Lightweight edit-distance fuzzy match (<=1 for 5-6 chars, <=2 for >=7 chars)
      const maxAllowed = fuzzyMaxDistance(normKw.length);
      if (maxAllowed === 0) continue;

      for (const tok of input.tokens) {
        if (tok.length < 5 || seenInputTokens.has(tok)) continue;
        const dist = editDistance(tok, normKw, maxAllowed);
        if (dist > 0 && dist <= maxAllowed) {
          score += dist === 1 ? 1.8 : 1.2;
          fuzzyMatches.push({ input: tok, target: normKw, distance: dist });
          seenInputTokens.add(tok);
          if (!intent.negationIsSignal && input.negatedTerms.has(tok)) {
            tokenNegated = true;
          }
          break;
        }
      }
    }

    const negated = phraseNegated || tokenNegated;
    if (negated && score > 0) {
      score = Math.max(0, score - 6);
    }

    if (score > 0) {
      // Tiny tie-breaker from intent priority without overpowering real token/phrase evidence
      score += (intent.priority ?? 0) * 0.05;
      results.push({
        category: intent.category,
        score: Number(score.toFixed(3)),
        matchedPhrases,
        matchedTokens,
        fuzzyMatches,
        negated,
      });
    }
  }

  results.sort((a, b) => b.score - a.score);
  return results;
}

/* -------------------------------------------------------------------------- */
/*  Reply Bank (Plain Everyday Indonesian, Zero Jargon)                       */
/* -------------------------------------------------------------------------- */

function scriptStatusPhrase(count: number): string {
  if (count > 0) {
    return `Saat ini ada ${count} skrip aktif siap pakai.`;
  }
  return "Belum ada skrip aktif — bisa unggah panduan di menu Skrip Aktif kalau mau penilaian makin pas.";
}

function failedQueueNote(hasFailedQueue?: boolean): string {
  return hasFailedQueue
    ? " Oya, masih ada antrean evaluasi yang gagal — bisa dicoba lagi lewat tombol Ulangi yang gagal."
    : "";
}

const DEFAULT_SUGGESTIONS = [
  "Cara evaluasi video/audio roleplay",
  "Beda Mode Cepat vs Mode Lengkap",
  "Format ringkasan WhatsApp & Excel",
];

const SHORT_FALLBACK_REPLIES: ReplyTemplate[] = [
  () => "Hmm kurang nangkep nih, bisa diulang lebih jelas?",
  () => "Aku belum yakin maksudnya, coba ketik singkat aja ya.",
  () => "Maaf, belum nyambung nih — bisa perjelas sedikit?",
  () => "Siap kebaca, tapi maksudnya gimana nih?",
  () => "Boleh dijelaskan lagi supaya nggak salah jawab?",
];

const REPLY_BANK: Record<Exclude<LocalChatCategory, "math">, ReplyTemplate[]> = {
  ping: [
    () => "Hadir! Ada yang bisa dibantu?",
    () => "Masuk! Standby di sini nih.",
    () => "Halo, online kok — mau tanya atau cek sesuatu?",
    () => "Sip, kedengeran jelas. Mau ngapain nih?",
    () => "Hadir bos, santai aja tinggal bilang.",
  ],
  testing_identity: [
    () => "Masih hidup dan aktif kok! Ini balasan lokal cepat (tanpa kirim ke luar) buat obrolan santai dan panduan.",
    () => "Tes masuk! Aku asisten lokal Evaluator Roleplay BRI — buat evaluasi video/audio baru lanjut kirim filenya.",
    () => "Aktif terus nih. Obrolan cepat ini jalan langsung di perangkatmu tanpa pakai kuota.",
    () => "Aman, nggak error kok. Mau tes hitung SLA (`02:15 - 01:40`) atau tanya fitur Evaluator BRI?",
    () => "Halo, ini asisten lokal buat bantu seputar Evaluator BRI. Kalau mau nilai rekaman, tinggal unggah lewat tombol +.",
  ],
  confusion: [
    () => "Oh maaf kalau bikin bingung. Mau aku jelasin versi singkatnya atau kasih contoh?",
    () => "Santai aja, bagian mana yang masih kurang jelas?",
    () => "Biar nggak bingung, coba bilang `caranya?` atau `contohnya?` ya.",
    () => "Oke pelan-pelan, bisa perjelas dikit maksud yang mau ditanyain?",
  ],
  frustration_banter: [
    () => "Hehe maaf ya kalau tadi kurang nyambung. Coba sebutin singkat maunya apa biar pas.",
    () => "Waduh ampun, responku tadi memang agak random. Bukan error kok — santai aja.",
    () => "Oke salahku, tadi kurang pas jawabnya. Mau aku ulang atau bantu topik lain?",
    () => "Siap diterima masukannya! Coba tulis singkat misalnya `cara evaluasi` atau `mode cepat`.",
    () => "Maaf bikin ribet. Biar nggak muter-muter, tinggal sebut topik yang kamu mau cek.",
  ],
  mood_laughter: [
    () => "Hehe ikut seneng dengernya! Santai aja di sini.",
    () => "Wkwk mantap, semangat terus ya!",
    () => "Kalau lagi capek atau bosan, jeda sebentar minum air putih dulu aja.",
    () => "Keren! Lanjut terus kapan pun kamu siap.",
    () => "Santai aja, nggak harus buru-buru kok.",
  ],
  closing_agreement: [
    () => "Oke siap, lanjut aja kapan pun butuh!",
    () => "Sip, aman terkendali. Kalau ada apa-apa panggil lagi ya.",
    () => "Sama-sama! Semoga harinya lancar.",
    () => "Siap, nggak masalah kok. Ditunggu kalau mau lanjut.",
    () => "Oke, sampai ketemu lagi ya — hati-hati dan semangat!",
  ],
  ffmpeg_info: [
    () => "Saat **Mode Cepat (Hanya Suara)** aktif, aplikasi mengekstrak audio dari video langsung di browser menggunakan pemroses audio internal sebelum dikirim — jadi prosesnya jauh lebih ringan.",
    () => "Pemisahan suara dari video berjalan otomatis di perangkatmu tanpa perlu aplikasi tambahan. Cukup aktifkan **Mode Cepat (Hanya Suara)** lalu unggah videonya.",
    () => "Kalau video ukurannya besar atau koneksi lambat, fitur ambil suara otomatis ini membantu mengecilkan beban unggah supaya evaluasi lebih ngebut.",
    () => "Tidak perlu ubah format video manual — kalau ingin fokus ke suara saja, langsung nyalakan **Mode Cepat (Hanya Suara)**.",
  ],
  backup_json: [
    () => "Di Pengaturan → **Data & Riwayat**, kamu bisa ekspor/impor **Paket Skrip** (`paket-skrip-bri.json`) dan cadangan riwayat evaluasi (`.json`). Semua kunci pribadi dikecualikan otomatis.",
    () => "Fitur cadangan JSON memudahkan pindah perangkat atau berbagi paket skrip ke rekan tim. Saat impor, skrip duplikat otomatis dilewati.",
    () => "Tenang, semua file ekspor JSON hanya menyimpan panduan skrip atau riwayat evaluasi lokal — tidak pernah menyertakan kunci akses apa pun.",
    () => "Untuk menjaga data tidak hilang saat ganti browser, rutin unduh cadangan riwayat `.json` dari menu Pengaturan → **Data & Riwayat**.",
  ],
  greeting: [
    () => `Halo, selamat ${getTimeGreeting()}! Ada yang bisa dibantu?`,
    () => `Hai! ${capitalize(getTimeGreeting())} yang lancar ya. Santai aja, aku standby di sini.`,
    () => `Halo! Gimana kabarnya ${getTimeGreeting()} ini?`,
    () => `Waalaikumsalam / halo, selamat ${getTimeGreeting()}!`,
    (ctx) =>
      `Halo, selamat ${getTimeGreeting()}! ${scriptStatusPhrase(ctx.activeScriptCount)}${failedQueueNote(ctx.hasFailedQueue)}`,
  ],
  help: [
    (ctx) =>
      `Gampang kok: tekan tombol + untuk unggah video/audio roleplay, lalu kirim. Nanti keluar checklist, catatan waktu, dan format WA siap salin. ${scriptStatusPhrase(ctx.activeScriptCount)}`,
    (ctx) =>
      `Fitur utamanya: evaluasi video/audio roleplay, perbandingan Mode Cepat vs Lengkap, checklist & catatan waktu yang bisa diubah manual, salin format WA, dan unduh rekap Excel (.xlsx). ${scriptStatusPhrase(ctx.activeScriptCount)}`,
    (ctx) =>
      `Bisa bantu soal langkah evaluasi, aturan skrip, format WhatsApp, hitung cepat durasi SLA, atau kendala unggah & koneksi.${failedQueueNote(ctx.hasFailedQueue)}`,
  ],
  eval_steps: [
    (ctx) =>
      `Langkah evaluasi singkat:\n1. Pastikan panduan sudah terpasang di menu Skrip Aktif (${ctx.activeScriptCount} aktif).\n2. Pilih Mode Lengkap (video & gestur) atau Mode Cepat (hanya suara).\n3. Klik tombol + untuk melampirkan file video/audio lalu kirim.\n4. Tinjau checklist, lalu salin format WA atau unduh Excel.`,
    (ctx) =>
      `Caranya klik tombol + (atau tarik & lepas file video/audio ke layar) lalu kirim. Kalau hanya punya transkrip, tempel teks lengkapnya dengan nama pembicara di kolom bawah. ${scriptStatusPhrase(ctx.activeScriptCount)}`,
  ],
  mode_comparison: [
    () =>
      "Perbedaannya:\n- **Mode Lengkap**: ikut membaca visual, gestur, dan ekspresi dari video.\n- **Mode Cepat (Hanya Suara)**: fokus pada percakapan dan alur skrip, jauh lebih ringan dan cepat diproses.",
    () =>
      "Kalau butuh penilaian gestur dan penampilan, pakai **Mode Lengkap**. Kalau cuma mau cek ucapan, salam, dan urutan skrip dengan cepat serta hemat kuota, pilih **Mode Cepat (Hanya Suara)**.",
  ],
  checklist_sla: [
    () =>
      "Setiap poin checklist dinilai berdasarkan bukti ucapan dan tanda waktu `[MM:SS]`. Kalau suaranya kurang jelas atau buktinya belum muncul, tandai **Perlu Cek Manual** lalu klik tanda waktunya untuk langsung memutar ulang bagian tersebut.",
    () =>
      "Tips cek SLA: kamu bisa hitung selisih waktu langsung di chat ini (contoh: `02:15 - 01:40` atau `135 detik ke menit`). Poin checklist di kartu hasil juga bisa diubah manual dan skornya ikut berubah otomatis.",
  ],
  wa_format: [
    () =>
      "Setelah hasil evaluasi muncul, tekan tombol **Salin Format WA** untuk langsung mendapatkan ringkasan rapi siap kirim ke grup. Untuk arsip tim, klik **Unduh Rekap Excel (.xlsx)**.",
    () =>
      "Ringkasan WhatsApp dan file Excel selalu mengikuti hasil terbaru — kalau ada poin checklist yang kamu ubah manual, teks salinan WA dan skornya otomatis ikut terbarui.",
  ],
  troubleshoot_api: [
    (ctx) =>
      `Kalau muncul gangguan sementara atau kuota sedang penuh: tunggu beberapa saat lalu coba tekan **Ulangi yang Gagal**${ctx.hasFailedQueue ? " (saat ini ada antrean gagal yang siap diulang)" : ""}. Kamu juga bisa cek kunci di menu Pengaturan agar pergantian otomatis berjalan lancar.`,
    () =>
      "Jika kunci belum terbaca atau batas harian tercapai: buka Pengaturan, pastikan kunci yang dimasukkan masih aktif tanpa spasi berlebih, lalu simpan. Untuk evaluasi yang gagal karena gangguan sesaat, aplikasi otomatis mencoba ulang sebelum menandainya gagal.",
  ],
  troubleshoot_upload: [
    () =>
      "Kalau file gagal diunggah: pastikan formatnya didukung (`.mp4`, `.mov`, `.webm` untuk video; `.mp3`, `.wav`, `.m4a` untuk audio). Jika ukuran file terlalu besar atau koneksi lambat, coba pakai **Mode Cepat (Hanya Suara)** atau kompres videonya dulu.",
    () =>
      "File tidak terbaca biasanya karena format belum sesuai atau file rusak. Coba putar sebentar di perangkat untuk memastikan normal, atau unggah versi audio saja lewat tombol +.",
  ],
  script_rules: [
    (ctx) =>
      `Aturan Skrip Aktif (${ctx.activeScriptCount} aktif): semua panduan bisa diunggah di satu area yang sama (.pdf, .docx, .xlsx, .txt). Saat impor paket skrip JSON, skrip duplikat otomatis dilewati agar tidak menumpuk.`,
    () =>
      "Kamu bisa membagikan paket skrip ke rekan lain lewat fitur ekspor JSON di Pengaturan. File paket skrip hanya berisi isi panduan dan tidak menyertakan kunci pribadi apa pun.",
  ],
  privacy_masking: [
    () =>
      "Untuk menjaga kerahasiaan data: nomor sensitif (seperti rekening, NIK, atau nomor telepon) disamarkan sebelum dikirim ke layanan luar, dan fitur ekspor paket skrip maupun cadangan riwayat tidak pernah menyertakan kunci pribadimu.",
    () =>
      "Semua riwayat evaluasi dan pengaturan tersimpan lokal di browser perangkatmu. Sebelum berbagi file ekspor ke rekan kerja, tenang saja karena seluruh kunci akses dikecualikan otomatis.",
  ],
  premature_grading: [
    (ctx) =>
      `Siap dinilai! Tapi file video atau audio roleplay-nya belum dilampirkan. Klik tombol + di kiri bawah untuk unggah rekaman dulu ya. ${scriptStatusPhrase(ctx.activeScriptCount)}`,
    () =>
      "Aku belum bisa kasih skor karena rekamannya belum masuk. Unggah dulu video/audio roleplay-nya (atau tempel transkrip lengkap dengan nama pembicara).",
    (ctx) =>
      `Boleh banget dicek sekarang, tinggal lampirkan file .mp4/.mov/.webm atau audio .mp3/.wav/.m4a lewat tombol +. ${scriptStatusPhrase(ctx.activeScriptCount)}${failedQueueNote(ctx.hasFailedQueue)}`,
    () =>
      "Untuk mengecek kesesuaian skrip Teller, CS, Satpam, atau Universal Banker, aku butuh rekamannya dulu nih. Yuk unggah videonya atau tempel transkrip lengkapnya.",
  ],
  thanks: [
    () => "Sama-sama!",
    () => "Siap, senang bisa bantu.",
    () => "Sip, sama-sama ya.",
    () => "Oke siap, lanjut aja kapan pun kamu butuh.",
    () => "Mantap, makasih kembali!",
  ],
  refusal: [
    () => "Oke, santai aja. Kapan pun siap, tinggal lanjut.",
    () => "Sip, nggak buru-buru kok.",
    () => "Siap, ditungguin. Nggak usah dipaksa dulu.",
    () => "Oke deh, nanti aja juga aman.",
  ],
  annoyance: [
    () => "Oke, maaf ya. Aku diam dulu deh.",
    () => "Siap, nggak ngatur lagi kok.",
    () => "Oke noted, aku nggak cerewet lagi.",
    () => "Siap bos, aku kalem aja sekarang.",
  ],
  tired: [
    () => "Wajar capek, jangan lupa minum air putih sama istirahat bentar.",
    () => "Wah lagi ngantuk ya? Cuci muka atau stretching ringan lumayan bantu tuh.",
    () => "Pelan-pelan aja hari ini, nggak harus langsung beres semua.",
    () => "Semangat ya, sebentar lagi juga kelar. Kalau capek, jeda dulu 5 menit.",
  ],
  where_going: [
    () => "Aku nggak ke mana-mana kok, stay terus di layar ini.",
    () => "Di sini aja nih, masih standby di sini. Kamu sendiri mau ke mana?",
    () => "Stay aja di tempat. Kalau kamu mau pergi, hati-hati di jalan ya!",
  ],
  bot_banter: [
    () => "Haha maaf deh kalau jawabannya agak ngelantur. Mode santai ini emang sederhana.",
    () => "Hehe iya ya, kadang responku suka random. Coba tanya lagi lebih jelas deh.",
    () => "Wkwk bukan error kok, obrolan cepat ini jalan langsung di perangkat tanpa koneksi luar.",
  ],
  offtopic: [
    () => "Wkwk menarik juga tuh, tapi aku nggak terlalu jago bahas itu.",
    () => "Wah topiknya di luar jangkauanku nih, aku lebih paham urusan evaluasi roleplay BRI.",
    () => "Hehe soal itu aku angkat tangan dulu ya, biar nggak salah jawab.",
  ],
  fallback: [
    () =>
      `Hmm, aku belum yakin maksudnya. Mungkin yang kamu cari salah satu ini:\n- ${DEFAULT_SUGGESTIONS.join("\n- ")}`,
    () =>
      `Kurang nangkep nih, bisa perjelas sedikit? Atau coba tanya cepat:\n- ${DEFAULT_SUGGESTIONS.join("\n- ")}`,
  ],
};

interface ResolvedLiveState {
  scriptCount: number;
  hasApiKey?: boolean;
  sessionCount?: number;
  fastModeAudioOnly?: boolean;
  unitName?: string;
  slaLimit?: string;
}

function resolveLiveState(ctx: LocalChatContext): ResolvedLiveState {
  const scriptCount =
    typeof ctx.activeScriptsCount === "number" && Number.isFinite(ctx.activeScriptsCount)
      ? ctx.activeScriptsCount
      : typeof ctx.activeScriptCount === "number" && Number.isFinite(ctx.activeScriptCount)
        ? ctx.activeScriptCount
        : 0;
  return {
    scriptCount,
    hasApiKey: typeof ctx.hasApiKey === "boolean" ? ctx.hasApiKey : undefined,
    sessionCount:
      typeof ctx.sessionCount === "number" && Number.isFinite(ctx.sessionCount)
        ? ctx.sessionCount
        : undefined,
    fastModeAudioOnly:
      typeof ctx.fastModeAudioOnly === "boolean" ? ctx.fastModeAudioOnly : undefined,
    unitName: typeof ctx.unitName === "string" && ctx.unitName.trim() ? ctx.unitName.trim() : undefined,
    slaLimit: typeof ctx.slaLimit === "string" && ctx.slaLimit.trim() ? ctx.slaLimit.trim() : undefined,
  };
}

function detectTone(rawText: string, fallbackTone: LocalTone): LocalTone {
  const lower = rawText.toLowerCase();
  const formalHits = (
    lower.match(
      /\b(?:saya|anda|mohon|silakan|terima\s+kasih|selamat|bagaimana|apakah|tolong|izin|bapak|ibu|baiklah)\b/g
    ) ?? []
  ).length;
  const casualHits = (
    lower.match(
      /\b(?:aku|gw|gue|kamu|lu|bro|bang|kak|min|nih|sih|dong|kok|deh|aja|gimana|gmn|gak|nggak|ga|wkwk|hehe|sip|oke|yuk)\b/g
    ) ?? []
  ).length;
  if (formalHits > casualHits) return "formal";
  if (casualHits > formalHits) return "casual";
  return fallbackTone;
}

function applyTone(text: string, tone: LocalTone): string {
  if (tone !== "formal") return text;
  return text
    .replace(/\baku\b/g, "saya")
    .replace(/\bkamu\b/g, "Anda")
    .replace(/\bnggak\b/g, "tidak")
    .replace(/\bgak\b/g, "tidak")
    .replace(/\baja\b/g, "saja")
    .replace(/\b(nih|dong|deh|kok|sih)\b/g, "")
    .replace(/\s{2,}/g, " ")
    .replace(/\s+([.,!?])/g, "$1")
    .trim();
}

const TOPIC_LABELS: Readonly<Partial<Record<LocalChatCategory, string>>> = {
  greeting: "sapaan",
  math: "hitungan cepat",
  help: "panduan umum",
  eval_steps: "langkah evaluasi",
  mode_comparison: "Mode Cepat vs Mode Lengkap",
  checklist_sla: "checklist & SLA",
  wa_format: "format WhatsApp & Excel",
  troubleshoot_api: "kendala kunci & koneksi",
  troubleshoot_upload: "kendala unggah file",
  script_rules: "aturan skrip aktif",
  privacy_masking: "privasi & penyamaran nomor",
  premature_grading: "persiapan evaluasi",
};

const ENTITY_PATTERNS: ReadonlyArray<{ label: string; re: RegExp }> = [
  { label: "Universal Banker", re: /\b(?:universal\s+banker|ub)\b/i },
  { label: "Customer Service", re: /\b(?:customer\s+service|cs)\b/i },
  { label: "Teller", re: /\b(?:teller|teler)\b/i },
  { label: "Satpam", re: /\b(?:satpam|security|gm)\b/i },
  { label: "Mode Cepat", re: /\bmode\s+cepat\b|\bhanya\s+suara\b/i },
  { label: "Mode Lengkap", re: /\bmode\s+lengkap\b/i },
  { label: "WhatsApp", re: /\b(?:whatsapp|wa)\b/i },
  { label: "Excel", re: /\b(?:excel|xlsx)\b/i },
  { label: "Skrip Aktif", re: /\bskrip|script\b/i },
  { label: "SLA", re: /\bsla\b/i },
  { label: "Pengaturan", re: /\bpengaturan|setting|api\s*key|kunci\b/i },
];

function extractEntity(rawText: string, prevEntity: string | null): string | null {
  for (const item of ENTITY_PATTERNS) {
    if (item.re.test(rawText)) return item.label;
  }
  return prevEntity;
}

function buildLiveStateSuffix(
  category: LocalChatCategory,
  live: ResolvedLiveState
): string {
  const parts: string[] = [];

  if (
    category === "greeting" ||
    category === "help" ||
    category === "eval_steps"
  ) {
    if (live.unitName) parts.push(`Unit aktif: **${live.unitName}**.`);
    if (typeof live.fastModeAudioOnly === "boolean") {
      parts.push(
        `Mode saat ini: **${live.fastModeAudioOnly ? "Mode Cepat (Hanya Suara)" : "Mode Lengkap"}**.`
      );
    }
    if (typeof live.sessionCount === "number" && live.sessionCount > 0) {
      parts.push(`Ada **${live.sessionCount}** riwayat evaluasi tersimpan.`);
    }
  }

  if (category === "mode_comparison" && typeof live.fastModeAudioOnly === "boolean") {
    parts.push(
      `Saat ini kamu sedang memakai **${live.fastModeAudioOnly ? "Mode Cepat (Hanya Suara)" : "Mode Lengkap"}**.`
    );
  }

  if (category === "checklist_sla" && live.slaLimit) {
    parts.push(`Batas SLA aktif saat ini: **${live.slaLimit}**.`);
  }

  if (
    live.hasApiKey === false &&
    (category === "greeting" ||
      category === "help" ||
      category === "eval_steps" ||
      category === "troubleshoot_api" ||
      category === "premature_grading")
  ) {
    parts.push("Kunci belum diisi — **Buka Pengaturan** untuk menambahkan kunci terlebih dahulu.");
  }

  return parts.length > 0 ? ` ${parts.join(" ")}` : "";
}

function solveChainedMath(rawText: string, lastValue: number | null): MathResult | null {
  if (lastValue === null || !Number.isFinite(lastValue)) return null;
  const cleaned = rawText.toLowerCase().trim().replace(/[?=]/g, "").trim();

  const match = cleaned.match(
    /^(?:lalu|terus|trus|kemudian|hasilnya)?\s*(tambah|ditambah|kurang|dikurang|kali|dikali|bagi|dibagi|pangkat|modulo|mod|\+|\-|\*|x|×|\/|÷|%|\^)\s*(-?\d+(?:[.,]\d+)?)$/i
  );
  if (!match) return null;

  const opWord = match[1].toLowerCase();
  const operand = parseLocaleNumber(match[2]);
  if (!Number.isFinite(operand)) return null;

  let value: number | null = null;
  let symbol = "+";
  let spokenOp = "ditambah";
  let divideByZero = false;

  if (opWord === "tambah" || opWord === "ditambah" || opWord === "+") {
    value = lastValue + operand;
    symbol = "+";
    spokenOp = "ditambah";
  } else if (opWord === "kurang" || opWord === "dikurang" || opWord === "-") {
    value = lastValue - operand;
    symbol = "-";
    spokenOp = "dikurang";
  } else if (
    opWord === "kali" ||
    opWord === "dikali" ||
    opWord === "*" ||
    opWord === "x" ||
    opWord === "×"
  ) {
    value = lastValue * operand;
    symbol = "×";
    spokenOp = "dikali";
  } else if (
    opWord === "bagi" ||
    opWord === "dibagi" ||
    opWord === "/" ||
    opWord === "÷"
  ) {
    if (operand === 0) {
      divideByZero = true;
    } else {
      value = lastValue / operand;
    }
    symbol = "÷";
    spokenOp = "dibagi";
  } else if (opWord === "modulo" || opWord === "mod" || opWord === "%") {
    if (operand === 0) {
      divideByZero = true;
    } else {
      value = lastValue % operand;
    }
    symbol = "%";
    spokenOp = "modulo";
  } else if (opWord === "pangkat" || opWord === "^") {
    if (Math.abs(operand) > 1000) return null;
    const pow = Math.pow(lastValue, operand);
    if (!Number.isFinite(pow)) return null;
    value = pow;
    symbol = "^";
    spokenOp = "pangkat";
  } else {
    return null;
  }

  const prevLabel = formatNumber(lastValue);
  const opLabel = formatNumber(operand);
  return {
    kind: "arithmetic",
    expression: `${prevLabel} ${symbol} ${opLabel}`,
    spoken: `${prevLabel} ${spokenOp} ${opLabel}`,
    value,
    formatted: divideByZero ? "" : formatNumber(value ?? 0),
    divideByZero,
  };
}

type ShortFollowupKind =
  | "how"
  | "example"
  | "next"
  | "meaning"
  | "more"
  | "repeat"
  | "why"
  | "confusion";

const EXACT_PING_WORDS = new Set<string>([
  "p",
  "pp",
  "ping",
  "oi",
  "woi",
  "woy",
  "oy",
  "hey",
  "hai",
  "halo",
  "yuhu",
  "min",
  "bang",
  "bro",
  "cuy",
  "cek",
  "permisi",
  "misi",
  "masuk",
  "online",
]);

function detectExactPing(rawText: string): boolean {
  const stripped = rawText
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!stripped) return false;
  const words = stripped.split(" ").map((w) => collapseRepeatedLetters(w));
  if (words.length === 1) {
    return EXACT_PING_WORDS.has(words[0]);
  }
  if (words.length === 2) {
    const [a, b] = words;
    if (EXACT_PING_WORDS.has(a) && EXACT_PING_WORDS.has(b)) return true;
    if ((a === "cek" && b === "online") || (a === "halo" && b === "min")) return true;
  }
  return false;
}

function detectShortFollowup(rawText: string): ShortFollowupKind | null {
  const cleaned = rawText
    .toLowerCase()
    .trim()
    .replace(/[!?.,]+$/g, "")
    .replace(/\s+/g, " ");

  if (!cleaned || cleaned.split(" ").length > 4) return null;
  const collapsed = cleaned
    .split(" ")
    .map((w) => collapseRepeatedLetters(w))
    .join(" ");

  if (/^(?:caranya|gmn\s+caranya|gimana\s+caranya|bagaimana\s+caranya|cara\s+pakainya)$/.test(collapsed)) {
    return "how";
  }
  if (/^(?:contohnya|contoh|misalnya|contoh\s+donk|contoh\s+dong|kasih\s+contoh)$/.test(collapsed)) {
    return "example";
  }
  if (/^(?:terus|trus|lanjut|lanjutnya|habis\s+itu|lalu|selanjutnya)$/.test(collapsed)) {
    return "next";
  }
  if (/^(?:maksudnya|jelasin|jelaskan|kurang\s+paham|artinya|apa\s+maksudnya)$/.test(collapsed)) {
    return "meaning";
  }
  if (/^(?:hah|ha|hm|lah|lho|lo|apan|gimana\s+sih|gmn\s+sih|ga\s+paham|gak\s+paham|tidak\s+paham|bingung|kok\s+gitu)$/.test(collapsed)) {
    return "confusion";
  }
  if (/^(?:lainnya|yang\s+lain|ada\s+lagi|opsi\s+lain|versi\s+lain)$/.test(collapsed)) {
    return "more";
  }
  if (/^(?:ulang|ulangi|tadi\s+apa|bisa\s+diulang)$/.test(collapsed)) {
    return "repeat";
  }
  if (
    /^(?:ko\s+bisa|kok\s+bisa|kenapa|knp|kok\s+gitu|masa|masa\s+sih|serius|beneran|yg\s+bener|yang\s+bener)$/.test(
      collapsed
    )
  ) {
    return "why";
  }
  return null;
}

const FRUSTRATION_PHRASES = [
  "ga jelas",
  "tidak jelas",
  "gajelas",
  "nggak jelas",
  "gak jelas",
  "bukan itu",
  "ga nyambung",
  "tidak nyambung",
  "gak nyambung",
  "ngaco",
  "aneh",
  "bego",
  "lemot",
  "ribet",
  "bohong",
  "halu",
  "salah",
] as const;

const TESTING_IDENTITY_PHRASES = [
  "masih hidup",
  "aktif ga",
  "aktif tidak",
  "siapa lu",
  "siapa kamu",
  "ini bot ya",
  "bukan ai",
  "offline ya",
  "ngetes",
  "cuma tes",
  "cuma test",
  "mau tes",
  "mau test",
  "lagi tes",
  "lagi test",
] as const;

function detectFrustrationOrTesting(rawText: string): "frustration_banter" | "testing_identity" | null {
  const lowered = rawText
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!lowered) return null;
  const words = lowered.split(" ").map((w) => collapseRepeatedLetters(w));
  const padded = ` ${lowered} `;

  // Testing / bot identity check (runs before technical/error keywords!)
  for (const phrase of TESTING_IDENTITY_PHRASES) {
    if (padded.includes(` ${phrase} `)) return "testing_identity";
  }
  if (words.some((w) => w === "tes" || w === "test" || w === "ngetes" || w === "uji")) {
    return "testing_identity";
  }
  if (words.length <= 3 && words.includes("coba")) {
    return "testing_identity";
  }

  // Frustration / banter check
  for (const phrase of FRUSTRATION_PHRASES) {
    if (padded.includes(` ${phrase} `)) return "frustration_banter";
  }
  if (
    words.some(
      (w) =>
        w === "gajelas" ||
        w === "ngaco" ||
        w === "bego" ||
        w === "lemot" ||
        w === "ribet" ||
        w === "bohong" ||
        w === "halu"
    )
  ) {
    return "frustration_banter";
  }

  return null;
}

function buildContextualFollowupPool(
  kind: ShortFollowupKind,
  memory: LocalChatMemoryState,
  live: ResolvedLiveState
): ReplyTemplate[] | null {
  const intent = memory.lastIntent;
  if (!intent) return null;
  const topic = memory.lastTopic ?? TOPIC_LABELS[intent] ?? "topik tadi";
  const entityNote = memory.lastEntity ? ` (${memory.lastEntity})` : "";

  if (kind === "confusion") {
    return [
      () => `Oh maaf kalau bikin bingung soal **${topic}**${entityNote}. Intinya mau aku jelasin langkah singkatnya atau kasih contoh?`,
      () => `Santai, tadi aku lagi bahas **${topic}**${entityNote}. Bagian mana yang masih kurang jelas?`,
      () => `Sip, aku sederhanakan ya: soal **${topic}**${entityNote} itu tinggal ikuti menu utama atau tanya \`caranya?\` / \`contohnya?\`.`,
      () => `Oke pelan-pelan ya — maksudku tadi soal **${topic}**${entityNote}. Mau ulang atau pindah topik?`,
    ];
  }

  if (kind === "why") {
    if (intent === "math" && memory.lastMathSpoken) {
      if (memory.lastMathDivideByZero) {
        return [
          () => `Ya karena dalam matematika, ${memory.lastMathSpoken} nggak punya hasil yang pasti.`,
          () => `Soalnya nggak ada angka yang bisa dikali 0 buat jadi hasil ${memory.lastMathSpoken}.`,
        ];
      }
      if (memory.lastMathResult !== null) {
        const resLabel = formatNumber(memory.lastMathResult);
        return [
          () => `Ya kan ${memory.lastMathSpoken} tetap ${resLabel} dong!`,
          () => `Beneran, ${memory.lastMathExpr ?? memory.lastMathSpoken} hasilnya ya ${resLabel}.`,
        ];
      }
    }
    if (intent === "where_going") {
      return [
        () => "Ya gimana lagi, tugasku emang cuma standby di sini aja.",
        () => "Serius, nggak punya jadwal jalan-jalan kok.",
      ];
    }
    if (intent === "bot_banter" || intent === "frustration_banter") {
      return [
        () => "Hehe ya namanya juga balasan cepat, kadang suka terlalu simpel.",
        () => "Beneran aman kok, bukan bug yang aneh-aneh.",
      ];
    }
    return [
      () => `Penjelasan tadi soal ${topic}${entityNote} disesuaikan dengan alur kerja Evaluator BRI.`,
      () => `Ya karena aturan ${topic}${entityNote} memang dirancang supaya hasilnya rapi dan mudah dicek.`,
    ];
  }

  if (kind === "how") {
    const howMap: Partial<Record<LocalChatCategory, string>> = {
      eval_steps:
        "Klik tombol + di kiri bawah, pilih video/audio roleplay, pastikan mode sudah sesuai, lalu kirim.",
      mode_comparison:
        "Ganti mode langsung lewat tombol Mode Cepat (Hanya Suara) atau Mode Lengkap di dekat kolom kirim sebelum mengunggah.",
      checklist_sla:
        "Klik tanda waktu [MM:SS] pada kartu hasil untuk memutar ulang video, lalu klik status poin checklist kalau perlu mengubahnya manual.",
      wa_format:
        "Setelah kartu hasil muncul, tekan **Salin Format WA** untuk menempel ke grup, atau klik **Unduh Rekap Excel (.xlsx)**.",
      script_rules:
        "Buka menu **Skrip Aktif**, lalu seret file .pdf/.docx/.xlsx/.txt ke area unggah yang sama.",
      troubleshoot_api:
        "Buka Pengaturan, pastikan kunci masih aktif tanpa spasi berlebih, simpan, lalu tekan **Ulangi yang Gagal**.",
      troubleshoot_upload:
        "Pastikan format file .mp4/.mov/.webm atau .mp3/.wav/.m4a, atau aktifkan **Mode Cepat (Hanya Suara)** bila file terlalu besar.",
      privacy_masking:
        "Penyamaran nomor sensitif dan pengecualian kunci saat ekspor berjalan otomatis — kamu tidak perlu mengaturnya manual.",
      ffmpeg_info:
        "Aktifkan **Mode Cepat (Hanya Suara)** di dekat kolom kirim — aplikasi otomatis mengekstrak audio langsung di browser sebelum evaluasi.",
      backup_json:
        "Buka Pengaturan → **Data & Riwayat**, lalu klik Ekspor/Impor untuk menyimpan atau memulihkan file JSON secara aman.",
    };
    const msg =
      howMap[intent] ??
      `Untuk ${topic}${entityNote}, kamu bisa mulai dari menu utama atau unggah file lewat tombol + lalu kirim.`;
    return [() => msg, () => `Langkah singkatnya untuk ${topic}: ${msg}`];
  }

  if (kind === "example") {
    const exampleMap: Partial<Record<LocalChatCategory, string>> = {
      checklist_sla:
        "Contoh hitung SLA langsung di chat: ketik `02:15 - 01:40` (hasil: 35 detik) atau `135 detik ke menit` (hasil: 2 menit 15 detik).",
      math:
        "Contoh lain yang bisa dihitung cepat: `20% dari 150000`, `(10 + 5) * 2`, atau sambung dari hasil terakhir seperti `tambah 50`.",
      mode_comparison:
        "Contoh: kalau ingin menilai gestur & senyum Satpam/Teller, pakai **Mode Lengkap**. Kalau cuma mengecek ucapan salam, pakai **Mode Cepat**.",
      wa_format:
        "Contoh isi ringkasan WA: Unit, Peran, Skor Checklist terbaru, Status SLA, catatan waktu [MM:SS], dan rekomendasi singkat.",
      script_rules:
        "Contoh format yang didukung: `skrip-teller.pdf`, `panduan-cs.docx`, `checklist-sla.xlsx`, atau `catatan.txt`.",
      privacy_masking:
        "Contoh: nomor rekening, NIK, atau nomor telepon yang muncul dalam percakapan akan disamarkan sebelum dikirim ke layanan luar.",
      backup_json:
        "Contoh file yang dibuat: `paket-skrip-bri.json` (khusus skrip, tanpa kunci) dan `cadangan-riwayat-bri-YYYY-MM-DD.json`.",
    };
    const msg =
      exampleMap[intent] ??
      `Contoh pertanyaan untuk ${topic}: coba ketik "langkah evaluasi video" atau "02:15 - 01:40" buat tes cepat.`;
    return [() => msg, () => `Misalnya begini untuk ${topic}: ${msg}`];
  }

  if (kind === "next") {
    const nextMap: Partial<Record<LocalChatCategory, string>> = {
      eval_steps:
        "Setelah file dikirim dan kartu hasil keluar, tinjau poin checklist, cek tanda waktu [MM:SS], lalu salin format WA atau unduh Excel.",
      script_rules:
        `Setelah skrip tersimpan (${live.scriptCount} aktif saat ini), kembali ke chat, lampirkan rekaman lewat tombol +, lalu mulai evaluasi.`,
      troubleshoot_api:
        "Setelah kunci diperbarui di Pengaturan, kembali ke halaman chat dan klik **Ulangi yang Gagal** agar antrean langsung berjalan lagi.",
      wa_format:
        "Setelah format WA tersalin, tinggal tempel di grup tim. Kalau butuh arsip bulanan, klik **Unduh Rekap Excel (.xlsx)**.",
      checklist_sla:
        "Setelah poin checklist diperiksa atau diubah manual, skor dan teks salinan WA otomatis ikut terbarui — tinggal salin hasilnya.",
    };
    const msg =
      nextMap[intent] ??
      `Lanjutan dari ${topic}${entityNote}: pastikan skrip aktif siap (${live.scriptCount} aktif), lalu unggah rekaman lewat tombol +.`;
    return [() => msg, () => `Habis itu: ${msg}`];
  }

  if (kind === "meaning") {
    return [
      () =>
        `Sederhananya, **${topic}**${entityNote} membantu kamu mengecek kesesuaian roleplay BRI lebih cepat dan rapi tanpa bingung istilah teknis.`,
      () =>
        `Intinya begini: pembahasan **${topic}**${entityNote} tadi dipakai supaya proses evaluasi, cek waktu, dan laporan ke grup jadi lebih praktis.`,
    ];
  }

  if (kind === "more" || kind === "repeat") {
    if (intent === "math" && memory.lastMathResult !== null) {
      const resLabel = formatNumber(memory.lastMathResult);
      return [
        () => `Hasil hitungan terakhir tadi: ${memory.lastMathExpr ?? memory.lastMathSpoken ?? ""} = **${resLabel}**.`,
        () => `Aku ulang ya, angka terakhirnya **${resLabel}**. Bisa langsung lanjut ketik \`tambah 10\` atau \`kali 2\`.`,
      ];
    }
    if (intent !== "math") {
      return REPLY_BANK[intent];
    }
  }

  return null;
}

function pickFromPool(
  category: LocalChatCategory,
  pool: ReplyTemplate[],
  ctx: LocalChatContext,
  confidence: number,
  memoryIn: LocalChatMemoryState,
  tone: LocalTone,
  topic: string | null,
  entity: string | null,
  suggestions?: string[],
  mathPatch?: {
    mathResult?: number | null;
    mathExpr?: string | null;
    mathSpoken?: string | null;
    mathDivideByZero?: boolean;
  },
  fallbackMenuTurn?: number
): LocalChatReply {
  const blocked = new Set<string>(memoryIn.recentReplyIds);
  if (ctx.lastReplyKey) blocked.add(ctx.lastReplyKey);

  let candidates = pool
    .map((template, idx) => ({ key: `${category}-${idx}`, template }))
    .filter((item) => !blocked.has(item.key));

  if (candidates.length === 0) {
    const lastKey =
      ctx.lastReplyKey ?? memoryIn.recentReplyIds[memoryIn.recentReplyIds.length - 1];
    candidates = pool
      .map((template, idx) => ({ key: `${category}-${idx}`, template }))
      .filter((item) => item.key !== lastKey);
  }

  const pickList =
    candidates.length > 0 ? candidates : [{ key: `${category}-0`, template: pool[0] }];
  const chosen = pickList[Math.floor(Math.random() * pickList.length)];

  const live = resolveLiveState(ctx);
  const rawReply =
    typeof chosen.template === "function" ? chosen.template(ctx) : chosen.template;
  const enriched = `${rawReply}${buildLiveStateSuffix(category, live)}`;
  const reply = applyTone(enriched, tone);

  const nextMemory: LocalChatMemoryState = {
    ...pushMemoryTurn(memoryIn, {
      intent: category,
      topic,
      entity,
      replyId: chosen.key,
      tone,
      ...(mathPatch ?? {}),
    }),
    turnCount: memoryIn.turnCount + 1,
    lastFallbackMenuTurn:
      typeof fallbackMenuTurn === "number"
        ? fallbackMenuTurn
        : memoryIn.lastFallbackMenuTurn,
  };
  moduleMemoryState = nextMemory;

  return {
    reply,
    category,
    key: chosen.key,
    confidence,
    ...(suggestions ? { suggestions } : {}),
    memory: nextMemory,
  };
}

function buildMathReply(result: MathResult): string[] {
  if (result.divideByZero) {
    return [
      "Kalau dibagi 0 hasilnya nggak terdefinisi nih.",
      "Nggak bisa dibagi 0, nanti kalkulatornya protes.",
      "Wah, pembagian 0 nggak punya hasil yang valid.",
    ];
  }
  if (result.kind === "sla_duration") {
    return [
      `Hasil durasi ${result.expression}: **${result.formatted}**.`,
      `Kalau dihitung cepat, ${result.spoken} = **${result.formatted}**.`,
    ];
  }
  if (result.kind === "percentage") {
    return [
      `Hasil ${result.spoken} = **${result.formatted}**.`,
      `Kalau dihitung cepat, ${result.expression} = **${result.formatted}**.`,
    ];
  }
  return [
    `Hasilnya ${result.formatted}.`,
    `${result.expression} = ${result.formatted}.`,
    `Kalau dihitung cepat, ${result.formatted} nih.`,
  ];
}

/**
 * Heuristik ringan untuk membedakan transkrip roleplay panjang yang ditempel langsung
 * dari obrolan singkat/santai tanpa lampiran video.
 */
export function isLikelyTranscript(rawText: string): boolean {
  const text = rawText.trim();
  if (!text) return false;
  const hasTimestamp = /\[\d{1,3}:\d{2}(?::\d{2})?\]/.test(text);
  const speakerLines = text
    .split(/\r?\n/)
    .filter((line) =>
      /^\s*(teller|cs|customer\s+service|satpam|security|gm|ub|universal\s+banker|nasabah|pegawai|staff|petugas|supervisor|branch|brm)\s*[:\-]/i.test(
        line
      )
    );
  if (hasTimestamp && text.length >= 40) return true;
  if (speakerLines.length >= 2) return true;
  const wordCount = text.split(/\s+/).filter(Boolean).length;
  if (text.length >= 200 && wordCount >= 30) return true;
  return false;
}

const FALLBACK_COOLDOWN_TURNS = 4;

/**
 * Menghasilkan balasan lokal natural tanpa memanggil API Gemini/OpenRouter/FreeAI
 * ketika pengguna mengirim pesan di Evaluasi Baru tanpa melampirkan video/audio.
 */
export function generateLocalReply(
  text: string,
  ctx: LocalChatContext
): LocalChatReply {
  const raw = text.trim().replace(/\s+/g, " ");
  const memoryIn = hydrateMemoryState(moduleMemoryState, ctx.memory);
  const live = resolveLiveState(ctx);
  const tone = detectTone(raw, memoryIn.lastTone);
  const entity = extractEntity(raw, memoryIn.lastEntity);
  const nextTurnNumber = memoryIn.turnCount + 1;

  // 1. Math / chained math / SLA MM:SS / percentage
  const chained = solveChainedMath(raw, memoryIn.lastMathResult);
  if (chained) {
    return pickFromPool(
      "math",
      buildMathReply(chained),
      ctx,
      1.0,
      memoryIn,
      tone,
      "hitungan cepat",
      entity,
      undefined,
      {
        mathResult: chained.divideByZero ? null : chained.value,
        mathExpr: chained.expression,
        mathSpoken: chained.spoken,
        mathDivideByZero: chained.divideByZero,
      }
    );
  }

  const mathResult = solveOfflineMath(raw);
  if (mathResult) {
    return pickFromPool(
      "math",
      buildMathReply(mathResult),
      ctx,
      1.0,
      memoryIn,
      tone,
      mathResult.kind === "sla_duration" ? "durasi SLA" : "hitungan cepat",
      entity,
      undefined,
      {
        mathResult: mathResult.divideByZero ? null : mathResult.value,
        mathExpr: mathResult.expression,
        mathSpoken: mathResult.spoken,
        mathDivideByZero: mathResult.divideByZero,
      }
    );
  }

  // 2. Exact ping / interjections ("p", "pp", "woi", "halo", "min", "online")
  if (detectExactPing(raw)) {
    return pickFromPool(
      "ping",
      REPLY_BANK.ping,
      ctx,
      0.95,
      memoryIn,
      tone,
      "sapaan",
      entity
    );
  }

  // 3. Context follow-up ("caranya?", "contohnya?", "terus?", "maksudnya?", "hah?", "lainnya", "ulang")
  const followupKind = detectShortFollowup(raw);
  if (followupKind && memoryIn.lastIntent) {
    const pool = buildContextualFollowupPool(followupKind, memoryIn, live);
    if (pool && pool.length > 0) {
      return pickFromPool(
        memoryIn.lastIntent,
        pool,
        ctx,
        0.85,
        memoryIn,
        tone,
        memoryIn.lastTopic ?? TOPIC_LABELS[memoryIn.lastIntent] ?? null,
        entity
      );
    }
  }

  // 4. Frustration / banter / testing / bot-identity (strictly before technical/domain intents)
  const socialCheck = detectFrustrationOrTesting(raw);
  if (socialCheck) {
    return pickFromPool(
      socialCheck,
      REPLY_BANK[socialCheck],
      ctx,
      0.92,
      memoryIn,
      tone,
      socialCheck === "testing_identity" ? "status asisten" : "obrolan santai",
      entity
    );
  }

  // 5 & 6. BRI roleplay domain + general small-talk via weighted scoring
  const normalized = normalizeIndonesianText(raw);
  const scored = scoreIntents(normalized);
  const top = scored[0];

  if (!top || top.score < MIN_INTENT_SCORE) {
    const canShowMenu =
      memoryIn.lastFallbackMenuTurn === null ||
      nextTurnNumber - memoryIn.lastFallbackMenuTurn >= FALLBACK_COOLDOWN_TURNS;

    if (canShowMenu) {
      return pickFromPool(
        "fallback",
        REPLY_BANK.fallback,
        ctx,
        top ? Number(Math.min(0.49, top.score / 10).toFixed(2)) : 0,
        memoryIn,
        tone,
        memoryIn.lastTopic,
        entity,
        DEFAULT_SUGGESTIONS,
        undefined,
        nextTurnNumber
      );
    }

    return pickFromPool(
      "fallback",
      SHORT_FALLBACK_REPLIES,
      ctx,
      top ? Number(Math.min(0.49, top.score / 10).toFixed(2)) : 0,
      memoryIn,
      tone,
      memoryIn.lastTopic,
      entity
    );
  }

  const confidence = Number(Math.min(0.99, top.score / 12).toFixed(2));
  const topic = TOPIC_LABELS[top.category] ?? memoryIn.lastTopic;
  return pickFromPool(
    top.category,
    REPLY_BANK[top.category],
    ctx,
    confidence,
    memoryIn,
    tone,
    topic,
    entity
  );
}
