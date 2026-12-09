import { Code, ShieldWarning } from "@phosphor-icons/react";
import type { DeepScanResult } from "../types";

export function DeepScanPanel({ deepScan }: { deepScan: DeepScanResult }) {
  const severityEntries = Object.entries(deepScan.findingsBySeverity ?? {});

  return (
    <section aria-labelledby="deep-scan-heading" className="watchtower-bezel">
      <div className="watchtower-core space-y-4 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--tw-border-subtle)] pb-3">
          <div className="flex items-center gap-2">
            <Code size={18} weight="bold" aria-hidden="true" className="text-[var(--tw-accent-text)]" />
            <h3 id="deep-scan-heading" className="text-sm font-semibold text-[var(--tw-fg-base)]">
              Deep Program Scan (Transfer Hook &amp; EPIC)
            </h3>
          </div>
          <span className="rounded-[2px] border border-[var(--tw-border-subtle)] bg-[var(--tw-bg-recessed)] px-2.5 py-0.5 font-mono text-xs font-medium text-[var(--tw-fg-secondary)]">
            {deepScan.status}
          </span>
        </div>

        <p className="text-sm text-[var(--tw-fg-secondary)]">{deepScan.message}</p>

        {deepScan.programId ? (
          <dl className="grid grid-cols-1 gap-3 rounded-[4px] border border-[var(--tw-border-subtle)] bg-[var(--tw-bg-recessed)] p-3 text-xs sm:grid-cols-2">
            <div>
              <dt className="font-mono text-[11px] uppercase tracking-wider text-[var(--tw-fg-muted)]">
                Transfer Hook Program ID
              </dt>
              <dd className="mt-1 break-all font-mono text-[var(--tw-fg-base)]">{deepScan.programId}</dd>
            </div>
            {deepScan.verification ? (
              <div>
                <dt className="font-mono text-[11px] uppercase tracking-wider text-[var(--tw-fg-muted)]">
                  OtterSec Verification
                </dt>
                <dd className="mt-1 font-mono font-medium text-[var(--tw-fg-base)]">
                  {deepScan.verification.isVerified ? "Verified" : "Unverified"}{" "}
                  {deepScan.scannedDefaultBranch
                    ? "(scanned default branch, commit unknown)"
                    : deepScan.verification.commit
                      ? `(${deepScan.verification.commit.slice(0, 10)})`
                      : ""}
                </dd>
              </div>
            ) : null}
            {deepScan.verification?.repoUrl ? (
              <div className="sm:col-span-2">
                <dt className="font-mono text-[11px] uppercase tracking-wider text-[var(--tw-fg-muted)]">
                  Repository
                </dt>
                <dd className="mt-1 break-all font-mono text-[var(--tw-fg-secondary)]">
                  {deepScan.verification.repoUrl}
                </dd>
              </div>
            ) : null}
          </dl>
        ) : null}

        {severityEntries.length > 0 ? (
          <div className="flex flex-wrap gap-2">
            {severityEntries.map(([severity, count]) => (
              <span
                key={severity}
                className="inline-flex items-center gap-1.5 rounded-[2px] border border-[var(--tw-risk-high-border)] bg-[var(--tw-risk-high-bg)] px-2.5 py-0.5 font-mono text-xs font-semibold text-[var(--tw-risk-high-text)]"
              >
                <span>{severity}:</span>
                <span className="tabular-nums">{count}</span>
              </span>
            ))}
          </div>
        ) : null}

        {deepScan.findings.length > 0 ? (
          <ul className="space-y-2.5">
            {deepScan.findings.map((finding, idx) => (
              <li
                key={`${finding.ruleId}-${idx}`}
                className="space-y-1.5 rounded-[4px] border border-[var(--tw-border-subtle)] bg-[var(--tw-bg-recessed)] p-3"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <ShieldWarning
                    size={15}
                    weight="bold"
                    aria-hidden="true"
                    className="text-[var(--tw-risk-high-text)]"
                  />
                  <span className="font-mono text-xs font-semibold uppercase text-[var(--tw-risk-high-text)]">
                    {finding.severity}
                  </span>
                  <span className="text-xs font-semibold text-[var(--tw-fg-base)]">
                    {finding.ruleName ?? finding.ruleId}
                  </span>
                </div>
                <p className="text-xs text-[var(--tw-fg-secondary)]">{finding.message}</p>
                <div className="font-mono text-[11px] text-[var(--tw-fg-muted)]">
                  {finding.location.file}:{finding.location.line}:{finding.location.column}
                </div>
                {finding.witnessPaths.length > 0 ? (
                  <div className="pt-1">
                    <div className="font-mono text-[11px] uppercase tracking-wider text-[var(--tw-fg-muted)]">
                      Witness paths
                    </div>
                    <ul className="mt-1 space-y-0.5 font-mono text-[11px] text-[var(--tw-fg-secondary)]">
                      {finding.witnessPaths.slice(0, 3).map((wp, wIdx) => (
                        <li key={wIdx} className="break-all">
                          {wp.join(" -> ")}
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </section>
  );
}
