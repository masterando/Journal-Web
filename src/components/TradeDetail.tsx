import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  Activity,
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  ExternalLink,
  Layers,
  Pencil,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { reviewSingleTradeWithAiCoach } from '../services/aiCoach';
import {
  JournalDataV9,
  MtmUpdate,
  PartialExit,
  Trade,
  TradeStatus,
} from '../types/journal';
import {
  calculatePositionSizing,
  calculateTradePnlFromExit,
  estimateAutoFeeDollar,
  getLatestMtmForTrade,
  getRemainingPositionPercent,
  parseTags,
} from '../utils/calculations';
import { formatDateTime, formatMoney, formatPercent, formatPrice, formatR } from '../utils/format';
import { formatRuleCheckLabel } from '../utils/i18n';
import { fetchLivePrice } from '../utils/livePrices';
import { uid } from '../utils/storage';
import { AiCoachModal } from './AiCoachModal';
import { EmptyStateCandles } from './EmptyStateCandles';
import { BentoEnter, obsidianEase, obsidianSpring } from './MotionPrimitives';
import { PairLabel } from './PairLabel';
import { TradeNumberBadge } from './TradeNumberBadge';

interface TradeDetailProps {
  trade: Trade;
  data: JournalDataV9;
  privacyMode: boolean;
  initialAction?: 'MTM' | 'CLOSE' | null;
  onConsumeInitialAction?: () => void;
  onBack: () => void;
  onEdit: (trade: Trade) => void;
  onDelete: (tradeId: string) => void;
  onUpdateData: (updater: (prev: JournalDataV9) => JournalDataV9) => void;
}

type ActionModal = null | 'MTM' | 'PARTIAL' | 'CLOSE' | 'DELETE';

