import { useCallback, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ChevronLeft,
  ChevronRight,
  SlidersHorizontal,
  Sparkles,
} from 'lucide-react';
import { analyzePortfolioWithAiCoach } from '../services/aiCoach';
import {
  JournalDataV9,
  RuleCheckStatus,
  Trade,
} from '../types/journal';
import {
  getTradingSession,
  parseTags,
  TradingSessionName,
} from '../utils/calculations';
import { formatMoney, formatPercent, formatR, formatShortDate } from '../utils/format';
import { formatRuleCheckLabel, t } from '../utils/i18n';
import { AiCoachModal } from './AiCoachModal';
import { EmptyStateCandles } from './EmptyStateCandles';
import { AnimatedNumber, KpiSheenBar, obsidianSpring } from './MotionPrimitives';
import { ObsidianSelect } from './ObsidianSelect';
import { PairLabel, splitPairPrefix } from './PairLabel';
import { TradeNumberBadge } from './TradeNumberBadge';

interface RecapTabProps {
  data: JournalDataV9;
  privacyMode: boolean;
  onOpenAccountsModal?: () => void;
}

type RecapSubTab = 'OVERVIEW' | 'ANALYTICS' | 'PSYCHOLOGY';
type DateRangeFilter = 'ALL' | '7D' | '30D' | '90D' | 'YTD';

const DONUT_COLORS = ['#F4F4F5', '#10B981', '#F59E0B', '#38BDF8', '#A78BFA', '#F43F5E', '#71717A'];
const SESSION_ORDER: TradingSessionName[] = ['Asia', 'London', 'New York', 'Late / Off-Session'];
const BENTO_EASE = [0.22, 1, 0.36, 1] as const;

const bentoMotion = (delay = 0) => ({
  initial: { opacity: 0, y: 12 },
  animate: { opacity: 1, y: 0 },
  transition: { duration: 0.3, delay, ease: BENTO_EASE },
});

function formatDayMonth(millis: number): string {
  const d = new Date(millis);
  const day = String(d.getDate()).padStart(2, '0');
  const mon = d.toLocaleDateString('en-US', { month: 'short' });
  return `${day} ${mon}`;
}

function buildSmoothCurvePath(pts: { x: number; y: number }[]): string {
  if (pts.length === 0) return '';
  if (pts.length === 1) return `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
  if (pts.length === 2) {
    return `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)} L ${pts[1].x.toFixed(1)} ${pts[1].y.toFixed(1)}`;
  }

  const n = pts.length;
  const dxs: number[] = [];
  const slopes: number[] = [];
  for (let i = 0; i < n - 1; i += 1) {
    const dx = Math.max(1e-6, pts[i + 1].x - pts[i].x);
    const dy = pts[i + 1].y - pts[i].y;
    dxs.push(dx);
    slopes.push(dy / dx);
  }

  const tangents = new Array<number>(n).fill(0);
  tangents[0] = slopes[0];
  tangents[n - 1] = slopes[n - 2];
  for (let i = 1; i < n - 1; i += 1) {
    if (slopes[i - 1] * slopes[i] <= 0) {
      tangents[i] = 0;
    } else {
      const dx1 = dxs[i - 1];
      const dx2 = dxs[i];
      const common = dx1 + dx2;
      tangents[i] =
        (3 * common) / ((common + dx2) / slopes[i - 1] + (common + dx1) / slopes[i]);
    }
  }

  let d = `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
  for (let i = 0; i < n - 1; i += 1) {
    const dx = dxs[i];
    const cp1x = pts[i].x + dx / 3;
    const cp1y = pts[i].y + (tangents[i] * dx) / 3;
    const cp2x = pts[i + 1].x - dx / 3;
    const cp2y = pts[i + 1].y - (tangents[i + 1] * dx) / 3;
    d += ` C ${cp1x.toFixed(1)} ${cp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${cp2y.toFixed(1)}, ${pts[i + 1].x.toFixed(1)} ${pts[i + 1].y.toFixed(1)}`;
  }
  return d;
}

