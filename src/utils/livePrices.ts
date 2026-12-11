import { MarketType } from '../types/journal';

export type LivePriceSource =
  | 'Binance'
  | 'Bybit'
  | 'MEXC'
  | 'OKX'
  | 'Hyperliquid'
  | 'Coinbase'
  | 'DexScreener';

export interface LivePriceResult {
  price: number;
  source: LivePriceSource;
}

const REQUEST_TIMEOUT_MS = 3500;
const HYPERLIQUID_CACHE_TTL_MS = 5000;

let hyperliquidMidsCache: {
  mids: Record<string, string>;
  fetchedAt: number;
} | null = null;

let hyperliquidInFlight: Promise<Record<string, string> | null> | null = null;

/**
 * Normalizes trading pair inputs like "BTCUSDT.P", "BTC/USDT", "BTC-USDT", "BTCUSDT", "HYPE", "1000PEPEUSDT.P"
 * into a clean baseAsset ("BTC", "HYPE", "1000PEPE") and Binance-style usdtSymbol ("BTCUSDT", "HYPEUSDT", "1000PEPEUSDT").
 */
export function normalizePair(pair: string): { baseAsset: string; usdtSymbol: string } {
  let s = pair.trim().toUpperCase();
  s = s.replace(/\.P$/i, '');
  s = s.replace(/[/\-_]?PERP$/i, '');
  s = s.replace(/[/\-_]?USDT$/i, '');
  s = s.replace(/[/\-_]?USDC$/i, '');
  s = s.replace(/[/\-_]USD$/i, '');
  const baseAsset = s.replace(/[^A-Z0-9]/g, '');
  return {
    baseAsset,
    usdtSymbol: `${baseAsset}USDT`,
  };
}

function parsePositivePrice(val: unknown): number | null {
  const num = Number(val);
  return Number.isFinite(num) && num > 0 ? num : null;
}

async function fetchJsonWithTimeout<T = unknown>(
  url: string,
  init?: RequestInit,
  timeoutMs = REQUEST_TIMEOUT_MS
): Promise<T | null> {
  const controller = new AbortController();
  const timer = globalThis.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...init, signal: controller.signal });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  } finally {
    globalThis.clearTimeout(timer);
  }
}

// 1. Binance
async function fetchBinanceFuturesPrice(symbol: string): Promise<number | null> {
  const json = await fetchJsonWithTimeout<{ price?: string }>(
    `https://fapi.binance.com/fapi/v1/ticker/price?symbol=${encodeURIComponent(symbol)}`
  );
  return parsePositivePrice(json?.price);
}

async function fetchBinanceSpotPrice(symbol: string): Promise<number | null> {
  const json = await fetchJsonWithTimeout<{ price?: string }>(
    `https://data-api.binance.vision/api/v3/ticker/price?symbol=${encodeURIComponent(symbol)}`
  );
  return parsePositivePrice(json?.price);
}

async function fetchBinancePrice(
  usdtSymbol: string,
  isSpot: boolean
): Promise<number | null> {
  const fetchers = isSpot
    ? [fetchBinanceSpotPrice, fetchBinanceFuturesPrice]
    : [fetchBinanceFuturesPrice, fetchBinanceSpotPrice];

  for (const fn of fetchers) {
    const direct = await fn(usdtSymbol);
    if (direct !== null) return direct;
  }

  if (usdtSymbol.startsWith('1000') && usdtSymbol.length > 8) {
    const strippedSymbol = usdtSymbol.slice(4); // e.g., 1000PEPEUSDT -> PEPEUSDT
    for (const fn of fetchers) {
      const stripped = await fn(strippedSymbol);
      if (stripped !== null) return stripped * 1000;
    }
  }

  return null;
}

// 2. Bybit
async function fetchBybitCategoryPrice(
  category: 'linear' | 'spot',
  symbol: string
): Promise<number | null> {
  const json = await fetchJsonWithTimeout<{
    retCode?: number;
    result?: { list?: Array<{ lastPrice?: string }> };
  }>(
    `https://api.bybit.com/v5/market/tickers?category=${category}&symbol=${encodeURIComponent(
      symbol
    )}`
  );
  return parsePositivePrice(json?.result?.list?.[0]?.lastPrice);
}

