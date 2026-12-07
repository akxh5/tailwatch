import { Code, ShieldWarning } from "@phosphor-icons/react";
import type { DeepScanResult } from "../types";

export function DeepScanPanel({ deepScan }: { deepScan: DeepScanResult }) {
  const severityEntries = Object.entries(deepScan.findingsBySeverity ?? {});

  return (
    <section
      aria-labelledby="deep-scan-heading"
      className="rounded-lg border border-stone-200 bg-white p-5 space-y-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-200 pb-3">
        <div className="flex items-center gap-2">
          <Code size={18} weight="bold" aria-hidden="true" className="text-teal-700" />
          <h3 id="deep-scan-heading" className="text-sm font-semibold text-stone-900">
            Deep Program Scan (Transfer Hook &amp; EPIC)
          </h3>
        </div>
        <span className="rounded-full border border-stone-300 bg-stone-50 px-2.5 py-0.5 font-mono text-xs font-medium text-stone-700">
          {deepScan.status}
        </span>
      </div>

      <p className="text-sm text-stone-700">{deepScan.message}</p>

      {deepScan.programId ? (
        <dl className="grid grid-cols-1 gap-3 rounded-md border border-stone-200 bg-stone-50 p-3 text-xs sm:grid-cols-2">
          <div>
            <dt className="font-medium text-stone-500">Transfer Hook Program ID</dt>
            <dd className="mt-0.5 break-all font-mono text-stone-900">{deepScan.programId}</dd>
          </div>
          {deepScan.verification ? (
            <div>
              <dt className="font-medium text-stone-500">OtterSec Verification</dt>
              <dd className="mt-0.5 font-medium text-stone-900">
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
              <dt className="font-medium text-stone-500">Repository</dt>
              <dd className="mt-0.5 break-all font-mono text-stone-800">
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
              className="inline-flex items-center gap-1 rounded-full border border-stone-300 bg-stone-100 px-2.5 py-0.5 font-mono text-xs font-semibold text-stone-800"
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
              className="rounded-md border border-stone-200 bg-stone-50 p-3 space-y-1.5"
            >
              <div className="flex flex-wrap items-center gap-2">
                <ShieldWarning size={15} weight="bold" aria-hidden="true" className="text-orange-700" />
                <span className="font-mono text-xs font-semibold uppercase text-orange-900">
                  {finding.severity}
                </span>
                <span className="text-xs font-semibold text-stone-900">
                  {finding.ruleName ?? finding.ruleId}
                </span>
              </div>
              <p className="text-xs text-stone-700">{finding.message}</p>
              <div className="font-mono text-[11px] text-stone-500">
                {finding.location.file}:{finding.location.line}:{finding.location.column}
              </div>
              {finding.witnessPaths.length > 0 ? (
                <div className="pt-1">
                  <div className="text-[11px] font-medium text-stone-600">Witness paths</div>
                  <ul className="mt-1 space-y-0.5 font-mono text-[11px] text-stone-700">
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
    </section>
  );
}
