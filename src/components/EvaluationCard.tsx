import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  Copy,
  ExternalLink,
  FileSpreadsheet,
  Loader2,
  Video,
  X,
  XCircle,
} from "lucide-react";
import { EvaluationSession } from "../types";
import {
  ChecklistOverrideState,
  computeChecklistSummary,
  exportEvaluationToExcel,
  formatWhatsAppSummary,
  parseTimestampToSeconds,
} from "../utils/formatters";
import { RichTextWithTimestamps } from "./RichTextWithTimestamps";

interface EvaluationCardProps {
  session: EvaluationSession;
  onCopyWa: () => void;
  waCopied: boolean;
  onOpenGeminiCheck: () => void;
  localVideoUrl?: string | null;
}

const TIMESTAMP_SPLIT_REGEX = /(\[\d{1,3}:\d{2}(?::\d{2})?\])/g;
const TIMESTAMP_MATCH_REGEX = /^\[\d{1,3}:\d{2}(?::\d{2})?\]$/;

export const EvaluationCard: React.FC<EvaluationCardProps> = ({
  session,
  onCopyWa,
  waCopied,
  onOpenGeminiCheck,
  localVideoUrl,
}) => {
  const { evaluation } = session;
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const videoInputRef = useRef<HTMLInputElement | null>(null);
  const pulseTimerRef = useRef<number | null>(null);
  const displayedScoreRef = useRef<number>(0);

  const [pickedVideoUrl, setPickedVideoUrl] = useState<string | null>(null);
  const [pickedVideoName, setPickedVideoName] = useState<string | null>(null);
  const [checklistOverrides, setChecklistOverrides] = useState<
    Record<number, ChecklistOverrideState>
  >({});
  const [overrideWaCopied, setOverrideWaCopied] = useState(false);
  const [exportingExcel, setExportingExcel] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [pulsedChecklistIdx, setPulsedChecklistIdx] = useState<number | null>(null);
  const [pulsedTranscriptIdx, setPulsedTranscriptIdx] = useState<number | null>(null);
  const [displayedScore, setDisplayedScore] = useState<number>(0);

  const [openSections, setOpenSections] = useState<Record<string, boolean>>({
    summary: true,
    transcript: false,
    checklist: false,
    visual: false,
    explanation: false,
  });

  // Reset per-session reviewer state when switching sessions.
  useEffect(() => {
    setChecklistOverrides({});
    setOverrideWaCopied(false);
    setActionError(null);
    setPulsedChecklistIdx(null);
    setPulsedTranscriptIdx(null);
    setPickedVideoName(null);
    setPickedVideoUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
  }, [session.id]);

  // Always revoke any locally created object URL on change or unmount.
  useEffect(() => {
    return () => {
      if (pickedVideoUrl) {
        URL.revokeObjectURL(pickedVideoUrl);
      }
    };
  }, [pickedVideoUrl]);

  useEffect(() => {
    return () => {
      if (pulseTimerRef.current !== null) {
        window.clearTimeout(pulseTimerRef.current);
      }
    };
  }, []);

  const activeVideoUrl = pickedVideoUrl ?? localVideoUrl ?? null;

  const toggle = (key: string) => {
    setOpenSections((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const triggerPulse = (kind: "checklist" | "transcript", index: number) => {
    if (pulseTimerRef.current !== null) {
      window.clearTimeout(pulseTimerRef.current);
    }
    if (kind === "checklist") {
      setPulsedTranscriptIdx(null);
      setPulsedChecklistIdx(null);
      window.requestAnimationFrame(() => setPulsedChecklistIdx(index));
    } else {
      setPulsedChecklistIdx(null);
      setPulsedTranscriptIdx(null);
      window.requestAnimationFrame(() => setPulsedTranscriptIdx(index));
    }
    pulseTimerRef.current = window.setTimeout(() => {
      setPulsedChecklistIdx(null);
      setPulsedTranscriptIdx(null);
      pulseTimerRef.current = null;
    }, 950);
  };

  const handleSelectLocalVideo = (file: File) => {
    setActionError(null);
    const nextUrl = URL.createObjectURL(file);
    setPickedVideoName(file.name);
    setPickedVideoUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return nextUrl;
    });
  };

  const handleClearLocalVideo = () => {
    setPickedVideoName(null);
    setPickedVideoUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
  };

  const handleJumpToTimestamp = (rawTs: string) => {
    if (!activeVideoUrl) return;
    const seconds = parseTimestampToSeconds(rawTs);
    if (seconds === null) return;
    const videoEl = videoRef.current;
    if (!videoEl) return;
    videoEl.currentTime = seconds;
    void videoEl.play().catch(() => {
      // Ignore autoplay blocks; currentTime is already updated.
    });
    videoEl.scrollIntoView({ behavior: "smooth", block: "nearest" });
  };

  const renderTextWithTimestamps = (text: string, className: string) => {
    if (!activeVideoUrl) {
      return <RichTextWithTimestamps text={text} className={className} />;
    }
    const parts = text.split(TIMESTAMP_SPLIT_REGEX);
    return (
      <p className={className}>
        {parts.map((part, idx) =>
          TIMESTAMP_MATCH_REGEX.test(part) ? (
            <button
              key={idx}
              type="button"
              onClick={() => handleJumpToTimestamp(part)}
              title={`Lompat ke ${part}`}
              className="font-mono text-[12px] leading-[16px] font-medium tabular-nums bg-primary-tint border border-primary/30 px-1 py-0.5 rounded-[6px] text-primary mx-0.5 hover:opacity-85 cursor-pointer"
            >
              {part}
            </button>
          ) : (
            <React.Fragment key={idx}>{part}</React.Fragment>
          )
        )}
      </p>
    );
  };

  const checklistSummary = useMemo(
    () => computeChecklistSummary(session, checklistOverrides),
    [session, checklistOverrides]
  );

  // Brief lightweight score count-up (~500ms) respecting prefers-reduced-motion.
  useEffect(() => {
    const target = checklistSummary.scorePercent;
    const prefersReduced =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (prefersReduced) {
      displayedScoreRef.current = target;
      setDisplayedScore(target);
      return;
    }
    const from = displayedScoreRef.current;
    if (from === target) {
      setDisplayedScore(target);
      return;
    }
    const duration = 500;
    let startTime: number | null = null;
    let rafId = 0;
    const step = (now: number) => {
      if (startTime === null) startTime = now;
      const t = Math.min(1, (now - startTime) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      const value = Math.round(from + (target - from) * eased);
      displayedScoreRef.current = value;
      setDisplayedScore(value);
      if (t < 1) {
        rafId = window.requestAnimationFrame(step);
      } else {
        displayedScoreRef.current = target;
        setDisplayedScore(target);
      }
    };
    rafId = window.requestAnimationFrame(step);
    return () => window.cancelAnimationFrame(rafId);
  }, [checklistSummary.scorePercent, session.id]);

  const getItemState = (itemPassed: boolean, originalIndex: number): ChecklistOverrideState =>
    checklistOverrides[originalIndex] ?? (itemPassed ? "passed" : "missed");

  const setItemState = (
    originalIndex: number,
    defaultPassed: boolean,
    nextState: ChecklistOverrideState
  ) => {
    const defaultState: ChecklistOverrideState = defaultPassed ? "passed" : "missed";
    setChecklistOverrides((prev) => {
      const next = { ...prev };
      if (nextState === defaultState) {
        delete next[originalIndex];
      } else {
        next[originalIndex] = nextState;
      }
      return next;
    });
    triggerPulse("checklist", originalIndex);
  };

  const sortedChecklist = useMemo(() => {
    const indexed = evaluation.checklist.map((item, originalIndex) => ({
      item,
      originalIndex,
      state: checklistOverrides[originalIndex] ?? (item.passed ? "passed" : "missed"),
    }));
    const order: Record<ChecklistOverrideState, number> = {
      missed: 0,
      manual: 1,
      passed: 2,
    };
    return indexed.sort((a, b) => order[a.state] - order[b.state]);
  }, [evaluation.checklist, checklistOverrides]);

  const handleCopyWaClick = async () => {
    setActionError(null);
    if (!checklistSummary.hasOverrides) {
      onCopyWa();
      return;
    }
    try {
      const text = formatWhatsAppSummary(session, true, checklistOverrides);
      await navigator.clipboard.writeText(text);
      setOverrideWaCopied(true);
      window.setTimeout(() => setOverrideWaCopied(false), 1500);
    } catch {
      setActionError("Gagal menyalin ringkasan WhatsApp. Coba ulangi lagi.");
    }
  };

  const handleExportExcel = async () => {
    if (exportingExcel) return;
    setActionError(null);
    setExportingExcel(true);
    try {
      await exportEvaluationToExcel(session, checklistOverrides);
    } catch {
      setActionError("Gagal membuat file rekap Excel (.xlsx). Coba ulangi lagi.");
    } finally {
      setExportingExcel(false);
    }
  };

  const displayedWaCopied = checklistSummary.hasOverrides ? overrideWaCopied : waCopied;

  const statusBadgeStyle = () => {
    if (checklistSummary.overallStatus === "Sesuai Standar") {
      return {
        wrap: "bg-whatsapp-tint text-on-whatsapp-tint",
        dot: "bg-whatsapp",
      };
    }
    if (checklistSummary.overallStatus === "Kurang Standar") {
      return {
        wrap: "bg-danger-tint text-on-danger-tint",
        dot: "bg-danger",
      };
    }
    return {
      wrap: "bg-warning-tint text-on-warning-tint",
      dot: "bg-warning",
    };
  };

  const statusStyle = statusBadgeStyle();

  return (
    <article className="bg-[var(--bg-surface,theme(colors.light-surface))] border border-[var(--border-subtle,theme(colors.light-border))] rounded-[12px] p-5 sm:p-6 shadow-[0_1px_2px_rgba(15,23,42,0.04)] flex flex-col gap-4">
      <input
        ref={videoInputRef}
        type="file"
        accept="video/*,audio/*"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) {
            handleSelectLocalVideo(file);
            e.target.value = "";
          }
        }}
      />

      {/* Card Header Row */}
      <header className="flex flex-col gap-3 pb-4 border-b border-[var(--border-subtle,theme(colors.light-border))]">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-title text-[16px] leading-[24px] font-semibold tracking-[-0.15px] text-[var(--text-primary,theme(colors.light-on-surface))]">
            {evaluation.staffName} • {evaluation.role} • {evaluation.unitName}
          </h2>
          <span
            role="status"
            className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[12px] leading-[14px] font-semibold whitespace-nowrap shrink-0 ${statusStyle.wrap}`}
          >
            <span className={`w-1.5 h-1.5 rounded-full ${statusStyle.dot}`} aria-hidden="true" />
            <span>{checklistSummary.overallStatus}</span>
          </span>
        </div>

        {/* Compact KPI Strip */}
        <div className="flex flex-wrap items-center gap-2">
          <div
            className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-[10px] ${
              checklistSummary.scorePercent >= 85 &&
              checklistSummary.missedCount === 0 &&
              checklistSummary.manualCount === 0
                ? "bg-whatsapp-tint text-on-whatsapp-tint"
                : checklistSummary.scorePercent >= 60
                  ? "bg-warning-tint text-on-warning-tint"
                  : "bg-danger-tint text-on-danger-tint"
            }`}
          >
            <span className="text-[12px] leading-[16px] font-medium">Skor Checklist:</span>
            <span className="font-mono text-[12px] leading-[16px] font-semibold tabular-nums">
              {displayedScore}% ({checklistSummary.passedCount}/{checklistSummary.totalCount})
            </span>
          </div>
          <div
            className="w-full h-1.5 rounded-full bg-[var(--bg-surface-muted,theme(colors.light-surface-subtle))] overflow-hidden order-last"
            aria-hidden="true"
          >
            <div
              className={`h-full rounded-full transition-[width] duration-500 ease-out ${
                checklistSummary.scorePercent >= 85 &&
                checklistSummary.missedCount === 0 &&
                checklistSummary.manualCount === 0
                  ? "bg-whatsapp"
                  : checklistSummary.scorePercent >= 60
                    ? "bg-warning"
                    : "bg-danger"
              }`}
              style={{ width: `${Math.max(0, Math.min(100, checklistSummary.scorePercent))}%` }}
            />
          </div>

          {evaluation.kpis.map((kpi, i) => {
            if (kpi.status === "ok") {
              return (
                <div
                  key={`${kpi.label}-${i}`}
                  className="inline-flex items-center gap-1.5 px-3 py-1 rounded-[10px] bg-whatsapp-tint text-on-whatsapp-tint"
                >
                  <span className="text-[12px] leading-[16px] font-medium">{kpi.label}:</span>
                  <span className="font-mono text-[12px] leading-[16px] font-medium tabular-nums">
                    {kpi.value}
                  </span>
                  <CheckCircle2 className="w-[15px] h-[15px] text-whatsapp shrink-0" aria-hidden="true" />
                </div>
              );
            }
            if (kpi.status === "warning") {
              return (
                <div
                  key={`${kpi.label}-${i}`}
                  className="inline-flex items-center gap-1.5 px-3 py-1 rounded-[10px] bg-warning-tint text-on-warning-tint"
                >
                  <span className="text-[12px] leading-[16px] font-medium">{kpi.label}:</span>
                  <span className="font-mono text-[12px] leading-[16px] font-medium tabular-nums">
                    {kpi.value}
                  </span>
                  <AlertTriangle className="w-[15px] h-[15px] text-warning shrink-0" aria-hidden="true" />
                </div>
              );
            }
            if (kpi.status === "danger") {
              return (
                <div
                  key={`${kpi.label}-${i}`}
                  className="inline-flex items-center gap-1.5 px-3 py-1 rounded-[10px] bg-danger-tint text-on-danger-tint"
                >
                  <span className="text-[12px] leading-[16px] font-medium">{kpi.label}:</span>
                  <span className="font-mono text-[12px] leading-[16px] font-medium tabular-nums">
                    {kpi.value}
                  </span>
                  <XCircle className="w-[15px] h-[15px] text-danger shrink-0" aria-hidden="true" />
                </div>
              );
            }
            return (
              <div
                key={`${kpi.label}-${i}`}
                className="inline-flex items-center gap-1.5 px-3 py-1 rounded-[10px] bg-[var(--bg-surface-muted,theme(colors.light-surface-subtle))] border border-[var(--border-subtle,theme(colors.light-border))] text-[var(--text-primary,theme(colors.light-on-surface))]"
              >
                <span className="text-[12px] leading-[16px] font-medium">{kpi.label}:</span>
                <span className="font-mono text-[12px] leading-[16px] font-medium tabular-nums">
                  {kpi.value}
                </span>
              </div>
            );
          })}
        </div>
      </header>

      {/* Optional Local Video Preview Bar */}
      {activeVideoUrl && (
        <div className="rounded-[12px] border border-[var(--border-subtle,theme(colors.light-border))] bg-[var(--bg-surface-muted,theme(colors.light-surface-subtle))] p-3 flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0 text-[12px] leading-[16px] text-[var(--text-secondary,theme(colors.light-on-surface-muted))]">
              <Video className="w-4 h-4 text-primary shrink-0" aria-hidden="true" />
              <span className="truncate font-medium text-[var(--text-primary,theme(colors.light-on-surface))]">
                {pickedVideoName || session.attachmentName || "Pratinjau video lokal"}
              </span>
              <span className="hidden sm:inline whitespace-nowrap">
                — klik timestamp [MM:SS] untuk lompat
              </span>
            </div>
            {pickedVideoUrl && (
              <button
                type="button"
                onClick={handleClearLocalVideo}
                aria-label="Tutup pratinjau video"
                className="inline-flex items-center gap-1 px-2 py-1 rounded-[8px] text-[12px] font-medium text-[var(--text-secondary,theme(colors.light-on-surface-muted))] hover:bg-[var(--bg-surface,theme(colors.light-surface))] hover:text-danger transition-colors shrink-0"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Tutup</span>
              </button>
            )}
          </div>
          <video
            ref={videoRef}
            src={activeVideoUrl}
            controls
            preload="metadata"
            className="w-full max-h-[260px] rounded-[8px] bg-black"
          />
        </div>
      )}

      {/* Quick Action Row Inside Card */}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => void handleCopyWaClick()}
          className="btn-tactile inline-flex items-center justify-center gap-2 px-3 py-2 rounded-[10px] bg-whatsapp text-on-whatsapp text-[12px] leading-[16px] font-medium transition-colors duration-150 hover:opacity-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-whatsapp whitespace-nowrap shrink-0"
        >
          {displayedWaCopied ? (
            <Check key="copied" className="anim-menu-pop w-4 h-4" aria-hidden="true" />
          ) : (
            <Copy className="w-4 h-4" aria-hidden="true" />
          )}
          <span>{displayedWaCopied ? "Tersalin!" : "Salin Format WA"}</span>
        </button>

        <button
          type="button"
          disabled={exportingExcel}
          onClick={() => void handleExportExcel()}
          className="btn-tactile inline-flex items-center justify-center gap-2 px-3 py-2 rounded-[10px] bg-[var(--bg-surface,theme(colors.light-surface))] text-[var(--text-primary,theme(colors.light-on-surface))] border border-[var(--border-subtle,theme(colors.light-border))] text-[12px] leading-[16px] font-medium transition-colors duration-150 hover:bg-[var(--bg-surface-muted,theme(colors.light-surface-subtle))] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary whitespace-nowrap shrink-0 disabled:opacity-60 disabled:cursor-wait"
        >
          {exportingExcel ? (
            <Loader2 className="w-4 h-4 animate-spin text-primary" aria-hidden="true" />
          ) : (
            <FileSpreadsheet className="w-4 h-4 text-whatsapp" aria-hidden="true" />
          )}
          <span>{exportingExcel ? "Menyiapkan..." : "Unduh Rekap Excel (.xlsx)"}</span>
        </button>

        <button
          type="button"
          onClick={() => videoInputRef.current?.click()}
          className="inline-flex items-center justify-center gap-2 px-3 py-2 rounded-[10px] bg-[var(--bg-surface,theme(colors.light-surface))] text-[var(--text-primary,theme(colors.light-on-surface))] border border-[var(--border-subtle,theme(colors.light-border))] text-[12px] leading-[16px] font-medium transition-colors duration-150 hover:bg-[var(--bg-surface-muted,theme(colors.light-surface-subtle))] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary whitespace-nowrap shrink-0"
        >
          <Video className="w-4 h-4 text-primary" aria-hidden="true" />
          <span>{activeVideoUrl ? "Ganti Video Lokal" : "Pratinjau Video Lokal"}</span>
        </button>

        <button
          type="button"
          onClick={onOpenGeminiCheck}
          className="inline-flex items-center justify-center gap-2 px-3 py-2 rounded-[10px] bg-[var(--bg-surface,theme(colors.light-surface))] text-[var(--text-primary,theme(colors.light-on-surface))] border border-[var(--border-subtle,theme(colors.light-border))] text-[12px] leading-[16px] font-medium transition-colors duration-150 hover:bg-[var(--bg-surface-muted,theme(colors.light-surface-subtle))] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary whitespace-nowrap shrink-0"
        >
          <ExternalLink className="w-4 h-4 text-[var(--text-secondary,theme(colors.light-on-surface-muted))]" aria-hidden="true" />
          <span>Cek di Gemini</span>
        </button>
      </div>

      {actionError && (
        <p role="alert" className="text-[12px] leading-[16px] text-danger font-medium">
          {actionError}
        </p>
      )}

      {/* Vertical Accordion Stack (only 1st expanded by default) */}
      <div className="divide-y divide-[var(--border-subtle,theme(colors.light-border))] border border-[var(--border-subtle,theme(colors.light-border))] rounded-[12px] bg-[var(--bg-surface,theme(colors.light-surface))] overflow-hidden">
        {/* 1. Identitas & Ringkasan */}
        <div>
          <button
            type="button"
            aria-expanded={openSections.summary}
            onClick={() => toggle("summary")}
            className="w-full flex items-center justify-between gap-3 px-4 py-3 text-left hover:bg-[var(--bg-surface-muted,theme(colors.light-surface-subtle))] transition-colors duration-150"
          >
            <span className="font-title text-[15px] leading-[22px] font-semibold text-[var(--text-primary,theme(colors.light-on-surface))]">
              Identitas &amp; Ringkasan
            </span>
            <ChevronDown
              className={`w-[18px] h-[18px] text-[var(--text-secondary,theme(colors.light-on-surface-muted))] transition-transform duration-200 shrink-0 ${
                openSections.summary ? "rotate-180" : ""
              }`}
              aria-hidden="true"
            />
          </button>
          {openSections.summary && (
            <div className="px-4 pb-4 pt-1">
              {renderTextWithTimestamps(
                evaluation.summary,
                "text-[14px] leading-[22px] text-[var(--text-secondary,theme(colors.light-on-surface-muted))] text-pretty"
              )}
            </div>
          )}
        </div>

        {/* 2. Transkrip & Timestamp */}
        <div>
          <button
            type="button"
            aria-expanded={openSections.transcript}
            onClick={() => toggle("transcript")}
            className="w-full flex items-center justify-between gap-3 px-4 py-3 text-left hover:bg-[var(--bg-surface-muted,theme(colors.light-surface-subtle))] transition-colors duration-150"
          >
            <div className="flex items-center gap-2 min-w-0">
              <span className="font-title text-[15px] leading-[22px] font-semibold text-[var(--text-primary,theme(colors.light-on-surface))] truncate">
                Transkrip &amp; Timestamp
              </span>
              <span className="text-[12px] leading-[16px] font-medium text-[var(--text-secondary,theme(colors.light-on-surface-muted))] whitespace-nowrap tabular-nums shrink-0">
                {evaluation.transcript.length} baris
              </span>
            </div>
            <ChevronDown
              className={`w-[18px] h-[18px] text-[var(--text-secondary,theme(colors.light-on-surface-muted))] transition-transform duration-200 shrink-0 ${
                openSections.transcript ? "rotate-180" : ""
              }`}
              aria-hidden="true"
            />
          </button>
          <div
            className="anim-accordion"
            data-open={openSections.transcript ? "true" : "false"}
            aria-hidden={!openSections.transcript}
          >
            <div className="min-h-0 overflow-hidden">
              <div className="px-4 pb-4 pt-1 flex flex-col gap-2.5">
                {evaluation.transcript.length === 0 ? (
                  <p className="text-[14px] text-[var(--text-secondary,theme(colors.light-on-surface-muted))]">
                    Tidak ada catatan transkrip untuk sesi ini.
                  </p>
                ) : (
                  evaluation.transcript.map((line, idx) => {
                    const cleanTs = `[${line.timestamp.replace(/^\[|\]$/g, "")}]`;
                    return (
                      <div
                        key={idx}
                        className={`flex items-baseline gap-3 rounded-[8px] px-1.5 -mx-1.5 ${
                          pulsedTranscriptIdx === idx ? "anim-pulse-row" : ""
                        }`}
                      >
                        {activeVideoUrl ? (
                          <button
                            type="button"
                            onClick={() => {
                              handleJumpToTimestamp(cleanTs);
                              triggerPulse("transcript", idx);
                            }}
                            title={`Lompat ke ${cleanTs}`}
                            className={`font-mono text-[12px] leading-[16px] font-medium tabular-nums shrink-0 underline decoration-dotted hover:opacity-80 cursor-pointer ${
                              line.flagged ? "text-danger" : "text-primary"
                            }`}
                          >
                            {cleanTs}
                          </button>
                        ) : (
                          <span
                            className={`font-mono text-[12px] leading-[16px] font-medium tabular-nums shrink-0 ${
                              line.flagged ? "text-danger" : "text-primary"
                            }`}
                          >
                            {cleanTs}
                          </span>
                        )}
                        <div className="text-[14px] leading-[22px] text-[var(--text-secondary,theme(colors.light-on-surface-muted))]">
                          <span className="font-medium text-[var(--text-primary,theme(colors.light-on-surface))] mr-1.5">
                            {line.speaker}:
                          </span>
                          <span>&ldquo;{line.text}&rdquo;</span>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>
        </div>

        {/* 3. Checklist Roleplay */}
        <div>
          <button
            type="button"
            aria-expanded={openSections.checklist}
            onClick={() => toggle("checklist")}
            className="w-full flex items-center justify-between gap-3 px-4 py-3 text-left hover:bg-[var(--bg-surface-muted,theme(colors.light-surface-subtle))] transition-colors duration-150"
          >
            <div className="flex items-center gap-2 min-w-0">
              <span className="font-title text-[15px] leading-[22px] font-semibold text-[var(--text-primary,theme(colors.light-on-surface))] truncate">
                Checklist Roleplay
              </span>
              <span className="text-[12px] leading-[16px] font-medium text-[var(--text-secondary,theme(colors.light-on-surface-muted))] whitespace-nowrap tabular-nums shrink-0">
                {checklistSummary.passedCount} sesuai • {checklistSummary.missedCount} terlewat
                {checklistSummary.manualCount > 0
                  ? ` • ${checklistSummary.manualCount} cek manual`
                  : ""}
              </span>
            </div>
            <ChevronDown
              className={`w-[18px] h-[18px] text-[var(--text-secondary,theme(colors.light-on-surface-muted))] transition-transform duration-200 shrink-0 ${
                openSections.checklist ? "rotate-180" : ""
              }`}
              aria-hidden="true"
            />
          </button>
          <div
            className="anim-accordion"
            data-open={openSections.checklist ? "true" : "false"}
            aria-hidden={!openSections.checklist}
          >
            <div className="min-h-0 overflow-hidden">
              <div className="px-4 pb-4 pt-1 flex flex-col gap-2">
                {checklistSummary.hasOverrides && (
                  <div className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-[8px] bg-primary-tint/60 text-[12px] text-on-primary-tint">
                    <span>Ada penyesuaian manual — skor dan format WA ikut diperbarui.</span>
                    <button
                      type="button"
                      onClick={() => setChecklistOverrides({})}
                      className="font-semibold underline whitespace-nowrap shrink-0"
                    >
                      Reset
                    </button>
                  </div>
                )}

                {sortedChecklist.map(({ item, originalIndex }) => {
                  const state = getItemState(item.passed, originalIndex);
                  const cleanTs = item.timestamp
                    ? `[${item.timestamp.replace(/^\[|\]$/g, "")}]`
                    : "";
                  return (
                    <div
                      key={originalIndex}
                      className={`flex flex-col gap-2 px-3 py-2.5 rounded-[10px] ${
                        pulsedChecklistIdx === originalIndex ? "anim-pulse-row " : ""
                      }${
                        state === "passed"
                          ? "bg-whatsapp-tint/70 text-on-whatsapp-tint"
                          : state === "manual"
                            ? "bg-warning-tint text-on-warning-tint"
                            : "bg-danger-tint text-on-danger-tint"
                      }`}
                    >
                      <div className="flex items-start gap-2.5">
                        {state === "passed" ? (
                          <CheckCircle2 className="w-4 h-4 text-whatsapp shrink-0 mt-0.5" aria-hidden="true" />
                        ) : state === "manual" ? (
                          <AlertTriangle className="w-4 h-4 text-warning shrink-0 mt-0.5" aria-hidden="true" />
                        ) : (
                          <XCircle className="w-4 h-4 text-danger shrink-0 mt-0.5" aria-hidden="true" />
                        )}
                        <div className="flex-1 min-w-0">
                          <p className="text-[14px] leading-[20px]">
                            {item.item}
                            {cleanTs ? (
                              activeVideoUrl ? (
                                <button
                                  type="button"
                                  onClick={() => {
                                    handleJumpToTimestamp(cleanTs);
                                    triggerPulse("checklist", originalIndex);
                                  }}
                                  title={`Lompat ke ${cleanTs}`}
                                  className="font-mono text-[12px] tabular-nums ml-1.5 underline decoration-dotted hover:opacity-80 cursor-pointer"
                                >
                                  {cleanTs}
                                </button>
                              ) : (
                                <span className="font-mono text-[12px] tabular-nums ml-1.5 opacity-85">
                                  {cleanTs}
                                </span>
                              )
                            ) : null}
                          </p>
                          {item.note && (
                            <p className="text-[12px] leading-[18px] opacity-85 mt-0.5">
                              {item.note}
                            </p>
                          )}
                        </div>
                      </div>

                      {/* Manual Reviewer Override Controls */}
                      <div
                        role="group"
                        aria-label={`Ubah status ${item.item}`}
                        className="flex flex-wrap items-center gap-1.5 pl-6"
                      >
                        {(
                          [
                            { id: "passed", label: "Sesuai" },
                            { id: "missed", label: "Terlewat" },
                            { id: "manual", label: "Perlu Cek Manual" },
                          ] as const
                        ).map((opt) => {
                          const active = state === opt.id;
                          return (
                            <button
                              key={opt.id}
                              type="button"
                              aria-pressed={active}
                              onClick={() => setItemState(originalIndex, item.passed, opt.id)}
                              className={`px-2 py-0.5 rounded-full text-[11px] leading-[16px] font-medium border transition-colors ${
                                active
                                  ? opt.id === "passed"
                                    ? "bg-whatsapp text-on-whatsapp border-whatsapp"
                                    : opt.id === "manual"
                                      ? "bg-warning text-white border-warning"
                                      : "bg-danger text-on-danger border-danger"
                                  : "bg-[var(--bg-surface,theme(colors.light-surface))]/80 text-[var(--text-primary,theme(colors.light-on-surface))] border-[var(--border-subtle,theme(colors.light-border))] hover:opacity-90"
                              }`}
                            >
                              {opt.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>

        {/* 4. Visual & Gestur */}
        <div>
          <button
            type="button"
            aria-expanded={openSections.visual}
            onClick={() => toggle("visual")}
            className="w-full flex items-center justify-between gap-3 px-4 py-3 text-left hover:bg-[var(--bg-surface-muted,theme(colors.light-surface-subtle))] transition-colors duration-150"
          >
            <span className="font-title text-[15px] leading-[22px] font-semibold text-[var(--text-primary,theme(colors.light-on-surface))]">
              Visual &amp; Gestur
            </span>
            <ChevronDown
              className={`w-[18px] h-[18px] text-[var(--text-secondary,theme(colors.light-on-surface-muted))] transition-transform duration-200 shrink-0 ${
                openSections.visual ? "rotate-180" : ""
              }`}
              aria-hidden="true"
            />
          </button>
          {openSections.visual && (
            <div className="px-4 pb-4 pt-1">
              <p className="text-[14px] leading-[22px] text-[var(--text-secondary,theme(colors.light-on-surface-muted))] text-pretty">
                {evaluation.visualNotes}
              </p>
            </div>
          )}
        </div>

        {/* 5. Penjelasan Lengkap */}
        <div>
          <button
            type="button"
            aria-expanded={openSections.explanation}
            onClick={() => toggle("explanation")}
            className="w-full flex items-center justify-between gap-3 px-4 py-3 text-left hover:bg-[var(--bg-surface-muted,theme(colors.light-surface-subtle))] transition-colors duration-150"
          >
            <span className="font-title text-[15px] leading-[22px] font-semibold text-[var(--text-primary,theme(colors.light-on-surface))]">
              Penjelasan Lengkap
            </span>
            <ChevronDown
              className={`w-[18px] h-[18px] text-[var(--text-secondary,theme(colors.light-on-surface-muted))] transition-transform duration-200 shrink-0 ${
                openSections.explanation ? "rotate-180" : ""
              }`}
              aria-hidden="true"
            />
          </button>
          {openSections.explanation && (
            <div className="px-4 pb-4 pt-1">
              {renderTextWithTimestamps(
                evaluation.fullExplanation,
                "text-[14px] leading-[22px] text-[var(--text-secondary,theme(colors.light-on-surface-muted))] text-pretty"
              )}
            </div>
          )}
        </div>
      </div>
    </article>
  );
};
