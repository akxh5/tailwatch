import { ChartLineUp, ListBullets, MagnifyingGlass } from "@phosphor-icons/react";
import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from "react";
import { EvidenceView } from "./components/EvidenceView";
import { FeedView } from "./components/FeedView";
import { ScanView } from "./components/ScanView";
import {
  ApiClientError,
  fetchHealth,
  fetchStudyEvidence,
  isValidSolanaAddress,
  WAKING_SERVER_MESSAGE,
} from "./lib/api";
import type { HealthResponse, StudyResponse } from "./types";

type TabId = "scan" | "feed" | "evidence";

const TABS: Array<{ id: TabId; label: string; Icon: typeof MagnifyingGlass }> = [
  { id: "scan", label: "Scan", Icon: MagnifyingGlass },
  { id: "feed", label: "Feed", Icon: ListBullets },
  { id: "evidence", label: "Evidence", Icon: ChartLineUp },
];

function readInitialTab(): TabId {
  const hash = window.location.hash.replace("#", "").toLowerCase();
  if (hash === "feed" || hash === "evidence" || hash === "scan") {
    return hash;
  }
  return "scan";
}

function readInitialMint(): string | null {
  const params = new URLSearchParams(window.location.search);
  const mint = params.get("mint")?.trim();
  if (mint && isValidSolanaAddress(mint)) {
    return mint;
  }
  return null;
}