export function RecapTab({ data, privacyMode }: RecapTabProps) {
  const lang = data.settings.appLanguage;
  const currency = data.settings.displayCurrency;

  const [subTab, setSubTab] = useState<RecapSubTab>('OVERVIEW');
  const [showFilters, setShowFilters] = useState(false);
  const [accountFilter, setAccountFilter] = useState('ALL');
  const [marketFilter, setMarketFilter] = useState<'ALL' | 'FUTURE' | 'SPOT'>('ALL');
  const [dateFilter, setDateFilter] = useState<DateRangeFilter>('ALL');
  const [tagFilter, setTagFilter] = useState('ALL');

  const [curveMode, setCurveMode] = useState<'RETURN_PCT' | 'DRAWDOWN'>('RETURN_PCT');
  const [hoverPointIdx, setHoverPointIdx] = useState<number | null>(null);
  const [analyticsChartMode, setAnalyticsChartMode] = useState<'MONTHLY' | 'R_DIST' | 'MFE'>('MONTHLY');
  const [hoverRBucketIdx, setHoverRBucketIdx] = useState<number | null>(null);
  const [hoverMfeIdx, setHoverMfeIdx] = useState<number | null>(null);
  const [sessionCardMode, setSessionCardMode] = useState<'SESSION' | 'DAY'>('SESSION');
  const [focusedPair, setFocusedPair] = useState<string | null>(null);
  const [hoveredPair, setHoveredPair] = useState<string | null>(null);
  const [psychMode, setPsychMode] = useState<'RULE' | 'EMOTION'>('RULE');
  const [aiCoachOpen, setAiCoachOpen] = useState(false);

  // Calendar state
  const [calCursor, setCalCursor] = useState(() => {
    const d = new Date();
    return { year: d.getFullYear(), month: d.getMonth() };
  });
  const [selectedDayKey, setSelectedDayKey] = useState<string | null>(null);

  const activeFilterCount = [accountFilter, marketFilter, dateFilter, tagFilter].filter(
    (v) => v !== 'ALL'
  ).length;

  const dateCutoffMillis = useMemo(() => {
    const now = Date.now();
    const day = 86_400_000;
    if (dateFilter === '7D') return now - 7 * day;
    if (dateFilter === '30D') return now - 30 * day;
    if (dateFilter === '90D') return now - 90 * day;
    if (dateFilter === 'YTD') return new Date(new Date().getFullYear(), 0, 1).getTime();
    return 0;
  }, [dateFilter]);

  const filteredAccounts = useMemo(
    () =>
      accountFilter === 'ALL'
        ? data.accounts
        : data.accounts.filter((a) => a.id === accountFilter),
    [data.accounts, accountFilter]
  );

  const filteredTrades = useMemo(() => {
    return data.trades
      .filter((tr) => !tr.isDummy)
      .filter((tr) => (accountFilter === 'ALL' ? true : tr.accountId === accountFilter))
      .filter((tr) => (marketFilter === 'ALL' ? true : tr.marketType === marketFilter))
      .filter((tr) =>
        dateCutoffMillis === 0
          ? true
          : (tr.closeTimeMillis ?? tr.openTimeMillis) >= dateCutoffMillis
      )
      .filter((tr) => (tagFilter === 'ALL' ? true : parseTags(tr.tags).includes(tagFilter)));
  }, [data.trades, accountFilter, marketFilter, dateCutoffMillis, tagFilter]);

  const closedTrades = useMemo(
    () =>
      filteredTrades
        .filter((tr) => tr.status !== 'RUN')
        .sort(
          (a, b) =>
            (a.closeTimeMillis ?? a.openTimeMillis) - (b.closeTimeMillis ?? b.openTimeMillis)
        ),
    [filteredTrades]
  );

  const filteredCapTxs = useMemo(() => {
    const accIds = new Set(filteredAccounts.map((a) => a.id));
    return data.capitalTransactions.filter(
      (tx) =>
        accIds.has(tx.accountId) &&
        (dateCutoffMillis === 0 || tx.timestamp >= dateCutoffMillis)
    );
  }, [data.capitalTransactions, filteredAccounts, dateCutoffMillis]);

  // Overview KPIs & Statistics
  const overview = useMemo(() => {
    const startingBalance = filteredAccounts.reduce((s, a) => s + a.startingBalance, 0);
    const netCapital = filteredCapTxs.reduce(
      (s, tx) => s + (tx.type === 'DEPOSIT' ? tx.amount : -tx.amount),
      0
    );

    const runningIds = new Set(
      filteredTrades.filter((t) => t.status === 'RUN').map((t) => t.id)
    );
    const runningPartialPnl = data.partialExits
      .filter((p) => runningIds.has(p.tradeId))
      .reduce((s, p) => s + p.realizedPnlDollar, 0);

    const totalClosedPnl = closedTrades.reduce((s, t) => s + t.pnlDollar, 0);
    const totalGainLoss = totalClosedPnl + runningPartialPnl;
    const endingBalance = startingBalance + netCapital + totalGainLoss;
    const baseCapital = Math.max(1, startingBalance + netCapital);
    const netReturnPct = (totalGainLoss / baseCapital) * 100;

    const wins = closedTrades.filter((t) => t.pnlDollar > 0);
    const losses = closedTrades.filter((t) => t.pnlDollar < 0);
    const beps = closedTrades.filter((t) => t.pnlDollar === 0 || t.status === 'BEP');
    const winCount = wins.length;
    const lossCount = losses.length;
    const decidedCount = winCount + lossCount;
    const winRate = decidedCount > 0 ? (winCount / decidedCount) * 100 : 0;

    const grossProfit = wins.reduce((s, t) => s + t.pnlDollar, 0);
    const grossLoss = Math.abs(losses.reduce((s, t) => s + t.pnlDollar, 0));
    const profitFactor =
      grossLoss > 0 ? grossProfit / grossLoss : grossProfit > 0 ? Infinity : 0;

    const avgWin = winCount > 0 ? grossProfit / winCount : 0;
    const avgLoss = lossCount > 0 ? grossLoss / lossCount : 0;
    const bestTrade = wins.length > 0 ? Math.max(...wins.map((t) => t.pnlDollar)) : 0;
    const worstTrade = losses.length > 0 ? Math.min(...losses.map((t) => t.pnlDollar)) : 0;

    const longs = closedTrades.filter((t) => t.side === 'LONG');
    const shorts = closedTrades.filter((t) => t.side === 'SHORT');
    const longPnl = longs.reduce((s, t) => s + t.pnlDollar, 0);
    const shortPnl = shorts.reduce((s, t) => s + t.pnlDollar, 0);
    const longWr =
      longs.length > 0 ? (longs.filter((t) => t.pnlDollar > 0).length / longs.length) * 100 : 0;
    const shortWr =
      shorts.length > 0 ? (shorts.filter((t) => t.pnlDollar > 0).length / shorts.length) * 100 : 0;

    const totalR = closedTrades.reduce((s, t) => s + t.pnlRMultiple, 0);
    const avgR = closedTrades.length > 0 ? totalR / closedTrades.length : 0;
    const expectancy = closedTrades.length > 0 ? totalClosedPnl / closedTrades.length : 0;
    const totalFees = filteredTrades.reduce((s, t) => s + t.feeDollar, 0);

    // Balance curve + Max Drawdown + Best Win Streak
    type CurveEvent = { time: number; delta: number; label: string; tradeNumber?: number };
    const events: CurveEvent[] = [
      ...closedTrades.map((tr) => ({
        time: tr.closeTimeMillis ?? tr.openTimeMillis,
        delta: tr.pnlDollar,
        label: tr.pair,
        tradeNumber: tr.tradeNumber,
      })),
      ...filteredCapTxs.map((tx) => ({
        time: tx.timestamp,
        delta: tx.type === 'DEPOSIT' ? tx.amount : -tx.amount,
        label: tx.type === 'DEPOSIT' ? 'Deposit' : 'Withdrawal',
      })),
    ].sort((a, b) => a.time - b.time);

    const curvePoints: {
      time: number;
      balance: number;
      delta: number;
      label: string;
      tradeNumber?: number;
    }[] = [
      {
        time: events[0] ? events[0].time - 86_400_000 : Date.now(),
        balance: startingBalance,
        delta: 0,
        label: 'Start',
      },
    ];

    let runningBal = startingBalance;
    let peak = startingBalance;
    let maxDdPct = 0;
    let maxDdDollar = 0;

    for (const ev of events) {
      runningBal += ev.delta;
      curvePoints.push({
        time: ev.time,
        balance: runningBal,
        delta: ev.delta,
        label: ev.label,
        tradeNumber: ev.tradeNumber,
      });
      if (runningBal > peak) peak = runningBal;
      const ddDollar = Math.max(0, peak - runningBal);
      if (ddDollar > maxDdDollar) maxDdDollar = ddDollar;
      if (peak > 0) {
        const dd = ((peak - runningBal) / peak) * 100;
        if (dd > maxDdPct) maxDdPct = dd;
      }
    }

    let bestStreak = 0;
    let curWinStreak = 0;
    let worstStreak = 0;
    let curLossStreak = 0;
    for (const tr of closedTrades) {
      if (tr.pnlDollar > 0) {
        curWinStreak += 1;
        curLossStreak = 0;
        if (curWinStreak > bestStreak) bestStreak = curWinStreak;
      } else if (tr.pnlDollar < 0) {
        curLossStreak += 1;
        curWinStreak = 0;
        if (curLossStreak > worstStreak) worstStreak = curLossStreak;
      }
    }

    const heldTrades = closedTrades.filter(
      (tr) => typeof tr.closeTimeMillis === 'number' && tr.closeTimeMillis >= tr.openTimeMillis
    );
    const avgHoldMs =
      heldTrades.length > 0
        ? heldTrades.reduce(
            (s, tr) => s + ((tr.closeTimeMillis as number) - tr.openTimeMillis),
            0
          ) / heldTrades.length
        : 0;
    const avgHoldLabel = (() => {
      if (heldTrades.length === 0) return '—';
      const totalMin = Math.max(0, Math.round(avgHoldMs / 60000));
      const d = Math.floor(totalMin / 1440);
      const h = Math.floor((totalMin % 1440) / 60);
      const m = totalMin % 60;
      if (d > 0) return h > 0 ? `${d}d ${h}h` : `${d}d`;
      if (h > 0) return m > 0 ? `${h}h ${m}m` : `${h}h`;
      return `${m}m`;
    })();

    const stratPnlMap = new Map<string, { name: string; pnl: number; count: number }>();
    const pairPnlMap = new Map<string, { pair: string; pnl: number; count: number }>();
    for (const tr of closedTrades) {
      const strat = tr.strategy?.trim();
      if (strat) {
        const sEntry = stratPnlMap.get(strat) ?? { name: strat, pnl: 0, count: 0 };
        sEntry.pnl += tr.pnlDollar;
        sEntry.count += 1;
        stratPnlMap.set(strat, sEntry);
      }
      if (tr.pair) {
        const pEntry = pairPnlMap.get(tr.pair) ?? { pair: tr.pair, pnl: 0, count: 0 };
        pEntry.pnl += tr.pnlDollar;
        pEntry.count += 1;
        pairPnlMap.set(tr.pair, pEntry);
      }
    }
    const topStrategy =
      Array.from(stratPnlMap.values()).sort((a, b) => b.pnl - a.pnl || b.count - a.count)[0]
        ?.name ?? '—';
    const topPair =
      Array.from(pairPnlMap.values()).sort((a, b) => b.pnl - a.pnl || b.count - a.count)[0]
        ?.pair ?? '';

    return {
      startingBalance,
      endingBalance,
      totalGainLoss,
      netReturnPct,
      winRate,
      profitFactor,
      winCount,
      lossCount,
      bepCount: beps.length,
      avgWin,
      avgLoss,
      bestTrade,
      worstTrade,
      longsCount: longs.length,
      shortsCount: shorts.length,
      longPnl,
      shortPnl,
      longWr,
      shortWr,
      totalR,
      avgR,
      expectancy,
      maxDdPct,
      maxDdDollar,
      bestStreak,
      worstStreak,
      avgHoldLabel,
      topStrategy,
      topPair,
      totalFees,
      curvePoints,
    };
  }, [filteredAccounts, filteredCapTxs, filteredTrades, closedTrades, data.partialExits]);

  // Analytics datasets
  const analytics = useMemo(() => {
    // 1. Monthly Gain vs Loss
    const monthMap = new Map<string, { label: string; gain: number; loss: number; sortKey: number }>();
    for (const tr of closedTrades) {
      const d = new Date(tr.closeTimeMillis ?? tr.openTimeMillis);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      const label = d.toLocaleDateString('en-US', { month: 'short', year: '2-digit' });
      const entry = monthMap.get(key) ?? { label, gain: 0, loss: 0, sortKey: d.getFullYear() * 100 + d.getMonth() };
      if (tr.pnlDollar >= 0) entry.gain += tr.pnlDollar;
      else entry.loss += Math.abs(tr.pnlDollar);
      monthMap.set(key, entry);
    }
    const monthlyBars = Array.from(monthMap.values()).sort((a, b) => a.sortKey - b.sortKey);

    // 2. Strategy Breakdown
    const stratMap = new Map<string, { name: string; count: number; wins: number; pnl: number; totalR: number }>();
    for (const tr of closedTrades) {
      const name = tr.strategy || 'Unspecified';
      const e = stratMap.get(name) ?? { name, count: 0, wins: 0, pnl: 0, totalR: 0 };
      e.count += 1;
      if (tr.pnlDollar > 0) e.wins += 1;
      e.pnl += tr.pnlDollar;
      e.totalR += tr.pnlRMultiple;
      stratMap.set(name, e);
    }
    const strategies = Array.from(stratMap.values()).sort((a, b) => b.pnl - a.pnl);

    // 3. Custom Tag Breakdown
    const tagMap = new Map<string, { name: string; count: number; wins: number; pnl: number; totalR: number }>();
    for (const tr of closedTrades) {
      const tags = parseTags(tr.tags);
      for (const tg of tags) {
        const e = tagMap.get(tg) ?? { name: tg, count: 0, wins: 0, pnl: 0, totalR: 0 };
        e.count += 1;
        if (tr.pnlDollar > 0) e.wins += 1;
        e.pnl += tr.pnlDollar;
        e.totalR += tr.pnlRMultiple;
        tagMap.set(tg, e);
      }
    }
    const tags = Array.from(tagMap.values()).sort((a, b) => b.pnl - a.pnl);

    // 4. Pair Breakdown (for Donut)
    const pairMap = new Map<string, { pair: string; count: number; wins: number; pnl: number }>();
    for (const tr of closedTrades) {
      const e = pairMap.get(tr.pair) ?? { pair: tr.pair, count: 0, wins: 0, pnl: 0 };
      e.count += 1;
      if (tr.pnlDollar > 0) e.wins += 1;
      e.pnl += tr.pnlDollar;
      pairMap.set(tr.pair, e);
    }
    const pairs = Array.from(pairMap.values()).sort((a, b) => b.count - a.count);

    // 5. Trading Session Performance (clean names without (N) count)
    const sessionMap = new Map<TradingSessionName, { name: TradingSessionName; count: number; wins: number; pnl: number; totalR: number }>();
    SESSION_ORDER.forEach((s) => sessionMap.set(s, { name: s, count: 0, wins: 0, pnl: 0, totalR: 0 }));
    for (const tr of closedTrades) {
      const sName = getTradingSession(tr.openTimeMillis, data.settings.sessionTimezone);
      const e = sessionMap.get(sName)!;
      e.count += 1;
      if (tr.pnlDollar > 0) e.wins += 1;
      e.pnl += tr.pnlDollar;
      e.totalR += tr.pnlRMultiple;
    }
    const sessions = SESSION_ORDER.map((name) => sessionMap.get(name)!);

    return { monthlyBars, strategies, tags, pairs, sessions };
  }, [closedTrades, data.settings.sessionTimezone]);

  // R-Multiple Distribution (6 trader buckets from filtered closed trades)
  const rDistribution = useMemo(() => {
    const defs = [
      { key: 'lt_neg1', label: '< -1R', color: '#E11D48' },
      { key: 'neg1', label: '-1R', color: '#F43F5E' },
      { key: 'be', label: 'BE', color: '#71717A' },
      { key: 'pos1_2', label: '+1–2R', color: '#34D399' },
      { key: 'pos2_3', label: '+2–3R', color: '#10B981' },
      { key: 'gt_pos3', label: '> +3R', color: '#2DD4BF' },
    ];

    const counts = [0, 0, 0, 0, 0, 0];
    const pnls = [0, 0, 0, 0, 0, 0];
    let totalR = 0;

    for (const tr of closedTrades) {
      const r = Number.isFinite(tr.pnlRMultiple) ? tr.pnlRMultiple : 0;
      totalR += r;
      let idx: number;
      if (r < -1.15) idx = 0;
      else if (r <= -0.25) idx = 1;
      else if (r < 0.25) idx = 2;
      else if (r < 2.0) idx = 3;
      else if (r < 3.0) idx = 4;
      else idx = 5;
      counts[idx] += 1;
      pnls[idx] += tr.pnlDollar;
    }

    const totalClosed = closedTrades.length;
    const buckets = defs.map((d, i) => ({
      ...d,
      count: counts[i],
      percentOfTotal: totalClosed > 0 ? (counts[i] / totalClosed) * 100 : 0,
      netPnlDollar: pnls[i],
    }));

    const avgR = totalClosed > 0 ? totalR / totalClosed : 0;
    const maxCount = Math.max(1, ...counts);

    return { buckets, avgR, maxCount, totalClosed };
  }, [closedTrades]);

  // Trade Efficiency: Peak MFE vs. Final PnL (up to 12 most recent closed trades with MTM updates)
  const mfeEfficiency = useMemo(() => {
    const mtmByTrade = new Map<string, number[]>();
    for (const m of data.mtmUpdates) {
      const list = mtmByTrade.get(m.tradeId);
      if (list) list.push(m.unrealizedPnlR);
      else mtmByTrade.set(m.tradeId, [m.unrealizedPnlR]);
    }

    const withMtm = closedTrades.filter((tr) => (mtmByTrade.get(tr.id)?.length ?? 0) > 0);
    const recent = withMtm.slice(-12);

    const items = recent.map((tr) => {
      const mtmRs = mtmByTrade.get(tr.id) ?? [];
      const shortPair = tr.pair.replace(/[/-]?USDT\.?P?$/i, '');
      const peakMfeR = Math.max(0, ...mtmRs, tr.pnlRMultiple);
      const finalR = tr.pnlRMultiple;
      const capturePct =
        peakMfeR > 0 ? Math.max(0, Math.min(100, (finalR / peakMfeR) * 100)) : 0;
      const leftOnTableR = Math.max(0, peakMfeR - Math.max(0, finalR));

      return {
        id: tr.id,
        tradeNumber: tr.tradeNumber,
        pairLabel: shortPair,
        peakMfeR,
        finalR,
        capturePct,
        leftOnTableR,
        status: tr.status,
      };
    });

    const positivePeakItems = items.filter((it) => it.peakMfeR > 0);
    const avgCapturePct =
      positivePeakItems.length > 0
        ? positivePeakItems.reduce((s, it) => s + it.capturePct, 0) / positivePeakItems.length
        : 0;

    const maxPosR = Math.max(1, ...items.map((it) => Math.max(it.peakMfeR, it.finalR, 0)));
    const minNegR = Math.min(0, ...items.map((it) => it.finalR));

    return { items, avgCapturePct, hasCapturable: positivePeakItems.length > 0, maxPosR, minNegR };
  }, [closedTrades, data.mtmUpdates]);

  // Day-of-Week Performance (Mon–Sun) from filtered closed trades respecting sessionTimezone
  const weekdayPerformance = useMemo(() => {
    const labels = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;
    const tz = data.settings.sessionTimezone;
    const rows = labels.map((dayLabel) => ({
      dayLabel,
      isWeekend: dayLabel === 'Sat' || dayLabel === 'Sun',
      tradeCount: 0,
      wins: 0,
      winRatePercent: 0,
      netPnlDollar: 0,
      totalR: 0,
    }));

    for (const tr of closedTrades) {
      const ts = tr.openTimeMillis;
      let jsDay: number;
      if (tz === 'UTC') {
        jsDay = new Date(ts).getUTCDay();
      } else if (tz === 'WIB') {
        jsDay = new Date(ts + 7 * 3_600_000).getUTCDay();
      } else {
        jsDay = new Date(ts).getDay();
      }
      // Map JS getDay (0=Sun..6=Sat) -> Monday-first index (0=Mon..6=Sun)
      const idx = (jsDay + 6) % 7;
      const row = rows[idx];
      row.tradeCount += 1;
      if (tr.pnlDollar > 0) row.wins += 1;
      row.netPnlDollar += tr.pnlDollar;
      row.totalR += tr.pnlRMultiple;
    }

    let bestDay: (typeof rows)[number] | null = null;
    for (const row of rows) {
      row.winRatePercent = row.tradeCount > 0 ? (row.wins / row.tradeCount) * 100 : 0;
      if (
        row.tradeCount > 0 &&
        row.netPnlDollar > 0 &&
        (!bestDay || row.netPnlDollar > bestDay.netPnlDollar)
      ) {
        bestDay = row;
      }
    }

    const maxAbsPnl = Math.max(1, ...rows.map((r) => Math.abs(r.netPnlDollar)));
    return { days: rows, bestDay, maxAbsPnl };
  }, [closedTrades, data.settings.sessionTimezone]);

  // Psychology dataset + Calendar
  const psychology = useMemo(() => {
    const ruleGroups: Record<
      RuleCheckStatus,
      { status: RuleCheckStatus; count: number; wins: number; pnl: number; totalR: number }
    > = {
      FULL: { status: 'FULL', count: 0, wins: 0, pnl: 0, totalR: 0 },
      PARTIAL: { status: 'PARTIAL', count: 0, wins: 0, pnl: 0, totalR: 0 },
      NOT_CHECKED: { status: 'NOT_CHECKED', count: 0, wins: 0, pnl: 0, totalR: 0 },
    };

    for (const tr of closedTrades) {
      const g = ruleGroups[tr.ruleCheck] ?? ruleGroups.NOT_CHECKED;
      g.count += 1;
      if (tr.pnlDollar > 0) g.wins += 1;
      g.pnl += tr.pnlDollar;
      g.totalR += tr.pnlRMultiple;
    }

    // Emotion Before grouping
    const emotionMap = new Map<
      string,
      { emotion: string; count: number; wins: number; pnl: number; totalR: number }
    >();
    for (const tr of closedTrades) {
      const key = tr.emotionBefore?.trim() || 'Unspecified';
      const e = emotionMap.get(key) ?? { emotion: key, count: 0, wins: 0, pnl: 0, totalR: 0 };
      e.count += 1;
      if (tr.pnlDollar > 0) e.wins += 1;
      e.pnl += tr.pnlDollar;
      e.totalR += tr.pnlRMultiple;
      emotionMap.set(key, e);
    }
    const emotions = Array.from(emotionMap.values()).sort((a, b) => b.count - a.count);

    // Calendar map by YYYY-MM-DD
    const dayMap = new Map<string, { pnl: number; trades: Trade[] }>();
    for (const tr of closedTrades) {
      const d = new Date(tr.closeTimeMillis ?? tr.openTimeMillis);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
        d.getDate()
      ).padStart(2, '0')}`;
      const cur = dayMap.get(key) ?? { pnl: 0, trades: [] };
      cur.pnl += tr.pnlDollar;
      cur.trades.push(tr);
      dayMap.set(key, cur);
    }

    return {
      rules: [ruleGroups.FULL, ruleGroups.PARTIAL, ruleGroups.NOT_CHECKED],
      emotions,
      dayMap,
    };
  }, [closedTrades]);

  // Execution Grade vs. PnL (A: 8–10, B: 5–7, C: 1–4) from filtered closed trades
  const gradePerformance = useMemo(() => {
    const parseGradeScore = (raw: string | number | null | undefined): number | null => {
      if (raw === null || raw === undefined) return null;
      if (typeof raw === 'number') {
        return Number.isFinite(raw) && raw >= 1 && raw <= 10 ? raw : null;
      }
      const trimmed = raw.trim().toUpperCase();
      if (!trimmed) return null;
      const numMatch = trimmed.match(/^(\d+(?:\.\d+)?)/);
      if (numMatch) {
        const val = parseFloat(numMatch[1]);
        if (Number.isFinite(val) && val >= 1 && val <= 10) return val;
      }
      const letterMap: Record<string, number> = {
        'A+': 10,
        A: 9,
        'A-': 8,
        'B+': 7,
        B: 6,
        'B-': 5,
        'C+': 4,
        C: 3,
        'C-': 2,
        D: 2,
        F: 1,
      };
      return letterMap[trimmed] ?? null;
    };

    const tiers = [
      {
        key: 'A',
        badge: 'A-Grade',
        range: '8–10',
        accent: '#10B981',
        badgeClass: 'bg-[#10B981]/15 text-[#10B981]',
        tradeCount: 0,
        wins: 0,
        winRatePercent: 0,
        totalR: 0,
        avgR: 0,
        netPnlDollar: 0,
      },
      {
        key: 'B',
        badge: 'B-Grade',
        range: '5–7',
        accent: '#F59E0B',
        badgeClass: 'bg-[#F59E0B]/15 text-[#F59E0B]',
        tradeCount: 0,
        wins: 0,
        winRatePercent: 0,
        totalR: 0,
        avgR: 0,
        netPnlDollar: 0,
      },
      {
        key: 'C',
        badge: 'C-Grade',
        range: '1–4',
        accent: '#F43F5E',
        badgeClass: 'bg-[#F43F5E]/15 text-[#F43F5E]',
        tradeCount: 0,
        wins: 0,
        winRatePercent: 0,
        totalR: 0,
        avgR: 0,
        netPnlDollar: 0,
      },
    ];

    let totalGrade = 0;
    let gradedCount = 0;

    for (const tr of closedTrades) {
      const score = parseGradeScore(tr.grade);
      if (score === null) continue;
      totalGrade += score;
      gradedCount += 1;

      const idx = score >= 8 ? 0 : score >= 5 ? 1 : 2;
      const tier = tiers[idx];
      tier.tradeCount += 1;
      if (tr.pnlDollar > 0) tier.wins += 1;
      tier.totalR += tr.pnlRMultiple;
      tier.netPnlDollar += tr.pnlDollar;
    }

    for (const tier of tiers) {
      tier.winRatePercent = tier.tradeCount > 0 ? (tier.wins / tier.tradeCount) * 100 : 0;
      tier.avgR = tier.tradeCount > 0 ? tier.totalR / tier.tradeCount : 0;
    }

    const avgGrade = gradedCount > 0 ? totalGrade / gradedCount : 0;
    const maxAbsPnl = Math.max(1, ...tiers.map((t) => Math.abs(t.netPnlDollar)));

    return { tiers, avgGrade, gradedCount, maxAbsPnl };
  }, [closedTrades]);

  // Cumulative Return % SVG Geometry (emerald above 0%, rose below 0%, smooth cubic bezier)
  const returnPctSvg = useMemo(() => {
    const rawPts = overview.curvePoints;
    const baseBal = overview.startingBalance;
    const pts = rawPts.map((p, idx) => {
      const cumulativeReturnPct =
        idx === 0 ? 0 : baseBal > 0 ? ((p.balance - baseBal) / baseBal) * 100 : 0;
      const prevBal = idx > 0 ? rawPts[idx - 1].balance : p.balance;
      const stepChangePct =
        idx === 0 ? 0 : prevBal > 0 ? ((p.balance - prevBal) / prevBal) * 100 : 0;
      return { ...p, cumulativeReturnPct, stepChangePct };
    });

    const w = 640;
    const h = 260;
    const padLeft = 54;
    const padRight = 16;
    const padTop = 20;
    const padBottom = 26;
    const plotW = w - padLeft - padRight;
    const plotH = h - padTop - padBottom;

    const pcts = pts.map((p) => p.cumulativeReturnPct);
    const rawMin = Math.min(0, ...pcts);
    const rawMax = Math.max(0, ...pcts);
    const rawSpan = rawMax - rawMin;

    let domainMax: number;
    let domainMin: number;
    if (rawSpan < 0.001) {
      domainMax = 1;
      domainMin = -1;
    } else {
      domainMax = rawMax > 0 ? rawMax + rawSpan * 0.14 : 0;
      domainMin = rawMin < 0 ? rawMin - rawSpan * 0.14 : 0;
    }
    const domainSpan = Math.max(0.01, domainMax - domainMin);

    const yForPct = (pct: number) => padTop + ((domainMax - pct) / domainSpan) * plotH;
    const zeroY = yForPct(0);

    const coords = pts.map((p, idx) => {
      const x = pts.length === 1 ? padLeft + plotW / 2 : padLeft + (idx / (pts.length - 1)) * plotW;
      const y = yForPct(p.cumulativeReturnPct);
      return { ...p, x, y };
    });

    const lineD = buildSmoothCurvePath(coords);
    const areaD =
      coords.length > 1
        ? `${lineD} L ${coords[coords.length - 1].x.toFixed(1)} ${zeroY.toFixed(1)} L ${coords[0].x.toFixed(1)} ${zeroY.toFixed(1)} Z`
        : '';

    const fmtTick = (v: number) => {
      if (Math.abs(v) < 0.05) return '0.0%';
      const abs = Math.abs(v);
      const formatted = abs >= 100 ? v.toFixed(0) : v.toFixed(1);
      return `${v > 0 ? '+' : ''}${formatted}%`;
    };

    const rawTicks = [
      domainMax,
      domainMax - domainSpan / 3,
      domainMax - (domainSpan * 2) / 3,
      domainMin,
    ];

    const ticks = rawTicks.map((value) => ({
      value,
      isZero: Math.abs(value) < 0.001,
      label: fmtTick(value),
      y: yForPct(value),
    }));

    const showExtraZeroLine =
      domainMax > 0 && domainMin < 0 && ticks.every((tk) => Math.abs(tk.y - zeroY) > 10);

    const latestReturnPct =
      coords.length > 0 ? coords[coords.length - 1].cumulativeReturnPct : 0;

    return {
      w,
      h,
      padLeft,
      padRight,
      padTop,
      padBottom,
      zeroY,
      showExtraZeroLine,
      coords,
      lineD,
      areaD,
      ticks,
      latestReturnPct,
    };
  }, [overview.curvePoints, overview.startingBalance]);

  // Drawdown (Underwater) Series derived chronologically from equity curve
  const drawdownData = useMemo(() => {
    const pts = overview.curvePoints;
    let runningPeak = pts.length > 0 ? pts[0].balance : 0;
    let maxDrawdownPercent = 0; // <= 0

    const points = pts.map((point) => {
      runningPeak = Math.max(runningPeak, point.balance);
      const drawdownDollar = Math.min(0, point.balance - runningPeak);
      const drawdownPercent =
        runningPeak > 0 ? Math.min(0, ((point.balance - runningPeak) / runningPeak) * 100) : 0;
      if (drawdownPercent < maxDrawdownPercent) {
        maxDrawdownPercent = drawdownPercent;
      }
      return {
        ...point,
        runningPeak,
        drawdownDollar,
        drawdownPercent,
      };
    });

    const currentDrawdownPercent =
      points.length > 0 ? points[points.length - 1].drawdownPercent : 0;

    return { points, maxDrawdownPercent, currentDrawdownPercent };
  }, [overview.curvePoints]);

  // Drawdown Underwater SVG Geometry (0.0% at top baseline, smooth cubic bezier)
  const drawdownSvg = useMemo(() => {
    const pts = drawdownData.points;
    const w = 640;
    const h = 260;
    const padLeft = 46;
    const padRight = 16;
    const padTop = 20;
    const padBottom = 26;
    const domainMin = Math.min(-1, drawdownData.maxDrawdownPercent * 1.2);
    const domainSpan = Math.max(1, 0 - domainMin);
    const plotW = w - padLeft - padRight;
    const plotH = h - padTop - padBottom;

    const yForDd = (ddPct: number) => padTop + ((0 - ddPct) / domainSpan) * plotH;

    const coords = pts.map((p, idx) => {
      const x = pts.length === 1 ? padLeft + plotW / 2 : padLeft + (idx / (pts.length - 1)) * plotW;
      const y = yForDd(p.drawdownPercent);
      return { x, y, ...p };
    });

    const lineD = buildSmoothCurvePath(coords);
    const areaD =
      coords.length > 1
        ? `${lineD} L ${coords[coords.length - 1].x.toFixed(1)} ${padTop.toFixed(1)} L ${coords[0].x.toFixed(1)} ${padTop.toFixed(1)} Z`
        : '';

    const maxCoordY = coords.reduce((acc, c) => Math.max(acc, c.y), padTop);
    const gradEndY = maxCoordY > padTop + 4 ? maxCoordY : h - padBottom;

    const ticks = [
      { value: 0, label: '0.0%', y: yForDd(0) },
      { value: domainMin / 3, label: `${(domainMin / 3).toFixed(1)}%`, y: yForDd(domainMin / 3) },
      {
        value: (domainMin * 2) / 3,
        label: `${((domainMin * 2) / 3).toFixed(1)}%`,
        y: yForDd((domainMin * 2) / 3),
      },
      { value: domainMin, label: `${domainMin.toFixed(1)}%`, y: yForDd(domainMin) },
    ];

    return { w, h, padLeft, padRight, padTop, padBottom, coords, lineD, areaD, gradEndY, ticks };
  }, [drawdownData]);

  // Donut Geometry
  const donutData = useMemo(() => {
    const totalCount = analytics.pairs.reduce((s, p) => s + p.count, 0);
    const radius = 58;
    const circumference = 2 * Math.PI * radius;
    let offset = 0;
    const slices = analytics.pairs.map((p, idx) => {
      const fraction = totalCount > 0 ? p.count / totalCount : 0;
      const dash = fraction * circumference;
      const slice = {
        ...p,
        sharePct: fraction * 100,
        color: DONUT_COLORS[idx % DONUT_COLORS.length],
        dash,
        offset,
      };
      offset += dash;
      return slice;
    });
    return { totalCount, radius, circumference, slices };
  }, [analytics.pairs]);

  const activePair = hoveredPair ?? focusedPair;
  const focusedSlice =
    donutData.slices.find((s) => s.pair === activePair) ?? null;

  // Calendar grid generation
  const calendarCells = useMemo(() => {
    const firstDay = new Date(calCursor.year, calCursor.month, 1);
    const startWeekday = firstDay.getDay(); // 0 Sun
    const daysInMonth = new Date(calCursor.year, calCursor.month + 1, 0).getDate();
    const cells: ({ day: number; key: string } | null)[] = [];
    for (let i = 0; i < startWeekday; i++) cells.push(null);
    for (let d = 1; d <= daysInMonth; d++) {
      const key = `${calCursor.year}-${String(calCursor.month + 1).padStart(2, '0')}-${String(
        d
      ).padStart(2, '0')}`;
      cells.push({ day: d, key });
    }
    return cells;
  }, [calCursor]);

  const calMonthLabel = new Date(calCursor.year, calCursor.month, 1).toLocaleDateString('en-US', {
    month: 'long',
    year: 'numeric',
  });

  const shiftMonth = (delta: number) => {
    setSelectedDayKey(null);
    setCalCursor((prev) => {
      const next = new Date(prev.year, prev.month + delta, 1);
      return { year: next.getFullYear(), month: next.getMonth() };
    });
  };

  const selectedDayInfo = selectedDayKey ? psychology.dayMap.get(selectedDayKey) : null;

  const handleRunPortfolioCoach = useCallback(
    () => analyzePortfolioWithAiCoach(data, closedTrades),
    [data, closedTrades]
  );

  return (
    <div className="flex flex-col gap-4 lg:min-h-[calc(100vh-3rem)]">
      {/* Single-Row Header: Overview | Analytics | Psychology + Filter + Inline Filters */}
      <div className="relative z-30 flex flex-wrap items-center gap-2 shrink-0">
        <div className="inline-flex rounded-full bg-[#22222A] border border-white/[0.08] p-1 overflow-x-auto obsidian-scroll">
          {(
            [
              { id: 'OVERVIEW', label: t(lang, 'overview') },
              { id: 'ANALYTICS', label: t(lang, 'analytics') },
              { id: 'PSYCHOLOGY', label: t(lang, 'psychology') },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSubTab(tab.id)}
              className={`relative px-3.5 py-1.5 rounded-full text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                subTab === tab.id
                  ? 'text-[#09090B]'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              {subTab === tab.id && (
                <motion.div
                  layoutId="recap-subtab-pill"
                  layoutDependency={subTab}
                  transition={obsidianSpring}
                  className="absolute inset-0 rounded-full bg-[#F4F4F5]"
                />
              )}
              <span className="relative z-10">{tab.label}</span>
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={() => setShowFilters((v) => !v)}
          aria-expanded={showFilters}
          className={`tap-press relative p-2.5 rounded-full border transition-colors shrink-0 cursor-pointer ${
            showFilters || activeFilterCount > 0
              ? 'bg-[#F4F4F5] text-[#09090B] border-transparent'
              : 'bg-[#22222A] border-white/[0.08] text-zinc-300 hover:text-white'
          }`}
          aria-label="Filter recap"
        >
          <SlidersHorizontal className="h-4 w-4" />
          {activeFilterCount > 0 && (
            <span className="absolute -top-1 -right-1 h-4 w-4 rounded-full bg-emerald-500 text-[#09090B] font-num text-[10px] font-bold flex items-center justify-center">
              {activeFilterCount}
            </span>
          )}
        </button>

        {/* Inline Horizontal Borderless Filter Controls */}
        <AnimatePresence initial={false}>
          {showFilters && (
            <motion.div
              key="recap-inline-filters"
              initial={{ opacity: 0, x: -10 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -10 }}
              transition={{ duration: 0.16, ease: 'easeOut' }}
              className="flex flex-wrap items-center gap-2"
            >
              <ObsidianSelect
                value={accountFilter}
                onChange={setAccountFilter}
                ariaLabel="Filter by account"
                options={[
                  { value: 'ALL', label: t(lang, 'allAccounts') },
                  ...data.accounts.map((acc) => ({ value: acc.id, label: acc.name })),
                ]}
              />

              <ObsidianSelect
                value={marketFilter}
                onChange={(v) => setMarketFilter(v as 'ALL' | 'FUTURE' | 'SPOT')}
                ariaLabel="Filter by market"
                options={[
                  { value: 'ALL', label: 'All Markets' },
                  { value: 'FUTURE', label: 'Future' },
                  { value: 'SPOT', label: 'Spot' },
                ]}
              />

              <ObsidianSelect
                value={dateFilter}
                onChange={(v) => setDateFilter(v as DateRangeFilter)}
                ariaLabel="Filter by date range"
                options={[
                  { value: 'ALL', label: 'All Time' },
                  { value: '7D', label: 'Last 7 Days' },
                  { value: '30D', label: 'Last 30 Days' },
                  { value: '90D', label: 'Last 90 Days' },
                  { value: 'YTD', label: 'Year to Date' },
                ]}
              />

              <ObsidianSelect
                value={tagFilter}
                onChange={setTagFilter}
                ariaLabel="Filter by tag"
                options={[
                  { value: 'ALL', label: t(lang, 'allTags') },
                  ...data.tradeTags.map((tg) => ({ value: tg.name, label: tg.name })),
                ]}
              />

              {activeFilterCount > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setAccountFilter('ALL');
                    setMarketFilter('ALL');
                    setDateFilter('ALL');
                    setTagFilter('ALL');
                  }}
                  className="tap-press px-2 py-1.5 rounded-xl text-xs font-medium text-zinc-400 hover:text-[#F4F4F5] hover:bg-[#22222A] transition-colors cursor-pointer"
                >
                  Reset
                </button>
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* ==================== OVERVIEW ==================== */}
      {subTab === 'OVERVIEW' && (
        <div key="overview" className="flex flex-col gap-4 lg:flex-1">
          {/* Row 1: Unified 5-Column KPI Strip (Ending Balance + 4 Core KPIs) */}
          <KpiSheenBar
            {...bentoMotion(0.0)}
            className="rounded-2xl bg-[#1A1A20] border border-white/[0.10] grid grid-cols-2 lg:grid-cols-5 lg:divide-x divide-white/[0.08] overflow-hidden shrink-0"
          >
            {/* Ending Balance */}
            <div className="col-span-2 lg:col-span-1 p-4 min-w-0 border-b border-white/[0.08] lg:border-b-0">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs text-zinc-400">{t(lang, 'endingBalance')}</span>
                <span
                  className={`font-num text-[11px] font-semibold px-2 py-0.5 rounded-full shrink-0 ${
                    overview.netReturnPct >= 0
                      ? 'bg-emerald-500/15 text-emerald-400'
                      : 'bg-rose-500/15 text-rose-400'
                  }`}
                >
                  {formatPercent(overview.netReturnPct)}
                </span>
              </div>
              <div className="font-num text-xl font-bold text-[#F4F4F5] tracking-tight mt-1 truncate">
                <AnimatedNumber
                  value={overview.endingBalance}
                  privacyMode={privacyMode}
                  format={(v) => formatMoney(v, currency, privacyMode)}
                />
              </div>
              <div className="font-num text-[11px] text-zinc-400 mt-0.5">
                {formatR(overview.totalR)}
              </div>
            </div>

            {/* Starting Balance */}
            <div className="p-4 min-w-0 border-b border-r border-white/[0.08] lg:border-b-0 lg:border-r-0">
              <div className="text-xs text-zinc-400">{t(lang, 'startingBalance')}</div>
              <div className="font-num text-xl font-bold text-[#F4F4F5] mt-1 truncate">
                <AnimatedNumber
                  value={overview.startingBalance}
                  privacyMode={privacyMode}
                  format={(v) => formatMoney(v, currency, privacyMode)}
                />
              </div>
              <div className="font-num text-[11px] text-zinc-500 mt-0.5">
                {filteredTrades.length} total trades
              </div>
            </div>

            {/* Total Gain/Loss */}
            <div className="p-4 min-w-0 border-b border-white/[0.08] lg:border-b-0">
              <div className="text-xs text-zinc-400">{t(lang, 'totalGainLoss')}</div>
              <div
                className={`font-num text-xl font-bold mt-1 truncate ${
                  overview.totalGainLoss > 0
                    ? 'text-emerald-400'
                    : overview.totalGainLoss < 0
                    ? 'text-rose-400'
                    : 'text-[#F4F4F5]'
                }`}
              >
                <AnimatedNumber
                  value={overview.totalGainLoss}
                  privacyMode={privacyMode}
                  format={(v) => formatMoney(v, currency, privacyMode, { signed: true })}
                />
              </div>
              <div className="font-num text-[11px] text-zinc-500 mt-0.5">
                Net {formatPercent(overview.netReturnPct)}
              </div>
            </div>

            {/* Win Rate */}
            <div className="p-4 min-w-0 border-r border-white/[0.08] lg:border-r-0">
              <div className="text-xs text-zinc-400">{t(lang, 'winRate')}</div>
              <div className="font-num text-xl font-bold text-[#F4F4F5] mt-1">
                <AnimatedNumber
                  value={overview.winRate}
                  format={(v) => `${v.toFixed(1)}%`}
                />
              </div>
              <div className="font-num text-[11px] text-zinc-500 mt-0.5">
                {overview.winCount}W · {overview.lossCount}L · {overview.bepCount}BE
              </div>
            </div>

            {/* Profit Factor */}
            <div className="p-4 min-w-0">
              <div className="text-xs text-zinc-400">{t(lang, 'profitFactor')}</div>
              <div
                className={`font-num text-xl font-bold mt-1 ${
                  overview.profitFactor >= 1.5
                    ? 'text-emerald-400'
                    : overview.profitFactor >= 1.0
                    ? 'text-amber-400'
                    : 'text-rose-400'
                }`}
              >
                {overview.profitFactor === Infinity ? (
                  '∞'
                ) : (
                  <AnimatedNumber
                    value={overview.profitFactor}
                    format={(v) => v.toFixed(2)}
                  />
                )}
              </div>
              <div className="font-num text-[11px] text-zinc-500 mt-0.5">
                Exp {formatR(overview.avgR)}
              </div>
            </div>
          </KpiSheenBar>

          {/* Row 2: Side-by-Side 12-Column Split (Account Balance Curve + Statistics) */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch lg:flex-1">
            {/* Left (7 cols): Account Balance Curve / Drawdown Underwater Chart */}
            <motion.div
              {...bentoMotion(0.14)}
              className="lg:col-span-7 rounded-3xl bg-[#141419] border border-white/[0.08] p-4 flex flex-col gap-2.5 lg:h-full"
            >
              <div className="flex items-center justify-between gap-2 flex-wrap shrink-0">
                <div className="flex items-center gap-2.5">
                  <div className="flex items-center gap-2">
                    <h3 className="text-sm font-semibold text-[#F4F4F5]">
                      {lang === 'ID' ? 'Saldo Akun' : 'Account Balance'}
                    </h3>
                    <button
                      type="button"
                      onClick={() => setAiCoachOpen(true)}
                      title="AI Coach Analysis (up to 25 closed trades)"
                      aria-label="Open AI Coach Analysis"
                      className="h-7 w-7 rounded-full bg-[#22222A] border border-white/[0.12] text-[#F4F4F5] hover:bg-[#F4F4F5] hover:text-[#09090B] flex items-center justify-center transition-colors cursor-pointer"
                    >
                      <Sparkles className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <div
                    className="inline-flex items-center rounded-full bg-[#22222A] p-0.5 border border-white/[0.08]"
                    role="tablist"
                    aria-label="Chart mode"
                  >
                    <button
                      type="button"
                      role="tab"
                      aria-selected={curveMode === 'RETURN_PCT'}
                      onClick={() => setCurveMode('RETURN_PCT')}
                      className={`relative px-2.5 py-0.5 rounded-full text-[11px] font-semibold transition-colors cursor-pointer ${
                        curveMode === 'RETURN_PCT'
                          ? 'text-[#09090B]'
                          : 'text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      {curveMode === 'RETURN_PCT' && (
                        <motion.div
                          layoutId="recap-curve-pill"
                          layoutDependency={curveMode}
                          transition={obsidianSpring}
                          className="absolute inset-0 rounded-full bg-[#F4F4F5]"
                        />
                      )}
                      <span className="relative z-10">Return</span>
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={curveMode === 'DRAWDOWN'}
                      onClick={() => setCurveMode('DRAWDOWN')}
                      className={`relative px-2.5 py-0.5 rounded-full text-[11px] font-semibold transition-colors cursor-pointer ${
                        curveMode === 'DRAWDOWN'
                          ? 'text-[#09090B]'
                          : 'text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      {curveMode === 'DRAWDOWN' && (
                        <motion.div
                          layoutId="recap-curve-pill"
                          layoutDependency={curveMode}
                          transition={obsidianSpring}
                          className="absolute inset-0 rounded-full bg-[#F4F4F5]"
                        />
                      )}
                      <span className="relative z-10">Drawdown</span>
                    </button>
                  </div>
                </div>

                {(() => {
                  const isReturn = curveMode === 'RETURN_PCT';
                  const coords = isReturn ? returnPctSvg.coords : drawdownSvg.coords;
                  const activeIdx =
                    hoverPointIdx !== null && coords[hoverPointIdx]
                      ? hoverPointIdx
                      : coords.length - 1;
                  const pt = coords[activeIdx];
                  if (!pt) return null;

                  const deltaVal = isReturn
                    ? (pt as (typeof returnPctSvg.coords)[number]).delta
                    : (pt as (typeof drawdownSvg.coords)[number]).drawdownDollar;
                  const dateStr = formatDayMonth(pt.time);
                  const deltaStr =
                    deltaVal === 0 && !privacyMode
                      ? `+${formatMoney(0, currency, false)}`
                      : formatMoney(deltaVal, currency, privacyMode, { signed: true });
                  const deltaColor = isReturn
                    ? deltaVal > 0
                      ? 'text-emerald-400'
                      : deltaVal < 0
                      ? 'text-rose-400'
                      : 'text-zinc-400'
                    : deltaVal < 0
                    ? 'text-rose-400'
                    : 'text-zinc-400';

                  return (
                    <div className="flex flex-col items-end text-right shrink-0">
                      <div className="font-mono text-sm font-semibold text-white tabular-nums leading-tight">
                        {formatMoney(pt.balance, currency, privacyMode)}
                      </div>
                      <div className={`font-mono text-xs tabular-nums leading-tight mt-0.5 ${deltaColor}`}>
                        {dateStr} ({deltaStr})
                      </div>
                    </div>
                  );
                })()}
              </div>

              <div className="relative flex-1 flex items-center rounded-2xl bg-transparent border-0 p-2 min-h-[260px] lg:min-h-[380px] overflow-x-auto obsidian-scroll">
                {closedTrades.length === 0 ? (
                  <div className="w-full flex items-center justify-center py-8">
                    <EmptyStateCandles
                      title="No Closed Trades Found"
                      subtitle="Try clearing filters or closing a trade to plot your curve."
                    />
                  </div>
                ) : curveMode === 'RETURN_PCT' ? (
                  <>
                    <svg
                      viewBox={`0 0 ${returnPctSvg.w} ${returnPctSvg.h}`}
                      className="w-full h-56 lg:h-full lg:min-h-[340px] overflow-visible"
                      onMouseLeave={() => setHoverPointIdx(null)}
                    >
                      <defs>
                        <linearGradient
                          id="returnPosGrad"
                          gradientUnits="userSpaceOnUse"
                          x1="0"
                          y1={returnPctSvg.padTop}
                          x2="0"
                          y2={returnPctSvg.zeroY}
                        >
                          <stop offset="0%" stopColor="#10B981" stopOpacity="0.24" />
                          <stop offset="100%" stopColor="#10B981" stopOpacity="0.01" />
                        </linearGradient>
                        <linearGradient
                          id="returnNegGrad"
                          gradientUnits="userSpaceOnUse"
                          x1="0"
                          y1={returnPctSvg.zeroY}
                          x2="0"
                          y2={returnPctSvg.h - returnPctSvg.padBottom}
                        >
                          <stop offset="0%" stopColor="#F43F5E" stopOpacity="0.01" />
                          <stop offset="100%" stopColor="#F43F5E" stopOpacity="0.24" />
                        </linearGradient>
                        <clipPath id="returnAboveZero">
                          <rect x="0" y="0" width={returnPctSvg.w} height={returnPctSvg.zeroY} />
                        </clipPath>
                        <clipPath id="returnBelowZero">
                          <rect
                            x="0"
                            y={returnPctSvg.zeroY}
                            width={returnPctSvg.w}
                            height={Math.max(0, returnPctSvg.h - returnPctSvg.zeroY)}
                          />
                        </clipPath>
                      </defs>

                      {/* 4 subtle horizontal hairline gridlines + Y-axis labels */}
                      {returnPctSvg.ticks.map((tk) => (
                        <g key={`${tk.label}_${tk.y.toFixed(1)}`}>
                          <line
                            x1={returnPctSvg.padLeft}
                            x2={returnPctSvg.w - returnPctSvg.padRight}
                            y1={tk.y}
                            y2={tk.y}
                            stroke="rgba(255,255,255,0.06)"
                            strokeWidth="1"
                          />
                          <text
                            x={returnPctSvg.padLeft - 6}
                            y={tk.y + 3}
                            textAnchor="end"
                            fill={tk.isZero ? '#A1A1AA' : '#71717A'}
                            fontSize="10"
                            className="font-num"
                          >
                            {tk.label}
                          </text>
                        </g>
                      ))}
                      {returnPctSvg.showExtraZeroLine && (
                        <line
                          x1={returnPctSvg.padLeft}
                          x2={returnPctSvg.w - returnPctSvg.padRight}
                          y1={returnPctSvg.zeroY}
                          y2={returnPctSvg.zeroY}
                          stroke="rgba(255,255,255,0.14)"
                          strokeDasharray="3 3"
                          strokeWidth="1"
                        />
                      )}

                      {/* Split Area Fill: Emerald above 0%, Rose below 0% */}
                      {returnPctSvg.areaD && (
                        <>
                          <motion.path
                            key={`return-pos-area-${returnPctSvg.coords.length}`}
                            d={returnPctSvg.areaD}
                            fill="url(#returnPosGrad)"
                            clipPath="url(#returnAboveZero)"
                            initial={{ opacity: 0 }}
                            animate={{ opacity: 1 }}
                            transition={{ duration: 0.45, delay: 0.1, ease: 'easeOut' }}
                          />
                          <motion.path
                            key={`return-neg-area-${returnPctSvg.coords.length}`}
                            d={returnPctSvg.areaD}
                            fill="url(#returnNegGrad)"
                            clipPath="url(#returnBelowZero)"
                            initial={{ opacity: 0 }}
                            animate={{ opacity: 1 }}
                            transition={{ duration: 0.45, delay: 0.1, ease: 'easeOut' }}
                          />
                        </>
                      )}

                      {/* Split Smooth Cubic Bezier Stroke Line: Emerald above 0%, Rose below 0% */}
                      <motion.path
                        key={`return-pos-line-${returnPctSvg.coords.length}`}
                        d={returnPctSvg.lineD}
                        fill="none"
                        stroke="#10B981"
                        strokeWidth={2.5}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        clipPath="url(#returnAboveZero)"
                        initial={{ pathLength: 0 }}
                        animate={{ pathLength: 1 }}
                        transition={{ duration: 0.52, ease: 'easeOut' }}
                      />
                      <motion.path
                        key={`return-neg-line-${returnPctSvg.coords.length}`}
                        d={returnPctSvg.lineD}
                        fill="none"
                        stroke="#F43F5E"
                        strokeWidth={2.5}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        clipPath="url(#returnBelowZero)"
                        initial={{ pathLength: 0 }}
                        animate={{ pathLength: 1 }}
                        transition={{ duration: 0.52, ease: 'easeOut' }}
                      />

                      {/* X-axis Start / Midpoint Date / End Date labels */}
                      {(() => {
                        const cs = returnPctSvg.coords;
                        if (cs.length === 0) return null;
                        const lastIdx = cs.length - 1;
                        const midIdx = Math.floor(lastIdx / 2);
                        const labelY = returnPctSvg.h - 6;
                        return (
                          <g>
                            <text
                              x={cs[0].x}
                              y={labelY}
                              textAnchor={cs.length === 1 ? 'middle' : 'start'}
                              fill="#71717A"
                              fontSize="10"
                              className="font-num"
                            >
                              Start
                            </text>
                            {cs.length >= 3 && (
                              <text
                                x={cs[midIdx].x}
                                y={labelY}
                                textAnchor="middle"
                                fill="#71717A"
                                fontSize="10"
                                className="font-num"
                              >
                                {formatDayMonth(cs[midIdx].time)}
                              </text>
                            )}
                            {cs.length >= 2 && (
                              <text
                                x={cs[lastIdx].x}
                                y={labelY}
                                textAnchor="end"
                                fill="#71717A"
                                fontSize="10"
                                className="font-num"
                              >
                                {formatDayMonth(cs[lastIdx].time)}
                              </text>
                            )}
                          </g>
                        );
                      })()}

                      {(() => {
                        const hitW =
                          returnPctSvg.coords.length > 1
                            ? Math.max(
                                24,
                                (returnPctSvg.w - returnPctSvg.padLeft - returnPctSvg.padRight) /
                                  (returnPctSvg.coords.length - 1)
                              )
                            : returnPctSvg.w;
                        return returnPctSvg.coords.map((pt, idx) => (
                          <g key={`ret_${pt.time}_${idx}`}>
                            {hoverPointIdx === idx && (
                              <>
                                <line
                                  x1={pt.x}
                                  x2={pt.x}
                                  y1={returnPctSvg.padTop}
                                  y2={returnPctSvg.h - returnPctSvg.padBottom}
                                  stroke="rgba(255,255,255,0.22)"
                                  strokeDasharray="3 3"
                                  strokeWidth="1"
                                />
                                <circle
                                  cx={pt.x}
                                  cy={pt.y}
                                  r={4.5}
                                  fill="#FFFFFF"
                                  stroke="#141419"
                                  strokeWidth="2"
                                />
                              </>
                            )}
                            <rect
                              x={pt.x - hitW / 2}
                              y={0}
                              width={hitW}
                              height={returnPctSvg.h}
                              fill="transparent"
                              className="cursor-pointer"
                              onMouseEnter={() => setHoverPointIdx(idx)}
                              onClick={() => setHoverPointIdx(idx)}
                            />
                          </g>
                        ));
                      })()}
                    </svg>

                    {/* Clean Floating Hover Tooltip for Cumulative Return % Chart */}
                    {hoverPointIdx !== null && returnPctSvg.coords[hoverPointIdx] && (() => {
                      const pt = returnPctSvg.coords[hoverPointIdx];
                      const leftPct = Math.min(80, Math.max(20, (pt.x / returnPctSvg.w) * 100));
                      return (
                        <div
                          className="pointer-events-none absolute bottom-3 z-10 -translate-x-1/2 rounded-xl bg-[#1A1A20]/95 border border-white/[0.12] shadow-xl px-3 py-2 backdrop-blur-md min-w-[172px]"
                          style={{ left: `${leftPct}%` }}
                        >
                          <div className="flex items-center justify-between gap-3 text-[11px] text-zinc-400">
                            <span className="inline-flex items-center gap-1.5 min-w-0">
                              {pt.tradeNumber !== undefined && (
                                <TradeNumberBadge number={pt.tradeNumber} size="xs" />
                              )}
                              <span className="truncate max-w-[96px]">
                                {pt.tradeNumber !== undefined ? <PairLabel pair={pt.label} /> : pt.label}
                              </span>
                            </span>
                            <span className="font-num shrink-0">{formatShortDate(pt.time)}</span>
                          </div>
                          <div className="mt-1.5 space-y-0.5 font-num text-xs">
                            <div className="flex items-center justify-between gap-3">
                              <span className="text-zinc-500">Cumulative</span>
                              <span
                                className={`font-semibold ${
                                  pt.cumulativeReturnPct >= 0 ? 'text-emerald-400' : 'text-rose-400'
                                }`}
                              >
                                {pt.cumulativeReturnPct > 0 ? '+' : ''}
                                {pt.cumulativeReturnPct.toFixed(2)}%
                              </span>
                            </div>
                            <div className="flex items-center justify-between gap-3">
                              <span className="text-zinc-500">Change</span>
                              <span
                                className={`font-semibold ${
                                  pt.stepChangePct >= 0 ? 'text-emerald-400' : 'text-rose-400'
                                }`}
                              >
                                {pt.stepChangePct > 0 ? '+' : ''}
                                {pt.stepChangePct.toFixed(2)}%
                              </span>
                            </div>
                            <div className="flex items-center justify-between gap-3">
                              <span className="text-zinc-500">Capital</span>
                              <span className="font-semibold text-[#F4F4F5]">
                                {formatMoney(pt.balance, currency, privacyMode)}
                              </span>
                            </div>
                          </div>
                        </div>
                      );
                    })()}
                  </>
                ) : (
                  <>
                    <svg
                      viewBox={`0 0 ${drawdownSvg.w} ${drawdownSvg.h}`}
                      className="w-full h-56 lg:h-full lg:min-h-[340px] overflow-visible"
                      onMouseLeave={() => setHoverPointIdx(null)}
                    >
                      <defs>
                        <linearGradient
                          id="drawdownGrad"
                          gradientUnits="userSpaceOnUse"
                          x1="0"
                          y1={drawdownSvg.padTop}
                          x2="0"
                          y2={drawdownSvg.gradEndY}
                        >
                          <stop offset="0%" stopColor="#F43F5E" stopOpacity="0.01" />
                          <stop offset="100%" stopColor="#F43F5E" stopOpacity="0.24" />
                        </linearGradient>
                      </defs>

                      {/* 4 subtle horizontal hairline gridlines + Y-axis labels */}
                      {drawdownSvg.ticks.map((tk, i) => (
                        <g key={`${tk.label}_${i}`}>
                          <line
                            x1={drawdownSvg.padLeft}
                            x2={drawdownSvg.w - drawdownSvg.padRight}
                            y1={tk.y}
                            y2={tk.y}
                            stroke="rgba(255,255,255,0.06)"
                            strokeWidth="1"
                          />
                          <text
                            x={drawdownSvg.padLeft - 6}
                            y={tk.y + 3}
                            textAnchor="end"
                            fill={i === 0 ? '#A1A1AA' : '#71717A'}
                            fontSize="10"
                            className="font-num"
                          >
                            {tk.label}
                          </text>
                        </g>
                      ))}

                      {drawdownSvg.areaD && (
                        <motion.path
                          key={`dd-area-${drawdownSvg.coords.length}`}
                          d={drawdownSvg.areaD}
                          fill="url(#drawdownGrad)"
                          initial={{ opacity: 0 }}
                          animate={{ opacity: 1 }}
                          transition={{ duration: 0.45, delay: 0.1, ease: 'easeOut' }}
                        />
                      )}
                      <motion.path
                        key={`dd-line-${drawdownSvg.coords.length}`}
                        d={drawdownSvg.lineD}
                        fill="none"
                        stroke="#F43F5E"
                        strokeWidth={2.5}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        initial={{ pathLength: 0 }}
                        animate={{ pathLength: 1 }}
                        transition={{ duration: 0.52, ease: 'easeOut' }}
                      />

                      {/* X-axis Start / Midpoint Date / End Date labels */}
                      {(() => {
                        const cs = drawdownSvg.coords;
                        if (cs.length === 0) return null;
                        const lastIdx = cs.length - 1;
                        const midIdx = Math.floor(lastIdx / 2);
                        const labelY = drawdownSvg.h - 6;
                        return (
                          <g>
                            <text
                              x={cs[0].x}
                              y={labelY}
                              textAnchor={cs.length === 1 ? 'middle' : 'start'}
                              fill="#71717A"
                              fontSize="10"
                              className="font-num"
                            >
                              Start
                            </text>
                            {cs.length >= 3 && (
                              <text
                                x={cs[midIdx].x}
                                y={labelY}
                                textAnchor="middle"
                                fill="#71717A"
                                fontSize="10"
                                className="font-num"
                              >
                                {formatDayMonth(cs[midIdx].time)}
                              </text>
                            )}
                            {cs.length >= 2 && (
                              <text
                                x={cs[lastIdx].x}
                                y={labelY}
                                textAnchor="end"
                                fill="#71717A"
                                fontSize="10"
                                className="font-num"
                              >
                                {formatDayMonth(cs[lastIdx].time)}
                              </text>
                            )}
                          </g>
                        );
                      })()}

                      {(() => {
                        const hitW =
                          drawdownSvg.coords.length > 1
                            ? Math.max(
                                24,
                                (drawdownSvg.w - drawdownSvg.padLeft - drawdownSvg.padRight) /
                                  (drawdownSvg.coords.length - 1)
                              )
                            : drawdownSvg.w;
                        return drawdownSvg.coords.map((pt, idx) => (
                          <g key={`dd_${pt.time}_${idx}`}>
                            {hoverPointIdx === idx && (
                              <>
                                <line
                                  x1={pt.x}
                                  x2={pt.x}
                                  y1={drawdownSvg.padTop}
                                  y2={drawdownSvg.h - drawdownSvg.padBottom}
                                  stroke="rgba(255,255,255,0.22)"
                                  strokeDasharray="3 3"
                                  strokeWidth="1"
                                />
                                <circle
                                  cx={pt.x}
                                  cy={pt.y}
                                  r={4.5}
                                  fill="#FFFFFF"
                                  stroke="#141419"
                                  strokeWidth="2"
                                />
                              </>
                            )}
                            <rect
                              x={pt.x - hitW / 2}
                              y={0}
                              width={hitW}
                              height={drawdownSvg.h}
                              fill="transparent"
                              className="cursor-pointer"
                              onMouseEnter={() => setHoverPointIdx(idx)}
                              onClick={() => setHoverPointIdx(idx)}
                            />
                          </g>
                        ));
                      })()}
                    </svg>

                    {/* Clean hover tooltip for Drawdown Underwater Chart */}
                    {hoverPointIdx !== null && drawdownSvg.coords[hoverPointIdx] && (() => {
                      const pt = drawdownSvg.coords[hoverPointIdx];
                      const leftPct = Math.min(82, Math.max(18, (pt.x / drawdownSvg.w) * 100));
                      return (
                        <div
                          className="pointer-events-none absolute bottom-3 z-10 -translate-x-1/2 rounded-xl bg-[#1A1A20]/95 border border-white/[0.12] shadow-xl px-3 py-2 backdrop-blur-md min-w-[152px]"
                          style={{ left: `${leftPct}%` }}
                        >
                          <div className="flex items-center justify-between gap-3 text-[11px] text-zinc-400">
                            <span className="inline-flex items-center gap-1.5 min-w-0">
                              {pt.tradeNumber !== undefined && (
                                <TradeNumberBadge number={pt.tradeNumber} size="xs" />
                              )}
                              <span className="truncate max-w-[96px]">
                                {pt.tradeNumber !== undefined ? <PairLabel pair={pt.label} /> : pt.label}
                              </span>
                            </span>
                            <span className="font-num shrink-0">{formatShortDate(pt.time)}</span>
                          </div>
                          <div className="mt-1.5 space-y-0.5 font-num text-xs">
                            <div className="flex items-center justify-between gap-3">
                              <span className="text-zinc-500">Drawdown (%)</span>
                              <span className="font-semibold text-[#F43F5E]">
                                {pt.drawdownPercent.toFixed(2)}%
                              </span>
                            </div>
                            <div className="flex items-center justify-between gap-3">
                              <span className="text-zinc-500">Drawdown ($)</span>
                              <span className="font-semibold text-[#F43F5E]">
                                {formatMoney(pt.drawdownDollar, currency, privacyMode, {
                                  signed: true,
                                })}
                              </span>
                            </div>
                          </div>
                        </div>
                      );
                    })()}
                  </>
                )}
              </div>
            </motion.div>

            {/* Right (5 cols): Symmetrical Unified Statistics */}
            <motion.div
              {...bentoMotion(0.18)}
              className="lg:col-span-5 bg-[#141419] rounded-2xl border border-white/[0.06] p-4 flex flex-col lg:h-full"
            >
              <h3 className="text-xs font-mono tracking-[0.14em] text-zinc-200 uppercase mb-3">
                STATISTICS
              </h3>

              {/* Upper Unified Box */}
              <div className="bg-white/[0.02] rounded-2xl border border-white/[0.06] divide-y divide-white/[0.06] overflow-hidden">
                {/* Row 1: Outcome Bar */}
                <div className="p-3.5 space-y-2.5">
                  <div className="h-1.5 w-full rounded-full bg-white/[0.06] overflow-hidden flex">
                    {(() => {
                      const totalOutcomes =
                        overview.winCount + overview.bepCount + overview.lossCount;
                      if (totalOutcomes <= 0) return null;
                      return (
                        <motion.div
                          initial={{ scaleX: 0 }}
                          animate={{ scaleX: 1 }}
                          transition={{ duration: 0.48, delay: 0.12, ease: BENTO_EASE }}
                          style={{ transformOrigin: 'left' }}
                          className="flex h-full w-full"
                        >
                          <div
                            className="bg-emerald-500 h-full transition-[width] duration-300 ease-out"
                            style={{ width: `${(overview.winCount / totalOutcomes) * 100}%` }}
                          />
                          <div
                            className="bg-zinc-500 h-full transition-[width] duration-300 ease-out"
                            style={{ width: `${(overview.bepCount / totalOutcomes) * 100}%` }}
                          />
                          <div
                            className="bg-rose-500 h-full transition-[width] duration-300 ease-out"
                            style={{ width: `${(overview.lossCount / totalOutcomes) * 100}%` }}
                          />
                        </motion.div>
                      );
                    })()}
                  </div>
                  <div className="grid grid-cols-3 items-center text-xs font-mono tabular-nums">
                    <span className="inline-flex items-center gap-1.5 text-emerald-400">
                      <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 shrink-0" />
                      {overview.winCount} Wins
                    </span>
                    <span className="inline-flex items-center justify-center gap-1.5 text-zinc-400">
                      <span className="h-1.5 w-1.5 rounded-full bg-zinc-500 shrink-0" />
                      {overview.bepCount} BEP
                    </span>
                    <span className="inline-flex items-center justify-end gap-1.5 text-rose-400">
                      <span className="h-1.5 w-1.5 rounded-full bg-rose-500 shrink-0" />
                      {overview.lossCount} Losses
                    </span>
                  </div>
                </div>

                {/* Row 2: Avg Win | R:R | Avg Loss */}
                <div className="p-3.5 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-[11px] font-mono text-zinc-400">Avg Win</div>
                      <div className="text-sm font-mono font-semibold text-emerald-400 tabular-nums truncate">
                        {overview.avgWin > 0
                          ? formatMoney(overview.avgWin, currency, privacyMode, { signed: true })
                          : formatMoney(0, currency, privacyMode)}
                      </div>
                    </div>

                    <div className="bg-white/[0.05] px-2.5 py-0.5 rounded-lg text-[11px] font-mono text-zinc-300 shrink-0 tabular-nums">
                      R:R 1:
                      {overview.avgLoss > 0
                        ? (overview.avgWin / overview.avgLoss).toFixed(2)
                        : overview.avgWin > 0
                        ? '∞'
                        : '0.00'}
                    </div>

                    <div className="min-w-0 text-right">
                      <div className="text-[11px] font-mono text-zinc-400">Avg Loss</div>
                      <div className="text-sm font-mono font-semibold text-rose-400 tabular-nums truncate">
                        {overview.avgLoss > 0
                          ? `-${formatMoney(overview.avgLoss, currency, privacyMode)}`
                          : formatMoney(0, currency, privacyMode)}
                      </div>
                    </div>
                  </div>

                  <div className="h-1.5 w-full rounded-full bg-white/[0.06] overflow-hidden flex">
                    <motion.div
                      initial={{ scaleX: 0 }}
                      animate={{ scaleX: 1 }}
                      transition={{ duration: 0.48, delay: 0.18, ease: BENTO_EASE }}
                      style={{ transformOrigin: 'left' }}
                      className="flex h-full w-full"
                    >
                      <div
                        className="bg-emerald-500 h-full transition-[width] duration-300 ease-out"
                        style={{
                          width: `${
                            overview.avgWin + overview.avgLoss > 0
                              ? (overview.avgWin / (overview.avgWin + overview.avgLoss)) * 100
                              : 50
                          }%`,
                        }}
                      />
                      <div className="bg-rose-500 h-full flex-1" />
                    </motion.div>
                  </div>
                </div>

                {/* Row 3: Largest Win | Largest Loss */}
                <div className="p-3.5 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-[11px] font-mono text-zinc-400">Largest Win</div>
                      <div className="text-sm font-mono font-semibold text-emerald-400 tabular-nums truncate">
                        {overview.bestTrade > 0
                          ? formatMoney(overview.bestTrade, currency, privacyMode, { signed: true })
                          : formatMoney(0, currency, privacyMode)}
                      </div>
                    </div>

                    <div className="min-w-0 text-right">
                      <div className="text-[11px] font-mono text-zinc-400">Largest Loss</div>
                      <div className="text-sm font-mono font-semibold text-rose-400 tabular-nums truncate">
                        {overview.worstTrade < 0
                          ? formatMoney(overview.worstTrade, currency, privacyMode)
                          : formatMoney(0, currency, privacyMode)}
                      </div>
                    </div>
                  </div>

                  <div className="h-1.5 w-full rounded-full bg-white/[0.06] overflow-hidden flex">
                    <motion.div
                      initial={{ scaleX: 0 }}
                      animate={{ scaleX: 1 }}
                      transition={{ duration: 0.48, delay: 0.24, ease: BENTO_EASE }}
                      style={{ transformOrigin: 'left' }}
                      className="flex h-full w-full"
                    >
                      <div
                        className="bg-emerald-500 h-full transition-[width] duration-300 ease-out"
                        style={{
                          width: `${
                            overview.bestTrade + Math.abs(overview.worstTrade) > 0
                              ? (overview.bestTrade /
                                  (overview.bestTrade + Math.abs(overview.worstTrade))) *
                                100
                              : 50
                          }%`,
                        }}
                      />
                      <div className="bg-rose-500 h-full flex-1" />
                    </motion.div>
                  </div>
                </div>
              </div>

              {/* Lower Unified 2x4 Grid */}
              <div className="mt-3 bg-white/[0.02] rounded-2xl border border-white/[0.06] grid grid-cols-2 [&>*:nth-child(even)]:border-l [&>*:nth-child(n+3)]:border-t [&>*]:border-white/[0.06] overflow-hidden">
                {/* Row 1 Col 1: LONG */}
                <div className="p-3.5 min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-mono font-semibold text-emerald-400">
                      ↗ LONG
                    </span>
                    <span className="text-[11px] font-mono text-zinc-400 tabular-nums">
                      {overview.longsCount} trades
                    </span>
                  </div>
                  <div className="text-base font-mono font-semibold text-white mt-1.5 tabular-nums">
                    {overview.longWr.toFixed(0)}% WR
                  </div>
                  <div className="h-1 w-full rounded-full bg-white/[0.06] mt-2 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-emerald-500 transition-[width] duration-300 ease-out"
                      style={{ width: `${Math.min(100, Math.max(0, overview.longWr))}%` }}
                    />
                  </div>
                </div>

                {/* Row 1 Col 2: SHORT */}
                <div className="p-3.5 min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-mono font-semibold text-rose-400">
                      ↘ SHORT
                    </span>
                    <span className="text-[11px] font-mono text-zinc-400 tabular-nums">
                      {overview.shortsCount} trades
                    </span>
                  </div>
                  <div className="text-base font-mono font-semibold text-white mt-1.5 tabular-nums">
                    {overview.shortWr.toFixed(0)}% WR
                  </div>
                  <div className="h-1 w-full rounded-full bg-white/[0.06] mt-2 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-rose-500 transition-[width] duration-300 ease-out"
                      style={{ width: `${Math.min(100, Math.max(0, overview.shortWr))}%` }}
                    />
                  </div>
                </div>

                {/* Row 2 Col 1: Expectancy */}
                <div className="p-3.5 min-w-0">
                  <div className="text-[11px] font-mono text-zinc-400">Expectancy</div>
                  <div
                    className={`text-xs font-mono font-semibold mt-1 truncate tabular-nums ${
                      overview.expectancy >= 0 ? 'text-emerald-400' : 'text-rose-400'
                    }`}
                  >
                    {formatMoney(overview.expectancy, currency, privacyMode, { signed: true })} ·{' '}
                    {formatR(overview.avgR)}
                  </div>
                </div>

                {/* Row 2 Col 2: Max Drawdown */}
                <div className="p-3.5 min-w-0">
                  <div className="text-[11px] font-mono text-zinc-400">Max Drawdown</div>
                  <div className="text-xs font-mono font-semibold text-rose-400 mt-1 truncate tabular-nums">
                    {overview.maxDdPct > 0
                      ? `-${overview.maxDdPct.toFixed(2)}% · -${formatMoney(
                          overview.maxDdDollar,
                          currency,
                          privacyMode
                        )}`
                      : `0.00% · ${formatMoney(0, currency, privacyMode)}`}
                  </div>
                </div>

                {/* Row 3 Col 1: Best / Worst Streak */}
                <div className="p-3.5 min-w-0">
                  <div className="text-[11px] font-mono text-zinc-400">Best / Worst Streak</div>
                  <div className="text-xs font-mono font-semibold mt-1 tabular-nums">
                    <span className="text-emerald-400">{overview.bestStreak}W</span>
                    <span className="text-zinc-500 mx-1">/</span>
                    <span className="text-rose-400">{overview.worstStreak}L</span>
                  </div>
                </div>

                {/* Row 3 Col 2: Avg. Hold Time */}
                <div className="p-3.5 min-w-0">
                  <div className="text-[11px] font-mono text-zinc-400">Avg. Hold Time</div>
                  <div className="text-xs font-mono font-semibold text-white mt-1 tabular-nums">
                    {overview.avgHoldLabel}
                  </div>
                </div>

                {/* Row 4 Col 1: Top Strategy */}
                <div className="p-3.5 min-w-0">
                  <div className="text-[11px] font-mono text-zinc-400">Top Strategy</div>
                  <div className="text-xs font-mono font-semibold text-white truncate mt-1">
                    {overview.topStrategy}
                  </div>
                </div>

                {/* Row 4 Col 2: Top Pair */}
                <div className="p-3.5 min-w-0">
                  <div className="text-[11px] font-mono text-zinc-400">Top Pair</div>
                  <div className="text-xs font-mono font-semibold text-white truncate mt-1">
                    {overview.topPair ? <PairLabel pair={overview.topPair} /> : '—'}
                  </div>
                </div>
              </div>
            </motion.div>
          </div>
        </div>
      )}

      {/* ==================== ANALYTICS ==================== */}
      {subTab === 'ANALYTICS' && (
        <div key="analytics" className="flex flex-col gap-4 lg:flex-1">
          {/* Row 1: Gain vs. Loss (Monthly) [7 cols] + Pair Breakdown Donut [5 cols] */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch lg:flex-1 lg:min-h-[280px]">
            {/* Left (7 cols): Gain vs. Loss (Monthly) / R-Multiple Distribution / MFE */}
            <motion.div
              {...bentoMotion(0.0)}
              className="lg:col-span-7 rounded-3xl bg-[#141419] border border-white/[0.08] p-4 flex flex-col gap-3"
            >
              <div className="flex items-center justify-between gap-2 flex-wrap shrink-0">
                <div className="flex items-center gap-2.5">
                  <h3 className="text-sm font-semibold text-[#F4F4F5]">
                    {t(lang, 'gainVsLossMonthly')}
                  </h3>
                  <div
                    className="inline-flex items-center rounded-lg bg-[#22222A] p-0.5 border border-white/[0.08]"
                    role="tablist"
                    aria-label="Analytics chart mode"
                  >
                    <button
                      type="button"
                      role="tab"
                      aria-selected={analyticsChartMode === 'MONTHLY'}
                      onClick={() => {
                        setAnalyticsChartMode('MONTHLY');
                        setHoverRBucketIdx(null);
                        setHoverMfeIdx(null);
                      }}
                      className={`relative px-2.5 py-0.5 rounded-md text-[11px] font-semibold transition-colors cursor-pointer ${
                        analyticsChartMode === 'MONTHLY'
                          ? 'text-[#09090B]'
                          : 'text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      {analyticsChartMode === 'MONTHLY' && (
                        <motion.div
                          layoutId="recap-analytics-pill"
                          layoutDependency={analyticsChartMode}
                          transition={obsidianSpring}
                          className="absolute inset-0 rounded-md bg-[#F4F4F5]"
                        />
                      )}
                      <span className="relative z-10">Monthly</span>
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={analyticsChartMode === 'R_DIST'}
                      onClick={() => {
                        setAnalyticsChartMode('R_DIST');
                        setHoverMfeIdx(null);
                      }}
                      className={`relative px-2.5 py-0.5 rounded-md text-[11px] font-semibold transition-colors cursor-pointer ${
                        analyticsChartMode === 'R_DIST'
                          ? 'text-[#09090B]'
                          : 'text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      {analyticsChartMode === 'R_DIST' && (
                        <motion.div
                          layoutId="recap-analytics-pill"
                          layoutDependency={analyticsChartMode}
                          transition={obsidianSpring}
                          className="absolute inset-0 rounded-md bg-[#F4F4F5]"
                        />
                      )}
                      <span className="relative z-10">R-Dist</span>
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={analyticsChartMode === 'MFE'}
                      onClick={() => {
                        setAnalyticsChartMode('MFE');
                        setHoverRBucketIdx(null);
                      }}
                      className={`relative px-2.5 py-0.5 rounded-md text-[11px] font-semibold transition-colors cursor-pointer ${
                        analyticsChartMode === 'MFE'
                          ? 'text-[#09090B]'
                          : 'text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      {analyticsChartMode === 'MFE' && (
                        <motion.div
                          layoutId="recap-analytics-pill"
                          layoutDependency={analyticsChartMode}
                          transition={obsidianSpring}
                          className="absolute inset-0 rounded-md bg-[#F4F4F5]"
                        />
                      )}
                      <span className="relative z-10">MFE</span>
                    </button>
                  </div>
                </div>

                {analyticsChartMode === 'MONTHLY' ? (
                  <div className="flex items-center gap-3 text-[11px]">
                    <span className="inline-flex items-center gap-1.5 text-emerald-400">
                      <span className="h-2 w-2 rounded-xs bg-emerald-500" />
                      Gain
                    </span>
                    <span className="inline-flex items-center gap-1.5 text-rose-400">
                      <span className="h-2 w-2 rounded-xs bg-rose-500" />
                      Loss
                    </span>
                  </div>
                ) : analyticsChartMode === 'R_DIST' ? (
                  <span
                    className={`font-num text-xs font-semibold ${
                      rDistribution.avgR > 0
                        ? 'text-emerald-400'
                        : rDistribution.avgR < 0
                        ? 'text-[#F43F5E]'
                        : 'text-zinc-300'
                    }`}
                  >
                    Avg R: {formatR(rDistribution.avgR)}
                  </span>
                ) : (
                  <span
                    className={`font-num text-xs font-semibold ${
                      !mfeEfficiency.hasCapturable
                        ? 'text-zinc-500'
                        : mfeEfficiency.avgCapturePct >= 65
                        ? 'text-[#10B981]'
                        : mfeEfficiency.avgCapturePct >= 40
                        ? 'text-[#F59E0B]'
                        : 'text-[#F43F5E]'
                    }`}
                  >
                    Avg Capture:{' '}
                    {mfeEfficiency.hasCapturable
                      ? `${mfeEfficiency.avgCapturePct.toFixed(0)}%`
                      : '0%'}
                  </span>
                )}
              </div>

              {analyticsChartMode === 'MONTHLY' ? (
                analytics.monthlyBars.length === 0 ? (
                  <div className="flex-1 min-h-[210px] lg:h-full flex items-center justify-center rounded-2xl bg-[#0D0D11] border border-white/[0.06] px-6">
                    <EmptyStateCandles
                      compact
                      title="No Monthly Data Found"
                      subtitle="Try clearing filters or broadening the date range."
                    />
                  </div>
                ) : (
                  <div className="flex-1 flex items-end justify-around gap-3 h-[210px] lg:h-full lg:min-h-[210px] pt-5 px-3 rounded-2xl bg-[#0D0D11] border border-white/[0.06] overflow-x-auto obsidian-scroll">
                    {(() => {
                      const maxVal = Math.max(
                        1,
                        ...analytics.monthlyBars.flatMap((m) => [m.gain, m.loss])
                      );
                      return analytics.monthlyBars.map((m, idx) => (
                        <div
                          key={m.label}
                          className="flex flex-col items-center gap-2 flex-1 max-w-[76px] h-full justify-end pb-2.5"
                        >
                          <div className="flex items-end gap-1.5 flex-1 w-full justify-center">
                            <motion.div
                              initial={{ scaleY: 0, opacity: 0.4 }}
                              animate={{ scaleY: 1, opacity: 1 }}
                              transition={{
                                delay: Math.min(idx * 0.025, 0.25),
                                duration: 0.35,
                                ease: 'easeOut',
                              }}
                              className="w-4 rounded-t-md bg-emerald-500/90"
                              style={{
                                height: `${Math.max(4, (m.gain / maxVal) * 100)}%`,
                                transformOrigin: 'bottom',
                              }}
                              title={`Gain: ${formatMoney(m.gain, currency, privacyMode)}`}
                            />
                            <motion.div
                              initial={{ scaleY: 0, opacity: 0.4 }}
                              animate={{ scaleY: 1, opacity: 1 }}
                              transition={{
                                delay: Math.min(idx * 0.025 + 0.02, 0.27),
                                duration: 0.35,
                                ease: 'easeOut',
                              }}
                              className="w-4 rounded-t-md bg-rose-500/90"
                              style={{
                                height: `${Math.max(4, (m.loss / maxVal) * 100)}%`,
                                transformOrigin: 'bottom',
                              }}
                              title={`Loss: -${formatMoney(m.loss, currency, privacyMode)}`}
                            />
                          </div>
                          <span className="font-num text-[11px] text-zinc-400 whitespace-nowrap">
                            {m.label}
                          </span>
                        </div>
                      ));
                    })()}
                  </div>
                )
              ) : analyticsChartMode === 'R_DIST' ? (
                rDistribution.totalClosed === 0 ? (
                  <div className="flex-1 min-h-[210px] lg:h-full flex items-center justify-center rounded-2xl bg-[#0D0D11] border border-white/[0.06] px-6">
                    <EmptyStateCandles
                      compact
                      title="No R-Multiple Data Found"
                      subtitle="Try clearing filters or broadening the date range."
                    />
                  </div>
                ) : (
                  <div
                    className="relative flex-1 flex items-end justify-around gap-2 sm:gap-3 h-[210px] lg:h-full lg:min-h-[210px] pt-7 pb-2.5 px-3 sm:px-5 rounded-2xl bg-[#0D0D11] border border-white/[0.06] overflow-x-auto obsidian-scroll"
                    onMouseLeave={() => setHoverRBucketIdx(null)}
                  >
                    {/* Subtle horizontal reference gridlines */}
                    <div className="pointer-events-none absolute inset-x-4 top-7 bottom-8 flex flex-col justify-between">
                      <div className="border-t border-dashed border-white/[0.05]" />
                      <div className="border-t border-dashed border-white/[0.05]" />
                      <div className="border-t border-white/[0.08]" />
                    </div>

                    {rDistribution.buckets.map((bucket, idx) => {
                      const isHovered = hoverRBucketIdx === idx;
                      const isDimmed = hoverRBucketIdx !== null && !isHovered;
                      const barHeightPct =
                        bucket.count > 0
                          ? Math.max(8, (bucket.count / rDistribution.maxCount) * 100)
                          : 0;

                      return (
                        <div
                          key={bucket.key}
                          className="relative z-[1] flex flex-col items-center gap-2 flex-1 max-w-[82px] h-full justify-end cursor-pointer"
                          onMouseEnter={() => setHoverRBucketIdx(idx)}
                          onClick={() => setHoverRBucketIdx((cur) => (cur === idx ? null : idx))}
                        >
                          <div className="flex flex-col items-center justify-end flex-1 w-full">
                            <span
                              className={`font-num text-[11px] font-semibold mb-1 transition-opacity ${
                                bucket.count > 0
                                  ? isDimmed
                                    ? 'text-zinc-500'
                                    : 'text-[#F4F4F5]'
                                  : 'opacity-0 select-none'
                              }`}
                            >
                              {bucket.count > 0 ? bucket.count : '0'}
                            </span>
                            <motion.div
                              initial={{ scaleY: 0, opacity: 0.4 }}
                              animate={{
                                scaleY: 1,
                                opacity:
                                  bucket.count === 0
                                    ? 0.2
                                    : isDimmed
                                    ? 0.45
                                    : isHovered
                                    ? 1
                                    : 0.9,
                              }}
                              transition={{
                                scaleY: {
                                  delay: Math.min(idx * 0.025, 0.25),
                                  duration: 0.35,
                                  ease: 'easeOut',
                                },
                                opacity: { duration: 0.18, ease: 'easeOut' },
                              }}
                              className="w-full max-w-[44px] rounded-t-[6px]"
                              style={{
                                backgroundColor: bucket.color,
                                height: bucket.count > 0 ? `${barHeightPct}%` : '2px',
                                transformOrigin: 'bottom',
                              }}
                            />
                          </div>
                          <span
                            className={`font-num text-[11px] whitespace-nowrap transition-colors ${
                              isHovered ? 'text-[#F4F4F5] font-semibold' : 'text-zinc-400'
                            }`}
                          >
                            {bucket.label}
                          </span>
                        </div>
                      );
                    })}

                    {/* Hover Tooltip */}
                    {hoverRBucketIdx !== null && rDistribution.buckets[hoverRBucketIdx] && (() => {
                      const b = rDistribution.buckets[hoverRBucketIdx];
                      const leftPct = Math.min(82, Math.max(18, ((hoverRBucketIdx + 0.5) / 6) * 100));
                      return (
                        <div
                          className="pointer-events-none absolute top-2.5 z-10 -translate-x-1/2 rounded-xl bg-[#1A1A20]/95 border border-white/[0.12] shadow-xl px-3 py-2 backdrop-blur-md min-w-[158px]"
                          style={{ left: `${leftPct}%` }}
                        >
                          <div className="flex items-center gap-1.5 text-xs font-semibold text-[#F4F4F5]">
                            <span
                              className="h-2 w-2 rounded-full shrink-0"
                              style={{ backgroundColor: b.color }}
                            />
                            <span className="font-num">{b.label}</span>
                          </div>
                          <div className="mt-1 space-y-0.5 font-num text-[11px]">
                            <div className="text-zinc-300">
                              {b.count} {b.count === 1 ? 'trade' : 'trades'} (
                              {b.percentOfTotal.toFixed(0)}%)
                            </div>
                            <div className="flex items-center justify-between gap-3">
                              <span className="text-zinc-500">Net PnL</span>
                              <span
                                className={`font-semibold ${
                                  b.netPnlDollar > 0
                                    ? 'text-emerald-400'
                                    : b.netPnlDollar < 0
                                    ? 'text-[#F43F5E]'
                                    : 'text-zinc-300'
                                }`}
                              >
                                {formatMoney(b.netPnlDollar, currency, privacyMode, {
                                  signed: true,
                                })}
                              </span>
                            </div>
                          </div>
                        </div>
                      );
                    })()}
                  </div>
                )
              ) : mfeEfficiency.items.length === 0 ? (
                <div className="flex-1 min-h-[210px] lg:h-full flex items-center justify-center rounded-2xl bg-[#0D0D11] border border-white/[0.06] px-6">
                  <EmptyStateCandles
                    compact
                    title="No MFE Data Found"
                    subtitle="Log MTM updates on open trades to compare Peak MFE vs. Final PnL."
                  />
                </div>
              ) : (
                <div
                  className="relative flex-1 flex flex-col h-[210px] lg:h-full lg:min-h-[210px] pt-3 pb-2 px-3 rounded-2xl bg-[#0D0D11] border border-white/[0.06] overflow-x-auto obsidian-scroll"
                  onMouseLeave={() => setHoverMfeIdx(null)}
                >
                  {/* Compact inline legend */}
                  <div className="flex items-center justify-end gap-3 text-[10px] text-zinc-400 mb-1 shrink-0">
                    <span className="inline-flex items-center gap-1.5">
                      <span className="h-2 w-2 rounded-xs bg-[#10B981]/30 border border-[#10B981]" />
                      Peak MFE
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="h-2 w-2 rounded-xs bg-[#10B981]" />
                      Final PnL
                    </span>
                  </div>

                  {(() => {
                    const items = mfeEfficiency.items;
                    const w = 640;
                    const h = 210;
                    const padLeft = 38;
                    const padRight = 12;
                    const padTop = 12;
                    const padBottom = 26;
                    const plotW = w - padLeft - padRight;
                    const plotH = h - padTop - padBottom;
                    const topR = Math.ceil(mfeEfficiency.maxPosR * 1.15 * 2) / 2;
                    const botR =
                      mfeEfficiency.minNegR < 0
                        ? Math.floor(mfeEfficiency.minNegR * 1.15 * 2) / 2
                        : 0;
                    const spanR = Math.max(0.5, topR - botR);
                    const yForR = (r: number) => padTop + ((topR - r) / spanR) * plotH;
                    const zeroY = yForR(0);
                    const slotW = plotW / items.length;
                    const barW = Math.min(18, Math.max(8, slotW * 0.28));
                    const gapW = Math.min(4, Math.max(2, slotW * 0.06));

                    const yTicks: { val: number; label: string }[] = [
                      { val: topR, label: `+${topR.toFixed(1)}R` },
                      { val: 0, label: '0R' },
                    ];
                    if (botR < 0) {
                      yTicks.push({ val: botR, label: `${botR.toFixed(1)}R` });
                    } else if (topR >= 1) {
                      yTicks.splice(1, 0, {
                        val: topR / 2,
                        label: `+${(topR / 2).toFixed(1)}R`,
                      });
                    }

                    return (
                      <svg
                        viewBox={`0 0 ${w} ${h}`}
                        className="w-full flex-1 min-h-[168px] overflow-visible"
                      >
                        {/* Horizontal reference gridlines & Y ticks */}
                        {yTicks.map((tk) => {
                          const y = yForR(tk.val);
                          const isZero = tk.val === 0;
                          return (
                            <g key={tk.label}>
                              <line
                                x1={padLeft}
                                x2={w - padRight}
                                y1={y}
                                y2={y}
                                stroke={
                                  isZero ? 'rgba(255,255,255,0.16)' : 'rgba(255,255,255,0.06)'
                                }
                                strokeDasharray={isZero ? undefined : '3 3'}
                                strokeWidth="1"
                              />
                              <text
                                x={padLeft - 6}
                                y={y + 3}
                                textAnchor="end"
                                fill={isZero ? '#A1A1AA' : '#71717A'}
                                fontSize="9.5"
                                className="font-num"
                              >
                                {tk.label}
                              </text>
                            </g>
                          );
                        })}

                        {/* Grouped bars per trade */}
                        {items.map((it, idx) => {
                          const cx = padLeft + (idx + 0.5) * slotW;
                          const isHovered = hoverMfeIdx === idx;
                          const isDimmed = hoverMfeIdx !== null && !isHovered;

                          const mfeTopY = yForR(it.peakMfeR);
                          const mfeH = Math.max(it.peakMfeR > 0 ? 3 : 1, zeroY - mfeTopY);

                          const finalIsPos = it.finalR > 0;
                          const finalIsNeg = it.finalR < 0;
                          const finalColor = finalIsPos
                            ? '#10B981'
                            : finalIsNeg
                            ? '#F43F5E'
                            : '#71717A';
                          const finalY = finalIsPos
                            ? yForR(it.finalR)
                            : finalIsNeg
                            ? zeroY
                            : zeroY - 1.5;
                          const finalH = finalIsPos
                            ? Math.max(3, zeroY - yForR(it.finalR))
                            : finalIsNeg
                            ? Math.max(3, yForR(it.finalR) - zeroY)
                            : 3;

                          const x1 = cx - gapW / 2 - barW;
                          const x2 = cx + gapW / 2;

                          return (
                            <g
                              key={it.id}
                              opacity={isDimmed ? 0.35 : 1}
                              className="transition-opacity cursor-pointer"
                              onMouseEnter={() => setHoverMfeIdx(idx)}
                              onClick={() => setHoverMfeIdx((cur) => (cur === idx ? null : idx))}
                            >
                              {/* Subtle hover highlight backdrop */}
                              {isHovered && (
                                <rect
                                  x={cx - slotW * 0.44}
                                  y={padTop}
                                  width={slotW * 0.88}
                                  height={plotH}
                                  rx="6"
                                  fill="rgba(255,255,255,0.04)"
                                />
                              )}

                              {/* Bar 1: Peak MFE */}
                              <motion.rect
                                x={x1}
                                y={mfeTopY}
                                width={barW}
                                height={mfeH}
                                rx="3"
                                fill="rgba(16, 185, 129, 0.30)"
                                stroke="#10B981"
                                strokeWidth="1.25"
                                initial={{ scaleY: 0, opacity: 0.4 }}
                                animate={{ scaleY: 1, opacity: 1 }}
                                transition={{
                                  delay: Math.min(idx * 0.025, 0.25),
                                  duration: 0.35,
                                  ease: 'easeOut',
                                }}
                                style={{ transformBox: 'fill-box', transformOrigin: 'bottom' }}
                              />

                              {/* Bar 2: Final PnL */}
                              <motion.rect
                                x={x2}
                                y={finalY}
                                width={barW}
                                height={finalH}
                                rx="3"
                                fill={finalColor}
                                initial={{ scaleY: 0, opacity: 0.4 }}
                                animate={{ scaleY: 1, opacity: 1 }}
                                transition={{
                                  delay: Math.min(idx * 0.025 + 0.02, 0.27),
                                  duration: 0.35,
                                  ease: 'easeOut',
                                }}
                                style={{
                                  transformBox: 'fill-box',
                                  transformOrigin: finalIsNeg ? 'top' : 'bottom',
                                }}
                              />

                              {/* X-axis trade label (#tradeNumber + pair) */}
                              {(() => {
                                const showPair = items.length <= 7;
                                return (
                                  <text
                                    x={cx}
                                    y={h - 10.5}
                                    textAnchor="middle"
                                    dominantBaseline="central"
                                  >
                                    <tspan
                                      fill="#71717A"
                                      fontSize="9"
                                      fontWeight={500}
                                      style={{
                                        fontFamily:
                                          'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
                                        fontVariantNumeric: 'tabular-nums',
                                      }}
                                    >
                                      #{it.tradeNumber}
                                    </tspan>
                                    {showPair && (() => {
                                      const { prefix, rest } = splitPairPrefix(it.pairLabel);
                                      const pairFill = isHovered ? '#F4F4F5' : '#A1A1AA';
                                      const pairWeight = isHovered ? 600 : 500;
                                      if (!prefix) {
                                        return (
                                          <tspan
                                            dx="3"
                                            fill={pairFill}
                                            fontSize="9.5"
                                            fontWeight={pairWeight}
                                            className="font-num"
                                          >
                                            {it.pairLabel}
                                          </tspan>
                                        );
                                      }
                                      return (
                                        <>
                                          <tspan
                                            dx="3"
                                            fill={pairFill}
                                            fillOpacity="0.45"
                                            fontSize="7"
                                            fontWeight={500}
                                            className="font-num"
                                          >
                                            {prefix}
                                          </tspan>
                                          <tspan
                                            dx="1"
                                            fill={pairFill}
                                            fontSize="9.5"
                                            fontWeight={pairWeight}
                                            className="font-num"
                                          >
                                            {rest}
                                          </tspan>
                                        </>
                                      );
                                    })()}
                                  </text>
                                );
                              })()}

                              {/* Invisible hit column */}
                              <rect
                                x={cx - slotW / 2}
                                y={0}
                                width={slotW}
                                height={h}
                                fill="transparent"
                              />
                            </g>
                          );
                        })}
                      </svg>
                    );
                  })()}

                  {/* Hover Tooltip */}
                  {hoverMfeIdx !== null && mfeEfficiency.items[hoverMfeIdx] && (() => {
                    const it = mfeEfficiency.items[hoverMfeIdx];
                    const n = mfeEfficiency.items.length;
                    const leftPct = Math.min(80, Math.max(20, ((hoverMfeIdx + 0.5) / n) * 100));
                    const captureColor =
                      it.capturePct >= 65
                        ? 'text-[#10B981]'
                        : it.capturePct >= 40
                        ? 'text-[#F59E0B]'
                        : 'text-[#F43F5E]';

                    return (
                      <div
                        className="pointer-events-none absolute top-2.5 z-10 -translate-x-1/2 rounded-xl bg-[#1A1A20]/95 border border-white/[0.12] shadow-xl px-3 py-2 backdrop-blur-md min-w-[172px]"
                        style={{ left: `${leftPct}%` }}
                      >
                        <div className="flex items-center gap-1.5 text-xs font-semibold text-[#F4F4F5] min-w-0">
                          <TradeNumberBadge number={it.tradeNumber} size="xs" />
                          <span className="font-num truncate">
                            <PairLabel pair={it.pairLabel} />
                          </span>
                        </div>
                        <div className="mt-1 space-y-0.5 font-num text-[11px]">
                          <div className="flex items-center justify-between gap-3">
                            <span className="text-zinc-500">Peak MFE</span>
                            <span className="font-semibold text-[#10B981]">
                              +{it.peakMfeR.toFixed(2)}R
                            </span>
                          </div>
                          <div className="flex items-center justify-between gap-3">
                            <span className="text-zinc-500">Final PnL</span>
                            <span
                              className={`font-semibold ${
                                it.finalR > 0
                                  ? 'text-[#10B981]'
                                  : it.finalR < 0
                                  ? 'text-[#F43F5E]'
                                  : 'text-zinc-400'
                              }`}
                            >
                              {formatR(it.finalR)}
                            </span>
                          </div>
                          <div className="flex items-center justify-between gap-3">
                            <span className="text-zinc-500">Capture</span>
                            <span className={`font-semibold ${captureColor}`}>
                              {it.capturePct.toFixed(0)}%
                            </span>
                          </div>
                          <div className="flex items-center justify-between gap-3">
                            <span className="text-zinc-500">Left on Table</span>
                            <span className="font-semibold text-zinc-300">
                              {it.leftOnTableR.toFixed(2)}R
                            </span>
                          </div>
                        </div>
                      </div>
                    );
                  })()}
                </div>
              )}
            </motion.div>

            {/* Right (5 cols): Interactive Pair Breakdown Donut */}
            <motion.div
              {...bentoMotion(0.05)}
              className="lg:col-span-5 rounded-3xl bg-[#141419] border border-white/[0.08] p-4 flex flex-col gap-3"
            >
              <div className="flex items-center justify-between shrink-0">
                <h3 className="text-sm font-semibold text-[#F4F4F5]">{t(lang, 'pairBreakdown')}</h3>
                <span className="text-[11px] text-zinc-500">Tap slice to focus</span>
              </div>

              {donutData.slices.length === 0 ? (
                <div className="flex-1 min-h-[210px] flex items-center justify-center rounded-2xl bg-[#0D0D11] border border-white/[0.06] px-4">
                  <EmptyStateCandles
                    compact
                    title="No Pair Data Found"
                    subtitle="Try clearing filters or closing a trade."
                  />
                </div>
              ) : (
                <div className="flex-1 grid grid-cols-1 sm:grid-cols-[auto_1fr] gap-4 items-center">
                  <div className="relative mx-auto w-40 h-40 flex items-center justify-center shrink-0">
                    <svg
                      viewBox="0 0 160 160"
                      className="w-full h-full -rotate-90 overflow-visible"
                      onMouseLeave={() => setHoveredPair(null)}
                    >
                      {donutData.slices.map((sl) => {
                        const isActive = activePair === sl.pair;
                        const isDimmed = activePair !== null && !isActive;
                        return (
                          <circle
                            key={sl.pair}
                            cx="80"
                            cy="80"
                            r={donutData.radius}
                            fill="transparent"
                            stroke={sl.color}
                            strokeWidth={isActive ? 19 : 16}
                            strokeDasharray={`${Math.max(1, sl.dash - 2)} ${donutData.circumference}`}
                            strokeDashoffset={-sl.offset}
                            opacity={isDimmed ? 0.35 : 1}
                            style={{
                              transformOrigin: '80px 80px',
                              transform: isActive ? 'scale(1.045)' : 'scale(1)',
                              transition:
                                'transform 180ms ease-out, opacity 180ms ease-out, stroke-width 180ms ease-out',
                            }}
                            className="cursor-pointer"
                            onMouseEnter={() => setHoveredPair(sl.pair)}
                            onMouseLeave={() =>
                              setHoveredPair((cur) => (cur === sl.pair ? null : cur))
                            }
                            onClick={() =>
                              setFocusedPair((cur) => (cur === sl.pair ? null : sl.pair))
                            }
                          />
                        );
                      })}
                    </svg>
                    <div className="absolute inset-0 flex flex-col items-center justify-center text-center pointer-events-none px-4">
                      {focusedSlice ? (
                        <>
                          <span className="font-num text-[11px] font-bold text-[#F4F4F5] truncate max-w-full">
                            <PairLabel pair={focusedSlice.pair} />
                          </span>
                          <span className="font-num text-base font-bold text-[#F4F4F5]">
                            {focusedSlice.sharePct.toFixed(0)}%
                          </span>
                          <span
                            className={`font-num text-[10px] font-semibold ${
                              focusedSlice.pnl >= 0 ? 'text-emerald-400' : 'text-rose-400'
                            }`}
                          >
                            {formatMoney(focusedSlice.pnl, currency, privacyMode, {
                              signed: true,
                              compact: true,
                            })}
                          </span>
                        </>
                      ) : (
                        <>
                          <span className="text-[11px] text-zinc-500">Pairs</span>
                          <span className="font-num text-xl font-bold text-[#F4F4F5]">
                            {donutData.slices.length}
                          </span>
                          <span className="font-num text-[10px] text-zinc-500">
                            {donutData.totalCount} closed
                          </span>
                        </>
                      )}
                    </div>
                  </div>

                  <div
                    className="space-y-1 max-h-[210px] overflow-y-auto obsidian-scroll pr-1"
                    onMouseLeave={() => setHoveredPair(null)}
                  >
                    {donutData.slices.map((sl) => {
                      const isActive = activePair === sl.pair;
                      const isDimmed = activePair !== null && !isActive;
                      return (
                        <button
                          key={sl.pair}
                          type="button"
                          onMouseEnter={() => setHoveredPair(sl.pair)}
                          onMouseLeave={() =>
                            setHoveredPair((cur) => (cur === sl.pair ? null : cur))
                          }
                          onClick={() =>
                            setFocusedPair((cur) => (cur === sl.pair ? null : sl.pair))
                          }
                          className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl border transition-all duration-[180ms] ease-out cursor-pointer ${
                            isActive
                              ? 'bg-[#22222A] border-white/[0.12]'
                              : isDimmed
                              ? 'border-transparent opacity-55 hover:opacity-100 hover:bg-white/[0.04]'
                              : 'border-transparent hover:bg-white/[0.04]'
                          }`}
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <span
                              className="h-2.5 w-2.5 rounded-xs shrink-0"
                              style={{ backgroundColor: sl.color }}
                            />
                            <span className="font-num text-xs font-semibold text-[#F4F4F5] truncate">
                              <PairLabel pair={sl.pair} />
                            </span>
                            <span className="font-num text-[10px] text-zinc-500 shrink-0">
                              {sl.sharePct.toFixed(0)}%
                            </span>
                          </div>
                          <span
                            className={`font-num text-xs font-semibold shrink-0 ${
                              sl.pnl >= 0 ? 'text-emerald-400' : 'text-rose-400'
                            }`}
                          >
                            {formatMoney(sl.pnl, currency, privacyMode, {
                              signed: true,
                              compact: true,
                            })}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </motion.div>
          </div>

          {/* Row 2: 3-Column Bento Grid (items-start + h-fit so short cards hug tightly) */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-start shrink-0">
            {/* Col 1: Strategy Breakdown */}
            <motion.div
              {...bentoMotion(0.09)}
              className="rounded-3xl bg-[#141419] border border-white/[0.08] p-4 space-y-2.5 flex flex-col h-fit"
            >
              <h3 className="text-sm font-semibold text-[#F4F4F5]">
                {t(lang, 'strategyBreakdown')}
              </h3>
              {analytics.strategies.length === 0 ? (
                <div className="rounded-2xl bg-[#0D0D11] border border-white/[0.06] py-5 px-3">
                  <EmptyStateCandles
                    compact
                    title="No Strategy Data Found"
                    subtitle="Close trades with a strategy to compare performance."
                  />
                </div>
              ) : (
                <div className="space-y-2.5 max-h-[240px] overflow-y-auto obsidian-scroll pr-1">
                  {(() => {
                    const maxAbsPnl = Math.max(
                      1,
                      ...analytics.strategies.map((s) => Math.abs(s.pnl))
                    );
                    return analytics.strategies.map((s, idx) => {
                      const wr = (s.wins / s.count) * 100;
                      const barPct = Math.max(6, (Math.abs(s.pnl) / maxAbsPnl) * 100);
                      return (
                        <div key={s.name} className="space-y-1">
                          <div className="flex items-center justify-between gap-2">
                            <div className="min-w-0">
                              <div className="text-xs font-medium text-[#F4F4F5] truncate">
                                {s.name}
                              </div>
                              <div className="font-num text-[10px] text-zinc-500">
                                {s.count} trades · {wr.toFixed(0)}% WR · {formatR(s.totalR / s.count)}
                              </div>
                            </div>
                            <span
                              className={`font-num text-xs font-semibold shrink-0 ${
                                s.pnl >= 0 ? 'text-emerald-400' : 'text-rose-400'
                              }`}
                            >
                              {formatMoney(s.pnl, currency, privacyMode, { signed: true })}
                            </span>
                          </div>
                          <div className="h-1 w-full rounded-full bg-[#22222A] overflow-hidden">
                            <motion.div
                              initial={{ width: 0 }}
                              animate={{ width: `${barPct}%` }}
                              transition={{
                                duration: 0.45,
                                ease: 'easeOut',
                                delay: Math.min(idx * 0.03, 0.2),
                              }}
                              className={`h-full rounded-full ${
                                s.pnl >= 0 ? 'bg-emerald-500' : 'bg-rose-500'
                              }`}
                            />
                          </div>
                        </div>
                      );
                    });
                  })()}
                </div>
              )}
            </motion.div>

            {/* Col 2: Custom Tag Breakdown */}
            <motion.div
              {...bentoMotion(0.13)}
              className="rounded-3xl bg-[#141419] border border-white/[0.08] p-4 space-y-2.5 flex flex-col h-fit"
            >
              <h3 className="text-sm font-semibold text-[#F4F4F5]">
                {t(lang, 'customTagBreakdown')}
              </h3>
              {analytics.tags.length === 0 ? (
                <div className="rounded-2xl bg-[#0D0D11] border border-white/[0.06] py-5 px-3">
                  <EmptyStateCandles
                    compact
                    title="No Tag Data Found"
                    subtitle="No tagged closed trades match your filters."
                  />
                </div>
              ) : (
                <div className="space-y-2.5 max-h-[240px] overflow-y-auto obsidian-scroll pr-1">
                  {(() => {
                    const maxAbsPnl = Math.max(
                      1,
                      ...analytics.tags.map((tg) => Math.abs(tg.pnl))
                    );
                    return analytics.tags.map((tg, idx) => {
                      const wr = (tg.wins / tg.count) * 100;
                      const barPct = Math.max(6, (Math.abs(tg.pnl) / maxAbsPnl) * 100);
                      return (
                        <div key={tg.name} className="space-y-1">
                          <div className="flex items-center justify-between gap-2">
                            <div className="min-w-0">
                              <div className="text-xs font-medium text-[#F4F4F5] truncate">
                                #{tg.name}
                              </div>
                              <div className="font-num text-[10px] text-zinc-500">
                                {tg.count} trades · {wr.toFixed(0)}% WR · {formatR(tg.totalR / tg.count)}
                              </div>
                            </div>
                            <span
                              className={`font-num text-xs font-semibold shrink-0 ${
                                tg.pnl >= 0 ? 'text-emerald-400' : 'text-rose-400'
                              }`}
                            >
                              {formatMoney(tg.pnl, currency, privacyMode, { signed: true })}
                            </span>
                          </div>
                          <div className="h-1 w-full rounded-full bg-[#22222A] overflow-hidden">
                            <motion.div
                              initial={{ width: 0 }}
                              animate={{ width: `${barPct}%` }}
                              transition={{
                                duration: 0.45,
                                ease: 'easeOut',
                                delay: Math.min(idx * 0.03, 0.2),
                              }}
                              className={`h-full rounded-full ${
                                tg.pnl >= 0 ? 'bg-emerald-500' : 'bg-rose-500'
                              }`}
                            />
                          </div>
                        </div>
                      );
                    });
                  })()}
                </div>
              )}
            </motion.div>

            {/* Col 3: Trading Session / Day of Week Performance */}
            <motion.div
              {...bentoMotion(0.17)}
              className="rounded-3xl bg-[#141419] border border-white/[0.08] p-4 space-y-2.5 flex flex-col h-fit"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-baseline gap-2 min-w-0">
                  <h3 className="text-sm font-semibold text-[#F4F4F5] truncate">
                    {sessionCardMode === 'SESSION' ? 'Trading Session' : 'Day of Week'}
                  </h3>
                  <span className="font-num text-[10px] text-zinc-500 shrink-0">
                    {sessionCardMode === 'SESSION'
                      ? data.settings.sessionTimezone
                      : weekdayPerformance.bestDay
                      ? `Best: ${weekdayPerformance.bestDay.dayLabel}`
                      : data.settings.sessionTimezone}
                  </span>
                </div>

                <div
                  className="inline-flex items-center rounded-lg bg-[#22222A] p-0.5 border border-white/[0.08] shrink-0"
                  role="tablist"
                  aria-label="Session or day view"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={sessionCardMode === 'SESSION'}
                    onClick={() => setSessionCardMode('SESSION')}
                    className={`relative px-2 py-0.5 rounded-md text-[11px] font-semibold transition-colors cursor-pointer ${
                      sessionCardMode === 'SESSION'
                        ? 'text-[#09090B]'
                        : 'text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    {sessionCardMode === 'SESSION' && (
                      <motion.div
                        layoutId="recap-session-pill"
                        layoutDependency={sessionCardMode}
                        transition={obsidianSpring}
                        className="absolute inset-0 rounded-md bg-[#F4F4F5]"
                      />
                    )}
                    <span className="relative z-10">Session</span>
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={sessionCardMode === 'DAY'}
                    onClick={() => setSessionCardMode('DAY')}
                    className={`relative px-2 py-0.5 rounded-md text-[11px] font-semibold transition-colors cursor-pointer ${
                      sessionCardMode === 'DAY'
                        ? 'text-[#09090B]'
                        : 'text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    {sessionCardMode === 'DAY' && (
                      <motion.div
                        layoutId="recap-session-pill"
                        layoutDependency={sessionCardMode}
                        transition={obsidianSpring}
                        className="absolute inset-0 rounded-md bg-[#F4F4F5]"
                      />
                    )}
                    <span className="relative z-10">Day</span>
                  </button>
                </div>
              </div>

              {sessionCardMode === 'SESSION' ? (
                analytics.sessions.every((s) => s.count === 0) ? (
                  <div className="rounded-2xl bg-[#0D0D11] border border-white/[0.06] py-5 px-3">
                    <EmptyStateCandles
                      compact
                      title="No Session Data Found"
                      subtitle="No closed trades match your active filters."
                    />
                  </div>
                ) : (
                <div className="space-y-2.5 max-h-[240px] overflow-y-auto obsidian-scroll pr-1">
                  {(() => {
                    const maxAbsPnl = Math.max(
                      1,
                      ...analytics.sessions.map((s) => Math.abs(s.pnl))
                    );
                    return analytics.sessions.map((sess, idx) => {
                      const wr = sess.count > 0 ? (sess.wins / sess.count) * 100 : 0;
                      const barPct =
                        sess.count > 0 ? Math.max(6, (Math.abs(sess.pnl) / maxAbsPnl) * 100) : 0;
                      return (
                        <div key={sess.name} className="space-y-1">
                          <div className="flex items-center justify-between gap-2">
                            <div className="min-w-0">
                              {/* Clean session name strictly without (N) count */}
                              <div className="text-xs font-medium text-[#F4F4F5] truncate">
                                {sess.name}
                              </div>
                              <div className="font-num text-[10px] text-zinc-500">
                                {sess.count > 0
                                  ? `${wr.toFixed(0)}% WR · ${formatR(sess.totalR)}`
                                  : 'No closed trades'}
                              </div>
                            </div>
                            <span
                              className={`font-num text-xs font-semibold shrink-0 ${
                                sess.pnl > 0
                                  ? 'text-emerald-400'
                                  : sess.pnl < 0
                                  ? 'text-rose-400'
                                  : 'text-zinc-500'
                              }`}
                            >
                              {formatMoney(sess.pnl, currency, privacyMode, { signed: true })}
                            </span>
                          </div>
                          <div className="h-1 w-full rounded-full bg-[#22222A] overflow-hidden">
                            {barPct > 0 && (
                              <motion.div
                                initial={{ width: 0 }}
                                animate={{ width: `${barPct}%` }}
                                transition={{
                                  duration: 0.45,
                                  ease: 'easeOut',
                                  delay: Math.min(idx * 0.03, 0.2),
                                }}
                                className={`h-full rounded-full ${
                                  sess.pnl >= 0 ? 'bg-emerald-500' : 'bg-rose-500'
                                }`}
                              />
                            )}
                          </div>
                        </div>
                      );
                    });
                  })()}
                </div>
                )
              ) : weekdayPerformance.days.every((d) => d.tradeCount === 0) ? (
                <div className="rounded-2xl bg-[#0D0D11] border border-white/[0.06] py-5 px-3">
                  <EmptyStateCandles
                    compact
                    title="No Weekday Data Found"
                    subtitle="No closed trades match your active filters."
                  />
                </div>
              ) : (
                <div className="space-y-2 max-h-[240px] overflow-y-auto obsidian-scroll pr-1">
                  {weekdayPerformance.days.map((day, idx) => {
                    const hasPnl = Math.abs(day.netPnlDollar) > 0;
                    const barPct = hasPnl
                      ? Math.max(4, (Math.abs(day.netPnlDollar) / weekdayPerformance.maxAbsPnl) * 100)
                      : 0;
                    return (
                      <div key={day.dayLabel} className="space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-baseline gap-1.5 min-w-0">
                            <span className="text-xs font-semibold text-[#F4F4F5] w-8 shrink-0">
                              {day.dayLabel}
                            </span>
                            {day.isWeekend && (
                              <span className="text-[10px] text-zinc-500 shrink-0">Wknd</span>
                            )}
                            <span className="font-num text-[10px] text-zinc-500 truncate">
                              {day.tradeCount > 0
                                ? `${day.tradeCount} ${day.tradeCount === 1 ? 'trade' : 'trades'} · ${day.winRatePercent.toFixed(0)}% WR`
                                : 'No trades'}
                            </span>
                          </div>
                          <span
                            className={`font-num text-xs font-semibold shrink-0 ${
                              day.netPnlDollar > 0
                                ? 'text-[#10B981]'
                                : day.netPnlDollar < 0
                                ? 'text-[#F43F5E]'
                                : 'text-zinc-500'
                            }`}
                          >
                            {formatMoney(day.netPnlDollar, currency, privacyMode, { signed: true })}
                          </span>
                        </div>
                        <div className="h-1 w-full rounded-full bg-[#22222A] overflow-hidden">
                          {barPct > 0 && (
                            <motion.div
                              initial={{ width: 0 }}
                              animate={{ width: `${barPct}%` }}
                              transition={{
                                duration: 0.45,
                                ease: 'easeOut',
                                delay: Math.min(idx * 0.03, 0.2),
                              }}
                              className={`h-full rounded-full ${
                                day.netPnlDollar >= 0 ? 'bg-[#10B981]' : 'bg-[#F43F5E]'
                              }`}
                            />
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </motion.div>
          </div>
        </div>
      )}

      {/* ==================== PSYCHOLOGY ==================== */}
      {subTab === 'PSYCHOLOGY' && (
        <div
          key="psychology"
          className="grid grid-cols-1 lg:grid-cols-12 gap-4 lg:flex-1 items-start"
        >
          {/* Left (5 cols): Rule Discipline & Psychology + Execution Grade vs. PnL */}
          <div className="lg:col-span-5 flex flex-col gap-4">
            <motion.div
              {...bentoMotion(0.0)}
              className="rounded-3xl bg-[#141419] border border-white/[0.08] p-4 flex flex-col gap-3 h-fit"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-[#F4F4F5]">
                  {t(lang, 'ruleDisciplinePsychology')}
                </h3>
                <div className="inline-flex rounded-full bg-[#22222A] border border-white/[0.08] p-0.5">
                  <button
                    type="button"
                    onClick={() => setPsychMode('RULE')}
                    className={`relative px-2.5 py-1 rounded-full text-[11px] font-semibold transition-colors cursor-pointer ${
                      psychMode === 'RULE'
                        ? 'text-[#09090B]'
                        : 'text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    {psychMode === 'RULE' && (
                      <motion.div
                        layoutId="recap-psych-pill"
                        layoutDependency={psychMode}
                        transition={obsidianSpring}
                        className="absolute inset-0 rounded-full bg-[#F4F4F5]"
                      />
                    )}
                    <span className="relative z-10">Rule Check</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setPsychMode('EMOTION')}
                    className={`relative px-2.5 py-1 rounded-full text-[11px] font-semibold transition-colors cursor-pointer ${
                      psychMode === 'EMOTION'
                        ? 'text-[#09090B]'
                        : 'text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    {psychMode === 'EMOTION' && (
                      <motion.div
                        layoutId="recap-psych-pill"
                        layoutDependency={psychMode}
                        transition={obsidianSpring}
                        className="absolute inset-0 rounded-full bg-[#F4F4F5]"
                      />
                    )}
                    <span className="relative z-10">Emotion Before</span>
                  </button>
                </div>
              </div>

              {psychMode === 'RULE' ? (
                psychology.rules.every((g) => g.count === 0) ? (
                  <div className="rounded-2xl bg-[#0D0D11] border border-white/[0.06] py-6 px-3">
                    <EmptyStateCandles
                      compact
                      title="No Discipline Data Found"
                      subtitle="Close trades to analyze rule compliance."
                    />
                  </div>
                ) : (
                <div className="space-y-2">
                  {psychology.rules.map((g, idx) => {
                    const wr = g.count > 0 ? (g.wins / g.count) * 100 : 0;
                    const accentText =
                      g.status === 'FULL'
                        ? 'text-emerald-400'
                        : g.status === 'PARTIAL'
                        ? 'text-amber-400'
                        : 'text-rose-400';
                    const accentBar =
                      g.status === 'FULL'
                        ? 'bg-emerald-500'
                        : g.status === 'PARTIAL'
                        ? 'bg-amber-500'
                        : 'bg-rose-500';

                    return (
                      <div
                        key={g.status}
                        className="rounded-2xl bg-[#0D0D11] border border-white/[0.06] p-3 space-y-1.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className={`text-xs font-semibold ${accentText}`}>
                            {formatRuleCheckLabel(g.status)}
                          </span>
                          <span className="font-num text-[11px] text-zinc-400">
                            {g.count} {g.count === 1 ? 'trade' : 'trades'}
                          </span>
                        </div>

                        <div className="flex items-baseline justify-between gap-2">
                          <div
                            className={`font-num text-base font-bold ${
                              g.pnl > 0
                                ? 'text-emerald-400'
                                : g.pnl < 0
                                ? 'text-rose-400'
                                : 'text-[#F4F4F5]'
                            }`}
                          >
                            {formatMoney(g.pnl, currency, privacyMode, { signed: true })}
                          </div>
                          <div className="font-num text-[11px] text-zinc-400">
                            {wr.toFixed(0)}% WR · {formatR(g.totalR)}
                          </div>
                        </div>

                        <div className="h-1.5 w-full rounded-full bg-[#1C1C23] overflow-hidden">
                          <motion.div
                            initial={{ width: 0 }}
                            animate={{ width: `${wr}%` }}
                            transition={{
                              duration: 0.45,
                              ease: 'easeOut',
                              delay: Math.min(idx * 0.04, 0.2),
                            }}
                            className={`h-full rounded-full ${accentBar}`}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
                )
              ) : psychology.emotions.length === 0 ? (
                <div className="flex-1 flex items-center justify-center rounded-2xl bg-[#0D0D11] border border-white/[0.06] py-6 px-3">
                  <EmptyStateCandles
                    compact
                    title="No Emotion Data Found"
                    subtitle="No closed trades with emotions logged yet."
                  />
                </div>
              ) : (
                <div className="space-y-2 max-h-[280px] overflow-y-auto obsidian-scroll pr-1">
                  {psychology.emotions.map((em, idx) => {
                    const wr = em.count > 0 ? (em.wins / em.count) * 100 : 0;
                    const barColor = em.pnl >= 0 ? 'bg-emerald-500' : 'bg-rose-500';
                    return (
                      <div
                        key={em.emotion}
                        className="rounded-2xl bg-[#0D0D11] border border-white/[0.06] p-3 space-y-1.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-[#F4F4F5] truncate">
                            {em.emotion}
                          </span>
                          <span className="font-num text-[11px] text-zinc-400 shrink-0">
                            {em.count} {em.count === 1 ? 'trade' : 'trades'}
                          </span>
                        </div>
                        <div className="flex items-baseline justify-between gap-2">
                          <div
                            className={`font-num text-base font-bold ${
                              em.pnl > 0
                                ? 'text-emerald-400'
                                : em.pnl < 0
                                ? 'text-rose-400'
                                : 'text-[#F4F4F5]'
                            }`}
                          >
                            {formatMoney(em.pnl, currency, privacyMode, { signed: true })}
                          </div>
                          <div className="font-num text-[11px] text-zinc-400">
                            {wr.toFixed(0)}% WR · {formatR(em.totalR)}
                          </div>
                        </div>
                        <div className="h-1.5 w-full rounded-full bg-[#1C1C23] overflow-hidden">
                          <motion.div
                            initial={{ width: 0 }}
                            animate={{ width: `${wr}%` }}
                            transition={{
                              duration: 0.45,
                              ease: 'easeOut',
                              delay: Math.min(idx * 0.03, 0.2),
                            }}
                            className={`h-full rounded-full ${barColor}`}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </motion.div>

            {/* Execution Grade vs. PnL Bento Card */}
            <motion.div
              {...bentoMotion(0.07)}
              className="rounded-3xl bg-[#141419] border border-white/[0.08] p-4 flex flex-col gap-3 h-fit"
            >
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-[#F4F4F5]">
                  Execution Grade vs. PnL
                </h3>
                <span className="rounded-full bg-[#22222A] border border-white/[0.08] px-2.5 py-0.5 font-num text-[11px] font-semibold text-[#F4F4F5] shrink-0">
                  ★ {gradePerformance.avgGrade.toFixed(1)} / 10
                </span>
              </div>

              {gradePerformance.tiers.every((tier) => tier.tradeCount === 0) ? (
                <div className="rounded-2xl bg-[#0D0D11] border border-white/[0.06] py-5 px-3">
                  <EmptyStateCandles
                    compact
                    title="No Execution Grade Data"
                    subtitle="Assign grades on closed trades to compare grade vs. PnL."
                  />
                </div>
              ) : (
              <div className="space-y-2.5 overflow-x-auto obsidian-scroll">
                {gradePerformance.tiers.map((tier, idx) => {
                  const hasPnl = Math.abs(tier.netPnlDollar) > 0;
                  const barPct = hasPnl
                    ? Math.max(4, (Math.abs(tier.netPnlDollar) / gradePerformance.maxAbsPnl) * 100)
                    : 0;

                  return (
                    <div key={tier.key} className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span
                            className={`inline-flex items-center rounded-md px-1.5 py-0.5 text-[11px] font-semibold shrink-0 ${tier.badgeClass}`}
                          >
                            {tier.badge}
                          </span>
                          <span className="font-num text-[10px] text-zinc-500 shrink-0">
                            ({tier.range})
                          </span>
                          <span className="font-num text-[11px] text-zinc-400 truncate">
                            {tier.tradeCount} {tier.tradeCount === 1 ? 'trade' : 'trades'}
                          </span>
                        </div>

                        <div className="flex items-baseline gap-2 shrink-0 font-num">
                          <span className="text-[11px] text-zinc-400">
                            {tier.tradeCount > 0
                              ? `${tier.winRatePercent.toFixed(0)}% WR · ${formatR(tier.avgR)}`
                              : '0% WR · 0.00R'}
                          </span>
                          <span
                            className={`text-xs font-bold ${
                              tier.netPnlDollar > 0
                                ? 'text-[#10B981]'
                                : tier.netPnlDollar < 0
                                ? 'text-[#F43F5E]'
                                : 'text-zinc-500'
                            }`}
                          >
                            {formatMoney(tier.netPnlDollar, currency, privacyMode, {
                              signed: true,
                            })}
                          </span>
                        </div>
                      </div>

                      <div className="h-1 w-full rounded-full bg-[#22222A] overflow-hidden">
                        {barPct > 0 && (
                          <motion.div
                            initial={{ width: 0 }}
                            animate={{ width: `${barPct}%` }}
                            transition={{
                              duration: 0.45,
                              ease: 'easeOut',
                              delay: Math.min(idx * 0.04, 0.2),
                            }}
                            className="h-full rounded-full"
                            style={{ backgroundColor: tier.accent }}
                          />
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
              )}
            </motion.div>
          </div>

          {/* Right (7 cols): Monthly PnL Calendar (expands cleanly down to bottom margin) */}
          <motion.div
            {...bentoMotion(0.04)}
            className="lg:col-span-7 rounded-3xl bg-[#141419] border border-white/[0.08] p-4 flex flex-col gap-3 lg:h-full lg:self-stretch"
          >
            <div className="flex items-center justify-between gap-2 shrink-0">
              <h3 className="text-sm font-semibold text-[#F4F4F5]">
                {t(lang, 'monthlyPnlCalendar')}
              </h3>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => shiftMonth(-1)}
                  className="p-1.5 rounded-xl bg-[#22222A] border border-white/[0.08] text-zinc-400 hover:text-white cursor-pointer"
                  aria-label="Previous month"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <span className="text-xs font-semibold text-[#F4F4F5] min-w-[110px] text-center">
                  {calMonthLabel}
                </span>
                <button
                  type="button"
                  onClick={() => shiftMonth(1)}
                  className="p-1.5 rounded-xl bg-[#22222A] border border-white/[0.08] text-zinc-400 hover:text-white cursor-pointer"
                  aria-label="Next month"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="grid grid-cols-7 gap-1.5 text-center shrink-0">
              {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((wd) => (
                <div key={wd} className="text-[11px] font-medium text-zinc-500 py-0.5">
                  {wd}
                </div>
              ))}
            </div>

            <div className="grid grid-cols-7 gap-1.5 text-center lg:flex-1 lg:auto-rows-fr">
              {calendarCells.map((cell, idx) => {
                if (!cell) {
                  // Borderless empty leading pad cell
                  return <div key={`pad_${idx}`} className="min-h-[52px] lg:min-h-[72px] h-full" />;
                }
                const dayInfo = psychology.dayMap.get(cell.key);
                const isSelected = selectedDayKey === cell.key;

                if (!dayInfo) {
                  // Subtle recessed empty day cell
                  return (
                    <div
                      key={cell.key}
                      className="min-h-[52px] lg:min-h-[72px] h-full flex flex-col items-center justify-center rounded-xl bg-[#0D0D11]/85 border border-white/[0.06] text-zinc-500"
                    >
                      <span className="font-num text-xs">{cell.day}</span>
                    </div>
                  );
                }

                const isProfit = dayInfo.pnl > 0;
                const isLoss = dayInfo.pnl < 0;

                return (
                  <button
                    key={cell.key}
                    type="button"
                    onClick={() => setSelectedDayKey((cur) => (cur === cell.key ? null : cell.key))}
                    className={`min-h-[52px] lg:min-h-[72px] h-full flex flex-col items-center justify-center rounded-xl px-1 transition-colors cursor-pointer ${
                      isProfit
                        ? 'bg-emerald-500/15 border border-emerald-500/20 text-emerald-300'
                        : isLoss
                        ? 'bg-rose-500/15 border border-rose-500/20 text-rose-300'
                        : 'bg-[#1B1B22] border border-white/[0.08] text-zinc-300'
                    } ${isSelected ? 'ring-1 ring-[#F4F4F5]' : ''}`}
                  >
                    <span className="font-num text-xs opacity-80 leading-none">
                      {cell.day}
                    </span>
                    <span className="font-num text-[11px] font-semibold truncate max-w-full mt-1 leading-none">
                      {formatMoney(dayInfo.pnl, currency, privacyMode, {
                        signed: true,
                        compact: true,
                      })}
                    </span>
                  </button>
                );
              })}
            </div>

            {selectedDayKey && selectedDayInfo && (
              <motion.div
                key={selectedDayKey}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.2, ease: BENTO_EASE }}
                className="pt-2.5 border-t border-white/[0.06] space-y-1.5"
              >
                <div className="flex items-center justify-between text-xs">
                  <span className="font-num text-zinc-400">{selectedDayKey}</span>
                  <span
                    className={`font-num font-semibold ${
                      selectedDayInfo.pnl >= 0 ? 'text-emerald-400' : 'text-rose-400'
                    }`}
                  >
                    {formatMoney(selectedDayInfo.pnl, currency, privacyMode, { signed: true })}
                  </span>
                </div>
                <div className="divide-y divide-white/[0.05] max-h-32 overflow-y-auto obsidian-scroll">
                  {selectedDayInfo.trades.map((tr) => (
                    <div key={tr.id} className="flex items-center justify-between py-1.5 text-xs">
                      <div className="flex items-center gap-2">
                        <TradeNumberBadge number={tr.tradeNumber} size="xs" />
                        <span className="font-num font-semibold text-[#F4F4F5]">
                          <PairLabel pair={tr.pair} />
                        </span>
                        <span className="text-zinc-500">{tr.status}</span>
                      </div>
                      <span
                        className={`font-num font-semibold ${
                          tr.pnlDollar >= 0 ? 'text-emerald-400' : 'text-rose-400'
                        }`}
                      >
                        {formatMoney(tr.pnlDollar, currency, privacyMode, { signed: true })}
                      </span>
                    </div>
                  ))}
                </div>
              </motion.div>
            )}
          </motion.div>
        </div>
      )}

      <AiCoachModal
        isOpen={aiCoachOpen}
        title="AI Coach Portfolio Analysis"
        subtitle={`Up to ${Math.min(25, closedTrades.length)} recent closed trades`}
        styleLabel={data.settings.aiCoachStyle || 'BALANCED'}
        onRunAnalysis={handleRunPortfolioCoach}
        onClose={() => setAiCoachOpen(false)}
      />
    </div>
  );
}
