import { beforeEach, describe, expect, it } from "vitest";
import {
  collapseRepeatedLetters,
  editDistance,
  generateLocalReply,
  normalizeIndonesianText,
  resetLocalChatState,
  scoreIntents,
  solveOfflineMath,
} from "../utils/localChatEngine";

const baseCtx = { activeScriptCount: 3, hasFailedQueue: false };

describe("localChatEngine — Indonesian normalizer", () => {
  it("collapses repeated letters and strips punctuation/fillers", () => {
    expect(collapseRepeatedLetters("haalloo")).toBe("halo");
    const norm = normalizeIndonesianText("Haalloo!!! Gmn sih, brp eval script ini??");
    expect(norm.tokens).toContain("halo");
    expect(norm.tokens).toContain("bagaimana");
    expect(norm.tokens).toContain("berapa");
    expect(norm.tokens).toContain("evaluasi");
    expect(norm.tokens).toContain("skrip");
    expect(norm.tokens).not.toContain("sih");
  });

  it("maps required slang/typos consistently", () => {
    expect(normalizeIndonesianText("gak nggak ga").tokens).toEqual([
      "tidak",
      "tidak",
      "tidak",
    ]);
    expect(normalizeIndonesianText("gmn gmna").tokens).toEqual([
      "bagaimana",
      "bagaimana",
    ]);
    expect(normalizeIndonesianText("brp").tokens).toEqual(["berapa"]);
    expect(normalizeIndonesianText("eval nilai").tokens).toEqual([
      "evaluasi",
      "evaluasi",
    ]);
    expect(normalizeIndonesianText("kunci").tokens).toEqual(["api", "key"]);
    expect(normalizeIndonesianText("script").tokens).toEqual(["skrip"]);
  });
});

describe("localChatEngine — fuzzy matching & intent priority", () => {
  beforeEach(() => {
    resetLocalChatState();
  });

  it("computes bounded Levenshtein edit distance", () => {
    expect(editDistance("evaluasi", "evaluasi")).toBe(0);
    expect(editDistance("evaluas", "evaluasi")).toBe(1);
    expect(editDistance("cheklst", "checklist")).toBe(2);
    expect(editDistance("halo", "evaluasi", 2)).toBeGreaterThan(2);
  });

  it("matches typos with edit distance <= 1-2 for words >= 5 chars", () => {
    const res = generateLocalReply("tips cheklst dan transkrp", baseCtx);
    expect(res.category).toBe("checklist_sla");
    expect(res.reply.length).toBeGreaterThan(0);
  });

  it("prioritizes exact phrases over generic single-token overlap", () => {
    const scored = scoreIntents(
      normalizeIndonesianText("apa bedanya mode cepat vs lengkap untuk evaluasi")
    );
    expect(scored[0]?.category).toBe("mode_comparison");
    expect(scored[0]?.matchedPhrases.length).toBeGreaterThan(0);
  });

  it("applies negation awareness without penalizing troubleshooting intents", () => {
    const refused = generateLocalReply("gak mau mode cepat dulu", baseCtx);
    expect(refused.category).toBe("refusal");

    const apiIssue = generateLocalReply("kunci gak jalan dan kena 503", baseCtx);
    expect(apiIssue.category).toBe("troubleshoot_api");

    const uploadIssue = generateLocalReply("tidak bisa upload video mp4", baseCtx);
    expect(uploadIssue.category).toBe("troubleshoot_upload");
  });
});

describe("localChatEngine — rich domain intents", () => {
  beforeEach(() => {
    resetLocalChatState();
  });

  it("routes all key Evaluator BRI domain intents accurately", () => {
    expect(generateLocalReply("bagaimana langkah evaluasi video", baseCtx).category).toBe(
      "eval_steps"
    );
    expect(generateLocalReply("beda mode cepat vs lengkap", baseCtx).category).toBe(
      "mode_comparison"
    );
    expect(generateLocalReply("tips checklist dan ambang sla", baseCtx).category).toBe(
      "checklist_sla"
    );
    expect(generateLocalReply("format ringkasan whatsapp dan excel", baseCtx).category).toBe(
      "wa_format"
    );
    expect(generateLocalReply("kuota habis error 429", baseCtx).category).toBe(
      "troubleshoot_api"
    );
    expect(generateLocalReply("file video terlalu besar gagal upload", baseCtx).category).toBe(
      "troubleshoot_upload"
    );
    expect(generateLocalReply("aturan skrip aktif dan paket skrip", baseCtx).category).toBe(
      "script_rules"
    );
    expect(generateLocalReply("apakah nomor rekening disamarkan privasi", baseCtx).category).toBe(
      "privacy_masking"
    );
  });
});

