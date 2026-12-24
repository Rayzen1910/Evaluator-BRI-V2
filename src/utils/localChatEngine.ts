export interface LocalChatContext {
  activeScriptCount: number;
  hasFailedQueue?: boolean;
  lastReplyKey?: string;
}

export type LocalChatCategory =
  | "greeting"
  | "help"
  | "premature_grading"
  | "thanks"
  | "offtopic"
  | "fallback";

export interface LocalChatReply {
  reply: string;
  category: LocalChatCategory;
  key: string;
}

type ReplyTemplate = string | ((ctx: LocalChatContext) => string);

function scriptStatusPhrase(count: number): string {
  if (count > 0) {
    return `Saat ini sudah ada ${count} skrip aktif yang siap dipakai sebagai acuan.`;
  }
  return "Saat ini belum ada skrip aktif — unggah dulu panduan roleplay di menu Skrip Aktif biar penilaian makin pas.";
}

function failedQueueNote(hasFailedQueue?: boolean): string {
  return hasFailedQueue
    ? " Oya, masih ada antrean evaluasi yang gagal — bisa langsung dicoba lagi lewat tombol Ulangi yang gagal."
    : "";
}

const GREETING_RE =
  /^(?:hai+|halo+|helo+|hi+|hey+|p+|ping|bro|sis|min|gan|om|selamat\s+(?:pagi|siang|sore|malam)|pagi+|siang+|sore+|malam+|assalamu['’]?alaikum|salam|shalom|om\s+swastiastu)(?:\s+(?:bro|sis|min|gan|om|semuanya|kak|pak|bu|mas|mba|mbak|rek|guys|bot|ai))?[!.,?]*$/i;

const GREETING_CONTAINS_RE =
  /\b(?:hai+|halo+|helo+|assalamu['’]?alaikum|selamat\s+(?:pagi|siang|sore|malam))\b/i;

const THANKS_RE =
  /\b(?:makasih|terima\s*kasih|trims|thanks|thx|mantap|mantul|keren|bagus\s+banget|jos|terbaik|sip|siap|oke+|ok|okay|okey|noted|baik|good\s+job)\b/i;

const HELP_RE =
  /\b(?:cara|gimana|bagaimana|panduan|tutorial|help|bantuan|skrip|script|mode\s+cepat|hanya\s+suara|excel|xlsx|rekap|format\s+wa|whatsapp|fitur|bisa\s+apa|fungsi|langkah|mulai)\b/i;

const GRADING_RE =
  /\b(?:nilai|skor|score|cek|evaluasi|audit|review|periksa|analisis|analisa|teller|cs|customer\s+service|satpam|security|gm|universal\s+banker|roleplay|rekaman|video|audio|mp4|mp3|m4a|wav|transkrip|sla|checklist)\b/i;

const OFFTOPIC_RE =
  /\b(?:makan|lapar|kopi|teh|bakso|mie|nasi|resep|masak|cemilan|jajan|cuaca|hujan|panas|dingin|mendung|gerah|joke|jokes|lucu|ngakak|receh|pantun|tebak|gabut|bosan|bosen|coding|kode|python|javascript|typescript|react|html|css|bug|error\s+code|siapa\s+kamu|kamu\s+siapa|nama\s+kamu|pacar|jomblo|curhat|cinta|galau|bola|timnas|game|gaming|film|nonton|lagu|musik|tidur|ngantuk|capek|lelah|skincare|saham|crypto|ramalan|zodiak|liburan|healing)\b/i;

const REPLY_BANK: Record<LocalChatCategory, ReplyTemplate[]> = {
  greeting: [
    (ctx) =>
      `Halo! Siap bantu evaluasi video roleplay hari ini. Tinggal lampirkan rekaman lewat tombol + ya.${failedQueueNote(ctx.hasFailedQueue)}`,
    () =>
      "Hai, selamat datang! Kalau sudah punya file video atau audio roleplay, langsung unggah saja biar kita cek bareng.",
    (ctx) =>
      `Halo! ${scriptStatusPhrase(ctx.activeScriptCount)} Mau mulai nilai rekaman sekarang?`,
    () =>
      "Pagi/siang/sore/malam yang cerah! Aku standby nih buat bantu periksa roleplay Satpam, Teller, CS, atau Universal Banker.",
    () =>
      "Waalaikumsalam / halo! Siap mendampingi sesi evaluasi roleplay hari ini. Langsung kirim rekamannya lewat tombol + kapan saja.",
    () =>
      "Halo, apa kabar? Semoga hari kerjanya lancar. Kalau mau langsung menilai video roleplay, tinggal tempel transkrip atau unggah filenya.",
    () =>
      "Hai! Ruang Evaluasi Baru sudah siap. Unggah rekaman roleplay dulu supaya hasil checklist dan ringkasan WA-nya akurat.",
    (ctx) =>
      `Halo rekan! Belum ada rekaman yang masuk nih. ${scriptStatusPhrase(ctx.activeScriptCount)}${failedQueueNote(ctx.hasFailedQueue)}`,
  ],
  help: [
    (ctx) =>
      `Gampang kok: tekan tombol + untuk unggah video/audio roleplay, lalu kirim. Nanti langsung keluar checklist, catatan waktu, dan format WA siap salin. ${scriptStatusPhrase(ctx.activeScriptCount)}`,
    (ctx) =>
      `Alurnya singkat saja: 1) Pastikan panduan sudah diunggah di menu Skrip Aktif (${ctx.activeScriptCount} skrip aktif saat ini), 2) Pilih mode Lengkap atau Cepat (hanya suara), 3) Kirim rekaman. Hasilnya juga bisa diunduh ke Excel (.xlsx).`,
    (ctx) =>
      `Kalau mau lebih cepat dan hemat, pakai mode Cepat (Hanya Suara) di dekat kolom kirim. Cocok buat fokus ke isi percakapan dan alur skrip. ${scriptStatusPhrase(ctx.activeScriptCount)}`,
    (ctx) =>
      `Menu Skrip Aktif sekarang berisi ${ctx.activeScriptCount} file. Kamu bisa unggah banyak file sekaligus (.pdf, .docx, .xlsx, .txt) di sana, terus setiap video yang masuk otomatis dicocokkan ke skrip aktif.${failedQueueNote(ctx.hasFailedQueue)}`,
    () =>
      "Setelah hasil evaluasi muncul, kamu bisa klik tombol Salin Format WA untuk langsung kirim ke grup, atau Unduh Rekap Excel (.xlsx) untuk arsip mingguan. Poin checklist-nya juga bisa disesuaikan manual kalau perlu.",
    (ctx) =>
      `Caranya tinggal klik tombol + (atau tarik & lepas file video/audio ke layar) lalu kirim. Tidak punya videonya? Tempel saja transkrip percakapan lengkap di kolom bawah. ${scriptStatusPhrase(ctx.activeScriptCount)}`,
    () =>
      "Bedanya mode Lengkap dan Cepat: mode Lengkap ikut membaca visual dan gestur di video, sedangkan mode Cepat fokus pada suara dan kesesuaian skrip sehingga prosesnya jauh lebih ringan.",
    (ctx) =>
      `Semua skrip dan riwayat tersimpan rapi di browser komputer/HP ini. Sekarang tercatat ${ctx.activeScriptCount} skrip aktif.${failedQueueNote(ctx.hasFailedQueue)}`,
  ],
  premature_grading: [
    (ctx) =>
      `Siap dinilai! Tapi file video atau audio roleplay-nya belum dilampirkan nih. Klik tombol + di kiri bawah untuk unggah rekaman dulu ya. ${scriptStatusPhrase(ctx.activeScriptCount)}`,
    () =>
      "Aku belum bisa kasih skor karena rekamannya belum masuk. Unggah dulu video/audio roleplay-nya (atau tempel transkrip lengkap dengan nama pembicara) supaya penilaiannya objektif.",
    (ctx) =>
      `Boleh banget dicek sekarang, tinggal lampirkan file .mp4/.mov/.webm atau audio .mp3/.wav/.m4a lewat tombol +. ${scriptStatusPhrase(ctx.activeScriptCount)}${failedQueueNote(ctx.hasFailedQueue)}`,
    () =>
      "Untuk mengecek kesesuaian skrip Teller, CS, Satpam, atau Universal Banker, aku butuh rekamannya dulu nih. Yuk unggah videonya atau tempel transkrip lengkapnya.",
    () =>
      "Skor dan checklist belum bisa dihitung kalau belum ada bahan yang dievaluasi. Tekan tombol + untuk melampirkan video/audio roleplay ya.",
    (ctx) =>
      `Siap bantu audit roleplay-nya! Pastikan file rekaman sudah terlampir sebelum kirim pesan. Saat ini ada ${ctx.activeScriptCount} skrip aktif yang siap dipakai.`,
    () =>
      "Biar nggak asal nebak skor, kirimkan dulu rekaman roleplay atau transkrip percakapannya di sini. Nanti langsung aku bedah per poin checklist.",
    (ctx) =>
      `Videonya belum kelihatan nih. Lampirkan dulu lewat tombol + di kolom bawah, lalu kirim — nanti otomatis aku buatkan ringkasan dan format WA-nya.${failedQueueNote(ctx.hasFailedQueue)}`,
  ],
  thanks: [
    () =>
      "Sama-sama! Kalau ada video roleplay berikutnya yang mau dinilai, langsung kirim saja ya.",
    () =>
      "Siap, senang bisa bantu! Tinggal unggah rekaman kapan pun kamu butuh evaluasi baru.",
    () =>
      "Mantap, terima kasih kembali! Semoga aktivitas layanan hari ini berjalan lancar.",
    () =>
      "Oke siap! Kapan pun mau mulai evaluasi baru, tinggal tekan tombol + untuk lampirkan video atau audio.",
    () =>
      "Sama-sama! Kalau nanti ada revisi poin checklist atau mau cek ulang video, aku standby di sini.",
    () =>
      "Siap, semoga membantu! Jangan lupa cek tab Skrip Aktif kalau ada pembaruan panduan terbaru.",
    () =>
      "Terima kasih kembali! Langsung saja unggah rekaman berikutnya kalau sudah siap dinilai.",
  ],
  offtopic: [
    () =>
      "Wah, topiknya seru juga nih — tapi aku khusus bertugas di bagian evaluasi roleplay BRI biar nggak salah fokus. Kalau sudah ada video roleplay, yuk langsung unggah lewat tombol +.",
    () =>
      "Hehe, soal itu aku angkat tangan dulu ya, soalnya keahlianku cuma memeriksa video & skrip roleplay. Mau lanjut nilai rekaman hari ini?",
    () =>
      "Boleh sih ngobrol santai sebentar, tapi biar kerjaan cepat beres, yuk kita balik ke tugas utama: unggah video/audio roleplay lewat tombol + kalau sudah siap!",
    () =>
      "Duh, aku belum bisa bantu soal itu — paling jago memang urusan cek sapaan, SLA, dan checklist roleplay BRI. Ada rekaman yang mau dinilai?",
    () =>
      "Santai sebentar boleh, yang penting jangan lupa minum air putih. Kalau sudah siap kerja lagi, tinggal lampirkan video roleplay di tombol + ya.",
    () =>
      "Menarik sih, cuma sayangnya aku bukan asisten serba bisa untuk topik itu. Tugasku fokus bantu evaluasi roleplay supaya ringkasan WA cepat beres.",
    () =>
      "Haha, pertanyaan yang unik! Biar tetap produktif, aku cuma bisa bantu seputar penilaian roleplay layanan BRI. Kirim rekamannya kapan pun kamu siap.",
    () =>
      "Kalau bahas itu bisa kepanjangan nanti lupa evaluasi. Yuk langsung unggah video/audio roleplay-nya, biar bisa cepat disalin ke WhatsApp!",
  ],
  fallback: [
    (ctx) =>
      `Pesan diterima! Tapi untuk memulai penilaian, belum ada video atau audio roleplay yang dilampirkan. Klik tombol + di bawah untuk unggah rekaman ya. ${scriptStatusPhrase(ctx.activeScriptCount)}`,
    () =>
      "Supaya aku bisa memberi evaluasi yang tepat, lampirkan dulu file video/audio roleplay lewat tombol + atau tempel transkrip percakapan lengkapnya di sini.",
    (ctx) =>
      `Aku fokus membantu evaluasi roleplay BRI. Kalau mau mulai menilai, unggah rekaman lewat tombol + atau ketik "cara" kalau butuh panduan singkat.${failedQueueNote(ctx.hasFailedQueue)}`,
    () =>
      "Saat ini belum ada rekaman yang dipilih. Kamu bisa unggah video/audio roleplay lewat tombol +, atau tempel transkrip percakapan lengkap untuk langsung dicek.",
    (ctx) =>
      `Siap membantu! Kirimkan file video/audio roleplay atau transkrip lengkap agar bisa langsung dicocokkan dengan skrip aktif. ${scriptStatusPhrase(ctx.activeScriptCount)}`,
    () =>
      "Sepertinya pesan ini belum menyertakan rekaman roleplay. Coba tekan tombol + untuk melampirkan video/audio, atau tanyakan panduan singkat cara memakai aplikasi ini.",
    () =>
      "Belum ada file roleplay yang masuk nih. Langsung lampirkan rekaman lewat tombol + kalau mau mulai evaluasi, nanti hasilnya otomatis rapi dan siap salin ke WA.",
  ],
};

function detectCategory(rawText: string): LocalChatCategory {
  const normalized = rawText.trim().replace(/\s+/g, " ");
  if (!normalized) return "fallback";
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
  if (text.length >= 200 && wordCount >= 30) return true;
  return false;
}

/**
 * Menghasilkan balasan lokal ramah tanpa memanggil API Gemini/OpenRouter/FreeAI
 * ketika pengguna mengirim pesan di Evaluasi Baru tanpa melampirkan video/audio.
 */
export function generateLocalReply(
  text: string,
  ctx: LocalChatContext
): LocalChatReply {
  const category = detectCategory(text);
  const pool = REPLY_BANK[category];
  const candidates = pool
    .map((template, idx) => ({ key: `${category}-${idx}`, template }))
    .filter((item) => item.key !== ctx.lastReplyKey);

  const pickList = candidates.length > 0 ? candidates : [{ key: `${category}-0`, template: pool[0] }];
  const chosen = pickList[Math.floor(Math.random() * pickList.length)];
  const reply =
    typeof chosen.template === "function" ? chosen.template(ctx) : chosen.template;

  return {
    reply,
    category,
    key: chosen.key,
  };
}
