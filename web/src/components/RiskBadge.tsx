import { Info, ShieldCheck, Warning, WarningOctagon } from "@phosphor-icons/react";
import type { RiskLevel } from "../types";

export interface RiskPalette {
  hexVar: string;
  surfaceBg: string;
  surfaceBorder: string;
  text: string;
  label: string;
}

export const RISK_PALETTES: Record<RiskLevel, RiskPalette> = {
  LOW: {
    hexVar: "var(--tw-risk-low-hex)",
    surfaceBg: "bg-[var(--tw-risk-low-bg)]",
    surfaceBorder: "border-[var(--tw-risk-low-border)]",
    text: "text-[var(--tw-risk-low-text)]",
    label: "LOW FRAGILITY",
  },
  MODERATE: {
    hexVar: "var(--tw-risk-moderate-hex)",
    surfaceBg: "bg-[var(--tw-risk-moderate-bg)]",
    surfaceBorder: "border-[var(--tw-risk-moderate-border)]",
    text: "text-[var(--tw-risk-moderate-text)]",
    label: "MODERATE RISK",
  },
  HIGH: {
    hexVar: "var(--tw-risk-high-hex)",
    surfaceBg: "bg-[var(--tw-risk-high-bg)]",
    surfaceBorder: "border-[var(--tw-risk-high-border)]",
    text: "text-[var(--tw-risk-high-text)]",
    label: "HIGH FRAGILITY",
  },
  CRITICAL: {
    hexVar: "var(--tw-risk-critical-hex)",
    surfaceBg: "bg-[var(--tw-risk-critical-bg)]",
    surfaceBorder: "border-[var(--tw-risk-critical-border)]",
    text: "text-[var(--tw-risk-critical-text)]",
    label: "CRITICAL RISK",
  },
};

export function getRiskPalette(level: RiskLevel | undefined): RiskPalette {
  if (level && level in RISK_PALETTES) {
    return RISK_PALETTES[level];
  }
  return RISK_PALETTES.MODERATE;
}

const LEVEL_ICONS: Record<RiskLevel, typeof ShieldCheck> = {
  LOW: ShieldCheck,
  MODERATE: Info,
  HIGH: Warning,
  CRITICAL: WarningOctagon,
};

interface RiskBadgeProps {
  level: RiskLevel;
  className?: string;
}

export function RiskBadge({ level, className = "" }: RiskBadgeProps) {
  const palette = getRiskPalette(level);
  const Icon = LEVEL_ICONS[level] ?? Info;

  return (
    <span
      className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-[2px] border px-2.5 py-1 font-mono text-xs font-semibold tracking-wider ${palette.surfaceBg} ${palette.text} ${palette.surfaceBorder} ${className}`}
    >
      <Icon size={13} weight="bold" aria-hidden="true" />
      <span>{level}</span>
    </span>
  );
}
