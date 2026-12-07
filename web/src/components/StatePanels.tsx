import { ArrowClockwise, MagnifyingGlass, WarningCircle } from "@phosphor-icons/react";

export function LoadingSkeleton({
  rows = 4,
  label = "Loading data",
}: {
  rows?: number;
  label?: string;
}) {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-label={label}
      className="space-y-3 rounded-lg border border-stone-200 bg-white p-5"
    >
      <div className="h-5 w-48 animate-pulse rounded bg-stone-200" />
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="h-16 animate-pulse rounded-md bg-stone-100" />
        <div className="h-16 animate-pulse rounded-md bg-stone-100" />
        <div className="h-16 animate-pulse rounded-md bg-stone-100" />
      </div>
      <div className="space-y-2 pt-2">
        {Array.from({ length: rows }).map((_, i) => (
          <div key={i} className="h-10 w-full animate-pulse rounded bg-stone-100" />
        ))}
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
    <div
      role="status"
      className="flex flex-col items-start gap-3 rounded-lg border border-stone-200 bg-white p-6"
    >
      <div className="flex items-center gap-2 text-stone-700">
        <MagnifyingGlass size={20} weight="regular" aria-hidden="true" />
        <h3 className="text-base font-semibold text-stone-900">{title}</h3>
      </div>
      <p className="max-w-[65ch] text-sm leading-relaxed text-stone-600">{description}</p>
      {actionLabel && onAction ? (
        <button
          type="button"
          onClick={onAction}
          className="inline-flex items-center gap-2 rounded-md border border-stone-300 bg-stone-50 px-3 py-1.5 text-sm font-medium text-stone-800 hover:bg-stone-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 active:scale-[0.98]"
        >
          <span>{actionLabel}</span>
        </button>
      ) : null}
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
      className="flex flex-col gap-3 rounded-lg border border-rose-300 bg-rose-50 p-5 text-rose-950"
    >
      <div className="flex items-start gap-2.5">
        <WarningCircle size={20} weight="bold" aria-hidden="true" className="mt-0.5 shrink-0 text-rose-700" />
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-semibold text-rose-950">Request could not complete</h3>
            {code ? (
              <span className="rounded border border-rose-300 bg-white px-1.5 py-0.5 font-mono text-xs font-medium text-rose-800">
                {code}
              </span>
            ) : null}
          </div>
          <p className="max-w-[65ch] text-sm text-rose-900">{message}</p>
        </div>
      </div>
      {onRetry ? (
        <div>
          <button
            type="button"
            onClick={onRetry}
            className="inline-flex items-center gap-1.5 rounded-md border border-rose-300 bg-white px-3 py-1.5 text-xs font-semibold text-rose-900 hover:bg-rose-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 active:scale-[0.98]"
          >
            <ArrowClockwise size={14} weight="bold" aria-hidden="true" />
            <span>Retry</span>
          </button>
        </div>
      ) : null}
    </div>
  );
}
