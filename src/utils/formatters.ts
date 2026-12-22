import { EvaluationSession, ScriptFile } from "../types";

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function formatDurationSeconds(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "00:00";
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export function formatWhatsAppSummary(
  session: EvaluationSession,
  includeTimestamps: boolean
): string {
  const { evaluation } = session;
  const passed = evaluation.checklist.filter((c) => c.passed).length;
  const missed = evaluation.checklist.filter((c) => !c.passed);

  const lines: string[] = [
    `*EVALUASI ROLEPLAY BRI*`,
    `Nama: *${evaluation.staffName}* (${evaluation.role})`,
    `Unit: ${evaluation.unitName}`,
    `Status: *${evaluation.overallStatus}*`,
    `Checklist: ${passed}/${evaluation.checklist.length} sesuai`,
    "",
  ];

  if (evaluation.kpis.length > 0) {
    lines.push("*Ringkasan KPI:*");
    for (const kpi of evaluation.kpis) {
      lines.push(`• ${kpi.label}: ${kpi.value}`);
    }
    lines.push("");
  }

  lines.push("*Ringkasan:*");
  lines.push(evaluation.summary);

  if (missed.length > 0) {
    lines.push("");
    lines.push("*Poin Perlu Perbaikan:*");
    for (const m of missed) {
      const ts = includeTimestamps && m.timestamp ? ` [${m.timestamp}]` : "";
      lines.push(`• ${m.item}${ts}`);
      if (m.note) {
        lines.push(`  Catatan: ${m.note}`);
      }
    }
  }

  lines.push("");
  lines.push("*Saran Coaching:*");
  lines.push(evaluation.fullExplanation);

  return lines.join("\n");
}

export function buildGeminiCheckPrompt(
  session: EvaluationSession,
  activeScripts: ScriptFile[]
): string {
  const { evaluation } = session;
  const scriptNames = activeScripts
    .filter((s) => s.active)
    .map((s) => s.name)
    .join(", ");

  const checklistLines = evaluation.checklist
    .map((c) => `- [${c.passed ? "Sesuai" : "Terlewat"}] ${c.item}${c.timestamp ? ` (${c.timestamp})` : ""}`)
    .join("\n");

  const transcriptLines = evaluation.transcript
    .map((t) => `[${t.timestamp}] ${t.speaker}: "${t.text}"`)
    .join("\n");

  return `Tolong verifikasi kembali hasil evaluasi roleplay BRI berikut berdasarkan standar layanan.

Identitas: ${evaluation.staffName} • ${evaluation.role} • ${evaluation.unitName}
Durasi: ${evaluation.duration}
Status Awal: ${evaluation.overallStatus}
Skrip Acuan: ${scriptNames || "Standar Umum BRI"}

Ringkasan:
${evaluation.summary}

Checklist:
${checklistLines}

Transkrip Penting:
${transcriptLines}

Pertanyaan verifikasi:
Apakah penilaian status "${evaluation.overallStatus}" dan catatan perbaikan di atas sudah tepat dan proporsional?`;
}

export async function detectMediaDuration(file: File): Promise<string | undefined> {
  return new Promise((resolve) => {
    const isVideo = file.type.startsWith("video/");
    const isAudio = file.type.startsWith("audio/");
    if (!isVideo && !isAudio) {
      resolve(undefined);
      return;
    }

    const url = URL.createObjectURL(file);
    const el = document.createElement(isVideo ? "video" : "audio");
    el.preload = "metadata";

    const cleanup = () => {
      URL.revokeObjectURL(url);
      el.remove();
    };

    const timer = window.setTimeout(() => {
      cleanup();
      resolve(undefined);
    }, 3500);

    el.onloadedmetadata = () => {
      window.clearTimeout(timer);
      const formatted = formatDurationSeconds(el.duration);
      cleanup();
      resolve(formatted === "00:00" ? undefined : formatted);
    };

    el.onerror = () => {
      window.clearTimeout(timer);
      cleanup();
      resolve(undefined);
    };

    el.src = url;
  });
}

export function getGroupForTimestamp(ts: number): "Hari Ini" | "Kemarin" | "Sebelumnya" {
  const now = new Date();
  const date = new Date(ts);
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfYesterday = startOfToday - 86400000;
  if (date.getTime() >= startOfToday) return "Hari Ini";
  if (date.getTime() >= startOfYesterday) return "Kemarin";
  return "Sebelumnya";
}

export function countUniqueRolesFromScripts(scripts: ScriptFile[]): number {
  const active = scripts.filter((s) => s.active);
  if (active.length === 0) return 0;
  const text = active.map((s) => `${s.name} ${s.content}`).join(" ").toLowerCase();
  const roles = ["teller", "cs", "customer service", "mantri", "satpam"];
  const found = new Set<string>();
  for (const r of roles) {
    if (text.includes(r)) {
      found.add(r === "customer service" ? "cs" : r);
    }
  }
  return Math.max(found.size, 1);
}
