import { DisplayCurrency } from '../types/journal';

export const DEFAULT_IDR_RATE = 16000;
const IDR_RATE_STORAGE_KEY = 'journal_live_idr_rate';
const IDR_RATE_CACHE_TTL_MS = 30 * 60 * 1000;
const IDR_RATE_ENDPOINT = 'https://open.er-api.com/v6/latest/USD';

interface CachedIdrRate {
  rate: number;
  updatedAt: number;
}

function readCachedIdrRate(): CachedIdrRate | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(IDR_RATE_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CachedIdrRate>;
    if (
      typeof parsed.rate === 'number' &&
      Number.isFinite(parsed.rate) &&
      parsed.rate > 10000
    ) {
      const updatedAt =
        typeof parsed.updatedAt === 'number' && Number.isFinite(parsed.updatedAt)
          ? parsed.updatedAt
          : 0;
      return { rate: parsed.rate, updatedAt };
    }
  } catch {
    // Ignore invalid cache entries and fall back to default rate
  }
  return null;
}

const initialCachedIdr = readCachedIdrRate();
let currentIdrRate: number = initialCachedIdr?.rate ?? DEFAULT_IDR_RATE;
let lastIdrRateUpdatedAt: number = initialCachedIdr?.updatedAt ?? 0;
let inFlightIdrRefresh: Promise<number> | null = null;

export function getLiveIdrRate(): number {
  return currentIdrRate;
}

export async function refreshLiveIdrRate(force = false): Promise<number> {
  const now = Date.now();
  if (
    !force &&
    lastIdrRateUpdatedAt > 0 &&
    now - lastIdrRateUpdatedAt < IDR_RATE_CACHE_TTL_MS
  ) {
    return currentIdrRate;
  }

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return currentIdrRate;
  }

  if (inFlightIdrRefresh && !force) {
    return inFlightIdrRefresh;
  }

  const runFetch = async (): Promise<number> => {
    try {
      const res = await fetch(IDR_RATE_ENDPOINT, {
        cache: 'no-store',
      });
      if (!res.ok) return currentIdrRate;
      const json = (await res.json()) as { rates?: { IDR?: unknown } };
      const fetchedRate = Number(json?.rates?.IDR);
      if (Number.isFinite(fetchedRate) && fetchedRate > 10000) {
        const updatedAt = Date.now();
        currentIdrRate = fetchedRate;
        lastIdrRateUpdatedAt = updatedAt;
        try {
          if (typeof localStorage !== 'undefined') {
            localStorage.setItem(
              IDR_RATE_STORAGE_KEY,
              JSON.stringify({ rate: fetchedRate, updatedAt })
            );
          }
        } catch {
          // Ignore storage write failures
        }
      }
    } catch {
      // Offline or network error: retain cached rate or DEFAULT_IDR_RATE
    }
    return currentIdrRate;
  };

  const promise = runFetch().finally(() => {
    if (inFlightIdrRefresh === promise) {
      inFlightIdrRefresh = null;
    }
  });
  inFlightIdrRefresh = promise;
  return promise;
}

export function formatMoney(
  usdValue: number,
  currency: DisplayCurrency,
  privacyMode: boolean,
  options?: { signed?: boolean; compact?: boolean }
): string {
  const signed = options?.signed ?? false;
  const compact = options?.compact ?? false;

  if (privacyMode) {
    return '•••••';
  }

  const val = currency === 'IDR' ? usdValue * currentIdrRate : usdValue;
  const abs = Math.abs(val);
  const sign = val < 0 ? '-' : signed && val > 0 ? '+' : '';

  if (currency === 'IDR') {
    if (compact && abs >= 1_000_000) {
      const m = (abs / 1_000_000).toFixed(abs >= 100_000_000 ? 0 : 1);
      return `${sign}Rp${m}M`;
    }
    const formatted = Math.round(abs).toLocaleString('en-US');
    return `${sign}Rp ${formatted}`;
  }

  const formattedNum = compact
    ? abs >= 1_000_000
      ? `${(abs / 1_000_000).toFixed(2)}M`
      : abs >= 10_000
      ? `${(abs / 1_000).toFixed(1)}k`
      : abs.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    : abs.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  if (currency === 'USDT') {
    return `${sign}${formattedNum} USDT`;
  }
  return `${sign}$${formattedNum}`;
}

export function formatPrice(price: number | null | undefined): string {
  if (price === null || price === undefined || Number.isNaN(price)) return '—';
  const abs = Math.abs(price);
  if (abs === 0) return '0';
  if (abs >= 1000) return price.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  if (abs >= 1) return price.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 4 });
  if (abs >= 0.01) return price.toLocaleString('en-US', { minimumFractionDigits: 4, maximumFractionDigits: 5 });
  return price.toLocaleString('en-US', { minimumFractionDigits: 5, maximumFractionDigits: 8 });
}

export function formatPercent(val: number, signed = true, decimals = 2): string {
  if (!Number.isFinite(val)) return '0.00%';
  const prefix = signed && val > 0 ? '+' : '';
  return `${prefix}${val.toFixed(decimals)}%`;
}

export function formatR(val: number, signed = true): string {
  if (!Number.isFinite(val)) return '0.00R';
  const prefix = signed && val > 0 ? '+' : '';
  return `${prefix}${val.toFixed(2)}R`;
}

export function formatCountdown(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const days = Math.floor(totalSec / 86400);
  const hrs = Math.floor((totalSec % 86400) / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  const hms = `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  return days > 0 ? `${days}d ${hms}` : hms;
}

export function formatDateTime(millis: number | null | undefined): string {
  if (!millis) return '—';
  const d = new Date(millis);
  return d.toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

export function formatShortDate(millis: number): string {
  const d = new Date(millis);
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

export function toDateTimeLocalInput(millis: number): string {
  const d = new Date(millis);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
