import { ArrowClockwise, MagnifyingGlass, WarningCircle } from "@phosphor-icons/react";

export function LoadingSkeleton({
  rows = 4,
  label = "Loading data",
  notice,
}: {
  rows?: number;
  label?: string;
  notice?: string | null;
}) {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-label={label}
      className="watchtower-bezel"
    >
      <div className="watchtower-core space-y-3 p-5">
        {notice ? (
          <div className="rounded-[3px] border border-[var(--tw-risk-moderate-border)] bg-[var(--tw-risk-moderate-bg)] px-3 py-2 font-mono text-xs font-medium text-[var(--tw-risk-moderate-text)]">
            {notice}
          </div>
        ) : null}
        <div className="h-5 w-48 animate-pulse rounded-[2px] bg-[var(--tw-track)]" />
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="h-16 animate-pulse rounded-[3px] bg-[var(--tw-bg-recessed)]" />
          <div className="h-16 animate-pulse rounded-[3px] bg-[var(--tw-bg-recessed)]" />
          <div className="h-16 animate-pulse rounded-[3px] bg-[var(--tw-bg-recessed)]" />
        </div>
        <div className="space-y-2 pt-2">
          {Array.from({ length: rows }).map((_, i) => (
            <div key={i} className="h-10 w-full animate-pulse rounded-[2px] bg-[var(--tw-bg-recessed)]" />
          ))}
        </div>
      </div>
    </div>
  );
}

export function EmptyState({
  title,
  description,
  actionLabel,
  onAction,
}: {
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <div role="status" className="watchtower-bezel">
      <div className="watchtower-core flex flex-col items-start gap-3 p-6">
        <div className="flex items-center gap-2 text-[var(--tw-accent-text)]">
          <MagnifyingGlass size={18} weight="bold" aria-hidden="true" />
          <h3 className="text-base font-semibold text-[var(--tw-fg-base)]">{title}</h3>
        </div>
        <p className="max-w-[65ch] text-sm leading-relaxed text-[var(--tw-fg-muted)]">
          {description}
        </p>
        {actionLabel && onAction ? (
          <button
            type="button"
            onClick={onAction}
            className="inline-flex items-center gap-2 rounded-[3px] border border-[var(--tw-border-strong)] bg-[var(--tw-bg-recessed)] px-3 py-1.5 font-mono text-xs font-semibold text-[var(--tw-fg-base)] hover:border-[var(--tw-accent)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--tw-accent)] active:scale-[0.98]"
          >
            <span>{actionLabel}</span>
          </button>
        ) : null}
      </div>
    </div>
  );
}

export function ErrorState({
  code,
  message,
  onRetry,
}: {
  code?: string;
  message: string;
  onRetry?: () => void;
}) {
  return (
    <div
      role="alert"
      className="flex flex-col gap-3 rounded-[4px] border border-[var(--tw-risk-critical-border)] bg-[var(--tw-risk-critical-bg)] p-5 text-[var(--tw-risk-critical-text)]"
    >
      <div className="flex items-start gap-2.5">
        <WarningCircle
          size={20}
          weight="bold"
          aria-hidden="true"
          className="mt-0.5 shrink-0"
        />
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-semibold text-[var(--tw-fg-base)]">
              Request could not complete
            </h3>
            {code ? (
              <span className="rounded-[2px] border border-[var(--tw-risk-critical-border)] bg-[var(--tw-bg-elevated)] px-1.5 py-0.5 font-mono text-xs font-medium text-[var(--tw-risk-critical-text)]">
                {code}
              </span>
            ) : null}
          </div>
          <p className="max-w-[65ch] text-sm">{message}</p>
        </div>
      </div>
      {onRetry ? (
        <div>
          <button
            type="button"
            onClick={onRetry}
            className="inline-flex items-center gap-1.5 rounded-[3px] border border-[var(--tw-risk-critical-border)] bg-[var(--tw-bg-elevated)] px-3 py-1.5 font-mono text-xs font-semibold text-[var(--tw-risk-critical-text)] hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--tw-accent)] active:scale-[0.98]"
          >
            <ArrowClockwise size={14} weight="bold" aria-hidden="true" />
            <span>Retry</span>
          </button>
        </div>
      ) : null}
    </div>
  );
}
