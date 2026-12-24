import React, { useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  ChevronRight,
  CloudUpload,
  Database,
  Download,
  Eye,
  EyeOff,
  FileText,
  KeyRound,
  Loader2,
  Moon,
  RefreshCw,
  SlidersHorizontal,
  Sparkles,
  Sun,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { AppSettings, EvaluationSession, HealthStatus, ScriptFile } from "../types";
import { formatBytes } from "../utils/formatters";
import { extractScriptText } from "../utils/scriptExtractor";
import { loadStoredSessions, saveStoredSessions } from "../services/storage";
import {
  normalizeApiKeys,
  testAllApiKeys,
  type KeyTestResult,
} from "../services/geminiClient";

type SettingsCategory = "umum" | "skrip" | "kunci" | "data";

function maskApiKey(key: string): string {
  const trimmed = key.trim();
  if (trimmed.length <= 6) return "••••";
  if (trimmed.length <= 10) return `${trimmed.slice(0, 2)}••••${trimmed.slice(-2)}`;
  return `${trimmed.slice(0, 4)}••••${trimmed.slice(-4)}`;
}

/** Pisahkan kunci berdasarkan baris baru, koma, titik koma, atau spasi, lalu hapus duplikat berdasarkan teks kunci penuh. */
function splitAndDedupeApiKeys(
  ...sources: Array<string[] | string | undefined>
): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const source of sources) {
    const items = Array.isArray(source) ? source : source ? [source] : [];
    for (const item of items) {
      if (typeof item !== "string") continue;
      for (const token of item.split(/[\s,;]+/)) {
        const cleaned = token.trim();
        if (!cleaned || seen.has(cleaned)) continue;
        seen.add(cleaned);
        result.push(cleaned);
      }
    }
  }
  return result;
}

const SCRIPT_PACK_FORMAT = "evaluator-bri-script-pack";
const HISTORY_BACKUP_FORMAT = "evaluator-bri-history-backup";

function normalizeScriptContent(content: string): string {
  return content.replace(/\r\n/g, "\n").trim();
}

function legacyDuplicateKey(name: string, sizeLabel: string): string {
  return `${name.trim().toLowerCase()}|${sizeLabel}`;
}

async function computeContentHash(content: string): Promise<string | undefined> {
  if (typeof crypto === "undefined" || !crypto.subtle) return undefined;
  const normalized = normalizeScriptContent(content);
  const bytes = new TextEncoder().encode(normalized);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

async function buildSeenScriptSets(scripts: ScriptFile[]): Promise<{
  seenHashes: Set<string>;
  seenLegacyKeys: Set<string>;
}> {
  const seenHashes = new Set<string>();
  const seenLegacyKeys = new Set<string>();
  for (const s of scripts) {
    if (s.contentHash) {
      seenHashes.add(s.contentHash);
      continue;
    }
    const computed = await computeContentHash(s.content);
    if (computed) {
      seenHashes.add(computed);
    } else {
      seenLegacyKeys.add(legacyDuplicateKey(s.name, s.sizeLabel));
    }
  }
  return { seenHashes, seenLegacyKeys };
}

function downloadJsonFile(filename: string, payload: unknown): void {
  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: "application/json;charset=utf-8",
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function parseScriptPackJson(
  raw: string
): { valid: ScriptFile[]; invalidCount: number } | { error: string } {
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return { error: "Isi file bukan format .json yang valid." };
  }

  let list: unknown;
  if (Array.isArray(data)) {
    list = data;
  } else if (data && typeof data === "object") {
    const obj = data as Record<string, unknown>;
    if (obj.format && obj.format !== SCRIPT_PACK_FORMAT) {
      return {
        error: "Format file tidak cocok. Pilih file paket skrip (.json) dari aplikasi ini.",
      };
    }
    list = obj.scripts;
  } else {
    return { error: "Isi file paket skrip tidak dikenali." };
  }

  if (!Array.isArray(list)) {
    return { error: "Daftar skrip tidak ditemukan di dalam file .json." };
  }

  const valid: ScriptFile[] = [];
  let invalidCount = 0;
  const now = Date.now();

  for (const item of list) {
    if (!item || typeof item !== "object") {
      invalidCount += 1;
      continue;
    }
    const rec = item as Record<string, unknown>;
    const name = typeof rec.name === "string" ? rec.name.trim() : "";
    const content = typeof rec.content === "string" ? rec.content : null;
    if (!name || content === null) {
      invalidCount += 1;
      continue;
    }
    const byteSize = new TextEncoder().encode(content).byteLength;
    const sizeLabel =
      typeof rec.sizeLabel === "string" && rec.sizeLabel.trim()
        ? rec.sizeLabel.trim()
        : formatBytes(byteSize);
    const id =
      typeof rec.id === "string" && rec.id.trim()
        ? rec.id.trim()
        : `script-${now}-${valid.length}-${Math.random().toString(36).slice(2, 7)}`;
    const uploadedAt =
      typeof rec.uploadedAt === "number" && Number.isFinite(rec.uploadedAt)
        ? rec.uploadedAt
        : now;
    const active = typeof rec.active === "boolean" ? rec.active : true;
    valid.push({ id, name, sizeLabel, active, content, uploadedAt });
  }

  if (valid.length === 0 && list.length > 0) {
    return { error: "Tidak ada data skrip valid di dalam file .json." };
  }
  return { valid, invalidCount };
}

function parseHistoryBackupJson(
  raw: string
): { valid: EvaluationSession[]; invalidCount: number } | { error: string } {
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return { error: "Isi file bukan format .json yang valid." };
  }

  let list: unknown;
  if (Array.isArray(data)) {
    list = data;
  } else if (data && typeof data === "object") {
    const obj = data as Record<string, unknown>;
    if (obj.format && obj.format !== HISTORY_BACKUP_FORMAT) {
      return {
        error:
          "Format file tidak cocok. Pilih file cadangan riwayat (.json) dari aplikasi ini.",
      };
    }
    list = obj.sessions;
  } else {
    return { error: "Isi file cadangan riwayat tidak dikenali." };
  }

  if (!Array.isArray(list)) {
    return { error: "Daftar riwayat tidak ditemukan di dalam file .json." };
  }

  const valid: EvaluationSession[] = [];
  let invalidCount = 0;

  for (const item of list) {
    if (!item || typeof item !== "object") {
      invalidCount += 1;
      continue;
    }
    const rec = item as Record<string, unknown>;
    const evalObj =
      rec.evaluation && typeof rec.evaluation === "object"
        ? (rec.evaluation as Record<string, unknown>)
        : null;
    if (
      typeof rec.id !== "string" ||
      !rec.id.trim() ||
      typeof rec.sidebarLabel !== "string" ||
      typeof rec.headerTitle !== "string" ||
      typeof rec.createdAt !== "number" ||
      !Number.isFinite(rec.createdAt) ||
      typeof rec.selectedRole !== "string" ||
      typeof rec.userNote !== "string" ||
      !evalObj ||
      typeof evalObj.role !== "string" ||
      typeof evalObj.summary !== "string" ||
      typeof evalObj.overallStatus !== "string" ||
      !Array.isArray(rec.followUps)
    ) {
      invalidCount += 1;
      continue;
    }
    valid.push(item as EvaluationSession);
  }

  if (valid.length === 0 && list.length > 0) {
    return { error: "Tidak ada data riwayat valid di dalam file .json." };
  }
  return { valid, invalidCount };
}

interface ScriptsAndSettingsModalProps {
  open: boolean;
  activeTab: "skrip" | "pengaturan";
  scripts: ScriptFile[];
  settings: AppSettings;
  health: HealthStatus;
  checkingHealth: boolean;
  onTabChange: (tab: "skrip" | "pengaturan") => void;
  onClose: () => void;
  onAddScripts: (newScripts: ScriptFile[]) => void;
  onToggleScriptActive: (id: string) => void;
  onDeleteScript: (id: string) => void;
  onClearAllScripts: () => void;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onClearHistory: () => void;
  onSessionsRestored?: (sessions: EvaluationSession[]) => void;
  onCheckHealth: () => void;
  settingsCategoryRequest?: "kunci" | null;
}

