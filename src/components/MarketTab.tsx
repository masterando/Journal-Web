import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertCircle,
  CheckCircle2,
  Lock,
  Maximize2,
  Minimize2,
  Plus,
  RefreshCw,
  Search,
  SlidersHorizontal,
} from 'lucide-react';
import {
  JournalDataV9,
  MarketType,
  MtmUpdate,
  RiskStatus,
  Trade,
} from '../types/journal';
import {
  calculateTradePnlFromExit,
  getLatestMtmForTrade,
  getRemainingPositionPercent,
  parseTags,
} from '../utils/calculations';
import { formatDateTime, formatMoney, formatPercent, formatPrice, formatR } from '../utils/format';
import { formatRuleCheckLabel, t } from '../utils/i18n';
import { fetchLivePrice } from '../utils/livePrices';
import { uid } from '../utils/storage';
import { EmptyStateCandles } from './EmptyStateCandles';
import { AnimatedNumber, KpiSheenBar, obsidianEase } from './MotionPrimitives';
import { ObsidianDatePicker } from './ObsidianDatePicker';
import { ObsidianSelect } from './ObsidianSelect';
import { PairLabel } from './PairLabel';
import { TradeDetail } from './TradeDetail';

interface MarketTabProps {
  marketType: MarketType;
  data: JournalDataV9;
  riskStatus: RiskStatus;
  privacyMode: boolean;
  selectedTradeId: string | null;
  onSelectTrade: (tradeId: string | null) => void;
  onRequestAddTrade: (market: MarketType) => void;
  onEditTrade: (trade: Trade) => void;
  onDeleteTrade: (tradeId: string) => void;
  onUpdateData: (updater: (prev: JournalDataV9) => JournalDataV9) => void;
}

type MarketTimeFilter =
  | 'ALL'
  | 'THIS_MONTH'
  | 'LAST_MONTH'
  | 'THIS_YEAR'
  | 'LAST_YEAR'
  | 'CUSTOM';

function parseLocalDateBoundary(dateStr: string, endOfDay: boolean): number | null {
  if (!dateStr) return null;
  const parts = dateStr.split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return null;
  const [year, month, day] = parts;
  return endOfDay
    ? new Date(year, month - 1, day, 23, 59, 59, 999).getTime()
    : new Date(year, month - 1, day, 0, 0, 0, 0).getTime();
}

