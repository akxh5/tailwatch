import { Check, Copy } from "@phosphor-icons/react";
import { useState } from "react";
import { formatNumber, type FormatOptions } from "../lib/formatNumber";

interface FormattedNumberProps extends FormatOptions {
  value: number | null | undefined;
  className?: string;
  copyable?: boolean;
}

export function FormattedNumber({
  value,
  type,
  context = "compact",
  tokenPriceUsd,
  sign = "auto",
  className = "",
  copyable = false,
}: FormattedNumberProps) {
  const [copied, setCopied] = useState(false);
  const formatted = formatNumber(value, { type, context, tokenPriceUsd, sign });

  const handleCopy = async () => {
    if (!formatted.raw) return;
    try {
      await navigator.clipboard.writeText(formatted.raw);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard unavailable in restricted context
    }
  };

  if (copyable && formatted.raw) {
    return (
      <button
        type="button"
        onClick={handleCopy}
        aria-label={
          copied
            ? `Copied ${formatted.raw}`
            : `Copy raw value ${formatted.ariaLabel}`
        }
        title={`Raw precision: ${formatted.raw} (click to copy)`}
        className={`inline-flex items-center gap-1 font-mono tabular-nums rounded px-1 -mx-1 hover:bg-stone-200/70 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 active:scale-[0.98] transition-colors ${className}`}
      >
        <span>{formatted.display}</span>
        {copied ? (
          <Check size={12} weight="bold" aria-hidden="true" className="text-teal-700" />
        ) : (
          <Copy size={12} weight="regular" aria-hidden="true" className="text-stone-500" />
        )}
      </button>
    );
  }

  return (
    <span
      className={`font-mono tabular-nums ${className}`}
      aria-label={formatted.isSubscript ? formatted.ariaLabel : undefined}
      title={formatted.raw || undefined}
    >
      {formatted.display}
    </span>
  );
}
