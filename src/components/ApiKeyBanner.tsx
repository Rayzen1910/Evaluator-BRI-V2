export type ApiFailureKind = "QUOTA_EXHAUSTED" | "INVALID_KEY";

interface ApiFailureBannerProps {
  kind: ApiFailureKind;
  onConfigure: () => void;
  /** Hanya untuk kuota: coba lagi secara manual (tidak pernah otomatis). */
  onRetry?: () => void;
}

const FAILURE_COPY: Record<
  ApiFailureKind,
  { title: string; description: string; configureLabel: string }
> = {
  QUOTA_EXHAUSTED: {
    title: "Layanan AI sementara tidak tersedia",
    description:
      "Semua API Key yang dikonfigurasi sedang mengalami batas penggunaan. Evaluasi belum bisa dilanjutkan. Silakan periksa kuota atau coba kembali nanti.",
    configureLabel: "Periksa API Key",
  },
  INVALID_KEY: {
    title: "API Key perlu diperiksa",
    description:
      "Koneksi ke layanan AI gagal menggunakan konfigurasi API Key saat ini. Periksa kembali API Key dan pengaturan provider.",
    configureLabel: "Buka Pengaturan",
  },
};

/**
 * Notifikasi kegagalan API Key (kuota habis semua / kunci tidak valid).
 * Satu banner dalam satu waktu; gaya visual mengikuti ApiKeyBanner.
 */
export function ApiFailureBanner({
  kind,
  onConfigure,
  onRetry,
}: ApiFailureBannerProps) {
  const copy = FAILURE_COPY[kind];
  const titleId = `api-failure-banner-title-${kind.toLowerCase()}`;
  return (
    <section
      aria-labelledby={titleId}
      role="alert"
      className="w-full min-w-0 rounded-[16px] border border-warning/30 bg-warning-tint px-4 py-4 shadow-sm sm:px-5"
    >
      <div className="flex min-w-0 flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0 flex-1">
          <h2
            id={titleId}
            className="font-title text-[15px] leading-[22px] font-semibold tracking-[-0.1px] text-on-warning-tint [text-wrap:balance]"
          >
            {copy.title}
          </h2>
          <p className="mt-1 text-[13px] leading-[20px] text-on-warning-tint [overflow-wrap:break-word] [text-wrap:pretty]">
            {copy.description}
          </p>
        </div>

        <div className="flex shrink-0 flex-col gap-2 min-[430px]:flex-row min-[430px]:items-center min-[430px]:justify-end">
          <button
            type="button"
            onClick={onConfigure}
            className="inline-flex min-h-11 items-center justify-center rounded-full bg-primary px-4 py-2.5 text-[13px] leading-[18px] font-medium whitespace-nowrap text-on-primary transition-colors duration-150 hover:opacity-95 focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg-app)] focus-visible:outline-none"
          >
            {copy.configureLabel}
          </button>
          {kind === "QUOTA_EXHAUSTED" && onRetry ? (
            <button
              type="button"
              onClick={onRetry}
              className="inline-flex min-h-11 items-center justify-center rounded-full border border-warning/40 bg-transparent px-4 py-2.5 text-[13px] leading-[18px] font-medium whitespace-nowrap text-on-warning-tint transition-colors duration-150 hover:bg-light-surface-subtle focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg-app)] focus-visible:outline-none"
            >
              Coba lagi
            </button>
          ) : null}
        </div>
      </div>
    </section>
  );
}

interface ApiKeyBannerProps {
  onConfigure: () => void;
  onDismiss: () => void;
}

export function ApiKeyBanner({ onConfigure, onDismiss }: ApiKeyBannerProps) {
  return (
    <section
      aria-labelledby="api-key-banner-title"
      className="w-full min-w-0 rounded-[16px] border border-light-border bg-light-surface px-4 py-4 shadow-sm sm:px-5"
    >
      <div className="flex min-w-0 flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0 flex-1">
          <h2
            id="api-key-banner-title"
            className="font-title text-[15px] leading-[22px] font-semibold tracking-[-0.1px] text-light-on-surface [text-wrap:balance]"
          >
            AI belum terhubung
          </h2>
          <p className="mt-1 text-[13px] leading-[20px] text-light-on-surface-muted [overflow-wrap:break-word] [text-wrap:pretty]">
            Tambahkan API Key untuk mengaktifkan evaluasi video roleplay
            menggunakan AI. Pengaturan hanya perlu dilakukan satu kali.
          </p>
        </div>

        <div className="flex shrink-0 flex-col gap-2 min-[430px]:flex-row min-[430px]:items-center min-[430px]:justify-end">
          <button
            type="button"
            onClick={onConfigure}
            className="inline-flex min-h-11 items-center justify-center rounded-full bg-primary px-4 py-2.5 text-[13px] leading-[18px] font-medium whitespace-nowrap text-on-primary transition-colors duration-150 hover:opacity-95 focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg-app)] focus-visible:outline-none"
          >
            Atur API Key
          </button>
          <button
            type="button"
            onClick={onDismiss}
            className="inline-flex min-h-11 items-center justify-center rounded-full border border-light-border bg-transparent px-4 py-2.5 text-[13px] leading-[18px] font-medium whitespace-nowrap text-light-on-surface transition-colors duration-150 hover:bg-light-surface-subtle focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg-app)] focus-visible:outline-none"
          >
            Ingatkan nanti
          </button>
        </div>
      </div>
    </section>
  );
}
