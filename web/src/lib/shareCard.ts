import { formatNumber } from "./formatNumber";
import type { RiskLevel, ScoreResponse } from "../types";

export const SHARE_CARD_WIDTH = 1200;
export const SHARE_CARD_HEIGHT = 675;

const LEVEL_COLORS: Record<RiskLevel, { hex: string; pillBg: string; pillText: string }> = {
  LOW: { hex: "#22C55E", pillBg: "#092217", pillText: "#4ADE80" },
  MODERATE: { hex: "#F59E0B", pillBg: "#261A07", pillText: "#FBBF24" },
  HIGH: { hex: "#F97316", pillBg: "#2A1208", pillText: "#FB923C" },
  CRITICAL: { hex: "#EF4444", pillBg: "#2C0B10", pillText: "#F87171" },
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
 * Renders a 1200x675 X-sized client-side PNG report card for the scanned token.
 */
export async function generateReportCardPngBlob(score: ScoreResponse): Promise<{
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

  const level = score.level ?? score.riskLevel;
  const levelColor = LEVEL_COLORS[level] ?? LEVEL_COLORS.MODERATE;

  // Base obsidian canvas
  ctx.fillStyle = "#090B0F";
  ctx.fillRect(0, 0, SHARE_CARD_WIDTH, SHARE_CARD_HEIGHT);

  // Subtle tactical grid
  ctx.strokeStyle = "rgba(148, 163, 184, 0.06)";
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

  // Soft top-right radial glow tuned to risk level
  const grad = ctx.createRadialGradient(960, 120, 20, 960, 120, 420);
  grad.addColorStop(0, `${levelColor.hex}22`);
  grad.addColorStop(1, "rgba(9, 11, 15, 0)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, SHARE_CARD_WIDTH, SHARE_CARD_HEIGHT);

  // Outer card frame
  drawRoundedRect(ctx, 36, 36, SHARE_CARD_WIDTH - 72, SHARE_CARD_HEIGHT - 72, 8);
  ctx.fillStyle = "#10151D";
  ctx.fill();
  ctx.strokeStyle = "rgba(226, 232, 240, 0.14)";
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // Header bar: Tailwatch mark + title + version pill
  ctx.fillStyle = "#10F4A1";
  ctx.fillRect(72, 68, 10, 28);
  ctx.fillStyle = "#ECF1F8";
  ctx.font = '700 24px "Space Grotesk", sans-serif';
  ctx.fillText("TAILWATCH", 94, 91);

  ctx.fillStyle = "#94A3B8";
  ctx.font = '500 15px "JetBrains Mono", monospace';
  const versionText = score.scoringVersion
    ? `SOLANA FRAGILITY SCREEN / ${score.scoringVersion}`
    : "SOLANA FRAGILITY SCREEN";
  ctx.fillText(versionText, 248, 90);

  // Horizontal divider under header
  ctx.strokeStyle = "rgba(226, 232, 240, 0.10)";
  ctx.beginPath();
  ctx.moveTo(72, 118);
  ctx.lineTo(SHARE_CARD_WIDTH - 72, 118);
  ctx.stroke();

  // Token identity left block
  const displaySymbol = score.symbol ?? "UNKNOWN";
  const displayName = score.name ? `${displaySymbol} / ${score.name}` : displaySymbol;
  ctx.fillStyle = "#ECF1F8";
  ctx.font = '700 44px "Space Grotesk", sans-serif';
  ctx.fillText(
    displayName.length > 26 ? `${displayName.slice(0, 25)}...` : displayName,
    72,
    182
  );

  ctx.fillStyle = "#94A3B8";
  ctx.font = '500 18px "JetBrains Mono", monospace';
  ctx.fillText(score.tokenAddress, 72, 218);

  // Right side Score Gauge box
  drawRoundedRect(ctx, 792, 140, 336, 224, 6);
  ctx.fillStyle = "#0C1017";
  ctx.fill();
  ctx.strokeStyle = "rgba(226, 232, 240, 0.12)";
  ctx.stroke();

  // Gauge arc inside score box
  const cx = 960;
  const cy = 248;
  const r = 74;
  const startAngle = (140 * Math.PI) / 180;
  const sweepRad = (260 * Math.PI) / 180;
  ctx.lineWidth = 12;
  ctx.strokeStyle = "rgba(148, 163, 184, 0.16)";
  ctx.beginPath();
  ctx.arc(cx, cy, r, startAngle, startAngle + sweepRad);
  ctx.stroke();

  const pct = Math.max(0, Math.min(100, score.riskScore)) / 100;
  ctx.strokeStyle = levelColor.hex;
  ctx.beginPath();
  ctx.arc(cx, cy, r, startAngle, startAngle + sweepRad * pct);
  ctx.stroke();

  ctx.textAlign = "center";
  ctx.fillStyle = "#ECF1F8";
  ctx.font = '700 42px "JetBrains Mono", monospace';
  ctx.fillText(score.riskScore.toFixed(1), cx, cy + 8);
  ctx.fillStyle = "#94A3B8";
  ctx.font = '500 14px "JetBrains Mono", monospace';
  ctx.fillText("/ 100 FRAGILITY", cx, cy + 32);

  // Level badge below arc
  drawRoundedRect(ctx, 886, 316, 148, 32, 3);
  ctx.fillStyle = levelColor.pillBg;
  ctx.fill();
  ctx.strokeStyle = levelColor.hex;
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.fillStyle = levelColor.pillText;
  ctx.font = '700 15px "JetBrains Mono", monospace';
  ctx.fillText(level, cx, 338);
  ctx.textAlign = "left";

  // Age Cohort Base Rate bar (left mid)
  drawRoundedRect(ctx, 72, 244, 688, 120, 6);
  ctx.fillStyle = "#0C1017";
  ctx.fill();
  ctx.strokeStyle = "rgba(226, 232, 240, 0.10)";
  ctx.stroke();

  ctx.fillStyle = "#94A3B8";
  ctx.font = '600 14px "JetBrains Mono", monospace';
  ctx.fillText("AGE COHORT EMPIRICAL BASE RATE", 96, 274);

  const baseline = score.ageBaseline;
  if (baseline && baseline.failureRatePercent !== null) {
    const rateFormatted = formatNumber(baseline.failureRatePercent, { type: "percent" }).display;
    ctx.fillStyle = "#ECF1F8";
    ctx.font = '600 20px "Space Grotesk", sans-serif';
    ctx.fillText(
      `Tokens in "${baseline.ageBucket}" failed ${rateFormatted} in our sample (n=${baseline.effectiveSampleSize})`,
      96,
      306
    );

    // Visual bar track + fill
    drawRoundedRect(ctx, 96, 324, 640, 14, 2);
    ctx.fillStyle = "rgba(148, 163, 184, 0.16)";
    ctx.fill();
    const fillW = Math.max(8, (Math.min(100, baseline.failureRatePercent) / 100) * 640);
    drawRoundedRect(ctx, 96, 324, fillW, 14, 2);
    ctx.fillStyle = baseline.failureRatePercent >= 50 ? "#EF4444" : "#F59E0B";
    ctx.fill();
  } else {
    ctx.fillStyle = "#94A3B8";
    ctx.font = '500 18px "Space Grotesk", sans-serif';
    ctx.fillText(
      baseline ? `Cohort "${baseline.ageBucket}" sample pending (n=0)` : "Cohort baseline unavailable",
      96,
      314
    );
  }

  // Primary Reasons (bottom left) & Control Flags (bottom right)
  ctx.fillStyle = "#94A3B8";
  ctx.font = '600 14px "JetBrains Mono", monospace';
  ctx.fillText("KEY SIGNAL REASONS", 72, 404);

  ctx.font = '400 17px "Space Grotesk", sans-serif';
  ctx.fillStyle = "#CBD5E1";
  let reasonY = 434;
  for (const reason of score.reasons.slice(0, 3)) {
    const wrapped = wrapLines(ctx, reason, 668, 2);
    ctx.fillStyle = "#10F4A1";
    ctx.fillRect(72, reasonY - 12, 4, 14);
    ctx.fillStyle = "#CBD5E1";
    for (const line of wrapped) {
      ctx.fillText(line, 86, reasonY);
      reasonY += 23;
    }
    reasonY += 6;
  }

  // Control flags box (bottom right)
  drawRoundedRect(ctx, 792, 384, 336, 178, 6);
  ctx.fillStyle = "#0C1017";
  ctx.fill();
  ctx.strokeStyle = "rgba(226, 232, 240, 0.10)";
  ctx.stroke();

  ctx.fillStyle = "#94A3B8";
  ctx.font = '600 14px "JetBrains Mono", monospace';
  ctx.fillText("ON-CHAIN CONTROL FLAGS", 812, 414);

  if (score.controlFlags.length === 0) {
    ctx.fillStyle = "#4ADE80";
    ctx.font = '500 16px "Space Grotesk", sans-serif';
    ctx.fillText("No elevated mint or hook flags.", 812, 452);
  } else {
    let flagY = 450;
    for (const flag of score.controlFlags.slice(0, 4)) {
      ctx.fillStyle = "#FB923C";
      ctx.font = '500 14px "JetBrains Mono", monospace';
      const clipped = flag.length > 34 ? `${flag.slice(0, 33)}...` : flag;
      ctx.fillText(`! ${clipped}`, 812, flagY);
      flagY += 26;
    }
  }

  // Footer disclaimer strip
  ctx.strokeStyle = "rgba(226, 232, 240, 0.10)";
  ctx.beginPath();
  ctx.moveTo(72, 586);
  ctx.lineTo(SHARE_CARD_WIDTH - 72, 586);
  ctx.stroke();

  ctx.fillStyle = "#94A3B8";
  ctx.font = '400 14px "Space Grotesk", sans-serif';
  ctx.fillText(
    "Empirical fragility screen, not financial advice.",
    72,
    615
  );

  ctx.textAlign = "right";
  ctx.fillStyle = "#10F4A1";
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
