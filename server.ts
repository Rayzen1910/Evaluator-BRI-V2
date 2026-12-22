import "dotenv/config";
import express from "express";
import path from "path";
import fs from "fs";
import multer from "multer";
import mammoth from "mammoth";
import { GoogleGenAI } from "@google/genai";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const MODEL_NAME = "gemini-helium";
const MAX_MEDIA_BYTES = 25 * 1024 * 1024; // 25MB inline upload cap
const MAX_SCRIPT_BYTES = 12 * 1024 * 1024; // 12MB script upload cap

const mediaUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_MEDIA_BYTES },
});

const scriptUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_SCRIPT_BYTES },
});

function getAi(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    const err = new Error(
      "GEMINI_API_KEY belum dikonfigurasi pada server. Silakan periksa panel Secrets."
    ) as Error & { status?: number };
    err.status = 503;
    throw err;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { "User-Agent": "aistudio-build" } },
  });
}

function formatApiError(err: unknown): { status: number; message: string } {
  const raw = err as { status?: number; statusCode?: number; message?: string };
  const status = raw?.status || raw?.statusCode || 500;
  const msg = raw?.message || "Terjadi kesalahan saat memproses permintaan ke Gemini.";

  if (status === 401 || status === 403 || /API_KEY_INVALID|PERMISSION_DENIED/i.test(msg)) {
    return {
      status: 403,
      message:
        "Kunci API Gemini tidak valid atau belum memiliki izin. Periksa pengaturan di panel Settings > Secrets.",
    };
  }
  if (status === 429 || /RESOURCE_EXHAUSTED|quota/i.test(msg)) {
    return {
      status: 429,
      message:
        "Kuota permintaan Gemini sedang penuh. Tunggu beberapa saat lalu coba kembali.",
    };
  }
  return { status: status >= 400 && status < 600 ? status : 500, message: msg };
}