export const ScriptsAndSettingsModal: React.FC<ScriptsAndSettingsModalProps> = ({
  open,
  activeTab,
  scripts,
  settings,
  onTabChange,
  onClose,
  onAddScripts,
  onToggleScriptActive,
  onDeleteScript,
  onClearAllScripts,
  onUpdateSettings,
  onClearHistory,
  onSessionsRestored,
  settingsCategoryRequest,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const scriptPackInputRef = useRef<HTMLInputElement | null>(null);
  const historyBackupInputRef = useRef<HTMLInputElement | null>(null);
  const bodyRef = useRef<HTMLDivElement | null>(null);

  const [subCategory, setSubCategory] =
    useState<Exclude<SettingsCategory, "skrip">>("umum");
  const [mobileView, setMobileView] = useState<"menu" | "detail">("menu");
  const [isMobileMd, setIsMobileMd] = useState<boolean>(() =>
    typeof window !== "undefined"
      ? window.matchMedia("(max-width: 767px)").matches
      : false
  );
  const category: SettingsCategory =
    activeTab === "skrip" ? "skrip" : subCategory;
  const [historyCount, setHistoryCount] = useState<number>(0);

  const [dragging, setDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [duplicateNotice, setDuplicateNotice] = useState<string | null>(null);
  const [scriptPackNotice, setScriptPackNotice] = useState<string | null>(null);
  const [scriptPackError, setScriptPackError] = useState<string | null>(null);
  const [historyNotice, setHistoryNotice] = useState<string | null>(null);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [backupBusy, setBackupBusy] = useState(false);
  const [previewScript, setPreviewScript] = useState<ScriptFile | null>(null);
  const [confirmClearScripts, setConfirmClearScripts] = useState(false);
  const [confirmClearHistory, setConfirmClearHistory] = useState(false);
  const [geminiDraft, setGeminiDraft] = useState("");
  const [showGeminiKey, setShowGeminiKey] = useState(false);
  const [geminiNotice, setGeminiNotice] = useState<string | null>(null);
  const [openRouterDraft, setOpenRouterDraft] = useState("");
  const [showOpenRouterKey, setShowOpenRouterKey] = useState(false);
  const [openRouterNotice, setOpenRouterNotice] = useState<string | null>(null);
  const [freeAiDraft, setFreeAiDraft] = useState("");
  const [showFreeAiKey, setShowFreeAiKey] = useState(false);
  const [freeAiNotice, setFreeAiNotice] = useState<string | null>(null);
  const [testingKeys, setTestingKeys] = useState(false);
  const [keyTestResults, setKeyTestResults] = useState<KeyTestResult[]>([]);

  const geminiKeys = splitAndDedupeApiKeys(
    normalizeApiKeys(settings.geminiApiKeys),
    normalizeApiKeys(settings.geminiApiKey)
  );
  const openRouterKeys = splitAndDedupeApiKeys(
    normalizeApiKeys(settings.openRouterApiKeys),
    normalizeApiKeys(settings.openRouterApiKey)
  );
  const freeAiKeys = splitAndDedupeApiKeys(
    normalizeApiKeys(settings.freeAiApiKeys),
    normalizeApiKeys(settings.freeAiApiKey)
  );
  const totalSavedKeys =
    geminiKeys.length + openRouterKeys.length + freeAiKeys.length;
  const activeKeyTestCount = keyTestResults.filter((item) => item.ok).length;
  const activeScriptCount = scripts.filter((s) => s.active).length;

  const currentTheme = settings.theme ?? "light";
  const currentShortcut = settings.sendShortcut ?? "enter";

  useEffect(() => {
    const query = window.matchMedia("(max-width: 767px)");
    const update = () => setIsMobileMd(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);

  const handleSelectCategory = (next: SettingsCategory) => {
    setMobileView("detail");
    setPreviewScript(null);
    setConfirmClearScripts(false);
    setConfirmClearHistory(false);
    if (next === "skrip") {
      onTabChange("skrip");
    } else {
      setSubCategory(next);
      if (activeTab !== "pengaturan") {
        onTabChange("pengaturan");
      }
    }
  };

  const handleTestAllKeys = async () => {
    if (testingKeys || totalSavedKeys === 0) return;
    setTestingKeys(true);
    try {
      const results = await testAllApiKeys({
        geminiKeys,
        openRouterKeys,
        freeAiKeys,
      });
      setKeyTestResults(results);
    } finally {
      setTestingKeys(false);
    }
  };

  const pruneKeyTestResults = (
    provider: KeyTestResult["provider"],
    nextKeys: string[]
  ) => {
    const allowed = new Set(nextKeys);
    setKeyTestResults((prev) =>
      prev.filter((item) => item.provider !== provider || allowed.has(item.key))
    );
  };

  const saveGeminiKeys = (nextKeys: string[]) => {
    const deduped = splitAndDedupeApiKeys(nextKeys);
    pruneKeyTestResults("gemini", deduped);
    onUpdateSettings({
      geminiApiKeys: deduped,
      geminiApiKey: deduped[0] ?? "",
    });
  };

  const saveOpenRouterKeys = (nextKeys: string[]) => {
    const deduped = splitAndDedupeApiKeys(nextKeys);
    pruneKeyTestResults("openrouter", deduped);
    onUpdateSettings({
      openRouterApiKeys: deduped,
      openRouterApiKey: deduped[0] ?? "",
    });
  };

  const saveFreeAiKeys = (nextKeys: string[]) => {
    const deduped = splitAndDedupeApiKeys(nextKeys);
    pruneKeyTestResults("freeai", deduped);
    onUpdateSettings({
      freeAiApiKeys: deduped,
      freeAiApiKey: deduped[0] ?? "",
    });
  };

  const handleAddGeminiKeys = (rawInput = geminiDraft) => {
    const incoming = splitAndDedupeApiKeys(rawInput);
    if (incoming.length === 0) return;
    const existingSet = new Set(geminiKeys);
    const added = incoming.filter((k) => !existingSet.has(k));
    if (added.length === 0) {
      setGeminiNotice("Kunci tersebut sudah ada di daftar.");
      setGeminiDraft("");
      return;
    }
    saveGeminiKeys([...geminiKeys, ...added]);
    const skipped = incoming.length - added.length;
    setGeminiNotice(
      skipped > 0
        ? `${added.length} kunci ditambahkan (${skipped} sudah ada).`
        : `${added.length} kunci ditambahkan.`
    );
    setGeminiDraft("");
  };

  const handleAddOpenRouterKeys = (rawInput = openRouterDraft) => {
    const incoming = splitAndDedupeApiKeys(rawInput);
    if (incoming.length === 0) return;
    const existingSet = new Set(openRouterKeys);
    const added = incoming.filter((k) => !existingSet.has(k));
    if (added.length === 0) {
      setOpenRouterNotice("Kunci tersebut sudah ada di daftar.");
      setOpenRouterDraft("");
      return;
    }
    saveOpenRouterKeys([...openRouterKeys, ...added]);
    const skipped = incoming.length - added.length;
    setOpenRouterNotice(
      skipped > 0
        ? `${added.length} kunci ditambahkan (${skipped} sudah ada).`
        : `${added.length} kunci ditambahkan.`
    );
    setOpenRouterDraft("");
  };

  const handleAddFreeAiKeys = (rawInput = freeAiDraft) => {
    const incoming = splitAndDedupeApiKeys(rawInput);
    if (incoming.length === 0) return;
    const existingSet = new Set(freeAiKeys);
    const added = incoming.filter((k) => !existingSet.has(k));
    if (added.length === 0) {
      setFreeAiNotice("Kunci tersebut sudah ada di daftar.");
      setFreeAiDraft("");
      return;
    }
    saveFreeAiKeys([...freeAiKeys, ...added]);
    const skipped = incoming.length - added.length;
    setFreeAiNotice(
      skipped > 0
        ? `${added.length} kunci ditambahkan (${skipped} sudah ada).`
        : `${added.length} kunci ditambahkan.`
    );
    setFreeAiDraft("");
  };

  useEffect(() => {
    if (open) {
      setMobileView(
        activeTab === "skrip" || settingsCategoryRequest ? "detail" : "menu"
      );
      if (activeTab !== "skrip") {
        setSubCategory(settingsCategoryRequest ?? "umum");
      }
      setGeminiDraft("");
      setOpenRouterDraft("");
      setFreeAiDraft("");
      setGeminiNotice(null);
      setOpenRouterNotice(null);
      setFreeAiNotice(null);
      setScriptPackNotice(null);
      setScriptPackError(null);
      setHistoryNotice(null);
      setHistoryError(null);
      setConfirmClearScripts(false);
      setConfirmClearHistory(false);
      void loadStoredSessions()
        .then((items) => setHistoryCount(Array.isArray(items) ? items.length : 0))
        .catch(() => setHistoryCount(0));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    if (open && bodyRef.current) {
      bodyRef.current.scrollTop = 0;
    }
  }, [open, category, mobileView]);

  if (!open) return null;

  const processFiles = async (fileList: FileList | File[]) => {
    const files = Array.from(fileList);
    if (files.length === 0) return;

    setUploadError(null);
    setDuplicateNotice(null);
    setUploading(true);

    const added: ScriptFile[] = [];
    const errors: string[] = [];
    let skippedDuplicates = 0;

    // Check duplicates against ALL scripts (active and inactive).
    const { seenHashes, seenLegacyKeys } = await buildSeenScriptSets(scripts);

    for (const file of files) {
      const sizeLabel = formatBytes(file.size);
      const fallbackKey = legacyDuplicateKey(file.name, sizeLabel);
      try {
        const content = await extractScriptText(file);
        const contentHash = await computeContentHash(content);
        const isDuplicate = contentHash
          ? seenHashes.has(contentHash)
          : seenLegacyKeys.has(fallbackKey);
        if (isDuplicate) {
          skippedDuplicates += 1;
          continue;
        }
        if (contentHash) { seenHashes.add(contentHash); } else { seenLegacyKeys.add(fallbackKey); }
        added.push({
          id: `script-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          name: file.name,
          sizeLabel,
          active: true,
          content,
          ...(contentHash ? { contentHash } : {}),
          uploadedAt: Date.now(),
        });
      } catch (err) {
        const message =
          err instanceof Error && err.message
            ? err.message
            : "File ini tidak dapat dibaca. Coba unggah file lain.";
        errors.push(`${file.name}: ${message}`);
      }
    }

    if (added.length > 0) {
      onAddScripts(added);
    }
    if (errors.length > 0) {
      setUploadError(errors.join(" "));
    }
    if (skippedDuplicates > 0) {
      setDuplicateNotice(
        `${skippedDuplicates} file dilewati karena sudah ada di daftar.`
      );
    }
    setUploading(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragging(false);
    if (e.dataTransfer.files?.length) {
      void processFiles(e.dataTransfer.files);
    }
  };

  const handleExportScriptPack = () => {
    setScriptPackError(null);
    setScriptPackNotice(null);
    if (scripts.length === 0) {
      setScriptPackError("Belum ada skrip yang bisa diekspor.");
      return;
    }
    // Strictly export ONLY script metadata/content — never API keys or settings.
    const safeScripts = scripts.map((s) => ({
      id: s.id,
      name: s.name,
      sizeLabel: s.sizeLabel,
      active: s.active,
      content: s.content,
      uploadedAt: s.uploadedAt,
    }));
    downloadJsonFile("paket-skrip-bri.json", {
      format: SCRIPT_PACK_FORMAT,
      version: 1,
      exportedAt: new Date().toISOString(),
      scripts: safeScripts,
    });
    setScriptPackNotice(
      `${safeScripts.length} skrip berhasil diekspor ke paket-skrip-bri.json (tanpa kunci akses).`
    );
  };

  const handleImportScriptPack = async (file: File) => {
    setScriptPackError(null);
    setScriptPackNotice(null);
    setBackupBusy(true);
    try {
      const text = await file.text();
      const parsed = parseScriptPackJson(text);
      if ("error" in parsed) {
        setScriptPackError(parsed.error);
        return;
      }

      // Check duplicates against ALL scripts (active and inactive).
      const existingIds = new Set(scripts.map((s) => s.id));
      const { seenHashes, seenLegacyKeys } = await buildSeenScriptSets(scripts);

      const added: ScriptFile[] = [];
      let skippedDuplicates = 0;
      const now = Date.now();

      for (let idx = 0; idx < parsed.valid.length; idx += 1) {
        const incoming = parsed.valid[idx];
        const fallbackKey = legacyDuplicateKey(incoming.name, incoming.sizeLabel);
        const contentHash = await computeContentHash(incoming.content);
        const isDuplicate = contentHash
          ? seenHashes.has(contentHash)
          : seenLegacyKeys.has(fallbackKey);
        if (isDuplicate) {
          skippedDuplicates += 1;
          continue;
        }
        if (contentHash) {
          seenHashes.add(contentHash);
        } else {
          seenLegacyKeys.add(fallbackKey);
        }
        const safeId =
          incoming.id && !existingIds.has(incoming.id)
            ? incoming.id
            : `script-${now}-${idx}-${Math.random().toString(36).slice(2, 7)}`;
        existingIds.add(safeId);
        added.push({
          ...incoming,
          id: safeId,
          ...(contentHash ? { contentHash } : {}),
        });
      }

      if (added.length > 0) {
        onAddScripts(added);
      }

      const parts: string[] = [];
      if (added.length > 0) {
        parts.push(`${added.length} skrip berhasil diimpor`);
      } else {
        parts.push("Tidak ada skrip baru yang ditambahkan");
      }
      if (skippedDuplicates > 0) {
        parts.push(`${skippedDuplicates} duplikat dilewati`);
      }
      if (parsed.invalidCount > 0) {
        parts.push(`${parsed.invalidCount} data tidak sesuai format dilewati`);
      }
      setScriptPackNotice(`${parts.join(", ")}.`);
    } catch {
      setScriptPackError(
        "File paket skrip gagal dibaca. Pastikan file berformat .json yang valid."
      );
    } finally {
      setBackupBusy(false);
    }
  };

  const handleExportHistoryBackup = async () => {
    setHistoryError(null);
    setHistoryNotice(null);
    setBackupBusy(true);
    try {
      const stored = (await loadStoredSessions()) ?? [];
      const dateStr = new Date().toISOString().slice(0, 10);
      const filename = `cadangan-riwayat-bri-${dateStr}.json`;
      // Strictly export ONLY evaluation history — never API keys or settings.
      downloadJsonFile(filename, {
        format: HISTORY_BACKUP_FORMAT,
        version: 1,
        exportedAt: new Date().toISOString(),
        sessions: stored,
      });
      setHistoryCount(stored.length);
      setHistoryNotice(
        `${stored.length} riwayat evaluasi berhasil dicadangkan ke ${filename} (tanpa kunci akses).`
      );
    } catch {
      setHistoryError("Gagal membuat cadangan riwayat evaluasi.");
    } finally {
      setBackupBusy(false);
    }
  };

  const handleImportHistoryBackup = async (file: File) => {
    setHistoryError(null);
    setHistoryNotice(null);
    setBackupBusy(true);
    try {
      const text = await file.text();
      const parsed = parseHistoryBackupJson(text);
      if ("error" in parsed) {
        setHistoryError(parsed.error);
        return;
      }

      const existing = (await loadStoredSessions()) ?? [];
      const seenIds = new Set(existing.map((s) => s.id));
      const added: EvaluationSession[] = [];
      let skippedDuplicates = 0;

      for (const session of parsed.valid) {
        if (seenIds.has(session.id)) {
          skippedDuplicates += 1;
          continue;
        }
        seenIds.add(session.id);
        added.push(session);
      }

      const merged = [...added, ...existing].sort(
        (a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0)
      );
      if (added.length > 0) {
        await saveStoredSessions(merged);
        onSessionsRestored?.(merged);
      }
      setHistoryCount(merged.length);

      const parts: string[] = [];
      if (added.length > 0) {
        parts.push(`${added.length} riwayat evaluasi berhasil dipulihkan`);
      } else {
        parts.push("Tidak ada riwayat baru yang ditambahkan");
      }
      if (skippedDuplicates > 0) {
        parts.push(`${skippedDuplicates} duplikat dilewati`);
      }
      if (parsed.invalidCount > 0) {
        parts.push(`${parsed.invalidCount} data tidak sesuai format dilewati`);
      }
      setHistoryNotice(`${parts.join(", ")}.`);
    } catch {
      setHistoryError(
        "File cadangan riwayat gagal dibaca. Pastikan file berformat .json yang valid."
      );
    } finally {
      setBackupBusy(false);
    }
  };

  const navItems: Array<{
    id: SettingsCategory;
    label: string;
    icon: React.ReactNode;
    badge?: number;
  }> = [
    {
      id: "umum",
      label: "Umum",
      icon: <SlidersHorizontal className="w-[17px] h-[17px] shrink-0" aria-hidden="true" />,
    },
    {
      id: "skrip",
      label: "Skrip Aktif",
      icon: <FileText className="w-[17px] h-[17px] shrink-0" aria-hidden="true" />,
      badge: scripts.length,
    },
    {
      id: "kunci",
      label: "Kunci & Koneksi",
      icon: <KeyRound className="w-[17px] h-[17px] shrink-0" aria-hidden="true" />,
    },
    {
      id: "data",
      label: "Data & Riwayat",
      icon: <Database className="w-[17px] h-[17px] shrink-0" aria-hidden="true" />,
    },
  ];

  const categoryTitle: Record<SettingsCategory, string> = {
    umum: "Umum",
    skrip: "Skrip Aktif",
    kunci: "Kunci & Koneksi",
    data: "Data & Riwayat",
  };

  const isMobileMenu = isMobileMd && mobileView === "menu";

  const renderMobileRow = (id: SettingsCategory) => {
    const item = navItems.find((navItem) => navItem.id === id);
    if (!item) return null;
    return (
      <button
        key={item.id}
        type="button"
        onClick={() => handleSelectCategory(item.id)}
        className="flex w-full min-h-[56px] items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-[var(--bg-surface-muted,theme(colors.light-surface-subtle))]/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-inset"
      >
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] bg-primary-tint text-primary">
          {item.icon}
        </span>
        <span className="min-w-0 flex-1 text-[14.5px] leading-[20px] font-medium text-[var(--text-primary,theme(colors.light-on-surface))]">
          {item.label}
        </span>
        {typeof item.badge === "number" && (
          <span className="inline-flex min-w-[20px] shrink-0 items-center justify-center rounded-full bg-[var(--bg-surface-muted,theme(colors.light-border))] px-1.5 py-0.5 text-[11px] leading-[14px] font-semibold tabular-nums text-[var(--text-secondary,theme(colors.light-on-surface-muted))]">
            {item.badge}
          </span>
        )}
        <ChevronRight
          className="h-5 w-5 shrink-0 text-[var(--text-secondary,theme(colors.light-on-surface-muted))]"
          aria-hidden="true"
        />
      </button>
    );
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="modal-title"
      className="fixed inset-0 z-50 bg-black/40 backdrop-blur-[2px] flex items-center justify-center p-0 md:p-6"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          setPreviewScript(null);
          onClose();
        }
      }}
    >
      <section className="anim-modal-in inset-0 w-full h-[100dvh] max-h-[100dvh] bg-[var(--bg-surface,theme(colors.light-surface))] rounded-none shadow-[0_20px_50px_rgba(15,23,42,0.20)] overflow-hidden flex flex-col md:inset-auto md:max-w-4xl md:h-[600px] md:max-h-[90vh] md:border md:border-[var(--border-subtle,theme(colors.light-border))] md:rounded-[16px]">
        <input
          ref={scriptPackInputRef}
          type="file"
          accept=".json,application/json"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) {
              void handleImportScriptPack(file);
              e.target.value = "";
            }
          }}
        />
        <input
          ref={historyBackupInputRef}
          type="file"
          accept=".json,application/json"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) {
              void handleImportHistoryBackup(file);
              e.target.value = "";
            }
          }}
        />
        {/* Mobile Header */}
        <header className="sticky top-0 z-20 flex shrink-0 items-center gap-2 border-b border-[var(--border-subtle,theme(colors.light-border))] bg-[var(--bg-surface,theme(colors.light-surface))] px-3 py-3 md:hidden">
          <button
            type="button"
            onClick={() => {
              if (mobileView === "detail") {
                setPreviewScript(null);
                setMobileView("menu");
              } else {
                setPreviewScript(null);
                onClose();
              }
            }}
            aria-label={mobileView === "detail" ? "Kembali ke daftar pengaturan" : "Tutup jendela"}
            className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-[var(--text-primary,theme(colors.light-on-surface))] transition-colors hover:bg-[var(--bg-surface-muted,theme(colors.light-surface-subtle))] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            <ArrowLeft className="h-5 w-5" aria-hidden="true" />
          </button>
          <h1 className="min-w-0 flex-1 text-center font-title text-[16px] leading-[24px] font-semibold tracking-[-0.15px] text-[var(--text-primary,theme(colors.light-on-surface))]">
            {mobileView === "menu" ? "Pengaturan" : categoryTitle[category]}
          </h1>
          <span className="h-11 w-11 shrink-0" aria-hidden="true" />
        </header>

        {/* Modal Header */}
        <header className="hidden px-5 sm:px-6 py-4 border-b border-[var(--border-subtle,theme(colors.light-border))] md:flex items-center justify-between gap-3 shrink-0 bg-[var(--bg-surface,theme(colors.light-surface))]">
          <h1
            id="modal-title"
            className="font-title text-[16px] leading-[24px] font-semibold tracking-[-0.15px] text-[var(--text-primary,theme(colors.light-on-surface))]"
          >
            Pengaturan &amp; Skrip
          </h1>
          <button
            type="button"
            onClick={() => {
              setPreviewScript(null);
              onClose();
            }}
            aria-label="Tutup jendela"
            className="inline-flex items-center justify-center w-8 h-8 rounded-[10px] text-[var(--text-secondary,theme(colors.light-on-surface-muted))] hover:bg-[var(--bg-surface-muted,theme(colors.light-surface-subtle))] hover:text-[var(--text-primary,theme(colors.light-on-surface))] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            <X className="w-5 h-5" />
          </button>
        </header>

        {/* 2-Column Body */}
        <div className="flex-1 min-h-0 flex flex-col sm:flex-row">
          {/* Left Category Sidebar */}
          <nav
            aria-label="Kategori pengaturan"
            className="hidden sm:w-[220px] shrink-0 bg-[var(--bg-sidebar,theme(colors.light-surface-subtle))] border-b sm:border-b-0 sm:border-r border-[var(--border-subtle,theme(colors.light-border))] p-2 sm:p-3 md:flex sm:flex-col gap-1 overflow-x-auto sm:overflow-y-auto"
          >
            {navItems.map((item) => {
              const isSelected = category === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-current={isSelected ? "page" : undefined}
                  onClick={() => handleSelectCategory(item.id)}
                  className={`flex items-center justify-between gap-2 px-3 py-2.5 rounded-[10px] text-[13.5px] leading-[20px] font-medium transition-colors duration-150 whitespace-nowrap shrink-0 sm:w-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                    isSelected
                      ? "bg-primary-tint text-on-primary-tint"
                      : "text-[var(--text-secondary,theme(colors.light-on-surface-muted))] hover:bg-[var(--bg-surface-muted,theme(colors.light-border))]/60 hover:text-[var(--text-primary,theme(colors.light-on-surface))]"
                  }`}
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    {item.icon}
                    <span>{item.label}</span>
                  </span>
                  {typeof item.badge === "number" && (
                    <span
                      className={`inline-flex items-center justify-center min-w-[20px] px-1.5 py-0.5 rounded-full text-[11px] leading-[14px] font-semibold tabular-nums ${
                        isSelected
                          ? "bg-primary text-on-primary"
                          : "bg-[var(--bg-surface-muted,theme(colors.light-border))] text-[var(--text-secondary,theme(colors.light-on-surface-muted))]"
                      }`}
                    >
                      {item.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          {/* Right Scrollable Panel */}
          <div
            ref={bodyRef}
            className="flex-1 min-w-0 overflow-y-auto px-4 pt-4 pb-[max(1.5rem,env(safe-area-inset-bottom))] bg-[var(--bg-surface,theme(colors.light-surface))] md:px-6 md:py-5"
          >
            <div key={isMobileMenu ? "menu" : category} className="anim-fade-up">
            {!isMobileMenu && (
              <h2 className="font-title text-[16px] leading-[24px] font-semibold text-[var(--text-primary,theme(colors.light-on-surface))] mb-4 max-md:hidden">
                {categoryTitle[category]}
              </h2>
            )}

            {isMobileMenu && (
              <div className="flex flex-col gap-5">
                <div className="overflow-hidden rounded-2xl border border-[var(--border-subtle,theme(colors.light-border))] bg-[var(--bg-surface,theme(colors.light-surface))] divide-y divide-[var(--border-subtle,theme(colors.light-border))]">
                  {renderMobileRow("skrip")}
                  {renderMobileRow("kunci")}
                </div>

                <div className="flex flex-col gap-2">
                  <h3 className="px-1 text-[12px] leading-[16px] font-semibold tracking-wide text-[var(--text-secondary,theme(colors.light-on-surface-muted))]">
                    Preferensi
                  </h3>
                  <div className="overflow-hidden rounded-2xl border border-[var(--border-subtle,theme(colors.light-border))] bg-[var(--bg-surface,theme(colors.light-surface))] divide-y divide-[var(--border-subtle,theme(colors.light-border))]">
                    {renderMobileRow("umum")}
                    {renderMobileRow("data")}

                    <div className="flex min-h-[56px] flex-col gap-3 px-4 py-3">
                      <div className="flex items-center gap-3">
                        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] bg-primary-tint text-primary">
                          {currentTheme === "light" ? (
                            <Sun className="h-[17px] w-[17px]" aria-hidden="true" />
                          ) : (
                            <Moon className="h-[17px] w-[17px]" aria-hidden="true" />
                          )}
                        </span>
                        <span className="flex-1 text-[14.5px] leading-[20px] font-medium text-[var(--text-primary,theme(colors.light-on-surface))]">
                          Tampilan
                        </span>
                      </div>
                      <div
                        role="group"
                        aria-label="Pilihan tampilan"
                        className="inline-flex w-full gap-1 rounded-[10px] border border-[var(--border-subtle,theme(colors.light-border))] bg-[var(--bg-surface-muted,theme(colors.light-background))] p-1"
                      >
                        <button
                          type="button"
                          aria-pressed={currentTheme === "light"}
                          onClick={() => onUpdateSettings({ theme: "light" })}
                          className={`max-sm:min-h-[44px] flex-1 whitespace-nowrap rounded-[7px] px-3 py-1.5 text-[12.5px] leading-[16px] font-medium transition-colors ${
                            currentTheme === "light"
                              ? "bg-[var(--bg-surface,theme(colors.light-surface))] text-primary shadow-sm"
                              : "text-[var(--text-secondary,theme(colors.light-on-surface-muted))] hover:text-[var(--text-primary,theme(colors.light-on-surface))]"
                          }`}
                        >
                          Terang Lembut
                        </button>
                        <button
                          type="button"
                          aria-pressed={currentTheme === "dark"}
                          onClick={() => onUpdateSettings({ theme: "dark" })}
                          className={`max-sm:min-h-[44px] flex-1 whitespace-nowrap rounded-[7px] px-3 py-1.5 text-[12.5px] leading-[16px] font-medium transition-colors ${
                            currentTheme === "dark"
                              ? "bg-[var(--bg-surface,theme(colors.light-surface))] text-primary shadow-sm"
                              : "text-[var(--text-secondary,theme(colors.light-on-surface-muted))] hover:text-[var(--text-primary,theme(colors.light-on-surface))]"
                          }`}
                        >
                          Gelap
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* 1. UMUM */}
            {category === "umum" && !isMobileMenu && (
              <div className="flex flex-col gap-5">
                {/* Penilaian Otomatis Info Box */}
                <div className="bg-[var(--bg-surface-muted,theme(colors.light-surface-subtle))] border border-[var(--border-subtle,theme(colors.light-border))] rounded-[12px] p-4 flex items-start gap-3">
                  <div className="w-8 h-8 rounded-[10px] bg-primary-tint text-primary flex items-center justify-center shrink-0">
                    <Sparkles className="w-[18px] h-[18px]" aria-hidden="true" />
                  </div>
                  <div className="flex flex-col gap-0.5">
                    <h3 className="font-title text-[14.5px] leading-[21px] font-semibold text-[var(--text-primary,theme(colors.light-on-surface))]">
                      Penilaian Otomatis Aktif
                    </h3>
                    <p className="text-[13.5px] leading-[21px] text-[var(--text-secondary,theme(colors.light-on-surface-muted))] text-pretty">
                      Sistem otomatis memilih jalur terbaik dan tercepat setiap kali video
                      dinilai, tanpa perlu atur manual.
                    </p>
                  </div>
                </div>

                {/* Segmented controls: Tampilan & Kirim Pesan */}
                <div className="bg-[var(--bg-surface,theme(colors.light-surface))] border border-[var(--border-subtle,theme(colors.light-border))] rounded-[12px] divide-y divide-[var(--border-subtle,theme(colors.light-border))] overflow-hidden">
                  {/* Tampilan */}
                  <div className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="flex flex-col gap-0.5">
                      <span className="text-[14px] leading-[20px] font-medium text-[var(--text-primary,theme(colors.light-on-surface))]">
                        Tampilan
                      </span>
                      <span className="text-[12px] leading-[16px] text-[var(--text-secondary,theme(colors.light-on-surface-muted))]">
                        Pilih warna layar yang paling nyaman untuk mata.
                      </span>
                    </div>
                    <div
                      role="group"
                      aria-label="Pilihan tampilan"
                      className="inline-flex p-1 rounded-[10px] bg-[var(--bg-surface-muted,theme(colors.light-background))] border border-[var(--border-subtle,theme(colors.light-border))] gap-1 self-start sm:self-auto shrink-0"
                    >
                      <button
                        type="button"
                        aria-pressed={currentTheme === "light"}
                        onClick={() => onUpdateSettings({ theme: "light" })}
                        className={`px-3 py-1.5 rounded-[7px] text-[12.5px] leading-[16px] font-medium transition-colors whitespace-nowrap ${
                          currentTheme === "light"
                            ? "bg-[var(--bg-surface,theme(colors.light-surface))] text-primary shadow-sm"
                            : "text-[var(--text-secondary,theme(colors.light-on-surface-muted))] hover:text-[var(--text-primary,theme(colors.light-on-surface))]"
                        }`}
                      >
                        Terang Lembut
                      </button>
                      <button
                        type="button"
                        aria-pressed={currentTheme === "dark"}
                        onClick={() => onUpdateSettings({ theme: "dark" })}
                        className={`px-3 py-1.5 rounded-[7px] text-[12.5px] leading-[16px] font-medium transition-colors whitespace-nowrap ${
                          currentTheme === "dark"
                            ? "bg-[var(--bg-surface,theme(colors.light-surface))] text-primary shadow-sm"
                            : "text-[var(--text-secondary,theme(colors.light-on-surface-muted))] hover:text-[var(--text-primary,theme(colors.light-on-surface))]"
                        }`}
                      >
                        Gelap
                      </button>
                    </div>
                  </div>

                  {/* Kirim Pesan */}
                  <div className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="flex flex-col gap-0.5">
                      <span className="text-[14px] leading-[20px] font-medium text-[var(--text-primary,theme(colors.light-on-surface))]">
                        Kirim Pesan
                      </span>
                      <span className="text-[12px] leading-[16px] text-[var(--text-secondary,theme(colors.light-on-surface-muted))]">
                        Atur tombol papan ketik untuk mengirim pertanyaan.
                      </span>
                    </div>
                    <div
                      role="group"
                      aria-label="Pintasan kirim pesan"
                      className="inline-flex p-1 rounded-[10px] bg-[var(--bg-surface-muted,theme(colors.light-background))] border border-[var(--border-subtle,theme(colors.light-border))] gap-1 self-start sm:self-auto shrink-0"
                    >
                      <button
                        type="button"
                        aria-pressed={currentShortcut === "enter"}
                        onClick={() => onUpdateSettings({ sendShortcut: "enter" })}
                        className={`px-3 py-1.5 rounded-[7px] text-[12.5px] leading-[16px] font-medium transition-colors whitespace-nowrap ${
                          currentShortcut === "enter"
                            ? "bg-[var(--bg-surface,theme(colors.light-surface))] text-primary shadow-sm"
                            : "text-[var(--text-secondary,theme(colors.light-on-surface-muted))] hover:text-[var(--text-primary,theme(colors.light-on-surface))]"
                        }`}
                      >
                        Enter
                      </button>
                      <button
                        type="button"
                        aria-pressed={currentShortcut === "ctrl_enter"}
                        onClick={() => onUpdateSettings({ sendShortcut: "ctrl_enter" })}
                        className={`px-3 py-1.5 rounded-[7px] text-[12.5px] leading-[16px] font-medium transition-colors whitespace-nowrap ${
                          currentShortcut === "ctrl_enter"
                            ? "bg-[var(--bg-surface,theme(colors.light-surface))] text-primary shadow-sm"
                            : "text-[var(--text-secondary,theme(colors.light-on-surface-muted))] hover:text-[var(--text-primary,theme(colors.light-on-surface))]"
                        }`}
                      >
                        Ctrl+Enter
                      </button>
                    </div>
                  </div>
                </div>

                {/* Preferensi Evaluasi Toggles */}
                <div className="bg-[var(--bg-surface,theme(colors.light-surface))] border border-[var(--border-subtle,theme(colors.light-border))] rounded-[12px] divide-y divide-[var(--border-subtle,theme(colors.light-border))] overflow-hidden">
                  {/* Mode Cepat */}
                  <div className="p-4 flex items-center justify-between gap-4">
                    <div className="flex flex-col gap-0.5">
                      <span className="text-[14px] leading-[20px] font-medium text-[var(--text-primary,theme(colors.light-on-surface))]">
                        Mode Cepat (Hanya Suara &amp; Skrip)
                      </span>
                      <span className="text-[12px] leading-[16px] text-[var(--text-secondary,theme(colors.light-on-surface-muted))]">
                        Memfokuskan penilaian pada isi percakapan &amp; skrip (melewati penilaian visual &amp; gestur).
                      </span>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={settings.fastModeAudioOnly}
                      aria-label="Mode Cepat (Hanya Suara & Skrip)"
                      onClick={() =>
                        onUpdateSettings({ fastModeAudioOnly: !settings.fastModeAudioOnly })
                      }
                      className={`relative inline-flex h-6 w-11 shrink-0 rounded-full p-0.5 transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                        settings.fastModeAudioOnly ? "bg-primary" : "bg-slate-300"
                      }`}
                    >
                      <span
                        className={`pointer-events-none inline-block h-5 w-5 rounded-full bg-white shadow-sm transition-transform duration-150 ${
                          settings.fastModeAudioOnly ? "translate-x-5" : "translate-x-0"
                        }`}
                      />
                    </button>
                  </div>

                  {/* Jaga Layar Tetap Menyala */}
                  <div className="p-4 flex items-center justify-between gap-4">
                    <div className="flex flex-col gap-0.5">
                      <span className="text-[14px] leading-[20px] font-medium text-[var(--text-primary,theme(colors.light-on-surface))]">
                        Jaga Layar Tetap Menyala
                      </span>
                      <span className="text-[12px] leading-[16px] text-[var(--text-secondary,theme(colors.light-on-surface-muted))]">
                        Mencegah layar laptop mati otomatis selama video sedang dinilai.
                      </span>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={Boolean(settings.keepScreenAwake)}
                      aria-label="Jaga Layar Tetap Menyala"
                      onClick={() =>
                        onUpdateSettings({ keepScreenAwake: !settings.keepScreenAwake })
                      }
                      className={`relative inline-flex h-6 w-11 shrink-0 rounded-full p-0.5 transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                        settings.keepScreenAwake ? "bg-primary" : "bg-slate-300"
                      }`}
                    >
                      <span
                        className={`pointer-events-none inline-block h-5 w-5 rounded-full bg-white shadow-sm transition-transform duration-150 ${
                          settings.keepScreenAwake ? "translate-x-5" : "translate-x-0"
                        }`}
                      />
                    </button>
                  </div>

                  {/* Catatan Waktu di WhatsApp */}
                  <div className="p-4 flex items-center justify-between gap-4">
                    <div className="flex flex-col gap-0.5">
                      <span className="text-[14px] leading-[20px] font-medium text-[var(--text-primary,theme(colors.light-on-surface))]">
                        Sertakan catatan waktu di pesan WhatsApp
                      </span>
                      <span className="text-[12px] leading-[16px] text-[var(--text-secondary,theme(colors.light-on-surface-muted))]">
                        Menampilkan menit temuan agar staf mudah mengecek ulang video.
                      </span>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={settings.includeTimestampsInWa}
                      aria-label="Sertakan catatan waktu di pesan WhatsApp"
                      onClick={() =>
                        onUpdateSettings({
                          includeTimestampsInWa: !settings.includeTimestampsInWa,
                        })
                      }
                      className={`relative inline-flex h-6 w-11 shrink-0 rounded-full p-0.5 transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                        settings.includeTimestampsInWa ? "bg-primary" : "bg-slate-300"
                      }`}
                    >
                      <span
                        className={`pointer-events-none inline-block h-5 w-5 rounded-full bg-white shadow-sm transition-transform duration-150 ${
                          settings.includeTimestampsInWa ? "translate-x-5" : "translate-x-0"
                        }`}
                      />
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* 2. SKRIP AKTIF */}
            {category === "skrip" && !isMobileMenu &&
              (previewScript ? (
                <div className="flex flex-col gap-3">
                  <div className="flex items-center justify-between gap-3">
                    <button
                      type="button"
                      onClick={() => setPreviewScript(null)}
                      className="inline-flex items-center gap-1.5 text-[13px] font-medium text-primary hover:underline"
                    >
                      <ArrowLeft className="w-4 h-4" />
                      <span>Kembali ke daftar file</span>
                    </button>
                    <span className="text-[12px] text-[var(--text-secondary,theme(colors.light-on-surface-muted))] tabular-nums">
                      {previewScript.sizeLabel}
                    </span>
                  </div>
                  <div className="bg-[var(--bg-surface-muted,theme(colors.light-surface-subtle))] border border-[var(--border-subtle,theme(colors.light-border))] rounded-[12px] p-4">
                    <h3 className="font-title text-[15px] font-semibold text-[var(--text-primary,theme(colors.light-on-surface))] mb-2 break-words">
                      {previewScript.name}
                    </h3>
                    <pre className="whitespace-pre-wrap break-words font-body text-[13px] leading-[21px] text-[var(--text-secondary,theme(colors.light-on-surface-muted))] max-h-[340px] overflow-y-auto">
                      {previewScript.content}
                    </pre>
                  </div>
                </div>
              ) : (
                <div className="flex flex-col gap-4">
                  <p className="text-[13.5px] leading-[21px] text-[var(--text-secondary,theme(colors.light-on-surface-muted))] text-pretty">
                    Masukkan semua panduan atau skrip roleplay sekaligus di sini. Sistem akan
                    otomatis membaca dan menyesuaikannya dengan isi video.
                  </p>

                  {/* Single Unified Drag-and-Drop Zone */}
                  <input
                    ref={fileInputRef}
                    type="file"
                    multiple
                    accept=".pdf,.docx,.xlsx,.xls,.csv,.txt,.md"
                    className="hidden"
                    onChange={(e) => {
                      if (e.target.files?.length) {
                        void processFiles(e.target.files);
                        e.target.value = "";
                      }
                    }}
                  />
                  <button
                    type="button"
                    disabled={uploading}
                    onClick={() => fileInputRef.current?.click()}
                    onDragOver={(e) => {
                      e.preventDefault();
                      setDragging(true);
                    }}
                    onDragLeave={() => setDragging(false)}
                    onDrop={handleDrop}
                    className={`w-full min-h-[140px] rounded-[12px] border-[1.5px] border-dashed px-6 py-4 flex flex-col items-center justify-center gap-2 text-center transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                      dragging
                        ? "bg-primary-tint border-primary"
                        : "bg-[var(--bg-surface-muted,theme(colors.light-surface-subtle))] border-[var(--border-subtle,theme(colors.light-border-strong))] hover:bg-primary-tint/50 hover:border-primary"
                    } ${uploading ? "opacity-75 cursor-wait" : ""}`}
                  >
                    <span className="w-10 h-10 rounded-full bg-primary-tint text-primary flex items-center justify-center">
                      {uploading ? (
                        <Loader2 className="w-5 h-5 animate-spin" aria-hidden="true" />
                      ) : (
                        <CloudUpload className="w-5 h-5" aria-hidden="true" />
                      )}
                    </span>
                    <div className="flex flex-col gap-0.5">
                      <span className="font-title text-[14.5px] leading-[21px] font-semibold text-[var(--text-primary,theme(colors.light-on-surface))]">
                        {uploading
                          ? "Membaca isi file skrip..."
                          : "Tarik & letakkan file skrip ke sini"}
                      </span>
                      <span className="text-[13.5px] leading-[20px] text-[var(--text-secondary,theme(colors.light-on-surface-muted))]">
                        atau <span className="text-primary font-medium">klik untuk memilih</span> dari komputer
                      </span>
                      <span className="text-[12px] leading-[16px] text-[var(--text-secondary,theme(colors.light-on-surface-muted))]">
                        Mendukung .pdf, .docx, .xlsx, .xls, .csv, .txt, atau .md — bisa unggah banyak sekaligus
                      </span>
                    </div>
                  </button>

                  {duplicateNotice && (
                    <div
                      role="status"
                      className="px-3 py-2 rounded-[10px] bg-warning-tint border border-warning/20 text-on-warning-tint text-[13px] leading-[18px]"
                    >
                      {duplicateNotice}
                    </div>
                  )}

                  {uploadError && (
                    <div
                      role="alert"
                      className="px-3 py-2 rounded-[10px] bg-danger-tint border border-danger/20 text-on-danger-tint text-[13px] leading-[18px]"
                    >
                      {uploadError}
                    </div>
                  )}

                  {/* Active Files List */}
                  <div className="flex flex-col gap-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="font-title text-[14.5px] leading-[21px] font-semibold text-[var(--text-primary,theme(colors.light-on-surface))] tabular-nums">
                        File Aktif ({activeScriptCount})
                      </h3>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          disabled={scripts.length === 0 || backupBusy}
                          onClick={handleExportScriptPack}
                          className="btn-tactile inline-flex items-center gap-1 px-2.5 py-1 rounded-[8px] bg-[var(--bg-surface,theme(colors.light-surface))] text-[var(--text-primary,theme(colors.light-on-surface))] border border-[var(--border-subtle,theme(colors.light-border))] text-[12px] leading-[16px] font-medium hover:bg-[var(--bg-surface-muted,theme(colors.light-surface-subtle))] transition-colors whitespace-nowrap disabled:opacity-50 disabled:cursor-not-allowed"
                        >
                          <Download className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Ekspor Paket</span>
                        </button>
                        <button
                          type="button"
                          disabled={backupBusy}
                          onClick={() => scriptPackInputRef.current?.click()}
                          className="btn-tactile inline-flex items-center gap-1 px-2.5 py-1 rounded-[8px] bg-[var(--bg-surface,theme(colors.light-surface))] text-primary border border-primary/30 text-[12px] leading-[16px] font-medium hover:bg-primary-tint/50 transition-colors whitespace-nowrap disabled:opacity-50 disabled:cursor-not-allowed"
                        >
                          <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Impor Paket</span>
                        </button>
                        {scripts.length > 0 && (
                          <div className="flex items-center gap-2 pl-1">
                            {confirmClearScripts ? (
                              <>
                                <button
                                  type="button"
                                  onClick={() => setConfirmClearScripts(false)}
                                  className="text-[12px] font-medium text-[var(--text-secondary,theme(colors.light-on-surface-muted))] hover:text-[var(--text-primary,theme(colors.light-on-surface))]"
                                >
                                  Batal
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    onClearAllScripts();
                                    setConfirmClearScripts(false);
                                  }}
                                  className="text-[12px] font-semibold text-danger hover:underline"
                                >
                                  Yakin Hapus?
                                </button>
                              </>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmClearScripts(true)}
                                className="text-[12px] leading-[16px] font-medium text-[var(--text-secondary,theme(colors.light-on-surface-muted))] hover:text-danger transition-colors"
                              >
                                Hapus Semua
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    </div>

                    {scriptPackNotice && (
                      <div
                        role="status"
                        className="px-3 py-2 rounded-[10px] bg-primary-tint border border-primary/20 text-on-primary-tint text-[13px] leading-[18px]"
                      >
                        {scriptPackNotice}
                      </div>
                    )}

                    {scriptPackError && (
                      <div
                        role="alert"
                        className="px-3 py-2 rounded-[10px] bg-danger-tint border border-danger/20 text-on-danger-tint text-[13px] leading-[18px]"
                      >
                        {scriptPackError}
                      </div>
                    )}

                    {scripts.length === 0 ? (
                      <div className="border border-[var(--border-subtle,theme(colors.light-border))] rounded-[12px] bg-[var(--bg-surface-muted,theme(colors.light-surface-subtle))] px-4 py-6 text-center text-[13px] text-[var(--text-secondary,theme(colors.light-on-surface-muted))]">
                        Belum ada file skrip. Unggah panduan roleplay BRI untuk evaluasi lebih akurat.
                      </div>
                    ) : (
                      <ul className="border border-[var(--border-subtle,theme(colors.light-border))] rounded-[12px] divide-y divide-[var(--border-subtle,theme(colors.light-border))] bg-[var(--bg-surface,theme(colors.light-surface))] overflow-hidden">
                        {scripts.map((file) => (
                          <li
                            key={file.id}
                            className="px-4 py-3 flex items-center justify-between gap-3 hover:bg-[var(--bg-surface-muted,theme(colors.light-surface-subtle))]/60 transition-colors duration-150"
                          >
                            <div className="flex items-center gap-3 min-w-0">
                              <FileText
                                className={`w-[18px] h-[18px] shrink-0 ${
                                  file.active ? "text-primary" : "text-[var(--text-secondary,theme(colors.light-on-surface-muted))]"
                                }`}
                                aria-hidden="true"
                              />
                              <div className="flex items-center gap-2 min-w-0">
                                <span
                                  className={`text-[14px] leading-[20px] font-medium truncate ${
                                    file.active
                                      ? "text-[var(--text-primary,theme(colors.light-on-surface))]"
                                      : "text-[var(--text-secondary,theme(colors.light-on-surface-muted))] line-through"
                                  }`}
                                >
                                  {file.name}
                                </span>
                                <span className="text-[12px] leading-[16px] text-[var(--text-secondary,theme(colors.light-on-surface-muted))] shrink-0 tabular-nums">
                                  {file.sizeLabel}
                                </span>
                              </div>
                            </div>

                            <div className="flex items-center gap-3 shrink-0">
                              <button
                                type="button"
                                onClick={() => onToggleScriptActive(file.id)}
                                title={file.active ? "Klik untuk nonaktifkan" : "Klik untuk aktifkan"}
                                className={`inline-flex items-center gap-1.5 text-[12px] leading-[16px] font-medium transition-colors whitespace-nowrap ${
                                  file.active
                                    ? "text-on-whatsapp-tint"
                                    : "text-[var(--text-secondary,theme(colors.light-on-surface-muted))]"
                                }`}
                              >
                                <span
                                  className={`w-2 h-2 rounded-full ${
                                    file.active ? "bg-whatsapp" : "bg-slate-300"
                                  }`}
                                  aria-hidden="true"
                                />
                                <span>{file.active ? "Aktif" : "Nonaktif"}</span>
                              </button>

                              <div className="flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => setPreviewScript(file)}
                                  aria-label={`Lihat ${file.name}`}
                                  title="Lihat"
                                  className="inline-flex items-center justify-center w-8 h-8 rounded-[10px] text-[var(--text-secondary,theme(colors.light-on-surface-muted))] hover:bg-[var(--bg-surface-muted,theme(colors.light-background))] hover:text-[var(--text-primary,theme(colors.light-on-surface))] transition-colors"
                                >
                                  <Eye className="w-[18px] h-[18px]" aria-hidden="true" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => onDeleteScript(file.id)}
                                  aria-label={`Hapus ${file.name}`}
                                  title="Hapus"
                                  className="inline-flex items-center justify-center w-8 h-8 rounded-[10px] text-[var(--text-secondary,theme(colors.light-on-surface-muted))] hover:bg-danger-tint hover:text-danger transition-colors"
                                >
                                  <Trash2 className="w-[18px] h-[18px]" aria-hidden="true" />
                                </button>
                              </div>
                            </div>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>
              ))}

            {/* 3. KUNCI & KONEKSI */}
            {category === "kunci" && !isMobileMenu && (
              <div className="flex flex-col gap-6">
                {/* Status Semua Kunci */}
                <div className="flex flex-col gap-2">
                  <div className="flex items-center justify-between gap-3">
                    <span className="font-title text-[14.5px] leading-[21px] font-semibold text-[var(--text-primary,theme(colors.light-on-surface))]">
                      Status Semua Kunci
                    </span>
                    <span
                      role="status"
                      className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[12px] leading-[14px] font-semibold tabular-nums ${
                        keyTestResults.length === 0
                          ? "bg-[var(--bg-surface-muted,theme(colors.light-surface-subtle))] text-[var(--text-secondary,theme(colors.light-on-surface-muted))]"
                          : activeKeyTestCount === keyTestResults.length
                            ? "bg-whatsapp-tint text-on-whatsapp-tint"
                            : activeKeyTestCount > 0
                              ? "bg-warning-tint text-on-warning-tint"
                              : "bg-danger-tint text-on-danger-tint"
                      }`}
                    >
                      <span
                        className={`w-1.5 h-1.5 rounded-full ${
                          keyTestResults.length === 0
                            ? "bg-slate-400"
                            : activeKeyTestCount === keyTestResults.length
                              ? "bg-whatsapp"
                              : activeKeyTestCount > 0
                                ? "bg-warning"
                                : "bg-danger"
                        }`}
                        aria-hidden="true"
                      />
                      <span>
                        {keyTestResults.length === 0
                          ? "Belum Dites"
                          : `${activeKeyTestCount}/${keyTestResults.length} Aktif`}
                      </span>
                    </span>
                  </div>

                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-3 rounded-[12px] bg-[var(--bg-surface-muted,theme(colors.light-surface-subtle))] border border-[var(--border-subtle,theme(colors.light-border))]">
                    <p className="text-[13px] leading-[19px] text-[var(--text-secondary,theme(colors.light-on-surface-muted))] min-w-0">
                      Tes semua kunci Gemini, OpenRouter, dan FreeAI sekaligus.
                    </p>
                    <button
                      type="button"
                      disabled={testingKeys || totalSavedKeys === 0}
                      onClick={() => void handleTestAllKeys()}
                      className="btn-tactile inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-[10px] bg-[var(--bg-surface,theme(colors.light-surface))] text-[var(--text-primary,theme(colors.light-on-surface))] border border-[var(--border-subtle,theme(colors.light-border))] text-[13px] font-medium hover:opacity-90 transition-colors shrink-0 whitespace-nowrap disabled:opacity-60 disabled:cursor-not-allowed max-sm:w-full max-sm:min-h-[44px]"
                    >
                      <RefreshCw
                        className={`w-3.5 h-3.5 ${testingKeys ? "animate-spin" : ""}`}
                        aria-hidden="true"
                      />
                      <span>{testingKeys ? "Mengecek..." : "Cek Semua Kunci"}</span>
                    </button>
                  </div>

                  {keyTestResults.length > 0 && (
                    <ul className="border border-[var(--border-subtle,theme(colors.light-border))] rounded-[12px] divide-y divide-[var(--border-subtle,theme(colors.light-border))] bg-[var(--bg-surface,theme(colors.light-surface))] overflow-hidden">
                      {keyTestResults.map((item) => {
                        const providerLabel =
                          item.provider === "gemini"
                            ? "Gemini"
                            : item.provider === "openrouter"
                              ? "OpenRouter"
                              : "FreeAI";
                        const pillClass =
                          item.status === "active"
                            ? "bg-whatsapp-tint text-on-whatsapp-tint"
                            : item.status === "rate_limited"
                              ? "bg-warning-tint text-on-warning-tint"
                              : item.status === "invalid"
                                ? "bg-danger-tint text-on-danger-tint"
                                : "bg-[var(--bg-surface-muted,theme(colors.light-surface-subtle))] text-[var(--text-secondary,theme(colors.light-on-surface-muted))]";
                        return (
                          <li
                            key={`${item.provider}-${item.key}`}
                            className="px-3.5 py-2 flex items-center justify-between gap-2 text-[12px] leading-[16px]"
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <span className="font-medium text-[var(--text-primary,theme(colors.light-on-surface))] shrink-0">
                                {providerLabel}
                              </span>
                              <span className="font-mono tabular-nums text-[var(--text-secondary,theme(colors.light-on-surface-muted))] truncate">
                                {item.masked}
                              </span>
                            </div>
                            <span
                              className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] leading-[14px] font-semibold shrink-0 whitespace-nowrap ${pillClass}`}
                            >
                              {item.label}
                            </span>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>

                {/* Kunci Gemini */}
                <div className="flex flex-col gap-2">
                  <div className="flex items-center justify-between gap-3">
                    <label
                      htmlFor="gemini-api-key"
                      className="font-title text-[14.5px] leading-[21px] font-semibold text-[var(--text-primary,theme(colors.light-on-surface))]"
                    >
                      Kunci Gemini
                    </label>
                    <span
                      role="status"
                      className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[12px] leading-[14px] font-semibold tabular-nums ${
                        geminiKeys.length > 0
                          ? "bg-whatsapp-tint text-on-whatsapp-tint"
                          : "bg-warning-tint text-on-warning-tint"
                      }`}
                    >
                      <span
                        className={`w-1.5 h-1.5 rounded-full ${
                          geminiKeys.length > 0 ? "bg-whatsapp" : "bg-warning"
                        }`}
                        aria-hidden="true"
                      />
                      <span>
                        {geminiKeys.length > 0
                          ? `${geminiKeys.length} Kunci Aktif`
                          : "Belum Diisi"}
                      </span>
                    </span>
                  </div>

                  {geminiKeys.length > 0 && (
                    <ul className="flex flex-col gap-1.5">
                      {geminiKeys.map((key) => (
                        <li
                          key={key}
                          className="flex items-center justify-between gap-2 pl-3 pr-1.5 py-1.5 rounded-[8px] bg-[var(--bg-surface-muted,theme(colors.light-surface-subtle))] border border-[var(--border-subtle,theme(colors.light-border))] text-[12px] leading-[16px] text-[var(--text-primary,theme(colors.light-on-surface))]"
                        >
                          <span className="font-mono tabular-nums truncate">
                            {maskApiKey(key)}
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              saveGeminiKeys(geminiKeys.filter((k) => k !== key));
                              setGeminiNotice(null);
                            }}
                            aria-label={`Hapus kunci ${maskApiKey(key)}`}
                            title="Hapus kunci"
                            className="inline-flex items-center justify-center w-7 h-7 rounded-[6px] text-[var(--text-secondary,theme(colors.light-on-surface-muted))] hover:bg-danger-tint hover:text-danger transition-colors shrink-0"
                          >
                            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}

                  <div className="flex items-center gap-2 max-sm:flex-col max-sm:items-stretch">
                    <div className="relative flex-1 min-w-0">
                      <textarea
                        id="gemini-api-key"
                        rows={2}
                        value={geminiDraft}
                        onChange={(e) => {
                          setGeminiDraft(e.target.value);
                          if (geminiNotice) setGeminiNotice(null);
                        }}
                        onPaste={(e) => {
                          const pasted = e.clipboardData.getData("text");
                          if (/[\s,;]/.test(pasted.trim())) {
                            e.preventDefault();
                            handleAddGeminiKeys(pasted);
                          }
                        }}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" && !e.shiftKey) {
                            e.preventDefault();
                            handleAddGeminiKeys(e.currentTarget.value);
                          }
                        }}
                        placeholder="Tempel satu atau banyak kunci (baris baru, koma, titik koma, atau spasi)"
                        autoComplete="off"
                        spellCheck={false}
                        style={
                          showGeminiKey
                            ? undefined
                            : ({ WebkitTextSecurity: "disc" } as React.CSSProperties)
                        }
                        className="w-full px-3.5 py-2 pr-10 rounded-[10px] bg-[var(--bg-surface,theme(colors.light-surface))] border border-[var(--border-subtle,theme(colors.light-border))] text-[14px] leading-[20px] text-[var(--text-primary,theme(colors.light-on-surface))] placeholder:text-[var(--text-secondary,theme(colors.light-on-surface-muted))] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary resize-none"
                      />
                      <button
                        type="button"
                        onClick={() => setShowGeminiKey((v) => !v)}
                        aria-label={showGeminiKey ? "Sembunyikan kunci" : "Tampilkan kunci"}
                        aria-pressed={showGeminiKey}
                        title={showGeminiKey ? "Sembunyikan kunci" : "Tampilkan kunci"}
                        className="absolute right-1 top-1.5 inline-flex items-center justify-center w-8 h-8 rounded-[8px] text-[var(--text-secondary,theme(colors.light-on-surface-muted))] hover:bg-[var(--bg-surface-muted,theme(colors.light-surface-subtle))] hover:text-[var(--text-primary,theme(colors.light-on-surface))] transition-colors"
                      >
                        {showGeminiKey ? (
                          <EyeOff className="w-[18px] h-[18px]" aria-hidden="true" />
                        ) : (
                          <Eye className="w-[18px] h-[18px]" aria-hidden="true" />
                        )}
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleAddGeminiKeys()}
                      className="btn-tactile px-4 py-2 rounded-[10px] bg-primary text-on-primary text-[14px] leading-[20px] font-medium hover:opacity-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary shrink-0 max-sm:w-full max-sm:min-h-[44px]"
                    >
                      Tambah
                    </button>
                  </div>

                  {geminiNotice && (
                    <p role="status" className="text-[12px] leading-[16px] text-primary font-medium">
                      {geminiNotice}
                    </p>
                  )}

                  <p className="text-[12px] leading-[16px] text-[var(--text-secondary,theme(colors.light-on-surface-muted))]">
                    Jika satu kunci penuh, sistem otomatis pindah ke kunci berikutnya. Bisa tempel banyak kunci sekaligus (dipisah baris baru, koma, titik koma, atau spasi). Kunci hanya disimpan di browser komputer ini.
                  </p>
                  <p className="text-[12px] leading-[16px]">
                    <a
                      href="https://aistudio.google.com/apikey"
                      target="_blank"
                      rel="noreferrer"
                      className="text-primary font-medium hover:underline"
                    >
                      Cara buat kunci gratis
                    </a>
                  </p>
                </div>

                {/* Kunci OpenRouter */}
                <div className="flex flex-col gap-2">
                  <div className="flex items-center justify-between gap-3">
                    <label
                      htmlFor="openrouter-api-key"
                      className="font-title text-[14.5px] leading-[21px] font-semibold text-[var(--text-primary,theme(colors.light-on-surface))]"
                    >
                      Kunci OpenRouter (Opsional — untuk Chat)
                    </label>
                    <span
                      role="status"
                      className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[12px] leading-[14px] font-semibold tabular-nums ${
                        openRouterKeys.length > 0
                          ? "bg-whatsapp-tint text-on-whatsapp-tint"
                          : "bg-[var(--bg-surface-muted,theme(colors.light-surface-subtle))] text-[var(--text-secondary,theme(colors.light-on-surface-muted))]"
                      }`}
                    >
                      <span
                        className={`w-1.5 h-1.5 rounded-full ${
                          openRouterKeys.length > 0 ? "bg-whatsapp" : "bg-slate-400"
                        }`}
                        aria-hidden="true"
                      />
                      <span>
                        {openRouterKeys.length > 0
                          ? `${openRouterKeys.length} Kunci Aktif`
                          : "Belum Diisi"}
                      </span>
                    </span>
                  </div>

                  {openRouterKeys.length > 0 && (
                    <ul className="flex flex-col gap-1.5">
                      {openRouterKeys.map((key) => (
                        <li
                          key={key}
                          className="flex items-center justify-between gap-2 pl-3 pr-1.5 py-1.5 rounded-[8px] bg-[var(--bg-surface-muted,theme(colors.light-surface-subtle))] border border-[var(--border-subtle,theme(colors.light-border))] text-[12px] leading-[16px] text-[var(--text-primary,theme(colors.light-on-surface))]"
                        >
                          <span className="font-mono tabular-nums truncate">
                            {maskApiKey(key)}
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              saveOpenRouterKeys(
                                openRouterKeys.filter((k) => k !== key)
                              );
                              setOpenRouterNotice(null);
                            }}
                            aria-label={`Hapus kunci ${maskApiKey(key)}`}
                            title="Hapus kunci"
                            className="inline-flex items-center justify-center w-7 h-7 rounded-[6px] text-[var(--text-secondary,theme(colors.light-on-surface-muted))] hover:bg-danger-tint hover:text-danger transition-colors shrink-0"
                          >
                            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}

                  <div className="flex items-center gap-2 max-sm:flex-col max-sm:items-stretch">
                    <div className="relative flex-1 min-w-0">
                      <textarea
                        id="openrouter-api-key"
                        rows={2}
                        value={openRouterDraft}
                        onChange={(e) => {
                          setOpenRouterDraft(e.target.value);
                          if (openRouterNotice) setOpenRouterNotice(null);
                        }}
                        onPaste={(e) => {
                          const pasted = e.clipboardData.getData("text");
                          if (/[\s,;]/.test(pasted.trim())) {
                            e.preventDefault();
                            handleAddOpenRouterKeys(pasted);
                          }
                        }}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" && !e.shiftKey) {
                            e.preventDefault();
                            handleAddOpenRouterKeys(e.currentTarget.value);
                          }
                        }}
                        placeholder="Tempel satu atau banyak kunci (baris baru, koma, titik koma, atau spasi)"
                        autoComplete="off"
                        spellCheck={false}
                        style={
                          showOpenRouterKey
                            ? undefined
                            : ({ WebkitTextSecurity: "disc" } as React.CSSProperties)
                        }
                        className="w-full px-3.5 py-2 pr-10 rounded-[10px] bg-[var(--bg-surface,theme(colors.light-surface))] border border-[var(--border-subtle,theme(colors.light-border))] text-[14px] leading-[20px] text-[var(--text-primary,theme(colors.light-on-surface))] placeholder:text-[var(--text-secondary,theme(colors.light-on-surface-muted))] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary resize-none"
                      />
                      <button
                        type="button"
                        onClick={() => setShowOpenRouterKey((v) => !v)}
                        aria-label={showOpenRouterKey ? "Sembunyikan kunci" : "Tampilkan kunci"}
                        aria-pressed={showOpenRouterKey}
                        title={showOpenRouterKey ? "Sembunyikan kunci" : "Tampilkan kunci"}
                        className="absolute right-1 top-1.5 inline-flex items-center justify-center w-8 h-8 rounded-[8px] text-[var(--text-secondary,theme(colors.light-on-surface-muted))] hover:bg-[var(--bg-surface-muted,theme(colors.light-surface-subtle))] hover:text-[var(--text-primary,theme(colors.light-on-surface))] transition-colors"
                      >
                        {showOpenRouterKey ? (
                          <EyeOff className="w-[18px] h-[18px]" aria-hidden="true" />
                        ) : (
                          <Eye className="w-[18px] h-[18px]" aria-hidden="true" />
                        )}
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleAddOpenRouterKeys()}
                      className="btn-tactile px-4 py-2 rounded-[10px] bg-primary text-on-primary text-[14px] leading-[20px] font-medium hover:opacity-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary shrink-0 max-sm:w-full max-sm:min-h-[44px]"
                    >
                      Tambah
                    </button>
                  </div>

                  {openRouterNotice && (
                    <p role="status" className="text-[12px] leading-[16px] text-primary font-medium">
                      {openRouterNotice}
                    </p>
                  )}

                  <p className="text-[12px] leading-[16px] text-[var(--text-secondary,theme(colors.light-on-surface-muted))]">
                    Dipakai untuk tanya-jawab cepat. Jika satu kunci penuh, sistem otomatis pindah ke kunci berikutnya. Jika kosong, chat otomatis memakai Gemini.
                  </p>
                  <p className="text-[12px] leading-[16px]">
                    <a
                      href="https://openrouter.ai/keys"
                      target="_blank"
                      rel="noreferrer"
                      className="text-primary font-medium hover:underline"
                    >
                      Buat kunci gratis
                    </a>
                  </p>
                </div>

                {/* Kunci FreeAI */}
                <div className="flex flex-col gap-2">
                  <div className="flex items-center justify-between gap-3">
                    <label
                      htmlFor="freeai-api-key"
                      className="font-title text-[14.5px] leading-[21px] font-semibold text-[var(--text-primary,theme(colors.light-on-surface))]"
                    >
                      Kunci FreeAI (Opsional — Cadangan Chat)
                    </label>
                    <span
                      role="status"
                      className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[12px] leading-[14px] font-semibold tabular-nums ${
                        freeAiKeys.length > 0
                          ? "bg-whatsapp-tint text-on-whatsapp-tint"
                          : "bg-[var(--bg-surface-muted,theme(colors.light-surface-subtle))] text-[var(--text-secondary,theme(colors.light-on-surface-muted))]"
                      }`}
                    >
                      <span
                        className={`w-1.5 h-1.5 rounded-full ${
                          freeAiKeys.length > 0 ? "bg-whatsapp" : "bg-slate-400"
                        }`}
                        aria-hidden="true"
                      />
                      <span>
                        {freeAiKeys.length > 0
                          ? `${freeAiKeys.length} Kunci Aktif`
                          : "Opsional"}
                      </span>
                    </span>
                  </div>

                  {freeAiKeys.length > 0 && (
                    <ul className="flex flex-col gap-1.5">
                      {freeAiKeys.map((key) => (
                        <li
                          key={key}
                          className="flex items-center justify-between gap-2 pl-3 pr-1.5 py-1.5 rounded-[8px] bg-[var(--bg-surface-muted,theme(colors.light-surface-subtle))] border border-[var(--border-subtle,theme(colors.light-border))] text-[12px] leading-[16px] text-[var(--text-primary,theme(colors.light-on-surface))]"
                        >
                          <span className="font-mono tabular-nums truncate">
                            {maskApiKey(key)}
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              saveFreeAiKeys(freeAiKeys.filter((k) => k !== key));
                              setFreeAiNotice(null);
                            }}
                            aria-label={`Hapus kunci ${maskApiKey(key)}`}
                            title="Hapus kunci"
                            className="inline-flex items-center justify-center w-7 h-7 rounded-[6px] text-[var(--text-secondary,theme(colors.light-on-surface-muted))] hover:bg-danger-tint hover:text-danger transition-colors shrink-0"
                          >
                            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}

                  <div className="flex items-center gap-2 max-sm:flex-col max-sm:items-stretch">
                    <div className="relative flex-1 min-w-0">
                      <textarea
                        id="freeai-api-key"
                        rows={2}
                        value={freeAiDraft}
                        onChange={(e) => {
                          setFreeAiDraft(e.target.value);
                          if (freeAiNotice) setFreeAiNotice(null);
                        }}
                        onPaste={(e) => {
                          const pasted = e.clipboardData.getData("text");
                          if (/[\s,;]/.test(pasted.trim())) {
                            e.preventDefault();
                            handleAddFreeAiKeys(pasted);
                          }
                        }}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" && !e.shiftKey) {
                            e.preventDefault();
                            handleAddFreeAiKeys(e.currentTarget.value);
                          }
                        }}
                        placeholder="Tempel satu atau banyak kunci (baris baru, koma, titik koma, atau spasi)"
                        autoComplete="off"
                        spellCheck={false}
                        style={
                          showFreeAiKey
                            ? undefined
                            : ({ WebkitTextSecurity: "disc" } as React.CSSProperties)
                        }
                        className="w-full px-3.5 py-2 pr-10 rounded-[10px] bg-[var(--bg-surface,theme(colors.light-surface))] border border-[var(--border-subtle,theme(colors.light-border))] text-[14px] leading-[20px] text-[var(--text-primary,theme(colors.light-on-surface))] placeholder:text-[var(--text-secondary,theme(colors.light-on-surface-muted))] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary resize-none"
                      />
                      <button
                        type="button"
                        onClick={() => setShowFreeAiKey((v) => !v)}
                        aria-label={showFreeAiKey ? "Sembunyikan kunci" : "Tampilkan kunci"}
                        aria-pressed={showFreeAiKey}
                        title={showFreeAiKey ? "Sembunyikan kunci" : "Tampilkan kunci"}
                        className="absolute right-1 top-1.5 inline-flex items-center justify-center w-8 h-8 rounded-[8px] text-[var(--text-secondary,theme(colors.light-on-surface-muted))] hover:bg-[var(--bg-surface-muted,theme(colors.light-surface-subtle))] hover:text-[var(--text-primary,theme(colors.light-on-surface))] transition-colors"
                      >
                        {showFreeAiKey ? (
                          <EyeOff className="w-[18px] h-[18px]" aria-hidden="true" />
                        ) : (
                          <Eye className="w-[18px] h-[18px]" aria-hidden="true" />
                        )}
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleAddFreeAiKeys()}
                      className="btn-tactile px-4 py-2 rounded-[10px] bg-primary text-on-primary text-[14px] leading-[20px] font-medium hover:opacity-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary shrink-0 max-sm:w-full max-sm:min-h-[44px]"
                    >
                      Tambah
                    </button>
                  </div>

                  {freeAiNotice && (
                    <p role="status" className="text-[12px] leading-[16px] text-primary font-medium">
                      {freeAiNotice}
                    </p>
                  )}

                  <div className="pt-3 border-t border-[var(--border-subtle,theme(colors.light-border))] flex items-center justify-between gap-4">
                    <div className="flex flex-col gap-0.5">
                      <span className="text-[14px] leading-[20px] font-medium text-[var(--text-primary,theme(colors.light-on-surface))]">
                        Izinkan Cadangan FreeAI
                      </span>
                      <span className="text-[12px] leading-[16px] text-[var(--text-secondary,theme(colors.light-on-surface-muted))]">
                        Mati secara bawaan. Jika diaktifkan, teks pertanyaan lanjutan dapat dikirim ke layanan gratis FreeAI yang mungkin menyimpan atau memakai ulang data.
                      </span>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={Boolean(settings.enableFreeAiFollowUp)}
                      aria-label="Izinkan Cadangan FreeAI"
                      onClick={() =>
                        onUpdateSettings({
                          enableFreeAiFollowUp: !settings.enableFreeAiFollowUp,
                        })
                      }
                      className={`relative inline-flex h-6 w-11 shrink-0 rounded-full p-0.5 transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                        settings.enableFreeAiFollowUp ? "bg-primary" : "bg-slate-300"
                      }`}
                    >
                      <span
                        className={`pointer-events-none inline-block h-5 w-5 rounded-full bg-white shadow-sm transition-transform duration-150 ${
                          settings.enableFreeAiFollowUp ? "translate-x-5" : "translate-x-0"
                        }`}
                      />
                    </button>
                  </div>

                  <p className="text-[12px] leading-[16px] text-[var(--text-secondary,theme(colors.light-on-surface-muted))]">
                    Hanya dipakai saat sakelar di atas aktif dan OpenRouter penuh atau kosong. Jangan aktifkan untuk percakapan berisi data rahasia nasabah.
                  </p>
                  <p className="text-[12px] leading-[16px]">
                    <a
                      href="https://www.freeai.com/"
                      target="_blank"
                      rel="noreferrer"
                      className="text-primary font-medium hover:underline"
                    >
                      Buat kunci gratis
                    </a>
                  </p>
                </div>
              </div>
            )}

            {/* 4. DATA & RIWAYAT */}
            {category === "data" && !isMobileMenu && (
              <div className="flex flex-col gap-4">
                <div className="bg-[var(--bg-surface-muted,theme(colors.light-surface-subtle))] border border-[var(--border-subtle,theme(colors.light-border))] rounded-[12px] p-4 flex items-center gap-3">
                  <div className="w-9 h-9 rounded-[10px] bg-primary-tint text-primary flex items-center justify-center shrink-0">
                    <Database className="w-[18px] h-[18px]" aria-hidden="true" />
                  </div>
                  <div className="flex flex-col gap-0.5">
                    <span className="text-[14px] leading-[20px] font-semibold text-[var(--text-primary,theme(colors.light-on-surface))] tabular-nums">
                      {historyCount} riwayat evaluasi &bull; {scripts.length} file skrip tersimpan di browser ini
                    </span>
                    <span className="text-[12px] leading-[16px] text-[var(--text-secondary,theme(colors.light-on-surface-muted))]">
                      Riwayat &amp; skrip disimpan lokal di browser perangkat ini. Video/audio yang dinilai dikirim ke Gemini. Pertanyaan lanjutan hanya dikirim ke FreeAI bila kamu mengaktifkannya sendiri di Kunci &amp; Koneksi.
                    </span>
                  </div>
                </div>

                <div className="bg-[var(--bg-surface,theme(colors.light-surface))] border border-[var(--border-subtle,theme(colors.light-border))] rounded-[12px] divide-y divide-[var(--border-subtle,theme(colors.light-border))] overflow-hidden">
                  {/* Samarkan Angka Penting */}
                  <div className="p-4 flex items-center justify-between gap-4">
                    <div className="flex flex-col gap-0.5">
                      <span className="text-[14px] leading-[20px] font-medium text-[var(--text-primary,theme(colors.light-on-surface))]">
                        Samarkan Angka Penting
                      </span>
                      <span className="text-[12px] leading-[16px] text-[var(--text-secondary,theme(colors.light-on-surface-muted))]">
                        Otomatis menyamarkan nomor panjang (8 digit ke atas seperti nomor rekening, NIK, atau nomor HP) menjadi [DISAMARKAN] sebelum pertanyaan lanjutan dikirim ke OpenRouter atau FreeAI.
                      </span>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={settings.redactSensitiveNumbers !== false}
                      aria-label="Samarkan Angka Penting"
                      onClick={() =>
                        onUpdateSettings({
                          redactSensitiveNumbers:
                            settings.redactSensitiveNumbers === false ? true : false,
                        })
                      }
                      className={`relative inline-flex h-6 w-11 shrink-0 rounded-full p-0.5 transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                        settings.redactSensitiveNumbers !== false
                          ? "bg-primary"
                          : "bg-slate-300"
                      }`}
                    >
                      <span
                        className={`pointer-events-none inline-block h-5 w-5 rounded-full bg-white shadow-sm transition-transform duration-150 ${
                          settings.redactSensitiveNumbers !== false
                            ? "translate-x-5"
                            : "translate-x-0"
                        }`}
                      />
                    </button>
                  </div>

                  {/* Paket Skrip (Tanpa Kunci) */}
                  <div className="p-4 flex flex-col gap-2.5">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="flex flex-col gap-0.5">
                        <span className="text-[14px] leading-[20px] font-medium text-[var(--text-primary,theme(colors.light-on-surface))]">
                          Paket Skrip (Tanpa Kunci)
                        </span>
                        <span className="text-[12px] leading-[16px] text-[var(--text-secondary,theme(colors.light-on-surface-muted))]">
                          Simpan atau bagikan daftar skrip saja sebagai file .json tanpa menyertakan kunci akses apa pun.
                        </span>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          disabled={scripts.length === 0 || backupBusy}
                          onClick={handleExportScriptPack}
                          className="btn-tactile inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[10px] bg-[var(--bg-surface,theme(colors.light-surface))] text-[var(--text-primary,theme(colors.light-on-surface))] border border-[var(--border-subtle,theme(colors.light-border))] text-[12.5px] leading-[18px] font-medium hover:bg-[var(--bg-surface-muted,theme(colors.light-surface-subtle))] transition-colors whitespace-nowrap disabled:opacity-50 disabled:cursor-not-allowed"
                        >
                          <Download className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Ekspor</span>
                        </button>
                        <button
                          type="button"
                          disabled={backupBusy}
                          onClick={() => scriptPackInputRef.current?.click()}
                          className="btn-tactile inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[10px] bg-primary text-on-primary text-[12.5px] leading-[18px] font-medium hover:opacity-95 transition-colors whitespace-nowrap disabled:opacity-50 disabled:cursor-not-allowed"
                        >
                          <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Impor</span>
                        </button>
                      </div>
                    </div>
                    {scriptPackNotice && (
                      <p role="status" className="text-[12px] leading-[16px] text-primary font-medium">
                        {scriptPackNotice}
                      </p>
                    )}
                    {scriptPackError && (
                      <p role="alert" className="text-[12px] leading-[16px] text-danger font-medium">
                        {scriptPackError}
                      </p>
                    )}
                  </div>

                  {/* Cadangkan & Pulihkan Riwayat */}
                  <div className="p-4 flex flex-col gap-2.5">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="flex flex-col gap-0.5">
                        <span className="text-[14px] leading-[20px] font-medium text-[var(--text-primary,theme(colors.light-on-surface))]">
                          Cadangan &amp; Pulihkan Riwayat
                        </span>
                        <span className="text-[12px] leading-[16px] text-[var(--text-secondary,theme(colors.light-on-surface-muted))]">
                          Simpan seluruh riwayat evaluasi ke file .json atau pulihkan kembali ke browser ini.
                        </span>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          disabled={backupBusy}
                          onClick={() => void handleExportHistoryBackup()}
                          className="btn-tactile inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[10px] bg-[var(--bg-surface,theme(colors.light-surface))] text-[var(--text-primary,theme(colors.light-on-surface))] border border-[var(--border-subtle,theme(colors.light-border))] text-[12.5px] leading-[18px] font-medium hover:bg-[var(--bg-surface-muted,theme(colors.light-surface-subtle))] transition-colors whitespace-nowrap disabled:opacity-50 disabled:cursor-not-allowed"
                        >
                          <Download className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Cadangkan</span>
                        </button>
                        <button
                          type="button"
                          disabled={backupBusy}
                          onClick={() => historyBackupInputRef.current?.click()}
                          className="btn-tactile inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[10px] bg-primary text-on-primary text-[12.5px] leading-[18px] font-medium hover:opacity-95 transition-colors whitespace-nowrap disabled:opacity-50 disabled:cursor-not-allowed"
                        >
                          <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Pulihkan</span>
                        </button>
                      </div>
                    </div>
                    {historyNotice && (
                      <p role="status" className="text-[12px] leading-[16px] text-primary font-medium">
                        {historyNotice}
                      </p>
                    )}
                    {historyError && (
                      <p role="alert" className="text-[12px] leading-[16px] text-danger font-medium">
                        {historyError}
                      </p>
                    )}
                  </div>

                  {/* Hapus Riwayat Chat */}
                  <div className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="flex flex-col gap-0.5">
                      <span className="text-[14px] leading-[20px] font-medium text-[var(--text-primary,theme(colors.light-on-surface))]">
                        Hapus Riwayat Chat
                      </span>
                      <span className="text-[12px] leading-[16px] text-[var(--text-secondary,theme(colors.light-on-surface-muted))]">
                        Menghapus seluruh daftar evaluasi dan tanya-jawab di perangkat ini.
                      </span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {confirmClearHistory ? (
                        <>
                          <button
                            type="button"
                            onClick={() => setConfirmClearHistory(false)}
                            className="px-3 py-1.5 rounded-[10px] bg-[var(--bg-surface,theme(colors.light-surface))] text-[var(--text-secondary,theme(colors.light-on-surface-muted))] border border-[var(--border-subtle,theme(colors.light-border))] text-[12px] font-medium hover:opacity-90"
                          >
                            Batal
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              onClearHistory();
                              setHistoryCount(0);
                              setConfirmClearHistory(false);
                            }}
                            className="px-3 py-1.5 rounded-[10px] bg-danger text-on-danger text-[12px] font-medium hover:opacity-95"
                          >
                            Yakin Hapus
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmClearHistory(true)}
                          className="px-3.5 py-1.5 rounded-[10px] bg-[var(--bg-surface,theme(colors.light-surface))] text-danger border border-[var(--border-subtle,theme(colors.light-border))] text-[12.5px] leading-[18px] font-medium hover:bg-danger-tint hover:border-danger transition-colors whitespace-nowrap"
                        >
                          Hapus Riwayat Chat
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Hapus Semua Skrip */}
                  <div className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="flex flex-col gap-0.5">
                      <span className="text-[14px] leading-[20px] font-medium text-[var(--text-primary,theme(colors.light-on-surface))]">
                        Hapus Semua Skrip
                      </span>
                      <span className="text-[12px] leading-[16px] text-[var(--text-secondary,theme(colors.light-on-surface-muted))]">
                        Menghapus seluruh file panduan dan skrip roleplay yang sudah diunggah.
                      </span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {confirmClearScripts ? (
                        <>
                          <button
                            type="button"
                            onClick={() => setConfirmClearScripts(false)}
                            className="px-3 py-1.5 rounded-[10px] bg-[var(--bg-surface,theme(colors.light-surface))] text-[var(--text-secondary,theme(colors.light-on-surface-muted))] border border-[var(--border-subtle,theme(colors.light-border))] text-[12px] font-medium hover:opacity-90"
                          >
                            Batal
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              onClearAllScripts();
                              setConfirmClearScripts(false);
                            }}
                            className="px-3 py-1.5 rounded-[10px] bg-danger text-on-danger text-[12px] font-medium hover:opacity-95"
                          >
                            Yakin Hapus
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmClearScripts(true)}
                          className="px-3.5 py-1.5 rounded-[10px] bg-[var(--bg-surface,theme(colors.light-surface))] text-danger border border-[var(--border-subtle,theme(colors.light-border))] text-[12.5px] leading-[18px] font-medium hover:bg-danger-tint hover:border-danger transition-colors whitespace-nowrap"
                        >
                          Hapus Semua Skrip
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            )}
            </div>
          </div>
        </div>

        {/* Compact Modal Footer */}
        <footer className="hidden px-5 sm:px-6 py-3 bg-[var(--bg-sidebar,theme(colors.light-surface-subtle))] border-t border-[var(--border-subtle,theme(colors.light-border))] md:flex items-center justify-between gap-3 shrink-0">
          <span className="text-[12px] leading-[16px] text-[var(--text-secondary,theme(colors.light-on-surface-muted))]">
            {category === "skrip"
              ? "Semua file tersimpan otomatis di browser ini."
              : "Pengaturan tersimpan otomatis di browser ini."}
          </span>
          <button
            type="button"
            onClick={() => {
              setPreviewScript(null);
              onClose();
            }}
            className="btn-tactile inline-flex items-center justify-center px-6 py-2 rounded-[10px] bg-primary text-on-primary text-[14px] leading-[20px] font-medium transition-colors duration-150 hover:opacity-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary whitespace-nowrap shrink-0"
          >
            Selesai
          </button>
        </footer>
      </section>
    </div>
  );
};
