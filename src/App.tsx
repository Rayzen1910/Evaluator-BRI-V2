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
  RotateCcw,
  Square,
  Video,
  X,
} from "lucide-react";
import {
  AppSettings,
  EvaluationResult,
  EvaluationSession,
  FollowUpMessage,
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
import { generateLocalReply, isLikelyTranscript } from "./utils/localChatEngine";
import {
  ApiFailureBanner,
  type ApiFailureKind,
} from "./components/ApiKeyBanner";
import { getApiErrorKind } from "./services/apiErrors";
import { Sidebar } from "./components/Sidebar";
import { EvaluationCard } from "./components/EvaluationCard";
import { RichTextWithTimestamps } from "./components/RichTextWithTimestamps";
import { ScriptsAndSettingsModal } from "./components/ScriptsAndSettingsModal";
import { GeminiCheckModal } from "./components/GeminiCheckModal";
import { PricingModal } from "./components/PricingModal";
import {
  evaluateRoleplayDirect,
  followUpDirect,
  followUpWithFreeAi,
  followUpWithOpenRouter,
  normalizeApiKeys,
} from "./services/geminiClient";
import {
  loadStoredFailedEvaluations,
  loadStoredScripts,
  loadStoredSessions,
  saveStoredFailedEvaluations,
  saveStoredScripts,
  saveStoredSessions,
  type StoredFailedEvaluation,
} from "./services/storage";

const MSG_NO_KEY =
  "Kunci Gemini belum diisi. Silakan isi dulu di Pengaturan, lalu coba lagi.";
const MSG_NO_KEY_REPLY =
  "API Key belum dipasang. Aku belum bisa memproses pesanmu. Silakan pasang API Key melalui Pengaturan terlebih dahulu. Setelah selesai, kamu bisa mengirim pesan kembali.";
const MSG_KEY_SAVED =
  "API Key berhasil disimpan. Sekarang kamu bisa mengirim pesan kembali.";
const MAX_EVAL_SCRIPTS = 10;
const MAX_EVAL_AUTO_RETRIES = 2;
const EVAL_RETRY_BACKOFF_MS = [1800, 3500] as const;
const ALLOWED_MEDIA_EXTENSIONS = /\.(mp4|mov|webm|mkv|mp3|wav|m4a|ogg|aac)$/i;
const MSG_UNSUPPORTED_MEDIA =
  "Format file belum didukung. Pilih video atau audio (.mp4, .mov, .webm, .mkv, .mp3, .wav, .m4a, .ogg, .aac).";

// Only small `settings` stays in localStorage; sessions/scripts live in IndexedDB.
const STORAGE_KEYS = {
  settings: "bri_roleplay_settings_v4",
  legacySettings: "bri_roleplay_settings_v3",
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

function createPlaceholderEvaluation(
  role: string,
  unitName: string,
  duration: string
): EvaluationResult {
  return {
    staffName: "-",
    role: role || "Layanan",
    unitName: unitName || "Unit Sukorame",
    duration: duration || "00:00",
    overallStatus: "Perlu Perbaikan",
    summary: "Sedang menganalisis rekaman roleplay...",
    kpis: [],
    transcript: [],
    checklist: [],
    visualNotes: "",
    fullExplanation: "",
  };
}

function normalizeSessions(list: EvaluationSession[]): EvaluationSession[] {
  return list.map((s) => {
    const needsTitle = !/^Video\s+roleplay\b/i.test(s.sidebarLabel);
    const baseRole = s.evaluation?.role || s.selectedRole || "Layanan";
    const title = needsTitle ? formatRoleplayTitle(baseRole) : s.sidebarLabel;
    const isStaleAnalyzing = s.workflowStatus === "analyzing";
    const nextWorkflowStatus: EvaluationSession["workflowStatus"] =
      s.workflowStatus === "unread" ? "unread" : "done";

    return {
      ...s,
      sidebarLabel: title,
      headerTitle: needsTitle ? title : s.headerTitle,
      workflowStatus: isStaleAnalyzing ? "done" : nextWorkflowStatus,
      ...(isStaleAnalyzing
        ? {
            errorMessage:
              s.errorMessage ||
              "Analisis sebelumnya terhenti saat halaman dimuat ulang. Silakan kirim ulang.",
          }
        : {}),
    };
  });
}

function canUseDesktopAudioExtraction(): boolean {
  if (typeof window === "undefined" || typeof navigator === "undefined") {
    return false;
  }
  const uaData = (navigator as Navigator & { userAgentData?: { mobile?: boolean } })
    .userAgentData;
  if (uaData && typeof uaData.mobile === "boolean" && uaData.mobile) {
    return false;
  }
  const ua = navigator.userAgent || "";
  if (/android|webos|iphone|ipad|ipod|blackberry|iemobile|opera mini|mobile/i.test(ua)) {
    return false;
  }
  if (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1) {
    return false;
  }
  if (typeof window.matchMedia !== "function") {
    return false;
  }
  const isNarrowViewport = window.matchMedia("(max-width: 767px)").matches;
  const isCoarseOnlyTouch = window.matchMedia(
    "(hover: none) and (pointer: coarse)"
  ).matches;
  const hasFinePointer = window.matchMedia("(pointer: fine)").matches;
  return !isNarrowViewport && !isCoarseOnlyTouch && hasFinePointer;
}

interface FailedEvaluationItem {
  id: string;
  rawInputText: string;
  noteToSend: string;
  file: File | null;
  fileName?: string;
  duration?: string;
  role: RoleOption;
  activeScripts: { name: string; content: string }[];
  errorMessage: string;
  attempts: number;
  failedAt: number;
  skipAudioExtraction?: boolean;
}

function isRetryableEvalError(err: unknown): boolean {
  const kind = getApiErrorKind(err);
  if (kind === "SERVICE_UNAVAILABLE" || kind === "RATE_LIMITED") {
    return true;
  }
  if (
    kind === "QUOTA_EXHAUSTED" ||
    kind === "INVALID_KEY" ||
    kind === "PERMISSION_OR_BILLING_ERROR"
  ) {
    return false;
  }
  const msg = err instanceof Error ? err.message : String(err ?? "");
  return /\b(503|429|408|504)\b|timeout|timed out|batas waktu|sibuk|padat|terlalu banyak permintaan|overloaded|rate.?limit|service unavailable/i.test(
    msg
  );
}

function sleepWithSignal(ms: number, signal: AbortSignal): Promise<void> {
  if (signal.aborted) {
    return Promise.reject(new DOMException("Aborted", "AbortError"));
  }
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      window.clearTimeout(timer);
      reject(new DOMException("Aborted", "AbortError"));
    };
    const timer = window.setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

export default function App() {
  // Placeholder seed shown until the async IndexedDB load resolves on mount.
  const [sessions, setSessions] = useState<EvaluationSession[]>(() =>
    normalizeSessions(INITIAL_SESSIONS)
  );
  const [scripts, setScripts] = useState<ScriptFile[]>(INITIAL_SCRIPTS);
  const [settings, setSettings] = useState<AppSettings>(() => {
    const storedV4 = loadFromStorage<Partial<AppSettings> | null>(STORAGE_KEYS.settings, null);
    const stored = storedV4 ?? loadFromStorage<Partial<AppSettings>>(STORAGE_KEYS.legacySettings, {});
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
  const activeSessionIdRef = useRef<string | null>(activeSessionId);
  useEffect(() => {
    activeSessionIdRef.current = activeSessionId;
  }, [activeSessionId]);
  const storageLoadedRef = useRef(false);

  const [modalOpen, setModalOpen] = useState(false);
  const [modalTab, setModalTab] = useState<"skrip" | "pengaturan">("skrip");
  const [localMessages, setLocalMessages] = useState<FollowUpMessage[]>([]);
  const [settingsCategoryRequest, setSettingsCategoryRequest] =
    useState<"kunci" | null>(null);
  const [geminiCheckOpen, setGeminiCheckOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [composerText, setComposerText] = useState("");
  const [selectedRole] = useState<RoleOption>("Otomatis");
  const [roleDropdownOpen, setRoleDropdownOpen] = useState(false);
  const [prankModelName, setPrankModelName] = useState<string | null>(null);
  const [pricingOpen, setPricingOpen] = useState(false);
  const [selectedLockedModel, setSelectedLockedModel] = useState<string | null>(null);
  const [attachedFile, setAttachedFile] = useState<File | null>(null);
  const [attachedDuration, setAttachedDuration] = useState<string | undefined>(undefined);
  const [draggingMedia, setDraggingMedia] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [submitLabel, setSubmitLabel] = useState("Menilai roleplay...");
  const [pendingTurn, setPendingTurn] = useState<{
    type: "eval" | "followup";
    text: string;
    fileName?: string;
    duration?: string;
    fileKind?: "video" | "audio";
  } | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [noticeBanner, setNoticeBanner] = useState<string | null>(null);
  const [audioFallbackPrompt, setAudioFallbackPrompt] = useState<{
    file: File;
    duration?: string;
    note: string;
    errorMessage: string;
  } | null>(null);
  const [failedEvaluations, setFailedEvaluations] = useState<FailedEvaluationItem[]>([]);
  // Satu notifikasi kegagalan API dalam satu waktu (mencegah duplikat):
  // kuota semua kunci habis, atau API Key tidak valid tanpa alternatif.
  const [apiFailure, setApiFailure] = useState<ApiFailureKind | null>(null);
  const retryContextRef = useRef<{
    type: "eval" | "followup";
    sessionId: string | null;
  } | null>(null);

  const openApiSettings = () => {
    setModalTab("pengaturan");
    setSettingsCategoryRequest("kunci");
    setModalOpen(true);
  };

  /** Petakan galat akhir ke banner kegagalan API; true bila banner ditampilkan. */
  const applyApiFailure = (err: unknown, type: "eval" | "followup"): boolean => {
    const kind = getApiErrorKind(err);
    if (kind === "QUOTA_EXHAUSTED") {
      retryContextRef.current = {
        type,
        sessionId: type === "followup" ? activeSessionId : null,
      };
      setApiFailure("QUOTA_EXHAUSTED");
      return true;
    }
    if (kind === "INVALID_KEY" || kind === "PERMISSION_OR_BILLING_ERROR") {
      setApiFailure("INVALID_KEY");
      return true;
    }
    return false;
  };

  const [headerWaCopied, setHeaderWaCopied] = useState(false);
  const [cardWaCopied, setCardWaCopied] = useState(false);

  const mediaInputRef = useRef<HTMLInputElement | null>(null);
  const mainRef = useRef<HTMLElement | null>(null);
  const threadEndRef = useRef<HTMLDivElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const activeRunIdRef = useRef(0);
  const attachTokenRef = useRef(0);
  const lastDraftRef = useRef<{ text: string; file?: File | null; duration?: string } | null>(null);
  const lastStatusChangeRef = useRef<number>(Date.now());
  const [elapsedSeconds, setElapsedSeconds] = useState(0);

  const PULL_REFRESH_THRESHOLD = 64;
  const [pullDistance, setPullDistance] = useState(0);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const pullActiveRef = useRef(false);
  const pullStartYRef = useRef(0);
  const pullStartXRef = useRef(0);
  const pullDistanceRef = useRef(0);

  const isMobileKeyboardOpen = (): boolean => {
    const active = document.activeElement as HTMLElement | null;
    if (
      active &&
      (active.tagName === "INPUT" ||
        active.tagName === "TEXTAREA" ||
        active.tagName === "SELECT" ||
        active.isContentEditable)
    ) {
      return true;
    }
    const vv = window.visualViewport;
    if (vv && window.innerHeight - vv.height > 120) {
      return true;
    }
    return false;
  };

  const resetPullToRefresh = () => {
    pullActiveRef.current = false;
    pullDistanceRef.current = 0;
    setPullDistance(0);
  };

  const handleMainTouchStart = (e: React.TouchEvent<HTMLElement>) => {
    if (
      isRefreshing ||
      submitting ||
      modalOpen ||
      mobileMenuOpen ||
      geminiCheckOpen ||
      pricingOpen ||
      Boolean(prankModelName) ||
      e.touches.length !== 1 ||
      isMobileKeyboardOpen()
    ) {
      resetPullToRefresh();
      return;
    }
    const mainEl = mainRef.current;
    if (!mainEl || mainEl.scrollTop > 0) {
      resetPullToRefresh();
      return;
    }
    const target = e.target as HTMLElement | null;
    if (
      target?.closest(
        "input, textarea, select, button, a, summary, [contenteditable='true']"
      )
    ) {
      resetPullToRefresh();
      return;
    }
    pullActiveRef.current = true;
    pullStartYRef.current = e.touches[0].clientY;
    pullStartXRef.current = e.touches[0].clientX;
    pullDistanceRef.current = 0;
  };

  const handleMainTouchMove = (e: React.TouchEvent<HTMLElement>) => {
    if (!pullActiveRef.current || isRefreshing || e.touches.length !== 1) return;
    const mainEl = mainRef.current;
    if (!mainEl || mainEl.scrollTop > 0 || isMobileKeyboardOpen()) {
      resetPullToRefresh();
      return;
    }
    const deltaY = e.touches[0].clientY - pullStartYRef.current;
    const deltaX = e.touches[0].clientX - pullStartXRef.current;
    if (deltaY <= 0 || Math.abs(deltaX) > Math.abs(deltaY)) {
      pullDistanceRef.current = 0;
      setPullDistance(0);
      return;
    }
    const nextDistance = Math.min(96, Math.round(deltaY * 0.5));
    pullDistanceRef.current = nextDistance;
    setPullDistance(nextDistance);
  };

  const handleMainTouchEnd = () => {
    if (!pullActiveRef.current) return;
    const reachedThreshold = pullDistanceRef.current >= PULL_REFRESH_THRESHOLD;
    pullActiveRef.current = false;
    if (reachedThreshold && !isRefreshing && !isMobileKeyboardOpen()) {
      setIsRefreshing(true);
      setPullDistance(PULL_REFRESH_THRESHOLD);
      window.location.reload();
      return;
    }
    pullDistanceRef.current = 0;
    setPullDistance(0);
  };

  const updateStatus = (message: string) => {
    lastStatusChangeRef.current = Date.now();
    setSubmitLabel(message);
  };

  useEffect(() => {
    if (!submitting) {
      setElapsedSeconds(0);
      return;
    }
    const startedAt = Date.now();
    lastStatusChangeRef.current = startedAt;
    setElapsedSeconds(0);

    const timer = window.setInterval(() => {
      const now = Date.now();
      const totalSec = Math.floor((now - startedAt) / 1000);
      setElapsedSeconds(totalSec);

      if (pendingTurn?.type === "eval" && pendingTurn.fileName) {
        const idleMs = now - lastStatusChangeRef.current;
        if (totalSec >= 40 && idleMs >= 15000) {
          setSubmitLabel((prev) =>
            prev === "Tinggal merapikan transkrip & format WhatsApp-nya nih..."
              ? prev
              : "Tinggal merapikan transkrip & format WhatsApp-nya nih..."
          );
        } else if (totalSec >= 20 && idleMs >= 15000) {
          setSubmitLabel((prev) =>
            prev === "Masih ngecek salam, checklist, sama waktu layanan (SLA), bentar ya..." ||
            prev === "Tinggal merapikan transkrip & format WhatsApp-nya nih..."
              ? prev
              : "Masih ngecek salam, checklist, sama waktu layanan (SLA), bentar ya..."
          );
        }
      }
    }, 1000);

    return () => window.clearInterval(timer);
  }, [submitting, pendingTurn?.type, pendingTurn?.fileName]);

  const isAbortError = (err: unknown): boolean => {
    if (err instanceof Error) {
      return (
        err.name === "AbortError" ||
        /dibatalkan|aborted/i.test(err.message)
      );
    }
    return false;
  };

  const handleStop = () => {
    const draft = lastDraftRef.current;
    lastDraftRef.current = null;
    activeRunIdRef.current += 1;
    if (localReplyTimerRef.current !== null) {
      window.clearTimeout(localReplyTimerRef.current);
      localReplyTimerRef.current = null;
    }
    abortRef.current?.abort();
    abortRef.current = null;
    setPendingTurn(null);
    setSubmitting(false);
    if (draft) {
      setComposerText((prev) => (prev.trim() ? prev : draft.text));
      if (draft.file) {
        setAttachedFile((prev) => prev ?? draft.file ?? null);
        if (draft.duration) {
          setAttachedDuration((prev) => prev ?? draft.duration);
        }
      }
    }
    setNoticeBanner("Proses dihentikan.");
  };
  const roleDropdownRef = useRef<HTMLDivElement | null>(null);
  const localReplyTimerRef = useRef<number | null>(null);
  const lastLocalReplyKeyRef = useRef<string | undefined>(undefined);

  // Load sessions/scripts/failed queue from IndexedDB (migrating localStorage data once)
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const [storedSessions, storedScripts, storedFailed] = await Promise.all([
        loadStoredSessions(),
        loadStoredScripts(),
        loadStoredFailedEvaluations(),
      ]);
      if (cancelled) return;
      const nextSessions = normalizeSessions(storedSessions ?? INITIAL_SESSIONS);
      setSessions(nextSessions);
      setScripts(storedScripts ?? INITIAL_SCRIPTS);
      if (storedFailed && storedFailed.length > 0) {
        setFailedEvaluations(
          storedFailed.map((item) => ({
            ...item,
            role: item.role as RoleOption,
            file: null,
          }))
        );
      }
      let restoredId: string | null = null;
      try {
        const savedId = window.sessionStorage.getItem("bri_active_session_id");
        if (savedId && nextSessions.some((s) => s.id === savedId)) {
          restoredId = savedId;
        }
      } catch {
        // Ignore restricted sessionStorage errors
      }
      setActiveSessionId(restoredId);
      storageLoadedRef.current = true;
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Persist active session only within the current tab (restores on refresh, clears on close)
  useEffect(() => {
    if (!storageLoadedRef.current) return;
    try {
      if (activeSessionId) {
        window.sessionStorage.setItem("bri_active_session_id", activeSessionId);
      } else {
        window.sessionStorage.removeItem("bri_active_session_id");
      }
    } catch {
      // Ignore restricted sessionStorage errors
    }
  }, [activeSessionId]);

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
    if (!storageLoadedRef.current) return;
    const serializable: StoredFailedEvaluation[] = failedEvaluations.map(
      ({ file: _file, ...meta }) => meta
    );
    void saveStoredFailedEvaluations(serializable).catch(() => {});
  }, [failedEvaluations]);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEYS.settings, JSON.stringify(settings));
    } catch {
      // Ignore quota errors
    }
  }, [settings]);

  useEffect(() => {
    document.documentElement.dataset.theme = settings.theme ?? "light";
  }, [settings.theme]);

  // Close role dropdown on outside click
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest?.("[data-role-dropdown]")) return;
      setRoleDropdownOpen(false);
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
  const canEvaluate = hasDirectKey;

  // Konfigurasi API Key berubah (mis. diperbaiki di Pengaturan): banner
  // kegagalan lama tidak lagi relevan.
  const apiKeysFingerprint = useMemo(
    () =>
      [
        ...geminiApiKeys,
        ...openRouterApiKeys.map((k) => `or:${k}`),
        ...freeAiApiKeys.map((k) => `fa:${k}`),
      ].join("\n"),
    [geminiApiKeys, openRouterApiKeys, freeAiApiKeys]
  );
  const firstFingerprintRef = useRef(apiKeysFingerprint);
  const prevHasDirectKeyRef = useRef(hasDirectKey);
  useEffect(() => {
    if (firstFingerprintRef.current === apiKeysFingerprint) return;
    firstFingerprintRef.current = apiKeysFingerprint;
    setApiFailure(null);
    if (!prevHasDirectKeyRef.current && hasDirectKey) {
      setNoticeBanner(MSG_KEY_SAVED);
    }
    prevHasDirectKeyRef.current = hasDirectKey;
  }, [apiKeysFingerprint, hasDirectKey]);
  const localHealth: HealthStatus = useMemo(
    () => ({
      ok: hasDirectKey,
      geminiConfigured: hasDirectKey,
      model: "gemini-4-hydrogen",
    }),
    [hasDirectKey]
  );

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

  // Tie the app shell height and top offset to the live visual viewport so the
  // composer stays pinned right above the mobile virtual keyboard without
  // scrolling the whole document.
  useEffect(() => {
    const root = document.documentElement;
    const visualViewport = window.visualViewport;
    let rafId: number | null = null;
    let lastHeight = 0;

    const applyViewportMetrics = () => {
      rafId = null;
      const height = Math.round(visualViewport ? visualViewport.height : window.innerHeight);
      const offsetTop = visualViewport
        ? Math.max(0, Math.round(visualViewport.offsetTop))
        : 0;

      root.style.setProperty("--app-viewport-height", `${height}px`);
      root.style.setProperty("--app-viewport-offset-top", `${offsetTop}px`);

      // When the viewport shrinks (e.g. mobile keyboard opens), keep the latest
      // messages visible only if the user was already near the bottom.
      const mainEl = mainRef.current;
      if (mainEl && lastHeight > 0 && height < lastHeight) {
        const distanceFromBottom = mainEl.scrollHeight - mainEl.scrollTop - mainEl.clientHeight;
        if (distanceFromBottom < 140) {
          threadEndRef.current?.scrollIntoView({ behavior: "auto", block: "end" });
        }
      }
      lastHeight = height;
    };

    const scheduleSync = () => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(applyViewportMetrics);
    };

    applyViewportMetrics();
    window.addEventListener("resize", scheduleSync);
    if (visualViewport) {
      visualViewport.addEventListener("resize", scheduleSync);
      visualViewport.addEventListener("scroll", scheduleSync);
    }

    return () => {
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
      }
      window.removeEventListener("resize", scheduleSync);
      if (visualViewport) {
        visualViewport.removeEventListener("resize", scheduleSync);
        visualViewport.removeEventListener("scroll", scheduleSync);
      }
      root.style.removeProperty("--app-viewport-height");
      root.style.removeProperty("--app-viewport-offset-top");
    };
  }, []);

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
    const mime = file.type?.trim().toLowerCase() ?? "";
    const isMediaMime = mime.startsWith("video/") || mime.startsWith("audio/");
    const isFallbackMime = mime === "" || mime === "application/octet-stream";

    if (!isMediaMime) {
      if (!isFallbackMime || !ALLOWED_MEDIA_EXTENSIONS.test(file.name)) {
        setErrorBanner(MSG_UNSUPPORTED_MEDIA);
        return;
      }
      let hasValidHeader = false;
      try {
        const bytes = new Uint8Array(await file.slice(0, 16).arrayBuffer());
        const isFtyp =
          bytes.length >= 8 &&
          bytes[4] === 0x66 &&
          bytes[5] === 0x74 &&
          bytes[6] === 0x79 &&
          bytes[7] === 0x70;
        const isId3 =
          bytes.length >= 3 &&
          bytes[0] === 0x49 &&
          bytes[1] === 0x44 &&
          bytes[2] === 0x33;
        const isMp3Sync =
          bytes.length >= 2 && bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0;
        const isRiffWav =
          bytes.length >= 12 &&
          bytes[0] === 0x52 &&
          bytes[1] === 0x49 &&
          bytes[2] === 0x46 &&
          bytes[3] === 0x46 &&
          bytes[8] === 0x57 &&
          bytes[9] === 0x41 &&
          bytes[10] === 0x56 &&
          bytes[11] === 0x45;
        const isOgg =
          bytes.length >= 4 &&
          bytes[0] === 0x4f &&
          bytes[1] === 0x67 &&
          bytes[2] === 0x67 &&
          bytes[3] === 0x53;
        const isEbml =
          bytes.length >= 4 &&
          bytes[0] === 0x1a &&
          bytes[1] === 0x45 &&
          bytes[2] === 0xdf &&
          bytes[3] === 0xa3;
        const isAdts =
          bytes.length >= 2 &&
          bytes[0] === 0xff &&
          (bytes[1] === 0xf1 || bytes[1] === 0xf9);
        hasValidHeader =
          isFtyp || isId3 || isMp3Sync || isRiffWav || isOgg || isEbml || isAdts;
      } catch {
        hasValidHeader = false;
      }
      if (!hasValidHeader) {
        setErrorBanner(MSG_UNSUPPORTED_MEDIA);
        return;
      }
    }
    // Batas 25 MB hanya untuk jalur server; kunci sendiri melewati batas itu.
    if (!hasDirectKey && file.size > 25 * 1024 * 1024) {
      setErrorBanner(
        "Ukuran file video/audio melebihi 25 MB. Kompres video atau gunakan file yang lebih ringan."
      );
      return;
    }
    const token = ++attachTokenRef.current;
    setAttachedFile(file);
    setAttachedDuration(undefined);
    const dur = await detectMediaDuration(file);
    if (attachTokenRef.current !== token) return;
    setAttachedDuration(dur);
  };

  const handleCopyWa = async (source: "header" | "card") => {
    if (!activeSession) return;
    const text = formatWhatsAppSummary(activeSession, settings.includeTimestampsInWa);
    try {
      await navigator.clipboard.writeText(text);
      if (source === "header") {
        setHeaderWaCopied(true);
        window.setTimeout(() => setHeaderWaCopied(false), 1500);
      } else {
        setCardWaCopied(true);
        window.setTimeout(() => setCardWaCopied(false), 1500);
      }
    } catch {
      setErrorBanner(
        "Gagal menyalin ringkasan WhatsApp. Coba salin manual dari kartu hasil."
      );
    }
  };

  const scrollThreadToBottom = (behavior: ScrollBehavior = "smooth") => {
    window.setTimeout(() => {
      window.requestAnimationFrame(() => {
        threadEndRef.current?.scrollIntoView({ behavior, block: "end" });
      });
    }, 40);
  };

  const pushNoKeyReply = (opts: {
    text: string;
    file: File | null;
    duration?: string;
    targetSessionId: string | null;
  }) => {
    const now = Date.now();
    const attachmentKind: "video" | "audio" | undefined = opts.file
      ? opts.file.type.startsWith("audio/") ||
        /\.(mp3|wav|m4a|ogg|aac)$/i.test(opts.file.name)
        ? "audio"
        : "video"
      : undefined;
    const userMsg: FollowUpMessage = {
      id: `local-u-${now}-${Math.random().toString(36).slice(2, 6)}`,
      sender: "user",
      text: opts.text,
      createdAt: now,
      attachmentName: opts.file?.name,
      attachmentDuration: opts.duration,
      attachmentKind,
    };
    const assistantMsg: FollowUpMessage = {
      id: `local-a-${now + 1}-${Math.random().toString(36).slice(2, 6)}`,
      sender: "assistant",
      text: MSG_NO_KEY_REPLY,
      createdAt: now + 1,
      action: "open_api_settings",
    };
    if (opts.targetSessionId) {
      setSessions((prev) =>
        prev.map((s) =>
          s.id === opts.targetSessionId
            ? { ...s, followUps: [...s.followUps, userMsg, assistantMsg] }
            : s
        )
      );
    } else {
      setLocalMessages((prev) => [...prev, userMsg, assistantMsg]);
    }
    attachTokenRef.current += 1;
    setComposerText("");
    setAttachedFile(null);
    setAttachedDuration(undefined);
    scrollThreadToBottom("smooth");
  };

  const handleNewEvaluation = () => {
    lastDraftRef.current = null;
    if (localReplyTimerRef.current !== null) {
      window.clearTimeout(localReplyTimerRef.current);
      localReplyTimerRef.current = null;
    }
    lastLocalReplyKeyRef.current = undefined;
    attachTokenRef.current += 1;
    activeSessionIdRef.current = null;
    setActiveSessionId(null);
    setPendingTurn(null);
    try {
      window.sessionStorage.removeItem("bri_active_session_id");
    } catch {
      // Ignore restricted sessionStorage errors
    }
    setLocalMessages([]);
    setErrorBanner(null);
    setNoticeBanner(null);
    setAudioFallbackPrompt(null);
    setApiFailure(null);
    setComposerText("");
    setAttachedFile(null);
    setAttachedDuration(undefined);
  };

  const handleRenameSession = (id: string, newTitle: string) => {
    const trimmed = newTitle.trim();
    if (!trimmed) return;
    setSessions((prev) =>
      prev.map((s) =>
        s.id === id ? { ...s, sidebarLabel: trimmed, headerTitle: trimmed } : s
      )
    );
  };

  const handleDeleteSession = (id: string) => {
    const remaining = sessions.filter((s) => s.id !== id);
    if (activeSessionId === id) {
      try {
        window.sessionStorage.removeItem("bri_active_session_id");
      } catch {
        // Ignore restricted sessionStorage errors
      }
      const idx = sessions.findIndex((s) => s.id === id);
      const fallback = remaining[idx] ?? remaining[idx - 1] ?? null;
      setActiveSessionId(fallback ? fallback.id : null);
      setErrorBanner(null);
      setNoticeBanner(null);
    }
    setSessions(remaining);
  };

  const handleSubmit = async (
    e?: React.FormEvent,
    options?: { skipAudioExtraction?: boolean }
  ) => {
    if (e) e.preventDefault();
    const trimmed = composerText.trim();
    if (submitting) return;
    if (!trimmed && !attachedFile) return;

    setErrorBanner(null);
    setNoticeBanner(null);
    setAudioFallbackPrompt(null);
    setApiFailure(null);

    // If API Key is not configured, reply locally in the chat thread instead of calling any API.
    if (!canEvaluate) {
      const targetSessionId = activeSession ? activeSession.id : null;
      pushNoKeyReply({
        text: trimmed || (attachedFile ? "Lampiran dikirim." : ""),
        file: attachedFile,
        duration: attachedDuration,
        targetSessionId,
      });
      return;
    }

    // If inside an active session AND no new media attached -> send follow-up Q&A
    if (activeSession && !attachedFile) {
      const userText = trimmed;
      const userMsgId = `fu-u-${Date.now()}`;
      lastDraftRef.current = { text: userText };
      setPendingTurn({ type: "followup", text: userText });
      setComposerText("");
      setSubmitting(true);
      setSubmitLabel("Mencari jawaban dari hasil evaluasi...");
      window.setTimeout(() => {
        threadEndRef.current?.scrollIntoView({ behavior: "smooth" });
      }, 50);

      const runId = ++activeRunIdRef.current;
      const isStale = () => runId !== activeRunIdRef.current;
      const onRunStatus = (message: string) => {
        if (!isStale()) updateStatus(message);
      };
      const controller = new AbortController();
      abortRef.current = controller;

      try {
        const activeScriptList = scripts
          .filter((s) => s.active)
          .map((s) => ({ name: s.name, content: s.content }));
        let answer: string;
        const answerWithGemini = async (): Promise<string> => {
          if (controller.signal.aborted || isStale()) {
            throw new DOMException("Aborted", "AbortError");
          }
          if (!hasDirectKey) {
            throw new Error(MSG_NO_KEY);
          }
          return followUpDirect({
            apiKey: geminiApiKeys[0],
            apiKeys: geminiApiKeys,
            evaluation: activeSession.evaluation,
            question: userText,
            activeScripts: activeScriptList,
            onStatus: onRunStatus,
            signal: controller.signal,
          });
        };

        const canUseFreeAi =
          Boolean(settings.enableFreeAiFollowUp) && freeAiApiKeys.length > 0;

        const answerWithFreeAi = async (): Promise<string> => {
          if (controller.signal.aborted || isStale()) {
            throw new DOMException("Aborted", "AbortError");
          }
          return followUpWithFreeAi({
            apiKey: freeAiApiKeys[0],
            apiKeys: freeAiApiKeys,
            settings,
            session: activeSession,
            scripts: activeScriptList,
            question: userText,
            onStatus: onRunStatus,
            signal: controller.signal,
          });
        };

        if (openRouterApiKeys.length > 0) {
          try {
            answer = await followUpWithOpenRouter({
              apiKey: openRouterApiKeys[0],
              apiKeys: openRouterApiKeys,
              settings,
              session: activeSession,
              scripts: activeScriptList,
              question: userText,
              onStatus: onRunStatus,
              signal: controller.signal,
            });
          } catch (err) {
            if (controller.signal.aborted || isStale() || isAbortError(err)) throw err;
            if (canUseFreeAi) {
              onRunStatus("NVIDIA Nemotron 3.5 lagi sibuk, pindah ke FreeAI ya...");
              try {
                answer = await answerWithFreeAi();
              } catch (freeAiErr) {
                if (controller.signal.aborted || isStale() || isAbortError(freeAiErr)) {
                  throw freeAiErr;
                }
                onRunStatus("FreeAI lagi sibuk, pindah ke Gemini 4 Hydrogen ya...");
                answer = await answerWithGemini();
              }
            } else {
              answer = await answerWithGemini();
            }
          }
        } else if (canUseFreeAi) {
          try {
            answer = await answerWithFreeAi();
          } catch (freeAiErr) {
            if (controller.signal.aborted || isStale() || isAbortError(freeAiErr)) {
              throw freeAiErr;
            }
            onRunStatus("FreeAI lagi sibuk, pindah ke Gemini 4 Hydrogen ya...");
            answer = await answerWithGemini();
          }
        } else {
          answer = await answerWithGemini();
        }

        if (isStale()) return;
        if (controller.signal.aborted) {
          setComposerText(userText);
          setNoticeBanner("Proses dihentikan.");
          return;
        }

        setSessions((prev) =>
          prev.map((s) =>
            s.id === activeSession.id
              ? {
                  ...s,
                  followUps: [
                    ...s.followUps,
                    { id: userMsgId, sender: "user", text: userText, createdAt: Date.now() },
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
        if (isStale()) return;
        setComposerText(userText);
        if (controller.signal.aborted || isAbortError(err)) {
          setNoticeBanner("Proses dihentikan.");
        } else if (!applyApiFailure(err, "followup")) {
          setErrorBanner(
            err instanceof Error
              ? err.message
              : "Terjadi kesalahan saat mengirim pertanyaan."
          );
        }
      } finally {
        if (!isStale()) {
          lastDraftRef.current = null;
          if (abortRef.current === controller) abortRef.current = null;
          setPendingTurn(null);
          setSubmitting(false);
        }
      }
      return;
    }

    // No-video local Pre-AI reply engine for casual/short/off-topic messages (zero API waste)
    if (!attachedFile && !isLikelyTranscript(trimmed)) {
      const now = Date.now();
      const userMsg: FollowUpMessage = {
        id: `local-u-${now}`,
        sender: "user",
        text: trimmed,
        createdAt: now,
      };
      const localResult = generateLocalReply(trimmed, {
        activeScriptCount: activeScriptsCount,
        activeScriptsCount,
        hasFailedQueue: failedEvaluations.length > 0,
        lastReplyKey: lastLocalReplyKeyRef.current,
        hasApiKey: hasDirectKey,
        sessionCount: sessions.length,
        fastModeAudioOnly: Boolean(settings.fastModeAudioOnly),
        unitName: settings.unitName || undefined,
        slaLimit: settings.slaLimit || undefined,
      });
      lastLocalReplyKeyRef.current = localResult.key;

      const runId = ++activeRunIdRef.current;
      if (localReplyTimerRef.current !== null) {
        window.clearTimeout(localReplyTimerRef.current);
      }

      setLocalMessages((prev) => [...prev, userMsg]);
      setComposerText("");
      setSubmitting(true);
      setSubmitLabel("Menulis balasan...");
      scrollThreadToBottom("smooth");

      const typingDelayMs = 350 + Math.floor(Math.random() * 300);
      localReplyTimerRef.current = window.setTimeout(() => {
        localReplyTimerRef.current = null;
        if (runId !== activeRunIdRef.current) return;
        const replyNow = Date.now();
        const assistantMsg: FollowUpMessage = {
          id: `local-a-${replyNow}`,
          sender: "assistant",
          text: localResult.reply,
          createdAt: replyNow,
        };
        setLocalMessages((prev) => [...prev, assistantMsg]);
        setSubmitting(false);
        scrollThreadToBottom("smooth");
      }, typingDelayMs);
      return;
    }

    // Otherwise -> run a NEW roleplay evaluation

    const fileToSend = attachedFile;
    const durToSend = attachedDuration;
    const rawInputText = trimmed;
    const noteToSend = trimmed || "Tolong evaluasi roleplay ini sesuai skrip aktif BRI.";
    const roleToSend = selectedRole;
    const runId = ++activeRunIdRef.current;
    const isStale = () => runId !== activeRunIdRef.current;
    const onRunStatus = (message: string) => {
      if (!isStale()) updateStatus(message);
    };
    const controller = new AbortController();
    abortRef.current = controller;

    const startTime = Date.now();
    const targetSessionId = `sess-${startTime}`;
    const initialTitle = formatRoleplayTitle(roleToSend);
    const analyzingSession: EvaluationSession = {
      id: targetSessionId,
      group: getGroupForTimestamp(startTime),
      sidebarLabel: initialTitle,
      headerTitle: initialTitle,
      createdAt: startTime,
      attachmentName: fileToSend?.name,
      attachmentDuration: durToSend,
      attachmentKind: fileToSend
        ? fileToSend.type.startsWith("audio/")
          ? "audio"
          : "video"
        : "text",
      selectedRole: roleToSend,
      userNote: noteToSend,
      evaluation: createPlaceholderEvaluation(
        roleToSend,
        settings.unitName || "Unit Sukorame",
        durToSend || "00:00"
      ),
      followUps: [],
      workflowStatus: "analyzing",
    };

    attachTokenRef.current += 1;
    lastDraftRef.current = { text: rawInputText, file: fileToSend, duration: durToSend };
    setSessions((prev) => [analyzingSession, ...prev]);
    activeSessionIdRef.current = targetSessionId;
    setActiveSessionId(targetSessionId);
    setPendingTurn(null);
    setComposerText("");
    setAttachedFile(null);
    setAttachedDuration(undefined);
    setSubmitting(true);
    setSubmitLabel(
      fileToSend
        ? settings.fastModeAudioOnly
          ? "Menilai suara & skrip aktif..."
          : "Menganalisis video, suara & skrip aktif..."
        : "Menilai skenario berdasarkan skrip aktif..."
    );
    window.setTimeout(() => {
      threadEndRef.current?.scrollIntoView({ behavior: "smooth" });
    }, 50);

    const activeScriptList = scripts
      .filter((s) => s.active)
      .map((s) => ({ name: s.name, content: s.content }));
    let attemptCount = 0;

    const removeAnalyzingSession = () => {
      setSessions((prev) => prev.filter((s) => s.id !== targetSessionId));
      if (activeSessionIdRef.current === targetSessionId) {
        activeSessionIdRef.current = null;
        setActiveSessionId(null);
      }
    };

    try {
      if (!hasDirectKey) {
        throw new Error(MSG_NO_KEY);
      }
      let mediaToSend: File | null = fileToSend;
      const isVideoUpload = Boolean(
        fileToSend &&
          (fileToSend.type.startsWith("video/") ||
            (!fileToSend.type && /\.(mp4|mov|webm|mkv)$/i.test(fileToSend.name)))
      );
      if (
        !options?.skipAudioExtraction &&
        settings.fastModeAudioOnly &&
        isVideoUpload &&
        fileToSend &&
        canUseDesktopAudioExtraction()
      ) {
        try {
          const { isDesktopCapable, extractAudioOnDesktop } = await import(
            "./services/audioExtractor"
          );
          if (isDesktopCapable()) {
            onRunStatus("Mengekstrak audio dari video (Mode Cepat desktop)...");
            mediaToSend = await extractAudioOnDesktop(fileToSend, {
              onStatus: onRunStatus,
              signal: controller.signal,
            });
          }
        } catch (extractErr) {
          if (controller.signal.aborted || isStale() || isAbortError(extractErr)) {
            throw extractErr;
          }
          removeAnalyzingSession();
          setComposerText(rawInputText);
          setAttachedFile(fileToSend);
          setAttachedDuration(durToSend);
          setAudioFallbackPrompt({
            file: fileToSend,
            duration: durToSend,
            note: rawInputText,
            errorMessage:
              "Audio belum berhasil diekstrak dari video ini. Pilih kirim video utuh (penilaian tetap fokus ke suara & skrip) atau batalkan.",
          });
          return;
        }
      }
      if (isStale() || controller.signal.aborted) {
        removeAnalyzingSession();
        if (isStale()) return;
        setComposerText(rawInputText);
        setAttachedFile(fileToSend);
        setAttachedDuration(durToSend);
        setNoticeBanner("Proses dihentikan.");
        return;
      }

      let evaluation: EvaluationResult | null = null;
      for (let retryIdx = 0; retryIdx <= MAX_EVAL_AUTO_RETRIES; retryIdx += 1) {
        attemptCount = retryIdx + 1;
        try {
          evaluation = await evaluateRoleplayDirect({
            apiKey: geminiApiKeys[0],
            apiKeys: geminiApiKeys,
            media: mediaToSend,
            mediaName: mediaToSend?.name,
            mediaMimeType: mediaToSend?.type,
            note: noteToSend,
            role: roleToSend,
            activeScripts: activeScriptList,
            unitName: settings.unitName || "Unit Sukorame",
            slaLimit: settings.slaLimit || "02:00",
            durationHint: durToSend,
            audioOnlyFastMode: settings.fastModeAudioOnly,
            onStatus: onRunStatus,
            signal: controller.signal,
          });
          break;
        } catch (attemptErr) {
          if (isStale() || controller.signal.aborted || isAbortError(attemptErr)) {
            throw attemptErr;
          }
          if (retryIdx < MAX_EVAL_AUTO_RETRIES && isRetryableEvalError(attemptErr)) {
            const delayMs = EVAL_RETRY_BACKOFF_MS[retryIdx] ?? 3500;
            onRunStatus(
              `Server sedang padat, mencoba ulang (${retryIdx + 1}/${MAX_EVAL_AUTO_RETRIES})...`
            );
            await sleepWithSignal(delayMs, controller.signal);
            if (isStale()) return;
            continue;
          }
          throw attemptErr;
        }
      }
      if (!evaluation) {
        throw new Error("Evaluasi belum menghasilkan data. Silakan coba lagi.");
      }
      if (isStale()) {
        removeAnalyzingSession();
        return;
      }
      if (controller.signal.aborted) {
        removeAnalyzingSession();
        setComposerText(rawInputText);
        setAttachedFile(fileToSend);
        setAttachedDuration(durToSend);
        setNoticeBanner("Proses dihentikan.");
        return;
      }

      const roleplayTitle = formatRoleplayTitle(evaluation.role || roleToSend);
      const isViewingTarget = activeSessionIdRef.current === targetSessionId;
      setSessions((prev) =>
        prev.map((s) =>
          s.id === targetSessionId
            ? {
                ...s,
                sidebarLabel: roleplayTitle,
                headerTitle: roleplayTitle,
                attachmentDuration: durToSend || evaluation.duration,
                selectedRole: evaluation.role || roleToSend,
                evaluation,
                workflowStatus: isViewingTarget ? "done" : "unread",
                errorMessage: undefined,
              }
            : s
        )
      );
      if (isViewingTarget) {
        window.setTimeout(() => {
          threadEndRef.current?.scrollIntoView({ behavior: "smooth" });
        }, 80);
      }
    } catch (err) {
      removeAnalyzingSession();
      if (isStale()) return;
      if (activeSessionIdRef.current === null) {
        setComposerText(rawInputText);
        setAttachedFile(fileToSend);
        setAttachedDuration(durToSend);
      }
      if (controller.signal.aborted || isAbortError(err)) {
        setNoticeBanner("Proses dihentikan.");
      } else {
        const errorMessage =
          err instanceof Error
            ? err.message
            : "Terjadi kesalahan saat mengevaluasi roleplay.";
        const failedItem: FailedEvaluationItem = {
          id: `fail-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          rawInputText,
          noteToSend,
          file: fileToSend,
          fileName: fileToSend?.name,
          duration: durToSend,
          role: roleToSend,
          activeScripts: activeScriptList,
          errorMessage,
          attempts: Math.max(1, attemptCount),
          failedAt: Date.now(),
          skipAudioExtraction: options?.skipAudioExtraction,
        };
        setFailedEvaluations((prev) => [failedItem, ...prev]);
        if (!applyApiFailure(err, "eval")) {
          setErrorBanner(errorMessage);
        }
      }
    } finally {
      if (!isStale()) {
        lastDraftRef.current = null;
        if (abortRef.current === controller) abortRef.current = null;
        setPendingTurn(null);
        setSubmitting(false);
      }
    }
  };

  // Selalu pegang handleSubmit terbaru agar "Coba lagi" memakai state hasil
  // kegagalan (teks/lampiran yang dipulihkan) dan sesi yang benar.
  const handleSubmitRef = useRef(handleSubmit);
  handleSubmitRef.current = handleSubmit;

  const handleRetryApiFailure = () => {
    setApiFailure(null);
    const ctx = retryContextRef.current;
    if (ctx?.type === "followup" && ctx.sessionId && ctx.sessionId !== activeSessionId) {
      setActiveSessionId(ctx.sessionId);
    } else if (ctx?.type === "eval" && activeSession) {
      setActiveSessionId(null);
    }
    window.setTimeout(() => {
      void handleSubmitRef.current();
    }, 50);
  };

  const handleRetryFailedEvaluations = async () => {
    if (submitting || failedEvaluations.length === 0) return;
    if (!canEvaluate) {
      setErrorBanner(MSG_NO_KEY);
      return;
    }

    setErrorBanner(null);
    setNoticeBanner(null);
    setAudioFallbackPrompt(null);
    setApiFailure(null);

    const allQueued = [...failedEvaluations];
    const missingFileItems = allQueued.filter((item) => item.fileName && !item.file);
    const queue = allQueued.filter((item) => !item.fileName || item.file);
    if (missingFileItems.length > 0 && queue.length === 0) {
      const first = missingFileItems[0];
      if (first.rawInputText && !composerText.trim()) {
        setComposerText(first.rawInputText);
      }
      setNoticeBanner(
        missingFileItems.length === 1
          ? `File "${first.fileName}" perlu dipilih ulang karena halaman sempat dimuat ulang. Silakan lampirkan kembali file tersebut untuk mengulang evaluasi.`
          : `${missingFileItems.length} file perlu dipilih ulang karena halaman sempat dimuat ulang. Silakan lampirkan kembali file tersebut untuk mengulang evaluasi.`
      );
      return;
    }

    const total = queue.length;
    const runId = ++activeRunIdRef.current;
    const isStale = () => runId !== activeRunIdRef.current;
    const onRunStatus = (message: string) => {
      if (!isStale()) updateStatus(message);
    };
    const controller = new AbortController();
    abortRef.current = controller;
    attachTokenRef.current += 1;
    setSubmitting(true);

    let succeeded = 0;
    let lastErr: unknown = null;
    let lastErrorMessage: string | null = null;

    try {
      for (let i = 0; i < queue.length; i += 1) {
        if (isStale() || controller.signal.aborted) break;
        const item = queue[i];
        lastDraftRef.current = {
          text: item.rawInputText,
          file: item.file,
          duration: item.duration,
        };
        setPendingTurn({
          type: "eval",
          text: item.noteToSend,
          fileName: item.fileName,
          duration: item.duration,
          fileKind: item.file
            ? item.file.type.startsWith("audio/")
              ? "audio"
              : "video"
            : undefined,
        });
        updateStatus(
          total > 1
            ? `Mengulang evaluasi gagal (${i + 1}/${total})...`
            : "Mengulang evaluasi yang gagal..."
        );

        let mediaToSend: File | null = item.file;
        const isVideoUpload = Boolean(
          item.file &&
            (item.file.type.startsWith("video/") ||
              (!item.file.type && /\.(mp4|mov|webm|mkv)$/i.test(item.file.name)))
        );
        if (
          !item.skipAudioExtraction &&
          settings.fastModeAudioOnly &&
          isVideoUpload &&
          item.file &&
          canUseDesktopAudioExtraction()
        ) {
          try {
            const { isDesktopCapable, extractAudioOnDesktop } = await import(
              "./services/audioExtractor"
            );
            if (isDesktopCapable()) {
              onRunStatus("Mengekstrak audio dari video (Mode Cepat desktop)...");
              mediaToSend = await extractAudioOnDesktop(item.file, {
                onStatus: onRunStatus,
                signal: controller.signal,
              });
            }
          } catch (extractErr) {
            if (controller.signal.aborted || isStale() || isAbortError(extractErr)) {
              throw extractErr;
            }
            mediaToSend = item.file;
          }
        }

        const activeScriptList =
          item.activeScripts.length > 0
            ? item.activeScripts
            : scripts
                .filter((s) => s.active)
                .map((s) => ({ name: s.name, content: s.content }));

        let itemAttemptCount = 0;
        try {
          let evaluation: EvaluationResult | null = null;
          for (let retryIdx = 0; retryIdx <= MAX_EVAL_AUTO_RETRIES; retryIdx += 1) {
            itemAttemptCount = retryIdx + 1;
            try {
              evaluation = await evaluateRoleplayDirect({
                apiKey: geminiApiKeys[0],
                apiKeys: geminiApiKeys,
                media: mediaToSend,
                mediaName: mediaToSend?.name,
                mediaMimeType: mediaToSend?.type,
                note: item.noteToSend,
                role: item.role,
                activeScripts: activeScriptList,
                unitName: settings.unitName || "Unit Sukorame",
                slaLimit: settings.slaLimit || "02:00",
                durationHint: item.duration,
                audioOnlyFastMode: settings.fastModeAudioOnly,
                onStatus: onRunStatus,
                signal: controller.signal,
              });
              break;
            } catch (attemptErr) {
              if (isStale() || controller.signal.aborted || isAbortError(attemptErr)) {
                throw attemptErr;
              }
              if (retryIdx < MAX_EVAL_AUTO_RETRIES && isRetryableEvalError(attemptErr)) {
                const delayMs = EVAL_RETRY_BACKOFF_MS[retryIdx] ?? 3500;
                onRunStatus(
                  `Server sedang padat, mencoba ulang (${retryIdx + 1}/${MAX_EVAL_AUTO_RETRIES})...`
                );
                await sleepWithSignal(delayMs, controller.signal);
                if (isStale()) return;
                continue;
              }
              throw attemptErr;
            }
          }
          if (!evaluation) {
            throw new Error("Evaluasi belum menghasilkan data. Silakan coba lagi.");
          }
          if (isStale() || controller.signal.aborted) break;

          const now = Date.now();
          const roleplayTitle = formatRoleplayTitle(evaluation.role || item.role);
          const newSession: EvaluationSession = {
            id: `sess-${now}-${i}`,
            group: getGroupForTimestamp(now),
            sidebarLabel: roleplayTitle,
            headerTitle: roleplayTitle,
            createdAt: now,
            attachmentName: item.fileName,
            attachmentDuration: item.duration || evaluation.duration,
            attachmentKind: item.file
              ? item.file.type.startsWith("audio/")
                ? "audio"
                : "video"
              : "text",
            selectedRole: evaluation.role || item.role,
            userNote: item.noteToSend,
            evaluation,
            followUps: [],
          };

          setSessions((prev) => [newSession, ...prev]);
          setActiveSessionId(newSession.id);
          setFailedEvaluations((prev) => prev.filter((f) => f.id !== item.id));
          succeeded += 1;
        } catch (err) {
          if (isStale() || controller.signal.aborted || isAbortError(err)) {
            throw err;
          }
          lastErr = err;
          lastErrorMessage =
            err instanceof Error
              ? err.message
              : "Terjadi kesalahan saat mengevaluasi roleplay.";
          setFailedEvaluations((prev) =>
            prev.map((f) =>
              f.id === item.id
                ? {
                    ...f,
                    errorMessage: lastErrorMessage ?? f.errorMessage,
                    attempts: f.attempts + Math.max(1, itemAttemptCount),
                    failedAt: Date.now(),
                  }
                : f
            )
          );
        }
      }

      if (isStale()) return;
      if (succeeded === total) {
        setNoticeBanner(
          total === 1
            ? "Evaluasi yang gagal berhasil diselesaikan."
            : "Semua evaluasi yang gagal berhasil diselesaikan."
        );
      } else if (lastErr && !applyApiFailure(lastErr, "eval")) {
        setErrorBanner(
          lastErrorMessage ?? "Sebagian evaluasi masih belum berhasil."
        );
      }
    } catch (err) {
      if (isStale()) return;
      if (controller.signal.aborted || isAbortError(err)) {
        setNoticeBanner("Proses dihentikan.");
      } else if (!applyApiFailure(err, "eval")) {
        setErrorBanner(
          err instanceof Error
            ? err.message
            : "Terjadi kesalahan saat mengulang evaluasi."
        );
      }
    } finally {
      if (!isStale()) {
        lastDraftRef.current = null;
        if (abortRef.current === controller) abortRef.current = null;
        setPendingTurn(null);
        setSubmitting(false);
      }
    }
  };

  const geminiCheckPrompt = useMemo(() => {
    if (!activeSession) return "";
    return buildGeminiCheckPrompt(activeSession, scripts);
  }, [activeSession, scripts]);

  return (
    <div
      className="fixed inset-x-0 top-0 h-[100dvh] overflow-hidden flex bg-[var(--bg-app)] text-[var(--text-primary)] transition-colors duration-200"
      style={{
        height: "var(--app-viewport-height, 100dvh)",
        top: "var(--app-viewport-offset-top, 0px)",
      }}
    >
      {/* Left Sidebar */}
      <Sidebar
        sessions={sessions}
        activeSessionId={activeSessionId}
        roleCount={roleCount}
        health={localHealth}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
        onNewEvaluation={handleNewEvaluation}
        onSelectSession={(id) => {
          activeSessionIdRef.current = id;
          setActiveSessionId(id);
          setSessions((prev) =>
            prev.map((s) =>
              s.id === id && s.workflowStatus === "unread"
                ? { ...s, workflowStatus: "done" }
                : s
            )
          );
          setErrorBanner(null);
          setApiFailure(null);
        }}
        onRenameSession={handleRenameSession}
        onDeleteSession={handleDeleteSession}
        onOpenModal={(tab) => {
          setModalTab(tab);
          setModalOpen(true);
        }}
      />

      {/* Center Main Chat Area */}
      <div className="flex-1 min-w-0 min-h-0 h-full flex flex-col overflow-hidden">
        {/* Slim Top Header (56px) */}
        <header className="z-20 h-14 shrink-0 bg-[var(--bg-app)]/95 backdrop-blur-sm border-b border-[var(--border-subtle)] px-3 sm:px-6 flex items-center justify-between gap-3 transition-colors duration-200">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Buka menu"
              className="btn-tactile lg:hidden inline-flex items-center justify-center w-9 h-9 rounded-[10px] text-light-on-surface hover:bg-light-surface border border-light-border shrink-0"
            >
              <Menu className="w-4 h-4" />
            </button>

            {/* Mobile (< md) Model Selector Dropdown in Top Header */}
            <div data-role-dropdown="true" className="relative md:hidden">
              <button
                type="button"
                aria-haspopup="listbox"
                aria-expanded={roleDropdownOpen}
                onClick={() => setRoleDropdownOpen((prev) => !prev)}
                className="btn-tactile inline-flex items-center justify-center h-9 gap-1.5 px-3 rounded-full bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-primary)] text-[13px] leading-[18px] font-medium whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                <span
                  className="w-1.5 h-1.5 rounded-full bg-whatsapp shrink-0"
                  aria-hidden="true"
                />
                <span>Auto</span>
                <ChevronDown className="w-3.5 h-3.5 text-[var(--text-secondary)]" aria-hidden="true" />
              </button>

              {roleDropdownOpen && (
                <div
                  role="listbox"
                  aria-label="Pilih mode evaluasi"
                  className="anim-menu-pop absolute top-full left-0 mt-1.5 w-64 max-w-[calc(100vw-2rem)] bg-light-surface border border-light-border rounded-[12px] shadow-[0_12px_32px_rgba(15,23,42,0.12)] py-1.5 z-40"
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
                        setSelectedLockedModel(modelName);
                        setPricingOpen(true);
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

            <h1 className="hidden md:block font-title text-[16px] leading-[24px] font-semibold tracking-[-0.15px] text-light-on-surface truncate">
              {activeSession ? activeSession.headerTitle : "Evaluasi Baru"}
            </h1>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {activeSession && (
              <>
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
              </>
            )}
          </div>
        </header>

        {/* Conversation Thread / Empty State */}
        <main
          ref={mainRef}
          onTouchStart={handleMainTouchStart}
          onTouchMove={handleMainTouchMove}
          onTouchEnd={handleMainTouchEnd}
          onTouchCancel={handleMainTouchEnd}
          className={`relative flex-1 min-h-0 w-full max-w-[820px] mx-auto px-4 sm:px-6 flex flex-col overflow-y-auto overscroll-y-auto ${
            activeSession || pendingTurn || localMessages.length > 0
              ? "py-6 pb-8 gap-6"
              : "justify-center py-4 gap-4"
          }`}
        >
          {(pullDistance > 0 || isRefreshing) && (
            <div
              aria-live="polite"
              className="pointer-events-none fixed left-1/2 top-16 z-30 flex items-center gap-2 rounded-full border border-light-border bg-light-surface px-3.5 py-1.5 text-[12px] font-medium text-light-on-surface-muted shadow-sm"
              style={{
                transform: `translate(-50%, ${isRefreshing ? 8 : Math.min(36, pullDistance - 28)}px)`,
                opacity: isRefreshing ? 1 : Math.min(1, pullDistance / PULL_REFRESH_THRESHOLD),
                transition: pullActiveRef.current ? "none" : "transform 180ms ease, opacity 180ms ease",
              }}
            >
              <Loader2
                className={`h-3.5 w-3.5 text-primary ${isRefreshing ? "animate-spin" : ""}`}
                style={
                  isRefreshing
                    ? undefined
                    : { transform: `rotate(${Math.min(360, pullDistance * 5)}deg)` }
                }
                aria-hidden="true"
              />
              <span>
                {isRefreshing
                  ? "Memuat ulang..."
                  : pullDistance >= PULL_REFRESH_THRESHOLD
                    ? "Lepas untuk memuat ulang"
                    : "Tarik untuk memuat ulang"}
              </span>
            </div>
          )}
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

          {noticeBanner && (
            <div
              role="status"
              className="flex items-start justify-between gap-3 px-4 py-3 rounded-[12px] bg-warning-tint border border-warning/20 text-on-warning-tint text-[13px] leading-[20px]"
            >
              <span>{noticeBanner}</span>
              <button
                type="button"
                onClick={() => setNoticeBanner(null)}
                aria-label="Tutup pemberitahuan"
                className="shrink-0 text-on-warning-tint hover:opacity-80"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {audioFallbackPrompt && (
            <div
              role="alert"
              className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-3 rounded-[12px] bg-warning-tint border border-warning/25 text-on-warning-tint text-[13px] leading-[20px]"
            >
              <div className="flex flex-col gap-0.5 min-w-0">
                <span className="font-semibold">Ekstraksi audio gagal</span>
                <span>{audioFallbackPrompt.errorMessage}</span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setAudioFallbackPrompt(null);
                    setNoticeBanner("Draft dan lampiran tetap tersimpan.");
                  }}
                  className="px-3 py-1.5 rounded-[10px] bg-light-surface border border-light-border text-light-on-surface text-[12px] font-medium hover:bg-light-surface-subtle whitespace-nowrap"
                >
                  Batal
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAudioFallbackPrompt(null);
                    void handleSubmitRef.current(undefined, {
                      skipAudioExtraction: true,
                    });
                  }}
                  className="btn-tactile px-3 py-1.5 rounded-[10px] bg-primary text-on-primary text-[12px] font-medium hover:opacity-95 whitespace-nowrap"
                >
                  Kirim Video Utuh
                </button>
              </div>
            </div>
          )}

          {!activeSession && !pendingTurn && localMessages.length === 0 ? (
            <>
              {/* Mobile (< md) Minimal Empty State */}
              <div className="flex md:hidden flex-col items-center justify-center gap-7 px-1 py-4">
                <div className="anim-fade-up flex flex-col items-center gap-3 text-center">
                  <span className="w-11 h-11 rounded-2xl bg-primary-tint text-primary inline-flex items-center justify-center">
                    <AudioLines className="w-5 h-5" aria-hidden="true" />
                  </span>
                  <h2 className="font-title text-[22px] leading-[30px] font-semibold tracking-[-0.3px] text-[var(--text-primary)]">
                    Siap menilai video roleplay?
                  </h2>
                </div>

                <div className="w-full max-w-xs flex flex-col gap-1">
                  <button
                    type="button"
                    onClick={() => mediaInputRef.current?.click()}
                    style={{ animationDelay: "60ms" }}
                    className="anim-fade-up btn-tactile w-full flex items-center gap-3 px-3 py-3 rounded-[14px] text-left text-[15px] leading-[20px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-surface-muted)]/70 active:bg-[var(--bg-surface-muted)] transition-colors"
                  >
                    <span className="w-9 h-9 rounded-full bg-[var(--bg-surface)] text-primary inline-flex items-center justify-center shrink-0">
                      <Video className="w-[18px] h-[18px]" aria-hidden="true" />
                    </span>
                    <span className="truncate">Unggah video roleplay</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setModalTab("skrip");
                      setModalOpen(true);
                    }}
                    style={{ animationDelay: "120ms" }}
                    className="anim-fade-up btn-tactile w-full flex items-center justify-between gap-3 px-3 py-3 rounded-[14px] text-left text-[15px] leading-[20px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-surface-muted)]/70 active:bg-[var(--bg-surface-muted)] transition-colors"
                  >
                    <span className="flex items-center gap-3 min-w-0">
                      <span className="w-9 h-9 rounded-full bg-[var(--bg-surface)] text-primary inline-flex items-center justify-center shrink-0">
                        <FileText className="w-[18px] h-[18px]" aria-hidden="true" />
                      </span>
                      <span className="truncate">Atur skrip aktif</span>
                    </span>
                    <span className="text-[12px] font-medium text-[var(--text-secondary)] tabular-nums shrink-0">
                      {activeScriptsCount} aktif
                    </span>
                  </button>

                  {failedEvaluations.length > 0 ? (
                    <button
                      type="button"
                      onClick={() => void handleRetryFailedEvaluations()}
                      style={{ animationDelay: "180ms" }}
                      className="anim-fade-up btn-tactile w-full flex items-center justify-between gap-3 px-3 py-3 rounded-[14px] text-left text-[15px] leading-[20px] font-medium text-warning hover:bg-warning-tint/60 active:bg-warning-tint transition-colors"
                    >
                      <span className="flex items-center gap-3 min-w-0">
                        <span className="w-9 h-9 rounded-full bg-warning-tint text-warning inline-flex items-center justify-center shrink-0">
                          <RotateCcw className="w-[18px] h-[18px]" aria-hidden="true" />
                        </span>
                        <span className="truncate">Ulangi yang gagal</span>
                      </span>
                      <span className="text-[12px] font-semibold tabular-nums shrink-0">
                        {failedEvaluations.length}
                      </span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() =>
                        setNoticeBanner(
                          "Unggah video/audio roleplay atau tempel transkrip, lalu pilih Cepat (hanya suara) untuk hasil lebih cepat."
                        )
                      }
                      style={{ animationDelay: "180ms" }}
                      className="anim-fade-up btn-tactile w-full flex items-center gap-3 px-3 py-3 rounded-[14px] text-left text-[15px] leading-[20px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-surface-muted)]/70 active:bg-[var(--bg-surface-muted)] transition-colors"
                    >
                      <span className="w-9 h-9 rounded-full bg-[var(--bg-surface)] text-primary inline-flex items-center justify-center shrink-0">
                        <ExternalLink className="w-[18px] h-[18px]" aria-hidden="true" />
                      </span>
                      <span className="truncate">Panduan singkat evaluasi</span>
                    </button>
                  )}
                </div>
              </div>

              {/* Desktop (>= md) Empty State */}
              <div className="hidden md:flex flex-col justify-center gap-4">
                <div className="anim-fade-up flex flex-col gap-1 max-w-xl">
                <h2 className="font-title text-[20px] leading-[28px] font-semibold tracking-[-0.2px] text-light-on-surface">
                  Mulai Evaluasi Roleplay Baru
                </h2>
                <p className="text-[13px] leading-[20px] text-light-on-surface-muted">
                  Unggah rekaman video/audio atau tempel transkrip di kolom bawah.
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
                style={{ animationDelay: "60ms" }} className={`anim-fade-up w-full min-h-[140px] rounded-[12px] border-[1.5px] border-dashed px-5 py-6 flex flex-col items-center justify-center gap-2.5 text-center transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                  draggingMedia
                    ? "bg-primary-tint border-primary"
                    : "bg-light-surface border-light-border-strong hover:bg-primary-tint hover:border-primary"
                }`}
              >
                <span className="w-11 h-11 rounded-full bg-primary-tint text-primary flex items-center justify-center">
                  <Video className="w-5 h-5" aria-hidden="true" />
                </span>
                <div className="flex flex-col gap-0.5">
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
              <div style={{ animationDelay: "120ms" }} className="anim-fade-up flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 rounded-[12px] bg-light-surface border border-light-border text-[13px]">
                <div className="flex items-center gap-2 text-light-on-surface-muted">
                  <FileText className="w-4 h-4 text-primary shrink-0" aria-hidden="true" />
                  <span>
                    {activeScriptsCount > 0 ? (
                      <>
                        Menggunakan{" "}
                        <span className="font-semibold text-light-on-surface tabular-nums">
                          {activeScriptsCount} file skrip aktif
                        </span>
                        {activeScriptsCount > MAX_EVAL_SCRIPTS && (
                          <span className="text-light-on-surface-muted">
                            {" "}
                            ({MAX_EVAL_SCRIPTS} skrip pertama yang dipakai saat evaluasi)
                          </span>
                        )}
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
            </>
          ) : (
            activeSession && (
              <>
                {/* User Message Bubble (Right-aligned) */}
                <div className="anim-fade-up flex justify-end">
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
                <div className="anim-fade-up flex flex-col gap-2">
                  {activeSession.workflowStatus === "analyzing" ? (
                    <div className="rounded-[16px] bg-light-surface border border-light-border p-5 flex items-center gap-3">
                      <span
                        className="inline-block w-4 h-4 rounded-full border-2 border-primary/25 border-t-primary animate-spin shrink-0"
                        aria-hidden="true"
                      />
                      <div className="min-w-0">
                        <p className="text-[14px] leading-[20px] font-semibold text-light-on-surface">
                          Sedang dianalisis...
                        </p>
                        <p className="text-[13px] leading-[18px] text-light-on-surface-muted">
                          {submitLabel || "Kamu bisa berpindah riwayat lain sambil menunggu hasil selesai."}
                        </p>
                      </div>
                    </div>
                  ) : (
                    <>
                      {activeSession.errorMessage && (
                        <div className="rounded-[12px] bg-warning/10 border border-warning/30 px-4 py-3 text-[13px] leading-[18px] text-warning">
                          {activeSession.errorMessage}
                        </div>
                      )}
                      <EvaluationCard
                        session={activeSession}
                        onCopyWa={() => void handleCopyWa("card")}
                        waCopied={cardWaCopied}
                        onOpenGeminiCheck={() => setGeminiCheckOpen(true)}
                      />
                      <p className="text-[12px] leading-[16px] font-medium text-light-on-surface-muted pl-1">
                        Ada yang mau ditanyakan dari video ini? Tulis di bawah.
                      </p>
                    </>
                  )}
                </div>

                {/* Follow-up Q&A Thread */}
                {activeSession.followUps.map((msg) =>
                  msg.sender === "user" ? (
                    <div key={msg.id} className="anim-fade-up flex justify-end min-w-0">
                      <div className="max-w-[85%] sm:max-w-lg min-w-0 bg-primary-tint text-on-primary-tint rounded-[12px] px-4 py-3 flex flex-col gap-2">
                        {msg.attachmentName && (
                          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-[10px] bg-light-surface border border-light-border text-light-on-surface max-w-full min-w-0">
                            {msg.attachmentKind === "audio" ? (
                              <AudioLines className="w-4 h-4 text-primary shrink-0" aria-hidden="true" />
                            ) : (
                              <Video className="w-4 h-4 text-primary shrink-0" aria-hidden="true" />
                            )}
                            <span className="text-[12px] leading-[16px] font-medium truncate min-w-0">
                              {msg.attachmentName}
                            </span>
                            {msg.attachmentDuration && (
                              <>
                                <span className="text-light-on-surface-muted shrink-0" aria-hidden="true">
                                  •
                                </span>
                                <span className="font-mono text-[12px] leading-[16px] font-medium tabular-nums text-light-on-surface-muted shrink-0">
                                  {msg.attachmentDuration}
                                </span>
                              </>
                            )}
                          </div>
                        )}
                        <p className="text-[14px] leading-[22px] text-on-primary-tint text-pretty [overflow-wrap:anywhere]">
                          {msg.text}
                        </p>
                      </div>
                    </div>
                  ) : (
                    <div key={msg.id} className="anim-fade-up flex justify-start min-w-0">
                      <div
                        className={
                          msg.action === "open_api_settings"
                            ? "max-w-[90%] sm:max-w-prose min-w-0 rounded-[12px] bg-light-surface border border-light-border px-4 py-3 flex flex-col items-start gap-3 shadow-sm"
                            : "max-w-[90%] sm:max-w-prose min-w-0"
                        }
                      >
                        <RichTextWithTimestamps
                          text={msg.text}
                          className="text-[14px] leading-[22px] text-light-on-surface text-pretty [overflow-wrap:anywhere]"
                        />
                        {msg.action === "open_api_settings" && (
                          <button
                            type="button"
                            onClick={openApiSettings}
                            className="inline-flex min-h-[40px] items-center justify-center rounded-full bg-primary px-4 py-2 text-[13px] leading-[18px] font-medium text-on-primary hover:opacity-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary whitespace-nowrap"
                          >
                            Buka Pengaturan
                          </button>
                        )}
                      </div>
                    </div>
                  )
                )}
              </>
            )
          )}

          {!activeSession && localMessages.length > 0 && (
            <>
              {localMessages.map((msg) =>
                msg.sender === "user" ? (
                  <div key={msg.id} className="anim-fade-up flex justify-end min-w-0">
                    <div className="max-w-[85%] sm:max-w-lg min-w-0 bg-primary-tint text-on-primary-tint rounded-[12px] px-4 py-3 flex flex-col gap-2">
                      {msg.attachmentName && (
                        <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-[10px] bg-light-surface border border-light-border text-light-on-surface max-w-full min-w-0">
                          {msg.attachmentKind === "audio" ? (
                            <AudioLines className="w-4 h-4 text-primary shrink-0" aria-hidden="true" />
                          ) : (
                            <Video className="w-4 h-4 text-primary shrink-0" aria-hidden="true" />
                          )}
                          <span className="text-[12px] leading-[16px] font-medium truncate min-w-0">
                            {msg.attachmentName}
                          </span>
                          {msg.attachmentDuration && (
                            <>
                              <span className="text-light-on-surface-muted shrink-0" aria-hidden="true">
                                •
                              </span>
                              <span className="font-mono text-[12px] leading-[16px] font-medium tabular-nums text-light-on-surface-muted shrink-0">
                                {msg.attachmentDuration}
                              </span>
                            </>
                          )}
                        </div>
                      )}
                      <p className="text-[14px] leading-[22px] text-on-primary-tint text-pretty [overflow-wrap:anywhere]">
                        {msg.text}
                      </p>
                    </div>
                  </div>
                ) : (
                  <div key={msg.id} className="anim-fade-up flex justify-start min-w-0">
                    <div className="max-w-[90%] sm:max-w-prose min-w-0 rounded-[12px] bg-light-surface border border-light-border px-4 py-3 flex flex-col items-start gap-3 shadow-sm">
                      <p className="text-[14px] leading-[22px] text-light-on-surface text-pretty [overflow-wrap:anywhere]">
                        {msg.text}
                      </p>
                      {msg.action === "open_api_settings" && (
                        <button
                          type="button"
                          onClick={openApiSettings}
                          className="inline-flex min-h-[40px] items-center justify-center rounded-full bg-primary px-4 py-2 text-[13px] leading-[18px] font-medium text-on-primary hover:opacity-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary whitespace-nowrap"
                        >
                          Buka Pengaturan
                        </button>
                      )}
                    </div>
                  </div>
                )
              )}
            </>
          )}

          {pendingTurn && (
            <div className="anim-fade-up flex justify-end">
              <div className="max-w-lg bg-primary-tint text-on-primary-tint rounded-[12px] px-4 py-3 flex flex-col gap-2">
                {pendingTurn.fileName && (
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-[10px] bg-light-surface border border-light-border text-light-on-surface">
                      {pendingTurn.fileKind === "audio" ? (
                        <AudioLines className="w-4 h-4 text-primary shrink-0" aria-hidden="true" />
                      ) : (
                        <Video className="w-4 h-4 text-primary shrink-0" aria-hidden="true" />
                      )}
                      <span className="text-[12px] leading-[16px] font-medium truncate max-w-[200px]">
                        {pendingTurn.fileName}
                      </span>
                      {pendingTurn.duration && (
                        <>
                          <span className="text-light-on-surface-muted" aria-hidden="true">
                            •
                          </span>
                          <span className="font-mono text-[12px] leading-[16px] font-medium tabular-nums text-light-on-surface-muted">
                            {pendingTurn.duration}
                          </span>
                        </>
                      )}
                    </div>
                  </div>
                )}
                <p className="text-[14px] leading-[22px] text-on-primary-tint text-pretty">
                  {pendingTurn.text}
                </p>
              </div>
            </div>
          )}

          {submitting && (
            <div className="anim-fade-up flex justify-start">
              <div className="inline-flex items-center gap-3 px-4 py-3 rounded-[12px] bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[14px] text-[var(--text-secondary)]">
                <span className="inline-flex items-end gap-[3px] h-4 shrink-0" aria-hidden="true">
                  <span className="anim-wave-bar w-[3px] h-3 rounded-full bg-primary" />
                  <span className="anim-wave-bar w-[3px] h-4 rounded-full bg-primary" />
                  <span className="anim-wave-bar w-[3px] h-2.5 rounded-full bg-primary" />
                  <span className="anim-wave-bar w-[3px] h-3.5 rounded-full bg-primary" />
                </span>
                <span
                  className="anim-shimmer min-w-0 rounded-[6px] px-1.5 py-0.5"
                  style={{ backgroundColor: "transparent" }}
                >
                  {submitLabel}
                </span>
                <span className="font-mono text-[12px] leading-[16px] tabular-nums text-[var(--text-secondary)]/80 shrink-0 pl-1 border-l border-[var(--border-subtle)]">
                  {String(Math.floor(elapsedSeconds / 60)).padStart(2, "0")}:
                  {String(elapsedSeconds % 60).padStart(2, "0")}
                </span>
              </div>
            </div>
          )}

          <div ref={threadEndRef} />
        </main>

        {/* Bottom Composer */}
        <footer className="relative z-20 shrink-0 bg-[var(--bg-app)]/95 backdrop-blur-sm pt-2 pb-[max(0.75rem,env(safe-area-inset-bottom))] px-4 sm:px-6 transition-colors duration-200">
          {/* Subtle bottom gradient glow behind mobile composer (light & dark themes) */}
          <div
            aria-hidden="true"
            className="pointer-events-none md:hidden absolute inset-x-0 -top-12 bottom-0 -z-10"
            style={{
              background:
                "radial-gradient(ellipse 85% 75% at 50% 100%, color-mix(in srgb, var(--brand-primary) 16%, transparent), transparent 72%)",
            }}
          />
          <div className="w-full max-w-[820px] mx-auto flex flex-col gap-1.5">
            {attachedFile && (
              <div className="flex items-center gap-2 pl-2">
                <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[12px] text-[var(--text-primary)] shadow-sm">
                  {attachedFile.type.startsWith("audio/") ? (
                    <AudioLines className="w-3.5 h-3.5 text-primary shrink-0" />
                  ) : (
                    <Video className="w-3.5 h-3.5 text-primary shrink-0" />
                  )}
                  <span className="font-medium truncate max-w-[220px]">
                    {attachedFile.name}
                  </span>
                  <span className="text-[var(--text-secondary)] tabular-nums">
                    {attachedDuration || formatBytes(attachedFile.size)}
                  </span>
                  <button
                    type="button"
                    aria-label="Hapus lampiran"
                    onClick={() => {
                      attachTokenRef.current += 1;
                      setAttachedFile(null);
                      setAttachedDuration(undefined);
                    }}
                    className="text-[var(--text-secondary)] hover:text-danger"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            )}

            {failedEvaluations.length > 0 && !submitting && (
              <div
                role="status"
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 px-3.5 py-2.5 rounded-[12px] bg-warning-tint border border-warning/25 text-on-warning-tint text-[13px] leading-[18px]"
              >
                <div className="min-w-0">
                  <p className="font-semibold">
                    {failedEvaluations.length === 1
                      ? "1 evaluasi belum berhasil"
                      : `${failedEvaluations.length} evaluasi belum berhasil`}
                  </p>
                  <p className="text-[12px] leading-[16px] opacity-90 truncate">
                    {failedEvaluations
                      .slice(0, 2)
                      .map((f) => f.fileName || f.rawInputText || f.noteToSend)
                      .join(", ")}
                    {failedEvaluations.length > 2
                      ? ` (+${failedEvaluations.length - 2} lainnya)`
                      : ""}
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setFailedEvaluations([])}
                    className="px-2.5 py-1.5 rounded-[10px] bg-light-surface border border-light-border text-light-on-surface text-[12px] font-medium hover:bg-light-surface-subtle whitespace-nowrap"
                  >
                    Hapus
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleRetryFailedEvaluations()}
                    className="btn-tactile inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[10px] bg-primary text-on-primary text-[12px] font-medium hover:opacity-95 whitespace-nowrap"
                  >
                    <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Ulangi yang Gagal</span>
                  </button>
                </div>
              </div>
            )}

            {/* Banner kegagalan API (kuota habis / kunci tidak valid) */}
            {apiFailure ? (
              <ApiFailureBanner
                kind={apiFailure}
                onConfigure={openApiSettings}
                onRetry={handleRetryApiFailure}
              />
            ) : null}

            <form
              onSubmit={(e) => void handleSubmit(e)}
              className="anim-fade-up bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-full md:rounded-[24px] px-2 sm:px-3 py-1.5 md:py-2 shadow-[0_6px_22px_rgba(15,23,42,0.08)] md:shadow-[0_4px_16px_rgba(15,23,42,0.06)] flex items-center gap-1.5 sm:gap-2 transition-colors duration-200"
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
                className="btn-tactile inline-flex items-center justify-center w-10 h-10 md:-ml-1 rounded-full text-[var(--text-secondary)] hover:bg-[var(--bg-surface-muted)] hover:text-[var(--text-primary)] transition-colors duration-150 shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                <Plus className="w-5 h-5" aria-hidden="true" />
              </button>

              {/* Center Text Input */}
              <label htmlFor="composer-input" className="sr-only">
                Tulis catatan atau tanya tentang hasil evaluasi
              </label>
              <textarea
                id="composer-input"
                rows={1}
                value={composerText}
                onChange={(e) => setComposerText(e.target.value)}
                onFocus={() => {
                  const mainEl = mainRef.current;
                  if (!mainEl) return;
                  const distanceFromBottom =
                    mainEl.scrollHeight - mainEl.scrollTop - mainEl.clientHeight;
                  if (distanceFromBottom < 140) {
                    window.requestAnimationFrame(() => {
                      threadEndRef.current?.scrollIntoView({ behavior: "auto", block: "end" });
                    });
                  }
                }}
                onKeyDown={(e) => {
                  const shortcut = settings.sendShortcut ?? "enter";
                  if (shortcut === "ctrl_enter") {
                    if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
                      e.preventDefault();
                      void handleSubmit();
                    }
                  } else if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    void handleSubmit();
                  }
                }}
                placeholder={
                  activeSession && !attachedFile
                    ? "Tulis catatan atau tanya..."
                    : "Catatan atau tempel transkrip..."
                }
                className="flex-1 min-w-0 bg-transparent border-0 focus:outline-none focus:ring-0 px-1 py-1 text-[14px] leading-[22px] text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] resize-none max-h-32 overflow-y-auto"
              />

              {/* Right Inline Controls */}
              <div className="flex items-center gap-1 shrink-0">
                {/* Auto Model Selector Dropdown (desktop >= md; mobile lives in top header) */}
                <div ref={roleDropdownRef} data-role-dropdown="true" className="relative hidden md:block">
                  <button
                    type="button"
                    aria-haspopup="listbox"
                    aria-expanded={roleDropdownOpen}
                    onClick={() => setRoleDropdownOpen((prev) => !prev)}
                    className="inline-flex items-center justify-center min-h-[40px] gap-1 px-2 sm:px-2.5 py-1.5 rounded-full text-light-on-surface hover:bg-light-surface-subtle text-[12px] leading-[16px] font-medium transition-colors duration-150 whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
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
                      className="absolute bottom-full right-0 mb-2 w-64 max-w-[calc(100vw-2rem)] bg-light-surface border border-light-border rounded-[12px] shadow-[0_12px_32px_rgba(15,23,42,0.12)] py-1.5 z-30"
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
                            setSelectedLockedModel(modelName);
                            setPricingOpen(true);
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

                {/* Hanya Suara Toggle (desktop >= md; mobile uses Lengkap | Cepat pill above composer) */}
                <button
                  type="button"
                  aria-pressed={settings.fastModeAudioOnly}
                  aria-label="Hanya Suara"
                  title="Hanya Suara (Lebih Cepat)"
                  onClick={() =>
                    setSettings((prev) => ({
                      ...prev,
                      fastModeAudioOnly: !prev.fastModeAudioOnly,
                    }))
                  }
                  className={`hidden md:inline-flex items-center justify-center min-h-[40px] min-w-[40px] gap-1.5 px-2.5 py-1.5 rounded-full text-[12px] leading-[16px] font-medium transition-colors duration-150 whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                    settings.fastModeAudioOnly
                      ? "bg-primary-tint text-on-primary-tint"
                      : "text-light-on-surface-muted hover:bg-light-surface-subtle hover:text-light-on-surface"
                  }`}
                >
                  <AudioLines className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span className="hidden sm:inline">Hanya Suara</span>
                </button>

                {/* Primary Send / Stop Button */}
                {submitting ? (
                  <button
                    type="button"
                    onClick={handleStop}
                    aria-label="Hentikan"
                    title="Hentikan"
                    className="btn-tactile inline-flex items-center justify-center w-10 h-10 rounded-full bg-danger text-on-danger shrink-0 transition-colors duration-150 hover:opacity-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-danger"
                  >
                    <Square className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
                  </button>
                ) : (
                  <button
                    type="submit"
                    disabled={!composerText.trim() && !attachedFile}
                    aria-label="Kirim pesan"
                    className="btn-tactile inline-flex items-center justify-center w-10 h-10 rounded-full bg-primary text-on-primary shrink-0 transition-colors duration-150 hover:opacity-95 disabled:opacity-45 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                  >
                    <ArrowUp className="w-[18px] h-[18px]" aria-hidden="true" />
                  </button>
                )}
              </div>
            </form>

            <p className="text-center text-[11px] md:text-[12px] leading-[16px] font-medium text-light-on-surface-muted">
              AI dapat melakukan kesalahan, harap periksa kembali hasilnya. Biarkan tab ini tetap terbuka saat video sedang dinilai.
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
        health={localHealth}
        checkingHealth={false}
        onTabChange={setModalTab}
        settingsCategoryRequest={settingsCategoryRequest}
        onClose={() => {
          setModalOpen(false);
          setSettingsCategoryRequest(null);
        }}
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
        onSessionsRestored={(restored) => {
          const next = normalizeSessions(restored);
          setSessions(next);
          setActiveSessionId((prev) =>
            prev && next.some((s) => s.id === prev) ? prev : next[0]?.id ?? null
          );
        }}
        onCheckHealth={() => {}}
      />

      {/* Gemini Check Prompt Preview Modal */}
      <GeminiCheckModal
        open={geminiCheckOpen}
        promptText={geminiCheckPrompt}
        onClose={() => setGeminiCheckOpen(false)}
      />

      {/* Subscription Plan Selection Page (UI Gimmick) */}
      <PricingModal
        open={pricingOpen}
        selectedModelName={selectedLockedModel}
        onClose={() => {
          if (prankModelName) return;
          setPricingOpen(false);
          setRoleDropdownOpen(true);
        }}
        onBuyPlan={(plan) => {
          setPrankModelName(
            selectedLockedModel ?? plan.highlightedModels[0] ?? plan.name
          );
        }}
      />

      {/* Playful Auto Model Prank Modal */}
      {prankModelName && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="prank-modal-title"
          className="fixed inset-0 z-[60] bg-light-on-background/35 backdrop-blur-[2px] flex items-center justify-center p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setPrankModelName(null);
              setPricingOpen(false);
              setSelectedLockedModel(null);
            }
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
              onClick={() => {
                setPrankModelName(null);
                setPricingOpen(false);
                setSelectedLockedModel(null);
              }}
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
