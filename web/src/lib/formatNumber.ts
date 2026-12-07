export type NumberType =
  | "fiat_value"
  | "stable_value"
  | "token_amount"
  | "token_price"
  | "percent"
  | "ratio";

export type NumberContext = "compact" | "detailed";
export type SignMode = "auto" | "always" | "never";

export interface FormatOptions {
  type: NumberType;
  context?: NumberContext;
  tokenPriceUsd?: number | null;
  sign?: SignMode;
}

export interface FormatResult {
  display: string;
  raw: string;
  ariaLabel: string;
  isTiny: boolean;
  isSubscript: boolean;
}

const PLACEHOLDER = "--";

const SUBSCRIPT_DIGITS: Record<string, string> = {
  "0": "\u2080",
  "1": "\u2081",
  "2": "\u2082",
  "3": "\u2083",
  "4": "\u2084",
  "5": "\u2085",
  "6": "\u2086",
  "7": "\u2087",
  "8": "\u2088",
  "9": "\u2089",
};

const SUFFIXES = [
  { threshold: 1e12, suffix: "T" },
  { threshold: 1e9, suffix: "B" },
  { threshold: 1e6, suffix: "M" },
  { threshold: 1e3, suffix: "K" },
];

export function toDecimalString(value: number): string {
  if (value === 0 || Object.is(value, -0)) return "0";
  const str = value.toString();
  if (!str.includes("e") && !str.includes("E")) return str;
  return value.toFixed(20).replace(/\.?0+$/, "");
}

function addCommas(numStr: string): string {
  const [intPart, decPart] = numStr.split(".");
  const formattedInt = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return decPart !== undefined ? `${formattedInt}.${decPart}` : formattedInt;
}

function countLeadingZeros(abs: number): number {
  if (abs >= 1 || abs <= 0) return 0;
  const str = abs.toFixed(20);
  const afterDot = str.split(".")[1] ?? "";
  let count = 0;
  for (const ch of afterDot) {
    if (ch === "0") count++;
    else break;
  }
  return count;
}

function roundHalfAwayFromZero(abs: number, decimals: number): number {
  if (decimals <= 0) return Math.round(abs);
  const fixed = abs.toFixed(Math.min(20, decimals + 4));
  const num = Number(fixed);
  const factor = 10 ** decimals;
  if (!Number.isFinite(num * factor)) {
    return Number(abs.toFixed(decimals));
  }
  return Math.round(num * factor + 1e-12) / factor;
}

function formatWithSubscript(
  abs: number,
  negative: boolean,
  sigDigits: number,
  prefix: string,
  signMode: SignMode
): FormatResult {
  const leadingZeros = countLeadingZeros(abs);
  const totalDecimals = Math.min(20, leadingZeros + sigDigits);
  const rounded = roundHalfAwayFromZero(abs, totalDecimals);
  const fixedStr = rounded.toFixed(totalDecimals);
  const afterDot = fixedStr.split(".")[1] ?? "";
  const sigStr = afterDot.slice(leadingZeros, leadingZeros + sigDigits) || "0";

  const subscript = String(leadingZeros)
    .split("")
    .map((d) => SUBSCRIPT_DIGITS[d] ?? d)
    .join("");

  const signPrefix =
    signMode === "never" ? "" : negative ? "-" : signMode === "always" ? "+" : "";
  const display = `${signPrefix}${prefix}0.0${subscript}${sigStr}`;
  const ariaLabel = `${signPrefix}${prefix}${fixedStr}`;

  return {
    display,
    raw: toDecimalString(negative ? -abs : abs),
    ariaLabel,
    isTiny: false,
    isSubscript: true,
  };
}

function abbreviate(abs: number, context: NumberContext): string | null {
  for (const { threshold, suffix } of SUFFIXES) {
    if (abs >= threshold) {
      const divided = abs / threshold;
      const decimals = context === "compact" ? 1 : 2;
      let formatted = divided.toFixed(decimals);
      if (context === "compact") {
        formatted = formatted.replace(/\.0$/, "");
      } else {
        formatted = formatted.replace(/\.?0+$/, "");
      }
      return `${formatted}${suffix}`;
    }
  }
  return null;
}

