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

export type ChecklistOverrideState = "passed" | "missed" | "manual";

export function parseTimestampToSeconds(ts: string): number | null {
  const cleaned = ts.replace(/^\[|\]$/g, "").trim();
  const parts = cleaned.split(":");
  if (parts.length !== 2 && parts.length !== 3) return null;
  const nums = parts.map((p) => Number(p));
  if (nums.some((n) => !Number.isFinite(n) || n < 0)) return null;
  if (parts.length === 2) {
    const [mins, secs] = nums;
    if (secs >= 60) return null;
    return mins * 60 + secs;
  }
  const [hours, mins, secs] = nums;
  if (mins >= 60 || secs >= 60) return null;
  return hours * 3600 + mins * 60 + secs;
}

export function computeChecklistSummary(
  session: EvaluationSession,
  overrides?: Record<number, ChecklistOverrideState>
): {
  passedCount: number;
  missedCount: number;
  manualCount: number;
  totalCount: number;
  scorePercent: number;
  overallStatus: EvaluationSession["evaluation"]["overallStatus"];
  hasOverrides: boolean;
} {
  const { evaluation } = session;
  const checklist = Array.isArray(evaluation.checklist) ? evaluation.checklist : [];
  const totalCount = checklist.length;
  let passedCount = 0;
  let missedCount = 0;
  let manualCount = 0;
  let hasOverrides = false;

  checklist.forEach((item, idx) => {
    const override = overrides?.[idx];
    if (override) {
      hasOverrides = true;
    }
    const state: ChecklistOverrideState =
      override ?? (item.passed ? "passed" : "missed");
    if (state === "passed") passedCount += 1;
    else if (state === "manual") manualCount += 1;
    else missedCount += 1;
  });

  const scorePercent =
    totalCount === 0 ? 100 : Math.round((passedCount / totalCount) * 100);

  let overallStatus = evaluation.overallStatus;
  if (hasOverrides) {
    if (scorePercent >= 85 && missedCount === 0 && manualCount === 0) {
      overallStatus = "Sesuai Standar";
    } else if (scorePercent >= 60) {
      overallStatus = "Perlu Perbaikan";
    } else {
      overallStatus = "Kurang Standar";
    }
  }

  return {
    passedCount,
    missedCount,
    manualCount,
    totalCount,
    scorePercent,
    overallStatus,
    hasOverrides,
  };
}

