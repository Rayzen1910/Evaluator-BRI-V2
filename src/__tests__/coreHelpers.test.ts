import { describe, expect, it } from "vitest";
import { redactSensitiveText } from "../services/geminiClient";
import {
  computeChecklistSummary,
  formatWhatsAppSummary,
} from "../utils/formatters";
import { extractScriptText } from "../utils/scriptExtractor";
import type { EvaluationSession } from "../types";

function makeSession(
  overrides: Partial<EvaluationSession["evaluation"]> = {}
): EvaluationSession {
  return {
    id: "sess-test-1",
    group: "Hari Ini",
    sidebarLabel: "Video roleplay Teller",
    headerTitle: "Video roleplay Teller",
    createdAt: 1_700_000_000_000,
    selectedRole: "Teller",
    userNote: "",
    followUps: [],
    evaluation: {
      staffName: "Budi Santoso",
      role: "Teller",
      unitName: "BRI Unit Melati",
      duration: "02:30",
      overallStatus: "Sesuai Standar",
      summary: "Pelayanan rapi dan ramah.",
      kpis: [{ label: "Waktu Tunggu", value: "00:45", status: "ok" }],
      transcript: [],
      checklist: [
        { item: "Salam pembuka", passed: true, timestamp: "00:05" },
        { item: "Konfirmasi nominal", passed: false, timestamp: "01:20", note: "Tidak terdengar" },
      ],
      visualNotes: "Senyum dan kontak mata baik.",
      fullExplanation: "Pertahankan salam pembuka dan ulangi konfirmasi nominal.",
      ...overrides,
    },
  };
}

describe("redactSensitiveText", () => {
  it("masks 8+ digit numbers such as account numbers, NIK, and phone numbers", () => {
    expect(redactSensitiveText("No rekening: 12345678")).toBe(
      "No rekening: [DISAMARKAN]"
    );
    expect(redactSensitiveText("HP 0812-3456-7890 aktif")).toBe(
      "HP [DISAMARKAN] aktif"
    );
    expect(redactSensitiveText("NIK 3522012345678901")).toBe(
      "NIK [DISAMARKAN]"
    );
  });

  it("leaves short numbers, timestamps, and ISO dates intact", () => {
    expect(redactSensitiveText("Urutan 12345 pada 01:25")).toBe(
      "Urutan 12345 pada 01:25"
    );
    expect(redactSensitiveText("Tanggal 2026-12-24 kode 1234567")).toBe(
      "Tanggal 2026-12-24 kode 1234567"
    );
    expect(redactSensitiveText("")).toBe("");
  });
});

describe("computeChecklistSummary", () => {
  it("computes counts, percentages, and override-driven overallStatus", () => {
    const session = makeSession();
    const base = computeChecklistSummary(session);
    expect(base.passedCount).toBe(1);
    expect(base.missedCount).toBe(1);
    expect(base.manualCount).toBe(0);
    expect(base.totalCount).toBe(2);
    expect(base.scorePercent).toBe(50);
    expect(base.hasOverrides).toBe(false);

    const withManual = computeChecklistSummary(session, { 1: "manual" });
    expect(withManual.passedCount).toBe(1);
    expect(withManual.missedCount).toBe(0);
    expect(withManual.manualCount).toBe(1);
    expect(withManual.hasOverrides).toBe(true);
    expect(withManual.overallStatus).toBe("Kurang Standar");
  });

  it("handles empty and legacy non-array checklist safely", () => {
    const empty = computeChecklistSummary(makeSession({ checklist: [] }));
    expect(empty.totalCount).toBe(0);
    expect(empty.scorePercent).toBe(100);

    const legacy = computeChecklistSummary(
      makeSession({
        checklist: undefined as unknown as EvaluationSession["evaluation"]["checklist"],
      })
    );
    expect(legacy.totalCount).toBe(0);
    expect(legacy.passedCount).toBe(0);
    expect(legacy.scorePercent).toBe(100);
  });
});

describe("formatWhatsAppSummary", () => {
  it("formats checklist, missed points, manual check notes, and timestamps", () => {
    const session = makeSession();
    const text = formatWhatsAppSummary(session, true, { 1: "manual" });
    expect(text).toContain("*EVALUASI ROLEPLAY BRI*");
    expect(text).toContain("Nama: *Budi Santoso* (Teller)");
    expect(text).toContain("1 perlu cek manual");
    expect(text).toContain("*Perlu Cek Manual:*");
    expect(text).toContain("Konfirmasi nominal [01:20]");
  });

  it("handles empty and legacy missing checklist/kpis arrays without throwing", () => {
    const legacy = makeSession({
      checklist: undefined as unknown as EvaluationSession["evaluation"]["checklist"],
      kpis: undefined as unknown as EvaluationSession["evaluation"]["kpis"],
    });
    const text = formatWhatsAppSummary(legacy, false);
    expect(text).toContain("Checklist: 0/0 sesuai (100%)");
    expect(text).not.toContain("*Ringkasan KPI:*");
    expect(text).not.toContain("*Poin Perlu Perbaikan:*");
  });
});

describe("extractScriptText spreadsheet 15 MB size guard", () => {
  it("rejects Excel and CSV files larger than 15 MB before parsing", async () => {
    const oversizedXlsx = new File(["x"], "besar.xlsx", {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    });
    Object.defineProperty(oversizedXlsx, "size", {
      value: 15 * 1024 * 1024 + 1,
    });
    await expect(extractScriptText(oversizedXlsx)).rejects.toThrow(
      /Ukuran file Excel terlalu besar \(maksimal 15 MB\)/i
    );

    const oversizedCsv = new File(["x"], "besar.csv", { type: "text/csv" });
    Object.defineProperty(oversizedCsv, "size", {
      value: 15 * 1024 * 1024 + 1,
    });
    await expect(extractScriptText(oversizedCsv)).rejects.toThrow(
      /Ukuran file CSV terlalu besar \(maksimal 15 MB\)/i
    );
  });
});