async function fetchBybitPrice(
  usdtSymbol: string,
  isSpot: boolean
): Promise<number | null> {
  const categories: Array<'linear' | 'spot'> = isSpot
    ? ['spot', 'linear']
    : ['linear', 'spot'];

  for (const category of categories) {
    const direct = await fetchBybitCategoryPrice(category, usdtSymbol);
    if (direct !== null) return direct;
  }

  if (usdtSymbol.startsWith('1000') && usdtSymbol.length > 8) {
    const strippedSymbol = usdtSymbol.slice(4);
    for (const category of categories) {
      const stripped = await fetchBybitCategoryPrice(category, strippedSymbol);
      if (stripped !== null) return stripped * 1000;
    }
  }

  return null;
}

// 3. MEXC
async function fetchMexcContractPrice(baseAsset: string): Promise<number | null> {
  const json = await fetchJsonWithTimeout<{
    data?: { lastPrice?: number | string } | Array<{ lastPrice?: number | string }>;
  }>(
    `https://contract.mexc.com/api/v1/contract/ticker?symbol=${encodeURIComponent(
      baseAsset
    )}_USDT`
  );
  const item = Array.isArray(json?.data) ? json.data[0] : json?.data;
  return parsePositivePrice(item?.lastPrice);
}

async function fetchMexcSpotPrice(usdtSymbol: string): Promise<number | null> {
  const json = await fetchJsonWithTimeout<{ price?: string }>(
    `https://api.mexc.com/api/v3/ticker/price?symbol=${encodeURIComponent(usdtSymbol)}`
  );
  return parsePositivePrice(json?.price);
}

async function fetchMexcPrice(
  baseAsset: string,
  usdtSymbol: string,
  isSpot: boolean
): Promise<number | null> {
  if (isSpot) {
    const spot = await fetchMexcSpotPrice(usdtSymbol);
    if (spot !== null) return spot;
    const contract = await fetchMexcContractPrice(baseAsset);
    if (contract !== null) return contract;
  } else {
    const contract = await fetchMexcContractPrice(baseAsset);
    if (contract !== null) return contract;
    const spot = await fetchMexcSpotPrice(usdtSymbol);
    if (spot !== null) return spot;
  }
  return null;
}

// 4. OKX
async function fetchOkxInstPrice(instId: string): Promise<number | null> {
  const json = await fetchJsonWithTimeout<{
    data?: Array<{ last?: string }>;
  }>(`https://www.okx.com/api/v5/market/ticker?instId=${encodeURIComponent(instId)}`);
  return parsePositivePrice(json?.data?.[0]?.last);
}

async function fetchOkxPrice(
  baseAsset: string,
  isSpot: boolean
): Promise<number | null> {
  const instIds = isSpot
    ? [`${baseAsset}-USDT`, `${baseAsset}-USDT-SWAP`]
    : [`${baseAsset}-USDT-SWAP`, `${baseAsset}-USDT`];

  for (const instId of instIds) {
    const direct = await fetchOkxInstPrice(instId);
    if (direct !== null) return direct;
  }

  if (baseAsset.startsWith('1000') && baseAsset.length > 4) {
    const stripped = baseAsset.slice(4);
    const strippedInstIds = isSpot
      ? [`${stripped}-USDT`, `${stripped}-USDT-SWAP`]
      : [`${stripped}-USDT-SWAP`, `${stripped}-USDT`];
    for (const instId of strippedInstIds) {
      const price = await fetchOkxInstPrice(instId);
      if (price !== null) return price * 1000;
    }
  }

  return null;
}

// 5. Hyperliquid
async function getHyperliquidAllMids(): Promise<Record<string, string> | null> {
  const now = Date.now();
  if (hyperliquidMidsCache && now - hyperliquidMidsCache.fetchedAt < HYPERLIQUID_CACHE_TTL_MS) {
    return hyperliquidMidsCache.mids;
  }

  if (hyperliquidInFlight) {
    return hyperliquidInFlight;
  }

  hyperliquidInFlight = (async () => {
    try {
      const json = await fetchJsonWithTimeout<Record<string, string>>(
        'https://api.hyperliquid.xyz/info',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ type: 'allMids' }),
        }
      );
      if (json && typeof json === 'object' && !Array.isArray(json)) {
        hyperliquidMidsCache = { mids: json, fetchedAt: Date.now() };
        return json;
      }
      return null;
    } catch {
      return null;
    } finally {
      hyperliquidInFlight = null;
    }
  })();

  return hyperliquidInFlight;
}