function inferMimeType(file: Express.Multer.File): string {
  if (file.mimetype && file.mimetype !== "application/octet-stream") {
    return file.mimetype;
  }
  const ext = path.extname(file.originalname).toLowerCase();
  const map: Record<string, string> = {
    ".mp4": "video/mp4",
    ".mov": "video/quicktime",
    ".webm": "video/webm",
    ".mkv": "video/x-matroska",
    ".avi": "video/x-msvideo",
    ".mp3": "audio/mpeg",
    ".wav": "audio/wav",
    ".m4a": "audio/mp4",
    ".ogg": "audio/ogg",
    ".aac": "audio/aac",
    ".flac": "audio/flac",
    ".pdf": "application/pdf",
    ".txt": "text/plain",
    ".md": "text/markdown",
  };
  return map[ext] || "application/octet-stream";
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: "10mb" }));

  // Health check endpoint
  app.get("/api/health", (_req, res) => {
    const geminiConfigured = Boolean(process.env.GEMINI_API_KEY?.trim());
    res.json({
      ok: true,
      geminiConfigured,
      model: MODEL_NAME,
    });
  });

  // Extract readable text from uploaded script files (.txt, .md, .docx, .pdf)
  app.post("/api/scripts/extract", scriptUpload.single("file"), async (req, res) => {
    try {
      const file = req.file;
      if (!file) {
        return res.status(400).json({ error: "Tidak ada file yang diunggah." });
      }

      const ext = path.extname(file.originalname).toLowerCase();
      const sizeLabel = formatBytes(file.size);

      if (ext === ".txt" || ext === ".md") {
        const text = file.buffer.toString("utf-8").trim();
        return res.json({
          name: file.originalname,
          sizeLabel,
          content: text || "(File kosong)",
          extractedBy: "text",
        });
      }

      if (ext === ".docx") {
        const result = await mammoth.extractRawText({ buffer: file.buffer });
        const text = (result.value || "").trim();
        return res.json({
          name: file.originalname,
          sizeLabel,
          content: text || "(Tidak ada teks yang dapat diekstrak dari dokumen Word ini.)",
          extractedBy: "mammoth",
        });
      }

      if (ext === ".pdf") {
        const ai = getAi();
        const base64Pdf = file.buffer.toString("base64");
        const interaction = await ai.interactions.create({
          model: MODEL_NAME,
          input: [
            {
              type: "document",
              mime_type: "application/pdf",
              data: base64Pdf,
            },
            {
              type: "text",
              text: "Ekstrak seluruh isi penting panduan atau skrip roleplay layanan BRI dari dokumen PDF ini secara terstruktur dalam Bahasa Indonesia (salam pembuka, poin checklist, aturan SLA, dan salam penutup). Pertahankan istilah dan angka SLA persis seperti di dokumen. Jangan menambahkan komentar di luar isi dokumen.",
            },
          ],
          store: false,
        });

        const content = interaction.output_text?.trim();
        if (!content) {
          return res.status(502).json({
            error: "Gemini tidak mengembalikan teks hasil ekstraksi dari file PDF tersebut.",
          });
        }

        return res.json({
          name: file.originalname,
          sizeLabel,
          content,
          extractedBy: "gemini",
        });
      }

      return res.status(400).json({
        error: "Format file belum didukung. Gunakan .pdf, .docx, atau .txt.",
      });
    } catch (err) {
      const formatted = formatApiError(err);
      return res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // Evaluate roleplay video, audio, or text transcript against active scripts
  app.post("/api/evaluate", mediaUpload.single("media"), async (req, res) => {
    try {
      const ai = getAi();
      const file = req.file;
      const note = String(req.body?.note || "").trim();
      const requestedRole = String(req.body?.role || "Otomatis").trim();
      const audioOnly = req.body?.audioOnly === "true" || req.body?.audioOnly === true;
      const unitName = String(req.body?.unitName || "Unit Sukorame").trim();
      const slaLimit = String(req.body?.slaLimit || "02:00").trim();
      const durationHint = String(req.body?.durationHint || "").trim();

      let activeScripts: Array<{ name: string; content: string }> = [];
      if (typeof req.body?.activeScripts === "string" && req.body.activeScripts.trim()) {
        try {
          const parsed = JSON.parse(req.body.activeScripts);
          if (Array.isArray(parsed)) {
            activeScripts = parsed
              .filter((s) => s && typeof s.name === "string" && typeof s.content === "string")
              .slice(0, 10);
          }
        } catch {
          activeScripts = [];
        }
      }

      if (!file && !note) {
        return res.status(400).json({
          error: "Lampirkan video/audio roleplay atau tulis transkrip/catatan terlebih dahulu.",
        });
      }

      const scriptsBlock =
        activeScripts.length > 0
          ? activeScripts
              .map(
                (s, i) =>
                  `### Skrip Aktif ${i + 1}: ${s.name}\n${s.content.slice(0, 8000)}`
              )
              .join("\n\n")
          : "Tidak ada file skrip khusus yang diunggah. Gunakan standar umum kualitas layanan perbankan BRI (salam pembuka, verifikasi kebutuhan, solusi akurat sesuai SLA, tawaran bantuan lanjutan, dan salam penutup).";

      const systemInstruction = `Anda adalah Evaluator Roleplay BRI senior yang objektif, teliti, dan konstruktif.
Tugas Anda menilai sesi roleplay layanan perbankan BRI (Teller, Customer Service / CS, Mantri, atau Satpam) berdasarkan panduan skrip aktif yang diberikan.

Panduan Evaluasi:
1. Gunakan Bahasa Indonesia yang profesional, lugas, dan mudah dipahami staf unit kerja.
2. Selalu rujuk timestamp akurat dengan format [MM:SS] jika menilai video/audio atau jika transkrip mencantumkan waktu.
3. Bandingkan setiap tahapan dengan skrip aktif di bawah ini dan batas SLA target (${slaLimit}).
4. Tetapkan status keseluruhan:
   - "Sesuai Standar": minimal 85% checklist terpenuhi dan SLA utama aman.
   - "Perlu Perbaikan": 60%–84% checklist terpenuhi atau ada SLA terlampaui/salam penting terlewat.
   - "Kurang Standar": kurang dari 60% checklist terpenuhi atau ada pelanggaran standar utama.
5. Jika mode hanya suara (audioOnly=${audioOnly}) atau input hanya berupa teks, jelaskan pada bagian visualNotes bahwa penilaian visual & gestur dilewati sesuai mode yang dipilih.
6. Pastikan angka Poin Checklist di kpis cocok persis dengan jumlah passed/total dari array checklist.

=== SKRIP & PANDUAN AKTIF ===
${scriptsBlock}`;

      const userPromptLines = [
        `Evaluasi sesi roleplay BRI berikut:`,
        `- Role pilihan: ${requestedRole}`,
        `- Unit kerja default: ${unitName}`,
        `- Target batas SLA layanan: ${slaLimit}`,
        `- Mode evaluasi: ${audioOnly ? "Mode Cepat (Hanya Suara & Skrip, tanpa penilaian visual)" : file?.mimetype?.startsWith("video/") ? "Lengkap (Video, Suara & Skrip)" : "Transkrip / Suara & Skrip"}`,
        durationHint ? `- Durasi media terdeteksi: ${durationHint}` : "",
        file ? `- Nama file media: ${file.originalname}` : "- Input: Teks catatan / skenario roleplay",
        note ? `- Catatan/instruksi tambahan penilai: ${note}` : "- Catatan tambahan: Evaluasi menyeluruh sesuai standar BRI.",
      ].filter(Boolean);

      const inputContent: Array<
        | { type: "text"; text: string }
        | { type: "video"; mime_type: string; data: string }
        | { type: "audio"; mime_type: string; data: string }
      > = [];

      if (file) {
        const mimeType = inferMimeType(file);
        const base64Data = file.buffer.toString("base64");
        if (mimeType.startsWith("video/")) {
          inputContent.push({
            type: "video",
            mime_type: mimeType,
            data: base64Data,
          });
        } else if (mimeType.startsWith("audio/")) {
          inputContent.push({
            type: "audio",
            mime_type: mimeType,
            data: base64Data,
          });
        }
      }

      inputContent.push({
        type: "text",
        text: userPromptLines.join("\n"),
      });

      const interaction = await ai.interactions.create({
        model: MODEL_NAME,
        system_instruction: systemInstruction,
        input: inputContent,
        store: false,
        response_format: {
          type: "text",
          mime_type: "application/json",
          schema: {
            type: "object",
            properties: {
              staffName: { type: "string", description: "Nama staf yang dinilai jika terdeteksi, atau 'Staf' jika tidak disebut." },
              role: { type: "string", description: "Role atau kombinasi role sesuai skrip yang terdeteksi, mis. 'Teller', 'CS', 'Mantri', 'Satpam', atau 'Satpam CS'." },
              unitName: { type: "string", description: "Nama unit kerja BRI." },
              duration: { type: "string", description: "Durasi sesi dalam format MM:SS." },
              overallStatus: {
                type: "string",
                enum: ["Sesuai Standar", "Perlu Perbaikan", "Kurang Standar"],
              },
              summary: { type: "string", description: "Ringkasan eksekutif 2-3 kalimat tentang performa dan temuan utama." },
              kpis: {
                type: "array",
                description: "Maksimal 3 metrik KPI ringkas seperti SLA layanan dan Poin Checklist.",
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
              transcript: {
                type: "array",
                description: "Transkrip penting dengan timestamp [MM:SS].",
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
                description: "Daftar poin evaluasi sesuai skrip aktif (6-12 poin).",
                items: {
                  type: "object",
                  properties: {
                    item: { type: "string" },
                    passed: { type: "boolean" },
                    timestamp: { type: "string" },
                    note: { type: "string" },
                  },
                  required: ["item", "passed"],
                },
              },
              visualNotes: { type: "string", description: "Catatan kontak mata, senyum, sikap tubuh, atau alasan jika dilewati." },
              fullExplanation: { type: "string", description: "Penjelasan coaching lengkap dan langkah perbaikan konkret." },
            },
            required: [
              "staffName",
              "role",
              "unitName",
              "duration",
              "overallStatus",
              "summary",
              "kpis",
              "transcript",
              "checklist",
              "visualNotes",
              "fullExplanation",
            ],
          },
        },
      });

      const rawText = interaction.output_text?.trim();
      if (!rawText) {
        return res.status(502).json({
          error: "Gemini tidak mengembalikan hasil evaluasi. Silakan coba kembali.",
        });
      }

      const evaluation = JSON.parse(rawText);
      return res.json({ evaluation });
    } catch (err) {
      const formatted = formatApiError(err);
      return res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // Follow-up Q&A grounded in the selected evaluation session
  app.post("/api/followup", async (req, res) => {
    try {
      const ai = getAi();
      const { session, question, activeScripts } = req.body || {};

      if (!question || typeof question !== "string" || !question.trim()) {
        return res.status(400).json({ error: "Pertanyaan tidak boleh kosong." });
      }
      if (!session || !session.evaluation) {
        return res.status(400).json({ error: "Data sesi evaluasi tidak ditemukan." });
      }

      const scriptsContext = Array.isArray(activeScripts) && activeScripts.length > 0
        ? activeScripts
            .slice(0, 5)
            .map((s: { name: string; content: string }) => `- ${s.name}: ${s.content.slice(0, 2000)}`)
            .join("\n")
        : "Tidak ada skrip tambahan.";

      const systemInstruction = `Anda adalah Evaluator Roleplay BRI yang menjawab pertanyaan lanjutan dari penilai mengenai hasil evaluasi video/audio roleplay.
Jawablah secara singkat, jelas, langsung ke inti, dan dalam Bahasa Indonesia yang santun.
Rujuk timestamp [MM:SS] persis dari data transkrip/checklist bila relevan.
Jangan mengarang informasi di luar data evaluasi dan skrip yang diberikan.`;

      const contextPrompt = `=== DATA HASIL EVALUASI ===
${JSON.stringify(session.evaluation, null, 2)}

=== RINGKASAN SKRIP AKTIF ===
${scriptsContext}

=== PERTANYAAN PENILAI ===
${question.trim()}`;

      const interaction = await ai.interactions.create({
        model: MODEL_NAME,
        system_instruction: systemInstruction,
        input: contextPrompt,
        store: false,
      });

      const answer = interaction.output_text?.trim();
      if (!answer) {
        return res.status(502).json({
          error: "Gemini tidak mengembalikan jawaban. Silakan coba kembali.",
        });
      }

      return res.json({ answer });
    } catch (err) {
      const formatted = formatApiError(err);
      return res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // Multer file-size error handler
  app.use(
    (
      err: unknown,
      _req: express.Request,
      res: express.Response,
      next: express.NextFunction
    ) => {
      if (err instanceof multer.MulterError) {
        if (err.code === "LIMIT_FILE_SIZE") {
          return res.status(413).json({
            error: "Ukuran file melebihi batas unggahan (maksimal 25 MB untuk video/audio, 12 MB untuk skrip).",
          });
        }
        return res.status(400).json({ error: err.message });
      }
      return next(err);
    }
  );

  // Vite middleware in dev, static dist in production
  const isProd = process.env.NODE_ENV === "production";
  if (isProd) {
    const distPath = path.resolve(__dirname, "dist");
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath));
      app.get("*", (_req, res) => {
        res.sendFile(path.join(distPath, "index.html"));
      });
    }
  } else {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Evaluator Roleplay BRI server running on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