function applySign(
  core: string,
  negative: boolean,
  signMode: SignMode
): string {
  if (signMode === "never") return core;
  if (negative) return `-${core}`;
  if (signMode === "always") return `+${core}`;
  return core;
}

function formatZero(options: FormatOptions): FormatResult {
  const zeroMap: Record<NumberType, string> = {
    fiat_value: "$0.00",
    stable_value: "$0.00",
    token_amount: "0",
    token_price: "$0.00",
    percent: "0.00%",
    ratio: "0x",
  };
  const display = zeroMap[options.type];
  return {
    display,
    raw: "0",
    ariaLabel: display,
    isTiny: false,
    isSubscript: false,
  };
}

function formatFiat(
  raw: string,
  abs: number,
  negative: boolean,
  context: NumberContext,
  signMode: SignMode
): FormatResult {
  if (abs < 0.005) {
    const core = "<$0.01";
    const signPrefix =
      signMode === "always" || (signMode === "auto" && negative)
        ? negative
          ? "-"
          : "+"
        : "";
    const display = `${signPrefix}${core}`;
    return { display, raw, ariaLabel: display, isTiny: true, isSubscript: false };
  }

  if (context === "compact" && abs >= 1_000) {
    const abbr = abbreviate(abs, "compact");
    if (abbr) {
      const display = applySign(`$${abbr}`, negative, signMode);
      return { display, raw, ariaLabel: display, isTiny: false, isSubscript: false };
    }
  }

  const rounded = roundHalfAwayFromZero(abs, 2);
  const fixed = addCommas(rounded.toFixed(2));
  const display = applySign(`$${fixed}`, negative, signMode);
  return { display, raw, ariaLabel: display, isTiny: false, isSubscript: false };
}

function formatTokenPrice(
  raw: string,
  abs: number,
  negative: boolean,
  context: NumberContext,
  signMode: SignMode
): FormatResult {
  if (abs >= 1_000) {
    const fixed = addCommas(roundHalfAwayFromZero(abs, 2).toFixed(2));
    const display = applySign(`$${fixed}`, negative, signMode);
    return { display, raw, ariaLabel: display, isTiny: false, isSubscript: false };
  }

  if (abs >= 100) {
    const decimals = context === "compact" ? 0 : 2;
    const fixed = roundHalfAwayFromZero(abs, decimals).toFixed(decimals);
    const display = applySign(`$${fixed}`, negative, signMode);
    return { display, raw, ariaLabel: display, isTiny: false, isSubscript: false };
  }

  if (abs >= 1) {
    const decimals = context === "compact" ? 1 : 3;
    const fixed = roundHalfAwayFromZero(abs, decimals).toFixed(decimals);
    const display = applySign(`$${fixed}`, negative, signMode);
    return { display, raw, ariaLabel: display, isTiny: false, isSubscript: false };
  }

  const leadingZeros = countLeadingZeros(abs);
  if (leadingZeros >= 3) {
    const sigDigits = context === "compact" ? 2 : 4;
    return formatWithSubscript(abs, negative, sigDigits, "$", signMode);
  }

  const sigDigits = context === "compact" ? 3 : 5;
  const decimals = Math.min(8, leadingZeros + sigDigits);
  const fixed = roundHalfAwayFromZero(abs, decimals).toFixed(decimals);
  const display = applySign(`$${fixed}`, negative, signMode);
  return { display, raw, ariaLabel: display, isTiny: false, isSubscript: false };
}

