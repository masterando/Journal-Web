import { useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Lock,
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
import { formatDateTime, formatMoney, formatPrice, formatR } from '../utils/format';
import { formatRuleCheckLabel, t } from '../utils/i18n';
import { fetchLivePrice } from '../utils/livePrices';
import { uid } from '../utils/storage';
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
  const [showMobileFilters, setShowMobileFilters] = useState(false);
  const [accountFilter, setAccountFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [strategyFilter, setStrategyFilter] = useState('ALL');
  const [tagFilter, setTagFilter] = useState('ALL');
  const [pendingDetailAction, setPendingDetailAction] = useState<'MTM' | 'CLOSE' | null>(null);

  const [syncingMtm, setSyncingMtm] = useState(false);
  const [syncFeedback, setSyncFeedback] = useState<string | null>(null);
  const [syncSnackbar, setSyncSnackbar] = useState<{ message: string; ok: boolean } | null>(null);
  const snackbarTimerRef = useRef<number | null>(null);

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
    return marketTrades.filter((tr) => {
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
  }, [marketTrades, accountFilter, statusFilter, strategyFilter, tagFilter, searchQuery]);

  const tradesLoggedSubtitle = useMemo(() => {
    if (filteredTrades.length === 0) return 'No trades logged';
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
    if (topPair && topStrat) return `${topPair} · ${topStrat}`;
    return topPair || topStrat || `${marketTrades.length} total`;
  }, [filteredTrades, marketTrades.length]);

  const activeFilterCount = [accountFilter, statusFilter, strategyFilter, tagFilter].filter(
    (v) => v !== 'ALL'
  ).length;

  const selectedTrade = useMemo(
    () => marketTrades.find((tr) => tr.id === selectedTradeId) ?? null,
    [marketTrades, selectedTradeId]
  );

  const handleSyncLiveMtm = async () => {
    if (runningTrades.length === 0 || syncingMtm) return;
    setSyncingMtm(true);
    setSyncFeedback(null);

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
      onUpdateData((prev) => ({
        ...prev,
        mtmUpdates: [...prev.mtmUpdates, ...updates],
      }));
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
      {/* 4-Column Top Summary Bento Grid (matches Risk Limit density on Rules) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {/* Card 1: Realized PnL */}
        <div className="bento-card p-3.5">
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
            {formatMoney(realizedSummary.totalDollar, data.settings.displayCurrency, privacyMode, {
              signed: true,
            })}
          </div>
          <div className="font-num text-xs text-zinc-500 mt-0.5">
            Net {formatR(realizedSummary.totalR)}
          </div>
        </div>

        {/* Card 2: Active Positions + 1-Tap Live Price MTM Sync */}
        <div className="bento-card p-3.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs text-zinc-400 truncate">{t(lang, 'activePositions')}</span>
            <button
              type="button"
              onClick={handleSyncLiveMtm}
              disabled={runningTrades.length === 0 || syncingMtm}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#1D1D22] text-[10px] font-medium text-[#F4F4F5] hover:bg-[#27272F] disabled:opacity-40 transition-colors shrink-0 cursor-pointer"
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
              className={`font-num text-sm font-semibold truncate ${
                unrealizedSummary > 0
                  ? 'text-emerald-400'
                  : unrealizedSummary < 0
                  ? 'text-rose-400'
                  : 'text-zinc-400'
              }`}
            >
              {formatMoney(unrealizedSummary, data.settings.displayCurrency, privacyMode, {
                signed: true,
              })}
            </div>
          </div>
          <div className="text-[11px] text-zinc-500 mt-0.5 truncate">
            {syncFeedback ??
              (runningTrades.length > 0 ? 'Hyperliquid / Binance Mark' : 'No open positions')}
          </div>
        </div>

        {/* Card 3: Win Rate */}
        <div className="bento-card p-3.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs text-zinc-400">{t(lang, 'winRate')}</span>
            <span className="font-num text-[11px] text-zinc-500">
              {realizedSummary.closedCount > 0 ? 'Closed' : '—'}
            </span>
          </div>
          <div className="font-num text-xl font-bold text-[#F4F4F5] mt-1.5">
            {realizedSummary.winRate.toFixed(1)}%
          </div>
          <div className="font-num text-xs text-zinc-500 mt-0.5">
            {realizedSummary.wins}W / {realizedSummary.losses}L / {realizedSummary.beps}BE
          </div>
        </div>

        {/* Card 4: Trades Logged */}
        <div className="bento-card p-3.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs text-zinc-400">Trades Logged</span>
            <span className="font-num text-[11px] text-zinc-500">
              {marketType === 'FUTURE' ? 'Futures' : 'Spot'}
            </span>
          </div>
          <div className="font-num text-xl font-bold text-[#F4F4F5] mt-1.5">
            {filteredTrades.length}
          </div>
          <div className="text-xs text-zinc-500 mt-0.5 truncate">{tradesLoggedSubtitle}</div>
        </div>
      </div>

      {/* Single Compact Desktop Toolbar Row */}
      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-2.5">
          {/* Compact Search Input */}
          <div className="relative flex-1 min-w-[180px] sm:flex-none sm:w-64 lg:w-72">
            <Search className="h-3.5 w-3.5 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={t(lang, 'searchPlaceholder')}
              className="obsidian-input w-full pl-9 pr-3 py-2 text-xs"
            />
          </div>

          {/* Mobile-only filter toggle button */}
          <button
            type="button"
            onClick={() => setShowMobileFilters((v) => !v)}
            className={`sm:hidden inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium transition-colors cursor-pointer ${
              showMobileFilters || activeFilterCount > 0
                ? 'bg-[#F4F4F5] text-[#09090B]'
                : 'bg-[#1D1D22] text-zinc-300 hover:text-white'
            }`}
            aria-label="Toggle filters"
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            {activeFilterCount > 0 && <span className="font-num">{activeFilterCount}</span>}
          </button>

          {/* Inline Compact Desktop Filter Dropdowns */}
          <div className="hidden sm:flex flex-wrap items-center gap-2">
            <select
              value={accountFilter}
              onChange={(e) => setAccountFilter(e.target.value)}
              className="obsidian-input px-2.5 py-2 text-xs"
              aria-label="Filter by account"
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
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="obsidian-input px-2.5 py-2 text-xs"
              aria-label="Filter by status"
            >
              <option value="ALL" className="bg-[#141417]">
                Status
              </option>
              {(['RUN', 'TP', 'SL', 'BEP', 'CLOSE'] as const).map((st) => (
                <option key={st} value={st} className="bg-[#141417]">
                  {st}
                </option>
              ))}
            </select>

            <select
              value={strategyFilter}
              onChange={(e) => setStrategyFilter(e.target.value)}
              className="obsidian-input px-2.5 py-2 text-xs"
              aria-label="Filter by strategy"
            >
              <option value="ALL" className="bg-[#141417]">
                Strategy
              </option>
              {data.strategies.map((s) => (
                <option key={s.id} value={s.name} className="bg-[#141417]">
                  {s.name}
                </option>
              ))}
            </select>

            <select
              value={tagFilter}
              onChange={(e) => setTagFilter(e.target.value)}
              className="obsidian-input px-2.5 py-2 text-xs"
              aria-label="Filter by tag"
            >
              <option value="ALL" className="bg-[#141417]">
                Tag
              </option>
              {data.tradeTags.map((tg) => (
                <option key={tg.id} value={tg.name} className="bg-[#141417]">
                  {tg.name}
                </option>
              ))}
            </select>
          </div>

          {/* Right: Trades N muted counter + Crisp White + Add Pill */}
          <div className="ml-auto flex items-center gap-2.5 shrink-0">
            <span className="text-xs text-zinc-400">
              {t(lang, 'trades')}{' '}
              <span className="font-num text-zinc-300 font-medium">{filteredTrades.length}</span>
            </span>

            <button
              type="button"
              onClick={() => onRequestAddTrade(marketType)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                isRiskLocked
                  ? 'bg-[#1D1D22] text-zinc-500 opacity-60 hover:opacity-80'
                  : 'bg-[#F4F4F5] text-[#09090B] hover:bg-white'
              }`}
            >
              {isRiskLocked ? <Lock className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
              {t(lang, 'add')}
            </button>
          </div>
        </div>

        {/* Collapsible Mobile Filter Dropdowns */}
        {showMobileFilters && (
          <div className="sm:hidden grid grid-cols-2 gap-2">
            <select
              value={accountFilter}
              onChange={(e) => setAccountFilter(e.target.value)}
              className="obsidian-input w-full px-2.5 py-2 text-xs"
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
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="obsidian-input w-full px-2.5 py-2 text-xs"
            >
              <option value="ALL" className="bg-[#141417]">
                Status
              </option>
              {(['RUN', 'TP', 'SL', 'BEP', 'CLOSE'] as const).map((st) => (
                <option key={st} value={st} className="bg-[#141417]">
                  {st}
                </option>
              ))}
            </select>

            <select
              value={strategyFilter}
              onChange={(e) => setStrategyFilter(e.target.value)}
              className="obsidian-input w-full px-2.5 py-2 text-xs"
            >
              <option value="ALL" className="bg-[#141417]">
                Strategy
              </option>
              {data.strategies.map((s) => (
                <option key={s.id} value={s.name} className="bg-[#141417]">
                  {s.name}
                </option>
              ))}
            </select>

            <select
              value={tagFilter}
              onChange={(e) => setTagFilter(e.target.value)}
              className="obsidian-input w-full px-2.5 py-2 text-xs"
            >
              <option value="ALL" className="bg-[#141417]">
                Tag
              </option>
              {data.tradeTags.map((tg) => (
                <option key={tg.id} value={tg.name} className="bg-[#141417]">
                  {tg.name}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {/* 3-Column Bento Trade Card Grid */}
      {filteredTrades.length === 0 ? (
        <div className="bento-card p-10 text-center space-y-2">
          <div className="text-sm font-medium text-zinc-300">
            {marketTrades.length === 0 ? t(lang, 'noTradesYet') : t(lang, 'noMatchingTrades')}
          </div>
          <p className="text-xs text-zinc-500">
            {marketTrades.length === 0
              ? `Log your first ${marketType === 'FUTURE' ? 'Future' : 'Spot'} position to track discipline and R-multiples.`
              : 'Try adjusting your search query or filters.'}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {filteredTrades.map((tr) => {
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
            const tags = parseTags(tr.tags);

            return (
              <div
                key={tr.id}
                role="button"
                tabIndex={0}
                onClick={() => onSelectTrade(tr.id)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onSelectTrade(tr.id);
                  }
                }}
                className="rounded-2xl bg-[#141417] border border-white/[0.08] p-4 flex flex-col justify-between gap-3 hover:border-white/[0.16] hover:bg-[#17171B] transition-colors cursor-pointer text-left"
              >
                {/* Tier 1: Header */}
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-baseline gap-1.5 min-w-0">
                      <span className="font-num font-bold text-base text-[#F4F4F5] truncate">
                        {tr.pair}
                      </span>
                      <span className="font-num text-[11px] text-zinc-500 shrink-0">
                        #{tr.tradeNumber}
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5 flex-wrap">
                      {tr.marketType === 'FUTURE' ? (
                        <span
                          className={`px-1.5 py-0.5 rounded-md font-num text-[10px] font-semibold ${
                            tr.side === 'LONG'
                              ? 'bg-emerald-500/12 text-emerald-400'
                              : 'bg-rose-500/12 text-rose-400'
                          }`}
                        >
                          {tr.side} {tr.leverage}x
                        </span>
                      ) : (
                        <span className="px-1.5 py-0.5 rounded-md font-num text-[10px] font-semibold bg-[#1D1D22] text-zinc-300">
                          SPOT
                        </span>
                      )}

                      <span
                        className={`px-1.5 py-0.5 rounded-md font-num text-[10px] font-semibold ${
                          tr.status === 'TP'
                            ? 'bg-emerald-500/12 text-emerald-400'
                            : tr.status === 'SL'
                            ? 'bg-rose-500/12 text-rose-400'
                            : tr.status === 'RUN'
                            ? 'bg-amber-500/12 text-amber-400'
                            : 'bg-[#1D1D22] text-zinc-300'
                        }`}
                      >
                        {tr.status}
                      </span>
                    </div>
                  </div>

                  <div className="text-right shrink-0">
                    <div
                      className={`font-num text-base font-bold leading-tight ${
                        displayPnl > 0
                          ? 'text-emerald-400'
                          : displayPnl < 0
                          ? 'text-rose-400'
                          : 'text-zinc-300'
                      }`}
                    >
                      {formatMoney(displayPnl, data.settings.displayCurrency, privacyMode, {
                        signed: true,
                      })}
                    </div>
                    <div className="font-num text-xs text-zinc-400 mt-0.5">
                      {formatR(displayR)}
                    </div>
                  </div>
                </div>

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
                          Exit <span className="text-zinc-200">{formatPrice(tr.exitPrice)}</span>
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
                        className="px-2 py-0.5 rounded-md bg-[#1D1D22] text-[10px] font-medium text-zinc-400"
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
                        onClick={() => {
                          setPendingDetailAction('MTM');
                          onSelectTrade(tr.id);
                        }}
                        className="px-2 py-1 rounded-lg bg-[#1D1D22] text-[11px] font-medium text-zinc-200 hover:bg-[#272730] hover:text-white transition-colors cursor-pointer"
                      >
                        MTM
                      </button>
                      <button
                        type="button"
                        disabled={tr.isBreakevenMoved}
                        onClick={() => handleQuickBep(tr)}
                        className={`px-2 py-1 rounded-lg text-[11px] font-medium transition-colors ${
                          tr.isBreakevenMoved
                            ? 'bg-emerald-500/12 text-emerald-400/80 cursor-default'
                            : 'bg-[#1D1D22] text-zinc-200 hover:bg-[#272730] hover:text-white cursor-pointer'
                        }`}
                        title={tr.isBreakevenMoved ? 'SL already at breakeven' : 'Move SL to Entry'}
                      >
                        {tr.isBreakevenMoved ? 'BEP ✓' : 'BEP'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setPendingDetailAction('CLOSE');
                          onSelectTrade(tr.id);
                        }}
                        className="px-2 py-1 rounded-lg bg-[#F4F4F5] text-[#09090B] text-[11px] font-semibold hover:bg-white transition-colors cursor-pointer"
                      >
                        Close
                      </button>
                    </div>
                  )}
                </div>
              </div>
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
