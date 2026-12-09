import { Code, ShieldWarning } from "@phosphor-icons/react";
import type { DeepScanResult } from "../types";

export function DeepScanPanel({ deepScan }: { deepScan: DeepScanResult }) {
  const severityEntries = Object.entries(deepScan.findingsBySeverity ?? {});

  return (
    <section aria-labelledby="deep-scan-heading" className="watchtower-bezel">
      <div className="watchtower-core space-y-4 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-3">
          <div className="flex items-center gap-2">
            <Code size={18} weight="bold" aria-hidden="true" className="text-[#10F4A1]" />
            <h3 id="deep-scan-heading" className="text-sm font-semibold text-[#ECF1F8]">
              Deep Program Scan (Transfer Hook &amp; EPIC)
            </h3>
          </div>
          <span className="rounded-[2px] border border-white/15 bg-[#0C1017] px-2.5 py-0.5 font-mono text-xs font-medium text-slate-300">
            {deepScan.status}
          </span>
        </div>

        <p className="text-sm text-slate-300">{deepScan.message}</p>

        {deepScan.programId ? (
          <dl className="grid grid-cols-1 gap-3 rounded-[4px] border border-white/10 bg-[#0C1017] p-3 text-xs sm:grid-cols-2">
            <div>
              <dt className="font-mono text-[11px] uppercase tracking-wider text-slate-400">
                Transfer Hook Program ID
              </dt>
              <dd className="mt-1 break-all font-mono text-[#ECF1F8]">{deepScan.programId}</dd>
            </div>
            {deepScan.verification ? (
              <div>
                <dt className="font-mono text-[11px] uppercase tracking-wider text-slate-400">
                  OtterSec Verification
                </dt>
                <dd className="mt-1 font-mono font-medium text-[#ECF1F8]">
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
                <dt className="font-mono text-[11px] uppercase tracking-wider text-slate-400">
                  Repository
                </dt>
                <dd className="mt-1 break-all font-mono text-slate-300">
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
                className="inline-flex items-center gap-1.5 rounded-[2px] border border-orange-500/35 bg-[#2A1208] px-2.5 py-0.5 font-mono text-xs font-semibold text-[#FB923C]"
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
                className="space-y-1.5 rounded-[4px] border border-white/10 bg-[#0C1017] p-3"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <ShieldWarning
                    size={15}
                    weight="bold"
                    aria-hidden="true"
                    className="text-[#FB923C]"
                  />
                  <span className="font-mono text-xs font-semibold uppercase text-[#FB923C]">
                    {finding.severity}
                  </span>
                  <span className="text-xs font-semibold text-[#ECF1F8]">
                    {finding.ruleName ?? finding.ruleId}
                  </span>
                </div>
                <p className="text-xs text-slate-300">{finding.message}</p>
                <div className="font-mono text-[11px] text-slate-400">
                  {finding.location.file}:{finding.location.line}:{finding.location.column}
                </div>
                {finding.witnessPaths.length > 0 ? (
                  <div className="pt-1">
                    <div className="font-mono text-[11px] uppercase tracking-wider text-slate-400">
                      Witness paths
                    </div>
                    <ul className="mt-1 space-y-0.5 font-mono text-[11px] text-slate-300">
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
