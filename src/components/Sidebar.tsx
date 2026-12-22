import React from "react";
import { FileText, MessageSquare, Plus, Settings, X } from "lucide-react";
import { EvaluationSession, HealthStatus } from "../types";

interface SidebarProps {
  sessions: EvaluationSession[];
  activeSessionId: string | null;
  roleCount: number;
  health: HealthStatus;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  onNewEvaluation: () => void;
  onSelectSession: (id: string) => void;
  onOpenModal: (tab: "skrip" | "pengaturan") => void;
}

const GROUPS: Array<EvaluationSession["group"]> = ["Hari Ini", "Kemarin", "Sebelumnya"];

export const Sidebar: React.FC<SidebarProps> = ({
  sessions,
  activeSessionId,
  roleCount,
  health,
  mobileOpen,
  onCloseMobile,
  onNewEvaluation,
  onSelectSession,
  onOpenModal,
}) => {
  const statusDotClass = (status: EvaluationSession["evaluation"]["overallStatus"]) => {
    if (status === "Sesuai Standar") return "bg-whatsapp";
    if (status === "Kurang Standar") return "bg-danger";
    return "bg-warning";
  };

  const sidebarContent = (
    <aside className="w-[260px] shrink-0 h-full flex flex-col bg-light-surface border-r border-light-border">
      {/* Top App Identity */}
      <div className="px-4 pt-4 pb-3 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-8 h-8 rounded-[10px] bg-primary text-on-primary flex items-center justify-center shrink-0">
            <MessageSquare className="w-[18px] h-[18px]" strokeWidth={2} aria-hidden="true" />
          </div>
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="font-title text-[15px] leading-[22px] font-semibold tracking-[-0.1px] text-light-on-surface truncate">
              Evaluator Roleplay
            </span>
            <span className="px-1.5 py-0.5 rounded-[6px] bg-light-surface-subtle border border-light-border text-[11px] leading-[14px] font-semibold text-light-on-surface-muted shrink-0">
              v3
            </span>
          </div>
        </div>

        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="Tutup menu"
          className="lg:hidden inline-flex items-center justify-center w-8 h-8 rounded-[10px] text-light-on-surface-muted hover:bg-light-surface-subtle"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Primary CTA */}
      <div className="px-4 pb-3">
        <button
          type="button"
          onClick={() => {
            onNewEvaluation();
            onCloseMobile();
          }}
          className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 rounded-[10px] bg-primary text-on-primary text-[14px] leading-[20px] font-medium transition-colors duration-150 hover:opacity-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary whitespace-nowrap"
        >
          <Plus className="w-[18px] h-[18px]" strokeWidth={2} aria-hidden="true" />
          <span>Evaluasi Baru</span>
        </button>
      </div>

      {/* Compact Navigation */}
      <nav aria-label="Menu utama" className="px-3 pb-3 border-b border-light-border flex flex-col gap-1">
        <button
          type="button"
          onClick={() => {
            onOpenModal("skrip");
            onCloseMobile();
          }}
          className="w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-[10px] text-light-on-surface hover:bg-light-surface-subtle transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          <span className="flex items-center gap-2 min-w-0">
            <FileText className="w-[18px] h-[18px] text-light-on-surface-muted shrink-0" aria-hidden="true" />
            <span className="text-[14px] leading-[20px] font-medium whitespace-nowrap">Skrip Aktif</span>
          </span>
          <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-primary-tint text-on-primary-tint text-[12px] leading-[14px] font-semibold tabular-nums whitespace-nowrap shrink-0">
            {roleCount} Role
          </span>
        </button>

        <button
          type="button"
          onClick={() => {
            onOpenModal("pengaturan");
            onCloseMobile();
          }}
          className="w-full flex items-center gap-2 px-2.5 py-2 rounded-[10px] text-light-on-surface-muted hover:bg-light-surface-subtle hover:text-light-on-surface transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          <Settings className="w-[18px] h-[18px] shrink-0" aria-hidden="true" />
          <span className="text-[14px] leading-[20px] font-medium whitespace-nowrap">Pengaturan</span>
        </button>
      </nav>

      {/* Scrollable Riwayat List */}
      <div className="flex-1 overflow-y-auto px-3 py-3 flex flex-col gap-4">
        {sessions.length === 0 ? (
          <div className="px-2 py-6 text-center">
            <p className="text-[13px] text-light-on-surface-muted">
              Belum ada riwayat evaluasi.
            </p>
          </div>
        ) : (
          GROUPS.map((groupName) => {
            const items = sessions.filter((s) => s.group === groupName);
            if (items.length === 0) return null;
            const isPast = groupName !== "Hari Ini";

            return (
              <div key={groupName}>
                <p className="px-2 pb-1 text-[12px] leading-[14px] font-semibold tracking-[0.2px] text-light-on-surface-muted">
                  {groupName}
                </p>
                <ul className="flex flex-col gap-1">
                  {items.map((session) => {
                    const isActive = session.id === activeSessionId;
                    return (
                      <li key={session.id}>
                        <button
                          type="button"
                          aria-current={isActive ? "page" : undefined}
                          onClick={() => {
                            onSelectSession(session.id);
                            onCloseMobile();
                          }}
                          className={`w-full flex items-center gap-2 px-2.5 py-2 rounded-[10px] text-left transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                            isActive
                              ? "bg-primary-tint text-on-primary-tint font-medium"
                              : isPast
                              ? "text-light-on-surface-muted hover:bg-light-surface-subtle hover:text-light-on-surface"
                              : "text-light-on-surface hover:bg-light-surface-subtle"
                          }`}
                        >
                          <span
                            className={`w-2 h-2 rounded-full shrink-0 ${statusDotClass(
                              session.evaluation.overallStatus
                            )}`}
                            aria-label={session.evaluation.overallStatus}
                          />
                          <span className="text-[14px] leading-[20px] truncate">
                            {session.sidebarLabel}
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            );
          })
        )}
      </div>

      {/* Quiet Bottom Status Strip */}
      <div className="px-4 py-3 border-t border-light-border flex items-center gap-2 bg-light-surface">
        <span
          className={`inline-block w-2 h-2 rounded-full shrink-0 ${
            health.geminiConfigured ? "bg-whatsapp" : "bg-warning"
          }`}
          aria-hidden="true"
        />
        <span className="text-[12px] leading-[16px] font-medium text-light-on-surface-muted truncate">
          {health.geminiConfigured
            ? "Penilaian Otomatis Aktif"
            : "Layanan Belum Siap"}
        </span>
      </div>
    </aside>
  );

  return (
    <>
      {/* Desktop Sticky Sidebar */}
      <div className="hidden lg:block sticky top-0 h-screen shrink-0 z-30">
        {sidebarContent}
      </div>

      {/* Mobile Drawer Overlay */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-light-on-background/35 backdrop-blur-[2px]"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <div className="relative z-10 h-full shadow-[0_20px_50px_rgba(15,23,42,0.18)]">
            {sidebarContent}
          </div>
        </div>
      )}
    </>
  );
};
