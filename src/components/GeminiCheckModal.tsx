import React, { useState } from "react";
import { Check, Copy, X } from "lucide-react";

interface GeminiCheckModalProps {
  open: boolean;
  promptText: string;
  onClose: () => void;
}

export const GeminiCheckModal: React.FC<GeminiCheckModalProps> = ({
  open,
  promptText,
  onClose,
}) => {
  const [copied, setCopied] = useState(false);

  if (!open) return null;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(promptText);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="gemini-check-title"
      className="fixed inset-0 z-50 bg-light-on-background/35 backdrop-blur-[2px] flex items-center justify-center p-4 sm:p-6"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <section className="w-full max-w-[640px] max-h-[85vh] bg-light-surface border border-light-border rounded-[16px] shadow-[0_20px_50px_rgba(15,23,42,0.18)] flex flex-col overflow-hidden">
        <header className="px-6 pt-5 pb-4 border-b border-light-border flex items-center justify-between gap-3">
          <div>
            <h2
              id="gemini-check-title"
              className="font-title text-[16px] leading-[24px] font-semibold text-light-on-surface"
            >
              Prompt Verifikasi Evaluasi
            </h2>
            <p className="text-[12px] leading-[16px] text-light-on-surface-muted mt-0.5">
              Salin ringkasan ini untuk pengecekan ulang atau diskusi lanjutan.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup jendela"
            className="inline-flex items-center justify-center w-8 h-8 rounded-[10px] text-light-on-surface-muted hover:bg-light-surface-subtle hover:text-light-on-surface transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </header>

        <div className="p-6 overflow-y-auto">
          <pre className="whitespace-pre-wrap break-words font-mono text-[12px] leading-[20px] text-light-on-surface bg-light-surface-subtle border border-light-border rounded-[12px] p-4">
            {promptText}
          </pre>
        </div>

        <footer className="px-6 py-3 bg-light-surface-subtle border-t border-light-border flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-[10px] bg-light-surface border border-light-border text-light-on-surface text-[14px] font-medium hover:bg-light-background transition-colors"
          >
            Tutup
          </button>
          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-[10px] bg-primary text-on-primary text-[14px] font-medium hover:opacity-95 transition-colors"
          >
            {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
            <span>{copied ? "Prompt Tersalin!" : "Salin Prompt"}</span>
          </button>
        </footer>
      </section>
    </div>
  );
};
