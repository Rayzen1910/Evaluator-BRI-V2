import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowUp,
  AudioLines,
  Check,
  ChevronDown,
  Copy,
  ExternalLink,
  FileText,
  Loader2,
  Lock,
  Menu,
  Plus,
  Video,
  X,
} from "lucide-react";
import {
  AppSettings,
  EvaluationResult,
  EvaluationSession,
  HealthStatus,
  RoleOption,
  ScriptFile,
} from "./types";
import {
  DEFAULT_SETTINGS,
  INITIAL_SCRIPTS,
  INITIAL_SESSIONS,
} from "./data/seedData";
import {
  buildGeminiCheckPrompt,
  countUniqueRolesFromScripts,
  detectMediaDuration,
  formatBytes,
  formatWhatsAppSummary,
  getGroupForTimestamp,
} from "./utils/formatters";
import { Sidebar } from "./components/Sidebar";
import { EvaluationCard } from "./components/EvaluationCard";
import { RichTextWithTimestamps } from "./components/RichTextWithTimestamps";
import { ScriptsAndSettingsModal } from "./components/ScriptsAndSettingsModal";
import { GeminiCheckModal } from "./components/GeminiCheckModal";
import {
  evaluateRoleplayDirect,
  followUpDirect,
  followUpWithFreeAi,
  followUpWithOpenRouter,
  normalizeApiKeys,
} from "./services/geminiClient";
import {
  loadStoredScripts,
  loadStoredSessions,
  saveStoredScripts,
  saveStoredSessions,
} from "./services/storage";

const MSG_NO_KEY =
  "Kunci Gemini belum diisi. Silakan isi dulu di Pengaturan, lalu coba lagi.";

// Only small `settings` stays in localStorage; sessions/scripts live in IndexedDB.
const STORAGE_KEYS = {
  settings: "bri_roleplay_settings_v4",
};

const LOCKED_MODEL_OPTIONS = [
  "Gemini 3.6 Flash",
  "Gemini 3.8 Flash",
  "Gemini 4 Hydrogen",
  "Gemini Helium",
  "NVIDIA Nemotron 3.5",
] as const;

function loadFromStorage<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function formatRoleplayTitle(role: string): string {
  const cleaned = role
    .replace(/^Video\s+roleplay\s*/i, "")
    .replace(/\s*[-–—]\s*.*$/, "")
    .replace(/[()]/g, "")
    .trim();
  return cleaned ? `Video roleplay ${cleaned}` : "Video roleplay";
}

function normalizeSessions(list: EvaluationSession[]): EvaluationSession[] {
  return list.map((s) => {
    if (/^Video\s+roleplay\b/i.test(s.sidebarLabel)) {
      return s;
    }
    const baseRole = s.evaluation?.role || s.selectedRole || "Layanan";
    const title = formatRoleplayTitle(baseRole);
    return {
      ...s,
      sidebarLabel: title,
      headerTitle: title,
    };
  });
}