function formatTokenAmount(
  raw: string,
  abs: number,
  negative: boolean,
  context: NumberContext,
  signMode: SignMode,
  tokenPriceUsd?: number | null
): FormatResult {
  if (context === "compact" && abs >= 1_000) {
    const abbr = abbreviate(abs, "compact");
    if (abbr) {
      const display = applySign(abbr, negative, signMode);
      return { display, raw, ariaLabel: display, isTiny: false, isSubscript: false };
    }
  }

  const leadingZeros = countLeadingZeros(abs);
  if (leadingZeros >= 3) {
    const sigDigits = context === "compact" ? 2 : 4;
    return formatWithSubscript(abs, negative, sigDigits, "", signMode);
  }

  const threshold = context === "compact" ? 0.01 : 0.0001;
  const minDec = 0;
  const maxDec = context === "compact" ? 6 : 12;
  let decimals = 4;
  if (tokenPriceUsd !== null && tokenPriceUsd !== undefined && tokenPriceUsd > 0) {
    decimals = Math.ceil(-Math.log10(threshold / tokenPriceUsd));
  }
  decimals = Math.max(minDec, Math.min(maxDec, decimals));

  const rounded = roundHalfAwayFromZero(abs, decimals);
  if (rounded === 0) {
    const tiny = context === "compact" ? "<0.001" : `<${(1 / 10 ** maxDec).toFixed(maxDec)}`;
    const display = applySign(tiny, negative, signMode);
    return { display, raw, ariaLabel: display, isTiny: true, isSubscript: false };
  }

  const formatted = addCommas(rounded.toFixed(decimals).replace(/\.?0+$/, ""));
  const display = applySign(formatted, negative, signMode);
  return { display, raw, ariaLabel: display, isTiny: false, isSubscript: false };
}

function formatPercent(
  raw: string,
  abs: number,
  negative: boolean,
  context: NumberContext,
  signMode: SignMode
): FormatResult {
  if (abs < 0.005) {
    const prefix =
      signMode === "always" || (signMode === "auto" && negative)
        ? negative
          ? "-"
          : "+"
        : "";
    const display = `${prefix}<0.01%`;
    return { display, raw, ariaLabel: display, isTiny: true, isSubscript: false };
  }

  let decimals = 2;
  if (abs >= 1_000) {
    decimals = context === "compact" ? 0 : 1;
  } else if (abs >= 100) {
    decimals = 1;
  }

  const rounded = roundHalfAwayFromZero(abs, decimals);
  const core = `${addCommas(rounded.toFixed(decimals))}%`;
  const display = applySign(core, negative, signMode);
  return { display, raw, ariaLabel: display, isTiny: false, isSubscript: false };
}

function formatRatio(
  raw: string,
  abs: number,
  negative: boolean,
  signMode: SignMode
): FormatResult {
  if (abs < 0.005) {
    const prefix =
      signMode === "always" || (signMode === "auto" && negative)
        ? negative
          ? "-"
          : "+"
        : "";
    const display = `${prefix}<0.01x`;
    return { display, raw, ariaLabel: display, isTiny: true, isSubscript: false };
  }

  const rounded = roundHalfAwayFromZero(abs, 2);
  const trimmed = addCommas(rounded.toFixed(2).replace(/\.?0+$/, ""));
  const display = applySign(`${trimmed}x`, negative, signMode);
  return { display, raw, ariaLabel: display, isTiny: false, isSubscript: false };
}

export function formatNumber(
  value: number | null | undefined,
  options: FormatOptions
): FormatResult {
  if (value === null || value === undefined || !Number.isFinite(value) || Number.isNaN(value)) {
    return {
      display: PLACEHOLDER,
      raw: "",
      ariaLabel: "no data",
      isTiny: false,
      isSubscript: false,
    };
  }

  let normalized = value;
  if (Object.is(normalized, -0) || Math.abs(normalized) < Number.EPSILON * 10) {
    normalized = 0;
  }

  if (normalized === 0) {
    return formatZero(options);
  }

  const context: NumberContext = options.context ?? "compact";
  const signMode: SignMode = options.sign ?? "auto";
  const raw = toDecimalString(normalized);
  const abs = Math.abs(normalized);
  const negative = normalized < 0;

  switch (options.type) {
    case "fiat_value":
    case "stable_value":
      return formatFiat(raw, abs, negative, context, signMode);
    case "token_amount":
      return formatTokenAmount(raw, abs, negative, context, signMode, options.tokenPriceUsd);
    case "token_price":
      return formatTokenPrice(raw, abs, negative, context, signMode);
    case "percent":
      return formatPercent(raw, abs, negative, context, signMode);
    case "ratio":
      return formatRatio(raw, abs, negative, signMode);
  }
}
