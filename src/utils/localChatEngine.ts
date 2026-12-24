export interface LocalChatContext {
  activeScriptCount: number;
  hasFailedQueue?: boolean;
  lastReplyKey?: string;
}

export type LocalChatCategory =
  | "greeting"
  | "math"
  | "help"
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
}

type ReplyTemplate = string | ((ctx: LocalChatContext) => string);

const MAX_RECENT_KEYS = 5;
const recentReplyKeys: string[] = [];

// 1-step context memory for natural follow-up questions ("ko bisa", "kenapa", "masa")
let lastCategory: LocalChatCategory | null = null;
let lastMathExpr: string | null = null;
let lastMathResult: string | null = null;
let lastMathSpoken: string | null = null;
let lastMathDivideByZero = false;

function recordRecentKey(key: string): void {
  const existingIdx = recentReplyKeys.indexOf(key);
  if (existingIdx !== -1) {
    recentReplyKeys.splice(existingIdx, 1);
  }
  recentReplyKeys.push(key);
  if (recentReplyKeys.length > MAX_RECENT_KEYS) {
    recentReplyKeys.shift();
  }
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

const BINARY_MATH_RE =
  /(?:^|[^\d.,])(-?\d+(?:[.,]\d+)?)\s*([+\-*/x×÷])\s*(-?\d+(?:[.,]\d+)?)(?:$|[^\d.,])/i;

interface MathMatchResult {
  expression: string;
  spoken: string;
  value: number | null;
  divideByZero: boolean;
}

function solveSimpleMath(rawText: string): MathMatchResult | null {
  const match = rawText.match(BINARY_MATH_RE);
  if (!match) return null;

  const left = Number(match[1].replace(",", "."));
  const rawOp = match[2].toLowerCase();
  const right = Number(match[3].replace(",", "."));
  if (!Number.isFinite(left) || !Number.isFinite(right)) return null;

  if (rawOp === "+") {
    return {
      expression: `${match[1]} + ${match[3]}`,
      spoken: `${match[1]} ditambah ${match[3]}`,
      value: left + right,
      divideByZero: false,
    };
  }
  if (rawOp === "-") {
    return {
      expression: `${match[1]} - ${match[3]}`,
      spoken: `${match[1]} dikurang ${match[3]}`,
      value: left - right,
      divideByZero: false,
    };
  }
  if (rawOp === "*" || rawOp === "x" || rawOp === "×") {
    return {
      expression: `${match[1]} × ${match[3]}`,
      spoken: `${match[1]} dikali ${match[3]}`,
      value: left * right,
      divideByZero: false,
    };
  }
  if (rawOp === "/" || rawOp === "÷") {
    if (right === 0) {
      return {
        expression: `${match[1]} ÷ ${match[3]}`,
        spoken: `${match[1]} dibagi ${match[3]}`,
        value: null,
        divideByZero: true,
      };
    }
    return {
      expression: `${match[1]} ÷ ${match[3]}`,
      spoken: `${match[1]} dibagi ${match[3]}`,
      value: left / right,
      divideByZero: false,
    };
  }
  return null;
}

function pickFromPool(
  category: LocalChatCategory,
  pool: ReplyTemplate[],
  ctx: LocalChatContext
): LocalChatReply {
  const blocked = new Set<string>(recentReplyKeys);
  if (ctx.lastReplyKey) blocked.add(ctx.lastReplyKey);

  let candidates = pool
    .map((template, idx) => ({ key: `${category}-${idx}`, template }))
    .filter((item) => !blocked.has(item.key));

  // If pool is smaller than recent buffer, only avoid the single most recent key.
  if (candidates.length === 0) {
    const lastKey = ctx.lastReplyKey ?? recentReplyKeys[recentReplyKeys.length - 1];
    candidates = pool
      .map((template, idx) => ({ key: `${category}-${idx}`, template }))
      .filter((item) => item.key !== lastKey);
  }

  const pickList =
    candidates.length > 0 ? candidates : [{ key: `${category}-0`, template: pool[0] }];
  const chosen = pickList[Math.floor(Math.random() * pickList.length)];
  recordRecentKey(chosen.key);

  const reply =
    typeof chosen.template === "function" ? chosen.template(ctx) : chosen.template;

  return { reply, category, key: chosen.key };
}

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

const GREETING_RE =
  /^(?:hai+|halo+|helo+|hi+|hey+|p+|ping|bro|bang|bg|sis|min|gan|om|mas|mba|mbak|kak|bund|bunda|bu|pak|bos|selamat\s+(?:pagi|siang|sore|malam)|pagi+|siang+|sore+|malam+|assalamu['’]?alaikum|salam|shalom|om\s+swastiastu)(?:\s+(?:bro|bang|bg|sis|min|gan|om|semuanya|kak|pak|bu|bund|bunda|mas|mba|mbak|rek|guys|bot|ai))?[!.,?]*$/i;

const GREETING_CONTAINS_RE =
  /\b(?:hai+|halo+|helo+|assalamu['’]?alaikum|selamat\s+(?:pagi|siang|sore|malam))\b/i;

const ANNOYANCE_RE =
  /\b(?:ngatur|nyocot|bacot|bcot|bawel|cerewet|berisik|brisik|diem|diam|stfu|shut\s+up|apa\s*sih?|apasi|nyebelin|resek|ganggu|sut|sshh+|(?:o?jok?)\s+ngomon[gh]|ngomon[gh]\s+ae)\b/i;

const REFUSAL_RE =
  /\b(?:ga\s*mau|gak\s*mau|gk\s*mau|gamau|ogah|malas|males|mager|nanti\s*(?:dulu|aja|saja|lah)?|ntar\s*(?:dulu|aja|saja|lah)?|besok\s*(?:aja|saja)?|kapan[\s-]?kapan|ga\s+dulu|gak\s+dulu|engga\s+dulu|skip\s+dulu)\b/i;

const TIRED_RE =
  /\b(?:capek|cape|capekk+|lelah|penat|bosen|bosan|gabut|ngantuk|mengantuk|pusing|mumet|burnout|letih|tepar|leyeh)\b/i;

const WHERE_GOING_RE =
  /\b(?:mau\s+kmn|mau\s+kemana|mo\s+kmn|mo\s+kemana|pergi|kemana|kmn)\b/i;

const BOT_BANTER_RE =
  /\b(?:ai\s+ga\s+jelas|ai\s+gak\s+jelas|gak\s+jelas|ga\s+jelas|gk\s+jelas|bot\s+aneh|ai\s+aneh|error\s+ya|ngaco|halu)\b/i;

const FOLLOWUP_RE =
  /^(?:ko\s+bisa|kok\s+bisa|kenapa|knp|kok\s+gitu|masa|masa\s+sih|serius|beneran|yg\s+bener|yang\s+bener)[!?.,\s]*$/i;

const THANKS_RE =
  /\b(?:makasih|terima\s*kasih|trims|thanks|thx|mantap|mantul|keren|bagus\s+banget|jos|terbaik|sip|siap|oke+|ok|okay|okey|noted|baik|good\s+job)\b/i;

const HELP_RE =
  /\b(?:cara|gimana|bagaimana|panduan|tutorial|help|bantuan|skrip|script|mode\s+cepat|hanya\s+suara|excel|xlsx|rekap|format\s+wa|whatsapp|fitur|bisa\s+apa|fungsi|langkah|mulai)\b/i;

const GRADING_RE =
  /\b(?:nilai|skor|score|cek|evaluasi|audit|review|periksa|analisis|analisa|teller|cs|customer\s+service|satpam|security|gm|universal\s+banker|roleplay|rekaman|video|audio|mp4|mp3|m4a|wav|transkrip|sla|checklist)\b/i;

const OFFTOPIC_RE =
  /\b(?:makan|lapar|kopi|teh|bakso|mie|nasi|resep|masak|cemilan|jajan|cuaca|hujan|panas|dingin|mendung|gerah|joke|jokes|lucu|ngakak|receh|pantun|tebak|coding|kode|python|javascript|typescript|react|html|css|bug|error\s+code|siapa\s+kamu|kamu\s+siapa|nama\s+kamu|pacar|jomblo|curhat|cinta|galau|bola|timnas|game|gaming|film|nonton|lagu|musik|tidur|skincare|saham|crypto|ramalan|zodiak|liburan|healing)\b/i;

const REPLY_BANK: Record<Exclude<LocalChatCategory, "math">, ReplyTemplate[]> = {
  greeting: [
    () => `Halo, selamat ${getTimeGreeting()}! Ada yang bisa dibantu?`,
    () => `Hai! ${capitalize(getTimeGreeting())} yang lancar ya. Santai aja, aku standby di sini.`,
    () => `Halo! Gimana kabarnya ${getTimeGreeting()} ini?`,
    () => `Waalaikumsalam / halo, selamat ${getTimeGreeting()}!`,
    () => `Yo, halo! ${capitalize(getTimeGreeting())} — ada yang mau diobrolin atau dicek?`,
    () => `Hai, selamat ${getTimeGreeting()}! Lagi santai atau sudah mulai kerja?`,
    (ctx) =>
      `Halo, selamat ${getTimeGreeting()}! ${scriptStatusPhrase(ctx.activeScriptCount)}${failedQueueNote(ctx.hasFailedQueue)}`,
  ],
  help: [
    (ctx) =>
      `Gampang kok: tekan tombol + untuk unggah video/audio roleplay, lalu kirim. Nanti keluar checklist, catatan waktu, dan format WA siap salin. ${scriptStatusPhrase(ctx.activeScriptCount)}`,
    (ctx) =>
      `Alurnya singkat: 1) Cek panduan di menu Skrip Aktif (${ctx.activeScriptCount} aktif), 2) Pilih mode Lengkap atau Cepat (hanya suara), 3) Kirim rekaman. Hasilnya juga bisa diunduh ke Excel (.xlsx).`,
    (ctx) =>
      `Kalau mau lebih ringan dan cepat, pilih mode Cepat (Hanya Suara) di dekat kolom kirim. Cocok buat fokus ke isi percakapan & alur skrip. ${scriptStatusPhrase(ctx.activeScriptCount)}`,
    (ctx) =>
      `Menu Skrip Aktif sekarang berisi ${ctx.activeScriptCount} file. Bisa unggah banyak file sekaligus (.pdf, .docx, .xlsx, .txt) di sana.${failedQueueNote(ctx.hasFailedQueue)}`,
    () =>
      "Setelah hasil evaluasi muncul, tinggal klik Salin Format WA atau Unduh Rekap Excel (.xlsx). Poin checklist juga bisa diubah manual kalau perlu.",
    (ctx) =>
      `Caranya klik tombol + (atau tarik & lepas file video/audio ke layar) lalu kirim. Kalau cuma ada transkrip, tempel saja teks lengkapnya di kolom bawah. ${scriptStatusPhrase(ctx.activeScriptCount)}`,
    () =>
      "Mode Lengkap ikut membaca visual dan gestur video, sedangkan mode Cepat fokus pada suara dan skrip jadi prosesnya lebih ngebut.",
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
    () =>
      "Skor dan checklist belum bisa dihitung kalau bahannya belum masuk. Tekan tombol + untuk melampirkan video/audio roleplay ya.",
    (ctx) =>
      `Siap bantu audit roleplay-nya! Pastikan file rekaman sudah terlampir sebelum kirim pesan. Saat ini ada ${ctx.activeScriptCount} skrip aktif.`,
    () =>
      "Biar nggak asal nebak skor, kirimkan dulu rekaman roleplay atau transkrip percakapannya di sini. Nanti langsung aku bedah per poin checklist.",
  ],
  thanks: [
    () => "Sama-sama!",
    () => "Siap, senang bisa bantu.",
    () => "Sip, sama-sama ya.",
    () => "Oke siap, lanjut aja kapan pun kamu butuh.",
    () => "Mantap, makasih kembali!",
    () => "Beres, semoga harinya lancar.",
    () => "Sama-sama, kalau butuh apa-apa panggil aja.",
  ],
  refusal: [
    () => "Oke, santai aja. Kapan pun siap, tinggal lanjut.",
    () => "Sip, nggak buru-buru kok.",
    () => "Wajar banget, kerjain pas lagi mood aja.",
    () => "Siap, ditungguin. Nggak usah dipaksa dulu.",
    () => "Oke deh, nanti aja juga aman.",
    () => "Santai, aku nggak ke mana-mana kok.",
    () => "Aman, istirahat dulu aja kalau belum sempat.",
  ],
  annoyance: [
    () => "Oke, maaf ya. Aku diam dulu deh.",
    () => "Siap, nggak ngatur lagi kok.",
    () => "Hehe iya deh, salahku kebanyakan ngomong.",
    () => "Oke, sip. Pelan-pelan aja.",
    () => "Iya maaf, aku minggir dulu ya.",
    () => "Oke noted, aku nggak cerewet lagi.",
    () => "Siap bos, aku kalem aja sekarang.",
  ],
  tired: [
    () => "Wajar capek, jangan lupa minum air putih sama rebahan bentar.",
    () => "Sama-sama manusiawi kok kalau bosen. Istirahat sebentar dulu aja.",
    () => "Wah lagi ngantuk ya? Cuci muka atau stretching ringan lumayan bantu tuh.",
    () => "Pelan-pelan aja hari ini, nggak harus langsung beres semua.",
    () => "Gabut sedikit nggak masalah, yang penting jangan sampai kelelahan.",
    () => "Semangat ya, sebentar lagi juga kelar. Kalau capek, jeda dulu 5 menit.",
    () => "Duh kebayang rasanya. Santai dulu aja, biar pikiran agak seger lagi.",
  ],
  where_going: [
    () => "Aku nggak ke mana-mana kok, stay terus di layar ini.",
    () => "Di sini aja nih, nggak punya kaki buat jalan-jalan.",
    () => "Mau jalan ke mana ya, paling banter cuma pindah tab.",
    () => "Nggak pergi kok, masih standby di sini. Kamu sendiri mau ke mana?",
    () => "Stay aja di tempat. Kalau kamu mau pergi, hati-hati di jalan ya!",
  ],
  bot_banter: [
    () => "Haha maaf deh kalau jawabannya agak ngelantur. Mode santai ini emang sederhana.",
    () => "Wkwk bukan error kok, emang obrolan santai ini dijawab langsung tanpa mikir panjang.",
    () => "Hehe iya ya, kadang responku suka random. Coba tanya lagi lebih jelas deh.",
    () => "Waduh ketahuan agak aneh ya jawabanku. Santai, masih aman terkendali kok.",
    () => "Haha ampun, lagi nggak konek aja tadi. Ada yang bisa aku bantu?",
  ],
  offtopic: [
    () => "Wkwk menarik juga tuh, tapi aku nggak terlalu jago bahas itu.",
    () => "Wah topiknya di luar jangkauanku nih, maaf ya.",
    () => "Hehe soal itu aku angkat tangan dulu, takut malah ngaco jawabnya.",
    () => "Seru juga ngobrol santai, cuma pengetahuanku terbatas buat topik itu.",
    () => "Duh nggak bisa banyak bantu soal itu nih, aku cuma paham urusan evaluasi roleplay.",
    () => "Haha ada-ada aja pertanyaannya. Biar nggak salah jawab, aku pass dulu ya.",
    () => "Boleh sih ngobrol random, tapi kayaknya aku bakal kalah wawasan di topik itu.",
  ],
  fallback: [
    () => "Hmm, maksudnya gimana nih?",
    () => "Siap, kebaca kok pesannya.",
    () => "Oh gitu ya, lanjut aja.",
    () => "Oke deh, aku nyimak aja dulu.",
    () => "Hehe kurang nangkep nih, bisa diulang lebih jelas?",
    () => "Boleh, santai aja.",
    () => "Iya siap, kalau butuh bantuan tinggal bilang aja.",
  ],
};

function buildMathReply(result: MathMatchResult): string[] {
  if (result.divideByZero) {
    return [
      "Kalau dibagi 0 hasilnya nggak terdefinisi nih.",
      "Nggak bisa dibagi 0, nanti kalkulatornya protes.",
      "Wah, pembagian 0 nggak punya hasil yang valid.",
    ];
  }
  const ans = formatNumber(result.value ?? 0);
  return [
    `Hasilnya ${ans}.`,
    `Kalau dihitung cepat, ${ans} nih.`,
    `Jawabannya ${ans}.`,
    `${result.expression} = ${ans}.`,
    `Dapet ${ans} tuh.`,
    `Simpel aja, ${ans}.`,
  ];
}

function buildFollowupPool(): ReplyTemplate[] {
  if (lastCategory === "math" && lastMathSpoken) {
    if (lastMathDivideByZero) {
      return [
        `Ya karena dalam matematika, ${lastMathSpoken} nggak punya hasil yang pasti.`,
        `Soalnya nggak ada angka yang bisa dikali 0 buat jadi hasil ${lastMathSpoken}.`,
      ];
    }
    if (lastMathResult !== null) {
      return [
        `Ya kan ${lastMathSpoken} tetap ${lastMathResult} dong!`,
        `Simpel kok, dari hitungan ${lastMathSpoken} memang ketemunya ${lastMathResult}.`,
        `Beneran, ${lastMathExpr ?? lastMathSpoken} hasilnya ya ${lastMathResult}.`,
      ];
    }
  }
  if (lastCategory === "where_going") {
    return [
      "Ya gimana lagi, tugasku emang cuma standby di sini aja.",
      "Serius, nggak punya jadwal jalan-jalan kok.",
    ];
  }
  if (lastCategory === "bot_banter") {
    return [
      "Hehe ya namanya juga balasan cepat, kadang suka terlalu simpel.",
      "Beneran aman kok, bukan bug yang aneh-aneh.",
    ];
  }
  return [
    "Hehe ya begitu adanya, menurutku sih masuk akal.",
    "Serius kok, nggak ada maksud aneh-aneh.",
    "Ya gitu deh, kalau ada yang kurang jelas bilang aja.",
  ];
}

function detectCategory(rawText: string): Exclude<LocalChatCategory, "math"> {
  const normalized = rawText.trim().replace(/\s+/g, " ");
  if (!normalized) return "fallback";
  if (ANNOYANCE_RE.test(normalized)) return "annoyance";
  if (BOT_BANTER_RE.test(normalized)) return "bot_banter";
  if (WHERE_GOING_RE.test(normalized)) return "where_going";
  if (REFUSAL_RE.test(normalized)) return "refusal";
  if (TIRED_RE.test(normalized)) return "tired";
  if (GREETING_RE.test(normalized)) return "greeting";
  if (HELP_RE.test(normalized)) return "help";
  if (GRADING_RE.test(normalized)) return "premature_grading";
  if (THANKS_RE.test(normalized) && normalized.split(" ").length <= 6) return "thanks";
  if (OFFTOPIC_RE.test(normalized)) return "offtopic";
  if (GREETING_CONTAINS_RE.test(normalized)) return "greeting";
  if (THANKS_RE.test(normalized)) return "thanks";
  return "fallback";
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
  if (text.length >= 200 && wordsOrLong(wordCount)) return true;
  return false;
}

function wordsOrLong(wordCount: number): boolean {
  return wordCount >= 30;
}

/**
 * Menghasilkan balasan lokal natural tanpa memanggil API Gemini/OpenRouter/FreeAI
 * ketika pengguna mengirim pesan di Evaluasi Baru tanpa melampirkan video/audio.
 */
export function generateLocalReply(
  text: string,
  ctx: LocalChatContext
): LocalChatReply {
  const normalized = text.trim().replace(/\s+/g, " ");

  const mathResult = solveSimpleMath(normalized);
  if (mathResult) {
    lastCategory = "math";
    lastMathExpr = mathResult.expression;
    lastMathSpoken = mathResult.spoken;
    lastMathDivideByZero = mathResult.divideByZero;
    lastMathResult = mathResult.divideByZero ? null : formatNumber(mathResult.value ?? 0);
    return pickFromPool("math", buildMathReply(mathResult), ctx);
  }

  if (lastCategory && FOLLOWUP_RE.test(normalized)) {
    const replyCategory = lastCategory;
    const pool = buildFollowupPool();
    return pickFromPool(replyCategory, pool, ctx);
  }

  const category = detectCategory(normalized);
  lastCategory = category;
  lastMathExpr = null;
  lastMathResult = null;
  lastMathSpoken = null;
  lastMathDivideByZero = false;
  return pickFromPool(category, REPLY_BANK[category], ctx);
}
