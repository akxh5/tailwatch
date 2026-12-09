export type RiskLevel = "LOW" | "MODERATE" | "HIGH" | "CRITICAL";

export interface SignalSubscore {
  key: string;
  label: string;
  weight: number;
  effectiveWeight: number;
  subscore: number | null;
  weightedContribution: number;
  skipped: boolean;
  reason: string;
  reasons?: string[];
}

export interface AgeBaseline {
  ageBucket: string;
  failureRatePercent: number | null;
  failed: number;
  surviving: number;
  effectiveSampleSize: number;
  lowSampleWarning: boolean;
}

export interface EpicFindingLocation {
  file: string;
  line: number;
  column: number;
}

export interface EpicFinding {
  ruleId: string;
  ruleName: string | null;
  severity: string;
  message: string;
  location: EpicFindingLocation;
  witnessPaths: string[][];
}

export interface DeepScanResult {
  mintAddress: string;
  status: string;
  message: string;
  programId: string | null;
  programFramework?: "anchor" | "non-anchor" | null;
  scannedDefaultBranch?: boolean;
  verification: {
    programId: string;
    isVerified: boolean;
    message: string;
    repoUrl: string | null;
    commit: string | null;
    lastVerifiedAt: string | null;
  } | null;
  anchorPrograms: string[];
  nonAnchorPrograms?: string[];
  findings: EpicFinding[];
  findingsBySeverity: Record<string, number>;
  controlFlags: string[];
}

export interface ScoreResponse {
  scoringVersion?: string;
  liquidityNote?: string;
  liquidityDisplay?: string;
  liquidityToFdvDisplay?: string;
  tokenAddress: string;
  symbol: string | null;
  name: string | null;
  isStablecoin: boolean;
  isEstablished: boolean;
  riskScore: number;
  level: RiskLevel;
  riskLevel: RiskLevel;
  rawMarketScore: number;
  establishedMarketDiscountApplied: boolean;
  marketScore: number;
  controlsRawBump: number;
  trustDiscountApplied: boolean;
  controlsBump: number;
  controlFlags: string[];
  ageBaseline: AgeBaseline | null;
  signals: SignalSubscore[];
  subscores: SignalSubscore[];
  reasons: string[];
  deepScan?: DeepScanResult | null;
}

export interface FeedTokenItem {
  scoringVersion?: string;
  source: "new_pools" | "trending_pools" | "megafilter" | "network_pools";
  tokenAddress: string;
  symbol: string | null;
  name: string | null;
  priceUsd: number | null;
  fdvUsd: number | null;
  totalLiquidityUsd: number | null;
  liquidityDisplay?: string;
  liquidityNote?: string;
  volume24hUsd: number | null;
  tokenAgeDays: number | null;
  riskScore: number;
  level: RiskLevel;
  riskLevel: RiskLevel;
  controlFlags: string[];
  ageBaseline: AgeBaseline | null;
  primaryDrivers: string[];
}

export interface FeedResponse {
  updatedAt: string;
  nextRefreshAt: string;
  refreshIntervalSeconds: number;
  count: number;
  cached: boolean;
  stale: boolean;
  refreshStats?: {
    apiCalls: number;
    cacheHits: number;
  };
  tokens: FeedTokenItem[];
}

export interface AgeCohortBaseline {
  ageBucket: string;
  effectiveSampleSize: number;
  collapsed: number;
  dead: number;
  failed: number;
  migrated: number;
  stable: number;
  surviving: number;
  failureRate: number | null;
  failureRatePercent: number | null;
  lowSampleWarning: boolean;
}

export interface BaselinesFile {
  generatedAt: string;
  snapshotsUsed: string[];
  comparisonsUsed: string[];
  effectiveSampleSize: number;
  totalFailed: number;
  totalSurviving: number;
  lowSampleWarning: boolean;
  buckets: AgeCohortBaseline[];
}

export interface DecileMetrics {
  decile: string;
  minScore: number;
  maxScore: number;
  count: number;
  collapsed: number;
  dead: number;
  failed: number;
  migrated: number;
  stable: number;
  collapseRate: number | null;
  collapseRatePercent: number | null;
  failedRate: number | null;
  failedRatePercent: number | null;
}

export interface CutoffMetrics {
  cutoff: number;
  predictedPositive: number;
  tp: number;
  fp: number;
  fn: number;
  tn: number;
  precision: number | null;
  precisionPercent: number | null;
  recall: number | null;
  recallPercent: number | null;
  f1: number | null;
}

export interface MetricsReport {
  snapshotFile: string;
  compareFile: string;
  target: "failed" | "collapsed";
  elapsedHours: number | null;
  totalInCompare: number;
  evaluatedCount: number;
  collapsedCount: number;
  deadCount: number;
  failedCount: number;
  migratedCount: number;
  stableCount: number;
  overallCollapseRatePercent: number | null;
  overallFailedRatePercent: number | null;
  deciles: DecileMetrics[];
  cutoffs: CutoffMetrics[];
}

export interface StudyResponse {
  generatedAt: string;
  baselines: BaselinesFile | null;
  latestMetrics: MetricsReport | null;
  latestComparisons: MetricsReport[];
}

export interface HealthResponse {
  status: string;
  service: string;
  timestamp: string;
  cacheTtlSeconds: number;
  requestTimeoutSeconds: number;
  deepScanEnabled?: boolean;
  dailyBudget?: {
    date: string;
    used: number;
    limit: number | null;
    remaining: number | null;
    exhausted: boolean;
  };
  feed: {
    ready: boolean;
    count: number;
    updatedAt: string | null;
    refreshMode?: string;
    refreshIntervalSeconds: number;
  };
}
