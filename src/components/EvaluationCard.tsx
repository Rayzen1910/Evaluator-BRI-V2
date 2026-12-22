import React, { useState } from "react";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  Copy,
  ExternalLink,
  XCircle,
} from "lucide-react";
import { EvaluationSession } from "../types";
import { RichTextWithTimestamps } from "./RichTextWithTimestamps";

interface EvaluationCardProps {
  session: EvaluationSession;
  onCopyWa: () => void;
  waCopied: boolean;
  onOpenGeminiCheck: () => void;
}

export const EvaluationCard: React.FC<EvaluationCardProps> = ({
  session,
  onCopyWa,
  waCopied,
  onOpenGeminiCheck,
}) => {
  const { evaluation } = session;
  const [openSections, setOpenSections] = useState<Record<string, boolean>>({
    summary: true,
    transcript: false,
    checklist: false,
    visual: false,
    explanation: false,
  });

  const toggle = (key: string) => {
    setOpenSections((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const passedCount = evaluation.checklist.filter((c) => c.passed).length;
  const missedCount = evaluation.checklist.length - passedCount;
  const sortedChecklist = [
    ...evaluation.checklist.filter((c) => !c.passed),
    ...evaluation.checklist.filter((c) => c.passed),
  ];

  const statusBadgeStyle = () => {
    if (evaluation.overallStatus === "Sesuai Standar") {
      return {
        wrap: "bg-whatsapp-tint text-on-whatsapp-tint",
        dot: "bg-whatsapp",
      };
    }
    if (evaluation.overallStatus === "Kurang Standar") {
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
    <article className="bg-light-surface border border-light-border rounded-[12px] p-5 sm:p-6 shadow-[0_1px_2px_rgba(15,23,42,0.04)] flex flex-col gap-4">
      {/* Card Header Row */}
      <header className="flex flex-col gap-3 pb-4 border-b border-light-border">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-title text-[16px] leading-[24px] font-semibold tracking-[-0.15px] text-light-on-surface">
            {evaluation.staffName} • {evaluation.role} • {evaluation.unitName}
          </h2>
          <span
            role="status"
            className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[12px] leading-[14px] font-semibold whitespace-nowrap shrink-0 ${statusStyle.wrap}`}
          >
            <span className={`w-1.5 h-1.5 rounded-full ${statusStyle.dot}`} aria-hidden="true" />
            <span>{evaluation.overallStatus}</span>
          </span>
        </div>

        {/* Compact KPI Strip */}
        <div className="flex flex-wrap items-center gap-2">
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
                className="inline-flex items-center gap-1.5 px-3 py-1 rounded-[10px] bg-light-surface-subtle border border-light-border text-light-on-surface"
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

      {/* Quick Action Row Inside Card */}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={onCopyWa}
          className="inline-flex items-center justify-center gap-2 px-3 py-2 rounded-[10px] bg-whatsapp text-on-whatsapp text-[12px] leading-[16px] font-medium transition-colors duration-150 hover:opacity-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-whatsapp whitespace-nowrap shrink-0"
        >
          {waCopied ? (
            <Check className="w-4 h-4" aria-hidden="true" />
          ) : (
            <Copy className="w-4 h-4" aria-hidden="true" />
          )}
          <span>{waCopied ? "Tersalin!" : "Salin Format WA"}</span>
        </button>

        <button
          type="button"
          onClick={onOpenGeminiCheck}
          className="inline-flex items-center justify-center gap-2 px-3 py-2 rounded-[10px] bg-light-surface text-light-on-surface border border-light-border text-[12px] leading-[16px] font-medium transition-colors duration-150 hover:bg-light-surface-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary whitespace-nowrap shrink-0"
        >
          <ExternalLink className="w-4 h-4 text-light-on-surface-muted" aria-hidden="true" />
          <span>Cek di Gemini</span>
        </button>
      </div>

      {/* Vertical Accordion Stack (only 1st expanded by default) */}
      <div className="divide-y divide-light-border border border-light-border rounded-[12px] bg-light-surface overflow-hidden">
        {/* 1. Identitas & Ringkasan */}
        <div>
          <button
            type="button"
            aria-expanded={openSections.summary}
            onClick={() => toggle("summary")}
            className="w-full flex items-center justify-between gap-3 px-4 py-3 text-left hover:bg-light-surface-subtle transition-colors duration-150"
          >
            <span className="font-title text-[15px] leading-[22px] font-semibold text-light-on-surface">
              Identitas &amp; Ringkasan
            </span>
            <ChevronDown
              className={`w-[18px] h-[18px] text-light-on-surface-muted transition-transform duration-200 shrink-0 ${
                openSections.summary ? "rotate-180" : ""
              }`}
              aria-hidden="true"
            />
          </button>
          {openSections.summary && (
            <div className="px-4 pb-4 pt-1">
              <RichTextWithTimestamps
                text={evaluation.summary}
                className="text-[14px] leading-[22px] text-light-on-surface-muted text-pretty"
              />
            </div>
          )}
        </div>

        {/* 2. Transkrip & Timestamp */}
        <div>
          <button
            type="button"
            aria-expanded={openSections.transcript}
            onClick={() => toggle("transcript")}
            className="w-full flex items-center justify-between gap-3 px-4 py-3 text-left hover:bg-light-surface-subtle transition-colors duration-150"
          >
            <div className="flex items-center gap-2 min-w-0">
              <span className="font-title text-[15px] leading-[22px] font-semibold text-light-on-surface truncate">
                Transkrip &amp; Timestamp
              </span>
              <span className="text-[12px] leading-[16px] font-medium text-light-on-surface-muted whitespace-nowrap tabular-nums shrink-0">
                {evaluation.transcript.length} baris
              </span>
            </div>
            <ChevronDown
              className={`w-[18px] h-[18px] text-light-on-surface-muted transition-transform duration-200 shrink-0 ${
                openSections.transcript ? "rotate-180" : ""
              }`}
              aria-hidden="true"
            />
          </button>
          {openSections.transcript && (
            <div className="px-4 pb-4 pt-1 flex flex-col gap-2.5">
              {evaluation.transcript.length === 0 ? (
                <p className="text-[14px] text-light-on-surface-muted">
                  Tidak ada catatan transkrip untuk sesi ini.
                </p>
              ) : (
                evaluation.transcript.map((line, idx) => (
                  <div key={idx} className="flex items-baseline gap-3">
                    <span
                      className={`font-mono text-[12px] leading-[16px] font-medium tabular-nums shrink-0 ${
                        line.flagged ? "text-danger" : "text-primary"
                      }`}
                    >
                      [{line.timestamp.replace(/^\[|\]$/g, "")}]
                    </span>
                    <div className="text-[14px] leading-[22px] text-light-on-surface-muted">
                      <span className="font-medium text-light-on-surface mr-1.5">
                        {line.speaker}:
                      </span>
                      <span>&ldquo;{line.text}&rdquo;</span>
                    </div>
                  </div>
                ))
              )}
            </div>
          )}
        </div>

        {/* 3. Checklist Roleplay */}
        <div>
          <button
            type="button"
            aria-expanded={openSections.checklist}
            onClick={() => toggle("checklist")}
            className="w-full flex items-center justify-between gap-3 px-4 py-3 text-left hover:bg-light-surface-subtle transition-colors duration-150"
          >
            <div className="flex items-center gap-2 min-w-0">
              <span className="font-title text-[15px] leading-[22px] font-semibold text-light-on-surface truncate">
                Checklist Roleplay
              </span>
              <span className="text-[12px] leading-[16px] font-medium text-light-on-surface-muted whitespace-nowrap tabular-nums shrink-0">
                {passedCount} sesuai • {missedCount} terlewat
              </span>
            </div>
            <ChevronDown
              className={`w-[18px] h-[18px] text-light-on-surface-muted transition-transform duration-200 shrink-0 ${
                openSections.checklist ? "rotate-180" : ""
              }`}
              aria-hidden="true"
            />
          </button>
          {openSections.checklist && (
            <div className="px-4 pb-4 pt-1 flex flex-col gap-2">
              {sortedChecklist.map((item, idx) => (
                <div
                  key={idx}
                  className={`flex items-start gap-2.5 px-3 py-2 rounded-[10px] ${
                    item.passed
                      ? "bg-whatsapp-tint/70 text-on-whatsapp-tint"
                      : "bg-danger-tint text-on-danger-tint"
                  }`}
                >
                  {item.passed ? (
                    <CheckCircle2 className="w-4 h-4 text-whatsapp shrink-0 mt-0.5" aria-hidden="true" />
                  ) : (
                    <XCircle className="w-4 h-4 text-danger shrink-0 mt-0.5" aria-hidden="true" />
                  )}
                  <div className="flex-1 min-w-0">
                    <p className="text-[14px] leading-[20px]">
                      {item.item}
                      {item.timestamp ? (
                        <span className="font-mono text-[12px] tabular-nums ml-1.5 opacity-85">
                          [{item.timestamp.replace(/^\[|\]$/g, "")}]
                        </span>
                      ) : null}
                    </p>
                    {item.note && (
                      <p className="text-[12px] leading-[18px] opacity-85 mt-0.5">
                        {item.note}
                      </p>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* 4. Visual & Gestur */}
        <div>
          <button
            type="button"
            aria-expanded={openSections.visual}
            onClick={() => toggle("visual")}
            className="w-full flex items-center justify-between gap-3 px-4 py-3 text-left hover:bg-light-surface-subtle transition-colors duration-150"
          >
            <span className="font-title text-[15px] leading-[22px] font-semibold text-light-on-surface">
              Visual &amp; Gestur
            </span>
            <ChevronDown
              className={`w-[18px] h-[18px] text-light-on-surface-muted transition-transform duration-200 shrink-0 ${
                openSections.visual ? "rotate-180" : ""
              }`}
              aria-hidden="true"
            />
          </button>
          {openSections.visual && (
            <div className="px-4 pb-4 pt-1">
              <p className="text-[14px] leading-[22px] text-light-on-surface-muted text-pretty">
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
            className="w-full flex items-center justify-between gap-3 px-4 py-3 text-left hover:bg-light-surface-subtle transition-colors duration-150"
          >
            <span className="font-title text-[15px] leading-[22px] font-semibold text-light-on-surface">
              Penjelasan Lengkap
            </span>
            <ChevronDown
              className={`w-[18px] h-[18px] text-light-on-surface-muted transition-transform duration-200 shrink-0 ${
                openSections.explanation ? "rotate-180" : ""
              }`}
              aria-hidden="true"
            />
          </button>
          {openSections.explanation && (
            <div className="px-4 pb-4 pt-1">
              <RichTextWithTimestamps
                text={evaluation.fullExplanation}
                className="text-[14px] leading-[22px] text-light-on-surface-muted text-pretty"
              />
            </div>
          )}
        </div>
      </div>
    </article>
  );
};
