import React, { useEffect } from "react";
import { ArrowLeft, Check, Crown, Sparkles, X, Zap } from "lucide-react";

export interface SubscriptionPlan {
  id: "free" | "plus" | "pro" | "ultra" | "max";
  name: string;
  price: string;
  period: string;
  tagline: string;
  badge?: string;
  features: string[];
  highlightedModels: string[];
}

export const SUBSCRIPTION_PLANS: SubscriptionPlan[] = [
  {
    id: "free",
    name: "FREE",
    price: "Rp0",
    period: "Gratis",
    tagline: "Mulai evaluasi roleplay dengan mode otomatis.",
    features: ["Auto"],
    highlightedModels: ["Auto"],
  },
  {
    id: "plus",
    name: "PLUS",
    price: "Rp20.000",
    period: "/bulan",
    tagline: "Pilihan hemat untuk eksplorasi model tambahan.",
    features: ["Auto", "NVIDIA Nemotron 3.5"],
    highlightedModels: ["NVIDIA Nemotron 3.5"],
  },
  {
    id: "pro",
    name: "PRO",
    price: "Rp70.000",
    period: "/bulan",
    tagline: "Keseimbangan kecepatan dan akurasi terbaik.",
    badge: "Paling Populer",
    features: ["Semua akses Plus", "Gemini 3.6 Flash"],
    highlightedModels: ["Gemini 3.6 Flash"],
  },
  {
    id: "ultra",
    name: "ULTRA",
    price: "Rp300.000",
    period: "/bulan",
    tagline: "Kapasitas tinggi untuk analisis mendalam.",
    features: ["Semua akses Pro", "Gemini 3.8 Flash", "Gemini 4 Hydrogen"],
    highlightedModels: ["Gemini 3.8 Flash", "Gemini 4 Hydrogen"],
  },
  {
    id: "max",
    name: "MAX",
    price: "Rp700.000",
    period: "/bulan",
    tagline: "Akses penuh ke seluruh lini model paling canggih.",
    badge: "Premium",
    features: ["Semua akses Ultra", "Gemini Helium"],
    highlightedModels: ["Gemini Helium"],
  },
];

interface PricingModalProps {
  open: boolean;
  selectedModelName: string | null;
  onClose: () => void;
  onBuyPlan: (plan: SubscriptionPlan) => void;
}