export function formatWhatsAppSummary(
  session: EvaluationSession,
  includeTimestamps: boolean,
  overrides?: Record<number, ChecklistOverrideState>
): string {
  const { evaluation } = session;
  const checklist = Array.isArray(evaluation.checklist) ? evaluation.checklist : [];
  const kpis = Array.isArray(evaluation.kpis) ? evaluation.kpis : [];
  const summary = computeChecklistSummary(session, overrides);
  const missed = checklist.filter(
    (c, idx) => (overrides?.[idx] ?? (c.passed ? "passed" : "missed")) === "missed"
  );
  const manual = checklist.filter(
    (c, idx) => (overrides?.[idx] ?? (c.passed ? "passed" : "missed")) === "manual"
  );

  const checklistLine =
    summary.manualCount > 0
      ? `Checklist: ${summary.passedCount}/${summary.totalCount} sesuai (${summary.scorePercent}%) • ${summary.manualCount} perlu cek manual`
      : `Checklist: ${summary.passedCount}/${summary.totalCount} sesuai (${summary.scorePercent}%)`;

  const lines: string[] = [
    `*EVALUASI ROLEPLAY BRI*`,
    `Nama: *${evaluation.staffName}* (${evaluation.role})`,
    `Unit: ${evaluation.unitName}`,
    `Status: *${summary.overallStatus}*`,
    checklistLine,
    "",
  ];

  if (kpis.length > 0) {
    lines.push("*Ringkasan KPI:*");
    for (const kpi of kpis) {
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
      const ts = includeTimestamps && m.timestamp ? ` [${m.timestamp.replace(/^\[|\]$/g, "")}]` : "";
      lines.push(`• ${m.item}${ts}`);
      if (m.note) {
        lines.push(`  Catatan: ${m.note}`);
      }
    }
  }

  if (manual.length > 0) {
    lines.push("");
    lines.push("*Perlu Cek Manual:*");
    for (const m of manual) {
      const ts = includeTimestamps && m.timestamp ? ` [${m.timestamp.replace(/^\[|\]$/g, "")}]` : "";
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

export async function exportEvaluationToExcel(
  session: EvaluationSession,
  overrides?: Record<number, ChecklistOverrideState>
): Promise<string> {
  // Dynamic import keeps SheetJS out of the initial mobile bundle.
  const XLSX = await import("xlsx");
  const { evaluation } = session;
  const checklist = Array.isArray(evaluation.checklist) ? evaluation.checklist : [];
  const kpis = Array.isArray(evaluation.kpis) ? evaluation.kpis : [];
  const transcript = Array.isArray(evaluation.transcript) ? evaluation.transcript : [];
  const summary = computeChecklistSummary(session, overrides);

  const summaryRows: Array<Record<string, string | number>> = [
    { Bidang: "Nama Staf", Nilai: evaluation.staffName },
    { Bidang: "Peran", Nilai: evaluation.role },
    { Bidang: "Unit", Nilai: evaluation.unitName },
    { Bidang: "Durasi", Nilai: evaluation.duration },
    { Bidang: "Status Akhir", Nilai: summary.overallStatus },
    { Bidang: "Skor Checklist (%)", Nilai: summary.scorePercent },
    { Bidang: "Poin Sesuai", Nilai: summary.passedCount },
    { Bidang: "Poin Terlewat", Nilai: summary.missedCount },
    { Bidang: "Perlu Cek Manual", Nilai: summary.manualCount },
    { Bidang: "Total Checklist", Nilai: summary.totalCount },
    ...kpis.map((kpi) => ({
      Bidang: `KPI - ${kpi.label}`,
      Nilai: kpi.value,
    })),
    { Bidang: "Ringkasan", Nilai: evaluation.summary },
    { Bidang: "Catatan Visual & Gestur", Nilai: evaluation.visualNotes },
    { Bidang: "Saran Coaching", Nilai: evaluation.fullExplanation },
  ];

  const checklistRows = checklist.map((item, idx) => {
    const state: ChecklistOverrideState =
      overrides?.[idx] ?? (item.passed ? "passed" : "missed");
    const statusLabel =
      state === "passed"
        ? "Sesuai"
        : state === "manual"
          ? "Perlu Cek Manual"
          : "Terlewat";
    return {
      No: idx + 1,
      "Poin Checklist": item.item,
      Status: statusLabel,
      Timestamp: item.timestamp ? item.timestamp.replace(/^\[|\]$/g, "") : "",
      Catatan: item.note ?? "",
      "Koreksi Manual": overrides?.[idx] ? "Ya" : "Tidak",
    };
  });

  const wb = XLSX.utils.book_new();

  const summarySheet = XLSX.utils.json_to_sheet(summaryRows);
  summarySheet["!cols"] = [{ wch: 28 }, { wch: 64 }];
  XLSX.utils.book_append_sheet(wb, summarySheet, "Ringkasan");

  const checklistSheet = XLSX.utils.json_to_sheet(checklistRows);
  checklistSheet["!cols"] = [
    { wch: 6 },
    { wch: 44 },
    { wch: 18 },
    { wch: 12 },
    { wch: 36 },
    { wch: 16 },
  ];
  XLSX.utils.book_append_sheet(wb, checklistSheet, "Checklist");

  if (transcript.length > 0) {
    const transcriptRows = transcript.map((line, idx) => ({
      No: idx + 1,
      Timestamp: line.timestamp.replace(/^\[|\]$/g, ""),
      Pembicara: line.speaker,
      "Isi Percakapan": line.text,
      Ditandai: line.flagged ? "Ya" : "Tidak",
    }));
    const transcriptSheet = XLSX.utils.json_to_sheet(transcriptRows);
    transcriptSheet["!cols"] = [
      { wch: 6 },
      { wch: 12 },
      { wch: 18 },
      { wch: 64 },
      { wch: 10 },
    ];
    XLSX.utils.book_append_sheet(wb, transcriptSheet, "Transkrip");
  }

  const safeName = evaluation.staffName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "") || "roleplay";
  const dateStr = new Date().toISOString().slice(0, 10);
  const filename = `rekap-roleplay-${safeName}-${dateStr}.xlsx`;
  XLSX.writeFile(wb, filename);
  return filename;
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
