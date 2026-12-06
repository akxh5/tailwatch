export interface TokenAttributes {
  address: string;
  name?: string;
  symbol?: string;
  decimals?: number;
  price_usd?: string | null;
  fdv_usd?: string | null;
  market_cap_usd?: string | null;
  total_reserve_in_usd?: string | null;
  volume_usd?: {
    h24?: string | null;
    [key: string]: string | null | undefined;
  };
}

export interface TokenResource {
  id: string;
  type: string;
  attributes: TokenAttributes;
  relationships?: {
    top_pools?: {
      data: Array<{ id: string; type: string }>;
    };
  };
}

export interface TokenResponse {
  data: TokenResource;
}

export interface PoolTransactionWindow {
  buys?: number | null;
  sells?: number | null;
  buyers?: number | null;
  sellers?: number | null;
  unique_traders?: number | null;
}

export interface PoolAttributes {
  address: string;
  name?: string;
  pool_created_at?: string | null;
  reserve_in_usd?: string | null;
  base_token_price_usd?: string | null;
  quote_token_price_usd?: string | null;
  fdv_usd?: string | null;
  market_cap_usd?: string | null;
  price_change_percentage?: {
    m5?: string | null;
    m15?: string | null;
    m30?: string | null;
    h1?: string | null;
    h6?: string | null;
    h24?: string | null;
    [key: string]: string | null | undefined;
  };
  transactions?: {
    m5?: PoolTransactionWindow;
    m15?: PoolTransactionWindow;
    m30?: PoolTransactionWindow;
    h1?: PoolTransactionWindow;
    h6?: PoolTransactionWindow;
    h24?: PoolTransactionWindow;
    [key: string]: PoolTransactionWindow | undefined;
  };
  volume_usd?: {
    m5?: string | null;
    m15?: string | null;
    m30?: string | null;
    h1?: string | null;
    h6?: string | null;
    h24?: string | null;
    [key: string]: string | null | undefined;
  };
  h24_volume_usd?: string | null;
}

export interface PoolResource {
  id: string;
  type: string;
  attributes: PoolAttributes;
  relationships?: {
    base_token?: { data?: { id: string; type: string } };
    quote_token?: { data?: { id: string; type: string } };
    dex?: { data?: { id: string; type: string } };
  };
}

export interface PoolsResponse {
  data: PoolResource[];
  links?: {
    first?: string | null;
    prev?: string | null;
    next?: string | null;
  };
}

export interface PaginatedPoolsResult {
  pools: PoolResource[];
  truncated: boolean;
}

/** [timestampSeconds, open, high, low, close, volume] */
export type OhlcvCandle = [number, number, number, number, number, number];

export interface OhlcvResponse {
  data: {
    id: string;
    type: string;
    attributes: {
      ohlcv_list: OhlcvCandle[];
    };
  };
  meta?: {
    base?: {
      address?: string;
      name?: string;
      symbol?: string;
    };
    quote?: {
      address?: string;
      name?: string;
      symbol?: string;
    };
  };
}

export interface LargestDayMove {
  date: string;
  timestamp: number;
  percentChange: number;
  absPercentChange: number;
  open: number;
  close: number;
}

export interface LargestIntradayRange {
  date: string;
  timestamp: number;
  rangeRatio: number;
  rangePercent: number;
  high: number;
  low: number;
}

export interface ShortHorizonWindowStats {
  buys: number | null;
  sells: number | null;
  buyers: number | null;
  sellers: number | null;
  uniqueTraders: number | null;
}

export interface ShortHorizonMetrics {
  priceChangeM5Pct: number | null;
  priceChangeH1Pct: number | null;
  volumeH1Usd: number | null;
  txnsM5: ShortHorizonWindowStats;
  txnsH1: ShortHorizonWindowStats;
}

export interface TokenAnalysisOutput {
  tokenAddress: string;
  symbol: string | null;
  name: string | null;
  priceUsd: number | null;
  fdvUsd: number | null;
  totalLiquidityUsd: number | null;
  volume24hUsd: number | null;
  numberOfPools: number;
  poolsTruncated: boolean;
  oldestPoolCreatedAt: string | null;
  tokenAgeDays: number | null;
  topPool: {
    address: string;
    name: string | null;
    liquidityUsd: number | null;
  } | null;
  topPoolLiquidityShare: number | null;
  topPoolLiquiditySharePercent: number | null;
  largestSingleDayPriceMove7d: LargestDayMove | null;
  largestIntradayRange7d: LargestIntradayRange | null;
  dailyCandleCount7d?: number | null;
  shortHorizon?: ShortHorizonMetrics | null;
  poolAddresses?: string[];
  poolReservesUsd?: Record<string, number | null>;
}
