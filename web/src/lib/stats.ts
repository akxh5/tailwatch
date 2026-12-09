export interface WilsonInterval {
  percent: number;
  lowerPercent: number;
  upperPercent: number;
}

const Z_95 = 1.959963984540054;

/**
 * Computes the Wilson score 95% confidence interval for a binomial proportion
 * from observed successes (`count`) and sample size (`total`).
 */
export function computeWilson95Interval(count: number, total: number): WilsonInterval | null {
  if (!Number.isFinite(count) || !Number.isFinite(total) || total <= 0 || count < 0 || count > total) {
    return null;
  }
  const p = count / total;
  const z2 = Z_95 * Z_95;
  const denom = 1 + z2 / total;
  const center = (p + z2 / (2 * total)) / denom;
  const halfWidth =
    (Z_95 * Math.sqrt((p * (1 - p)) / total + z2 / (4 * total * total))) / denom;

  return {
    percent: count === 0 ? 0 : count === total ? 100 : p * 100,
    lowerPercent: count === 0 ? 0 : Math.max(0, center - halfWidth) * 100,
    upperPercent: count === total ? 100 : Math.min(1, center + halfWidth) * 100,
  };
}
