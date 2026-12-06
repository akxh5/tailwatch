export interface Breakpoint {
  value: number;
  score: number;
}

export interface ScoringConfig {
  /** Market signal weights (must sum to 1.0); skipped signals are renormalized */
  weights: {
    liquidityDepth: number;
    liquidityToFdv: number;
    volumeToLiquidity24h: number;
    poolConcentration: number;
    volatility: number;
    tokenAge: number;
    shortHorizonActivity: number;
    topHolderConcentration: number;
  };

  /** Overall 0-100 risk band cutoffs (inclusive lower bound of each level) */
  riskLevels: {
    criticalMin: number;
    highMin: number;
    moderateMin: number;
  };

  /** 1. Liquidity depth: total liquidity in USD (reads risky under ~$50k) */
  liquidityDepth: {
    missingScore: number;
    breakpoints: Breakpoint[];
  };

  /** 2. Liquidity vs FDV: totalLiquidityUsd / fdvUsd ratio */
  liquidityToFdv: {
    missingScore: number;
    breakpoints: Breakpoint[];
  };

  /** 3. 24h Volume / Liquidity: volume24hUsd / totalLiquidityUsd scaled by liquidity thinness */
  volumeToLiquidity24h: {
    missingScore: number;
    breakpoints: Breakpoint[];
    liquidityMultiplierBreakpoints: Breakpoint[];
    fallbackLiquidityMultiplier: number;
    lowActivityThreshold: number;
    highActivityThreshold: number;
  };

  /** 4. Pool concentration: topPoolLiquidityShare in [0, 1] */
  poolConcentration: {
    missingScore: number;
    breakpoints: Breakpoint[];
  };

  /** 5. Volatility: 7d max intraday range ((high-low)/low * 100) amplified by thin liquidity */
  volatility: {
    missingScore: number;
    rangeBreakpoints: Breakpoint[];
    liquidityMultiplierBreakpoints: Breakpoint[];
    fallbackLiquidityMultiplier: number;
  };

  /** 6. Token age: derived from oldest pool creation date (days), with 7d candle count fallback */
  tokenAge: {
    missingScore: number;
    ageDaysBreakpoints: Breakpoint[];
    candleFallbackBreakpoints: Breakpoint[];
  };

  /** 7. Short-horizon activity: m5/h1 price moves, unique traders, h1 volume, buy/sell imbalance */
  shortHorizonActivity: {
    missingScore: number;
    h1PriceMoveBreakpoints: Breakpoint[];
    m5PriceMoveBreakpoints: Breakpoint[];
    lowUniqueTradersThreshold: number;
    highVolumeH1UsdThreshold: number;
    lowTraderChurnPenalty: number;
    oneSidedImbalanceRatio: number;
    imbalanceMinTxns: number;
    imbalancePenalty: number;
  };

  /** 8. Top-holder concentration via getTokenLargestAccounts excluding LP/curve accounts */
  topHolderConcentration: {
    skipWhenMissing: boolean;
    missingScore: number;
    top10ShareBreakpoints: Breakpoint[];
    top1ShareBreakpoints: Breakpoint[];
    top10WeightInSignal: number;
    top1WeightInSignal: number;
  };

  /** Additive on-chain controls bump (up to +maxBump added to marketScore, total capped at 100) */
  onChainControls: {
    maxBump: number;
    missingBump: number;
    mintAuthorityPenalty: number;
    freezeAuthorityPenalty: number;
    transferFeeNonZeroPenalty: number;
    transferFeeZeroPenalty: number;
    unverifiedTransferHookPenalty: number;
    epicSeverityPenalties: Record<string, number>;
    extensionPenalties: Record<string, number>;
  };

  /** Established token definition (age >= 7d & liquidity > $5M) & discounts */
  established: {
    minAgeDays: number;
    minLiquidityUsd: number;
    controlsDiscountRate: number;
    marketDiscountRate: number;
  };

