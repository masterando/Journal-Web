import { MarketType } from '../types/journal';

export type LivePriceSource = 'Hyperliquid' | 'Binance' | 'Coinbase';

export interface LivePriceResult {
  price: number;
  source: LivePriceSource;
}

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
      const res = await fetch('https://api.hyperliquid.xyz/info', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: 'allMids' }),
      });
      if (!res.ok) return null;
      const json = await res.json();
      if (json && typeof json === 'object' && !Array.isArray(json)) {
        const mids = json as Record<string, string>;
        hyperliquidMidsCache = { mids, fetchedAt: Date.now() };
        return mids;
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

async function fetchBinanceSymbolPrice(symbol: string): Promise<number | null> {
  try {
    const res = await fetch(
      `https://data-api.binance.vision/api/v3/ticker/price?symbol=${encodeURIComponent(symbol)}`
    );
    if (!res.ok) return null;
    const json = await res.json();
    const parsed = Number(json?.price);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
  } catch {
    return null;
  }
}

async function fetchCoinbaseSpotPrice(asset: string): Promise<number | null> {
  try {
    const res = await fetch(
      `https://api.coinbase.com/v2/prices/${encodeURIComponent(asset)}-USD/spot`
    );
    if (!res.ok) return null;
    const json = await res.json();
    const parsed = Number(json?.data?.amount);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
  } catch {
    return null;
  }
}

/**
 * Fetches live price using browser CORS-friendly public APIs in priority order:
 * 1) Hyperliquid Public API (allMids, cached 5s in memory)
 * 2) Binance Data Vision Public API (supports 1000-prefixed symbols)
 * 3) Coinbase Public Spot API fallback
 */
export async function fetchLivePrice(
  pair: string,
  _marketType?: MarketType
): Promise<LivePriceResult | null> {
  const { baseAsset, usdtSymbol } = normalizePair(pair);
  if (!baseAsset) return null;

  // 1) Hyperliquid Public API (allMids, 5s cache)
  const mids = await getHyperliquidAllMids();
  if (mids) {
    const candidates: string[] = [baseAsset];
    if (baseAsset.startsWith('1000') && baseAsset.length > 4) {
      candidates.push(`k${baseAsset.slice(4)}`, `k${baseAsset}`);
    }
    for (const key of candidates) {
      const parsed = Number(mids[key]);
      if (Number.isFinite(parsed) && parsed > 0) {
        return { price: parsed, source: 'Hyperliquid' };
      }
    }
  }

  // 2) Binance Data Vision Public API (official CORS-enabled endpoint)
  const directBinance = await fetchBinanceSymbolPrice(usdtSymbol);
  if (directBinance !== null) {
    return { price: directBinance, source: 'Binance' };
  }
  if (usdtSymbol.startsWith('1000') && usdtSymbol.length > 8) {
    const strippedSymbol = usdtSymbol.slice(4); // e.g., 1000PEPEUSDT -> PEPEUSDT
    const strippedPrice = await fetchBinanceSymbolPrice(strippedSymbol);
    if (strippedPrice !== null) {
      return { price: strippedPrice * 1000, source: 'Binance' };
    }
  }

  // 3) Coinbase Public Spot API fallback
  const directCoinbase = await fetchCoinbaseSpotPrice(baseAsset);
  if (directCoinbase !== null) {
    return { price: directCoinbase, source: 'Coinbase' };
  }
  if (baseAsset.startsWith('1000') && baseAsset.length > 4) {
    const strippedCoinbase = await fetchCoinbaseSpotPrice(baseAsset.slice(4));
    if (strippedCoinbase !== null) {
      return { price: strippedCoinbase * 1000, source: 'Coinbase' };
    }
  }

  return null;
}