describe("localChatEngine — safe offline math & BRI SLA duration", () => {
  beforeEach(() => {
    resetLocalChatState();
  });

  it("solves arithmetic with precedence, parentheses, modulo, and exponents", () => {
    expect(solveOfflineMath("(10 + 5) * 2")?.value).toBe(30);
    expect(solveOfflineMath("20 % 6")?.value).toBe(2);
    expect(solveOfflineMath("2 ^ 3 + 4")?.value).toBe(12);
    expect(solveOfflineMath("2^3^2")?.value).toBe(512);
    expect(solveOfflineMath("100 / 4 - 5")?.value).toBe(20);
    expect(solveOfflineMath("10 / 0")?.divideByZero).toBe(true);
  });

  it("solves percentage queries cleanly", () => {
    expect(solveOfflineMath("20% dari 150000")?.value).toBe(30000);
    expect(solveOfflineMath("berapa 15% dari 200.000")?.value).toBe(30000);
    expect(solveOfflineMath("100000 + 10%")?.value).toBe(110000);
  });

  it("solves BRI SLA duration math and conversions", () => {
    const diff = solveOfflineMath("02:15 - 01:40");
    expect(diff?.kind).toBe("sla_duration");
    expect(diff?.value).toBe(35);
    expect(diff?.formatted).toContain("35 detik");
    expect(diff?.formatted).toContain("00:35");

    const conv = solveOfflineMath("135 detik ke menit");
    expect(conv?.kind).toBe("sla_duration");
    expect(conv?.formatted).toContain("2 menit 15 detik");
    expect(conv?.formatted).toContain("02:15");
  });

  it("does not misclassify error codes as math", () => {
    expect(solveOfflineMath("error 503 dan 429")).toBeNull();
    expect(solveOfflineMath("kunci tidak jalan")).toBeNull();
  });

  it("returns math reply via generateLocalReply", () => {
    const res = generateLocalReply("02:15 - 01:40", baseCtx);
    expect(res.category).toBe("math");
    expect(res.reply).toContain("35 detik");
  });
});

describe("localChatEngine — safe non-empty fallbacks", () => {
  beforeEach(() => {
    resetLocalChatState();
  });

  it("returns non-empty fallback with 2-3 quick suggestions when uncertain", () => {
    const res = generateLocalReply("qwertyuiop zxcvbnm", baseCtx);
    expect(res.category).toBe("fallback");
    expect(res.reply.trim().length).toBeGreaterThan(0);
    expect(res.suggestions).toBeDefined();
    expect(res.suggestions?.length).toBeGreaterThanOrEqual(2);
    expect(res.suggestions?.length).toBeLessThanOrEqual(3);
  });

  it("handles empty input gracefully without throwing", () => {
    const res = generateLocalReply("   ", baseCtx);
    expect(res.category).toBe("fallback");
    expect(res.reply.trim().length).toBeGreaterThan(0);
  });
});

describe("localChatEngine — casual intents, priority routing & fallback cooldown", () => {
  beforeEach(() => {
    resetLocalChatState();
  });

  it("handles short pings and repeated chars exactly without domain false-match", () => {
    expect(generateLocalReply("p", baseCtx).category).toBe("ping");
    expect(generateLocalReply("ppppp", baseCtx).category).toBe("ping");
    expect(generateLocalReply("woi", baseCtx).category).toBe("ping");
    expect(generateLocalReply("haloooo", baseCtx).category).toBe("ping");
    expect(generateLocalReply("online", baseCtx).category).toBe("ping");
  });

  it("handles confusion follow-ups referencing lastTopic", () => {
    generateLocalReply("beda mode cepat vs lengkap", baseCtx);
    const confused = generateLocalReply("hah", baseCtx);
    expect(confused.category).toBe("mode_comparison");
    expect(confused.reply.toLowerCase()).toContain("mode cepat");
  });

  it("prioritizes frustration and testing over technical error replies", () => {
    const frust = generateLocalReply("ga jelas lu", baseCtx);
    expect(frust.category).toBe("frustration_banter");
    expect(frust.category).not.toBe("troubleshoot_api");

    const testMsg = generateLocalReply("gw cuma mau test lu doang", baseCtx);
    expect(testMsg.category).toBe("testing_identity");
    expect(testMsg.category).not.toBe("troubleshoot_api");
  });

  it("normalizes diverse Indonesian slang tokens", () => {
    const norm = normalizeIndonesianText("yg jg dgn tp lg udh blm bs bgt bkn gpp skrg dl jd");
    expect(norm.tokens).toEqual([
      "yang",
      "juga",
      "dengan",
      "tapi",
      "lagi",
      "sudah",
      "belum",
      "bisa",
      "banget",
      "bukan",
      "tidak",
      "apa",
      "sekarang",
      "dulu",
      "jadi",
    ]);
  });

  it("enforces fallback menu cooldown (at most once per 4 turns)", () => {
    const f1 = generateLocalReply("qwertyuiop zxcvbnm", baseCtx);
    expect(f1.category).toBe("fallback");
    expect(f1.suggestions?.length).toBe(3);

    const f2 = generateLocalReply("asdfghjkl mnbvcxz", baseCtx);
    expect(f2.category).toBe("fallback");
    expect(f2.suggestions).toBeUndefined();
    expect(f2.reply.includes("\n- ")).toBe(false);

    const f3 = generateLocalReply("poiuytrewq lkjhgfdsa", baseCtx);
    expect(f3.category).toBe("fallback");
    expect(f3.suggestions).toBeUndefined();

    const f4 = generateLocalReply("zxcvbnmlk qazwsxedc", baseCtx);
    expect(f4.category).toBe("fallback");
    expect(f4.suggestions).toBeUndefined();

    const f5 = generateLocalReply("plmoknijb uhbygvtfc", baseCtx);
    expect(f5.category).toBe("fallback");
    expect(f5.suggestions?.length).toBe(3);
  });
});
