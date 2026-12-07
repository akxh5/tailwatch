import { ChartLineUp, ListBullets, MagnifyingGlass, ShieldCheck } from "@phosphor-icons/react";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { EvidenceView } from "./components/EvidenceView";
import { FeedView } from "./components/FeedView";
import { ScanView } from "./components/ScanView";
import { fetchHealth } from "./lib/api";
import type { HealthResponse } from "./types";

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

export function App() {
  const [activeTab, setActiveTab] = useState<TabId>(readInitialTab);
  const [scanAddress, setScanAddress] = useState<string | null>(null);
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const selectTab = (tab: TabId) => {
    setActiveTab(tab);
    window.history.replaceState(null, "", `#${tab}`);
  };

  useEffect(() => {
    const controller = new AbortController();
    fetchHealth(controller.signal)
      .then((res) => setHealth(res))
      .catch(() => setHealth(null));
    return () => controller.abort();
  }, [activeTab]);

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
    <div className="flex min-h-[100dvh] flex-col bg-[#f6f6f4] text-[#141413]">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-teal-700 focus:px-3 focus:py-2 focus:text-sm focus:font-semibold focus:text-white"
      >
        Skip to content
      </a>

      <header className="border-b border-stone-200 bg-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-2.5">
            <ShieldCheck size={22} weight="bold" aria-hidden="true" className="text-teal-700" />
            <div>
              <h1 className="text-base font-bold tracking-tight text-stone-900">Tailwatch</h1>
              <p className="text-xs text-stone-500">Solana Token Fragility Screen</p>
            </div>
          </div>

          <nav aria-label="Primary views" className="flex items-center gap-3">
            <div
              role="tablist"
              aria-label="Tailwatch views"
              className="inline-flex rounded-md border border-stone-200 bg-stone-100 p-0.5"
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
                    className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded px-3 py-1.5 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 ${
                      selected
                        ? "bg-white text-stone-900 shadow-xs"
                        : "text-stone-600 hover:text-stone-900"
                    }`}
                  >
                    <Icon size={15} weight={selected ? "bold" : "regular"} aria-hidden="true" />
                    <span>{label}</span>
                  </button>
                );
              })}
            </div>

            {health?.dailyBudget?.limit !== null && health?.dailyBudget ? (
              <span
                className="hidden rounded-full border border-stone-200 bg-stone-50 px-2.5 py-1 font-mono tabular-nums text-xs text-stone-600 lg:inline-flex"
                title="Daily server CoinGecko API call budget"
              >
                Budget {health.dailyBudget.used}/{health.dailyBudget.limit}
              </span>
            ) : null}
          </nav>
        </div>
      </header>

      <main id="main-content" className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-6">
        <div
          id="panel-scan"
          role="tabpanel"
          aria-labelledby="tab-scan"
          hidden={activeTab !== "scan"}
        >
          {activeTab === "scan" ? <ScanView selectedAddress={scanAddress} /> : null}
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
          {activeTab === "evidence" ? <EvidenceView /> : null}
        </div>
      </main>

      <footer className="border-t border-stone-200 bg-white">
        <div className="mx-auto flex max-w-6xl flex-col gap-1 px-4 py-4 text-xs text-stone-600 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <p className="font-medium text-stone-700">
            Tailwatch risk scores are an empirical market-structure and on-chain fragility screen, not financial or investment advice.
          </p>
          <p className="font-mono text-stone-500">
            All API keys stay server-side.
          </p>
        </div>
      </footer>
    </div>
  );
}

export default App;
