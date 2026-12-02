import {
  Account,
  CapitalTransaction,
  JournalDataV9,
  MarketType,
  MtmUpdate,
  PartialExit,
  RiskBreach,
  RiskStatus,
  SessionTimezone,
  Trade,
  TradeSide,
} from '../types/journal';

export function parseTags(tagsStr: string): string[] {
  if (!tagsStr) return [];
  return tagsStr
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

export function serializeTags(tags: string[]): string {
  return Array.from(new Set(tags.map((s) => s.trim()).filter(Boolean))).join(',');
}

export function getAccountBalance(
  account: Account,
  capitalTransactions: CapitalTransaction[],
  trades: Trade[],
  partialExits: PartialExit[]
): number {
  const capNet = capitalTransactions
    .filter((tx) => tx.accountId === account.id)
    .reduce((sum, tx) => sum + (tx.type === 'DEPOSIT' ? tx.amount : -tx.amount), 0);

  const accountTrades = trades.filter((t) => t.accountId === account.id && !t.isDummy);
  const closedPnl = accountTrades
    .filter((t) => t.status !== 'RUN')
    .reduce((sum, t) => sum + t.pnlDollar, 0);

  const runningTradeIds = new Set(accountTrades.filter((t) => t.status === 'RUN').map((t) => t.id));
  const runningPartialPnl = partialExits
    .filter((p) => runningTradeIds.has(p.tradeId))
    .reduce((sum, p) => sum + p.realizedPnlDollar, 0);

  return account.startingBalance + capNet + closedPnl + runningPartialPnl;
}

export function getTotalBalance(data: JournalDataV9): number {
  return data.accounts.reduce(
    (sum, acc) => sum + getAccountBalance(acc, data.capitalTransactions, data.trades, data.partialExits),
    0
  );
}

export function getMainAccount(accounts: Account[]): Account | null {
  if (accounts.length === 0) return null;
  const main = accounts.find((a) => a.name.toLowerCase().includes('main'));
  return main ?? accounts[0];
}

export function calculatePositionSizing(params: {
  accountBalance: number;
  riskPercent: number;
  entryPrice: number;
  stopLossPrice: number | null;
  takeProfitPrice: number | null;
  side: TradeSide;
  leverage: number;
}) {
  const { accountBalance, riskPercent, entryPrice, stopLossPrice, takeProfitPrice, side, leverage } = params;
  const riskDollar = Math.max(0, (accountBalance * riskPercent) / 100);
  if (!entryPrice || entryPrice <= 0) {
    return { riskDollar, positionSizeUsd: 0, positionUnits: 0, marginRequired: 0, estRR: null as number | null };
  }

  let positionUnits = 0;
  let positionSizeUsd = 0;
  let estRR: number | null = null;

  if (stopLossPrice && stopLossPrice > 0 && stopLossPrice !== entryPrice) {
    const slDist = Math.abs(entryPrice - stopLossPrice);
    positionUnits = riskDollar / slDist;
    positionSizeUsd = positionUnits * entryPrice;
    if (takeProfitPrice && takeProfitPrice > 0) {
      const tpDist = side === 'LONG' ? takeProfitPrice - entryPrice : entryPrice - takeProfitPrice;
      if (tpDist > 0 && slDist > 0) {
        estRR = tpDist / slDist;
      }
    }
  } else {
    // Fallback when no stop loss set yet
    positionSizeUsd = riskDollar * Math.max(1, leverage);
    positionUnits = positionSizeUsd / entryPrice;
  }

  const marginRequired = leverage > 0 ? positionSizeUsd / leverage : positionSizeUsd;

  return { riskDollar, positionSizeUsd, positionUnits, marginRequired, estRR };
}

export function calculateTradePnlFromExit(params: {
  accountBalanceAtEntry: number;
  riskPercent: number;
  entryPrice: number;
  stopLossPrice: number | null;
  exitPrice: number;
  side: TradeSide;
  leverage: number;
  feeDollar: number;
  fundingDollar: number;
  remainingPercent?: number;
  priorRealizedPnl?: number;
}) {
  const {
    accountBalanceAtEntry,
    riskPercent,
    entryPrice,
    stopLossPrice,
    exitPrice,
    side,
    leverage,
    feeDollar,
    fundingDollar,
    remainingPercent = 100,
    priorRealizedPnl = 0,
  } = params;

  const riskDollar = (accountBalanceAtEntry * riskPercent) / 100;
  const { positionUnits } = calculatePositionSizing({
    accountBalance: accountBalanceAtEntry,
    riskPercent,
    entryPrice,
    stopLossPrice,
    takeProfitPrice: null,
    side,
    leverage,
  });

  const activeUnits = positionUnits * (remainingPercent / 100);
  const priceDiff = side === 'LONG' ? exitPrice - entryPrice : entryPrice - exitPrice;
  const grossRemaining = activeUnits * priceDiff;
  const netPnlDollar = priorRealizedPnl + grossRemaining - feeDollar + fundingDollar;
  const pnlRMultiple = riskDollar > 0 ? netPnlDollar / riskDollar : 0;
  const pnlPercent = accountBalanceAtEntry > 0 ? (netPnlDollar / accountBalanceAtEntry) * 100 : 0;

  return {
    pnlDollar: Number(netPnlDollar.toFixed(2)),
    pnlRMultiple: Number(pnlRMultiple.toFixed(2)),
    pnlPercent: Number(pnlPercent.toFixed(2)),
  };
}

export function estimateAutoFeeDollar(params: {
  accountBalanceAtEntry: number;
  riskPercent: number;
  entryPrice: number;
  stopLossPrice: number | null;
  side: TradeSide;
  leverage: number;
  feePct: number;
  portionPercent?: number;
  roundTrip?: boolean;
}): number {
  const { positionSizeUsd } = calculatePositionSizing({
    accountBalance: params.accountBalanceAtEntry,
    riskPercent: params.riskPercent,
    entryPrice: params.entryPrice,
    stopLossPrice: params.stopLossPrice,
    takeProfitPrice: null,
    side: params.side,
    leverage: params.leverage,
  });
  const portion = (params.portionPercent ?? 100) / 100;
  const multiplier = params.roundTrip ? 2 : 1;
  return Number(((positionSizeUsd * portion * params.feePct * multiplier) / 100).toFixed(2));
}

export function getLatestMtmForTrade(tradeId: string, mtmUpdates: MtmUpdate[]): MtmUpdate | null {
  let latest: MtmUpdate | null = null;
  for (const m of mtmUpdates) {
    if (m.tradeId === tradeId) {
      if (!latest || m.timestampMillis > latest.timestampMillis) {
        latest = m;
      }
    }
  }
  return latest;
}

export function getRemainingPositionPercent(tradeId: string, partialExits: PartialExit[]): number {
  const closed = partialExits
    .filter((p) => p.tradeId === tradeId)
    .reduce((sum, p) => sum + p.closedPercent, 0);
  return Math.max(0, Math.min(100, 100 - closed));
}

function getStartOfDayMillis(now: number): number {
  const d = new Date(now);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

function getStartOfWeekMillis(now: number): number {
  const d = new Date(now);
  const day = d.getDay(); // 0 = Sun
  const diffToMon = day === 0 ? 6 : day - 1;
  d.setDate(d.getDate() - diffToMon);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

export function evaluateRiskStatus(data: JournalDataV9, nowMillis: number = Date.now()): RiskStatus {
  const { settings, trades } = data;
  const realTrades = trades.filter((t) => !t.isDummy);
  const startOfDay = getStartOfDayMillis(nowMillis);
  const startOfWeek = getStartOfWeekMillis(nowMillis);

  const totalCurrentBalance = getTotalBalance(data);

  const closedToday = realTrades.filter(
    (t) => t.status !== 'RUN' && (t.closeTimeMillis ?? t.openTimeMillis) >= startOfDay
  );
  const dailyPnlDollar = closedToday.reduce((sum, t) => sum + t.pnlDollar, 0);
  const startOfDayBase = Math.max(1, totalCurrentBalance - dailyPnlDollar);
  const dailyPnlPct = (dailyPnlDollar / startOfDayBase) * 100;

  const closedThisWeek = realTrades.filter(
    (t) => t.status !== 'RUN' && (t.closeTimeMillis ?? t.openTimeMillis) >= startOfWeek
  );
  const weeklyPnlDollar = closedThisWeek.reduce((sum, t) => sum + t.pnlDollar, 0);
  const startOfWeekBase = Math.max(1, totalCurrentBalance - weeklyPnlDollar);
  const weeklyPnlPct = (weeklyPnlDollar / startOfWeekBase) * 100;

  const activeFuturesCount = realTrades.filter((t) => t.marketType === 'FUTURE' && t.status === 'RUN').length;
  const tradesTodayCount = realTrades.filter((t) => t.openTimeMillis >= startOfDay).length;

  // Consecutive losses check
  const closedSortedDesc = realTrades
    .filter((t) => t.status !== 'RUN')
    .sort((a, b) => (b.closeTimeMillis ?? b.openTimeMillis) - (a.closeTimeMillis ?? a.openTimeMillis));

  let consecutiveLosses = 0;
  for (const tr of closedSortedDesc) {
    if (tr.pnlDollar < 0 || tr.status === 'SL') {
      consecutiveLosses += 1;
    } else {
      break;
    }
  }

  let cooldownEndsAtMillis: number | null = null;
  let cooldownRemainingMs = 0;
  if (
    settings.consecutiveLossesForCooldown > 0 &&
    settings.cooldownHoursAfterLosses > 0 &&
    consecutiveLosses >= settings.consecutiveLossesForCooldown &&
    closedSortedDesc.length > 0
  ) {
    const lastLossTime = closedSortedDesc[0].closeTimeMillis ?? closedSortedDesc[0].openTimeMillis;
    const endMillis = lastLossTime + settings.cooldownHoursAfterLosses * 3600 * 1000;
    if (endMillis > nowMillis) {
      cooldownEndsAtMillis = endMillis;
      cooldownRemainingMs = endMillis - nowMillis;
    }
  }

  const commonBreaches: RiskBreach[] = [];

  if (settings.dailyLossLimitPct > 0 && dailyPnlPct <= -settings.dailyLossLimitPct) {
    commonBreaches.push({
      code: 'DAILY_LOSS',
      title: 'Daily Loss Limit Hit',
      detail: `Daily PnL is ${dailyPnlPct.toFixed(2)}% (limit -${settings.dailyLossLimitPct}%). Stop trading for today.`,
    });
  }
  if (settings.dailyProfitLimitPct > 0 && dailyPnlPct >= settings.dailyProfitLimitPct) {
    commonBreaches.push({
      code: 'DAILY_PROFIT',
      title: 'Daily Profit Target Hit',
      detail: `Daily PnL reached +${dailyPnlPct.toFixed(2)}% (cap +${settings.dailyProfitLimitPct}%). Lock in gains.`,
    });
  }
  if (settings.weeklyLossLimitPct > 0 && weeklyPnlPct <= -settings.weeklyLossLimitPct) {
    commonBreaches.push({
      code: 'WEEKLY_LOSS',
      title: 'Weekly Loss Limit Hit',
      detail: `Weekly PnL is ${weeklyPnlPct.toFixed(2)}% (limit -${settings.weeklyLossLimitPct}%).`,
    });
  }
  if (settings.weeklyProfitLimitPct > 0 && weeklyPnlPct >= settings.weeklyProfitLimitPct) {
    commonBreaches.push({
      code: 'WEEKLY_PROFIT',
      title: 'Weekly Profit Target Hit',
      detail: `Weekly PnL reached +${weeklyPnlPct.toFixed(2)}% (cap +${settings.weeklyProfitLimitPct}%).`,
    });
  }
  if (settings.maxTradesPerDay > 0 && tradesTodayCount >= settings.maxTradesPerDay) {
    commonBreaches.push({
      code: 'MAX_TRADES_TODAY',
      title: 'Max Daily Trades Reached',
      detail: `${tradesTodayCount} / ${settings.maxTradesPerDay} trades opened today.`,
    });
  }
  if (cooldownRemainingMs > 0) {
    commonBreaches.push({
      code: 'COOLDOWN',
      title: 'Consecutive Loss Cool-Down Active',
      detail: `${consecutiveLosses} consecutive losses recorded. Cool-down enforces a ${settings.cooldownHoursAfterLosses}h break.`,
    });
  }

  const futureBreaches: RiskBreach[] = [...commonBreaches];
  if (settings.maxActiveFutures > 0 && activeFuturesCount >= settings.maxActiveFutures) {
    futureBreaches.push({
      code: 'MAX_ACTIVE_FUTURES',
      title: 'Max Active Futures Reached',
      detail: `${activeFuturesCount} / ${settings.maxActiveFutures} active Futures positions running.`,
    });
  }

  // Spot excludes Max Active Futures
  const spotBreaches: RiskBreach[] = [...commonBreaches];

  return {
    dailyPnlDollar,
    dailyPnlPct,
    weeklyPnlDollar,
    weeklyPnlPct,
    activeFuturesCount,
    tradesTodayCount,
    consecutiveLosses,
    cooldownEndsAtMillis,
    cooldownRemainingMs,
    futureBreaches,
    spotBreaches,
  };
}

export type TradingSessionName = 'Asia' | 'London' | 'New York' | 'Late / Off-Session';

export function getTradingSession(timestampMillis: number, tz: SessionTimezone): TradingSessionName {
  const date = new Date(timestampMillis);
  let utcHour = date.getUTCHours();
  if (tz === 'WIB') {
    // WIB is UTC+7; map back to UTC hour using WIB local interpretation:
    // Asia: 07:00-14:59 WIB (00-07 UTC), London: 15:00-19:59 WIB (08-12 UTC), NY: 20:00-02:59 WIB (13-19 UTC), Late: 03:00-06:59 WIB (20-23 UTC)
    const wibHour = (date.getUTCHours() + 7) % 24;
    if (wibHour >= 7 && wibHour < 15) return 'Asia';
    if (wibHour >= 15 && wibHour < 20) return 'London';
    if (wibHour >= 20 || wibHour < 3) return 'New York';
    return 'Late / Off-Session';
  }
  if (tz === 'LOCAL') {
    const localHour = date.getHours();
    if (localHour >= 7 && localHour < 15) return 'Asia';
    if (localHour >= 15 && localHour < 20) return 'London';
    if (localHour >= 20 || localHour < 3) return 'New York';
    return 'Late / Off-Session';
  }
  // UTC
  if (utcHour >= 0 && utcHour < 8) return 'Asia';
  if (utcHour >= 8 && utcHour < 13) return 'London';
  if (utcHour >= 13 && utcHour < 20) return 'New York';
  return 'Late / Off-Session';
}

export function normalizePairForMarket(pair: string, marketType: MarketType): string {
  const cleaned = pair.trim().toUpperCase();
  if (!cleaned) return '';
  const base = cleaned
    .replace(/\.P$/i, '')
    .replace(/[/\-_]?PERP$/i, '')
    .replace(/[/\-_]?USDT$/i, '')
    .replace(/[^A-Z0-9]/g, '');

  if (!base) return '';
  return marketType === 'FUTURE' ? `${base}USDT.P` : `${base}USDT`;
}

export function getRecommendedPairs(trades: Trade[], marketType: MarketType): string[] {
  const defaults =
    marketType === 'FUTURE'
      ? ['BTCUSDT.P', 'ETHUSDT.P', 'SOLUSDT.P']
      : ['BTCUSDT', 'ETHUSDT', 'SOLUSDT'];

  const stats = new Map<string, { count: number; latestOpenTime: number }>();

  for (const tr of trades) {
    if (tr.isDummy || tr.marketType !== marketType) continue;
    const normalized = normalizePairForMarket(tr.pair, marketType);
    if (!normalized) continue;
    const prev = stats.get(normalized);
    if (prev) {
      prev.count += 1;
      if (tr.openTimeMillis > prev.latestOpenTime) {
        prev.latestOpenTime = tr.openTimeMillis;
      }
    } else {
      stats.set(normalized, { count: 1, latestOpenTime: tr.openTimeMillis });
    }
  }

  const ranked = Array.from(stats.entries())
    .sort((a, b) => b[1].count - a[1].count || b[1].latestOpenTime - a[1].latestOpenTime)
    .map(([pair]) => pair)
    .slice(0, 3);

  for (const fallback of defaults) {
    if (ranked.length >= 3) break;
    if (!ranked.includes(fallback)) {
      ranked.push(fallback);
    }
  }

  return ranked;
}