  /** Stablecoin detection: skips volume/liquidity scoring for verified stablecoins */
  stablecoins: {
    addresses: string[];
    symbols: string[];
    minPriceUsd: number;
    maxPriceUsd: number;
  };

  /** Outcome classification windows and failure thresholds (young vs mid-age tokens) */
  outcomeRules: {
    windowsHours: {
      w24h: number;
      w72h: number;
      w7d: number;
    };
    midAgeMinDays: number;
    shortTerm: {
      priceDropCollapsePercent: number;
      liquidityDropCollapsePercent: number;
      deadMinElapsedHours: number;
      deadMaxH1Txns: number;
      deadMaxH1VolumeUsd: number;
    };
    midAge: {
      priceDropCollapsePercent: number;
      liquidityDropCollapsePercent: number;
      deadMinElapsedHours: number;
      deadMax24hVolumeUsd: number;
    };
  };
}

export const SCORING_CONFIG: ScoringConfig = {
  weights: {
    liquidityDepth: 0.20,
    liquidityToFdv: 0.15,
    volumeToLiquidity24h: 0.15,
    poolConcentration: 0.10,
    volatility: 0.10,
    tokenAge: 0.10,
    shortHorizonActivity: 0.10,
    topHolderConcentration: 0.10,
  },

  riskLevels: {
    criticalMin: 75,
    highMin: 50,
    moderateMin: 25,
  },

  liquidityDepth: {
    missingScore: 80,
    breakpoints: [
      { value: 1_000, score: 100 },
      { value: 10_000, score: 85 },
      { value: 50_000, score: 50 },
      { value: 150_000, score: 20 },
      { value: 500_000, score: 0 },
    ],
  },

  liquidityToFdv: {
    missingScore: 65,
    breakpoints: [
      { value: 0.002, score: 100 },
      { value: 0.01, score: 80 },
      { value: 0.05, score: 45 },
      { value: 0.1, score: 20 },
      { value: 0.2, score: 0 },
    ],
  },

  volumeToLiquidity24h: {
    missingScore: 70,
    lowActivityThreshold: 0.1,
    highActivityThreshold: 5.0,
    breakpoints: [
      { value: 0.01, score: 90 },
      { value: 0.05, score: 60 },
      { value: 0.2, score: 15 },
      { value: 0.5, score: 0 },
      { value: 3.0, score: 10 },
      { value: 5.0, score: 35 },
      { value: 15.0, score: 75 },
      { value: 50.0, score: 100 },
    ],
    liquidityMultiplierBreakpoints: [
      { value: 10_000, score: 1.25 },
      { value: 50_000, score: 1.1 },
      { value: 500_000, score: 0.8 },
      { value: 5_000_000, score: 0.45 },
    ],
    fallbackLiquidityMultiplier: 1.1,
  },

  poolConcentration: {
    missingScore: 90,
    breakpoints: [
      { value: 0.4, score: 0 },
      { value: 0.6, score: 25 },
      { value: 0.8, score: 60 },
      { value: 0.95, score: 85 },
      { value: 0.99, score: 100 },
    ],
  },

  volatility: {
    missingScore: 65,
    rangeBreakpoints: [
      { value: 10, score: 0 },
      { value: 25, score: 25 },
      { value: 50, score: 50 },
      { value: 150, score: 85 },
      { value: 300, score: 100 },
    ],
    liquidityMultiplierBreakpoints: [
      { value: 10_000, score: 1.25 },
      { value: 50_000, score: 1.1 },
      { value: 250_000, score: 0.85 },
      { value: 500_000, score: 0.65 },
    ],
    fallbackLiquidityMultiplier: 1.15,
  },

  tokenAge: {
    missingScore: 70,
    ageDaysBreakpoints: [
      { value: 0, score: 100 },
      { value: 0.5, score: 92 },
      { value: 1, score: 85 },
      { value: 3, score: 55 },
      { value: 7, score: 15 },
      { value: 30, score: 0 },
    ],
    candleFallbackBreakpoints: [
      { value: 0, score: 100 },
      { value: 1, score: 95 },
      { value: 2, score: 85 },
      { value: 4, score: 60 },
      { value: 6, score: 30 },
      { value: 7, score: 0 },
    ],
  },

  shortHorizonActivity: {
    missingScore: 50,
    h1PriceMoveBreakpoints: [
      { value: 5, score: 0 },
      { value: 15, score: 25 },
      { value: 35, score: 65 },
      { value: 75, score: 100 },
    ],
    m5PriceMoveBreakpoints: [
      { value: 2, score: 0 },
      { value: 10, score: 35 },
      { value: 25, score: 80 },
      { value: 50, score: 100 },
    ],
    lowUniqueTradersThreshold: 5,
    highVolumeH1UsdThreshold: 10_000,
    lowTraderChurnPenalty: 35,
    oneSidedImbalanceRatio: 0.85,
    imbalanceMinTxns: 10,
    imbalancePenalty: 25,
  },

  topHolderConcentration: {
    skipWhenMissing: true,
    missingScore: 50,
    top10ShareBreakpoints: [
      { value: 0.1, score: 0 },
      { value: 0.25, score: 30 },
      { value: 0.45, score: 70 },
      { value: 0.7, score: 100 },
    ],
    top1ShareBreakpoints: [
      { value: 0.03, score: 0 },
      { value: 0.08, score: 35 },
      { value: 0.2, score: 80 },
      { value: 0.35, score: 100 },
    ],
    top10WeightInSignal: 0.65,
    top1WeightInSignal: 0.35,
  },

  onChainControls: {
    maxBump: 30,
    missingBump: 0,
    mintAuthorityPenalty: 12,
    freezeAuthorityPenalty: 12,
    transferFeeNonZeroPenalty: 8,
    transferFeeZeroPenalty: 2,
    unverifiedTransferHookPenalty: 12,
    epicSeverityPenalties: {
      CRITICAL: 15,
      HIGH: 10,
      MAJOR: 6,
      MEDIUM: 6,
      WARNING: 3,
      LOW: 1,
    },
    extensionPenalties: {
      permanentDelegate: 15,
      transferHook: 10,
      nonTransferable: 10,
      defaultAccountState: 8,
      mintCloseAuthority: 4,
      confidentialTransferMint: 2,
      confidentialTransferFeeConfig: 2,
    },
  },

  established: {
    minAgeDays: 7,
    minLiquidityUsd: 5_000_000,
    controlsDiscountRate: 0.75,
    marketDiscountRate: 0.55,
  },

  stablecoins: {
    addresses: [
      "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", // USDC
      "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB", // USDT
      "2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo", // PYUSD
      "USDSwr9ApdHk5bvJKMjzff41FfuX8bSxdKcR81vTwcA", // USDS
      "2u1tszSeqZ3qBWF3uNGPFc8TzMk2tdiwknnRMWGWjGWH", // USDG
      "HzwqbKZw8HxMN6bF2yFZNrht3c2iXXzpKcFu7uBEDKtr", // EURC
      "EjmyN6qEC1Tf1JxiG1ae7UTJhUxSwk1TCWNWqxWV4J6o", // DAI (Wormhole)
    ],
    symbols: ["USDC", "USDT", "PYUSD", "DAI", "FDUSD", "TUSD", "USDS", "USDG", "USDE", "EURC", "BUSD"],
    minPriceUsd: 0.9,
    maxPriceUsd: 1.15,
  },

  outcomeRules: {
    windowsHours: {
      w24h: 24,
      w72h: 72,
      w7d: 168,
    },
    midAgeMinDays: 1,
    shortTerm: {
      priceDropCollapsePercent: -80,
      liquidityDropCollapsePercent: -80,
      deadMinElapsedHours: 1,
      deadMaxH1Txns: 1,
      deadMaxH1VolumeUsd: 10,
    },
    midAge: {
      priceDropCollapsePercent: -70,
      liquidityDropCollapsePercent: -50,
      deadMinElapsedHours: 1,
      deadMax24hVolumeUsd: 100,
    },
  },
};
