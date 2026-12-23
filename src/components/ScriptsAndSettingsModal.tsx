import React, { useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  CloudUpload,
  Eye,
  EyeOff,
  FileText,
  Loader2,
  RefreshCw,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { AppSettings, HealthStatus, ScriptFile } from "../types";
import { formatBytes } from "../utils/formatters";
import { extractScriptText } from "../utils/scriptExtractor";
import {
  normalizeApiKeys,
  testAllApiKeys,
  type KeyTestResult,
} from "../services/geminiClient";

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
  onCheckHealth: () => void;
}

export const ScriptsAndSettingsModal: React.FC<ScriptsAndSettingsModalProps> = ({
  open,
  activeTab,
  scripts,
  settings,
  health,
  checkingHealth,
  onTabChange,
  onClose,
  onAddScripts,
  onToggleScriptActive,
  onDeleteScript,
  onClearAllScripts,
  onUpdateSettings,
  onClearHistory,
  onCheckHealth,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const [dragging, setDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [duplicateNotice, setDuplicateNotice] = useState<string | null>(null);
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

  const saveGeminiKeys = (nextKeys: string[]) => {
    const deduped = splitAndDedupeApiKeys(nextKeys);
    onUpdateSettings({
      geminiApiKeys: deduped,
      geminiApiKey: deduped[0] ?? "",
    });
  };

  const saveOpenRouterKeys = (nextKeys: string[]) => {
    const deduped = splitAndDedupeApiKeys(nextKeys);
    onUpdateSettings({
      openRouterApiKeys: deduped,
      openRouterApiKey: deduped[0] ?? "",
    });
  };

  const saveFreeAiKeys = (nextKeys: string[]) => {
    const deduped = splitAndDedupeApiKeys(nextKeys);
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
      setGeminiDraft("");
      setOpenRouterDraft("");
      setFreeAiDraft("");
      setGeminiNotice(null);
      setOpenRouterNotice(null);
      setFreeAiNotice(null);
    }
  }, [open]);

  useEffect(() => {
    if (open && bodyRef.current) {
      bodyRef.current.scrollTop = 0;
    }
  }, [open, activeTab]);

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

    const duplicateKey = (name: string, size: string) =>
      `${name.trim().toLowerCase()}|${size}`;
    const seenKeys = new Set(
      scripts
        .filter((s) => s.active)
        .map((s) => duplicateKey(s.name, s.sizeLabel)),
    );

    for (const file of files) {
      const key = duplicateKey(file.name, formatBytes(file.size));
      if (seenKeys.has(key)) {
        skippedDuplicates += 1;
        continue;
      }
      seenKeys.add(key);
      try {
        const content = await extractScriptText(file);
        added.push({
          id: `script-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          name: file.name,
          sizeLabel: formatBytes(file.size),
          active: true,
          content,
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
        `${skippedDuplicates} file dilewati karena sudah ada di daftar.`,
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

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="modal-title"
      className="fixed inset-0 z-50 bg-light-on-background/35 backdrop-blur-[2px] flex items-center justify-center p-4 sm:p-6"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          setPreviewScript(null);
          onClose();
        }
      }}
    >
      <section className="w-full max-w-[680px] max-h-[90vh] bg-light-surface border border-light-border rounded-[16px] shadow-[0_20px_50px_rgba(15,23,42,0.18)] overflow-hidden flex flex-col">
        {/* Modal Header */}
        <header className="px-6 pt-6 pb-3 flex items-center justify-between gap-3 shrink-0">
          <h1
            id="modal-title"
            className="font-title text-[16px] leading-[24px] font-semibold tracking-[-0.15px] text-light-on-surface"
          >
            Skrip &amp; Pengaturan
          </h1>
          <button
            type="button"
            onClick={() => {
              setPreviewScript(null);
              onClose();
            }}
            aria-label="Tutup jendela"
            className="inline-flex items-center justify-center w-8 h-8 rounded-[10px] text-light-on-surface-muted hover:bg-light-surface-subtle hover:text-light-on-surface transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            <X className="w-5 h-5" />
          </button>
        </header>

        {/* 2-Tab Segmented Bar */}
        <div className="px-6 pb-4 border-b border-light-border shrink-0">
          <div
            role="tablist"
            aria-label="Menu skrip dan pengaturan"
            className="inline-flex p-1 rounded-[10px] bg-light-background border border-light-border gap-1"
          >
            <button
              role="tab"
              type="button"
              aria-selected={activeTab === "skrip"}
              onClick={() => {
                setPreviewScript(null);
                onTabChange("skrip");
              }}
              className={`px-4 py-1.5 rounded-[6px] text-[14px] leading-[20px] font-medium transition-colors duration-150 whitespace-nowrap ${
                activeTab === "skrip"
                  ? "bg-light-surface text-primary shadow-[0_1px_2px_rgba(15,23,42,0.06)]"
                  : "text-light-on-surface-muted hover:text-light-on-surface"
              }`}
            >
              Skrip Aktif
            </button>

            <button
              role="tab"
              type="button"
              aria-selected={activeTab === "pengaturan"}
              onClick={() => {
                setPreviewScript(null);
                onTabChange("pengaturan");
              }}
              className={`px-4 py-1.5 rounded-[6px] text-[14px] leading-[20px] font-medium transition-colors duration-150 whitespace-nowrap ${
                activeTab === "pengaturan"
                  ? "bg-light-surface text-primary shadow-[0_1px_2px_rgba(15,23,42,0.06)]"
                  : "text-light-on-surface-muted hover:text-light-on-surface"
              }`}
            >
              Pengaturan
            </button>
          </div>
        </div>

        {/* Scrollable Content */}
        <div ref={bodyRef} className="flex-1 overflow-y-auto px-6 py-4">
          {activeTab === "skrip" ? (
            previewScript ? (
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
                  <span className="text-[12px] text-light-on-surface-muted tabular-nums">
                    {previewScript.sizeLabel}
                  </span>
                </div>
                <div className="bg-light-surface-subtle border border-light-border rounded-[12px] p-4">
                  <h2 className="font-title text-[15px] font-semibold text-light-on-surface mb-2 break-words">
                    {previewScript.name}
                  </h2>
                  <pre className="whitespace-pre-wrap break-words font-body text-[13px] leading-[21px] text-light-on-surface-muted max-h-[360px] overflow-y-auto">
                    {previewScript.content}
                  </pre>
                </div>
              </div>
            ) : (
              <div className="flex flex-col gap-4">
                <p className="text-[14px] leading-[22px] text-light-on-surface-muted text-pretty">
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
                  className={`w-full min-h-[150px] rounded-[12px] border-[1.5px] border-dashed px-6 py-4 flex flex-col items-center justify-center gap-2 text-center transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                    dragging
                      ? "bg-primary-tint border-primary"
                      : "bg-light-surface-subtle border-light-border-strong hover:bg-primary-tint hover:border-primary"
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
                    <span className="font-title text-[15px] leading-[22px] font-semibold text-light-on-surface">
                      {uploading
                        ? "Membaca isi file skrip..."
                        : "Tarik & letakkan file skrip ke sini"}
                    </span>
                    <span className="text-[14px] leading-[22px] text-light-on-surface-muted">
                      atau <span className="text-primary font-medium">klik untuk memilih</span> dari komputer
                    </span>
                    <span className="text-[12px] leading-[16px] font-medium text-light-on-surface-muted">
                      Mendukung .pdf, .docx, .xlsx, .csv, atau .txt — bisa unggah banyak file sekaligus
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

                {/* Active Files Section */}
                <div className="flex flex-col gap-2">
                  <div className="flex items-center justify-between gap-3">
                    <h2 className="font-title text-[15px] leading-[22px] font-semibold text-light-on-surface tabular-nums">
                      File Aktif ({scripts.filter((s) => s.active).length})
                    </h2>
                    {scripts.length > 0 && (
                      <div className="flex items-center gap-2">
                        {confirmClearScripts ? (
                          <>
                            <button
                              type="button"
                              onClick={() => setConfirmClearScripts(false)}
                              className="text-[12px] font-medium text-light-on-surface-muted hover:text-light-on-surface"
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
                            className="text-[12px] leading-[16px] font-medium text-light-on-surface-muted hover:text-danger transition-colors"
                          >
                            Hapus Semua
                          </button>
                        )}
                      </div>
                    )}
                  </div>

                  {scripts.length === 0 ? (
                    <div className="border border-light-border rounded-[12px] bg-light-surface-subtle px-4 py-6 text-center text-[13px] text-light-on-surface-muted">
                      Belum ada file skrip. Unggah panduan roleplay BRI untuk evaluasi lebih akurat.
                    </div>
                  ) : (
                    <ul className="border border-light-border rounded-[12px] divide-y divide-light-border bg-light-surface overflow-hidden">
                      {scripts.map((file) => (
                        <li
                          key={file.id}
                          className="px-4 py-3 flex items-center justify-between gap-3 hover:bg-light-surface-subtle transition-colors duration-150"
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <FileText
                              className={`w-[18px] h-[18px] shrink-0 ${
                                file.active ? "text-primary" : "text-light-on-surface-muted"
                              }`}
                              aria-hidden="true"
                            />
                            <div className="flex items-center gap-2 min-w-0">
                              <span
                                className={`text-[14px] leading-[20px] font-medium truncate ${
                                  file.active
                                    ? "text-light-on-surface"
                                    : "text-light-on-surface-muted line-through"
                                }`}
                              >
                                {file.name}
                              </span>
                              <span className="text-[12px] leading-[16px] font-medium text-light-on-surface-muted shrink-0 tabular-nums">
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
                                  : "text-light-on-surface-muted"
                              }`}
                            >
                              <span
                                className={`w-2 h-2 rounded-full ${
                                  file.active ? "bg-whatsapp" : "bg-light-border-strong"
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
                                className="inline-flex items-center justify-center w-8 h-8 rounded-[10px] text-light-on-surface-muted hover:bg-light-background hover:text-light-on-surface transition-colors"
                              >
                                <Eye className="w-[18px] h-[18px]" aria-hidden="true" />
                              </button>
                              <button
                                type="button"
                                onClick={() => onDeleteScript(file.id)}
                                aria-label={`Hapus ${file.name}`}
                                title="Hapus"
                                className="inline-flex items-center justify-center w-8 h-8 rounded-[10px] text-light-on-surface-muted hover:bg-danger-tint hover:text-danger transition-colors"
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
            )
          ) : (
            <div className="flex flex-col gap-5">
              {/* 1. Section: Kunci Gemini per pengguna (disimpan hanya di browser ini) */}
              <div className="flex flex-col gap-2">
                <div className="flex items-center justify-between gap-3">
                  <label
                    htmlFor="gemini-api-key"
                    className="font-title text-[15px] leading-[22px] font-semibold text-light-on-surface"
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
                        className="flex items-center justify-between gap-2 pl-3 pr-1.5 py-1.5 rounded-[8px] bg-light-surface-subtle border border-light-border text-[12px] leading-[16px] text-light-on-surface"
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
                          className="inline-flex items-center justify-center w-7 h-7 rounded-[6px] text-light-on-surface-muted hover:bg-danger-tint hover:text-danger transition-colors shrink-0"
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      </li>
                    ))}
                  </ul>
                )}

                <div className="flex items-start gap-2">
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
                      className="w-full px-3.5 py-2 pr-10 rounded-[10px] bg-light-surface border border-light-border text-[14px] leading-[20px] text-light-on-surface placeholder:text-light-on-surface-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary resize-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowGeminiKey((v) => !v)}
                      aria-label={showGeminiKey ? "Sembunyikan kunci" : "Tampilkan kunci"}
                      aria-pressed={showGeminiKey}
                      title={showGeminiKey ? "Sembunyikan kunci" : "Tampilkan kunci"}
                      className="absolute right-1 top-1.5 inline-flex items-center justify-center w-8 h-8 rounded-[8px] text-light-on-surface-muted hover:bg-light-surface-subtle hover:text-light-on-surface transition-colors"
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
                    className="px-4 py-2 rounded-[10px] bg-primary text-on-primary text-[14px] leading-[20px] font-medium hover:opacity-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary shrink-0"
                  >
                    Tambah
                  </button>
                </div>

                {geminiNotice && (
                  <p
                    role="status"
                    className="text-[12px] leading-[16px] text-primary font-medium"
                  >
                    {geminiNotice}
                  </p>
                )}

                <p className="text-[12px] leading-[16px] text-light-on-surface-muted">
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

              {/* 1b. Section: Kunci OpenRouter opsional untuk tanya-jawab cepat */}
              <div className="flex flex-col gap-2">
                <div className="flex items-center justify-between gap-3">
                  <label
                    htmlFor="openrouter-api-key"
                    className="font-title text-[15px] leading-[22px] font-semibold text-light-on-surface"
                  >
                    Kunci OpenRouter (Opsional — untuk Chat)
                  </label>
                  <span
                    role="status"
                    className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[12px] leading-[14px] font-semibold tabular-nums ${
                      openRouterKeys.length > 0
                        ? "bg-whatsapp-tint text-on-whatsapp-tint"
                        : "bg-light-surface-subtle text-light-on-surface-muted"
                    }`}
                  >
                    <span
                      className={`w-1.5 h-1.5 rounded-full ${
                        openRouterKeys.length > 0 ? "bg-whatsapp" : "bg-light-border-strong"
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
                        className="flex items-center justify-between gap-2 pl-3 pr-1.5 py-1.5 rounded-[8px] bg-light-surface-subtle border border-light-border text-[12px] leading-[16px] text-light-on-surface"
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
                          className="inline-flex items-center justify-center w-7 h-7 rounded-[6px] text-light-on-surface-muted hover:bg-danger-tint hover:text-danger transition-colors shrink-0"
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      </li>
                    ))}
                  </ul>
                )}

                <div className="flex items-start gap-2">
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
                      className="w-full px-3.5 py-2 pr-10 rounded-[10px] bg-light-surface border border-light-border text-[14px] leading-[20px] text-light-on-surface placeholder:text-light-on-surface-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary resize-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowOpenRouterKey((v) => !v)}
                      aria-label={showOpenRouterKey ? "Sembunyikan kunci" : "Tampilkan kunci"}
                      aria-pressed={showOpenRouterKey}
                      title={showOpenRouterKey ? "Sembunyikan kunci" : "Tampilkan kunci"}
                      className="absolute right-1 top-1.5 inline-flex items-center justify-center w-8 h-8 rounded-[8px] text-light-on-surface-muted hover:bg-light-surface-subtle hover:text-light-on-surface transition-colors"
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
                    className="px-4 py-2 rounded-[10px] bg-primary text-on-primary text-[14px] leading-[20px] font-medium hover:opacity-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary shrink-0"
                  >
                    Tambah
                  </button>
                </div>

                {openRouterNotice && (
                  <p
                    role="status"
                    className="text-[12px] leading-[16px] text-primary font-medium"
                  >
                    {openRouterNotice}
                  </p>
                )}

                <p className="text-[12px] leading-[16px] text-light-on-surface-muted">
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

              {/* 1c. Section: Kunci FreeAI opsional sebagai cadangan chat kedua */}
              <div className="flex flex-col gap-2">
                <div className="flex items-center justify-between gap-3">
                  <label
                    htmlFor="freeai-api-key"
                    className="font-title text-[15px] leading-[22px] font-semibold text-light-on-surface"
                  >
                    Kunci FreeAI (Opsional — Cadangan Chat)
                  </label>
                  <span
                    role="status"
                    className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[12px] leading-[14px] font-semibold tabular-nums ${
                      freeAiKeys.length > 0
                        ? "bg-whatsapp-tint text-on-whatsapp-tint"
                        : "bg-light-surface-subtle text-light-on-surface-muted"
                    }`}
                  >
                    <span
                      className={`w-1.5 h-1.5 rounded-full ${
                        freeAiKeys.length > 0 ? "bg-whatsapp" : "bg-light-border-strong"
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
                        className="flex items-center justify-between gap-2 pl-3 pr-1.5 py-1.5 rounded-[8px] bg-light-surface-subtle border border-light-border text-[12px] leading-[16px] text-light-on-surface"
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
                          className="inline-flex items-center justify-center w-7 h-7 rounded-[6px] text-light-on-surface-muted hover:bg-danger-tint hover:text-danger transition-colors shrink-0"
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      </li>
                    ))}
                  </ul>
                )}

                <div className="flex items-start gap-2">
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
                      className="w-full px-3.5 py-2 pr-10 rounded-[10px] bg-light-surface border border-light-border text-[14px] leading-[20px] text-light-on-surface placeholder:text-light-on-surface-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary resize-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowFreeAiKey((v) => !v)}
                      aria-label={showFreeAiKey ? "Sembunyikan kunci" : "Tampilkan kunci"}
                      aria-pressed={showFreeAiKey}
                      title={showFreeAiKey ? "Sembunyikan kunci" : "Tampilkan kunci"}
                      className="absolute right-1 top-1.5 inline-flex items-center justify-center w-8 h-8 rounded-[8px] text-light-on-surface-muted hover:bg-light-surface-subtle hover:text-light-on-surface transition-colors"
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
                    className="px-4 py-2 rounded-[10px] bg-primary text-on-primary text-[14px] leading-[20px] font-medium hover:opacity-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary shrink-0"
                  >
                    Tambah
                  </button>
                </div>

                {freeAiNotice && (
                  <p
                    role="status"
                    className="text-[12px] leading-[16px] text-primary font-medium"
                  >
                    {freeAiNotice}
                  </p>
                )}

                <p className="text-[12px] leading-[16px] text-light-on-surface-muted">
                  Dipakai otomatis jika OpenRouter penuh atau kosong. Hindari mengirim data rahasia.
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

              {/* 2. Section: Status Semua Kunci */}
              <div className="flex flex-col gap-2">
                <div className="flex items-center justify-between gap-3">
                  <span className="font-title text-[15px] leading-[22px] font-semibold text-light-on-surface">
                    Status Semua Kunci
                  </span>
                  <span
                    role="status"
                    className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[12px] leading-[14px] font-semibold tabular-nums ${
                      keyTestResults.length === 0
                        ? "bg-light-surface-subtle text-light-on-surface-muted"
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
                          ? "bg-light-border-strong"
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

                <div className="flex items-center justify-between gap-3 px-4 py-3 rounded-[12px] bg-light-surface border border-light-border">
                  <p className="text-[13px] leading-[19px] text-light-on-surface-muted min-w-0">
                    Tes semua kunci Gemini, OpenRouter, dan FreeAI sekaligus.
                  </p>
                  <button
                    type="button"
                    disabled={testingKeys || totalSavedKeys === 0}
                    onClick={() => void handleTestAllKeys()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-[10px] bg-light-surface text-light-on-surface border border-light-border text-[13px] font-medium hover:bg-light-surface-subtle transition-colors shrink-0 whitespace-nowrap disabled:opacity-60 disabled:cursor-not-allowed"
                  >
                    <RefreshCw
                      className={`w-3.5 h-3.5 ${testingKeys ? "animate-spin" : ""}`}
                      aria-hidden="true"
                    />
                    <span>{testingKeys ? "Mengecek..." : "Cek Semua Kunci"}</span>
                  </button>
                </div>

                {keyTestResults.length > 0 && (
                  <ul className="border border-light-border rounded-[12px] divide-y divide-light-border bg-light-surface overflow-hidden">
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
                              : "bg-light-surface-subtle text-light-on-surface-muted";
                      return (
                        <li
                          key={`${item.provider}-${item.key}`}
                          className="px-3.5 py-2 flex items-center justify-between gap-2 text-[12px] leading-[16px]"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="font-medium text-light-on-surface shrink-0">
                              {providerLabel}
                            </span>
                            <span className="font-mono tabular-nums text-light-on-surface-muted truncate">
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

              {/* 2. Section: Penilaian Otomatis (Read-only Info Box) */}
              <div className="bg-light-surface-subtle border border-light-border rounded-[12px] p-4 flex items-start gap-3">
                <div className="w-8 h-8 rounded-[10px] bg-primary-tint text-primary flex items-center justify-center shrink-0">
                  <Sparkles className="w-[18px] h-[18px]" aria-hidden="true" />
                </div>
                <div className="flex flex-col gap-0.5">
                  <h2 className="font-title text-[15px] leading-[22px] font-semibold text-light-on-surface">
                    Penilaian Otomatis Aktif
                  </h2>
                  <p className="text-[14px] leading-[22px] text-light-on-surface-muted text-pretty">
                    Sistem otomatis memilih jalur terbaik dan tercepat setiap kali video dinilai,
                    tanpa perlu atur manual.
                  </p>
                </div>
              </div>

              {/* 3. Section: Preferensi Evaluasi */}
              <div className="flex flex-col gap-2">
                <h2 className="font-title text-[15px] leading-[22px] font-semibold text-light-on-surface">
                  Preferensi Evaluasi
                </h2>

                <div className="bg-light-surface border border-light-border rounded-[12px] divide-y divide-light-border overflow-hidden">
                  {/* Row 1: Mode Cepat (Hanya Suara & Skrip) */}
                  <div className="p-4 flex items-center justify-between gap-4">
                    <div className="flex flex-col gap-0.5">
                      <span className="text-[14px] leading-[20px] font-medium text-light-on-surface">
                        Mode Cepat (Hanya Suara &amp; Skrip)
                      </span>
                      <span className="text-[12px] leading-[16px] font-medium text-light-on-surface-muted">
                        Lebih cepat saat antrean banyak atau jaringan kurang stabil. Penilaian visual dilewati.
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
                        settings.fastModeAudioOnly ? "bg-primary" : "bg-light-border-strong"
                      }`}
                    >
                      <span
                        className={`pointer-events-none inline-block h-5 w-5 rounded-full bg-light-surface shadow-sm transition-transform duration-150 ${
                          settings.fastModeAudioOnly ? "translate-x-5" : "translate-x-0"
                        }`}
                      />
                    </button>
                  </div>

                  {/* Row 2: Jaga Layar Tetap Menyala */}
                  <div className="p-4 flex items-center justify-between gap-4">
                    <div className="flex flex-col gap-0.5">
                      <span className="text-[14px] leading-[20px] font-medium text-light-on-surface">
                        Jaga Layar Tetap Menyala
                      </span>
                      <span className="text-[12px] leading-[16px] font-medium text-light-on-surface-muted">
                        Mencegah layar laptop mati otomatis selama video sedang dinilai.
                      </span>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={settings.keepScreenAwake}
                      aria-label="Jaga Layar Tetap Menyala"
                      onClick={() =>
                        onUpdateSettings({ keepScreenAwake: !settings.keepScreenAwake })
                      }
                      className={`relative inline-flex h-6 w-11 shrink-0 rounded-full p-0.5 transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                        settings.keepScreenAwake ? "bg-primary" : "bg-light-border-strong"
                      }`}
                    >
                      <span
                        className={`pointer-events-none inline-block h-5 w-5 rounded-full bg-light-surface shadow-sm transition-transform duration-150 ${
                          settings.keepScreenAwake ? "translate-x-5" : "translate-x-0"
                        }`}
                      />
                    </button>
                  </div>
                </div>
              </div>

              {/* 4. Format Ringkasan WA */}
              <div className="flex flex-col gap-3">
                <label className="flex items-center justify-between gap-3 p-3 rounded-[12px] bg-light-surface-subtle border border-light-border cursor-pointer">
                  <span className="flex flex-col gap-0.5">
                    <span className="text-[14px] leading-[20px] font-medium text-light-on-surface">
                      Sertakan catatan waktu di pesan WhatsApp
                    </span>
                    <span className="text-[12px] leading-[16px] font-medium text-light-on-surface-muted">
                      Menampilkan menit temuan agar staf mudah mengecek ulang video.
                    </span>
                  </span>
                  <input
                    type="checkbox"
                    checked={settings.includeTimestampsInWa}
                    onChange={(e) =>
                      onUpdateSettings({ includeTimestampsInWa: e.target.checked })
                    }
                    className="w-4 h-4 rounded-[4px] accent-primary shrink-0"
                  />
                </label>
              </div>

              {/* 5. Subtle Danger / Reset Row */}
              <div className="pt-1 flex items-center justify-between gap-3">
                <span className="text-[14px] leading-[22px] text-light-on-surface-muted">
                  Bersihkan Riwayat Chat
                </span>
                <div className="flex items-center gap-2">
                  {confirmClearHistory ? (
                    <>
                      <button
                        type="button"
                        onClick={() => setConfirmClearHistory(false)}
                        className="px-3 py-1.5 rounded-[10px] bg-light-surface text-light-on-surface-muted border border-light-border text-[12px] font-medium hover:bg-light-surface-subtle"
                      >
                        Batal
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          onClearHistory();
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
                      className="px-3 py-1.5 rounded-[10px] bg-light-surface text-danger border border-light-border text-[12px] leading-[16px] font-medium hover:bg-danger-tint hover:border-danger transition-colors"
                    >
                      Hapus Riwayat
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Compact Modal Footer */}
        <footer className="px-6 py-3 bg-light-surface-subtle border-t border-light-border flex items-center justify-between gap-3 shrink-0">
          <span className="text-[12px] leading-[16px] font-medium text-light-on-surface-muted">
            {activeTab === "skrip"
              ? "Semua file tersimpan otomatis di browser ini."
              : "Pengaturan tersimpan otomatis di browser ini."}
          </span>
          <button
            type="button"
            onClick={() => {
              setPreviewScript(null);
              onClose();
            }}
            className="inline-flex items-center justify-center px-6 py-2 rounded-[10px] bg-primary text-on-primary text-[14px] leading-[20px] font-medium transition-colors duration-150 hover:opacity-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary whitespace-nowrap shrink-0"
          >
            Selesai
          </button>
        </footer>
      </section>
    </div>
  );
};
