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
          <div className="rounded-[3px] border border-amber-500/40 bg-[#261A07] px-3 py-2 font-mono text-xs font-medium text-amber-200">
            {notice}
          </div>
        ) : null}
        <div className="h-5 w-48 animate-pulse rounded-[2px] bg-white/10" />
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="h-16 animate-pulse rounded-[3px] bg-white/5" />
          <div className="h-16 animate-pulse rounded-[3px] bg-white/5" />
          <div className="h-16 animate-pulse rounded-[3px] bg-white/5" />
        </div>
        <div className="space-y-2 pt-2">
          {Array.from({ length: rows }).map((_, i) => (
            <div key={i} className="h-10 w-full animate-pulse rounded-[2px] bg-white/5" />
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
        <div className="flex items-center gap-2 text-[#10F4A1]">
          <MagnifyingGlass size={18} weight="bold" aria-hidden="true" />
          <h3 className="text-base font-semibold text-[#ECF1F8]">{title}</h3>
        </div>
        <p className="max-w-[65ch] text-sm leading-relaxed text-slate-400">{description}</p>
        {actionLabel && onAction ? (
          <button
            type="button"
            onClick={onAction}
            className="inline-flex items-center gap-2 rounded-[3px] border border-white/15 bg-[#0C1017] px-3 py-1.5 font-mono text-xs font-semibold text-[#ECF1F8] hover:border-white/30 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#10F4A1] active:scale-[0.98]"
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
      className="flex flex-col gap-3 rounded-[4px] border border-rose-500/40 bg-[#2C0B10] p-5 text-rose-100"
    >
      <div className="flex items-start gap-2.5">
        <WarningCircle
          size={20}
          weight="bold"
          aria-hidden="true"
          className="mt-0.5 shrink-0 text-[#F87171]"
        />
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-semibold text-white">Request could not complete</h3>
            {code ? (
              <span className="rounded-[2px] border border-rose-400/35 bg-[#190609] px-1.5 py-0.5 font-mono text-xs font-medium text-rose-200">
                {code}
              </span>
            ) : null}
          </div>
          <p className="max-w-[65ch] text-sm text-rose-200">{message}</p>
        </div>
      </div>
      {onRetry ? (
        <div>
          <button
            type="button"
            onClick={onRetry}
            className="inline-flex items-center gap-1.5 rounded-[3px] border border-rose-400/40 bg-[#190609] px-3 py-1.5 font-mono text-xs font-semibold text-rose-100 hover:bg-rose-950/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#10F4A1] active:scale-[0.98]"
          >
            <ArrowClockwise size={14} weight="bold" aria-hidden="true" />
            <span>Retry</span>
          </button>
        </div>
      ) : null}
    </div>
  );
}