export function App() {
  const [activeTab, setActiveTab] = useState<TabId>(readInitialTab);
  const [scanAddress, setScanAddress] = useState<string | null>(readInitialMint);
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [study, setStudy] = useState<StudyResponse | null>(null);
  const [studyLoading, setStudyLoading] = useState(true);
  const [studyError, setStudyError] = useState<{ code?: string; message: string } | null>(null);
  const [wakingServer, setWakingServer] = useState(false);
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const selectTab = (tab: TabId) => {
    setActiveTab(tab);
    window.history.replaceState(null, "", `${window.location.pathname}${window.location.search}#${tab}`);
  };

  useEffect(() => {
    const controller = new AbortController();
    fetchHealth({
      signal: controller.signal,
      onWakingChange: setWakingServer,
    })
      .then((res) => setHealth(res))
      .catch(() => setHealth(null));
    return () => controller.abort();
  }, []);

  const loadStudy = useCallback((signal?: AbortSignal) => {
    setStudyLoading(true);
    setStudyError(null);
    fetchStudyEvidence({
      signal,
      onWakingChange: setWakingServer,
    })
      .then((data) => setStudy(data))
      .catch((err) => {
        if (err instanceof Error && err.name === "AbortError") return;
        if (err instanceof ApiClientError) {
          setStudyError({ code: err.code, message: err.message });
        } else {
          setStudyError({
            code: "NETWORK_ERROR",
            message: err instanceof Error ? err.message : "Failed to load study evidence.",
          });
        }
      })
      .finally(() => setStudyLoading(false));
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    loadStudy(controller.signal);
    return () => controller.abort();
  }, [loadStudy]);

  const handleTabKeyDown = (e: KeyboardEvent<HTMLButtonElement>, idx: number) => {
    let nextIdx: number | null = null;
    if (e.key === "ArrowRight") nextIdx = (idx + 1) % TABS.length;
    else if (e.key === "ArrowLeft") nextIdx = (idx - 1 + TABS.length) % TABS.length;
    else if (e.key === "Home") nextIdx = 0;
    else if (e.key === "End") nextIdx = TABS.length - 1;

    if (nextIdx !== null) {
      e.preventDefault();
      const target = TABS[nextIdx];
      selectTab(target.id);
      tabRefs.current[nextIdx]?.focus();
    }
  };

  const handleInspectToken = (address: string) => {
    setScanAddress(address);
    selectTab("scan");
  };

  return (
    <div className="flex min-h-[100dvh] flex-col text-[#ECF1F8]">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-[3px] focus:bg-[#10F4A1] focus:px-3 focus:py-2 focus:font-mono focus:text-xs focus:font-bold focus:text-[#05140D]"
      >
        Skip to content
      </a>

      <header className="sticky top-0 z-30 border-b border-white/10 bg-[#090B0F]/90 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 px-4 sm:px-6">
          <div className="flex items-center gap-2.5">
            <svg
              width="28"
              height="28"
              viewBox="0 0 64 64"
              fill="none"
              aria-hidden="true"
              className="shrink-0"
            >
              <rect width="64" height="64" rx="6" fill="#0C1017" stroke="#1E293B" strokeWidth="2" />
              <circle cx="32" cy="32" r="16" stroke="#10F4A1" strokeWidth="3" />
              <path d="M32 10V20M32 44V54M10 32H20M44 32H54" stroke="#10F4A1" strokeWidth="3" />
              <rect x="28" y="28" width="8" height="8" rx="1" fill="#10F4A1" />
            </svg>
            <div>
              <h1 className="text-base font-bold tracking-tight text-[#ECF1F8]">Tailwatch</h1>
              <p className="hidden font-mono text-[11px] tracking-wide text-slate-400 sm:block">
                Solana Fragility Watchtower
              </p>
            </div>
          </div>

          <nav aria-label="Primary views" className="flex items-center gap-3">
            <div
              role="tablist"
              aria-label="Tailwatch views"
              className="inline-flex rounded-[3px] border border-white/12 bg-[#0C1017] p-0.5"
            >
              {TABS.map(({ id, label, Icon }, idx) => {
                const selected = activeTab === id;
                return (
                  <button
                    key={id}
                    ref={(el) => {
                      tabRefs.current[idx] = el;
                    }}
                    id={`tab-${id}`}
                    role="tab"
                    type="button"
                    aria-selected={selected}
                    aria-controls={`panel-${id}`}
                    tabIndex={selected ? 0 : -1}
                    onClick={() => selectTab(id)}
                    onKeyDown={(e) => handleTabKeyDown(e, idx)}
                    className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-[2px] px-3 py-1.5 font-mono text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#10F4A1] ${
                      selected
                        ? "bg-[#10F4A1] text-[#05140D]"
                        : "text-slate-300 hover:bg-white/5 hover:text-white"
                    }`}
                  >
                    <Icon size={14} weight="bold" aria-hidden="true" />
                    <span>{label}</span>
                  </button>
                );
              })}
            </div>

            {health?.dailyBudget?.limit !== null && health?.dailyBudget ? (
              <span
                className="hidden rounded-[2px] border border-white/12 bg-[#0C1017] px-2.5 py-1 font-mono tabular-nums text-xs text-slate-300 lg:inline-flex"
                title="Daily server CoinGecko API call budget"
              >
                Budget {health.dailyBudget.used}/{health.dailyBudget.limit}
              </span>
            ) : null}
          </nav>
        </div>
      </header>

      <main id="main-content" className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-6 sm:py-8">
        {wakingServer ? (
          <div
            role="status"
            aria-live="polite"
            className="mb-5 rounded-[3px] border border-amber-500/40 bg-[#261A07] px-4 py-2.5 font-mono text-xs font-medium text-amber-200"
          >
            {WAKING_SERVER_MESSAGE}
          </div>
        ) : null}

        <div
          id="panel-scan"
          role="tabpanel"
          aria-labelledby="tab-scan"
          hidden={activeTab !== "scan"}
        >
          {activeTab === "scan" ? (
            <ScanView
              selectedAddress={scanAddress}
              study={study}
              studyLoading={studyLoading}
              studyError={studyError}
            />
          ) : null}
        </div>

        <div
          id="panel-feed"
          role="tabpanel"
          aria-labelledby="tab-feed"
          hidden={activeTab !== "feed"}
        >
          {activeTab === "feed" ? <FeedView onSelectAddress={handleInspectToken} /> : null}
        </div>

        <div
          id="panel-evidence"
          role="tabpanel"
          aria-labelledby="tab-evidence"
          hidden={activeTab !== "evidence"}
        >
          {activeTab === "evidence" ? (
            <EvidenceView
              study={study}
              loading={studyLoading}
              wakingServer={wakingServer}
              error={studyError}
              onRetry={() => loadStudy()}
            />
          ) : null}
        </div>
      </main>

      <footer className="border-t border-white/10 bg-[#090B0F]">
        <div className="mx-auto flex max-w-6xl flex-col gap-1.5 px-4 py-4 text-xs text-slate-400 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <p className="font-medium text-slate-300">
            Tailwatch risk scores are an empirical market-structure and on-chain fragility screen, not financial or investment advice.
          </p>
          <p className="font-mono text-slate-400">All API keys stay server-side.</p>
        </div>
      </footer>
    </div>
  );
}

export default App;