export function TradeDetail({
  trade,
  data,
  privacyMode,
  initialAction = null,
  onConsumeInitialAction,
  onBack,
  onEdit,
  onDelete,
  onUpdateData,
}: TradeDetailProps) {
  const [activeAction, setActiveAction] = useState<ActionModal>(null);
  const [aiReviewOpen, setAiReviewOpen] = useState(false);
  const [chartTab, setChartTab] = useState<'BEFORE' | 'AFTER' | 'SPLIT'>('BEFORE');
  const [splitPos, setSplitPos] = useState(50);
  const [hoveredMtmId, setHoveredMtmId] = useState<string | null>(null);

  // MTM state
  const [mtmPrice, setMtmPrice] = useState('');
  const [mtmNote, setMtmNote] = useState('');
  const [fetchingPrice, setFetchingPrice] = useState(false);
  const [liveSnackbar, setLiveSnackbar] = useState<{ message: string; ok: boolean } | null>(null);
  const snackbarTimerRef = useRef<number | null>(null);

  const showLiveSnackbar = (message: string, ok: boolean) => {
    setLiveSnackbar({ message, ok });
    if (snackbarTimerRef.current) {
      window.clearTimeout(snackbarTimerRef.current);
    }
    snackbarTimerRef.current = window.setTimeout(() => {
      setLiveSnackbar(null);
      snackbarTimerRef.current = null;
    }, 3500);
  };

  // Partial TP state
  const [partialLabel, setPartialLabel] = useState('TP1');
  const [partialPct, setPartialPct] = useState('25');
  const [partialExitPrice, setPartialExitPrice] = useState('');
  const [partialFee, setPartialFee] = useState('0');
  const [partialNote, setPartialNote] = useState('');

  // Quick Close state
  const [closeStatus, setCloseStatus] = useState<TradeStatus>('TP');
  const [closeExitPrice, setCloseExitPrice] = useState('');
  const [closeFee, setCloseFee] = useState('');
  const [closeFunding, setCloseFunding] = useState(String(trade.fundingDollar || 0));
  const [closeEmotion, setCloseEmotion] = useState(trade.emotionAfter || 'Disciplined');
  const [closeGrade, setCloseGrade] = useState(trade.grade || 'A');
  const [closeLesson, setCloseLesson] = useState(trade.lessonLearned || '');

  const account = data.accounts.find((a) => a.id === trade.accountId);
  const tradeMtms = useMemo(
    () =>
      data.mtmUpdates
        .filter((m) => m.tradeId === trade.id)
        .sort((a, b) => a.timestampMillis - b.timestampMillis),
    [data.mtmUpdates, trade.id]
  );
  const latestMtm = getLatestMtmForTrade(trade.id, data.mtmUpdates);

  const tradePartials = useMemo(
    () =>
      data.partialExits
        .filter((p) => p.tradeId === trade.id)
        .sort((a, b) => a.timestampMillis - b.timestampMillis),
    [data.partialExits, trade.id]
  );

  const remainingPct = getRemainingPositionPercent(trade.id, data.partialExits);
  const priorRealizedPartials = tradePartials.reduce((s, p) => s + p.realizedPnlDollar, 0);

  const sizing = calculatePositionSizing({
    accountBalance: trade.accountBalanceAtEntry,
    riskPercent: trade.riskPercent,
    entryPrice: trade.entryPrice,
    stopLossPrice: trade.stopLossPrice,
    takeProfitPrice: trade.takeProfitPrice,
    side: trade.side,
    leverage: trade.leverage,
  });

  const tags = parseTags(trade.tags);

  const handleOpenQuickClose = () => {
    const initialStatus: TradeStatus = 'TP';
    setCloseStatus(initialStatus);
    const defaultExit =
      latestMtm?.markPrice ?? trade.takeProfitPrice ?? trade.entryPrice;
    setCloseExitPrice(String(defaultExit));

    if (data.settings.autoFillFeeOnClose) {
      const est = estimateAutoFeeDollar({
        accountBalanceAtEntry: trade.accountBalanceAtEntry,
        riskPercent: trade.riskPercent,
        entryPrice: trade.entryPrice,
        stopLossPrice: trade.stopLossPrice,
        side: trade.side,
        leverage: trade.leverage,
        feePct: data.settings.defaultTakerFeePct,
        portionPercent: remainingPct,
        roundTrip: trade.feeDollar === 0,
      });
      setCloseFee(String(Number((trade.feeDollar + est).toFixed(2))));
    } else {
      setCloseFee(String(trade.feeDollar));
    }
    setActiveAction('CLOSE');
  };

  useEffect(() => {
    if (!initialAction || trade.status !== 'RUN') return;
    if (initialAction === 'MTM') {
      setMtmPrice(String(latestMtm?.markPrice ?? trade.entryPrice));
      setActiveAction('MTM');
    } else if (initialAction === 'CLOSE') {
      handleOpenQuickClose();
    }
    onConsumeInitialAction?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialAction, trade.id]);

  const handleOpenPartial = () => {
    const nextIdx = tradePartials.length + 1;
    setPartialLabel(`TP${nextIdx}`);
    const pct = Math.min(25, remainingPct);
    setPartialPct(String(pct));
    setPartialExitPrice(String(latestMtm?.markPrice ?? trade.takeProfitPrice ?? trade.entryPrice));
    if (data.settings.autoFillFeeOnClose) {
      const est = estimateAutoFeeDollar({
        accountBalanceAtEntry: trade.accountBalanceAtEntry,
        riskPercent: trade.riskPercent,
        entryPrice: trade.entryPrice,
        stopLossPrice: trade.stopLossPrice,
        side: trade.side,
        leverage: trade.leverage,
        feePct: data.settings.defaultMakerFeePct,
        portionPercent: pct,
        roundTrip: false,
      });
      setPartialFee(String(est));
    } else {
      setPartialFee('0');
    }
    setPartialNote('');
    setActiveAction('PARTIAL');
  };

  const handleFetchMtmLive = async () => {
    setFetchingPrice(true);
    const res = await fetchLivePrice(trade.pair, trade.marketType);
    setFetchingPrice(false);
    if (res) {
      setMtmPrice(String(res.price));
      setMtmNote(`Live ${res.source} mark`);
      showLiveSnackbar(`Synced live price (${res.source})`, true);
    } else {
      showLiveSnackbar(`Live price unavailable for ${trade.pair}`, false);
    }
  };

  const handleSaveMtm = () => {
    const mark = Number(mtmPrice);
    if (!Number.isFinite(mark) || mark <= 0) return;
    const calc = calculateTradePnlFromExit({
      accountBalanceAtEntry: trade.accountBalanceAtEntry,
      riskPercent: trade.riskPercent,
      entryPrice: trade.entryPrice,
      stopLossPrice: trade.stopLossPrice,
      exitPrice: mark,
      side: trade.side,
      leverage: trade.leverage,
      feeDollar: 0,
      fundingDollar: 0,
      remainingPercent: remainingPct,
      priorRealizedPnl: 0,
    });
    const newMtm: MtmUpdate = {
      id: uid('mtm'),
      tradeId: trade.id,
      timestampMillis: Date.now(),
      markPrice: mark,
      unrealizedPnlDollar: calc.pnlDollar,
      unrealizedPnlR: calc.pnlRMultiple,
      unrealizedPnlPercent: calc.pnlPercent,
      note: mtmNote.trim(),
    };
    onUpdateData((prev) => ({
      ...prev,
      mtmUpdates: [...prev.mtmUpdates, newMtm],
    }));
    setMtmPrice('');
    setMtmNote('');
    setActiveAction(null);
  };

  const handleSavePartial = () => {
    const pct = Number(partialPct);
    const exit = Number(partialExitPrice);
    const fee = Number(partialFee) || 0;
    if (!Number.isFinite(pct) || pct <= 0 || pct > remainingPct || !Number.isFinite(exit) || exit <= 0) return;

    const calc = calculateTradePnlFromExit({
      accountBalanceAtEntry: trade.accountBalanceAtEntry,
      riskPercent: trade.riskPercent,
      entryPrice: trade.entryPrice,
      stopLossPrice: trade.stopLossPrice,
      exitPrice: exit,
      side: trade.side,
      leverage: trade.leverage,
      feeDollar: fee,
      fundingDollar: 0,
      remainingPercent: pct,
      priorRealizedPnl: 0,
    });

    const newPartial: PartialExit = {
      id: uid('pe'),
      tradeId: trade.id,
      label: partialLabel.trim() || `TP${tradePartials.length + 1}`,
      closedPercent: pct,
      exitPrice: exit,
      feeDollar: fee,
      realizedPnlDollar: calc.pnlDollar,
      realizedPnlR: calc.pnlRMultiple,
      timestampMillis: Date.now(),
      note: partialNote.trim(),
    };

    onUpdateData((prev) => ({
      ...prev,
      partialExits: [...prev.partialExits, newPartial],
    }));
    setActiveAction(null);
  };

  const handleMoveSlToBep = () => {
    onUpdateData((prev) => ({
      ...prev,
      trades: prev.trades.map((tr) =>
        tr.id === trade.id
          ? { ...tr, stopLossPrice: tr.entryPrice, isBreakevenMoved: true }
          : tr
      ),
    }));
  };

  const handleConfirmQuickClose = () => {
    const exit = Number(closeExitPrice);
    if (!Number.isFinite(exit) || exit <= 0) return;
    const fee = Number(closeFee) || 0;
    const funding = Number(closeFunding) || 0;

    const calc = calculateTradePnlFromExit({
      accountBalanceAtEntry: trade.accountBalanceAtEntry,
      riskPercent: trade.riskPercent,
      entryPrice: trade.entryPrice,
      stopLossPrice: trade.stopLossPrice,
      exitPrice: exit,
      side: trade.side,
      leverage: trade.leverage,
      feeDollar: fee,
      fundingDollar: funding,
      remainingPercent: remainingPct,
      priorRealizedPnl: priorRealizedPartials,
    });

    onUpdateData((prev) => ({
      ...prev,
      trades: prev.trades.map((tr) =>
        tr.id === trade.id
          ? {
              ...tr,
              status: closeStatus,
              exitPrice: exit,
              closeTimeMillis: Date.now(),
              feeDollar: fee,
              fundingDollar: funding,
              pnlDollar: calc.pnlDollar,
              pnlRMultiple: calc.pnlRMultiple,
              pnlPercent: calc.pnlPercent,
              emotionAfter: closeEmotion,
              grade: closeGrade,
              lessonLearned: closeLesson.trim(),
            }
          : tr
      ),
    }));
    setActiveAction(null);
  };

  // MTM SVG chart geometry
  const mtmChart = useMemo(() => {
    if (tradeMtms.length < 2) return null;
    const w = 520;
    const h = 140;
    const padX = 16;
    const padY = 18;
    const values = tradeMtms.map((m) => m.unrealizedPnlDollar);
    const min = Math.min(0, ...values);
    const max = Math.max(0, ...values);
    const range = Math.max(1, max - min);
    const points = tradeMtms.map((m, idx) => {
      const x = padX + (idx / (tradeMtms.length - 1)) * (w - padX * 2);
      const y = padY + ((max - m.unrealizedPnlDollar) / range) * (h - padY * 2);
      return { x, y, m };
    });
    const zeroY = padY + ((max - 0) / range) * (h - padY * 2);
    const pathD = points.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');
    const lastVal = values[values.length - 1];
    return { w, h, points, zeroY, pathD, isPositive: lastVal >= 0 };
  }, [tradeMtms]);

  const hoveredMtm = useMemo(
    () => (hoveredMtmId ? tradeMtms.find((m) => m.id === hoveredMtmId) ?? null : null),
    [hoveredMtmId, tradeMtms]
  );

  const displayedPnl =
    trade.status === 'RUN' ? (latestMtm?.unrealizedPnlDollar ?? 0) + priorRealizedPartials : trade.pnlDollar;
  const displayedR =
    trade.status === 'RUN'
      ? (latestMtm?.unrealizedPnlR ?? 0) + tradePartials.reduce((s, p) => s + p.realizedPnlR, 0)
      : trade.pnlRMultiple;

  const hasCharts = Boolean(trade.screenshotPath || trade.afterScreenshotPath);
  const attachedChartsCount =
    (trade.screenshotPath?.startsWith('data:image/') ? 1 : 0) +
    (trade.afterScreenshotPath?.startsWith('data:image/') ? 1 : 0);

  const handleRunTradeReview = useCallback(
    () => reviewSingleTradeWithAiCoach(data, trade, tradePartials),
    [data, trade, tradePartials]
  );

  return (
    <div className="flex flex-col gap-3">
      {/* Mobile-Only Minimal Back Button (desktop navigates via Left Sidebar) */}
      <div className="md:hidden">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-[#1E1E25] border border-white/[0.12] text-xs font-medium text-zinc-300 hover:text-white hover:bg-[#272730] transition-colors cursor-pointer"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to {trade.marketType === 'FUTURE' ? 'Future' : 'Spot'}
        </button>
      </div>

      {/* Compact Single-Row Hero Strip */}
      <BentoEnter delay={0} className="rounded-3xl bg-[#1A1A20] border border-white/[0.12] px-5 py-3.5">
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2.5">
          {/* Left Identity */}
          <div className="min-w-0 order-1">
            <div className="flex items-center gap-2 flex-wrap">
              <TradeNumberBadge number={trade.tradeNumber} size="sm" />
              <h1 className="font-num text-xl font-bold text-[#F4F4F5] leading-tight">
                <PairLabel pair={trade.pair} />
              </h1>
              <span
                className={`text-xs font-semibold ${
                  trade.side === 'LONG' ? 'text-emerald-400' : 'text-rose-400'
                }`}
              >
                {trade.side}
              </span>
              {trade.marketType === 'FUTURE' && (
                <span className="font-num text-xs text-zinc-400">{trade.leverage}x</span>
              )}
              <span className="text-zinc-600">·</span>
              <span
                className={`text-xs font-semibold ${
                  trade.status === 'TP'
                    ? 'text-emerald-400'
                    : trade.status === 'SL'
                    ? 'text-rose-400'
                    : trade.status === 'RUN'
                    ? 'text-amber-400'
                    : 'text-zinc-300'
                }`}
              >
                {trade.status}
              </span>
              {trade.isBreakevenMoved && (
                <>
                  <span className="text-zinc-600">·</span>
                  <span className="text-xs text-emerald-400 font-medium">SL @ BEP</span>
                </>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-zinc-400 mt-1.5">
              <span>{account?.name ?? 'Main Account'}</span>
              {trade.strategy && (
                <>
                  <span className="text-zinc-600">·</span>
                  <span>{trade.strategy}</span>
                </>
              )}
              <span className="text-zinc-600">·</span>
              <span
                className={
                  trade.ruleCheck === 'FULL'
                    ? 'text-emerald-400'
                    : trade.ruleCheck === 'PARTIAL'
                    ? 'text-amber-400'
                    : 'text-rose-400'
                }
              >
                RULE: {formatRuleCheckLabel(trade.ruleCheck)}
              </span>
              <span className="text-zinc-600">·</span>
              <span>{formatDateTime(trade.openTimeMillis)}</span>
              {tags.length > 0 && (
                <>
                  <span className="text-zinc-600">·</span>
                  <span className="inline-flex flex-wrap items-center gap-1.5 text-zinc-500">
                    {tags.map((tg) => (
                      <span key={tg}>#{tg}</span>
                    ))}
                  </span>
                </>
              )}
            </div>
          </div>

          {/* Compact Quick Action Pills for RUN positions */}
          {trade.status === 'RUN' && (
            <div className="order-3 xl:order-2 w-full xl:w-auto flex flex-wrap items-center gap-2 pt-2.5 xl:pt-0 border-t border-white/[0.06] xl:border-t-0 xl:ml-auto">
              <button
                type="button"
                onClick={() => {
                  setMtmPrice(String(latestMtm?.markPrice ?? trade.entryPrice));
                  setActiveAction('MTM');
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#1E1E25] border border-white/[0.12] text-xs font-semibold text-[#F4F4F5] hover:bg-[#272730] transition-colors whitespace-nowrap cursor-pointer"
              >
                <Activity className="h-3.5 w-3.5" />
                MTM
              </button>
              <button
                type="button"
                disabled={remainingPct <= 0}
                onClick={handleOpenPartial}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#1E1E25] border border-white/[0.12] text-xs font-semibold text-[#F4F4F5] hover:bg-[#272730] disabled:opacity-40 transition-colors whitespace-nowrap cursor-pointer"
              >
                <Layers className="h-3.5 w-3.5" />
                Partial TP
              </button>
              <button
                type="button"
                onClick={handleMoveSlToBep}
                disabled={trade.isBreakevenMoved}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#1E1E25] border border-white/[0.12] text-xs font-semibold text-emerald-400 hover:bg-[#272730] disabled:opacity-40 transition-colors whitespace-nowrap cursor-pointer"
              >
                <ShieldCheck className="h-3.5 w-3.5" />
                {trade.isBreakevenMoved ? 'SL @ BEP' : 'SL to BEP'}
              </button>
              <button
                type="button"
                onClick={handleOpenQuickClose}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#F4F4F5] text-[#09090B] text-xs font-semibold hover:bg-white whitespace-nowrap cursor-pointer"
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                Quick Close
              </button>
            </div>
          )}

          {/* Right PnL Readout */}
          <div className="order-2 xl:order-3 text-left sm:text-right shrink-0">
            <div className="text-[11px] text-zinc-500">
              {trade.status === 'RUN' ? 'Floating + Partial PnL' : 'Net Realized PnL'}
            </div>
            <div
              className={`font-num text-2xl font-bold leading-tight mt-0.5 ${
                displayedPnl > 0 ? 'text-emerald-400' : displayedPnl < 0 ? 'text-rose-400' : 'text-[#F4F4F5]'
              }`}
            >
              {formatMoney(displayedPnl, data.settings.displayCurrency, privacyMode, { signed: true })}
            </div>
            <div className="font-num text-xs text-zinc-400 mt-0.5">
              {formatR(displayedR)} ·{' '}
              {formatPercent(
                trade.status === 'RUN' ? latestMtm?.unrealizedPnlPercent ?? 0 : trade.pnlPercent
              )}
            </div>
          </div>
        </div>
      </BentoEnter>

      {/* Main 12-Column Zero-Scroll Desktop Bento Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3.5 items-stretch">
        {/* Left Column (7 cols) */}
        <div className="lg:col-span-7 flex flex-col gap-3.5 min-w-0">
          {/* Setup Metrics Grid */}
          <BentoEnter delay={0.03} className="rounded-3xl bg-[#141419] border border-white/[0.09] p-4">
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-sm font-semibold text-[#F4F4F5]">Setup Metrics</h2>
              {trade.status === 'RUN' && (
                <span className="font-num text-xs text-zinc-400">Open Size: {remainingPct}%</span>
              )}
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-x-4 gap-y-2.5">
              <div>
                <div className="text-[11px] text-zinc-500">Entry Price</div>
                <div className="font-num text-sm font-semibold text-[#F4F4F5] mt-0.5">
                  {formatPrice(trade.entryPrice)}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-zinc-500">Stop Loss</div>
                <div className="font-num text-sm font-semibold text-rose-400 mt-0.5">
                  {formatPrice(trade.stopLossPrice)}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-zinc-500">Take Profit</div>
                <div className="font-num text-sm font-semibold text-emerald-400 mt-0.5">
                  {formatPrice(trade.takeProfitPrice)}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-zinc-500">
                  {trade.status === 'RUN' ? 'Latest Mark' : 'Exit Price'}
                </div>
                <div className="font-num text-sm font-semibold text-[#F4F4F5] mt-0.5">
                  {formatPrice(trade.status === 'RUN' ? latestMtm?.markPrice : trade.exitPrice)}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-zinc-500">Risk ({trade.riskPercent}%)</div>
                <div className="font-num text-sm font-semibold text-amber-400 mt-0.5">
                  {formatMoney(sizing.riskDollar, data.settings.displayCurrency, privacyMode)}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-zinc-500">Position Size</div>
                <div className="font-num text-sm font-semibold text-zinc-200 mt-0.5">
                  {formatMoney(sizing.positionSizeUsd, data.settings.displayCurrency, privacyMode, { compact: true })}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-zinc-500">Est. R:R</div>
                <div className="font-num text-sm font-semibold text-zinc-200 mt-0.5">
                  {sizing.estRR ? `1 : ${sizing.estRR.toFixed(2)}` : '—'}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-zinc-500">Fee / Funding</div>
                <div className="font-num text-sm font-semibold text-zinc-300 mt-0.5">
                  {formatMoney(trade.feeDollar, data.settings.displayCurrency, privacyMode)} /{' '}
                  {formatMoney(trade.fundingDollar, data.settings.displayCurrency, privacyMode, { signed: true })}
                </div>
              </div>
            </div>
          </BentoEnter>

          {/* Middle Split Row: MTM (7 cols) + Partial TP (5 cols) */}
          <div className="grid grid-cols-1 md:grid-cols-12 gap-3.5">
            {/* Mark-to-Market (MTM) */}
            <BentoEnter
              delay={0.06}
              className="md:col-span-7 rounded-3xl bg-[#141419] border border-white/[0.09] p-4 flex flex-col gap-2.5 min-w-0"
            >
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-[#F4F4F5]">Mark-to-Market (MTM)</h2>
                {hoveredMtm ? (
                  <span className="font-num text-xs shrink-0 flex items-center gap-1.5">
                    <span className="text-zinc-400">Mark {formatPrice(hoveredMtm.markPrice)}</span>
                    <span className="text-zinc-600">·</span>
                    <span
                      className={
                        hoveredMtm.unrealizedPnlDollar >= 0
                          ? 'text-emerald-400 font-semibold'
                          : 'text-rose-400 font-semibold'
                      }
                    >
                      {formatMoney(
                        hoveredMtm.unrealizedPnlDollar,
                        data.settings.displayCurrency,
                        privacyMode,
                        { signed: true }
                      )}
                    </span>
                  </span>
                ) : (
                  <span className="font-num text-xs text-zinc-500 shrink-0">
                    {tradeMtms.length} snapshots
                  </span>
                )}
              </div>

              {mtmChart ? (
                <div className="rounded-2xl bg-[#0D0D11] border border-white/[0.06] p-2.5">
                  <svg viewBox={`0 0 ${mtmChart.w} ${mtmChart.h}`} className="w-full h-28 overflow-visible">
                    <line
                      x1="12"
                      x2={mtmChart.w - 12}
                      y1={mtmChart.zeroY}
                      y2={mtmChart.zeroY}
                      stroke="rgba(255,255,255,0.12)"
                      strokeDasharray="3 3"
                    />
                    <motion.path
                      key={`mtm-path-${trade.id}-${tradeMtms.length}`}
                      d={mtmChart.pathD}
                      fill="none"
                      stroke={mtmChart.isPositive ? '#10B981' : '#F43F5E'}
                      strokeWidth="2.5"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      initial={{ pathLength: 0 }}
                      animate={{ pathLength: 1 }}
                      transition={{ duration: 0.55, ease: 'easeOut' }}
                    />
                    {mtmChart.points.map((pt, idx) => (
                      <g
                        key={pt.m.id}
                        className="group cursor-pointer"
                        onMouseEnter={() => setHoveredMtmId(pt.m.id)}
                        onMouseLeave={() =>
                          setHoveredMtmId((prev) => (prev === pt.m.id ? null : prev))
                        }
                      >
                        <title>
                          {`Mark ${formatPrice(pt.m.markPrice)} · ${formatMoney(
                            pt.m.unrealizedPnlDollar,
                            data.settings.displayCurrency,
                            privacyMode,
                            { signed: true }
                          )} (${formatR(pt.m.unrealizedPnlR)})`}
                        </title>
                        <circle cx={pt.x} cy={pt.y} r="10" fill="transparent" />
                        <motion.circle
                          cx={pt.x}
                          cy={pt.y}
                          r="4"
                          fill={pt.m.unrealizedPnlDollar >= 0 ? '#10B981' : '#F43F5E'}
                          stroke="#0D0D11"
                          strokeWidth="2"
                          style={{ transformBox: 'fill-box', transformOrigin: 'center' }}
                          className="transition-transform duration-150 motion-safe:group-hover:scale-125"
                          initial={{ opacity: 0 }}
                          animate={{ opacity: 1 }}
                          transition={{
                            duration: 0.22,
                            delay: 0.18 + Math.min(idx * 0.04, 0.32),
                            ease: obsidianEase,
                          }}
                        />
                      </g>
                    ))}
                  </svg>
                </div>
              ) : (
                <div className="rounded-2xl bg-[#0D0D11] border border-white/[0.06] px-4 py-5">
                  <EmptyStateCandles
                    compact
                    title={
                      tradeMtms.length === 1 ? 'Need One More Snapshot' : 'No MTM Data Found'
                    }
                    subtitle={
                      tradeMtms.length === 1
                        ? 'Log one more MTM snapshot to plot the unrealized PnL trajectory.'
                        : 'No MTM updates recorded yet.'
                    }
                  />
                </div>
              )}

              {tradeMtms.length > 0 && (
                <div className="max-h-[120px] overflow-y-auto obsidian-scroll divide-y divide-white/[0.06] pr-1">
                  {[...tradeMtms].reverse().map((m) => (
                    <div key={m.id} className="flex items-center justify-between py-1.5 text-xs gap-3">
                      <div className="min-w-0">
                        <div className="font-num font-semibold text-[#F4F4F5] truncate">
                          Mark {formatPrice(m.markPrice)}
                        </div>
                        <div className="text-[11px] text-zinc-500 truncate mt-0.5">
                          {formatDateTime(m.timestampMillis)}
                          {m.note ? ` · ${m.note}` : ''}
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <div
                          className={`font-num font-semibold ${
                            m.unrealizedPnlDollar >= 0 ? 'text-emerald-400' : 'text-rose-400'
                          }`}
                        >
                          {formatMoney(m.unrealizedPnlDollar, data.settings.displayCurrency, privacyMode, {
                            signed: true,
                          })}
                        </div>
                        <div className="font-num text-[11px] text-zinc-500">{formatR(m.unrealizedPnlR)}</div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </BentoEnter>

            {/* Partial TP Scale-Outs */}
            <BentoEnter
              delay={0.08}
              className="md:col-span-5 rounded-3xl bg-[#141419] border border-white/[0.09] p-4 flex flex-col gap-2.5 min-w-0"
            >
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-[#F4F4F5]">Partial TP</h2>
                <span className="font-num text-xs text-zinc-500 shrink-0">
                  {100 - remainingPct}% scaled out
                </span>
              </div>

              {tradePartials.length === 0 ? (
                <div className="flex-1 flex items-center justify-center rounded-2xl bg-[#0D0D11] border border-white/[0.06] p-4">
                  <EmptyStateCandles
                    compact
                    title="No Partial Exits Found"
                    subtitle="No partial exits logged for this position."
                  />
                </div>
              ) : (
                <div className="max-h-[235px] overflow-y-auto obsidian-scroll divide-y divide-white/[0.06] pr-1">
                  {tradePartials.map((pe) => (
                    <div key={pe.id} className="flex items-center justify-between py-1.5 text-xs gap-2.5">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="font-semibold text-[#F4F4F5]">{pe.label}</span>
                          <span className="font-num text-zinc-400">{pe.closedPercent}% @ {formatPrice(pe.exitPrice)}</span>
                        </div>
                        <div className="text-[11px] text-zinc-500 truncate mt-0.5">
                          {formatDateTime(pe.timestampMillis)}
                          {pe.note ? ` · ${pe.note}` : ''}
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <div
                          className={`font-num font-semibold ${
                            pe.realizedPnlDollar >= 0 ? 'text-emerald-400' : 'text-rose-400'
                          }`}
                        >
                          {formatMoney(pe.realizedPnlDollar, data.settings.displayCurrency, privacyMode, {
                            signed: true,
                          })}
                        </div>
                        <div className="font-num text-[11px] text-zinc-500">{formatR(pe.realizedPnlR)}</div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </BentoEnter>
          </div>

          {/* Psychology & Notes */}
          <BentoEnter
            delay={0.1}
            className="rounded-3xl bg-[#141419] border border-white/[0.09] p-4 grid grid-cols-1 sm:grid-cols-2 gap-4"
          >
            <div className="space-y-2">
              <div className="text-xs font-semibold text-zinc-400">Before Execution</div>
              <div className="text-xs text-zinc-300 leading-relaxed">
                {trade.reasonBefore || <span className="text-zinc-600">No thesis recorded.</span>}
              </div>
              <div className="text-xs text-zinc-500">
                Emotion: <span className="text-zinc-200 font-medium">{trade.emotionBefore || '—'}</span>
              </div>
            </div>
            <div className="flex flex-col justify-between gap-2 sm:border-l sm:border-white/[0.06] sm:pl-4">
              <div className="space-y-2">
                <div className="text-xs font-semibold text-zinc-400">Post-Trade Review</div>
                <div className="text-xs text-zinc-300 leading-relaxed">
                  {trade.lessonLearned || <span className="text-zinc-600">No post-trade lesson yet.</span>}
                </div>
              </div>
              <div className="flex items-center justify-between gap-3 pt-1">
                <div className="flex flex-wrap items-center gap-4 text-xs text-zinc-500">
                  <span>
                    Emotion: <span className="text-zinc-200 font-medium">{trade.emotionAfter || '—'}</span>
                  </span>
                  <span>
                    Grade: <span className="font-num text-[#F4F4F5] font-semibold">{trade.grade || '—'}</span>
                  </span>
                </div>
                <div className="flex items-center justify-end gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => onEdit(trade)}
                    title="Edit trade"
                    aria-label="Edit trade"
                    className="p-2 rounded-full bg-[#1E1E25] border border-white/[0.10] text-zinc-300 hover:text-white hover:bg-[#272730] transition-colors cursor-pointer"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveAction('DELETE')}
                    title="Delete trade"
                    aria-label="Delete trade"
                    className="p-2 rounded-full bg-[#1E1E25] border border-white/[0.10] text-zinc-300 hover:text-rose-400 hover:bg-[#272730] transition-colors cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            </div>
          </BentoEnter>
        </div>

        {/* Right Column (5 cols): Full-Height Chart Comparison */}
        <div className="lg:col-span-5 flex flex-col min-w-0">
          <BentoEnter
            delay={0.12}
            className="rounded-3xl bg-[#141419] border border-white/[0.09] p-4 flex-1 flex flex-col gap-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-semibold text-[#F4F4F5]">Chart Comparison</h2>
                <button
                  type="button"
                  onClick={() => setAiReviewOpen(true)}
                  title="AI Trade Review"
                  aria-label="AI Trade Review"
                  className="p-1.5 rounded-full bg-[#F4F4F5] text-[#09090B] hover:bg-white transition-colors cursor-pointer"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                </button>
              </div>
              <div className="flex items-center gap-2">
                {trade.chartLink && (
                  <a
                    href={trade.chartLink}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-[#1E1E25] border border-white/[0.12] text-[11px] font-medium text-zinc-300 hover:text-white hover:bg-[#272730] transition-colors"
                  >
                    Chart Link
                    <ExternalLink className="h-3 w-3" />
                  </a>
                )}
                <div className="inline-flex rounded-full bg-[#22222A] border border-white/[0.08] p-0.5">
                  {(['BEFORE', 'AFTER', 'SPLIT'] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setChartTab(m)}
                      className={`relative px-2.5 py-1 rounded-full text-[11px] font-medium transition-colors cursor-pointer ${
                        chartTab === m ? 'text-[#09090B]' : 'text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      {chartTab === m && (
                        <motion.div
                          layoutId="detail-chart-tab"
                          transition={obsidianSpring}
                          className="absolute inset-0 rounded-full bg-[#F4F4F5]"
                        />
                      )}
                      <span className="relative z-10">
                        {m === 'BEFORE' ? 'Before' : m === 'AFTER' ? 'After' : 'Split'}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {!hasCharts ? (
              <div className="flex-1 min-h-[260px] flex items-center justify-center rounded-2xl bg-[#0D0D11] border border-white/[0.06] p-6">
                <EmptyStateCandles
                  title="No Chart Screenshots Found"
                  subtitle={
                    <>
                      Click <span className="text-zinc-300">Edit</span> to upload Before &amp; After
                      charts.
                    </>
                  }
                />
              </div>
            ) : chartTab === 'SPLIT' && trade.screenshotPath && trade.afterScreenshotPath ? (
              <div className="flex-1 min-h-[260px] flex flex-col gap-2.5">
                <div className="relative flex-1 min-h-[220px] w-full rounded-2xl overflow-hidden bg-[#0D0D11] border border-white/[0.06] select-none">
                  <img
                    src={trade.screenshotPath}
                    alt="Before trade chart"
                    referrerPolicy="no-referrer"
                    className="absolute inset-0 w-full h-full object-contain"
                  />
                  <div
                    className="absolute inset-0 overflow-hidden"
                    style={{ clipPath: `inset(0 ${100 - splitPos}% 0 0)` }}
                  >
                    <img
                      src={trade.afterScreenshotPath}
                      alt="After trade chart"
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-contain"
                    />
                  </div>
                  <div
                    className="absolute top-0 bottom-0 w-0.5 bg-[#F4F4F5] pointer-events-none"
                    style={{ left: `${splitPos}%` }}
                  />
                  <span className="absolute top-3 left-3 px-2 py-0.5 rounded-md bg-black/70 text-[10px] font-semibold text-zinc-200">
                    After
                  </span>
                  <span className="absolute top-3 right-3 px-2 py-0.5 rounded-md bg-black/70 text-[10px] font-semibold text-zinc-200">
                    Before
                  </span>
                </div>
                <input
                  type="range"
                  min={5}
                  max={95}
                  value={splitPos}
                  onChange={(e) => setSplitPos(Number(e.target.value))}
                  className="w-full accent-[#F4F4F5] cursor-pointer shrink-0"
                  aria-label="Split chart comparison slider"
                />
              </div>
            ) : (
              <div className="flex-1 min-h-[260px] flex items-center justify-center rounded-2xl bg-[#0D0D11] border border-white/[0.06] overflow-hidden p-4">
                {chartTab === 'BEFORE' ? (
                  trade.screenshotPath ? (
                    <img
                      src={trade.screenshotPath}
                      alt="Before trade chart"
                      referrerPolicy="no-referrer"
                      className="w-full h-full max-h-[420px] object-contain"
                    />
                  ) : (
                    <EmptyStateCandles
                      compact
                      title="No Before Chart Found"
                      subtitle="Upload a Before screenshot in Edit."
                    />
                  )
                ) : chartTab === 'AFTER' ? (
                  trade.afterScreenshotPath ? (
                    <img
                      src={trade.afterScreenshotPath}
                      alt="After trade chart"
                      referrerPolicy="no-referrer"
                      className="w-full h-full max-h-[420px] object-contain"
                    />
                  ) : (
                    <EmptyStateCandles
                      compact
                      title="No After Chart Found"
                      subtitle="Upload an After screenshot in Edit."
                    />
                  )
                ) : (
                  <EmptyStateCandles
                    compact
                    title="Split View Unavailable"
                    subtitle="Upload both Before & After screenshots to compare."
                  />
                )}
              </div>
            )}
          </BentoEnter>
        </div>
      </div>

      {/* Action Modals */}
      {activeAction === 'MTM' && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
          <div className="w-full max-w-sm rounded-3xl bg-[#141417] border border-white/[0.08] p-6 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <h3 className="text-base font-semibold text-[#F4F4F5] truncate">Log MTM Snapshot</h3>
                <TradeNumberBadge number={trade.tradeNumber} size="sm" />
              </div>
              <button
                type="button"
                onClick={handleFetchMtmLive}
                disabled={fetchingPrice}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#1D1D22] text-[11px] font-medium text-[#F4F4F5] hover:bg-[#272730] cursor-pointer"
              >
                <RefreshCw className={`h-3 w-3 ${fetchingPrice ? 'animate-spin' : ''}`} />
                Live Price
              </button>
            </div>
            <div>
              <label className="block text-xs text-zinc-400 mb-1.5">Current Mark Price</label>
              <input
                type="number"
                step="any"
                value={mtmPrice}
                onChange={(e) => setMtmPrice(e.target.value)}
                className="obsidian-input font-num w-full px-3.5 py-2.5 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs text-zinc-400 mb-1.5">Note (optional)</label>
              <input
                type="text"
                value={mtmNote}
                onChange={(e) => setMtmNote(e.target.value)}
                placeholder="Price reaction at key level..."
                className="obsidian-input w-full px-3.5 py-2.5 text-sm"
              />
            </div>
            <div className="flex gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setActiveAction(null)}
                className="flex-1 py-2.5 rounded-2xl bg-[#1D1D22] text-xs font-medium text-zinc-300 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSaveMtm}
                className="flex-1 py-2.5 rounded-2xl bg-[#F4F4F5] text-[#09090B] text-xs font-semibold cursor-pointer"
              >
                Save MTM
              </button>
            </div>
          </div>
        </div>
      )}

      {liveSnackbar && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-20 md:bottom-6 left-1/2 -translate-x-1/2 z-[60] px-4 py-2.5 rounded-2xl bg-[#141417]/95 backdrop-blur-md border border-white/[0.12] shadow-2xl flex items-center gap-2 text-xs font-medium text-[#F4F4F5] whitespace-nowrap"
        >
          {liveSnackbar.ok ? (
            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
          ) : (
            <AlertCircle className="h-3.5 w-3.5 text-rose-400 shrink-0" />
          )}
          <span>{liveSnackbar.message}</span>
        </div>
      )}

      {activeAction === 'PARTIAL' && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
          <div className="w-full max-w-sm rounded-3xl bg-[#141417] border border-white/[0.08] p-6 space-y-4">
            <div className="flex items-center gap-2">
              <h3 className="text-base font-semibold text-[#F4F4F5]">Log Partial TP</h3>
              <TradeNumberBadge number={trade.tradeNumber} size="sm" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-zinc-400 mb-1.5">Label</label>
                <input
                  type="text"
                  value={partialLabel}
                  onChange={(e) => setPartialLabel(e.target.value)}
                  className="obsidian-input w-full px-3.5 py-2.5 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs text-zinc-400 mb-1.5">Close % (max {remainingPct}%)</label>
                <input
                  type="number"
                  step="1"
                  max={remainingPct}
                  value={partialPct}
                  onChange={(e) => setPartialPct(e.target.value)}
                  className="obsidian-input font-num w-full px-3.5 py-2.5 text-sm"
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-zinc-400 mb-1.5">Exit Price</label>
                <input
                  type="number"
                  step="any"
                  value={partialExitPrice}
                  onChange={(e) => setPartialExitPrice(e.target.value)}
                  className="obsidian-input font-num w-full px-3.5 py-2.5 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs text-zinc-400 mb-1.5">Fee ($)</label>
                <input
                  type="number"
                  step="any"
                  value={partialFee}
                  onChange={(e) => setPartialFee(e.target.value)}
                  className="obsidian-input font-num w-full px-3.5 py-2.5 text-sm"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs text-zinc-400 mb-1.5">Note</label>
              <input
                type="text"
                value={partialNote}
                onChange={(e) => setPartialNote(e.target.value)}
                placeholder="Scale-out note..."
                className="obsidian-input w-full px-3.5 py-2.5 text-sm"
              />
            </div>
            <div className="flex gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setActiveAction(null)}
                className="flex-1 py-2.5 rounded-2xl bg-[#1D1D22] text-xs font-medium text-zinc-300 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSavePartial}
                className="flex-1 py-2.5 rounded-2xl bg-[#F4F4F5] text-[#09090B] text-xs font-semibold cursor-pointer"
              >
                Save Partial
              </button>
            </div>
          </div>
        </div>
      )}

      {activeAction === 'CLOSE' && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
          <div className="w-full max-w-md rounded-3xl bg-[#141417] border border-white/[0.08] p-6 space-y-4">
            <div className="flex items-center gap-2">
              <h3 className="text-base font-semibold text-[#F4F4F5]">Quick Close Position</h3>
              <TradeNumberBadge number={trade.tradeNumber} size="sm" />
            </div>
            <div className="grid grid-cols-4 gap-1.5">
              {(['TP', 'SL', 'BEP', 'CLOSE'] as TradeStatus[]).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => {
                    setCloseStatus(st);
                    if (st === 'TP' && trade.takeProfitPrice) setCloseExitPrice(String(trade.takeProfitPrice));
                    if (st === 'SL' && trade.stopLossPrice) setCloseExitPrice(String(trade.stopLossPrice));
                    if (st === 'BEP') setCloseExitPrice(String(trade.entryPrice));
                  }}
                  className={`py-2 rounded-xl text-xs font-semibold cursor-pointer ${
                    closeStatus === st
                      ? st === 'TP'
                        ? 'bg-emerald-500/20 text-emerald-400'
                        : st === 'SL'
                        ? 'bg-rose-500/20 text-rose-400'
                        : 'bg-[#F4F4F5] text-[#09090B]'
                      : 'bg-[#1D1D22] text-zinc-400'
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>
            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="block text-xs text-zinc-400 mb-1.5">Exit Price</label>
                <input
                  type="number"
                  step="any"
                  value={closeExitPrice}
                  onChange={(e) => setCloseExitPrice(e.target.value)}
                  className="obsidian-input font-num w-full px-3 py-2.5 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs text-zinc-400 mb-1.5">Total Fee ($)</label>
                <input
                  type="number"
                  step="any"
                  value={closeFee}
                  onChange={(e) => setCloseFee(e.target.value)}
                  className="obsidian-input font-num w-full px-3 py-2.5 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs text-zinc-400 mb-1.5">Funding ($)</label>
                <input
                  type="number"
                  step="any"
                  value={closeFunding}
                  onChange={(e) => setCloseFunding(e.target.value)}
                  className="obsidian-input font-num w-full px-3 py-2.5 text-sm"
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-zinc-400 mb-1.5">Emotion After</label>
                <input
                  type="text"
                  value={closeEmotion}
                  onChange={(e) => setCloseEmotion(e.target.value)}
                  className="obsidian-input w-full px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="block text-xs text-zinc-400 mb-1.5">Grade</label>
                <select
                  value={closeGrade}
                  onChange={(e) => setCloseGrade(e.target.value)}
                  className="obsidian-input font-num w-full px-3 py-2 text-xs"
                >
                  {['A+', 'A', 'B', 'C', 'D', 'F'].map((g) => (
                    <option key={g} value={g} className="bg-[#141417]">
                      {g}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div>
              <label className="block text-xs text-zinc-400 mb-1.5">Lesson Learned</label>
              <textarea
                rows={2}
                value={closeLesson}
                onChange={(e) => setCloseLesson(e.target.value)}
                className="obsidian-input w-full px-3 py-2 text-xs resize-none"
              />
            </div>
            <div className="flex gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => setActiveAction(null)}
                className="flex-1 py-2.5 rounded-2xl bg-[#1D1D22] text-xs font-medium text-zinc-300 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmQuickClose}
                className="flex-1 py-2.5 rounded-2xl bg-[#F4F4F5] text-[#09090B] text-xs font-semibold cursor-pointer"
              >
                Confirm Close
              </button>
            </div>
          </div>
        </div>
      )}

      {activeAction === 'DELETE' && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
          <div className="w-full max-w-sm rounded-3xl bg-[#141417] border border-white/[0.08] p-6 space-y-4">
            <h3 className="text-base font-semibold text-[#F4F4F5] flex items-center gap-1.5">
              <span>Delete Trade</span>
              <TradeNumberBadge number={trade.tradeNumber} size="sm" />
              <span>?</span>
            </h3>
            <p className="text-xs text-zinc-400">
              This will permanently remove <PairLabel pair={trade.pair} /> along with its MTM snapshots and partial exit history.
            </p>
            <div className="flex gap-2.5">
              <button
                type="button"
                onClick={() => setActiveAction(null)}
                className="flex-1 py-2.5 rounded-2xl bg-[#1D1D22] text-xs font-medium text-zinc-300 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => onDelete(trade.id)}
                className="flex-1 py-2.5 rounded-2xl bg-rose-500 text-white text-xs font-semibold hover:bg-rose-600 cursor-pointer"
              >
                Delete
              </button>
            </div>
          </div>
        </div>
      )}

      <AiCoachModal
        isOpen={aiReviewOpen}
        title={
          <span className="inline-flex items-center gap-1.5 min-w-0 truncate">
            <span className="shrink-0">AI Trade Review ·</span>
            <TradeNumberBadge number={trade.tradeNumber} size="sm" />
            <span className="truncate">
              <PairLabel pair={trade.pair} />
            </span>
          </span>
        }
        subtitle={`${trade.marketType} ${trade.side} · ${trade.status}`}
        styleLabel={data.settings.aiCoachStyle || 'BALANCED'}
        attachedChartsCount={attachedChartsCount}
        onRunAnalysis={handleRunTradeReview}
        onClose={() => setAiReviewOpen(false)}
      />
    </div>
  );
}
