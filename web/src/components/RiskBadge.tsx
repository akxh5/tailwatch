import { Info, ShieldCheck, Warning, WarningOctagon } from "@phosphor-icons/react";
import type { RiskLevel } from "../types";

export interface RiskPalette {
  hex: string;
  surfaceBg: string;
  surfaceBorder: string;
  text: string;
  trackBg: string;
  label: string;
}

export const RISK_PALETTES: Record<RiskLevel, RiskPalette> = {
  LOW: {
    hex: "#22C55E",
    surfaceBg: "bg-[#092217]",
    surfaceBorder: "border-[#155E3F]",
    text: "text-[#4ADE80]",
    trackBg: "bg-[#22C55E]/15",
    label: "LOW FRAGILITY",
  },
  MODERATE: {
    hex: "#F59E0B",
    surfaceBg: "bg-[#261A07]",
    surfaceBorder: "border-[#78490A]",
    text: "text-[#FBBF24]",
    trackBg: "bg-[#F59E0B]/15",
    label: "MODERATE RISK",
  },
  HIGH: {
    hex: "#F97316",
    surfaceBg: "bg-[#2A1208]",
    surfaceBorder: "border-[#8A3712]",
    text: "text-[#FB923C]",
    trackBg: "bg-[#F97316]/15",
    label: "HIGH FRAGILITY",
  },
  CRITICAL: {
    hex: "#EF4444",
    surfaceBg: "bg-[#2C0B10]",
    surfaceBorder: "border-[#8F1D2C]",
    text: "text-[#F87171]",
    trackBg: "bg-[#EF4444]/15",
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
      className={`inline-flex items-center gap-1.5 rounded-[2px] border px-2.5 py-1 font-mono text-xs font-semibold tracking-wider ${palette.surfaceBg} ${palette.text} ${palette.surfaceBorder} ${className}`}
    >
      <Icon size={13} weight="bold" aria-hidden="true" />
      <span>{level}</span>
    </span>
  );
}
