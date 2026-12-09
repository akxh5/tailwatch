import { animate, useReducedMotion } from "motion/react";
import { useEffect, useState } from "react";
import type { RiskLevel } from "../types";
import { getRiskPalette } from "./RiskBadge";

interface ScoreGaugeProps {
  score: number;
  level: RiskLevel;
  animationKey?: string;
}

const RADIUS = 54;
const STROKE = 9;
const VIEW_SIZE = 136;
const CENTER = VIEW_SIZE / 2;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;
const ARC_FRACTION = 260 / 360;
const ARC_LENGTH = CIRCUMFERENCE * ARC_FRACTION;

export function ScoreGauge({ score, level, animationKey }: ScoreGaugeProps) {
  const prefersReducedMotion = useReducedMotion();
  const clamped = Math.max(0, Math.min(100, Number.isFinite(score) ? score : 0));
  const [displayScore, setDisplayScore] = useState(prefersReducedMotion ? clamped : 0);
  const palette = getRiskPalette(level);

  useEffect(() => {
    if (prefersReducedMotion) {
      setDisplayScore(clamped);
      return;
    }
    setDisplayScore(0);
    const controls = animate(0, clamped, {
      duration: 0.78,
      ease: [0.16, 1, 0.3, 1],
      onUpdate: (latest) => {
        setDisplayScore(latest);
      },
    });
    return () => controls.stop();
  }, [clamped, animationKey, prefersReducedMotion]);

  const progressLength = (displayScore / 100) * ARC_LENGTH;

  return (
    <div
      className="relative flex flex-col items-center justify-center rounded-[4px] border border-[var(--tw-border-subtle)] bg-[var(--tw-bg-recessed)] px-5 py-4"
      aria-label={`Fragility score ${clamped.toFixed(1)} out of 100, level ${level}`}
    >
      <svg
        width={VIEW_SIZE}
        height={VIEW_SIZE - 14}
        viewBox={`0 0 ${VIEW_SIZE} ${VIEW_SIZE - 14}`}
        className="overflow-visible"
        aria-hidden="true"
      >
        <circle
          cx={CENTER}
          cy={CENTER}
          r={RADIUS}
          fill="none"
          stroke="var(--tw-track)"
          strokeWidth={STROKE}
          strokeDasharray={`${ARC_LENGTH} ${CIRCUMFERENCE}`}
          strokeLinecap="butt"
          transform={`rotate(140 ${CENTER} ${CENTER})`}
        />
        <circle
          cx={CENTER}
          cy={CENTER}
          r={RADIUS}
          fill="none"
          stroke={palette.hexVar}
          strokeWidth={STROKE}
          strokeDasharray={`${progressLength} ${CIRCUMFERENCE}`}
          strokeLinecap="butt"
          transform={`rotate(140 ${CENTER} ${CENTER})`}
        />
        <text
          x="16"
          y={VIEW_SIZE - 22}
          fill="var(--tw-fg-muted)"
          fontSize="9"
          fontFamily="JetBrains Mono, monospace"
        >
          0
        </text>
        <text
          x={CENTER - 7}
          y="10"
          fill="var(--tw-fg-muted)"
          fontSize="9"
          fontFamily="JetBrains Mono, monospace"
        >
          50
        </text>
        <text
          x={VIEW_SIZE - 30}
          y={VIEW_SIZE - 22}
          fill="var(--tw-fg-muted)"
          fontSize="9"
          fontFamily="JetBrains Mono, monospace"
        >
          100
        </text>
      </svg>

      <div className="pointer-events-none -mt-[78px] mb-3 flex flex-col items-center">
        <span className="font-mono text-[10px] tracking-[0.14em] text-[var(--tw-fg-muted)] uppercase">
          Fragility
        </span>
        <span className="mt-0.5 font-mono text-3xl font-bold tracking-tight tabular-nums text-[var(--tw-fg-base)]">
          {displayScore.toFixed(1)}
        </span>
        <span className="font-mono text-[11px] text-[var(--tw-fg-muted)]">/ 100</span>
      </div>
    </div>
  );
}
