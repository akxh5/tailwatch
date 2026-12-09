import { formatNumber } from "./formatNumber";
import type { ThemeMode } from "./theme";
import type { RiskLevel, ScoreResponse } from "../types";

export const SHARE_CARD_WIDTH = 1200;
export const SHARE_CARD_HEIGHT = 675;

interface CanvasThemePalette {
  bgBase: string;
  bgElevated: string;
  bgRecessed: string;
  border: string;
  gridLine: string;
  track: string;
  fgBase: string;
  fgSecondary: string;
  fgMuted: string;
  accent: string;
  levels: Record<RiskLevel, { hex: string; pillBg: string; pillText: string }>;
}

const CANVAS_THEMES: Record<ThemeMode, CanvasThemePalette> = {
  dark: {
    bgBase: "#090B0F",
    bgElevated: "#10151D",
    bgRecessed: "#0C1017",
    border: "rgba(226, 232, 240, 0.14)",
    gridLine: "rgba(148, 163, 184, 0.06)",
    track: "rgba(148, 163, 184, 0.16)",
    fgBase: "#ECF1F8",
    fgSecondary: "#CBD5E1",
    fgMuted: "#94A3B8",
    accent: "#10F4A1",
    levels: {
      LOW: { hex: "#22C55E", pillBg: "#092217", pillText: "#4ADE80" },
      MODERATE: { hex: "#F59E0B", pillBg: "#261A07", pillText: "#FBBF24" },
      HIGH: { hex: "#F97316", pillBg: "#2A1208", pillText: "#FB923C" },
      CRITICAL: { hex: "#EF4444", pillBg: "#2C0B10", pillText: "#F87171" },
    },
  },
  light: {
    bgBase: "#F4F6F8",
    bgElevated: "#FFFFFF",
    bgRecessed: "#EDF1F5",
    border: "rgba(15, 23, 42, 0.14)",
    gridLine: "rgba(15, 23, 42, 0.06)",
    track: "rgba(15, 23, 42, 0.12)",
    fgBase: "#0B121B",
    fgSecondary: "#1E293B",
    fgMuted: "#475569",
    accent: "#047857",
    levels: {
      LOW: { hex: "#16A34A", pillBg: "#ECFDF5", pillText: "#065F46" },
      MODERATE: { hex: "#D97706", pillBg: "#FFFBEB", pillText: "#92400E" },
      HIGH: { hex: "#EA580C", pillBg: "#FFF7ED", pillText: "#9A3412" },
      CRITICAL: { hex: "#DC2626", pillBg: "#FEF2F2", pillText: "#991B1B" },
    },
  },
};

const LEVEL_DISPLAY_LABELS: Record<RiskLevel, string> = {
  LOW: "Low",
  MODERATE: "Moderate",
  HIGH: "High",
  CRITICAL: "Very fragile",
};

export function buildTokenShareUrl(
  tokenAddress: string,
  origin?: string
): string {
  const base =
    origin ??
    (typeof window !== "undefined" ? window.location.origin : "https://tailwatch-five.vercel.app");
  const normalizedBase = base.replace(/\/+$/, "");
  return `${normalizedBase}/?mint=${encodeURIComponent(tokenAddress.trim())}#scan`;
}

function wrapLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number
): string[] {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let current = "";

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      current = word;
      if (lines.length === maxLines - 1) break;
    }
  }
  if (current && lines.length < maxLines) {
    lines.push(current);
  }
  if (lines.length === maxLines && words.join(" ").length > lines.join(" ").length) {
    const last = lines[maxLines - 1];
    lines[maxLines - 1] = last.length > 3 ? `${last.slice(0, last.length - 3)}...` : last;
  }
  return lines;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

/**
 * Renders a 1200x675 X-sized client-side PNG report card in the active Watchtower theme.
 */
