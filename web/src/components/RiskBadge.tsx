import { Info, ShieldCheck, Warning, WarningOctagon } from "@phosphor-icons/react";
import type { RiskLevel } from "../types";

interface RiskBadgeProps {
  level: RiskLevel;
  className?: string;
}

const LEVEL_STYLES: Record<
  RiskLevel,
  {
    bg: string;
    text: string;
    border: string;
    Icon: typeof ShieldCheck;
  }
> = {
  LOW: {
    bg: "bg-emerald-50",
    text: "text-emerald-800",
    border: "border-emerald-300",
    Icon: ShieldCheck,
  },
  MODERATE: {
    bg: "bg-amber-50",
    text: "text-amber-900",
    border: "border-amber-300",
    Icon: Info,
  },
  HIGH: {
    bg: "bg-orange-50",
    text: "text-orange-900",
    border: "border-orange-300",
    Icon: Warning,
  },
  CRITICAL: {
    bg: "bg-rose-50",
    text: "text-rose-900",
    border: "border-rose-300",
    Icon: WarningOctagon,
  },
};

export function RiskBadge({ level, className = "" }: RiskBadgeProps) {
  const style = LEVEL_STYLES[level] ?? LEVEL_STYLES.MODERATE;
  const Icon = style.Icon;

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold tracking-wide ${style.bg} ${style.text} ${style.border} ${className}`}
    >
      <Icon size={14} weight="bold" aria-hidden="true" />
      <span>{level}</span>
    </span>
  );
}