export const PricingModal: React.FC<PricingModalProps> = ({
  open,
  selectedModelName,
  onClose,
  onBuyPlan,
}) => {
  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const getCardClasses = (planId: SubscriptionPlan["id"]): string => {
    switch (planId) {
      case "pro":
        return "bg-light-surface border-2 border-primary shadow-[0_12px_32px_rgba(11,92,168,0.14)] ring-1 ring-primary/15";
      case "ultra":
        return "bg-light-surface border border-primary/40 shadow-[0_8px_24px_rgba(15,23,42,0.08)]";
      case "max":
        return "bg-gradient-to-b from-slate-900 via-slate-900 to-[#0B2A4A] border border-amber-400/50 text-white shadow-[0_16px_38px_rgba(11,42,74,0.28)]";
      case "plus":
        return "bg-light-surface border border-light-border-strong shadow-[0_4px_16px_rgba(15,23,42,0.05)]";
      default:
        return "bg-light-surface border border-light-border";
    }
  };

  const getPlanIcon = (planId: SubscriptionPlan["id"]) => {
    switch (planId) {
      case "plus":
        return <Zap className="w-4 h-4 text-primary shrink-0" aria-hidden="true" />;
      case "pro":
        return <Sparkles className="w-4 h-4 text-primary shrink-0" aria-hidden="true" />;
      case "ultra":
        return <Sparkles className="w-4 h-4 text-primary shrink-0" aria-hidden="true" />;
      case "max":
        return <Crown className="w-4 h-4 text-amber-400 shrink-0" aria-hidden="true" />;
      default:
        return null;
    }
  };

  const getButtonClasses = (planId: SubscriptionPlan["id"]): string => {
    switch (planId) {
      case "pro":
        return "bg-primary text-on-primary hover:opacity-95 shadow-sm";
      case "max":
        return "bg-gradient-to-r from-amber-400 to-amber-500 text-slate-950 font-semibold hover:brightness-105 shadow-sm";
      case "ultra":
        return "bg-primary-tint text-on-primary-tint border border-primary/30 hover:bg-primary hover:text-on-primary";
      default:
        return "bg-light-surface-subtle text-light-on-surface border border-light-border hover:bg-primary-tint hover:text-on-primary-tint hover:border-primary/30";
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="pricing-modal-title"
      className="fixed inset-0 z-50 bg-[var(--bg-app)]/98 backdrop-blur-sm overflow-y-auto overflow-x-hidden"
    >
      <div className="min-h-full w-full max-w-[1240px] mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-10 flex flex-col gap-6 sm:gap-8">
        {/* Top bar */}
        <div className="flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center gap-2 px-3 py-2 rounded-[10px] bg-light-surface border border-light-border text-[13px] leading-[18px] font-medium text-light-on-surface hover:bg-light-surface-subtle transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            <ArrowLeft className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Kembali</span>
          </button>

          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup halaman paket"
            className="inline-flex items-center justify-center w-9 h-9 rounded-[10px] bg-light-surface border border-light-border text-light-on-surface-muted hover:bg-light-surface-subtle hover:text-light-on-surface transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Heading */}
        <header className="text-center max-w-2xl mx-auto flex flex-col items-center gap-2.5">
          <h2
            id="pricing-modal-title"
            className="font-title text-[26px] sm:text-[32px] leading-[32px] sm:leading-[40px] font-bold tracking-[-0.02em] text-light-on-surface"
          >
            Pilih Paket Langganan
          </h2>
          <p className="text-[14px] sm:text-[15px] leading-[22px] text-light-on-surface-muted text-pretty">
            Upgrade paketmu untuk membuka lebih banyak model AI.
          </p>
          {selectedModelName && (
            <span className="mt-1 inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-primary-tint text-on-primary-tint text-[12px] leading-[16px] font-medium">
              Model dipilih: {selectedModelName}
            </span>
          )}
        </header>

        {/* Plan cards grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-4 items-stretch w-full min-w-0">
          {SUBSCRIPTION_PLANS.map((plan) => {
            const isMax = plan.id === "max";
            const isPro = plan.id === "pro";
            const isTargetPlan =
              selectedModelName !== null &&
              plan.highlightedModels.includes(selectedModelName);

            return (
              <section
                key={plan.id}
                aria-label={`Paket ${plan.name}`}
                className={`relative rounded-[16px] p-5 flex flex-col justify-between gap-5 min-w-0 transition-transform duration-150 ${getCardClasses(
                  plan.id
                )} ${isTargetPlan && !isPro && !isMax ? "ring-2 ring-primary/40" : ""}`}
              >
                {/* Badge */}
                {plan.badge && (
                  <span
                    className={`absolute -top-3 left-1/2 -translate-x-1/2 px-3 py-0.5 rounded-full text-[11px] leading-[16px] font-semibold whitespace-nowrap shadow-sm ${
                      isMax
                        ? "bg-amber-400 text-slate-950"
                        : "bg-primary text-on-primary"
                    }`}
                  >
                    {plan.badge}
                  </span>
                )}

                <div className="flex flex-col gap-4 min-w-0">
                  {/* Plan title */}
                  <div className="flex items-center justify-between gap-2 min-w-0">
                    <div className="flex items-center gap-1.5 min-w-0">
                      {getPlanIcon(plan.id)}
                      <h3
                        className={`font-title text-[16px] leading-[22px] font-bold tracking-[0.02em] truncate ${
                          isMax ? "text-white" : "text-light-on-surface"
                        }`}
                      >
                        {plan.name}
                      </h3>
                    </div>
                  </div>

                  {/* Price */}
                  <div className="flex flex-col gap-0.5">
                    <div className="flex items-baseline gap-1 flex-wrap">
                      <span
                        className={`font-title text-[26px] leading-[32px] font-bold tracking-[-0.02em] tabular-nums ${
                          isMax ? "text-white" : "text-light-on-surface"
                        }`}
                      >
                        {plan.price}
                      </span>
                      <span
                        className={`text-[12px] leading-[16px] font-medium ${
                          isMax ? "text-slate-300" : "text-light-on-surface-muted"
                        }`}
                      >
                        {plan.period}
                      </span>
                    </div>
                    <p
                      className={`text-[12px] leading-[18px] mt-1 ${
                        isMax ? "text-slate-300" : "text-light-on-surface-muted"
                      }`}
                    >
                      {plan.tagline}
                    </p>
                  </div>

                  <div
                    className={`border-t ${
                      isMax ? "border-white/15" : "border-light-border"
                    }`}
                  />

                  {/* Model access list */}
                  <div className="flex flex-col gap-2">
                    <span
                      className={`text-[11px] leading-[14px] font-semibold uppercase tracking-[0.04em] ${
                        isMax ? "text-amber-300" : "text-light-on-surface-muted"
                      }`}
                    >
                      Akses Model
                    </span>
                    <ul className="flex flex-col gap-2">
                      {plan.features.map((feature) => (
                        <li
                          key={feature}
                          className={`flex items-start gap-2 text-[13px] leading-[18px] ${
                            isMax ? "text-slate-100" : "text-light-on-surface"
                          }`}
                        >
                          <Check
                            className={`w-4 h-4 mt-0.5 shrink-0 ${
                              isMax ? "text-amber-400" : "text-whatsapp"
                            }`}
                            aria-hidden="true"
                          />
                          <span className="min-w-0 break-words">{feature}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>

                {/* Action button */}
                <button
                  type="button"
                  onClick={() => onBuyPlan(plan)}
                  className={`w-full px-4 py-2.5 rounded-[10px] text-[13px] leading-[18px] font-semibold transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary whitespace-nowrap ${getButtonClasses(
                    plan.id
                  )}`}
                >
                  Beli Sekarang
                </button>
              </section>
            );
          })}
        </div>

        {/* Quiet note */}
        <p className="text-center text-[12px] leading-[18px] text-light-on-surface-muted pb-2">
          Semua paket di atas bersifat akumulatif — paket lebih tinggi otomatis
          mencakup seluruh model dari paket sebelumnya.
        </p>
      </div>
    </div>
  );
};