export default function App() {
  // Placeholder seed shown until the async IndexedDB load resolves on mount.
  const [sessions, setSessions] = useState<EvaluationSession[]>(() =>
    normalizeSessions(INITIAL_SESSIONS)
  );
  const [scripts, setScripts] = useState<ScriptFile[]>(INITIAL_SCRIPTS);
  const [settings, setSettings] = useState<AppSettings>(() => {
    const stored = loadFromStorage<Partial<AppSettings>>(STORAGE_KEYS.settings, {});
    const hydratedGeminiKeys = normalizeApiKeys([
      ...(Array.isArray(stored.geminiApiKeys) ? stored.geminiApiKeys : []),
      ...(stored.geminiApiKey ? [stored.geminiApiKey] : []),
    ]);
    const hydratedOpenRouterKeys = normalizeApiKeys([
      ...(Array.isArray(stored.openRouterApiKeys) ? stored.openRouterApiKeys : []),
      ...(stored.openRouterApiKey ? [stored.openRouterApiKey] : []),
    ]);
    const hydratedFreeAiKeys = normalizeApiKeys([
      ...(Array.isArray(stored.freeAiApiKeys) ? stored.freeAiApiKeys : []),
      ...(stored.freeAiApiKey ? [stored.freeAiApiKey] : []),
    ]);
    return {
      ...DEFAULT_SETTINGS,
      ...stored,
      geminiApiKeys: hydratedGeminiKeys,
      geminiApiKey: hydratedGeminiKeys[0] ?? "",
      openRouterApiKeys: hydratedOpenRouterKeys,
      openRouterApiKey: hydratedOpenRouterKeys[0] ?? "",
      freeAiApiKeys: hydratedFreeAiKeys,
      freeAiApiKey: hydratedFreeAiKeys[0] ?? "",
    };
  });

  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const storageLoadedRef = useRef(false);

  const [modalOpen, setModalOpen] = useState(false);
  const [modalTab, setModalTab] = useState<"skrip" | "pengaturan">("skrip");
  const [geminiCheckOpen, setGeminiCheckOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [composerText, setComposerText] = useState("");
  const [selectedRole] = useState<RoleOption>("Otomatis");
  const [roleDropdownOpen, setRoleDropdownOpen] = useState(false);
  const [prankModelName, setPrankModelName] = useState<string | null>(null);
  const [attachedFile, setAttachedFile] = useState<File | null>(null);
  const [attachedDuration, setAttachedDuration] = useState<string | undefined>(undefined);
  const [draggingMedia, setDraggingMedia] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [submitLabel, setSubmitLabel] = useState("Menilai roleplay...");
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  const [headerWaCopied, setHeaderWaCopied] = useState(false);
  const [cardWaCopied, setCardWaCopied] = useState(false);

  const [health, setHealth] = useState<HealthStatus>({
    ok: true,
    geminiConfigured: true,
    model: "gemini-helium",
  });
  const [checkingHealth, setCheckingHealth] = useState(false);

  const mediaInputRef = useRef<HTMLInputElement | null>(null);
  const threadEndRef = useRef<HTMLDivElement | null>(null);
  const roleDropdownRef = useRef<HTMLDivElement | null>(null);

  // Load sessions/scripts from IndexedDB (migrating localStorage data once)
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const [storedSessions, storedScripts] = await Promise.all([
        loadStoredSessions(),
        loadStoredScripts(),
      ]);
      if (cancelled) return;
      const nextSessions = normalizeSessions(storedSessions ?? INITIAL_SESSIONS);
      setSessions(nextSessions);
      setScripts(storedScripts ?? INITIAL_SCRIPTS);
      setActiveSessionId(nextSessions[0]?.id ?? null);
      storageLoadedRef.current = true;
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Persist to IndexedDB, but only after the initial load so placeholder
  // seed data never overwrites stored histories.
  useEffect(() => {
    if (!storageLoadedRef.current) return;
    void saveStoredSessions(sessions).catch(() => {});
  }, [sessions]);

  useEffect(() => {
    if (!storageLoadedRef.current) return;
    void saveStoredScripts(scripts).catch(() => {});
  }, [scripts]);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEYS.settings, JSON.stringify(settings));
    } catch {
      // Ignore quota errors
    }
  }, [settings]);

  // Fetch server health status
  const checkHealth = async () => {
    setCheckingHealth(true);
    try {
      const res = await fetch("/api/health");
      if (res.ok) {
        const data = await res.json();
        setHealth({
          ok: Boolean(data.ok),
          geminiConfigured: Boolean(data.geminiConfigured),
          model: data.model || "gemini-helium",
          checkedAt: Date.now(),
        });
      } else {
        setHealth((prev) => ({ ...prev, ok: false, geminiConfigured: false }));
      }
    } catch {
      setHealth((prev) => ({ ...prev, ok: false, geminiConfigured: false }));
    } finally {
      setCheckingHealth(false);
    }
  };

  useEffect(() => {
    void checkHealth();
  }, []);

  // Close role dropdown on outside click
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (
        roleDropdownRef.current &&
        !roleDropdownRef.current.contains(e.target as Node)
      ) {
        setRoleDropdownOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const geminiApiKeys = useMemo(
    () =>
      normalizeApiKeys(
        settings.geminiApiKeys?.length
          ? settings.geminiApiKeys
          : settings.geminiApiKey
      ),
    [settings.geminiApiKeys, settings.geminiApiKey]
  );
  const openRouterApiKeys = useMemo(
    () =>
      normalizeApiKeys(
        settings.openRouterApiKeys?.length
          ? settings.openRouterApiKeys
          : settings.openRouterApiKey
      ),
    [settings.openRouterApiKeys, settings.openRouterApiKey]
  );
  const freeAiApiKeys = useMemo(
    () =>
      normalizeApiKeys(
        settings.freeAiApiKeys?.length
          ? settings.freeAiApiKeys
          : settings.freeAiApiKey
      ),
    [settings.freeAiApiKeys, settings.freeAiApiKey]
  );
  const hasDirectKey = geminiApiKeys.length > 0;
  const serverConfigured = Boolean(
    health.geminiConfigured ||
      (health as HealthStatus & { configured?: boolean }).configured
  );
  const canEvaluate = hasDirectKey || serverConfigured;

  // Wake lock during active evaluation when keepScreenAwake is enabled
  useEffect(() => {
    if (!submitting || settings.keepScreenAwake === false) return;
    let wakeLock: { release: () => Promise<void> } | null = null;
    let cancelled = false;
    const nav = navigator as Navigator & {
      wakeLock?: { request: (type: "screen") => Promise<{ release: () => Promise<void> }> };
    };
    if (nav.wakeLock) {
      nav.wakeLock
        .request("screen")
        .then((lock) => {
          if (cancelled) {
            void lock.release().catch(() => {});
            return;
          }
          wakeLock = lock;
        })
        .catch(() => {
          // Silently ignore if unsupported or blocked by browser policy
        });
    }
    return () => {
      cancelled = true;
      if (wakeLock) {
        wakeLock.release().catch(() => {});
      }
    };
  }, [submitting, settings.keepScreenAwake]);

  const activeSession = useMemo(
    () => sessions.find((s) => s.id === activeSessionId) ?? null,
    [sessions, activeSessionId]
  );

  const roleCount = useMemo(() => countUniqueRolesFromScripts(scripts), [scripts]);
  const activeScriptsCount = useMemo(
    () => scripts.filter((s) => s.active).length,
    [scripts]
  );

  const handleAttachFile = async (file: File) => {
    setErrorBanner(null);
    // Batas 25 MB hanya untuk jalur server; kunci sendiri melewati batas itu.
    if (!hasDirectKey && file.size > 25 * 1024 * 1024) {
      setErrorBanner(
        "Ukuran file video/audio melebihi 25 MB. Kompres video atau gunakan file yang lebih ringan."
      );
      return;
    }
    setAttachedFile(file);
    const dur = await detectMediaDuration(file);
    setAttachedDuration(dur);
  };

  const handleCopyWa = async (source: "header" | "card") => {
    if (!activeSession) return;
    const text = formatWhatsAppSummary(activeSession, settings.includeTimestampsInWa);
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      // Fallback ignored if clipboard denied
    }
    if (source === "header") {
      setHeaderWaCopied(true);
      window.setTimeout(() => setHeaderWaCopied(false), 1500);
    } else {
      setCardWaCopied(true);
      window.setTimeout(() => setCardWaCopied(false), 1500);
    }
  };

  const handleNewEvaluation = () => {
    setActiveSessionId(null);
    setErrorBanner(null);
    setComposerText("");
    setAttachedFile(null);
    setAttachedDuration(undefined);
  };

  const handleSubmit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const trimmed = composerText.trim();
    if (submitting) return;
    if (!trimmed && !attachedFile) return;

    setErrorBanner(null);

    // If inside an active session AND no new media attached -> send follow-up Q&A
    if (activeSession && !attachedFile) {
      if (!canEvaluate) {
        setErrorBanner(MSG_NO_KEY);
        return;
      }
      const userMsgId = `fu-u-${Date.now()}`;
      setSessions((prev) =>
        prev.map((s) =>
          s.id === activeSession.id
            ? {
                ...s,
                followUps: [
                  ...s.followUps,
                  { id: userMsgId, sender: "user", text: trimmed, createdAt: Date.now() },
                ],
              }
            : s
        )
      );
      setComposerText("");
      setSubmitting(true);
      setSubmitLabel("Mencari jawaban dari hasil evaluasi...");

      try {
        const activeScriptList = scripts
          .filter((s) => s.active)
          .map((s) => ({ name: s.name, content: s.content }));
        let answer: string;
        const answerWithGemini = async (): Promise<string> => {
          if (hasDirectKey) {
            return followUpDirect({
              apiKey: geminiApiKeys[0],
              apiKeys: geminiApiKeys,
              evaluation: activeSession.evaluation,
              question: trimmed,
              activeScripts: activeScriptList,
              onStatus: setSubmitLabel,
            });
          }
          const res = await fetch("/api/followup", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              session: activeSession,
              question: trimmed,
              activeScripts: activeScriptList,
            }),
          });
          const data = await res.json();
          if (!res.ok) {
            throw new Error(data?.error || "Maaf, jawaban belum berhasil didapatkan. Silakan coba lagi.");
          }
          return data.answer as string;
        };

        const answerWithFreeAi = async (): Promise<string> => {
          return followUpWithFreeAi({
            apiKey: freeAiApiKeys[0],
            apiKeys: freeAiApiKeys,
            session: activeSession,
            scripts: activeScriptList,
            question: trimmed,
            onStatus: setSubmitLabel,
          });
        };

        if (openRouterApiKeys.length > 0) {
          try {
            answer = await followUpWithOpenRouter({
              apiKey: openRouterApiKeys[0],
              apiKeys: openRouterApiKeys,
              session: activeSession,
              scripts: activeScriptList,
              question: trimmed,
              onStatus: setSubmitLabel,
            });
          } catch {
            if (freeAiApiKeys.length > 0) {
              try {
                answer = await answerWithFreeAi();
              } catch {
                answer = await answerWithGemini();
              }
            } else {
              answer = await answerWithGemini();
            }
          }
        } else if (freeAiApiKeys.length > 0) {
          try {
            answer = await answerWithFreeAi();
          } catch {
            answer = await answerWithGemini();
          }
        } else {
          answer = await answerWithGemini();
        }

        setSessions((prev) =>
          prev.map((s) =>
            s.id === activeSession.id
              ? {
                  ...s,
                  followUps: [
                    ...s.followUps,
                    {
                      id: `fu-a-${Date.now()}`,
                      sender: "assistant",
                      text: answer,
                      createdAt: Date.now(),
                    },
                  ],
                }
              : s
          )
        );
        window.setTimeout(() => {
          threadEndRef.current?.scrollIntoView({ behavior: "smooth" });
        }, 80);
      } catch (err) {
        setErrorBanner(
          err instanceof Error
            ? err.message
            : "Terjadi kesalahan saat mengirim pertanyaan."
        );
      } finally {
        setSubmitting(false);
      }
      return;
    }

    // Otherwise -> run a NEW roleplay evaluation
    if (!canEvaluate) {
      setErrorBanner(MSG_NO_KEY);
      return;
    }
    setSubmitting(true);
    setSubmitLabel(
      attachedFile
        ? settings.fastModeAudioOnly
          ? "Menilai suara & skrip aktif..."
          : "Menganalisis video, suara & skrip aktif..."
        : "Menilai skenario berdasarkan skrip aktif..."
    );

    const fileToSend = attachedFile;
    const durToSend = attachedDuration;
    const noteToSend = trimmed || "Tolong evaluasi roleplay ini sesuai skrip aktif BRI.";
    const roleToSend = selectedRole;

    try {
      const activeScriptList = scripts
        .filter((s) => s.active)
        .map((s) => ({ name: s.name, content: s.content }));
      let evaluation: EvaluationResult;
      if (hasDirectKey) {
        evaluation = await evaluateRoleplayDirect({
          apiKey: geminiApiKeys[0],
          apiKeys: geminiApiKeys,
          media: fileToSend,
          mediaName: fileToSend?.name,
          mediaMimeType: fileToSend?.type,
          note: noteToSend,
          role: roleToSend,
          activeScripts: activeScriptList,
          unitName: settings.unitName || "Unit Sukorame",
          slaLimit: settings.slaLimit || "02:00",
          durationHint: durToSend,
          audioOnlyFastMode: settings.fastModeAudioOnly,
          onStatus: setSubmitLabel,
        });
      } else {
        const formData = new FormData();
        if (fileToSend) {
          formData.append("media", fileToSend);
        }
        formData.append("note", noteToSend);
        formData.append("role", roleToSend);
        formData.append("audioOnly", String(settings.fastModeAudioOnly));
        formData.append("unitName", settings.unitName || "Unit Sukorame");
        formData.append("slaLimit", settings.slaLimit || "02:00");
        if (durToSend) {
          formData.append("durationHint", durToSend);
        }
        formData.append("activeScripts", JSON.stringify(activeScriptList));

        const res = await fetch("/api/evaluate", {
          method: "POST",
          body: formData,
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data?.error || "Maaf, penilaian belum berhasil dilakukan. Silakan coba lagi.");
        }
        evaluation = data.evaluation as EvaluationResult;
      }
      const now = Date.now();
      const roleplayTitle = formatRoleplayTitle(evaluation.role || roleToSend);
      const newSession: EvaluationSession = {
        id: `sess-${now}`,
        group: getGroupForTimestamp(now),
        sidebarLabel: roleplayTitle,
        headerTitle: roleplayTitle,
        createdAt: now,
        attachmentName: fileToSend?.name,
        attachmentDuration: durToSend || evaluation.duration,
        attachmentKind: fileToSend
          ? fileToSend.type.startsWith("audio/")
            ? "audio"
            : "video"
          : "text",
        selectedRole: evaluation.role || roleToSend,
        userNote: noteToSend,
        evaluation,
        followUps: [],
      };

      setSessions((prev) => [newSession, ...prev]);
      setActiveSessionId(newSession.id);
      setComposerText("");
      setAttachedFile(null);
      setAttachedDuration(undefined);
    } catch (err) {
      setErrorBanner(
        err instanceof Error
          ? err.message
          : "Terjadi kesalahan saat mengevaluasi roleplay."
      );
    } finally {
      setSubmitting(false);
    }
  };

  const geminiCheckPrompt = useMemo(() => {
    if (!activeSession) return "";
    return buildGeminiCheckPrompt(activeSession, scripts);
  }, [activeSession, scripts]);

  return (
    <div className="min-h-screen flex bg-light-background text-light-on-background">
      {/* Left Sidebar */}
      <Sidebar
        sessions={sessions}
        activeSessionId={activeSessionId}
        roleCount={roleCount}
        health={health}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
        onNewEvaluation={handleNewEvaluation}
        onSelectSession={(id) => {
          setActiveSessionId(id);
          setErrorBanner(null);
        }}
        onOpenModal={(tab) => {
          setModalTab(tab);
          setModalOpen(true);
        }}
      />

      {/* Center Main Chat Area */}
      <div className="flex-1 min-w-0 min-h-screen flex flex-col">
        {/* Slim Sticky Top Header (56px) */}
        <header className="sticky top-0 z-20 h-14 bg-light-background/95 backdrop-blur-sm border-b border-light-border px-4 sm:px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Buka menu"
              className="lg:hidden inline-flex items-center justify-center w-9 h-9 rounded-[10px] text-light-on-surface hover:bg-light-surface border border-light-border shrink-0"
            >
              <Menu className="w-4 h-4" />
            </button>
            <h1 className="font-title text-[16px] leading-[24px] font-semibold tracking-[-0.15px] text-light-on-surface truncate">
              {activeSession ? activeSession.headerTitle : "Evaluasi Baru"}
            </h1>
          </div>

          {activeSession && (
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setGeminiCheckOpen(true)}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-[10px] bg-light-surface text-light-on-surface border border-light-border text-[12px] leading-[16px] font-medium transition-colors duration-150 hover:bg-light-surface-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary whitespace-nowrap shrink-0"
              >
                <ExternalLink
                  className="w-4 h-4 text-light-on-surface-muted"
                  aria-hidden="true"
                />
                <span className="hidden sm:inline">Cek di Gemini</span>
              </button>

              <button
                type="button"
                onClick={() => void handleCopyWa("header")}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-[10px] bg-whatsapp text-on-whatsapp text-[12px] leading-[16px] font-medium transition-colors duration-150 hover:opacity-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-whatsapp whitespace-nowrap shrink-0"
              >
                {headerWaCopied ? (
                  <Check className="w-4 h-4" aria-hidden="true" />
                ) : (
                  <Copy className="w-4 h-4" aria-hidden="true" />
                )}
                <span>{headerWaCopied ? "Tersalin!" : "Salin WA"}</span>
              </button>
            </div>
          )}
        </header>

        {/* Scrollable Conversation Thread */}
        <main className="flex-1 w-full max-w-[820px] mx-auto px-4 sm:px-6 py-6 flex flex-col gap-6">
          {errorBanner && (
            <div
              role="alert"
              className="flex items-start justify-between gap-3 px-4 py-3 rounded-[12px] bg-danger-tint border border-danger/20 text-on-danger-tint text-[13px] leading-[20px]"
            >
              <span>{errorBanner}</span>
              <button
                type="button"
                onClick={() => setErrorBanner(null)}
                aria-label="Tutup pesan error"
                className="shrink-0 text-danger hover:opacity-80"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {!canEvaluate && (
            <div
              role="status"
              className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-[12px] bg-warning-tint border border-warning/20 text-on-warning-tint text-[13px] leading-[20px]"
            >
              <span>
                Kunci Gemini belum diisi, jadi penilaian belum dapat dimulai.
                Silakan isi Kunci Gemini di Pengaturan terlebih dahulu.
              </span>
              <button
                type="button"
                onClick={() => {
                  setModalTab("pengaturan");
                  setModalOpen(true);
                }}
                className="font-medium text-primary hover:underline whitespace-nowrap"
              >
                Buka Pengaturan
              </button>
            </div>
          )}

          {!activeSession ? (
            <div className="flex-1 flex flex-col justify-center py-8 gap-6">
              <div className="flex flex-col gap-1.5 max-w-xl">
                <h2 className="font-title text-[22px] leading-[30px] font-semibold tracking-[-0.2px] text-light-on-surface">
                  Mulai Evaluasi Roleplay Baru
                </h2>
                <p className="text-[14px] leading-[22px] text-light-on-surface-muted text-pretty">
                  {sessions.length === 0 ? (
                    <>
                      Selamat datang. Belum ada riwayat evaluasi — silakan unggah
                      rekaman video atau audio roleplay staf BRI di bawah ini, lalu
                      tambahkan skrip panduannya melalui tombol Kelola Skrip agar
                      penilaian sesuai dengan skrip aktif. Anda juga dapat langsung
                      menempel transkrip percakapan di kolom bawah.
                    </>
                  ) : (
                    <>
                      Unggah rekaman video atau audio roleplay staf BRI, atau langsung
                      tempel transkrip percakapan di kolom bawah untuk dinilai otomatis
                      sesuai skrip aktif.
                    </>
                  )}
                </p>
              </div>

              {/* Clean Dropzone Card */}
              <button
                type="button"
                onClick={() => mediaInputRef.current?.click()}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDraggingMedia(true);
                }}
                onDragLeave={() => setDraggingMedia(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDraggingMedia(false);
                  const f = e.dataTransfer.files?.[0];
                  if (f) void handleAttachFile(f);
                }}
                className={`w-full min-h-[180px] rounded-[12px] border-[1.5px] border-dashed px-6 py-8 flex flex-col items-center justify-center gap-3 text-center transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                  draggingMedia
                    ? "bg-primary-tint border-primary"
                    : "bg-light-surface border-light-border-strong hover:bg-primary-tint hover:border-primary"
                }`}
              >
                <span className="w-12 h-12 rounded-full bg-primary-tint text-primary flex items-center justify-center">
                  <Video className="w-6 h-6" aria-hidden="true" />
                </span>
                <div className="flex flex-col gap-1">
                  <span className="font-title text-[15px] leading-[22px] font-semibold text-light-on-surface">
                    {attachedFile
                      ? attachedFile.name
                      : "Tarik & letakkan video atau audio roleplay ke sini"}
                  </span>
                  <span className="text-[13px] text-light-on-surface-muted">
                    {attachedFile ? (
                      <>
                        {formatBytes(attachedFile.size)}
                        {attachedDuration ? ` • ${attachedDuration}` : ""} — klik untuk ganti file
                      </>
                    ) : (
                      <>
                        atau <span className="text-primary font-medium">klik untuk memilih</span> (.mp4, .mov, .webm, .mp3, .wav, .m4a{hasDirectKey ? "" : " — maks. 25 MB"})
                      </>
                    )}
                  </span>
                </div>
              </button>

              {/* Quiet Context Strip */}
              <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-[12px] bg-light-surface border border-light-border text-[13px]">
                <div className="flex items-center gap-2 text-light-on-surface-muted">
                  <FileText className="w-4 h-4 text-primary shrink-0" aria-hidden="true" />
                  <span>
                    {activeScriptsCount > 0 ? (
                      <>
                        Menggunakan{" "}
                        <span className="font-semibold text-light-on-surface tabular-nums">
                          {activeScriptsCount} file skrip aktif
                        </span>
                      </>
                    ) : (
                      "Belum ada skrip aktif — silakan unggah skrip panduan terlebih dahulu"
                    )}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setModalTab("skrip");
                    setModalOpen(true);
                  }}
                  className="text-primary font-medium hover:underline whitespace-nowrap"
                >
                  Kelola Skrip
                </button>
              </div>
            </div>
          ) : (
            <>
              {/* User Message Bubble (Right-aligned) */}
              <div className="flex justify-end">
                <div className="max-w-lg bg-primary-tint text-on-primary-tint rounded-[12px] px-4 py-3 flex flex-col gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    {activeSession.attachmentName && (
                      <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-[10px] bg-light-surface border border-light-border text-light-on-surface">
                        {activeSession.attachmentKind === "audio" ? (
                          <AudioLines className="w-4 h-4 text-primary shrink-0" aria-hidden="true" />
                        ) : (
                          <Video className="w-4 h-4 text-primary shrink-0" aria-hidden="true" />
                        )}
                        <span className="text-[12px] leading-[16px] font-medium truncate max-w-[200px]">
                          {activeSession.attachmentName}
                        </span>
                        {activeSession.attachmentDuration && (
                          <>
                            <span className="text-light-on-surface-muted" aria-hidden="true">
                              •
                            </span>
                            <span className="font-mono text-[12px] leading-[16px] font-medium tabular-nums text-light-on-surface-muted">
                              {activeSession.attachmentDuration}
                            </span>
                          </>
                        )}
                      </div>
                    )}
                    <span className="inline-flex items-center px-2.5 py-1 rounded-full bg-light-surface text-primary border border-light-border text-[12px] leading-[14px] font-semibold">
                      {activeSession.selectedRole}
                    </span>
                  </div>
                  <p className="text-[14px] leading-[22px] text-on-primary-tint text-pretty">
                    {activeSession.userNote}
                  </p>
                </div>
              </div>

              {/* Assistant Structured Audit Card (Left-aligned) */}
              <div className="flex flex-col gap-2">
                <EvaluationCard
                  session={activeSession}
                  onCopyWa={() => void handleCopyWa("card")}
                  waCopied={cardWaCopied}
                  onOpenGeminiCheck={() => setGeminiCheckOpen(true)}
                />
                <p className="text-[12px] leading-[16px] font-medium text-light-on-surface-muted pl-1">
                  Ada yang mau ditanyakan dari video ini? Tulis di bawah.
                </p>
              </div>

              {/* Follow-up Q&A Thread */}
              {activeSession.followUps.map((msg) =>
                msg.sender === "user" ? (
                  <div key={msg.id} className="flex justify-end">
                    <div className="max-w-lg bg-primary-tint text-on-primary-tint rounded-[12px] px-4 py-3">
                      <p className="text-[14px] leading-[22px] text-on-primary-tint text-pretty">
                        {msg.text}
                      </p>
                    </div>
                  </div>
                ) : (
                  <div key={msg.id} className="flex justify-start">
                    <div className="max-w-prose">
                      <RichTextWithTimestamps
                        text={msg.text}
                        className="text-[14px] leading-[22px] text-light-on-surface text-pretty"
                      />
                    </div>
                  </div>
                )
              )}
            </>
          )}

          {submitting && (
            <div className="flex items-center gap-3 px-4 py-3 rounded-[12px] bg-light-surface border border-light-border text-[14px] text-light-on-surface-muted">
              <Loader2 className="w-4 h-4 text-primary animate-spin shrink-0" aria-hidden="true" />
              <span>{submitLabel}</span>
            </div>
          )}

          <div ref={threadEndRef} />
        </main>

        {/* Sticky Bottom Composer */}
        <footer className="sticky bottom-0 z-20 bg-light-background/95 backdrop-blur-sm pt-2 pb-4 px-4 sm:px-6">
          <div className="w-full max-w-[820px] mx-auto flex flex-col gap-1.5">
            {attachedFile && (
              <div className="flex items-center gap-2 pl-2">
                <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-light-surface border border-light-border text-[12px] text-light-on-surface shadow-sm">
                  {attachedFile.type.startsWith("audio/") ? (
                    <AudioLines className="w-3.5 h-3.5 text-primary shrink-0" />
                  ) : (
                    <Video className="w-3.5 h-3.5 text-primary shrink-0" />
                  )}
                  <span className="font-medium truncate max-w-[220px]">
                    {attachedFile.name}
                  </span>
                  <span className="text-light-on-surface-muted tabular-nums">
                    {attachedDuration || formatBytes(attachedFile.size)}
                  </span>
                  <button
                    type="button"
                    aria-label="Hapus lampiran"
                    onClick={() => {
                      setAttachedFile(null);
                      setAttachedDuration(undefined);
                    }}
                    className="text-light-on-surface-muted hover:text-danger"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            )}

            <form
              onSubmit={(e) => void handleSubmit(e)}
              className="bg-light-surface border border-light-border-strong rounded-full px-2.5 sm:px-3 py-2 shadow-[0_4px_16px_rgba(15,23,42,0.06)] flex items-center gap-1.5 sm:gap-2"
            >
              {/* Hidden Media Input */}
              <input
                ref={mediaInputRef}
                type="file"
                accept="video/*,audio/*"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) {
                    void handleAttachFile(file);
                    e.target.value = "";
                  }
                }}
              />

              {/* Left + Attach Video Icon Button */}
              <button
                type="button"
                aria-label="Lampirkan Video atau Audio"
                title="Lampirkan Video atau Audio"
                onClick={() => mediaInputRef.current?.click()}
                className="inline-flex items-center justify-center w-9 h-9 rounded-full text-light-on-surface-muted hover:bg-light-surface-subtle hover:text-light-on-surface transition-colors duration-150 shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                <Plus className="w-5 h-5" aria-hidden="true" />
              </button>

              {/* Center Text Input */}
              <label htmlFor="composer-input" className="sr-only">
                Tulis catatan atau tanya tentang hasil evaluasi
              </label>
              <input
                id="composer-input"
                type="text"
                value={composerText}
                onChange={(e) => setComposerText(e.target.value)}
                placeholder={
                  activeSession && !attachedFile
                    ? "Tulis catatan atau tanya tentang hasil evaluasi..."
                    : "Tulis catatan evaluasi atau tempel transkrip roleplay..."
                }
                className="flex-1 min-w-0 bg-transparent border-0 focus:outline-none focus:ring-0 px-1 py-1 text-[14px] leading-[22px] text-light-on-surface placeholder:text-light-on-surface-muted"
              />

              {/* Right Inline Controls */}
              <div className="flex items-center gap-1 shrink-0">
                {/* Auto Model Selector Dropdown */}
                <div ref={roleDropdownRef} className="relative">
                  <button
                    type="button"
                    aria-haspopup="listbox"
                    aria-expanded={roleDropdownOpen}
                    onClick={() => setRoleDropdownOpen((prev) => !prev)}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-full text-light-on-surface hover:bg-light-surface-subtle text-[12px] leading-[16px] font-medium transition-colors duration-150 whitespace-nowrap"
                  >
                    <span
                      className="w-1.5 h-1.5 rounded-full bg-whatsapp shrink-0"
                      aria-hidden="true"
                    />
                    <span>Auto</span>
                    <ChevronDown className="w-3.5 h-3.5 text-light-on-surface-muted" aria-hidden="true" />
                  </button>

                  {roleDropdownOpen && (
                    <div
                      role="listbox"
                      aria-label="Pilih mode evaluasi"
                      className="absolute bottom-full right-0 mb-2 w-64 bg-light-surface border border-light-border rounded-[12px] shadow-[0_12px_32px_rgba(15,23,42,0.12)] py-1.5 z-30"
                    >
                      <button
                        type="button"
                        role="option"
                        aria-selected="true"
                        onClick={() => setRoleDropdownOpen(false)}
                        className="w-full px-3 py-2 text-left flex items-center justify-between gap-2 bg-primary-tint/50 hover:bg-primary-tint transition-colors"
                      >
                        <span className="inline-flex items-center gap-1.5 text-[13px] leading-[18px] font-semibold text-light-on-surface min-w-0">
                          <span
                            className="w-1.5 h-1.5 rounded-full bg-whatsapp shrink-0"
                            aria-hidden="true"
                          />
                          <span>Auto</span>
                        </span>
                        <Check
                          className="w-4 h-4 text-whatsapp shrink-0"
                          aria-hidden="true"
                        />
                      </button>

                      <div className="my-1 border-t border-light-border" />

                      {LOCKED_MODEL_OPTIONS.map((modelName) => (
                        <button
                          key={modelName}
                          type="button"
                          role="option"
                          aria-selected="false"
                          onClick={() => {
                            setRoleDropdownOpen(false);
                            setPrankModelName(modelName);
                          }}
                          className="w-full px-3 py-2 text-left flex items-center justify-between gap-2 text-[13px] leading-[18px] text-light-on-surface-muted hover:bg-light-surface-subtle hover:text-light-on-surface transition-colors"
                        >
                          <span className="truncate">{modelName}</span>
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-light-surface-subtle border border-light-border text-[10px] leading-[14px] font-semibold text-light-on-surface-muted shrink-0">
                            <Lock className="w-2.5 h-2.5" aria-hidden="true" />
                            <span>Pro</span>
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {/* Hanya Suara Toggle */}
                <button
                  type="button"
                  aria-pressed={settings.fastModeAudioOnly}
                  title="Hanya Suara (Lebih Cepat)"
                  onClick={() =>
                    setSettings((prev) => ({
                      ...prev,
                      fastModeAudioOnly: !prev.fastModeAudioOnly,
                    }))
                  }
                  className={`hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-full text-[12px] leading-[16px] font-medium transition-colors duration-150 whitespace-nowrap ${
                    settings.fastModeAudioOnly
                      ? "bg-primary-tint text-on-primary-tint"
                      : "text-light-on-surface-muted hover:bg-light-surface-subtle hover:text-light-on-surface"
                  }`}
                >
                  <AudioLines className="w-4 h-4" aria-hidden="true" />
                  <span>Hanya Suara</span>
                </button>

                {/* Primary Send Button */}
                <button
                  type="submit"
                  disabled={submitting || (!composerText.trim() && !attachedFile)}
                  aria-label="Kirim pesan"
                  className="inline-flex items-center justify-center w-9 h-9 rounded-full bg-primary text-on-primary shrink-0 transition-colors duration-150 hover:opacity-95 disabled:opacity-45 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                >
                  {submitting ? (
                    <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <ArrowUp className="w-[18px] h-[18px]" aria-hidden="true" />
                  )}
                </button>
              </div>
            </form>

            <p className="text-center text-[12px] leading-[16px] font-medium text-light-on-surface-muted">
              Biarkan tab ini tetap terbuka saat video sedang dinilai.
            </p>
          </div>
        </footer>
      </div>

      {/* Scripts & Settings Modal */}
      <ScriptsAndSettingsModal
        open={modalOpen}
        activeTab={modalTab}
        scripts={scripts}
        settings={settings}
        health={health}
        checkingHealth={checkingHealth}
        onTabChange={setModalTab}
        onClose={() => setModalOpen(false)}
        onAddScripts={(newScripts) => setScripts((prev) => [...newScripts, ...prev])}
        onToggleScriptActive={(id) =>
          setScripts((prev) =>
            prev.map((s) => (s.id === id ? { ...s, active: !s.active } : s))
          )
        }
        onDeleteScript={(id) => setScripts((prev) => prev.filter((s) => s.id !== id))}
        onClearAllScripts={() => setScripts([])}
        onUpdateSettings={(patch) =>
          setSettings((prev) => {
            const next: AppSettings = { ...prev, ...patch };
            if ("geminiApiKeys" in patch) {
              const cleaned = normalizeApiKeys(patch.geminiApiKeys);
              next.geminiApiKeys = cleaned;
              next.geminiApiKey = cleaned[0] ?? "";
            } else if ("geminiApiKey" in patch) {
              const cleaned = normalizeApiKeys([
                ...(Array.isArray(prev.geminiApiKeys) ? prev.geminiApiKeys : []),
                ...(patch.geminiApiKey ? [patch.geminiApiKey] : []),
              ]);
              next.geminiApiKeys = cleaned;
              next.geminiApiKey = cleaned[0] ?? "";
            }
            if ("openRouterApiKeys" in patch) {
              const cleaned = normalizeApiKeys(patch.openRouterApiKeys);
              next.openRouterApiKeys = cleaned;
              next.openRouterApiKey = cleaned[0] ?? "";
            } else if ("openRouterApiKey" in patch) {
              const cleaned = normalizeApiKeys([
                ...(Array.isArray(prev.openRouterApiKeys) ? prev.openRouterApiKeys : []),
                ...(patch.openRouterApiKey ? [patch.openRouterApiKey] : []),
              ]);
              next.openRouterApiKeys = cleaned;
              next.openRouterApiKey = cleaned[0] ?? "";
            }
            if ("freeAiApiKeys" in patch) {
              const cleaned = normalizeApiKeys(patch.freeAiApiKeys);
              next.freeAiApiKeys = cleaned;
              next.freeAiApiKey = cleaned[0] ?? "";
            } else if ("freeAiApiKey" in patch) {
              const cleaned = normalizeApiKeys([
                ...(Array.isArray(prev.freeAiApiKeys) ? prev.freeAiApiKeys : []),
                ...(patch.freeAiApiKey ? [patch.freeAiApiKey] : []),
              ]);
              next.freeAiApiKeys = cleaned;
              next.freeAiApiKey = cleaned[0] ?? "";
            }
            return next;
          })
        }
        onClearHistory={() => {
          setSessions([]);
          setActiveSessionId(null);
        }}
        onCheckHealth={() => void checkHealth()}
      />

      {/* Gemini Check Prompt Preview Modal */}
      <GeminiCheckModal
        open={geminiCheckOpen}
        promptText={geminiCheckPrompt}
        onClose={() => setGeminiCheckOpen(false)}
      />

      {/* Playful Auto Model Prank Modal */}
      {prankModelName && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="prank-modal-title"
          className="fixed inset-0 z-50 bg-light-on-background/35 backdrop-blur-[2px] flex items-center justify-center p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setPrankModelName(null);
          }}
        >
          <section className="w-full max-w-[400px] bg-light-surface border border-light-border rounded-[16px] shadow-[0_20px_50px_rgba(15,23,42,0.18)] p-6 flex flex-col gap-4">
            <h2
              id="prank-modal-title"
              className="font-title text-[18px] leading-[26px] font-semibold tracking-[-0.15px] text-light-on-surface"
            >
              Khusus Pengguna Berbayar... Bercanda! 😄
            </h2>
            <p className="text-[14px] leading-[22px] text-light-on-surface-muted text-pretty">
              Tenang, nggak ada yang perlu dibayar kok. Mode Auto sudah otomatis
              mencakup semua model terbaik (termasuk {prankModelName}) secara
              gratis untukmu.
            </p>
            <button
              type="button"
              onClick={() => setPrankModelName(null)}
              className="w-full px-4 py-2.5 rounded-[10px] bg-primary text-on-primary text-[14px] leading-[20px] font-medium hover:opacity-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              Oke, Tetap Pakai Auto
            </button>
          </section>
        </div>
      )}
    </div>
  );
}