async function fetchHyperliquidPrice(baseAsset: string): Promise<number | null> {
  const mids = await getHyperliquidAllMids();
  if (!mids) return null;

  const candidates: string[] = [baseAsset, `k${baseAsset}`];
  if (baseAsset.startsWith('1000') && baseAsset.length > 4) {
    candidates.push(`k${baseAsset.slice(4)}`);
  }

  for (const key of candidates) {
    const parsed = parsePositivePrice(mids[key]);
    if (parsed !== null) return parsed;
  }

  return null;
}

// 6a. Coinbase
async function fetchCoinbaseSpotAssetPrice(asset: string): Promise<number | null> {
  const json = await fetchJsonWithTimeout<{ data?: { amount?: string } }>(
    `https://api.coinbase.com/v2/prices/${encodeURIComponent(asset)}-USD/spot`
  );
  return parsePositivePrice(json?.data?.amount);
}

async function fetchCoinbasePrice(baseAsset: string): Promise<number | null> {
  const direct = await fetchCoinbaseSpotAssetPrice(baseAsset);
  if (direct !== null) return direct;

  if (baseAsset.startsWith('1000') && baseAsset.length > 4) {
    const stripped = await fetchCoinbaseSpotAssetPrice(baseAsset.slice(4));
    if (stripped !== null) return stripped * 1000;
  }

  return null;
}

// 6b. DexScreener
interface DexScreenerPair {
  baseToken?: { symbol?: string };
  priceUsd?: string;
  liquidity?: { usd?: number };
  volume?: { h24?: number };
}

async function fetchDexScreenerPrice(baseAsset: string): Promise<number | null> {
  const queryAsset =
    baseAsset.startsWith('1000') && baseAsset.length > 4 ? baseAsset.slice(4) : baseAsset;
  const multiplier = baseAsset.startsWith('1000') && baseAsset.length > 4 ? 1000 : 1;

  const json = await fetchJsonWithTimeout<{ pairs?: DexScreenerPair[] }>(
    `https://api.dexscreener.com/latest/dex/search?q=${encodeURIComponent(queryAsset)}`
  );
  const pairs = json?.pairs;
  if (!Array.isArray(pairs) || pairs.length === 0) return null;

  const valid = pairs.filter((p) => parsePositivePrice(p?.priceUsd) !== null);
  if (valid.length === 0) return null;

  const exactMatches = valid.filter(
    (p) => p?.baseToken?.symbol?.trim().toUpperCase() === queryAsset
  );
  const pool = exactMatches.length > 0 ? exactMatches : valid;

  pool.sort(
    (a, b) =>
      (Number(b?.liquidity?.usd) || 0) - (Number(a?.liquidity?.usd) || 0) ||
      (Number(b?.volume?.h24) || 0) - (Number(a?.volume?.h24) || 0)
  );

  const bestPrice = parsePositivePrice(pool[0]?.priceUsd);
  return bestPrice !== null ? bestPrice * multiplier : null;
}

/**
 * Fetches live price across exchanges in priority order:
 * 1) Binance (Default: Futures first for FUTURE, Spot first for SPOT)
 * 2) Bybit
 * 3) MEXC
 * 4) OKX
 * 5) Hyperliquid
 * 6) Coinbase & DexScreener fallbacks
 */
export async function fetchLivePrice(
  pair: string,
  marketType?: MarketType
): Promise<LivePriceResult | null> {
  const { baseAsset, usdtSymbol } = normalizePair(pair);
  if (!baseAsset) return null;

  const isSpot = marketType === 'SPOT';

  const binancePrice = await fetchBinancePrice(usdtSymbol, isSpot);
  if (binancePrice !== null) return { price: binancePrice, source: 'Binance' };

  const bybitPrice = await fetchBybitPrice(usdtSymbol, isSpot);
  if (bybitPrice !== null) return { price: bybitPrice, source: 'Bybit' };

  const mexcPrice = await fetchMexcPrice(baseAsset, usdtSymbol, isSpot);
  if (mexcPrice !== null) return { price: mexcPrice, source: 'MEXC' };

  const okxPrice = await fetchOkxPrice(baseAsset, isSpot);
  if (okxPrice !== null) return { price: okxPrice, source: 'OKX' };

  const hyperliquidPrice = await fetchHyperliquidPrice(baseAsset);
  if (hyperliquidPrice !== null) return { price: hyperliquidPrice, source: 'Hyperliquid' };

  const coinbasePrice = await fetchCoinbasePrice(baseAsset);
  if (coinbasePrice !== null) return { price: coinbasePrice, source: 'Coinbase' };

  const dexPrice = await fetchDexScreenerPrice(baseAsset);
  if (dexPrice !== null) return { price: dexPrice, source: 'DexScreener' };

  return null;
}
