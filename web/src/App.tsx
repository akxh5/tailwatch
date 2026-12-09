import { ChartLineUp, ListBullets, MagnifyingGlass, Moon, Sun } from "@phosphor-icons/react";
import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from "react";
import { EvidenceView } from "./components/EvidenceView";
import { FeedView } from "./components/FeedView";
import { ScanView } from "./components/ScanView";
import {
  ApiClientError,
  fetchHealth,
  fetchStudyEvidence,
  fetchTokenFeed,
  isValidSolanaAddress,
  WAKING_SERVER_MESSAGE,
} from "./lib/api";
import { persistTheme, resolveInitialTheme, type ThemeMode } from "./lib/theme";
import type { FeedResponse, HealthResponse, StudyResponse } from "./types";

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
  const [theme, setTheme] = useState<ThemeMode>(resolveInitialTheme);
  const [activeTab, setActiveTab] = useState<TabId>(readInitialTab);
  const [scanAddress, setScanAddress] = useState<string | null>(readInitialMint);
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [study, setStudy] = useState<StudyResponse | null>(null);
  const [studyLoading, setStudyLoading] = useState(true);
  const [studyError, setStudyError] = useState<{ code?: string; message: string } | null>(null);
  const [feed, setFeed] = useState<FeedResponse | null>(null);
  const [feedLoading, setFeedLoading] = useState(true);
  const [feedError, setFeedError] = useState<{ code?: string; message: string } | null>(null);
  const [wakingServer, setWakingServer] = useState(false);
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);

  useEffect(() => {
    persistTheme(theme);
  }, [theme]);

  const toggleTheme = () => {
    setTheme((prev) => (prev === "dark" ? "light" : "dark"));
  };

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

  const loadFeed = useCallback((signal?: AbortSignal) => {
    setFeedLoading(true);
    setFeedError(null);
    fetchTokenFeed({
      signal,
      onWakingChange: setWakingServer,
    })
      .then((data) => setFeed(data))
      .catch((err) => {
        if (err instanceof Error && err.name === "AbortError") return;
        if (err instanceof ApiClientError) {
          setFeedError({ code: err.code, message: err.message });
        } else {
          setFeedError({
            code: "NETWORK_ERROR",
            message: err instanceof Error ? err.message : "Failed to load feed.",
          });
        }
      })
      .finally(() => setFeedLoading(false));
  }, []);

  useEffect(() => {
    const studyController = new AbortController();
    const feedController = new AbortController();
    loadStudy(studyController.signal);
    loadFeed(feedController.signal);
    return () => {
      studyController.abort();
      feedController.abort();
    };
  }, [loadStudy, loadFeed]);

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
    <div className="relative flex min-h-[100dvh] flex-col text-[var(--tw-fg-base)]">
      <div className="watchtower-grid-backdrop" aria-hidden="true" />

      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-[3px] focus:bg-[var(--tw-accent)] focus:px-3 focus:py-2 focus:font-mono focus:text-xs focus:font-bold focus:text-[var(--tw-accent-fg)]"
      >
        Skip to content
      </a>

      <header
        className="sticky top-0 z-30 border-b border-[var(--tw-border-subtle)] backdrop-blur-md"
        style={{ backgroundColor: "var(--tw-bg-header)" }}
      >
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-2 px-3 sm:h-16 sm:gap-3 sm:px-6">
          <div className="flex min-w-0 items-center gap-2">
            <svg
              width="24"
              height="24"
              viewBox="0 0 64 64"
              fill="none"
              aria-hidden="true"
              className="h-6 w-6 shrink-0 sm:h-7 sm:w-7"
            >
              <rect
                width="64"
                height="64"
                rx="6"
                fill="var(--tw-bg-recessed)"
                stroke="var(--tw-border-strong)"
                strokeWidth="2"
              />
              <circle cx="32" cy="32" r="16" stroke="var(--tw-accent)" strokeWidth="3" />
              <path
                d="M32 10V20M32 44V54M10 32H20M44 32H54"
                stroke="var(--tw-accent)"
                strokeWidth="3"
              />
              <rect x="28" y="28" width="8" height="8" rx="1" fill="var(--tw-accent)" />
            </svg>
            <div className="min-w-0">
              <h1 className="text-sm font-bold tracking-tight text-[var(--tw-fg-base)] sm:text-base">
                Tailwatch
              </h1>
              <p className="hidden font-mono text-[11px] tracking-wide text-[var(--tw-fg-muted)] sm:block">
                Solana Token Risk Screen
              </p>
            </div>
          </div>

          <nav aria-label="Primary views" className="flex shrink-0 items-center gap-1.5 sm:gap-3">
            <div
              role="tablist"
              aria-label="Tailwatch views"
              className="inline-flex rounded-[3px] border border-[var(--tw-border-subtle)] bg-[var(--tw-bg-recessed)] p-0.5"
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
                    className={`inline-flex items-center gap-1 whitespace-nowrap rounded-[2px] px-2 py-1 font-mono text-[11px] font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--tw-accent)] sm:gap-1.5 sm:px-3 sm:py-1.5 sm:text-xs ${
                      selected
                        ? "bg-[var(--tw-accent)] text-[var(--tw-accent-fg)]"
                        : "text-[var(--tw-fg-secondary)] hover:bg-[var(--tw-bg-hover)] hover:text-[var(--tw-fg-base)]"
                    }`}
                  >
                    <Icon size={13} weight="bold" aria-hidden="true" className="hidden xs:inline sm:inline" />
                    <span>{label}</span>
                  </button>
                );
              })}
            </div>

            {!import.meta.env.PROD &&
            health?.dailyBudget?.limit !== null &&
            health?.dailyBudget ? (
              <span
                className="hidden rounded-[2px] border border-[var(--tw-border-subtle)] bg-[var(--tw-bg-recessed)] px-2.5 py-1 font-mono tabular-nums text-xs text-[var(--tw-fg-muted)] lg:inline-flex"
                title="Daily server CoinGecko API call budget"
              >
                Budget {health.dailyBudget.used}/{health.dailyBudget.limit}
              </span>
            ) : null}

            <button
              type="button"
              onClick={toggleTheme}
              aria-label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
              title={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[3px] border border-[var(--tw-border-subtle)] bg-[var(--tw-bg-recessed)] text-[var(--tw-fg-secondary)] transition-colors hover:border-[var(--tw-accent)] hover:text-[var(--tw-accent-text)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--tw-accent)] active:scale-[0.96]"
            >
              {theme === "dark" ? (
                <Sun size={16} weight="bold" aria-hidden="true" />
              ) : (
                <Moon size={16} weight="bold" aria-hidden="true" />
              )}
            </button>
          </nav>
        </div>
      </header>

      <main
        id="main-content"
        className="relative z-10 mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-6 sm:py-8"
      >
        {wakingServer ? (
          <div
            role="status"
            aria-live="polite"
            className="mb-5 rounded-[3px] border border-[var(--tw-risk-moderate-border)] bg-[var(--tw-risk-moderate-bg)] px-4 py-2.5 font-mono text-xs font-medium text-[var(--tw-risk-moderate-text)]"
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
              theme={theme}
              deepScanEnabled={health?.deepScanEnabled}
              study={study}
              studyLoading={studyLoading}
              feed={feed}
              feedLoading={feedLoading}
              feedError={feedError}
              wakingServer={wakingServer}
              onOpenEvidence={() => selectTab("evidence")}
              onOpenFeed={() => selectTab("feed")}
            />
          ) : null}
        </div>

        <div
          id="panel-feed"
          role="tabpanel"
          aria-labelledby="tab-feed"
          hidden={activeTab !== "feed"}
        >
          {activeTab === "feed" ? (
            <FeedView
              feed={feed}
              loading={feedLoading}
              wakingServer={wakingServer}
              error={feedError}
              onRefresh={() => loadFeed()}
              onSelectAddress={handleInspectToken}
            />
          ) : null}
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

      <footer className="relative z-10 border-t border-[var(--tw-border-subtle)] bg-[var(--tw-bg-base)]">
        <div className="mx-auto flex max-w-6xl flex-col gap-1.5 px-4 py-4 text-xs text-[var(--tw-fg-muted)] sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <p className="font-medium text-[var(--tw-fg-secondary)]">
            Tailwatch risk scores are an empirical market-structure and on-chain fragility screen, not financial or investment advice.
          </p>
          <p className="font-mono text-xs text-[var(--tw-fg-muted)]">
            <a
              href="https://www.coingecko.com/en/api"
              target="_blank"
              rel="noopener noreferrer"
              className="hover:text-[var(--tw-accent-text)] underline underline-offset-2"
            >
              Data powered by CoinGecko
            </a>
          </p>
        </div>
      </footer>
    </div>
  );
}

export default App;
