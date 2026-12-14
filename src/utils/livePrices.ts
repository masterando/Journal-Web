import { MarketType } from '../types/journal';

export type LivePriceSource = 'Binance';

export interface LivePriceResult {
  price: number;
  source: LivePriceSource;
}

const REQUEST_TIMEOUT_MS = 3500;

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
  timeoutMs = REQUEST_TIMEOUT_MS
): Promise<T | null> {
  const controller = new AbortController();
  const timer = globalThis.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  } finally {
    globalThis.clearTimeout(timer);
  }
}

async function fetchBinanceFuturesMarkPrice(symbol: string): Promise<number | null> {
  const json = await fetchJsonWithTimeout<{ markPrice?: string }>(
    `https://fapi.binance.com/fapi/v1/premiumIndex?symbol=${encodeURIComponent(symbol)}`
  );
  return parsePositivePrice(json?.markPrice);
}

async function fetchBinanceSpotPrice(symbol: string): Promise<number | null> {
  const json = await fetchJsonWithTimeout<{ price?: string }>(
    `https://data-api.binance.vision/api/v3/ticker/price?symbol=${encodeURIComponent(symbol)}`
  );
  return parsePositivePrice(json?.price);
}

/**
 * Fetches live price exclusively from Binance:
 * - FUTURE: Binance Futures markPrice via /fapi/v1/premiumIndex
 * - SPOT: Binance Spot price via /api/v3/ticker/price
 */
export async function fetchLivePrice(
  pair: string,
  marketType?: MarketType
): Promise<LivePriceResult> {
  const { baseAsset, usdtSymbol } = normalizePair(pair);
  if (!baseAsset) {
    throw new Error(`${pair.trim().toUpperCase() || 'Symbol'} not found on Binance`);
  }

  const price =
    marketType === 'SPOT'
      ? await fetchBinanceSpotPrice(usdtSymbol)
      : await fetchBinanceFuturesMarkPrice(usdtSymbol);

  if (price === null) {
    throw new Error(`${usdtSymbol} not found on Binance`);
  }

  return { price, source: 'Binance' };
}