export async function generateReportCardPngBlob(
  score: ScoreResponse,
  theme: ThemeMode = "dark"
): Promise<{
  blob: Blob;
  dataUrl: string;
}> {
  if (typeof document === "undefined") {
    throw new Error("Canvas image generation requires a browser environment.");
  }

  if (document.fonts?.ready) {
    await document.fonts.ready;
  }

  const canvas = document.createElement("canvas");
  canvas.width = SHARE_CARD_WIDTH;
  canvas.height = SHARE_CARD_HEIGHT;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("2D canvas context unavailable.");
  }

  const palette = CANVAS_THEMES[theme];
  const level = score.level ?? score.riskLevel;
  const levelColor = palette.levels[level] ?? palette.levels.MODERATE;

  ctx.fillStyle = palette.bgBase;
  ctx.fillRect(0, 0, SHARE_CARD_WIDTH, SHARE_CARD_HEIGHT);

  ctx.strokeStyle = palette.gridLine;
  ctx.lineWidth = 1;
  for (let x = 0; x < SHARE_CARD_WIDTH; x += 40) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, SHARE_CARD_HEIGHT);
    ctx.stroke();
  }
  for (let y = 0; y < SHARE_CARD_HEIGHT; y += 40) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(SHARE_CARD_WIDTH, y);
    ctx.stroke();
  }

  drawRoundedRect(ctx, 36, 36, SHARE_CARD_WIDTH - 72, SHARE_CARD_HEIGHT - 72, 6);
  ctx.fillStyle = palette.bgElevated;
  ctx.fill();
  ctx.strokeStyle = palette.border;
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.fillStyle = palette.accent;
  ctx.fillRect(72, 68, 10, 28);
  ctx.fillStyle = palette.fgBase;
  ctx.font = '700 24px "Space Grotesk", sans-serif';
  ctx.fillText("TAILWATCH", 94, 91);

  ctx.fillStyle = palette.fgMuted;
  ctx.font = '500 15px "JetBrains Mono", monospace';
  const versionText = score.scoringVersion
    ? `SOLANA FRAGILITY SCREEN / ${score.scoringVersion}`
    : "SOLANA FRAGILITY SCREEN";
  ctx.fillText(versionText, 248, 90);

  ctx.strokeStyle = palette.border;
  ctx.beginPath();
  ctx.moveTo(72, 118);
  ctx.lineTo(SHARE_CARD_WIDTH - 72, 118);
  ctx.stroke();

  const displaySymbol = score.symbol ?? "UNKNOWN";
  const displayName = score.name ? `${displaySymbol} / ${displaySymbol === score.name ? "" : score.name}` : displaySymbol;
  const cleanTitle = displayName.endsWith(" / ") ? displaySymbol : displayName;
  ctx.fillStyle = palette.fgBase;
  ctx.font = '700 44px "Space Grotesk", sans-serif';
  ctx.fillText(
    cleanTitle.length > 26 ? `${cleanTitle.slice(0, 25)}...` : cleanTitle,
    72,
    182
  );

  ctx.fillStyle = palette.fgMuted;
  ctx.font = '500 18px "JetBrains Mono", monospace';
  ctx.fillText(score.tokenAddress, 72, 218);

  drawRoundedRect(ctx, 792, 140, 336, 224, 6);
  ctx.fillStyle = palette.bgRecessed;
  ctx.fill();
  ctx.strokeStyle = palette.border;
  ctx.stroke();

  const cx = 960;
  const cy = 248;
  const r = 74;
  const startAngle = (140 * Math.PI) / 180;
  const sweepRad = (260 * Math.PI) / 180;
  ctx.lineWidth = 12;
  ctx.strokeStyle = palette.track;
  ctx.beginPath();
  ctx.arc(cx, cy, r, startAngle, startAngle + sweepRad);
  ctx.stroke();

  const pct = Math.max(0, Math.min(100, score.riskScore)) / 100;
  ctx.strokeStyle = levelColor.hex;
  ctx.beginPath();
  ctx.arc(cx, cy, r, startAngle, startAngle + sweepRad * pct);
  ctx.stroke();

  ctx.textAlign = "center";
  ctx.fillStyle = palette.fgBase;
  ctx.font = '700 42px "JetBrains Mono", monospace';
  ctx.fillText(score.riskScore.toFixed(1), cx, cy + 8);
  ctx.fillStyle = palette.fgMuted;
  ctx.font = '500 14px "JetBrains Mono", monospace';
  ctx.fillText("/ 100 FRAGILITY", cx, cy + 32);

  drawRoundedRect(ctx, 874, 316, 172, 32, 3);
  ctx.fillStyle = levelColor.pillBg;
  ctx.fill();
  ctx.strokeStyle = levelColor.hex;
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.fillStyle = levelColor.pillText;
  ctx.font = '700 15px "JetBrains Mono", monospace';
  ctx.fillText(LEVEL_DISPLAY_LABELS[level] ?? level, cx, 338);
  ctx.textAlign = "left";

  drawRoundedRect(ctx, 72, 244, 688, 120, 6);
  ctx.fillStyle = palette.bgRecessed;
  ctx.fill();
  ctx.strokeStyle = palette.border;
  ctx.stroke();

  ctx.fillStyle = palette.fgMuted;
  ctx.font = '600 14px "JetBrains Mono", monospace';
  ctx.fillText("AGE COHORT EMPIRICAL BASE RATE", 96, 274);

  const baseline = score.ageBaseline;
  if (baseline && baseline.failureRatePercent !== null) {
    const rateFormatted = formatNumber(baseline.failureRatePercent, { type: "percent" }).display;
    ctx.fillStyle = palette.fgBase;
    ctx.font = '600 20px "Space Grotesk", sans-serif';
    ctx.fillText(
      `Tokens in "${baseline.ageBucket}" failed ${rateFormatted} in our sample (n=${baseline.effectiveSampleSize})`,
      96,
      306
    );

    drawRoundedRect(ctx, 96, 324, 640, 14, 2);
    ctx.fillStyle = palette.track;
    ctx.fill();
    if (baseline.failureRatePercent > 0) {
      const fillW = Math.max(8, (Math.min(100, baseline.failureRatePercent) / 100) * 640);
      drawRoundedRect(ctx, 96, 324, fillW, 14, 2);
      ctx.fillStyle =
        baseline.failureRatePercent >= 50
          ? palette.levels.CRITICAL.hex
          : baseline.failureRatePercent >= 25
            ? palette.levels.MODERATE.hex
            : palette.levels.LOW.hex;
      ctx.fill();
    }
  } else {
    ctx.fillStyle = palette.fgMuted;
    ctx.font = '500 18px "Space Grotesk", sans-serif';
    ctx.fillText(
      baseline ? `Cohort "${baseline.ageBucket}" sample pending (n=0)` : "Cohort baseline unavailable",
      96,
      314
    );
  }

  ctx.fillStyle = palette.fgMuted;
  ctx.font = '600 14px "JetBrains Mono", monospace';
  ctx.fillText("KEY SIGNAL REASONS", 72, 404);

  ctx.font = '400 17px "Space Grotesk", sans-serif';
  let reasonY = 434;
  for (const reason of score.reasons.slice(0, 3)) {
    const wrapped = wrapLines(ctx, reason, 668, 2);
    ctx.fillStyle = palette.accent;
    ctx.fillRect(72, reasonY - 12, 4, 14);
    ctx.fillStyle = palette.fgSecondary;
    for (const line of wrapped) {
      ctx.fillText(line, 86, reasonY);
      reasonY += 23;
    }
    reasonY += 6;
  }

  drawRoundedRect(ctx, 792, 384, 336, 178, 6);
  ctx.fillStyle = palette.bgRecessed;
  ctx.fill();
  ctx.strokeStyle = palette.border;
  ctx.stroke();

  ctx.fillStyle = palette.fgMuted;
  ctx.font = '600 14px "JetBrains Mono", monospace';
  ctx.fillText("ON-CHAIN CONTROL FLAGS", 812, 414);

  if (score.controlFlags.length === 0) {
    ctx.fillStyle = palette.levels.LOW.pillText;
    ctx.font = '500 16px "Space Grotesk", sans-serif';
    ctx.fillText("No elevated mint or hook flags.", 812, 452);
  } else {
    let flagY = 450;
    for (const flag of score.controlFlags.slice(0, 4)) {
      ctx.fillStyle = palette.levels.HIGH.pillText;
      ctx.font = '500 14px "JetBrains Mono", monospace';
      const clipped = flag.length > 34 ? `${flag.slice(0, 33)}...` : flag;
      ctx.fillText(`! ${clipped}`, 812, flagY);
      flagY += 26;
    }
  }

  ctx.strokeStyle = palette.border;
  ctx.beginPath();
  ctx.moveTo(72, 586);
  ctx.lineTo(SHARE_CARD_WIDTH - 72, 586);
  ctx.stroke();

  ctx.fillStyle = palette.fgMuted;
  ctx.font = '400 14px "Space Grotesk", sans-serif';
  ctx.fillText("Empirical fragility screen, not financial advice.", 72, 615);

  ctx.textAlign = "right";
  ctx.fillStyle = palette.accent;
  ctx.font = '500 14px "JetBrains Mono", monospace';
  ctx.fillText("tailwatch-five.vercel.app", SHARE_CARD_WIDTH - 72, 615);
  ctx.textAlign = "left";

  const dataUrl = canvas.toDataURL("image/png");
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((b) => {
      if (b) resolve(b);
      else reject(new Error("Failed to encode PNG blob."));
    }, "image/png");
  });

  return { blob, dataUrl };
}