export function MarketTab({
  marketType,
  data,
  riskStatus,
  privacyMode,
  selectedTradeId,
  onSelectTrade,
  onRequestAddTrade,
  onEditTrade,
  onDeleteTrade,
  onUpdateData,
}: MarketTabProps) {
  const lang = data.settings.appLanguage;
  const [searchQuery, setSearchQuery] = useState('');
  const [showFilters, setShowFilters] = useState(false);
  const [timeFilter, setTimeFilter] = useState<MarketTimeFilter>('ALL');
  const [customDateFrom, setCustomDateFrom] = useState('');
  const [customDateTo, setCustomDateTo] = useState('');
  const [accountFilter, setAccountFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [strategyFilter, setStrategyFilter] = useState('ALL');
  const [tagFilter, setTagFilter] = useState('ALL');
  const [pendingDetailAction, setPendingDetailAction] = useState<'MTM' | 'CLOSE' | null>(null);
  const [compactCards, setCompactCards] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem('journal_compact_trade_cards') === '1';
    } catch {
      return false;
    }
  });
  const [hoveredCompactId, setHoveredCompactId] = useState<string | null>(null);
  const hoverIntentTimerRef = useRef<number | null>(null);

  const clearHoverIntent = () => {
    if (hoverIntentTimerRef.current) {
      window.clearTimeout(hoverIntentTimerRef.current);
      hoverIntentTimerRef.current = null;
    }
    setHoveredCompactId(null);
  };

  const handleCardMouseEnter = (tradeId: string) => {
    if (!compactCards) return;
    if (hoverIntentTimerRef.current) {
      window.clearTimeout(hoverIntentTimerRef.current);
    }
    hoverIntentTimerRef.current = window.setTimeout(() => {
      setHoveredCompactId(tradeId);
      hoverIntentTimerRef.current = null;
    }, 70);
  };

  const handleCardMouseLeave = (tradeId: string) => {
    if (hoverIntentTimerRef.current) {
      window.clearTimeout(hoverIntentTimerRef.current);
      hoverIntentTimerRef.current = null;
    }
    setHoveredCompactId((prev) => (prev === tradeId ? null : prev));
  };

  const toggleCompactCards = () => {
    clearHoverIntent();
    setCompactCards((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem('journal_compact_trade_cards', next ? '1' : '0');
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  };

  const [syncingMtm, setSyncingMtm] = useState(false);
  const [syncingTradeIds, setSyncingTradeIds] = useState<Record<string, boolean>>({});
  const [syncFeedback, setSyncFeedback] = useState<string | null>(null);
  const [syncSnackbar, setSyncSnackbar] = useState<{ message: string; ok: boolean } | null>(null);
  const [mtmFlashDir, setMtmFlashDir] = useState<'green' | 'red' | null>(null);
  const [cardFlashDirs, setCardFlashDirs] = useState<Record<string, 'green' | 'red'>>({});
  const snackbarTimerRef = useRef<number | null>(null);
  const flashTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (snackbarTimerRef.current) window.clearTimeout(snackbarTimerRef.current);
      if (flashTimerRef.current) window.clearTimeout(flashTimerRef.current);
      if (hoverIntentTimerRef.current) window.clearTimeout(hoverIntentTimerRef.current);
    };
  }, []);

  const showSyncSnackbar = (message: string, ok: boolean) => {
    setSyncSnackbar({ message, ok });
    if (snackbarTimerRef.current) {
      window.clearTimeout(snackbarTimerRef.current);
    }
    snackbarTimerRef.current = window.setTimeout(() => {
      setSyncSnackbar(null);
      setSyncFeedback(null);
      snackbarTimerRef.current = null;
    }, 3500);
  };

  const marketTrades = useMemo(
    () =>
      data.trades
        .filter((tr) => tr.marketType === marketType && !tr.isDummy)
        .sort((a, b) => b.openTimeMillis - a.openTimeMillis),
    [data.trades, marketType]
  );

  const activeBreaches =
    marketType === 'FUTURE' ? riskStatus.futureBreaches : riskStatus.spotBreaches;
  const isRiskLocked = activeBreaches.length > 0;

  const runningTrades = useMemo(
    () => marketTrades.filter((tr) => tr.status === 'RUN'),
    [marketTrades]
  );

  const realizedSummary = useMemo(() => {
    const closed = marketTrades.filter((tr) => tr.status !== 'RUN');
    const closedPnl = closed.reduce((s, tr) => s + tr.pnlDollar, 0);
    const closedR = closed.reduce((s, tr) => s + tr.pnlRMultiple, 0);
    const runIds = new Set(runningTrades.map((r) => r.id));
    const partialPnl = data.partialExits
      .filter((p) => runIds.has(p.tradeId))
      .reduce((s, p) => s + p.realizedPnlDollar, 0);

    const wins = closed.filter((tr) => tr.pnlDollar > 0).length;
    const losses = closed.filter((tr) => tr.pnlDollar < 0).length;
    const beps = closed.filter((tr) => tr.pnlDollar === 0 || tr.status === 'BEP').length;
    const winRate = closed.length > 0 ? (wins / closed.length) * 100 : 0;

    return {
      totalDollar: closedPnl + partialPnl,
      totalR: closedR,
      closedCount: closed.length,
      wins,
      losses,
      beps,
      winRate,
    };
  }, [marketTrades, runningTrades, data.partialExits]);

  const unrealizedSummary = useMemo(() => {
    let totalUnrealized = 0;
    for (const tr of runningTrades) {
      const latest = getLatestMtmForTrade(tr.id, data.mtmUpdates);
      if (latest) totalUnrealized += latest.unrealizedPnlDollar;
    }
    return totalUnrealized;
  }, [runningTrades, data.mtmUpdates]);

  const filteredTrades = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const now = new Date();
    let timeStartMs: number | null = null;
    let timeEndMs: number | null = null;

    if (timeFilter === 'THIS_MONTH') {
      timeStartMs = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0).getTime();
      timeEndMs = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59, 999).getTime();
    } else if (timeFilter === 'LAST_MONTH') {
      timeStartMs = new Date(now.getFullYear(), now.getMonth() - 1, 1, 0, 0, 0, 0).getTime();
      timeEndMs = new Date(now.getFullYear(), now.getMonth(), 0, 23, 59, 59, 999).getTime();
    } else if (timeFilter === 'THIS_YEAR') {
      timeStartMs = new Date(now.getFullYear(), 0, 1, 0, 0, 0, 0).getTime();
      timeEndMs = new Date(now.getFullYear(), 11, 31, 23, 59, 59, 999).getTime();
    } else if (timeFilter === 'LAST_YEAR') {
      timeStartMs = new Date(now.getFullYear() - 1, 0, 1, 0, 0, 0, 0).getTime();
      timeEndMs = new Date(now.getFullYear() - 1, 11, 31, 23, 59, 59, 999).getTime();
    } else if (timeFilter === 'CUSTOM') {
      timeStartMs = parseLocalDateBoundary(customDateFrom, false);
      timeEndMs = parseLocalDateBoundary(customDateTo, true);
    }

    return marketTrades.filter((tr) => {
      if (timeStartMs !== null && tr.openTimeMillis < timeStartMs) return false;
      if (timeEndMs !== null && tr.openTimeMillis > timeEndMs) return false;
      if (accountFilter !== 'ALL' && tr.accountId !== accountFilter) return false;
      if (statusFilter !== 'ALL' && tr.status !== statusFilter) return false;
      if (strategyFilter !== 'ALL' && tr.strategy !== strategyFilter) return false;
      if (tagFilter !== 'ALL' && !parseTags(tr.tags).includes(tagFilter)) return false;
      if (q) {
        const hay = `${tr.pair} ${tr.strategy} ${tr.tags} #${tr.tradeNumber} ${tr.side} ${tr.status}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [
    marketTrades,
    timeFilter,
    customDateFrom,
    customDateTo,
    accountFilter,
    statusFilter,
    strategyFilter,
    tagFilter,
    searchQuery,
  ]);

  const tradesLoggedMeta = useMemo(() => {
    if (filteredTrades.length === 0) {
      return { topPair: '', topStrat: '', fallback: 'No trades logged' };
    }
    const pairCounts = new Map<string, number>();
    const stratCounts = new Map<string, number>();
    for (const tr of filteredTrades) {
      if (tr.pair) pairCounts.set(tr.pair, (pairCounts.get(tr.pair) ?? 0) + 1);
      if (tr.strategy) stratCounts.set(tr.strategy, (stratCounts.get(tr.strategy) ?? 0) + 1);
    }
    let topPair = '';
    let topPairCount = 0;
    for (const [k, v] of pairCounts.entries()) {
      if (v > topPairCount) {
        topPair = k;
        topPairCount = v;
      }
    }
    let topStrat = '';
    let topStratCount = 0;
    for (const [k, v] of stratCounts.entries()) {
      if (v > topStratCount) {
        topStrat = k;
        topStratCount = v;
      }
    }
    return { topPair, topStrat, fallback: `${marketTrades.length} total` };
  }, [filteredTrades, marketTrades.length]);

  const activeFilterCount = [
    timeFilter,
    accountFilter,
    statusFilter,
    strategyFilter,
    tagFilter,
  ].filter((v) => v !== 'ALL').length;

  const handleResetFilters = () => {
    setTimeFilter('ALL');
    setCustomDateFrom('');
    setCustomDateTo('');
    setAccountFilter('ALL');
    setStatusFilter('ALL');
    setStrategyFilter('ALL');
    setTagFilter('ALL');
  };

  const timeOptions = useMemo(
    () => [
      { value: 'ALL', label: 'All Time' },
      { value: 'THIS_MONTH', label: 'This Month' },
      { value: 'LAST_MONTH', label: 'Last Month' },
      { value: 'THIS_YEAR', label: 'This Year' },
      { value: 'LAST_YEAR', label: 'Last Year' },
      { value: 'CUSTOM', label: 'Custom Range' },
    ],
    []
  );

  const accountOptions = useMemo(
    () => [
      { value: 'ALL', label: t(lang, 'allAccounts') },
      ...data.accounts.map((acc) => ({ value: acc.id, label: acc.name })),
    ],
    [data.accounts, lang]
  );

  const statusOptions = useMemo(
    () => [
      { value: 'ALL', label: 'Status' },
      ...(['RUN', 'TP', 'SL', 'BEP', 'CLOSE'] as const).map((st) => ({ value: st, label: st })),
    ],
    []
  );

  const strategyOptions = useMemo(
    () => [
      { value: 'ALL', label: 'Strategy' },
      ...data.strategies.map((s) => ({ value: s.name, label: s.name })),
    ],
    [data.strategies]
  );

  const tagOptions = useMemo(
    () => [
      { value: 'ALL', label: 'Tag' },
      ...data.tradeTags.map((tg) => ({ value: tg.name, label: tg.name })),
    ],
    [data.tradeTags]
  );

  const selectedTrade = useMemo(
    () => marketTrades.find((tr) => tr.id === selectedTradeId) ?? null,
    [marketTrades, selectedTradeId]
  );

  const handleSyncLiveMtm = async () => {
    if (runningTrades.length === 0 || syncingMtm) return;
    setSyncingMtm(true);
    setSyncFeedback(null);
    setMtmFlashDir(null);
    setCardFlashDirs({});

    const prevTotalUnrealized = unrealizedSummary;
    const prevTradeUnrealized = new Map<string, number>();
    for (const tr of runningTrades) {
      const latest = getLatestMtmForTrade(tr.id, data.mtmUpdates);
      prevTradeUnrealized.set(tr.id, latest?.unrealizedPnlDollar ?? 0);
    }

    const updates: MtmUpdate[] = [];
    const usedSources = new Set<string>();
    let syncedCount = 0;

    await Promise.all(
      runningTrades.map(async (tr) => {
        const res = await fetchLivePrice(tr.pair, tr.marketType);
        if (!res) return;
        usedSources.add(res.source);
        const remainingPct = getRemainingPositionPercent(tr.id, data.partialExits);
        const calc = calculateTradePnlFromExit({
          accountBalanceAtEntry: tr.accountBalanceAtEntry,
          riskPercent: tr.riskPercent,
          entryPrice: tr.entryPrice,
          stopLossPrice: tr.stopLossPrice,
          exitPrice: res.price,
          side: tr.side,
          leverage: tr.leverage,
          feeDollar: 0,
          fundingDollar: 0,
          remainingPercent: remainingPct,
          priorRealizedPnl: 0,
        });
        updates.push({
          id: uid('mtm'),
          tradeId: tr.id,
          timestampMillis: Date.now(),
          markPrice: res.price,
          unrealizedPnlDollar: calc.pnlDollar,
          unrealizedPnlR: calc.pnlRMultiple,
          unrealizedPnlPercent: calc.pnlPercent,
          note: `Auto-sync via ${res.source}`,
        });
        syncedCount += 1;
      })
    );

    if (updates.length > 0) {
      const updatedMap = new Map(updates.map((u) => [u.tradeId, u.unrealizedPnlDollar]));
      let nextTotalUnrealized = 0;
      const nextCardDirs: Record<string, 'green' | 'red'> = {};
      for (const tr of runningTrades) {
        const prevVal = prevTradeUnrealized.get(tr.id) ?? 0;
        const nextVal = updatedMap.has(tr.id) ? updatedMap.get(tr.id)! : prevVal;
        nextTotalUnrealized += nextVal;
        if (updatedMap.has(tr.id)) {
          nextCardDirs[tr.id] =
            nextVal > prevVal
              ? 'green'
              : nextVal < prevVal
              ? 'red'
              : nextVal >= 0
              ? 'green'
              : 'red';
        }
      }

      const totalDir: 'green' | 'red' =
        nextTotalUnrealized > prevTotalUnrealized
          ? 'green'
          : nextTotalUnrealized < prevTotalUnrealized
          ? 'red'
          : nextTotalUnrealized >= 0
          ? 'green'
          : 'red';

      onUpdateData((prev) => ({
        ...prev,
        mtmUpdates: [...prev.mtmUpdates, ...updates],
      }));

      setMtmFlashDir(totalDir);
      setCardFlashDirs(nextCardDirs);
      if (flashTimerRef.current) {
        window.clearTimeout(flashTimerRef.current);
      }
      flashTimerRef.current = window.setTimeout(() => {
        setMtmFlashDir(null);
        setCardFlashDirs({});
        flashTimerRef.current = null;
      }, 600);

      const sourcesLabel = Array.from(usedSources).join(', ');
      const msg =
        syncedCount === 1
          ? `Synced live price (${sourcesLabel})`
          : `Synced ${syncedCount}/${runningTrades.length} live prices (${sourcesLabel})`;
      setSyncFeedback(msg);
      showSyncSnackbar(msg, true);
    } else {
      const errMsg = 'Live price unavailable for open pair(s)';
      setSyncFeedback(errMsg);
      showSyncSnackbar(errMsg, false);
    }
    setSyncingMtm(false);
  };

  const handleSyncSingleTradeMtm = async (tr: Trade) => {
    if (syncingTradeIds[tr.id] || tr.status !== 'RUN') return;
    setSyncingTradeIds((prev) => ({ ...prev, [tr.id]: true }));
    try {
      const prevLatest = getLatestMtmForTrade(tr.id, data.mtmUpdates);
      const prevVal = prevLatest?.unrealizedPnlDollar ?? 0;

      const res = await fetchLivePrice(tr.pair, tr.marketType);
      if (!res) {
        showSyncSnackbar(`Live price unavailable for ${tr.pair}`, false);
        return;
      }

      const remainingPct = getRemainingPositionPercent(tr.id, data.partialExits);
      const calc = calculateTradePnlFromExit({
        accountBalanceAtEntry: tr.accountBalanceAtEntry,
        riskPercent: tr.riskPercent,
        entryPrice: tr.entryPrice,
        stopLossPrice: tr.stopLossPrice,
        exitPrice: res.price,
        side: tr.side,
        leverage: tr.leverage,
        feeDollar: 0,
        fundingDollar: 0,
        remainingPercent: remainingPct,
        priorRealizedPnl: 0,
      });

      const newMtm: MtmUpdate = {
        id: uid('mtm'),
        tradeId: tr.id,
        timestampMillis: Date.now(),
        markPrice: res.price,
        unrealizedPnlDollar: calc.pnlDollar,
        unrealizedPnlR: calc.pnlRMultiple,
        unrealizedPnlPercent: calc.pnlPercent,
        note: `Auto-sync via ${res.source}`,
      };

      onUpdateData((prev) => ({
        ...prev,
        mtmUpdates: [...prev.mtmUpdates, newMtm],
      }));

      const flashDir: 'green' | 'red' =
        calc.pnlDollar > prevVal
          ? 'green'
          : calc.pnlDollar < prevVal
          ? 'red'
          : calc.pnlDollar >= 0
          ? 'green'
          : 'red';

      setCardFlashDirs((prev) => ({ ...prev, [tr.id]: flashDir }));
      if (flashTimerRef.current) {
        window.clearTimeout(flashTimerRef.current);
      }
      flashTimerRef.current = window.setTimeout(() => {
        setMtmFlashDir(null);
        setCardFlashDirs({});
        flashTimerRef.current = null;
      }, 600);

      const priceLabel = formatPrice(res.price).replace(/,/g, '');
      const pnlLabel = formatMoney(calc.pnlDollar, data.settings.displayCurrency, privacyMode, {
        signed: true,
      });
      const rLabel = formatR(calc.pnlRMultiple);
      showSyncSnackbar(`${tr.pair} sync @${priceLabel}-${pnlLabel}(${rLabel})`, true);
    } finally {
      setSyncingTradeIds((prev) => {
        const next = { ...prev };
        delete next[tr.id];
        return next;
      });
    }
  };

  const handleQuickBep = (tr: Trade) => {
    if (tr.isBreakevenMoved) return;
    onUpdateData((prev) => ({
      ...prev,
      trades: prev.trades.map((item) =>
        item.id === tr.id
          ? { ...item, stopLossPrice: item.entryPrice, isBreakevenMoved: true }
          : item
      ),
    }));
    showSyncSnackbar(`SL moved to breakeven (${tr.pair})`, true);
  };

  if (selectedTrade) {
    return (
      <TradeDetail
        trade={selectedTrade}
        data={data}
        privacyMode={privacyMode}
        initialAction={pendingDetailAction}
        onConsumeInitialAction={() => setPendingDetailAction(null)}
        onBack={() => {
          setPendingDetailAction(null);
          onSelectTrade(null);
        }}
        onEdit={onEditTrade}
        onDelete={(id) => {
          setPendingDetailAction(null);
          onDeleteTrade(id);
          onSelectTrade(null);
        }}
        onUpdateData={onUpdateData}
      />
    );
  }

  return (
    <div className="space-y-4">
      {/* Unified 4-Column Top Summary Bar */}
      <KpiSheenBar className="rounded-2xl bg-[#1A1A20] border border-white/[0.10] grid grid-cols-2 lg:grid-cols-4 lg:divide-x divide-white/[0.08] overflow-hidden">
        {/* Card 1: Realized PnL */}
        <div className="p-4 min-w-0 border-b border-r border-white/[0.08] lg:border-b-0 lg:border-r-0">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs text-zinc-400">{t(lang, 'realizedPnl')}</span>
            <span className="font-num text-[11px] text-zinc-500">
              {realizedSummary.closedCount} closed
            </span>
          </div>
          <div
            className={`font-num text-xl font-bold mt-1.5 truncate ${
              realizedSummary.totalDollar > 0
                ? 'text-emerald-400'
                : realizedSummary.totalDollar < 0
                ? 'text-rose-400'
                : 'text-[#F4F4F5]'
            }`}
          >
            <AnimatedNumber
              value={realizedSummary.totalDollar}
              privacyMode={privacyMode}
              format={(v) =>
                formatMoney(v, data.settings.displayCurrency, privacyMode, {
                  signed: true,
                })
              }
            />
          </div>
          <div className="font-num text-xs text-zinc-500 mt-0.5">
            Net {formatR(realizedSummary.totalR)}
          </div>
        </div>

        {/* Card 2: Active Positions + 1-Tap Live Price MTM Sync */}
        <div className="p-4 min-w-0 border-b border-white/[0.08] lg:border-b-0">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs text-zinc-400 truncate">{t(lang, 'activePositions')}</span>
            <button
              type="button"
              onClick={handleSyncLiveMtm}
              disabled={runningTrades.length === 0 || syncingMtm}
              className="tap-press inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#26262F] text-[10px] font-medium text-[#F4F4F5] hover:bg-[#30303B] disabled:opacity-40 shrink-0 cursor-pointer"
            >
              <RefreshCw className={`h-2.5 w-2.5 ${syncingMtm ? 'animate-spin' : ''}`} />
              {syncingMtm ? t(lang, 'syncing') : t(lang, 'syncMtm')}
            </button>
          </div>
          <div className="flex items-baseline justify-between gap-2 mt-1.5">
            <div className="font-num text-xl font-bold text-[#F4F4F5]">
              {runningTrades.length}
            </div>
            <div
              className={`font-num text-sm font-semibold truncate rounded-md px-1 -mx-1 transition-opacity duration-200 ${
                syncingMtm ? 'opacity-60 motion-safe:animate-pulse' : 'opacity-100'
              } ${
                unrealizedSummary > 0
                  ? 'text-emerald-400'
                  : unrealizedSummary < 0
                  ? 'text-rose-400'
                  : 'text-zinc-400'
              } ${
                mtmFlashDir === 'green'
                  ? 'pnl-flash-green'
                  : mtmFlashDir === 'red'
                  ? 'pnl-flash-red'
                  : ''
              }`}
            >
              <AnimatedNumber
                value={unrealizedSummary}
                privacyMode={privacyMode}
                format={(v) =>
                  formatMoney(v, data.settings.displayCurrency, privacyMode, {
                    signed: true,
                  })
                }
              />
            </div>
          </div>
          <div className="text-[11px] text-zinc-500 mt-0.5 truncate">
            {syncFeedback ??
              (runningTrades.length > 0 ? 'Hyperliquid / Binance Mark' : 'No open positions')}
          </div>
        </div>

        {/* Card 3: Win Rate */}
        <div className="p-4 min-w-0 border-r border-white/[0.08] lg:border-r-0">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs text-zinc-400">{t(lang, 'winRate')}</span>
            <span className="font-num text-[11px] text-zinc-500">
              {realizedSummary.closedCount > 0 ? 'Closed' : '—'}
            </span>
          </div>
          <div className="font-num text-xl font-bold text-[#F4F4F5] mt-1.5">
            <AnimatedNumber
              value={realizedSummary.winRate}
              format={(v) => `${v.toFixed(1)}%`}
            />
          </div>
          <div className="font-num text-xs text-zinc-500 mt-0.5">
            {realizedSummary.wins}W / {realizedSummary.losses}L / {realizedSummary.beps}BE
          </div>
        </div>

        {/* Card 4: Trades Logged */}
        <div className="p-4 min-w-0">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs text-zinc-400">Trades Logged</span>
            <span className="font-num text-[11px] text-zinc-500">
              {marketType === 'FUTURE' ? 'Futures' : 'Spot'}
            </span>
          </div>
          <div className="font-num text-xl font-bold text-[#F4F4F5] mt-1.5">
            <AnimatedNumber
              value={filteredTrades.length}
              format={(v) => String(Math.round(v))}
            />
          </div>
          <div className="text-xs text-zinc-500 mt-0.5 truncate">
            {tradesLoggedMeta.topPair && tradesLoggedMeta.topStrat ? (
              <>
                <PairLabel pair={tradesLoggedMeta.topPair} /> · {tradesLoggedMeta.topStrat}
              </>
            ) : tradesLoggedMeta.topPair ? (
              <PairLabel pair={tradesLoggedMeta.topPair} />
            ) : (
              tradesLoggedMeta.topStrat || tradesLoggedMeta.fallback
            )}
          </div>
        </div>
      </KpiSheenBar>

      {/* Single Sleek Borderless Horizontal Toolbar Row */}
      <div className="relative z-30 flex flex-wrap items-center gap-2">
        {/* Search Input */}
        <div className="relative flex-1 min-w-[170px] sm:flex-none sm:w-56 lg:w-64">
          <Search className="h-3.5 w-3.5 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search"
            className="w-full h-9 pl-9 pr-3 text-xs rounded-xl bg-[#1A1A20] border border-white/[0.12] text-[#F4F4F5] placeholder:text-zinc-500 hover:border-white/[0.18] focus:outline-none focus:border-white/25 transition-colors"
          />
        </div>

        {/* Filter Icon Button */}
        <button
          type="button"
          onClick={() => setShowFilters((v) => !v)}
          title="Toggle filters"
          aria-label="Toggle filters"
          aria-expanded={showFilters}
          className={`tap-press relative h-9 w-9 rounded-full border flex items-center justify-center transition-colors shrink-0 cursor-pointer ${
            showFilters
              ? 'bg-[#F4F4F5] text-[#09090B] border-transparent'
              : activeFilterCount > 0
              ? 'bg-[#22222A] border-white/25 text-[#F4F4F5] hover:text-white'
              : 'bg-[#22222A] border-white/[0.08] text-zinc-300 hover:text-white'
          }`}
        >
          <SlidersHorizontal className="h-4 w-4" />
          {activeFilterCount > 0 && (
            <span className="absolute -top-0.5 -right-0.5 h-2.5 w-2.5 rounded-full bg-[#F4F4F5] ring-2 ring-[#09090B]" />
          )}
        </button>

        {/* Inline Horizontal Borderless Filter Controls */}
        <AnimatePresence initial={false}>
          {showFilters && (
            <motion.div
              key="market-inline-filters"
              initial={{ opacity: 0, x: -10 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -10 }}
              transition={{ duration: 0.16, ease: 'easeOut' }}
              className="flex flex-wrap items-center gap-2"
            >
              {/* 1) Time Filter */}
              <ObsidianSelect
                value={timeFilter}
                onChange={(v) => setTimeFilter(v as MarketTimeFilter)}
                options={timeOptions}
                ariaLabel="Filter by time"
              />

              {/* Inline Custom Date Range Inputs */}
              {timeFilter === 'CUSTOM' && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <div className="inline-flex items-center gap-1.5 text-[11px] text-zinc-400">
                    <span>From</span>
                    <ObsidianDatePicker
                      value={customDateFrom}
                      onChange={setCustomDateFrom}
                      placeholder="Start date"
                      ariaLabel="Custom start date"
                      triggerClassName="h-8 py-1 px-2.5 min-w-[126px]"
                    />
                  </div>
                  <div className="inline-flex items-center gap-1.5 text-[11px] text-zinc-400">
                    <span>To</span>
                    <ObsidianDatePicker
                      value={customDateTo}
                      onChange={setCustomDateTo}
                      placeholder="End date"
                      ariaLabel="Custom end date"
                      triggerClassName="h-8 py-1 px-2.5 min-w-[126px]"
                    />
                  </div>
                </div>
              )}

              {/* 2) All Accounts */}
              <ObsidianSelect
                value={accountFilter}
                onChange={setAccountFilter}
                options={accountOptions}
                ariaLabel="Filter by account"
              />

              {/* 3) Status */}
              <ObsidianSelect
                value={statusFilter}
                onChange={setStatusFilter}
                options={statusOptions}
                ariaLabel="Filter by status"
              />

              {/* 4) Strategy */}
              <ObsidianSelect
                value={strategyFilter}
                onChange={setStrategyFilter}
                options={strategyOptions}
                ariaLabel="Filter by strategy"
              />

              {/* 5) Tag */}
              <ObsidianSelect
                value={tagFilter}
                onChange={setTagFilter}
                options={tagOptions}
                ariaLabel="Filter by tag"
              />

              {/* Subtle Reset Button when any filter is active */}
              {activeFilterCount > 0 && (
                <button
                  type="button"
                  onClick={handleResetFilters}
                  className="tap-press px-2 py-1.5 rounded-xl text-xs font-medium text-zinc-400 hover:text-[#F4F4F5] hover:bg-[#22222A] transition-colors cursor-pointer"
                >
                  Reset
                </button>
              )}
            </motion.div>
          )}
        </AnimatePresence>

        {/* Right: Icon-Only Compact Toggle + Icon-Only Add Button */}
        <div className="ml-auto flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={toggleCompactCards}
            aria-pressed={compactCards}
            title="Compact Mode"
            aria-label="Toggle Compact Mode"
            className={`tap-press h-9 w-9 rounded-full flex items-center justify-center transition-colors duration-200 shrink-0 cursor-pointer ${
              compactCards
                ? 'bg-[#F4F4F5] text-[#09090B] hover:bg-white'
                : 'bg-[#1A1A20] border border-white/[0.12] text-zinc-400 hover:text-zinc-100 hover:border-white/[0.18]'
            }`}
          >
            <AnimatePresence mode="wait" initial={false}>
              <motion.span
                key={compactCards ? 'expand-icon' : 'collapse-icon'}
                initial={{ opacity: 0, scale: 0.8, rotate: 90 }}
                animate={{ opacity: 1, scale: 1, rotate: compactCards ? 180 : 0 }}
                exit={{ opacity: 0, scale: 0.8, rotate: 90 }}
                transition={{ duration: 0.18, ease: 'easeOut' }}
                className="flex items-center justify-center"
              >
                {compactCards ? (
                  <Maximize2 className="h-4 w-4" />
                ) : (
                  <Minimize2 className="h-4 w-4" />
                )}
              </motion.span>
            </AnimatePresence>
          </button>

          <button
            type="button"
            onClick={() => onRequestAddTrade(marketType)}
            title={marketType === 'FUTURE' ? 'Log Future Trade' : 'Log Spot Trade'}
            aria-label="Add Trade"
            className={`tap-press h-9 w-9 rounded-full flex items-center justify-center transition-colors shrink-0 cursor-pointer ${
              isRiskLocked
                ? 'bg-[#1D1D22] text-zinc-500 opacity-60 hover:opacity-80'
                : 'bg-[#F4F4F5] text-[#09090B] hover:bg-white'
            }`}
          >
            {isRiskLocked ? <Lock className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
          </button>
        </div>
      </div>

      {/* 3-Column Bento Trade Card Grid */}
      {filteredTrades.length === 0 ? (
        <div className="rounded-3xl bg-[#121217] border border-white/[0.08] px-6 py-12">
          <EmptyStateCandles
            title={
              marketType === 'FUTURE' ? 'No Future Trades Found' : 'No Spot Trades Found'
            }
            subtitle={
              marketTrades.length === 0
                ? `Log your first ${marketType === 'FUTURE' ? 'Future' : 'Spot'} position to track discipline and R-multiples.`
                : 'Try clearing filters or broadening the date range.'
            }
          />
        </div>
      ) : (
        <div
          className={`grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 items-start ${
            compactCards ? 'gap-3' : 'gap-4'
          }`}
        >
          {filteredTrades.map((tr, idx) => {
            const latestMtm =
              tr.status === 'RUN' ? getLatestMtmForTrade(tr.id, data.mtmUpdates) : null;
            const tradePartials = data.partialExits.filter((p) => p.tradeId === tr.id);
            const partialDollar = tradePartials.reduce((s, p) => s + p.realizedPnlDollar, 0);
            const displayPnl =
              tr.status === 'RUN'
                ? (latestMtm?.unrealizedPnlDollar ?? 0) + partialDollar
                : tr.pnlDollar;
            const displayR =
              tr.status === 'RUN'
                ? (latestMtm?.unrealizedPnlR ?? 0) +
                  tradePartials.reduce((s, p) => s + p.realizedPnlR, 0)
                : tr.pnlRMultiple;
            const displayPct =
              tr.status === 'RUN' ? latestMtm?.unrealizedPnlPercent ?? 0 : tr.pnlPercent;
            const tags = parseTags(tr.tags);
            const cardFlash = cardFlashDirs[tr.id];
            const isSyncingThisTrade = Boolean(syncingTradeIds[tr.id]);
            const waveDelay = idx < 12 ? idx * 0.014 : 0;
            const isCompactHovered = compactCards && hoveredCompactId === tr.id;
            const pnlGlowClass =
              displayPnl > 0
                ? 'bg-[linear-gradient(to_left,rgba(16,185,129,0.08),transparent)]'
                : displayPnl < 0
                ? 'bg-[linear-gradient(to_left,rgba(244,63,94,0.08),transparent)]'
                : 'bg-[linear-gradient(to_left,rgba(255,255,255,0.04),transparent)]';

            return (
              <motion.div
                key={tr.id}
                layout={idx < 15 ? 'position' : undefined}
                layoutDependency={compactCards}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                transition={
                  idx < 15
                    ? {
                        opacity: {
                          duration: 0.2,
                          ease: obsidianEase,
                          delay: Math.min(idx * 0.02, 0.22),
                        },
                        y: {
                          duration: 0.2,
                          ease: obsidianEase,
                          delay: Math.min(idx * 0.02, 0.22),
                        },
                        layout: { type: 'spring', stiffness: 420, damping: 34 },
                      }
                    : {
                        duration: 0.2,
                        ease: obsidianEase,
                        delay: Math.min(idx * 0.02, 0.22),
                      }
                }
                role="button"
                tabIndex={0}
                onMouseEnter={() => handleCardMouseEnter(tr.id)}
                onMouseLeave={() => handleCardMouseLeave(tr.id)}
                onClick={() => onSelectTrade(tr.id)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onSelectTrade(tr.id);
                  }
                }}
                className={`group relative overflow-hidden rounded-2xl bg-[#15151A] border ${
                  tr.status === 'RUN'
                    ? 'run-card-breath border-white/65 hover:border-white/90 shadow-[0_0_0_1px_rgba(255,255,255,0.08)]'
                    : 'border-white/[0.09] hover:border-white/[0.15]'
                } ${
                  compactCards ? 'p-3' : 'p-4'
                } flex flex-col hover:bg-[#1A1A20] transition-all duration-200 ease-out motion-safe:hover:-translate-y-0.5 hover:shadow-[0_8px_24px_rgba(0,0,0,0.45)] cursor-pointer text-left`}
              >
                {/* Subtle PnL Edge Glow on Hover */}
                <div
                  aria-hidden="true"
                  className={`pointer-events-none absolute inset-y-0 right-0 w-2/5 opacity-0 group-hover:opacity-100 transition-opacity duration-200 ${pnlGlowClass}`}
                />

                {/* Tier 1: Header */}
                <div className="relative z-10 flex items-start justify-between gap-3">
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center min-w-0">
                      <span className="font-num font-bold text-base text-[#F4F4F5] truncate">
                        <PairLabel pair={tr.pair} />
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5 flex-wrap">
                      {tr.marketType === 'FUTURE' ? (
                        <span
                          className={`inline-flex items-center leading-tight px-1.5 py-0.5 rounded-md border border-transparent font-num text-[10px] font-semibold ${
                            tr.side === 'LONG'
                              ? 'bg-emerald-500/12 text-emerald-400'
                              : 'bg-rose-500/12 text-rose-400'
                          }`}
                        >
                          {tr.side} {tr.leverage}x
                        </span>
                      ) : (
                        <span className="inline-flex items-center leading-tight px-1.5 py-0.5 rounded-md border border-transparent font-num text-[10px] font-semibold bg-[#22222A] text-zinc-300">
                          SPOT
                        </span>
                      )}

                      <span
                        className={`inline-flex items-center leading-tight px-1.5 py-0.5 rounded-md border border-transparent font-num text-[10px] font-semibold ${
                          tr.status === 'TP'
                            ? 'bg-emerald-500/12 text-emerald-400'
                            : tr.status === 'SL'
                            ? 'bg-rose-500/12 text-rose-400'
                            : tr.status === 'RUN'
                            ? 'bg-amber-500/12 text-amber-400'
                            : 'bg-[#22222A] text-zinc-300'
                        }`}
                      >
                        {tr.status}
                      </span>

                      {compactCards && tr.status === 'RUN' && (
                        <>
                          <AnimatePresence initial={false}>
                            {(isCompactHovered || isSyncingThisTrade) && (
                              <motion.span
                                key="compact-mtm-slide"
                                initial={{ opacity: 0, width: 0, x: -6 }}
                                animate={{ opacity: 1, width: 'auto', x: 0 }}
                                exit={{ opacity: 0, width: 0, x: -6 }}
                                transition={{ duration: 0.16, ease: 'easeOut' }}
                                className="inline-flex overflow-hidden shrink-0"
                              >
                                <button
                                  type="button"
                                  disabled={isSyncingThisTrade}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    void handleSyncSingleTradeMtm(tr);
                                  }}
                                  title="Sync live Mark-to-Market"
                                  className="tap-press whitespace-nowrap inline-flex items-center gap-1 leading-tight px-1.5 py-0.5 rounded-md font-num text-[10px] font-semibold bg-[#22222A] text-zinc-200 hover:bg-[#2B2B35] hover:text-white disabled:opacity-60 border border-white/[0.10] cursor-pointer"
                                >
                                  {isSyncingThisTrade && (
                                    <RefreshCw className="h-2.5 w-2.5 animate-spin" />
                                  )}
                                  MTM
                                </button>
                              </motion.span>
                            )}
                          </AnimatePresence>
                          <button
                            type="button"
                            disabled={tr.isBreakevenMoved}
                            onClick={(e) => {
                              e.stopPropagation();
                              handleQuickBep(tr);
                            }}
                            title={
                              tr.isBreakevenMoved ? 'SL already at breakeven' : 'Move SL to Entry'
                            }
                            className={`tap-press inline-flex items-center leading-tight px-1.5 py-0.5 rounded-md font-num text-[10px] font-semibold transition-colors ${
                              tr.isBreakevenMoved
                                ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 cursor-default'
                                : 'bg-[#22222A] text-zinc-200 hover:bg-emerald-500/20 hover:text-emerald-300 border border-white/[0.10] cursor-pointer'
                            }`}
                          >
                            <AnimatePresence initial={false} mode="wait">
                              {tr.isBreakevenMoved ? (
                                <motion.span
                                  key="bep-checked-compact"
                                  initial={{ scale: 0.75, opacity: 0 }}
                                  animate={{ scale: 1, opacity: 1 }}
                                  transition={{ type: 'spring', stiffness: 520, damping: 26 }}
                                  className="inline-flex items-center"
                                >
                                  BEP ✓
                                </motion.span>
                              ) : (
                                <span key="bep-idle-compact">BEP</span>
                              )}
                            </AnimatePresence>
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setPendingDetailAction('CLOSE');
                              onSelectTrade(tr.id);
                            }}
                            title="Quick Close trade"
                            className="tap-press inline-flex items-center leading-tight px-1.5 py-0.5 rounded-md border border-transparent font-num text-[10px] font-bold bg-[#F4F4F5] text-[#09090B] hover:bg-white cursor-pointer"
                          >
                            Close
                          </button>
                        </>
                      )}
                    </div>

                    {compactCards && (
                      <div className="text-[11px] font-num text-zinc-500 pt-0.5">
                        {formatDateTime(tr.openTimeMillis)}
                      </div>
                    )}
                  </div>

                  <div className="text-right shrink-0">
                    <div
                      className={`font-num text-base font-bold leading-tight rounded-md px-1 -mx-1 transition-opacity duration-200 ${
                        syncingMtm && tr.status === 'RUN' ? 'opacity-60' : 'opacity-100'
                      } ${
                        displayPnl > 0
                          ? 'text-emerald-400'
                          : displayPnl < 0
                          ? 'text-rose-400'
                          : 'text-zinc-300'
                      } ${
                        cardFlash === 'green'
                          ? 'pnl-flash-green'
                          : cardFlash === 'red'
                          ? 'pnl-flash-red'
                          : ''
                      }`}
                    >
                      {formatMoney(displayPnl, data.settings.displayCurrency, privacyMode, {
                        signed: true,
                      })}
                    </div>
                    <div className="font-num text-xs text-zinc-400 mt-0.5">
                      {tr.marketType === 'SPOT' ? formatPercent(displayPct) : formatR(displayR)}
                    </div>
                  </div>
                </div>

                {/* Hover Peek Strip in Compact Mode */}
                <AnimatePresence initial={false}>
                  {isCompactHovered && (
                    <motion.div
                      key="compact-hover-peek"
                      initial={{ opacity: 0, height: 0 }}
                      animate={{ opacity: 1, height: 'auto' }}
                      exit={{ opacity: 0, height: 0 }}
                      transition={{ duration: 0.16, ease: 'easeOut' }}
                      className="relative z-10 overflow-hidden"
                    >
                      <div className="pt-2 mt-2 border-t border-white/[0.06] flex items-center gap-1.5 text-[11px] text-zinc-400 truncate">
                        <span className="font-num text-zinc-300 shrink-0">
                          {formatPrice(tr.entryPrice)} →{' '}
                          {tr.status === 'RUN'
                            ? latestMtm
                              ? formatPrice(latestMtm.markPrice)
                              : 'Open'
                            : formatPrice(tr.exitPrice)}
                        </span>
                        <span className="text-zinc-700 shrink-0">·</span>
                        <span className="truncate">{tr.strategy || 'No Strategy'}</span>
                        <span className="text-zinc-700 shrink-0">·</span>
                        <span
                          className={`shrink-0 ${
                            tr.ruleCheck === 'FULL'
                              ? 'text-emerald-400/90'
                              : tr.ruleCheck === 'PARTIAL'
                              ? 'text-amber-400/90'
                              : 'text-rose-400/90'
                          }`}
                        >
                          {formatRuleCheckLabel(tr.ruleCheck)}
                        </span>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>

                <AnimatePresence initial={false}>
                  {!compactCards && (
                    <motion.div
                      key="card-expanded-body"
                      initial={{ opacity: 0, height: 0 }}
                      animate={{ opacity: 1, height: 'auto' }}
                      exit={{ opacity: 0, height: 0 }}
                      transition={{ duration: 0.18, delay: waveDelay, ease: 'easeOut' }}
                      className="relative z-10 overflow-hidden flex-1 flex flex-col justify-between"
                    >
                      <div className="pt-3 flex-1 flex flex-col justify-between gap-3">
                        {/* Tier 2: Metrics & Meta */}
                        <div className="space-y-2">
                      {/* Compact key prices */}
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 font-num text-xs text-zinc-400">
                        <span>
                          Entry <span className="text-zinc-200">{formatPrice(tr.entryPrice)}</span>
                        </span>
                        <span className="text-zinc-700">·</span>
                        {tr.status === 'RUN' ? (
                          <>
                            {latestMtm && (
                              <>
                                <span>
                                  Mark{' '}
                                  <span className="text-zinc-200">
                                    {formatPrice(latestMtm.markPrice)}
                                  </span>
                                </span>
                                {tr.takeProfitPrice !== null && (
                                  <span className="text-zinc-700">·</span>
                                )}
                              </>
                            )}
                            {tr.takeProfitPrice !== null && (
                              <span>
                                TP{' '}
                                <span className="text-zinc-200">
                                  {formatPrice(tr.takeProfitPrice)}
                                </span>
                              </span>
                            )}
                          </>
                        ) : (
                          <>
                            <span>
                              Exit{' '}
                              <span className="text-zinc-200">{formatPrice(tr.exitPrice)}</span>
                            </span>
                            {tr.takeProfitPrice !== null && (
                              <>
                                <span className="text-zinc-700">·</span>
                                <span>
                                  TP{' '}
                                  <span className="text-zinc-200">
                                    {formatPrice(tr.takeProfitPrice)}
                                  </span>
                                </span>
                              </>
                            )}
                          </>
                        )}
                      </div>

                      {/* Strategy · Rule Check · Tag Pills */}
                      <div className="flex flex-wrap items-center gap-1.5 text-xs">
                        <span className="text-zinc-300 font-medium">
                          {tr.strategy || 'No Strategy'}
                        </span>
                        <span className="text-zinc-700">·</span>
                        <span
                          className={
                            tr.ruleCheck === 'FULL'
                              ? 'text-emerald-400'
                              : tr.ruleCheck === 'PARTIAL'
                              ? 'text-amber-400'
                              : 'text-rose-400'
                          }
                        >
                          {formatRuleCheckLabel(tr.ruleCheck)}
                        </span>
                        {tags.map((tg) => (
                          <span
                            key={tg}
                            className="px-2 py-0.5 rounded-md bg-[#22222A] text-[10px] font-medium text-zinc-400"
                          >
                            #{tg}
                          </span>
                        ))}
                      </div>
                    </div>

                    {/* Tier 3: Footer (Timestamp + Quick Action Bar for RUN trades) */}
                    <div className="pt-2.5 border-t border-white/[0.06] flex items-center justify-between gap-2">
                      <span className="font-num text-[11px] text-zinc-500 shrink-0">
                        {formatDateTime(tr.openTimeMillis)}
                      </span>

                      {tr.status === 'RUN' && (
                        <div
                          className="flex items-center gap-1.5"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <button
                            type="button"
                            disabled={isSyncingThisTrade}
                            onClick={() => void handleSyncSingleTradeMtm(tr)}
                            title="Sync live Mark-to-Market"
                            className="tap-press inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[#22222A] text-[11px] font-medium text-zinc-200 hover:bg-[#2B2B35] hover:text-white disabled:opacity-60 cursor-pointer"
                          >
                            {isSyncingThisTrade && (
                              <RefreshCw className="h-2.5 w-2.5 animate-spin" />
                            )}
                            MTM
                          </button>
                          <button
                            type="button"
                            disabled={tr.isBreakevenMoved}
                            onClick={() => handleQuickBep(tr)}
                            className={`tap-press px-2 py-1 rounded-lg text-[11px] font-medium transition-colors ${
                              tr.isBreakevenMoved
                                ? 'bg-emerald-500/12 text-emerald-400/80 cursor-default'
                                : 'bg-[#22222A] text-zinc-200 hover:bg-[#2B2B35] hover:text-white cursor-pointer'
                            }`}
                            title={
                              tr.isBreakevenMoved ? 'SL already at breakeven' : 'Move SL to Entry'
                            }
                          >
                            <AnimatePresence initial={false} mode="wait">
                              {tr.isBreakevenMoved ? (
                                <motion.span
                                  key="bep-checked-normal"
                                  initial={{ scale: 0.75, opacity: 0 }}
                                  animate={{ scale: 1, opacity: 1 }}
                                  transition={{ type: 'spring', stiffness: 520, damping: 26 }}
                                  className="inline-flex items-center"
                                >
                                  BEP ✓
                                </motion.span>
                              ) : (
                                <span key="bep-idle-normal">BEP</span>
                              )}
                            </AnimatePresence>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setPendingDetailAction('CLOSE');
                              onSelectTrade(tr.id);
                            }}
                            className="tap-press px-2 py-1 rounded-lg bg-[#F4F4F5] text-[#09090B] text-[11px] font-semibold hover:bg-white cursor-pointer"
                          >
                            Close
                          </button>
                        </div>
                      )}
                    </div>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </motion.div>
            );
          })}
        </div>
      )}

      {/* Live MTM / Quick Action Snackbar */}
      {syncSnackbar && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-20 md:bottom-6 left-1/2 -translate-x-1/2 z-50 px-4 py-2.5 rounded-2xl bg-[#141417]/95 backdrop-blur-md border border-white/[0.12] shadow-2xl flex items-center gap-2 text-xs font-medium text-[#F4F4F5] whitespace-nowrap"
        >
          {syncSnackbar.ok ? (
            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
          ) : (
            <AlertCircle className="h-3.5 w-3.5 text-rose-400 shrink-0" />
          )}
          <span>{syncSnackbar.message}</span>
        </div>
      )}
    </div>
  );
}
