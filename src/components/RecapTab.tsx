import { useCallback, useMemo, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  SlidersHorizontal,
  Sparkles,
  Wallet,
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

interface RecapTabProps {
  data: JournalDataV9;
  privacyMode: boolean;
  onOpenAccountsModal: () => void;
}

type RecapSubTab = 'OVERVIEW' | 'ANALYTICS' | 'PSYCHOLOGY';
type DateRangeFilter = 'ALL' | '7D' | '30D' | '90D' | 'YTD';

const DONUT_COLORS = ['#F4F4F5', '#10B981', '#F59E0B', '#38BDF8', '#A78BFA', '#F43F5E', '#71717A'];
const SESSION_ORDER: TradingSessionName[] = ['Asia', 'London', 'New York', 'Late / Off-Session'];

export function RecapTab({ data, privacyMode, onOpenAccountsModal }: RecapTabProps) {
  const lang = data.settings.appLanguage;
  const currency = data.settings.displayCurrency;

  const [subTab, setSubTab] = useState<RecapSubTab>('OVERVIEW');
  const [showFilters, setShowFilters] = useState(false);
  const [accountFilter, setAccountFilter] = useState('ALL');
  const [marketFilter, setMarketFilter] = useState<'ALL' | 'FUTURE' | 'SPOT'>('ALL');
  const [dateFilter, setDateFilter] = useState<DateRangeFilter>('ALL');
  const [tagFilter, setTagFilter] = useState('ALL');

  const [hoverPointIdx, setHoverPointIdx] = useState<number | null>(null);
  const [focusedPair, setFocusedPair] = useState<string | null>(null);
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
    const winRate = closedTrades.length > 0 ? (winCount / closedTrades.length) * 100 : 0;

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
    type CurveEvent = { time: number; delta: number; label: string };
    const events: CurveEvent[] = [
      ...closedTrades.map((tr) => ({
        time: tr.closeTimeMillis ?? tr.openTimeMillis,
        delta: tr.pnlDollar,
        label: `#${tr.tradeNumber} ${tr.pair}`,
      })),
      ...filteredCapTxs.map((tx) => ({
        time: tx.timestamp,
        delta: tx.type === 'DEPOSIT' ? tx.amount : -tx.amount,
        label: tx.type === 'DEPOSIT' ? 'Deposit' : 'Withdrawal',
      })),
    ].sort((a, b) => a.time - b.time);

    const curvePoints: { time: number; balance: number; label: string }[] = [
      {
        time: events[0] ? events[0].time - 86_400_000 : Date.now(),
        balance: startingBalance,
        label: 'Start',
      },
    ];

    let runningBal = startingBalance;
    let peak = startingBalance;
    let maxDdPct = 0;

    for (const ev of events) {
      runningBal += ev.delta;
      curvePoints.push({ time: ev.time, balance: runningBal, label: ev.label });
      if (runningBal > peak) peak = runningBal;
      if (peak > 0) {
        const dd = ((peak - runningBal) / peak) * 100;
        if (dd > maxDdPct) maxDdPct = dd;
      }
    }

    let bestStreak = 0;
    let curStreak = 0;
    for (const tr of closedTrades) {
      if (tr.pnlDollar > 0) {
        curStreak += 1;
        if (curStreak > bestStreak) bestStreak = curStreak;
      } else if (tr.pnlDollar < 0) {
        curStreak = 0;
      }
    }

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
      bestStreak,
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

  // Equity Curve SVG Geometry
  const curveSvg = useMemo(() => {
    const pts = overview.curvePoints;
    const w = 640;
    const h = 260;
    const padX = 16;
    const padY = 20;
    const vals = pts.map((p) => p.balance);
    const min = Math.min(...vals);
    const max = Math.max(...vals);
    const range = Math.max(1, max - min);

    const coords = pts.map((p, idx) => {
      const x = pts.length === 1 ? w / 2 : padX + (idx / (pts.length - 1)) * (w - padX * 2);
      const y = padY + ((max - p.balance) / range) * (h - padY * 2);
      return { x, y, ...p };
    });

    const lineD = coords
      .map((c, idx) => `${idx === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`)
      .join(' ');
    const areaD =
      coords.length > 1
        ? `${lineD} L ${coords[coords.length - 1].x.toFixed(1)} ${(h - padY).toFixed(1)} L ${coords[0].x.toFixed(1)} ${(h - padY).toFixed(1)} Z`
        : '';

    const isUp = overview.endingBalance >= overview.startingBalance;
    return { w, h, coords, lineD, areaD, isUp };
  }, [overview]);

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

  const focusedSlice =
    donutData.slices.find((s) => s.pair === focusedPair) ?? null;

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
    <div className="space-y-4">
      {/* Single-Row Header: Overview | Analytics | Psychology + Filter + Wallet */}
      <div className="flex items-center justify-between gap-2">
        <div className="inline-flex rounded-full bg-[#141417] border border-white/[0.08] p-1 overflow-x-auto">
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
              className={`px-3.5 py-1.5 rounded-full text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                subTab === tab.id
                  ? 'bg-[#F4F4F5] text-[#09090B]'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setShowFilters((v) => !v)}
            className={`relative p-2.5 rounded-full border transition-colors cursor-pointer ${
              showFilters || activeFilterCount > 0
                ? 'bg-[#F4F4F5] text-[#09090B] border-transparent'
                : 'bg-[#141417] border-white/[0.08] text-zinc-300 hover:text-white'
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

          <button
            type="button"
            onClick={onOpenAccountsModal}
            className="p-2.5 rounded-full bg-[#141417] border border-white/[0.08] text-zinc-300 hover:text-white transition-colors cursor-pointer"
            aria-label="Accounts and Capital"
            title={t(lang, 'accountsAndCapital')}
          >
            <Wallet className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Expandable Account / Market / Date / Tags Filters */}
      {showFilters && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          <select
            value={accountFilter}
            onChange={(e) => setAccountFilter(e.target.value)}
            className="obsidian-input w-full px-3 py-2 text-xs"
          >
            <option value="ALL" className="bg-[#141417]">
              {t(lang, 'allAccounts')}
            </option>
            {data.accounts.map((acc) => (
              <option key={acc.id} value={acc.id} className="bg-[#141417]">
                {acc.name}
              </option>
            ))}
          </select>

          <select
            value={marketFilter}
            onChange={(e) => setMarketFilter(e.target.value as 'ALL' | 'FUTURE' | 'SPOT')}
            className="obsidian-input w-full px-3 py-2 text-xs"
          >
            <option value="ALL" className="bg-[#141417]">
              All Markets
            </option>
            <option value="FUTURE" className="bg-[#141417]">
              Future
            </option>
            <option value="SPOT" className="bg-[#141417]">
              Spot
            </option>
          </select>

          <select
            value={dateFilter}
            onChange={(e) => setDateFilter(e.target.value as DateRangeFilter)}
            className="obsidian-input w-full px-3 py-2 text-xs"
          >
            <option value="ALL" className="bg-[#141417]">
              All Time
            </option>
            <option value="7D" className="bg-[#141417]">
              Last 7 Days
            </option>
            <option value="30D" className="bg-[#141417]">
              Last 30 Days
            </option>
            <option value="90D" className="bg-[#141417]">
              Last 90 Days
            </option>
            <option value="YTD" className="bg-[#141417]">
              Year to Date
            </option>
          </select>

          <select
            value={tagFilter}
            onChange={(e) => setTagFilter(e.target.value)}
            className="obsidian-input w-full px-3 py-2 text-xs"
          >
            <option value="ALL" className="bg-[#141417]">
              {t(lang, 'allTags')}
            </option>
            {data.tradeTags.map((tg) => (
              <option key={tg.id} value={tg.name} className="bg-[#141417]">
                {tg.name}
              </option>
            ))}
          </select>
        </div>
      )}

      {/* ==================== OVERVIEW ==================== */}
      {subTab === 'OVERVIEW' && (
        <div className="space-y-4">
          {/* Row 1: Single 5-Column KPI Strip (Ending Balance + 4 Core KPIs) */}
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
            {/* Ending Balance */}
            <div className="col-span-2 lg:col-span-1 bento-card p-3.5">
              <div className="text-xs text-zinc-400">{t(lang, 'endingBalance')}</div>
              <div className="font-num text-xl font-bold text-[#F4F4F5] tracking-tight mt-1 truncate">
                {formatMoney(overview.endingBalance, currency, privacyMode)}
              </div>
              <div className="flex items-center gap-1.5 font-num text-[11px] font-semibold mt-0.5">
                <span
                  className={
                    overview.netReturnPct >= 0 ? 'text-emerald-400' : 'text-rose-400'
                  }
                >
                  {formatPercent(overview.netReturnPct)}
                </span>
                <span className="text-zinc-600">·</span>
                <span className="text-zinc-300">{formatR(overview.totalR)}</span>
              </div>
            </div>

            {/* Starting Balance */}
            <div className="bento-card p-3.5">
              <div className="text-xs text-zinc-400">{t(lang, 'startingBalance')}</div>
              <div className="font-num text-xl font-bold text-[#F4F4F5] mt-1 truncate">
                {formatMoney(overview.startingBalance, currency, privacyMode)}
              </div>
              <div className="font-num text-[11px] text-zinc-500 mt-0.5">Base capital</div>
            </div>

            {/* Total Gain/Loss */}
            <div className="bento-card p-3.5">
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
                {formatMoney(overview.totalGainLoss, currency, privacyMode, { signed: true })}
              </div>
              <div className="font-num text-[11px] text-zinc-500 mt-0.5">
                Net {formatPercent(overview.netReturnPct)}
              </div>
            </div>

            {/* Win Rate */}
            <div className="bento-card p-3.5">
              <div className="text-xs text-zinc-400">{t(lang, 'winRate')}</div>
              <div className="font-num text-xl font-bold text-[#F4F4F5] mt-1">
                {overview.winRate.toFixed(1)}%
              </div>
              <div className="font-num text-[11px] text-zinc-500 mt-0.5">
                {overview.winCount}W / {overview.lossCount}L
              </div>
            </div>

            {/* Profit Factor */}
            <div className="bento-card p-3.5">
              <div className="text-xs text-zinc-400">{t(lang, 'profitFactor')}</div>
              <div className="font-num text-xl font-bold text-[#F4F4F5] mt-1">
                {overview.profitFactor === Infinity
                  ? '∞'
                  : overview.profitFactor.toFixed(2)}
              </div>
              <div className="font-num text-[11px] text-zinc-500 mt-0.5">
                {closedTrades.length} closed trades
              </div>
            </div>
          </div>

          {/* Row 2: Side-by-Side 12-Column Split (Account Balance Curve + Statistics) */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
            {/* Left (7 cols): Account Balance Curve */}
            <div className="lg:col-span-7 bento-card p-4 flex flex-col gap-2.5">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-[#F4F4F5]">
                  {t(lang, 'accountBalanceCurve')}
                </h3>
                {hoverPointIdx !== null && curveSvg.coords[hoverPointIdx] ? (
                  <div className="font-num text-xs text-zinc-300 truncate">
                    {curveSvg.coords[hoverPointIdx].label} ·{' '}
                    <span className="font-semibold text-[#F4F4F5]">
                      {formatMoney(curveSvg.coords[hoverPointIdx].balance, currency, privacyMode)}
                    </span>{' '}
                    <span className="text-zinc-500">
                      ({formatShortDate(curveSvg.coords[hoverPointIdx].time)})
                    </span>
                  </div>
                ) : (
                  <span className="font-num text-xs text-zinc-500">
                    {curveSvg.coords.length} points
                  </span>
                )}
              </div>

              <div className="relative flex-1 flex items-center rounded-2xl bg-[#09090B] border border-white/[0.05] p-3">
                <svg
                  viewBox={`0 0 ${curveSvg.w} ${curveSvg.h}`}
                  className="w-full h-56 lg:h-[320px] overflow-visible"
                  onMouseLeave={() => setHoverPointIdx(null)}
                >
                  <defs>
                    <linearGradient id="equityGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop
                        offset="0%"
                        stopColor={curveSvg.isUp ? '#10B981' : '#F43F5E'}
                        stopOpacity="0.25"
                      />
                      <stop
                        offset="100%"
                        stopColor={curveSvg.isUp ? '#10B981' : '#F43F5E'}
                        stopOpacity="0.0"
                      />
                    </linearGradient>
                  </defs>

                  {curveSvg.areaD && <path d={curveSvg.areaD} fill="url(#equityGrad)" />}
                  <path
                    d={curveSvg.lineD}
                    fill="none"
                    stroke={curveSvg.isUp ? '#10B981' : '#F43F5E'}
                    strokeWidth="2.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />

                  {curveSvg.coords.map((pt, idx) => (
                    <g key={`${pt.time}_${idx}`}>
                      {hoverPointIdx === idx && (
                        <line
                          x1={pt.x}
                          x2={pt.x}
                          y1={12}
                          y2={curveSvg.h - 12}
                          stroke="rgba(255,255,255,0.16)"
                          strokeDasharray="3 3"
                        />
                      )}
                      <circle
                        cx={pt.x}
                        cy={pt.y}
                        r={hoverPointIdx === idx ? 5 : 3}
                        fill={curveSvg.isUp ? '#10B981' : '#F43F5E'}
                        stroke="#09090B"
                        strokeWidth="2"
                      />
                      <rect
                        x={pt.x - 16}
                        y={0}
                        width={32}
                        height={curveSvg.h}
                        fill="transparent"
                        className="cursor-pointer"
                        onMouseEnter={() => setHoverPointIdx(idx)}
                        onClick={() => setHoverPointIdx(idx)}
                      />
                    </g>
                  ))}
                </svg>

                {/* Tiny 28px floating AI sparkle icon in bottom-right corner of Account Balance Curve */}
                <button
                  type="button"
                  onClick={() => setAiCoachOpen(true)}
                  title="AI Coach Analysis (up to 25 closed trades)"
                  aria-label="Open AI Coach Analysis"
                  className="absolute bottom-2.5 right-2.5 h-7 w-7 rounded-full bg-[#1D1D22]/90 border border-white/[0.14] text-[#F4F4F5] hover:bg-[#F4F4F5] hover:text-[#09090B] flex items-center justify-center shadow-lg transition-colors cursor-pointer"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            {/* Right (5 cols): Visual 4-Block Statistics */}
            <div className="lg:col-span-5 bento-card p-4 space-y-3 flex flex-col justify-between">
              <h3 className="text-sm font-semibold text-[#F4F4F5]">{t(lang, 'statistics')}</h3>

              {/* Block 1: Outcome Ratio Bar */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-zinc-400">Outcome Ratio</span>
                  <div className="flex items-center gap-2.5 font-num text-[11px]">
                    <span className="text-emerald-400">{overview.winCount} Win</span>
                    <span className="text-zinc-400">{overview.bepCount} BEP</span>
                    <span className="text-rose-400">{overview.lossCount} Loss</span>
                  </div>
                </div>
                <div className="h-2 w-full rounded-full bg-[#1D1D22] overflow-hidden flex">
                  {closedTrades.length > 0 && (
                    <>
                      <div
                        className="bg-emerald-500 h-full"
                        style={{ width: `${(overview.winCount / closedTrades.length) * 100}%` }}
                      />
                      <div
                        className="bg-zinc-500 h-full"
                        style={{ width: `${(overview.bepCount / closedTrades.length) * 100}%` }}
                      />
                      <div
                        className="bg-rose-500 h-full"
                        style={{ width: `${(overview.lossCount / closedTrades.length) * 100}%` }}
                      />
                    </>
                  )}
                </div>
              </div>

              {/* Block 2: Avg Win vs Loss & Best vs Worst Tug-of-War Bars */}
              <div className="space-y-2.5 pt-2.5 border-t border-white/[0.06]">
                {/* Avg Win vs Avg Loss */}
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-xs gap-2">
                    <span className="font-num font-semibold text-emerald-400 truncate">
                      Avg Win {formatMoney(overview.avgWin, currency, privacyMode)}
                    </span>
                    <span className="font-num font-semibold text-rose-400 truncate">
                      Avg Loss -{formatMoney(overview.avgLoss, currency, privacyMode)}
                    </span>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-[#1D1D22] overflow-hidden flex">
                    <div
                      className="bg-emerald-500 h-full"
                      style={{
                        width: `${
                          overview.avgWin + overview.avgLoss > 0
                            ? (overview.avgWin / (overview.avgWin + overview.avgLoss)) * 100
                            : 50
                        }%`,
                      }}
                    />
                    <div className="bg-rose-500 h-full flex-1" />
                  </div>
                </div>

                {/* Best vs Worst */}
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-xs gap-2">
                    <span className="font-num font-semibold text-emerald-400 truncate">
                      Best {formatMoney(overview.bestTrade, currency, privacyMode, { signed: true })}
                    </span>
                    <span className="font-num font-semibold text-rose-400 truncate">
                      Worst {formatMoney(overview.worstTrade, currency, privacyMode)}
                    </span>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-[#1D1D22] overflow-hidden flex">
                    <div
                      className="bg-emerald-500 h-full"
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
                  </div>
                </div>
              </div>

              {/* Block 3: Long vs Short Mini-Tiles */}
              <div className="grid grid-cols-2 gap-2.5 pt-2.5 border-t border-white/[0.06]">
                <div className="rounded-xl bg-[#1D1D22]/70 p-3">
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-[11px] font-semibold text-emerald-400">LONG</span>
                    <span className="font-num text-[11px] text-zinc-400">
                      {overview.longsCount} · {overview.longWr.toFixed(0)}%
                    </span>
                  </div>
                  <div
                    className={`font-num text-base font-bold mt-1 truncate ${
                      overview.longPnl >= 0 ? 'text-emerald-400' : 'text-rose-400'
                    }`}
                  >
                    {formatMoney(overview.longPnl, currency, privacyMode, { signed: true })}
                  </div>
                </div>

                <div className="rounded-xl bg-[#1D1D22]/70 p-3">
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-[11px] font-semibold text-rose-400">SHORT</span>
                    <span className="font-num text-[11px] text-zinc-400">
                      {overview.shortsCount} · {overview.shortWr.toFixed(0)}%
                    </span>
                  </div>
                  <div
                    className={`font-num text-base font-bold mt-1 truncate ${
                      overview.shortPnl >= 0 ? 'text-emerald-400' : 'text-rose-400'
                    }`}
                  >
                    {formatMoney(overview.shortPnl, currency, privacyMode, { signed: true })}
                  </div>
                </div>
              </div>

              {/* Block 4: 2x3 Highlights Grid */}
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-3 gap-y-2.5 pt-2.5 border-t border-white/[0.06]">
                <div>
                  <div className="text-[11px] text-zinc-500">Total Trades</div>
                  <div className="font-num text-sm font-semibold text-[#F4F4F5] mt-0.5">
                    {filteredTrades.length}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-zinc-500">Avg R-Multiple</div>
                  <div className="font-num text-sm font-semibold text-[#F4F4F5] mt-0.5">
                    {formatR(overview.avgR)}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-zinc-500">Expectancy</div>
                  <div
                    className={`font-num text-sm font-semibold mt-0.5 truncate ${
                      overview.expectancy >= 0 ? 'text-emerald-400' : 'text-rose-400'
                    }`}
                  >
                    {formatMoney(overview.expectancy, currency, privacyMode, { signed: true })}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-zinc-500">Max Drawdown</div>
                  <div className="font-num text-sm font-semibold text-rose-400 mt-0.5">
                    -{overview.maxDdPct.toFixed(2)}%
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-zinc-500">Best Win Streak</div>
                  <div className="font-num text-sm font-semibold text-emerald-400 mt-0.5">
                    {overview.bestStreak}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-zinc-500">Total Fees</div>
                  <div className="font-num text-sm font-semibold text-zinc-300 mt-0.5 truncate">
                    {formatMoney(overview.totalFees, currency, privacyMode)}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ==================== ANALYTICS ==================== */}
      {subTab === 'ANALYTICS' && (
        <div className="space-y-4">
          {/* Row 1: Gain vs. Loss (Monthly) [7 cols] + Pair Breakdown Donut [5 cols] */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
            {/* Left (7 cols): Gain vs. Loss (Monthly) */}
            <div className="lg:col-span-7 bento-card p-4 flex flex-col gap-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-[#F4F4F5]">
                  {t(lang, 'gainVsLossMonthly')}
                </h3>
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
              </div>

              {analytics.monthlyBars.length === 0 ? (
                <div className="flex-1 min-h-[210px] lg:h-[230px] flex items-center justify-center rounded-2xl bg-[#09090B] border border-white/[0.05]">
                  <p className="text-xs text-zinc-500">No closed trades in range.</p>
                </div>
              ) : (
                <div className="flex-1 flex items-end justify-around gap-3 h-[210px] lg:h-[230px] pt-4 px-3 rounded-2xl bg-[#09090B] border border-white/[0.05]">
                  {(() => {
                    const maxVal = Math.max(
                      1,
                      ...analytics.monthlyBars.flatMap((m) => [m.gain, m.loss])
                    );
                    return analytics.monthlyBars.map((m) => (
                      <div
                        key={m.label}
                        className="flex flex-col items-center gap-2 flex-1 max-w-[76px] h-full justify-end pb-2.5"
                      >
                        <div className="flex items-end gap-1.5 flex-1 max-h-[155px] w-full justify-center">
                          <div
                            className="w-4 rounded-t-md bg-emerald-500/90 transition-all"
                            style={{ height: `${Math.max(4, (m.gain / maxVal) * 100)}%` }}
                            title={`Gain: ${formatMoney(m.gain, currency, privacyMode)}`}
                          />
                          <div
                            className="w-4 rounded-t-md bg-rose-500/90 transition-all"
                            style={{ height: `${Math.max(4, (m.loss / maxVal) * 100)}%` }}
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
              )}
            </div>

            {/* Right (5 cols): Interactive Pair Breakdown Donut */}
            <div className="lg:col-span-5 bento-card p-4 flex flex-col gap-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-[#F4F4F5]">{t(lang, 'pairBreakdown')}</h3>
                <span className="text-[11px] text-zinc-500">Tap slice to focus</span>
              </div>

              {donutData.slices.length === 0 ? (
                <div className="flex-1 min-h-[210px] flex items-center justify-center">
                  <p className="text-xs text-zinc-500">No pair data yet.</p>
                </div>
              ) : (
                <div className="flex-1 grid grid-cols-1 sm:grid-cols-[auto_1fr] gap-4 items-center">
                  <div className="relative mx-auto w-40 h-40 flex items-center justify-center shrink-0">
                    <svg viewBox="0 0 160 160" className="w-full h-full -rotate-90">
                      {donutData.slices.map((sl) => {
                        const isFocused = focusedPair === sl.pair;
                        const isDimmed = focusedPair !== null && !isFocused;
                        return (
                          <circle
                            key={sl.pair}
                            cx="80"
                            cy="80"
                            r={donutData.radius}
                            fill="transparent"
                            stroke={sl.color}
                            strokeWidth={isFocused ? 20 : 16}
                            strokeDasharray={`${Math.max(1, sl.dash - 2)} ${donutData.circumference}`}
                            strokeDashoffset={-sl.offset}
                            opacity={isDimmed ? 0.25 : 1}
                            className="transition-all duration-200 cursor-pointer"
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
                            {focusedSlice.pair}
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

                  <div className="space-y-1 max-h-[210px] overflow-y-auto pr-1">
                    {donutData.slices.map((sl) => {
                      const isFocused = focusedPair === sl.pair;
                      return (
                        <button
                          key={sl.pair}
                          type="button"
                          onClick={() =>
                            setFocusedPair((cur) => (cur === sl.pair ? null : sl.pair))
                          }
                          className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl transition-colors cursor-pointer ${
                            isFocused ? 'bg-[#1D1D22]' : 'hover:bg-white/[0.03]'
                          }`}
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <span
                              className="h-2.5 w-2.5 rounded-xs shrink-0"
                              style={{ backgroundColor: sl.color }}
                            />
                            <span className="font-num text-xs font-semibold text-[#F4F4F5] truncate">
                              {sl.pair}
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
            </div>
          </div>

          {/* Row 2: 3-Column Bento Grid (Strategy Breakdown, Custom Tag Breakdown, Trading Session Performance) */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-stretch">
            {/* Col 1: Strategy Breakdown */}
            <div className="bento-card p-4 space-y-2.5 flex flex-col">
              <h3 className="text-sm font-semibold text-[#F4F4F5]">
                {t(lang, 'strategyBreakdown')}
              </h3>
              {analytics.strategies.length === 0 ? (
                <p className="text-xs text-zinc-500 py-6 text-center">No strategy data yet.</p>
              ) : (
                <div className="space-y-2.5 max-h-[240px] overflow-y-auto pr-1">
                  {(() => {
                    const maxAbsPnl = Math.max(
                      1,
                      ...analytics.strategies.map((s) => Math.abs(s.pnl))
                    );
                    return analytics.strategies.map((s) => {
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
                          <div className="h-1 w-full rounded-full bg-[#1D1D22] overflow-hidden">
                            <div
                              className={`h-full rounded-full ${
                                s.pnl >= 0 ? 'bg-emerald-500' : 'bg-rose-500'
                              }`}
                              style={{ width: `${barPct}%` }}
                            />
                          </div>
                        </div>
                      );
                    });
                  })()}
                </div>
              )}
            </div>

            {/* Col 2: Custom Tag Breakdown */}
            <div className="bento-card p-4 space-y-2.5 flex flex-col">
              <h3 className="text-sm font-semibold text-[#F4F4F5]">
                {t(lang, 'customTagBreakdown')}
              </h3>
              {analytics.tags.length === 0 ? (
                <p className="text-xs text-zinc-500 py-6 text-center">
                  No tagged closed trades yet.
                </p>
              ) : (
                <div className="space-y-2.5 max-h-[240px] overflow-y-auto pr-1">
                  {(() => {
                    const maxAbsPnl = Math.max(
                      1,
                      ...analytics.tags.map((tg) => Math.abs(tg.pnl))
                    );
                    return analytics.tags.map((tg) => {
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
                          <div className="h-1 w-full rounded-full bg-[#1D1D22] overflow-hidden">
                            <div
                              className={`h-full rounded-full ${
                                tg.pnl >= 0 ? 'bg-emerald-500' : 'bg-rose-500'
                              }`}
                              style={{ width: `${barPct}%` }}
                            />
                          </div>
                        </div>
                      );
                    });
                  })()}
                </div>
              )}
            </div>

            {/* Col 3: Trading Session Performance (clean names without (N) count) */}
            <div className="bento-card p-4 space-y-2.5 flex flex-col">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-[#F4F4F5]">
                  {t(lang, 'tradingSessionPerformance')}
                </h3>
                <span className="font-num text-[10px] text-zinc-500 truncate">
                  {data.settings.sessionTimezone}
                </span>
              </div>

              <div className="space-y-2.5">
                {(() => {
                  const maxAbsPnl = Math.max(
                    1,
                    ...analytics.sessions.map((s) => Math.abs(s.pnl))
                  );
                  return analytics.sessions.map((sess) => {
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
                        <div className="h-1 w-full rounded-full bg-[#1D1D22] overflow-hidden">
                          {barPct > 0 && (
                            <div
                              className={`h-full rounded-full ${
                                sess.pnl >= 0 ? 'bg-emerald-500' : 'bg-rose-500'
                              }`}
                              style={{ width: `${barPct}%` }}
                            />
                          )}
                        </div>
                      </div>
                    );
                  });
                })()}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ==================== PSYCHOLOGY ==================== */}
      {subTab === 'PSYCHOLOGY' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
          {/* Left (5 cols): Rule Discipline & Psychology */}
          <div className="lg:col-span-5 bento-card p-4 flex flex-col gap-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-[#F4F4F5]">
                {t(lang, 'ruleDisciplinePsychology')}
              </h3>
              <div className="inline-flex rounded-full bg-[#1D1D22] p-0.5">
                <button
                  type="button"
                  onClick={() => setPsychMode('RULE')}
                  className={`px-2.5 py-1 rounded-full text-[11px] font-semibold transition-colors cursor-pointer ${
                    psychMode === 'RULE'
                      ? 'bg-[#F4F4F5] text-[#09090B]'
                      : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  Rule Check
                </button>
                <button
                  type="button"
                  onClick={() => setPsychMode('EMOTION')}
                  className={`px-2.5 py-1 rounded-full text-[11px] font-semibold transition-colors cursor-pointer ${
                    psychMode === 'EMOTION'
                      ? 'bg-[#F4F4F5] text-[#09090B]'
                      : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  Emotion Before
                </button>
              </div>
            </div>

            {psychMode === 'RULE' ? (
              <div className="space-y-2.5 flex-1 flex flex-col justify-between">
                {psychology.rules.map((g) => {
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
                    <div key={g.status} className="rounded-2xl bg-[#1D1D22]/70 p-3.5 space-y-2">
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
                          className={`font-num text-lg font-bold ${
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

                      <div className="h-1.5 w-full rounded-full bg-[#09090B] overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all ${accentBar}`}
                          style={{ width: `${wr}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : psychology.emotions.length === 0 ? (
              <div className="flex-1 flex items-center justify-center py-8">
                <p className="text-xs text-zinc-500">No closed trades with emotions logged yet.</p>
              </div>
            ) : (
              <div className="space-y-2.5 max-h-[360px] overflow-y-auto pr-1">
                {psychology.emotions.map((em) => {
                  const wr = em.count > 0 ? (em.wins / em.count) * 100 : 0;
                  const barColor = em.pnl >= 0 ? 'bg-emerald-500' : 'bg-rose-500';
                  return (
                    <div key={em.emotion} className="rounded-2xl bg-[#1D1D22]/70 p-3.5 space-y-2">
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
                      <div className="h-1.5 w-full rounded-full bg-[#09090B] overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all ${barColor}`}
                          style={{ width: `${wr}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Right (7 cols): Monthly PnL Calendar (borderless empty cells, compact height) */}
          <div className="lg:col-span-7 bento-card p-4 flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-[#F4F4F5]">
                {t(lang, 'monthlyPnlCalendar')}
              </h3>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => shiftMonth(-1)}
                  className="p-1.5 rounded-xl bg-[#1D1D22] text-zinc-400 hover:text-white cursor-pointer"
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
                  className="p-1.5 rounded-xl bg-[#1D1D22] text-zinc-400 hover:text-white cursor-pointer"
                  aria-label="Next month"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="grid grid-cols-7 gap-1.5 text-center">
              {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((wd) => (
                <div key={wd} className="text-[11px] font-medium text-zinc-500 py-0.5">
                  {wd}
                </div>
              ))}

              {calendarCells.map((cell, idx) => {
                if (!cell) {
                  // Borderless empty leading pad cell
                  return <div key={`pad_${idx}`} className="h-12 lg:h-[52px]" />;
                }
                const dayInfo = psychology.dayMap.get(cell.key);
                const isSelected = selectedDayKey === cell.key;

                if (!dayInfo) {
                  // Borderless empty day cell
                  return (
                    <div
                      key={cell.key}
                      className="h-12 lg:h-[52px] flex flex-col items-center justify-center rounded-xl text-zinc-600"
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
                    className={`h-12 lg:h-[52px] flex flex-col items-center justify-center rounded-xl px-1 transition-colors cursor-pointer ${
                      isProfit
                        ? 'bg-emerald-500/15 text-emerald-300'
                        : isLoss
                        ? 'bg-rose-500/15 text-rose-300'
                        : 'bg-[#1D1D22] text-zinc-300'
                    } ${isSelected ? 'ring-1 ring-[#F4F4F5]' : ''}`}
                  >
                    <span className="font-num text-[11px] opacity-80 leading-none">
                      {cell.day}
                    </span>
                    <span className="font-num text-[10px] font-semibold truncate max-w-full mt-1 leading-none">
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
              <div className="pt-2.5 border-t border-white/[0.06] space-y-1.5">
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
                <div className="divide-y divide-white/[0.05] max-h-32 overflow-y-auto">
                  {selectedDayInfo.trades.map((tr) => (
                    <div key={tr.id} className="flex items-center justify-between py-1.5 text-xs">
                      <div className="flex items-center gap-2">
                        <span className="font-num text-zinc-500">#{tr.tradeNumber}</span>
                        <span className="font-num font-semibold text-[#F4F4F5]">{tr.pair}</span>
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
              </div>
            )}
          </div>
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
