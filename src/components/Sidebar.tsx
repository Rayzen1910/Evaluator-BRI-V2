import React, { useEffect, useRef, useState } from "react";
import {
  ChevronDown,
  ChevronUp,
  FileText,
  Loader2,
  MoreVertical,
  Pencil,
  Plus,
  Settings,
  Trash2,
  X,
} from "lucide-react";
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
  onRenameSession: (id: string, newTitle: string) => void;
  onDeleteSession: (id: string) => void;
  onOpenModal: (tab: "skrip" | "pengaturan") => void;
}

export const Sidebar: React.FC<SidebarProps> = ({
  sessions,
  activeSessionId,
  roleCount,
  health,
  mobileOpen,
  onCloseMobile,
  onNewEvaluation,
  onSelectSession,
  onRenameSession,
  onDeleteSession,
  onOpenModal,
}) => {
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [menuPos, setMenuPos] = useState<{ top: number; left?: number; right?: number } | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState("");
  const [showAllDone, setShowAllDone] = useState(false);
  const menuContainerRef = useRef<HTMLDivElement | null>(null);
  const editInputRef = useRef<HTMLInputElement | null>(null);

  const closeMenu = () => {
    setOpenMenuId(null);
    setMenuPos(null);
  };

  useEffect(() => {
    if (!openMenuId) return;
    const handlePointerDown = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest("[data-sidebar-menu]")) return;
      closeMenu();
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        closeMenu();
      }
    };
    const handleScroll = () => {
      closeMenu();
    };
    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    window.addEventListener("scroll", handleScroll, true);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("scroll", handleScroll, true);
    };
  }, [openMenuId]);

  useEffect(() => {
    if (editingId && editInputRef.current) {
      editInputRef.current.focus();
      editInputRef.current.select();
    }
  }, [editingId]);

  const statusDotClass = (status: EvaluationSession["evaluation"]["overallStatus"]) => {
    if (status === "Sesuai Standar") return "bg-whatsapp";
    if (status === "Kurang Standar") return "bg-danger";
    return "bg-warning";
  };

  const commitRename = (id: string) => {
    const trimmed = editingTitle.trim();
    if (trimmed) {
      onRenameSession(id, trimmed);
    }
    setEditingId(null);
    setEditingTitle("");
  };

  const cancelRename = () => {
    setEditingId(null);
    setEditingTitle("");
  };

  const sortedSessions = [...sessions].sort((a, b) => b.createdAt - a.createdAt);
  const analyzingSessions = sortedSessions.filter((s) => s.workflowStatus === "analyzing");
  const unreadSessions = sortedSessions.filter((s) => s.workflowStatus === "unread");
  const doneSessions = sortedSessions.filter(
    (s) => s.workflowStatus !== "analyzing" && s.workflowStatus !== "unread"
  );

  const renderSessionIndicator = (session: EvaluationSession) => {
    if (session.workflowStatus === "analyzing") {
      return (
        <Loader2
          className="w-3.5 h-3.5 text-primary animate-spin shrink-0"
          aria-label="Sedang dianalisis"
        />
      );
    }
    if (session.workflowStatus === "unread") {
      return (
        <span
          className="w-2 h-2 rounded-full bg-primary shrink-0"
          aria-label="Belum dilihat"
        />
      );
    }
    return (
      <span
        className={`w-2 h-2 rounded-full shrink-0 ${statusDotClass(
          session.evaluation.overallStatus
        )}`}
        aria-label={session.evaluation.overallStatus}
      />
    );
  };

  const renderSessionRow = (
    session: EvaluationSession,
    variant: "desktop" | "mobile" = "desktop"
  ) => {
    const isActive = session.id === activeSessionId;
    const isMenuOpen = openMenuId === session.id;
    const isEditing = editingId === session.id;
    const isMobile = variant === "mobile";
    const isAnalyzing = session.workflowStatus === "analyzing";
    const isUnread = session.workflowStatus === "unread";

    return (
      <li key={session.id} className="relative group" data-sidebar-menu={isMenuOpen ? "true" : undefined}>
        {isEditing ? (
          <div className="flex items-center gap-2 px-2 py-1.5 rounded-[10px] bg-light-surface-subtle border border-primary/40">
            {renderSessionIndicator(session)}
            <input
              ref={editInputRef}
              type="text"
              value={editingTitle}
              onChange={(e) => setEditingTitle(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  commitRename(session.id);
                } else if (e.key === "Escape") {
                  e.preventDefault();
                  cancelRename();
                }
              }}
              onBlur={cancelRename}
              aria-label="Ganti nama riwayat"
              className="w-full min-w-0 bg-white text-[14px] leading-[20px] text-light-on-surface px-1.5 py-0.5 rounded-[6px] border border-slate-200 focus:outline-none focus:ring-2 focus:ring-primary/40"
            />
          </div>
        ) : (
          <div className="relative flex items-center">
            <button
              type="button"
              aria-current={isActive ? "page" : undefined}
              onClick={() => {
                onSelectSession(session.id);
                onCloseMobile();
              }}
              className={`w-full flex items-center gap-2 text-left transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                isMobile
                  ? `min-h-[48px] pl-3 pr-11 py-3 rounded-[12px] ${
                      isActive
                        ? "bg-primary-tint text-on-primary-tint font-medium"
                        : isUnread
                        ? "text-[var(--text-primary)] font-semibold hover:bg-[var(--bg-surface-muted)]"
                        : "text-[var(--text-primary)] hover:bg-[var(--bg-surface-muted)]"
                    }`
                  : `pl-2.5 pr-8 py-2 rounded-[10px] ${
                      isActive
                        ? "bg-primary-tint text-on-primary-tint font-medium"
                        : isUnread
                        ? "text-light-on-surface font-semibold hover:bg-light-surface-subtle"
                        : "text-light-on-surface hover:bg-light-surface-subtle"
                    }`
              }`}
            >
              {renderSessionIndicator(session)}
              <span
                className={`text-[14px] leading-[20px] truncate ${
                  isAnalyzing ? "animate-pulse" : ""
                }`}
              >
                {session.sidebarLabel}
              </span>
            </button>

            <button
              type="button"
              aria-label="Aksi riwayat"
              aria-expanded={isMenuOpen}
              aria-haspopup="menu"
              data-sidebar-menu="true"
              onClick={(e) => {
                e.stopPropagation();
                if (openMenuId === session.id) {
                  closeMenu();
                  return;
                }
                const rect = e.currentTarget.getBoundingClientRect();
                const top = Math.min(rect.top, window.innerHeight - 130);
                const nearRightEdge = rect.right + 8 + 156 > window.innerWidth - 12;
                setMenuPos(
                  isMobile || nearRightEdge ? { top, right: 12 } : { top, left: rect.right + 8 }
                );
                setOpenMenuId(session.id);
              }}
              className={`absolute right-1 inline-flex items-center justify-center rounded-[8px] transition-opacity duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                isMobile ? "w-10 h-10 opacity-100" : "w-7 h-7"
              } ${
                !isMobile && (isMenuOpen || isActive)
                  ? "opacity-100"
                  : !isMobile
                  ? "opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
                  : ""
              } ${
                isActive
                  ? "text-on-primary-tint/80 hover:bg-black/5 hover:text-on-primary-tint"
                  : "text-light-on-surface-muted hover:bg-black/5 hover:text-light-on-surface"
              }`}
            >
              <MoreVertical className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        )}

        {isMenuOpen && menuPos && (
          <div
            ref={menuContainerRef}
            role="menu"
            data-sidebar-menu="true"
            onClick={(e) => e.stopPropagation()}
            style={{ position: "fixed", left: menuPos.left, right: menuPos.right, top: menuPos.top }}
            className="anim-menu-pop fixed z-50 min-w-[156px] max-w-[calc(100vw-24px)] rounded-[12px] bg-white border border-slate-200 shadow-[0_8px_24px_rgba(15,23,42,0.12)] py-1"
          >
            {!isAnalyzing && (
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  closeMenu();
                  setEditingId(session.id);
                  setEditingTitle(session.sidebarLabel);
                }}
                className="w-full flex items-center gap-2.5 px-3 py-2 text-left text-[13px] leading-[18px] text-slate-700 hover:bg-slate-50 transition-colors"
              >
                <Pencil className="w-3.5 h-3.5 text-slate-500 shrink-0" aria-hidden="true" />
                <span>Ganti nama</span>
              </button>
            )}

            <button
              type="button"
              role="menuitem"
              onClick={() => {
                closeMenu();
                onDeleteSession(session.id);
              }}
              className="w-full flex items-center gap-2.5 px-3 py-2 text-left text-[13px] leading-[18px] text-slate-700 hover:bg-red-50 hover:text-red-600 transition-colors group/del"
            >
              <Trash2 className="w-3.5 h-3.5 text-slate-500 group-hover/del:text-red-600 shrink-0" aria-hidden="true" />
              <span>Hapus</span>
            </button>
          </div>
        )}
      </li>
    );
  };

  const renderWorkflowSections = (variant: "desktop" | "mobile") => {
    const isMobile = variant === "mobile";
    const headingClass = isMobile
      ? "px-3 pb-1.5 flex items-center justify-between text-[12px] leading-[16px] font-semibold tracking-[0.2px] text-[var(--text-secondary)]"
      : "px-2 pb-1 flex items-center justify-between text-[12px] leading-[14px] font-semibold tracking-[0.2px] text-light-on-surface-muted";
    const listClass = isMobile ? "flex flex-col gap-0.5" : "flex flex-col gap-1";

    return (
      <>
        {analyzingSessions.length > 0 && (
          <div>
            <p className={headingClass}>
              <span className="inline-flex items-center gap-1.5">
                <Loader2 className="w-3 h-3 text-primary animate-spin shrink-0" aria-hidden="true" />
                <span>Sedang Dianalisis</span>
              </span>
              <span className="px-1.5 py-0.5 rounded-full bg-primary-tint text-on-primary-tint text-[11px] leading-[12px] font-semibold tabular-nums">
                {analyzingSessions.length}
              </span>
            </p>
            <ul className={listClass}>
              {analyzingSessions.map((session) => renderSessionRow(session, variant))}
            </ul>
          </div>
        )}

        {unreadSessions.length > 0 && (
          <div>
            <p className={headingClass}>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-primary shrink-0" aria-hidden="true" />
                <span>Belum Dilihat</span>
              </span>
              <span className="px-1.5 py-0.5 rounded-full bg-primary text-on-primary text-[11px] leading-[12px] font-semibold tabular-nums">
                {unreadSessions.length}
              </span>
            </p>
            <ul className={listClass}>
              {unreadSessions.map((session) => renderSessionRow(session, variant))}
            </ul>
          </div>
        )}

        {doneSessions.length > 0 && (() => {
          const DONE_PREVIEW_COUNT = 5;
          const hasOverflow = doneSessions.length > DONE_PREVIEW_COUNT;
          const hiddenCount = Math.max(0, doneSessions.length - DONE_PREVIEW_COUNT);
          const activeInHiddenTail =
            hasOverflow &&
            activeSessionId !== null &&
            doneSessions.slice(DONE_PREVIEW_COUNT).some((s) => s.id === activeSessionId);
          const isExpanded = showAllDone || activeInHiddenTail;
          const visibleDone =
            hasOverflow && !isExpanded
              ? doneSessions.slice(0, DONE_PREVIEW_COUNT)
              : doneSessions;

          return (
            <div>
              <p className={headingClass}>
                <span>Selesai</span>
              </p>
              <ul className={listClass}>
                {visibleDone.map((session) => renderSessionRow(session, variant))}
              </ul>
              {hasOverflow && (
                <button
                  type="button"
                  onClick={() => setShowAllDone((prev) => !prev)}
                  className={`mt-1 w-full flex items-center gap-1.5 text-left text-[12px] leading-[16px] font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                    isMobile
                      ? "px-3 py-2 rounded-[10px] text-[var(--text-secondary)] hover:bg-[var(--bg-surface-muted)] hover:text-[var(--text-primary)]"
                      : "px-2.5 py-1.5 rounded-[10px] text-light-on-surface-muted hover:bg-light-surface-subtle hover:text-light-on-surface"
                  }`}
                >
                  {isExpanded ? (
                    <>
                      <ChevronUp className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span>Tampilkan lebih sedikit</span>
                    </>
                  ) : (
                    <>
                      <ChevronDown className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span>Lihat {hiddenCount} riwayat sebelumnya</span>
                    </>
                  )}
                </button>
              )}
            </div>
          );
        })()}
      </>
    );
  };

  const sidebarContent = (
    <aside className="w-[260px] shrink-0 h-full flex flex-col bg-light-surface border-r border-light-border">
      {/* Top App Identity */}
      <div className="px-4 pt-4 pb-3 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="font-title text-[15px] leading-[22px] font-semibold tracking-[-0.1px] text-light-on-surface truncate">
              Evaluator Roleplay
            </span>
            <span className="px-1.5 py-0.5 rounded-[6px] bg-light-surface-subtle border border-light-border text-[11px] leading-[14px] font-semibold text-light-on-surface-muted shrink-0">
              V2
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
          className="btn-tactile w-full inline-flex items-center justify-center gap-2 px-3 py-2 rounded-[10px] bg-primary text-on-primary text-[14px] leading-[20px] font-medium transition-colors duration-150 hover:opacity-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary whitespace-nowrap"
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
      <div className="flex-1 overflow-y-auto px-3 py-3 pb-24 flex flex-col gap-4">
        {sessions.length === 0 ? (
          <div className="px-2 py-6 text-center">
            <p className="text-[13px] text-light-on-surface-muted">
              Belum ada riwayat evaluasi.
            </p>
          </div>
        ) : (
          renderWorkflowSections("desktop")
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
            : "Kunci Gemini Belum Diisi"}
        </span>
      </div>
    </aside>
  );

  const mobileSidebarContent = (
    <aside className="relative w-full h-full flex flex-col bg-[var(--bg-sidebar)] text-[var(--text-primary)]">
      {/* Top header row */}
      <div className="px-4 pt-[max(0.75rem,env(safe-area-inset-top))] pb-2 flex items-center justify-between gap-2 shrink-0">
        <span className="font-title text-[16px] leading-[22px] font-semibold tracking-[-0.1px] truncate">
          Evaluator Roleplay
        </span>
        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="Tutup menu"
          className="inline-flex items-center justify-center w-11 h-11 -mr-2 rounded-full text-[var(--text-secondary)] hover:bg-[var(--bg-surface-muted)] hover:text-[var(--text-primary)] transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          <X className="w-5 h-5" aria-hidden="true" />
        </button>
      </div>

      {/* Top menu item: Skrip Aktif */}
      <nav aria-label="Menu utama" className="px-3 pb-2 shrink-0">
        <button
          type="button"
          onClick={() => {
            onOpenModal("skrip");
            onCloseMobile();
          }}
          className="w-full min-h-[48px] flex items-center justify-between gap-2 px-3 py-3 rounded-[12px] text-[var(--text-primary)] hover:bg-[var(--bg-surface-muted)] transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          <span className="flex items-center gap-2.5 min-w-0">
            <FileText className="w-5 h-5 text-[var(--text-secondary)] shrink-0" aria-hidden="true" />
            <span className="text-[15px] leading-[20px] font-medium whitespace-nowrap">Skrip Aktif</span>
          </span>
          <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-primary-tint text-on-primary-tint text-[12px] leading-[16px] font-semibold tabular-nums whitespace-nowrap shrink-0">
            {roleCount} Role
          </span>
        </button>
      </nav>

      {/* Scrollable history list */}
      <div className="flex-1 min-h-0 overflow-y-auto px-3 pt-1 pb-32 flex flex-col gap-4">
        {sessions.length === 0 ? (
          <div className="px-2 py-8 text-center">
            <p className="text-[13px] text-[var(--text-secondary)]">Belum ada riwayat evaluasi.</p>
          </div>
        ) : (
          renderWorkflowSections("mobile")
        )}
      </div>

      {/* Floating bottom bar */}
      <div className="absolute inset-x-0 bottom-0 z-10 bg-gradient-to-t from-[var(--bg-sidebar)] via-[var(--bg-sidebar)]/95 to-transparent px-4 pt-6 pb-[max(1rem,env(safe-area-inset-bottom))] flex flex-col gap-2">
        <p className="flex items-center justify-center gap-1.5 text-[11px] leading-[14px] font-medium text-[var(--text-secondary)]">
          <span
            className={`inline-block w-1.5 h-1.5 rounded-full shrink-0 ${
              health.geminiConfigured ? "bg-whatsapp" : "bg-warning"
            }`}
            aria-hidden="true"
          />
          {health.geminiConfigured ? "Penilaian Otomatis Aktif" : "Kunci Gemini Belum Diisi"}
        </p>
        <div className="flex items-center justify-between gap-3">
          <button
            type="button"
            aria-label="Pengaturan"
            title="Pengaturan"
            onClick={() => {
              onOpenModal("pengaturan");
              onCloseMobile();
            }}
            className="inline-flex items-center justify-center w-12 h-12 rounded-full bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-primary)] shadow-sm shrink-0 transition-colors hover:bg-[var(--bg-surface-muted)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            <Settings className="w-5 h-5" aria-hidden="true" />
          </button>
          <button
            type="button"
            aria-label="Evaluasi Baru"
            onClick={() => {
              onNewEvaluation();
              onCloseMobile();
            }}
            className="btn-tactile inline-flex items-center justify-center gap-1.5 h-12 px-5 rounded-full bg-[var(--brand-primary)] text-[var(--color-on-primary)] text-[15px] leading-[20px] font-semibold shadow-sm shrink-0 transition-opacity hover:opacity-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary whitespace-nowrap"
          >
            <Plus className="w-5 h-5" strokeWidth={2.25} aria-hidden="true" />
            <span>Chat</span>
          </button>
        </div>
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
      <div
        className={`fixed inset-0 z-50 lg:hidden flex transition-[opacity,visibility] duration-200 ease-out ${
          mobileOpen ? "opacity-100 visible pointer-events-auto" : "opacity-0 invisible pointer-events-none"
        }`}
        aria-hidden={!mobileOpen}
      >
        <div
          className={`fixed inset-0 bg-light-on-background/35 backdrop-blur-[2px] transition-opacity duration-200 ease-out ${
            mobileOpen ? "opacity-100" : "opacity-0"
          }`}
          onClick={onCloseMobile}
          aria-hidden="true"
        />
        <div
          className={`relative z-10 h-[100dvh] w-[86vw] max-w-[340px] shadow-[0_20px_50px_rgba(15,23,42,0.18)] transition-transform duration-200 ease-out will-change-transform ${
            mobileOpen ? "translate-x-0" : "-translate-x-full"
          }`}
        >
          {mobileSidebarContent}
        </div>
      </div>
    </>
  );
};
