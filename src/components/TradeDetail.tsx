import { type UIEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Activity,
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  ImagePlus,
  Layers,
  Maximize2,
  Pencil,
  ShieldCheck,
  Sparkles,
  Trash2,
  X,
  ZoomIn,
  ZoomOut,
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
import { popOriginalSlForTrade, saveOriginalSlForTrade, uid } from '../utils/storage';
import { AiCoachModal } from './AiCoachModal';
import { EmptyStateCandles } from './EmptyStateCandles';
import { ManualMtmModal } from './ManualMtmModal';
import { BentoEnter, obsidianEase, obsidianSpring } from './MotionPrimitives';
import { ObsidianSelect } from './ObsidianSelect';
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

type ActionModal = null | 'PARTIAL' | 'CLOSE' | 'DELETE' | 'MANUAL_MTM';

function compressImageToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const maxW = 1100;
        const scale = img.width > maxW ? maxW / img.width : 1;
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        const ctx = canvas.getContext('2d');
        if (!ctx) return resolve(String(reader.result));
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/jpeg', 0.78));
      };
      img.onerror = () => resolve(String(reader.result));
      img.src = String(reader.result);
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

function formatCombinedGrade(raw?: string): string {
  const trimmed = raw?.trim();
  if (!trimmed) return '—';

  const upper = trimmed.toUpperCase();
  if (/^\d+(?:\.\d+)?\s*\/\s*[A-Z][+-]?$/.test(upper)) {
    return upper.replace(/\s*\/\s*/, ' / ');
  }

  const letterToNum: Record<string, number> = {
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
  if (letterToNum[upper] !== undefined) {
    return `${letterToNum[upper]} / ${upper}`;
  }

  const num = Number(trimmed);
  if (Number.isFinite(num) && num >= 1 && num <= 10) {
    const rounded = Math.round(num);
    const letter =
      rounded >= 10
        ? 'A+'
        : rounded >= 7
        ? 'A'
        : rounded >= 5
        ? 'B'
        : rounded >= 3
        ? 'C'
        : rounded >= 2
        ? 'D'
        : 'F';
    return `${num} / ${letter}`;
  }

  return trimmed;
}

function formatHoldDuration(startMillis: number, endMillis: number): string {
  const diffMin = Math.max(0, Math.floor((endMillis - startMillis) / 60000));
  const days = Math.floor(diffMin / 1440);
  const hours = Math.floor((diffMin % 1440) / 60);
  const mins = diffMin % 60;
  if (days > 0) return hours > 0 ? `${days}d ${hours}h` : `${days}d`;
  if (hours > 0) return mins > 0 ? `${hours}h ${mins}m` : `${hours}h`;
  return `${mins}m`;
}

function formatTradeTimeRange(
  openMillis: number,
  closeMillis: number | null | undefined,
  status: TradeStatus
): string {
  const openFormatted = formatDateTime(openMillis);
  if (status === 'RUN' || !closeMillis) {
    return `Opened ${openFormatted}`;
  }
  const openDate = new Date(openMillis);
  const closeDate = new Date(closeMillis);
  const sameDay =
    openDate.getFullYear() === closeDate.getFullYear() &&
    openDate.getMonth() === closeDate.getMonth() &&
    openDate.getDate() === closeDate.getDate();
  const closeFormatted = sameDay
    ? closeDate.toLocaleTimeString('en-US', {
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      })
    : formatDateTime(closeMillis);
  return `${openFormatted} → ${closeFormatted}`;
}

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
  const [splitPos, setSplitPos] = useState(50);
  const [hoveredMtmId, setHoveredMtmId] = useState<string | null>(null);
  const [lightboxChart, setLightboxChart] = useState<'BEFORE' | 'AFTER' | 'SPLIT' | null>(null);
  const [lightboxZoomed, setLightboxZoomed] = useState(false);
  const [panOrigin, setPanOrigin] = useState({ x: 50, y: 50 });
  const [mtmViewMode, setMtmViewMode] = useState<'chart' | 'history'>('chart');
  const [dragOverSlot, setDragOverSlot] = useState<'BEFORE' | 'AFTER' | null>(null);
  const [hoveredChartSlot, setHoveredChartSlot] = useState<'BEFORE' | 'AFTER' | null>(null);
  const [nowTick, setNowTick] = useState(() => Date.now());

  useEffect(() => {
    if (trade.status !== 'RUN') return;
    setNowTick(Date.now());
    const id = window.setInterval(() => setNowTick(Date.now()), 30_000);
    return () => window.clearInterval(id);
  }, [trade.status, trade.id]);

  const openLightbox = (mode: 'BEFORE' | 'AFTER' | 'SPLIT') => {
    setLightboxZoomed(false);
    setPanOrigin({ x: 50, y: 50 });
    setLightboxChart(mode);
  };

  const closeLightbox = useCallback(() => {
    setLightboxChart(null);
    setLightboxZoomed(false);
  }, []);

  useEffect(() => {
    setMtmViewMode('chart');
  }, [trade.id]);

  useEffect(() => {
    if (!lightboxChart) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        closeLightbox();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [lightboxChart, closeLightbox]);

  // MTM state
  const [fetchingPrice, setFetchingPrice] = useState(false);
  const [liveSnackbar, setLiveSnackbar] = useState<{ message: string; ok: boolean } | null>(null);
  const snackbarTimerRef = useRef<number | null>(null);
  const [isSnapScrolling, setIsSnapScrolling] = useState(false);
  const snapScrollTimerRef = useRef<number | null>(null);

  const showLiveSnackbar = useCallback((message: string, ok: boolean) => {
    setLiveSnackbar({ message, ok });
    if (snackbarTimerRef.current) {
      window.clearTimeout(snackbarTimerRef.current);
    }
    snackbarTimerRef.current = window.setTimeout(() => {
      setLiveSnackbar(null);
      snackbarTimerRef.current = null;
    }, 3500);
  }, []);

  const handleSnapScroll = useCallback((e: UIEvent<HTMLDivElement>) => {
    const el = e.currentTarget;
    if (snapScrollTimerRef.current !== null) {
      window.clearTimeout(snapScrollTimerRef.current);
      snapScrollTimerRef.current = null;
    }
    const atTop = el.scrollTop <= 1;
    const atBottom = el.scrollTop + el.clientHeight >= el.scrollHeight - 1;
    if (atTop || atBottom) {
      setIsSnapScrolling(false);
      return;
    }
    setIsSnapScrolling(true);
    snapScrollTimerRef.current = window.setTimeout(() => {
      setIsSnapScrolling(false);
      snapScrollTimerRef.current = null;
    }, 600);
  }, []);

  useEffect(() => {
    setIsSnapScrolling(false);
    if (snapScrollTimerRef.current !== null) {
      window.clearTimeout(snapScrollTimerRef.current);
      snapScrollTimerRef.current = null;
    }
  }, [mtmViewMode, trade.id]);

  useEffect(() => {
    return () => {
      if (snackbarTimerRef.current) {
        window.clearTimeout(snackbarTimerRef.current);
      }
      if (snapScrollTimerRef.current !== null) {
        window.clearTimeout(snapScrollTimerRef.current);
      }
    };
  }, []);

  const updateTradeChartSlot = useCallback(
    (slot: 'BEFORE' | 'AFTER', dataUrl: string, feedback?: string) => {
      onUpdateData((prev) => ({
        ...prev,
        trades: prev.trades.map((tr) =>
          tr.id === trade.id
            ? slot === 'BEFORE'
              ? { ...tr, screenshotPath: dataUrl }
              : { ...tr, afterScreenshotPath: dataUrl }
            : tr
        ),
      }));
      if (feedback) {
        showLiveSnackbar(feedback, true);
      }
    },
    [onUpdateData, trade.id, showLiveSnackbar]
  );

  const applyChartFile = useCallback(
    async (file: File, slot: 'BEFORE' | 'AFTER', verb: 'Uploaded' | 'Pasted' | 'Dropped') => {
      if (!file.type.startsWith('image/')) return;
      try {
        const url = await compressImageToDataUrl(file);
        updateTradeChartSlot(slot, url, `${verb} ${slot === 'BEFORE' ? 'Before' : 'After'} chart`);
      } catch {
        showLiveSnackbar('Could not read image file', false);
      }
    },
    [updateTradeChartSlot, showLiveSnackbar]
  );

  useEffect(() => {
    if (activeAction !== null || aiReviewOpen || lightboxChart !== null) return;

    const handlePaste = (e: ClipboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable)
      ) {
        return;
      }

      const clipboard = e.clipboardData;
      if (!clipboard) return;

      let imageFile: File | null = null;
      if (clipboard.items) {
        for (let i = 0; i < clipboard.items.length; i += 1) {
          const item = clipboard.items[i];
          if (item.type.startsWith('image/')) {
            imageFile = item.getAsFile();
            if (imageFile) break;
          }
        }
      }
      if (!imageFile && clipboard.files) {
        for (let i = 0; i < clipboard.files.length; i += 1) {
          const f = clipboard.files[i];
          if (f.type.startsWith('image/')) {
            imageFile = f;
            break;
          }
        }
      }

      if (!imageFile) return;

      e.preventDefault();
      const targetSlot: 'BEFORE' | 'AFTER' =
        hoveredChartSlot ?? (!trade.screenshotPath ? 'BEFORE' : !trade.afterScreenshotPath ? 'AFTER' : 'BEFORE');
      void applyChartFile(imageFile, targetSlot, 'Pasted');
    };

    window.addEventListener('paste', handlePaste);
    return () => window.removeEventListener('paste', handlePaste);
  }, [
    activeAction,
    aiReviewOpen,
    lightboxChart,
    hoveredChartSlot,
    trade.screenshotPath,
    trade.afterScreenshotPath,
    applyChartFile,
  ]);

  // Partial TP state
  const [partialLabel, setPartialLabel] = useState('TP1');
  const [partialPct, setPartialPct] = useState('25');
  const [partialExitPrice, setPartialExitPrice] = useState('');
  const [partialFee, setPartialFee] = useState('0');
  const [partialNote, setPartialNote] = useState('');

  // Quick Close state
  const QUICK_CLOSE_GRADES = ['A+', 'A', 'B', 'C', 'D', 'F'] as const;
  const QUICK_CLOSE_EMOTIONS = [
    'Disciplined',
    'Satisfied',
    'Neutral',
    'Relieved',
    'Frustrated',
    'Regret',
  ] as const;

  const normalizeQuickGrade = (raw?: string): string =>
    raw && QUICK_CLOSE_GRADES.includes(raw as (typeof QUICK_CLOSE_GRADES)[number]) ? raw : 'A';
  const normalizeQuickEmotion = (raw?: string): string =>
    raw && QUICK_CLOSE_EMOTIONS.includes(raw as (typeof QUICK_CLOSE_EMOTIONS)[number])
      ? raw
      : 'Disciplined';

  const [closeStatus, setCloseStatus] = useState<TradeStatus>('TP');
  const [closeExitPrice, setCloseExitPrice] = useState('');
  const [closeFee, setCloseFee] = useState('');
  const [closeNetPnl, setCloseNetPnl] = useState('');
  const [pnlManuallyEdited, setPnlManuallyEdited] = useState(false);
  const [closeGrade, setCloseGrade] = useState(() => normalizeQuickGrade(trade.grade));
  const [closeEmotion, setCloseEmotion] = useState(() =>
    normalizeQuickEmotion(trade.emotionAfter)
  );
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

  const quickCloseMetrics = useMemo(() => {
    if (activeAction !== 'CLOSE') {
      return { pnlDollar: 0, pnlRMultiple: 0, pnlPercent: 0, valid: false };
    }
    if (pnlManuallyEdited) {
      const manualPnl = Number(closeNetPnl);
      if (!Number.isFinite(manualPnl)) {
        return { pnlDollar: 0, pnlRMultiple: 0, pnlPercent: 0, valid: false };
      }
      const riskDollar = (trade.accountBalanceAtEntry * trade.riskPercent) / 100;
      const pnlRMultiple = riskDollar > 0 ? Number((manualPnl / riskDollar).toFixed(2)) : 0;
      const pnlPercent =
        trade.accountBalanceAtEntry > 0
          ? Number(((manualPnl / trade.accountBalanceAtEntry) * 100).toFixed(2))
          : 0;
      return {
        pnlDollar: Number(manualPnl.toFixed(2)),
        pnlRMultiple,
        pnlPercent,
        valid: true,
      };
    }

    const exit = Number(closeExitPrice);
    if (!Number.isFinite(exit) || exit <= 0) {
      return { pnlDollar: 0, pnlRMultiple: 0, pnlPercent: 0, valid: false };
    }
    const calc = calculateTradePnlFromExit({
      accountBalanceAtEntry: trade.accountBalanceAtEntry,
      riskPercent: trade.riskPercent,
      entryPrice: trade.entryPrice,
      stopLossPrice: trade.stopLossPrice,
      exitPrice: exit,
      side: trade.side,
      leverage: trade.leverage,
      feeDollar: Number(closeFee) || 0,
      fundingDollar: trade.fundingDollar || 0,
      remainingPercent: remainingPct,
      priorRealizedPnl: priorRealizedPartials,
    });
    return { ...calc, valid: true };
  }, [
    activeAction,
    pnlManuallyEdited,
    closeNetPnl,
    closeExitPrice,
    closeFee,
    trade,
    remainingPct,
    priorRealizedPartials,
  ]);

  const sizing = calculatePositionSizing({
    accountBalance: trade.accountBalanceAtEntry,
    riskPercent: trade.riskPercent,
    entryPrice: trade.entryPrice,
    stopLossPrice: trade.stopLossPrice,
    takeProfitPrice: trade.takeProfitPrice,
    side: trade.side,
    leverage: trade.leverage,
  });

  const computeAutoNetPnl = (exitVal: number, feeVal: number) => {
    if (!Number.isFinite(exitVal) || exitVal <= 0) return '';
    const calc = calculateTradePnlFromExit({
      accountBalanceAtEntry: trade.accountBalanceAtEntry,
      riskPercent: trade.riskPercent,
      entryPrice: trade.entryPrice,
      stopLossPrice: trade.stopLossPrice,
      exitPrice: exitVal,
      side: trade.side,
      leverage: trade.leverage,
      feeDollar: feeVal,
      fundingDollar: trade.fundingDollar || 0,
      remainingPercent: remainingPct,
      priorRealizedPnl: priorRealizedPartials,
    });
    return String(calc.pnlDollar);
  };

  const handleOpenQuickClose = () => {
    const initialStatus: TradeStatus = 'TP';
    setCloseStatus(initialStatus);
    const defaultExit =
      latestMtm?.markPrice ?? trade.takeProfitPrice ?? trade.entryPrice;
    setCloseExitPrice(String(defaultExit));

    let initialFeeNum = trade.feeDollar;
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
      initialFeeNum = Number((trade.feeDollar + est).toFixed(2));
    }
    setCloseFee(String(initialFeeNum));
    setPnlManuallyEdited(false);
    setCloseNetPnl(computeAutoNetPnl(defaultExit, initialFeeNum));
    setCloseGrade(normalizeQuickGrade(trade.grade));
    setCloseEmotion(normalizeQuickEmotion(trade.emotionAfter));
    setCloseLesson(trade.lessonLearned || '');
    setActiveAction('CLOSE');
  };

  useEffect(() => {
    if (!initialAction || trade.status !== 'RUN') return;
    if (initialAction === 'MTM') {
      void handleInstantMtmSync();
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

  const handleInstantMtmSync = async () => {
    if (fetchingPrice || trade.status !== 'RUN') return;
    setFetchingPrice(true);
    try {
      const res = await fetchLivePrice(trade.pair, trade.marketType);
      const calc = calculateTradePnlFromExit({
        accountBalanceAtEntry: trade.accountBalanceAtEntry,
        riskPercent: trade.riskPercent,
        entryPrice: trade.entryPrice,
        stopLossPrice: trade.stopLossPrice,
        exitPrice: res.price,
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
        markPrice: res.price,
        unrealizedPnlDollar: calc.pnlDollar,
        unrealizedPnlR: calc.pnlRMultiple,
        unrealizedPnlPercent: calc.pnlPercent,
        note: `Auto-sync via ${res.source}`,
        source: res.source,
      };
      onUpdateData((prev) => ({
        ...prev,
        mtmUpdates: [...prev.mtmUpdates, newMtm],
      }));
      const priceLabel = formatPrice(res.price).replace(/,/g, '');
      const pnlLabel = formatMoney(calc.pnlDollar, data.settings.displayCurrency, privacyMode, {
        signed: true,
      });
      const rLabel = formatR(calc.pnlRMultiple);
      showLiveSnackbar(`${trade.pair} sync @${priceLabel}-${pnlLabel}(${rLabel})`, true);
    } catch {
      setActiveAction('MANUAL_MTM');
    } finally {
      setFetchingPrice(false);
    }
  };

  const handleSaveManualMtm = (targetTrade: Trade, markPrice: number) => {
    const calc = calculateTradePnlFromExit({
      accountBalanceAtEntry: targetTrade.accountBalanceAtEntry,
      riskPercent: targetTrade.riskPercent,
      entryPrice: targetTrade.entryPrice,
      stopLossPrice: targetTrade.stopLossPrice,
      exitPrice: markPrice,
      side: targetTrade.side,
      leverage: targetTrade.leverage,
      feeDollar: 0,
      fundingDollar: 0,
      remainingPercent: remainingPct,
      priorRealizedPnl: 0,
    });
    const newMtm: MtmUpdate = {
      id: uid('mtm'),
      tradeId: targetTrade.id,
      timestampMillis: Date.now(),
      markPrice,
      unrealizedPnlDollar: calc.pnlDollar,
      unrealizedPnlR: calc.pnlRMultiple,
      unrealizedPnlPercent: calc.pnlPercent,
      note: 'Manual',
      source: 'Manual',
    };
    onUpdateData((prev) => ({
      ...prev,
      mtmUpdates: [...prev.mtmUpdates, newMtm],
    }));
    setActiveAction(null);
    const priceLabel = formatPrice(markPrice).replace(/,/g, '');
    const pnlLabel = formatMoney(calc.pnlDollar, data.settings.displayCurrency, privacyMode, {
      signed: true,
    });
    const rLabel = formatR(calc.pnlRMultiple);
    showLiveSnackbar(`${targetTrade.pair} sync @${priceLabel}-${pnlLabel}(${rLabel})`, true);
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
    if (trade.status !== 'RUN') return;
    if (!trade.isBreakevenMoved) {
      saveOriginalSlForTrade(trade.id, trade.stopLossPrice);
      onUpdateData((prev) => ({
        ...prev,
        trades: prev.trades.map((tr) =>
          tr.id === trade.id
            ? { ...tr, stopLossPrice: tr.entryPrice, isBreakevenMoved: true }
            : tr
        ),
      }));
      showLiveSnackbar(`SL moved to breakeven (${trade.pair})`, true);
    } else {
      const restoredSl = popOriginalSlForTrade(trade.id);
      onUpdateData((prev) => ({
        ...prev,
        trades: prev.trades.map((tr) =>
          tr.id === trade.id
            ? {
                ...tr,
                stopLossPrice:
                  restoredSl !== null && restoredSl > 0 ? restoredSl : tr.stopLossPrice,
                isBreakevenMoved: false,
              }
            : tr
        ),
      }));
      showLiveSnackbar(
        restoredSl !== null && restoredSl > 0
          ? `Original SL restored (${formatPrice(restoredSl)})`
          : `BEP reverted (${trade.pair})`,
        true
      );
    }
  };

  const handleConfirmQuickClose = () => {
    const exit = Number(closeExitPrice);
    if (!Number.isFinite(exit) || exit <= 0) return;
    const fee = Number(closeFee) || 0;
    const funding = trade.fundingDollar || 0;

    const calc = pnlManuallyEdited
      ? quickCloseMetrics
      : calculateTradePnlFromExit({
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

  // MTM SVG chart geometry (auto-scaled to snapshot min/max with 15% padding & smooth curve)
  const mtmChart = useMemo(() => {
    if (tradeMtms.length < 2) return null;
    const w = 520;
    const h = 140;
    const padX = 16;
    const padY = 16;
    const values = tradeMtms.map((m) => m.unrealizedPnlDollar);
    const rawMin = Math.min(...values);
    const rawMax = Math.max(...values);
    const rawSpan = rawMax - rawMin;
    const padAmount = rawSpan > 0 ? rawSpan * 0.15 : Math.max(Math.abs(rawMax) * 0.15, 1);
    const minPnl = rawMin - padAmount;
    const maxPnl = rawMax + padAmount;
    const range = Math.max(1e-6, maxPnl - minPnl);

    const points = tradeMtms.map((m, idx) => {
      const x = padX + (idx / (tradeMtms.length - 1)) * (w - padX * 2);
      const y = padY + ((maxPnl - m.unrealizedPnlDollar) / range) * (h - padY * 2);
      return { x, y, m };
    });

    const showZeroLine = 0 >= minPnl && 0 <= maxPnl;
    const zeroY = padY + ((maxPnl - 0) / range) * (h - padY * 2);

    const clampY = (y: number) => Math.max(padY * 0.35, Math.min(h - padY * 0.35, y));
    let pathD = `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`;
    for (let i = 0; i < points.length - 1; i += 1) {
      const p0 = points[i - 1] ?? points[i];
      const p1 = points[i];
      const p2 = points[i + 1];
      const p3 = points[i + 2] ?? p2;
      const cp1x = p1.x + (p2.x - p0.x) / 6;
      const cp1y = clampY(p1.y + (p2.y - p0.y) / 6);
      const cp2x = p2.x - (p3.x - p1.x) / 6;
      const cp2y = clampY(p2.y - (p3.y - p1.y) / 6);
      pathD += ` C ${cp1x.toFixed(1)} ${cp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${cp2y.toFixed(1)}, ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
    }

    const lastVal = values[values.length - 1];
    return { w, h, points, zeroY, showZeroLine, pathD, isPositive: lastVal >= 0 };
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

  const attachedChartsCount =
    (trade.screenshotPath?.startsWith('data:image/') ? 1 : 0) +
    (trade.afterScreenshotPath?.startsWith('data:image/') ? 1 : 0);

  const handleRunTradeReview = useCallback(
    () => reviewSingleTradeWithAiCoach(data, trade, tradePartials),
    [data, trade, tradePartials]
  );

  return (
    <div className="w-full max-w-[1040px] mx-auto space-y-4">
      {/* Mobile-Only Minimal Back Button (desktop navigates via Left Sidebar) */}
      <div className="md:hidden">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-[#16161B] border border-white/[0.08] text-xs font-medium text-zinc-300 hover:text-white hover:bg-white/[0.06] transition-colors cursor-pointer"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to {trade.marketType === 'FUTURE' ? 'Future' : 'Spot'}
        </button>
      </div>

      {/* Unified Hero Card + Integrated Action Strip */}
      <BentoEnter
        delay={0}
        className="w-full rounded-3xl bg-[#0F0F13] border border-white/[0.08] overflow-hidden"
      >
        {/* Top Row */}
        <div className="px-6 py-5 flex flex-wrap items-center justify-between gap-4">
          {/* Left Identity */}
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2.5 flex-wrap">
              <button
                type="button"
                onClick={onBack}
                title="Back"
                aria-label="Back"
                className="p-1.5 -ml-1.5 rounded-full text-zinc-400 hover:text-white hover:bg-white/[0.08] transition-colors cursor-pointer shrink-0"
              >
                <ArrowLeft className="h-4 w-4" />
              </button>
              <TradeNumberBadge number={trade.tradeNumber} size="sm" />
              <h1 className="text-2xl font-bold tracking-[-0.03em] text-[#F4F4F5] tabular-nums leading-tight">
                <PairLabel pair={trade.pair} />
              </h1>
              <span
                className={`tabular-nums px-2 py-0.5 rounded-full text-xs font-semibold ${
                  trade.side === 'LONG'
                    ? 'bg-emerald-500/15 text-emerald-400'
                    : 'bg-rose-500/15 text-rose-400'
                }`}
              >
                {trade.side}
                {trade.marketType === 'FUTURE' ? ` ${trade.leverage}x` : ''}
              </span>
              <span
                className={`tabular-nums px-2 py-0.5 rounded-full text-xs font-semibold ${
                  trade.status === 'TP'
                    ? 'bg-emerald-500/15 text-emerald-400'
                    : trade.status === 'SL'
                    ? 'bg-rose-500/15 text-rose-400'
                    : trade.status === 'RUN'
                    ? 'bg-amber-500/15 text-amber-400'
                    : 'bg-zinc-500/15 text-zinc-300'
                }`}
              >
                {trade.status}
              </span>
              {trade.isBreakevenMoved && (
                <span className="px-2 py-0.5 rounded-full text-xs font-medium bg-amber-500/15 text-amber-400">
                  SL@BEP
                </span>
              )}
            </div>

            {(() => {
              const tags = parseTags(trade.tags);
              const tagText = tags
                .map((tg) => (tg.startsWith('#') ? tg : `#${tg}`))
                .join(' ');
              return (
                <p className="mt-1.5 text-[13px] text-zinc-400 leading-snug flex flex-wrap items-center gap-x-2 gap-y-0.5">
                  <span>{account?.name ?? 'Main Account'}</span>
                  {trade.strategy && (
                    <>
                      <span className="text-zinc-600">·</span>
                      <span>{trade.strategy}</span>
                    </>
                  )}
                  {tagText && (
                    <>
                      <span className="text-zinc-600">·</span>
                      <span className="text-zinc-300">{tagText}</span>
                    </>
                  )}
                  <span className="text-zinc-600">·</span>
                  <span className="tabular-nums text-zinc-400">
                    {formatTradeTimeRange(trade.openTimeMillis, trade.closeTimeMillis, trade.status)}
                  </span>
                </p>
              );
            })()}
          </div>

          {/* Right Metrics & Dominant PnL */}
          <div className="flex flex-wrap items-center gap-5 shrink-0 ml-auto">
            {(() => {
              const endMillis =
                trade.status !== 'RUN' && trade.closeTimeMillis ? trade.closeTimeMillis : nowTick;
              const marginUsd =
                trade.marketType === 'FUTURE' && trade.leverage > 0
                  ? sizing.positionSizeUsd / trade.leverage
                  : sizing.positionSizeUsd;
              const realizedValue = trade.status === 'RUN' ? priorRealizedPartials : trade.pnlDollar;
              const realizedFormatted =
                realizedValue === 0 && !privacyMode
                  ? `+${formatMoney(0, data.settings.displayCurrency, false)}`
                  : formatMoney(realizedValue, data.settings.displayCurrency, privacyMode, {
                      signed: true,
                    });

              return (
                <div className="hidden md:flex items-center divide-x divide-white/[0.08]">
                  <div className="pr-5">
                    <div className="text-xs text-zinc-500">Hold Time</div>
                    <div className="text-[15px] font-semibold tabular-nums text-[#F4F4F5] mt-0.5">
                      {formatHoldDuration(trade.openTimeMillis, endMillis)}
                    </div>
                  </div>
                  <div className="px-5">
                    <div className="text-xs text-zinc-500">Margin</div>
                    <div className="text-[15px] font-semibold tabular-nums text-[#F4F4F5] mt-0.5">
                      {formatMoney(marginUsd, data.settings.displayCurrency, privacyMode)}
                    </div>
                  </div>
                  <div className="pl-5">
                    <div className="text-xs text-zinc-500">Realized</div>
                    <div
                      className={`text-[15px] font-semibold tabular-nums mt-0.5 ${
                        realizedValue > 0
                          ? 'text-emerald-400'
                          : realizedValue < 0
                          ? 'text-rose-400'
                          : 'text-[#F4F4F5]'
                      }`}
                    >
                      {realizedFormatted}
                    </div>
                  </div>
                </div>
              );
            })()}

            <div
              className={`px-4 py-2.5 rounded-2xl text-right ${
                displayedPnl >= 0 ? 'bg-emerald-500/[0.06]' : 'bg-rose-500/[0.06]'
              }`}
            >
              <div
                className={`text-3xl font-bold tracking-[-0.03em] tabular-nums leading-none ${
                  displayedPnl > 0
                    ? 'text-emerald-400'
                    : displayedPnl < 0
                    ? 'text-rose-400'
                    : 'text-[#F4F4F5]'
                }`}
              >
                {formatMoney(displayedPnl, data.settings.displayCurrency, privacyMode, {
                  signed: true,
                })}
              </div>
              <div className="tabular-nums text-[13px] text-zinc-400 mt-1">
                {formatR(displayedR)} ·{' '}
                {formatPercent(
                  trade.status === 'RUN' ? latestMtm?.unrealizedPnlPercent ?? 0 : trade.pnlPercent
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Integrated Bottom Command Bar */}
        <div className="px-5 py-2.5 border-t border-white/[0.07] bg-[#0B0B0E]/70 flex flex-wrap items-center justify-between gap-3">
          {(() => {
            const isClosed = trade.status !== 'RUN';
            const closedBtnCls = 'opacity-35 pointer-events-none select-none';
            return (
              <div className="inline-flex flex-wrap items-center gap-0.5 rounded-full bg-[#141418] border border-white/[0.08] p-1">
                <button
                  type="button"
                  onClick={() => void handleInstantMtmSync()}
                  disabled={isClosed || fetchingPrice}
                  className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium text-[#F4F4F5] hover:bg-white/[0.08] transition-colors whitespace-nowrap cursor-pointer ${
                    isClosed ? closedBtnCls : 'disabled:opacity-60'
                  }`}
                >
                  <Activity
                    className={`h-[13px] w-[13px] shrink-0 ${fetchingPrice ? 'animate-pulse' : ''}`}
                  />
                  MTM
                </button>
                <button
                  type="button"
                  disabled={isClosed || remainingPct <= 0}
                  onClick={handleOpenPartial}
                  className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium text-[#F4F4F5] hover:bg-white/[0.08] transition-colors whitespace-nowrap cursor-pointer ${
                    isClosed ? closedBtnCls : 'disabled:opacity-40'
                  }`}
                >
                  <Layers className="h-[13px] w-[13px] shrink-0" />
                  PARTIAL
                </button>
                <button
                  type="button"
                  onClick={handleMoveSlToBep}
                  disabled={isClosed}
                  title={trade.isBreakevenMoved ? 'Restore original SL' : 'Move SL to breakeven'}
                  className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                    trade.isBreakevenMoved
                      ? 'bg-amber-500/15 text-amber-300 ring-1 ring-amber-500/30 hover:bg-amber-500/20'
                      : 'text-amber-400 hover:bg-amber-500/10'
                  } ${isClosed ? closedBtnCls : ''}`}
                >
                  <ShieldCheck className="h-[13px] w-[13px] shrink-0" />
                  BEP
                </button>
                <button
                  type="button"
                  disabled={isClosed}
                  onClick={handleOpenQuickClose}
                  className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                    displayedPnl >= 0
                      ? 'text-emerald-400 hover:bg-emerald-500/10'
                      : 'text-rose-400 hover:bg-rose-500/10'
                  } ${isClosed ? closedBtnCls : ''}`}
                >
                  <CheckCircle2 className="h-[13px] w-[13px] shrink-0" />
                  CLOSE
                </button>
              </div>
            );
          })()}

          <div className="inline-flex items-center gap-0.5 rounded-full bg-[#141418] border border-white/[0.08] p-1 ml-auto">
            <button
              type="button"
              onClick={() => setAiReviewOpen(true)}
              title="AI Trade Review"
              aria-label="AI Trade Review"
              className="rounded-full p-2 text-zinc-200 hover:text-white hover:bg-white/[0.08] transition-colors cursor-pointer"
            >
              <Sparkles className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => onEdit(trade)}
              title="Edit trade"
              aria-label="Edit trade"
              className="rounded-full p-2 text-zinc-200 hover:text-white hover:bg-white/[0.08] transition-colors cursor-pointer"
            >
              <Pencil className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setActiveAction('DELETE')}
              title="Delete trade"
              aria-label="Delete trade"
              className="rounded-full p-2 text-rose-400 hover:text-rose-300 hover:bg-white/[0.08] transition-colors cursor-pointer"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </BentoEnter>

      {/* Main 7:5 Grid Below Hero */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
        {/* Left Data Dossier (7 cols) */}
        <BentoEnter
          delay={0.03}
          className="lg:col-span-7 rounded-3xl bg-[#0F0F13] border border-white/[0.08] divide-y divide-white/[0.07] flex flex-col min-w-0"
        >
          {/* Zone 1: Setup Metrics */}
          <div className="px-6 py-5">
            <h2 className="text-[13px] font-semibold text-zinc-200 mb-3.5">Setup Metrics</h2>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-x-4 gap-y-4">
              <div>
                <div className="text-xs text-zinc-500">Entry Price</div>
                <div className="text-[15px] font-semibold tabular-nums text-[#F4F4F5] mt-0.5">
                  {formatPrice(trade.entryPrice)}
                </div>
              </div>
              <div>
                <div className="text-xs text-zinc-500">Stop Loss</div>
                <div className="text-[15px] font-semibold tabular-nums text-rose-400 mt-0.5">
                  {formatPrice(trade.stopLossPrice)}
                </div>
              </div>
              <div>
                <div className="text-xs text-zinc-500">Take Profit</div>
                <div className="text-[15px] font-semibold tabular-nums text-emerald-400 mt-0.5">
                  {formatPrice(trade.takeProfitPrice)}
                </div>
              </div>
              <div>
                <div className="text-xs text-zinc-500">
                  {trade.status === 'RUN' ? 'Latest Mark' : 'Exit Price'}
                </div>
                <div className="text-[15px] font-semibold tabular-nums text-[#F4F4F5] mt-0.5">
                  {formatPrice(trade.status === 'RUN' ? latestMtm?.markPrice : trade.exitPrice)}
                </div>
              </div>
              <div>
                <div className="text-xs text-zinc-500">Risk ({trade.riskPercent}%)</div>
                <div className="text-[15px] font-semibold tabular-nums text-amber-400 mt-0.5">
                  {formatMoney(sizing.riskDollar, data.settings.displayCurrency, privacyMode)}
                </div>
              </div>
              <div>
                <div className="text-xs text-zinc-500">Position Size</div>
                <div className="text-[15px] font-semibold tabular-nums text-zinc-200 mt-0.5">
                  {formatMoney(sizing.positionSizeUsd, data.settings.displayCurrency, privacyMode, {
                    compact: true,
                  })}
                </div>
              </div>
              <div>
                <div className="text-xs text-zinc-500">Est. R:R</div>
                <div className="text-[15px] font-semibold tabular-nums text-zinc-200 mt-0.5">
                  {sizing.estRR ? `1 : ${sizing.estRR.toFixed(2)}` : '—'}
                </div>
              </div>
              <div>
                <div className="text-xs text-zinc-500">Fee / Funding</div>
                <div className="text-[15px] font-semibold tabular-nums text-zinc-300 mt-0.5">
                  {formatMoney(trade.feeDollar, data.settings.displayCurrency, privacyMode)} /{' '}
                  {formatMoney(trade.fundingDollar, data.settings.displayCurrency, privacyMode, {
                    signed: true,
                  })}
                </div>
              </div>
            </div>
          </div>

          {/* Zone 2: Mark-to-Market | Partial TP */}
          <div className="grid grid-cols-1 sm:grid-cols-12 divide-y sm:divide-y-0 sm:divide-x divide-white/[0.07]">
            {/* Left: Mark-to-Market */}
            <div className="sm:col-span-7 px-6 py-5 flex flex-col min-w-0">
              <div className="flex items-center justify-between gap-2 mb-3 shrink-0">
                <div className="flex items-center gap-2 min-w-0">
                  <h2 className="text-[13px] font-semibold text-zinc-200 truncate">
                    Mark-to-Market
                  </h2>
                  {mtmViewMode === 'chart' && hoveredMtm && (
                    <span className="tabular-nums text-xs truncate flex items-center gap-1">
                      <span className="text-zinc-400">{formatPrice(hoveredMtm.markPrice)}</span>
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
                  )}
                </div>

                <div
                  role="tablist"
                  aria-label="MTM display mode"
                  className="inline-flex items-center rounded-full bg-[#0B0B0E] border border-white/[0.08] p-0.5 text-xs shrink-0"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={mtmViewMode === 'chart'}
                    onClick={() => setMtmViewMode('chart')}
                    className={`px-2.5 py-0.5 rounded-full font-medium transition-colors cursor-pointer ${
                      mtmViewMode === 'chart'
                        ? 'bg-white/[0.12] text-white'
                        : 'text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    Chart
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={mtmViewMode === 'history'}
                    onClick={() => setMtmViewMode('history')}
                    className={`px-2.5 py-0.5 rounded-full font-medium transition-colors cursor-pointer ${
                      mtmViewMode === 'history'
                        ? 'bg-white/[0.12] text-white'
                        : 'text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    Snap
                  </button>
                </div>
              </div>

              <div className="h-[176px] w-full">
                {mtmViewMode === 'chart' ? (
                  mtmChart ? (
                    <div className="h-full w-full flex items-center justify-center py-1">
                      <svg
                        viewBox={`0 0 ${mtmChart.w} ${mtmChart.h}`}
                        className="w-full h-full overflow-visible"
                      >
                        {mtmChart.showZeroLine && (
                          <line
                            x1="12"
                            x2={mtmChart.w - 12}
                            y1={mtmChart.zeroY}
                            y2={mtmChart.zeroY}
                            stroke="rgba(255,255,255,0.12)"
                            strokeDasharray="3 3"
                          />
                        )}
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
                              stroke="#0F0F13"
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
                    <div className="h-full w-full flex items-center justify-center px-2">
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
                  )
                ) : tradeMtms.length === 0 ? (
                  <div className="h-full w-full flex items-center justify-center px-2">
                    <EmptyStateCandles
                      compact
                      title="No MTM Data Found"
                      subtitle="No MTM updates recorded yet."
                    />
                  </div>
                ) : (
                  <div
                    onScroll={handleSnapScroll}
                    className={`obsidian-scroll h-full w-full overflow-y-auto divide-y divide-white/[0.06] pr-1 ${
                      isSnapScrolling ? 'is-scrolling' : ''
                    }`}
                  >
                    {[...tradeMtms].reverse().map((m) => (
                      <div key={m.id} className="flex items-center justify-between py-2 text-xs gap-3">
                        <div className="min-w-0">
                          <div className="tabular-nums font-semibold text-[#F4F4F5] truncate">
                            Mark {formatPrice(m.markPrice)}
                          </div>
                          <div className="text-xs text-zinc-500 truncate mt-0.5">
                            {formatDateTime(m.timestampMillis)}
                            {m.note ? ` · ${m.note}` : ''}
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <div
                            className={`tabular-nums font-semibold ${
                              m.unrealizedPnlDollar >= 0 ? 'text-emerald-400' : 'text-rose-400'
                            }`}
                          >
                            {formatMoney(
                              m.unrealizedPnlDollar,
                              data.settings.displayCurrency,
                              privacyMode,
                              { signed: true }
                            )}
                          </div>
                          <div className="tabular-nums text-xs text-zinc-500">
                            {formatR(m.unrealizedPnlR)}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Right: Partial TP */}
            <div className="sm:col-span-5 px-6 py-5 flex flex-col justify-between min-w-0">
              <div className="flex items-center justify-between gap-2 mb-3 shrink-0">
                <h2 className="text-[13px] font-semibold text-zinc-200">Partial TP</h2>
                <span className="tabular-nums text-xs text-zinc-400">
                  {100 - remainingPct}%
                </span>
              </div>

              <div className="h-[176px] flex flex-col justify-between min-w-0">
                {tradePartials.length === 0 ? (
                  <div className="flex-1 flex items-center justify-center">
                    <EmptyStateCandles compact title="No Partial Exits Found" />
                  </div>
                ) : (
                  <>
                    <div className="flex-1 min-h-0 overflow-y-auto obsidian-scroll divide-y divide-white/[0.06] pr-1">
                      {tradePartials.map((pe) => (
                        <div key={pe.id} className="flex items-center justify-between py-2 text-xs gap-2.5">
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="font-semibold text-[#F4F4F5]">{pe.label}</span>
                              <span className="tabular-nums text-zinc-400">
                                {pe.closedPercent}% @ {formatPrice(pe.exitPrice)}
                              </span>
                            </div>
                            <div className="text-xs text-zinc-500 truncate mt-0.5">
                              {formatDateTime(pe.timestampMillis)}
                              {pe.note ? ` · ${pe.note}` : ''}
                            </div>
                          </div>
                          <div className="text-right shrink-0">
                            <div
                              className={`tabular-nums font-semibold ${
                                pe.realizedPnlDollar >= 0 ? 'text-emerald-400' : 'text-rose-400'
                              }`}
                            >
                              {formatMoney(pe.realizedPnlDollar, data.settings.displayCurrency, privacyMode, {
                                signed: true,
                              })}
                            </div>
                            <div className="tabular-nums text-xs text-zinc-500">
                              {formatR(pe.realizedPnlR)}
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>

                    <div className="pt-2.5 mt-2 border-t border-white/[0.06] flex items-center justify-between text-xs text-zinc-400 shrink-0">
                      <span>Remaining</span>
                      <span className="tabular-nums font-medium text-zinc-200">
                        {remainingPct}%
                      </span>
                    </div>
                  </>
                )}
              </div>
            </div>
          </div>

          {/* Zone 3: Before Execution | Post-Trade Review */}
          <div className="grid grid-cols-1 sm:grid-cols-2 divide-y sm:divide-y-0 sm:divide-x divide-white/[0.07] flex-1">
            {/* Before Execution */}
            <div className="px-6 py-5 space-y-3 min-w-0">
              <h2 className="text-[13px] font-semibold text-zinc-200">Before Execution</h2>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <div className="text-xs text-zinc-500">Rule</div>
                  <div
                    className={`text-sm font-medium mt-0.5 ${
                      trade.ruleCheck === 'FULL'
                        ? 'text-emerald-400'
                        : trade.ruleCheck === 'PARTIAL'
                        ? 'text-amber-400'
                        : 'text-rose-400'
                    }`}
                  >
                    {formatRuleCheckLabel(trade.ruleCheck)}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-zinc-500">Emotion</div>
                  <div className="text-sm font-medium text-[#F4F4F5] mt-0.5">
                    {trade.emotionBefore || '—'}
                  </div>
                </div>
              </div>
              <div>
                <div className="text-xs text-zinc-500">Thesis</div>
                <p className="text-[13px] text-zinc-300 leading-relaxed mt-1">
                  {trade.reasonBefore || (
                    <span className="text-zinc-600">No thesis recorded.</span>
                  )}
                </p>
              </div>
            </div>

            {/* Post-Trade Review */}
            <div className="px-6 py-5 space-y-3 min-w-0">
              <h2 className="text-[13px] font-semibold text-zinc-200">Post-Trade Review</h2>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <div className="text-xs text-zinc-500">Grade</div>
                  <div className="text-sm font-medium tabular-nums text-[#F4F4F5] mt-0.5">
                    {formatCombinedGrade(trade.grade)}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-zinc-500">Emotion After</div>
                  <div className="text-sm font-medium text-[#F4F4F5] mt-0.5">
                    {trade.emotionAfter || '—'}
                  </div>
                </div>
              </div>
              <div>
                <div className="text-xs text-zinc-500">Lesson</div>
                <p className="text-[13px] text-zinc-300 leading-relaxed mt-1">
                  {trade.lessonLearned || (
                    <span className="text-zinc-600">No post-trade lesson yet.</span>
                  )}
                </p>
              </div>
            </div>
          </div>
        </BentoEnter>

        {/* Right Chart Comparison (5 cols) */}
        <BentoEnter
          delay={0.06}
          className="lg:col-span-5 rounded-3xl bg-[#0F0F13] border border-white/[0.08] p-5 flex flex-col gap-4 h-full min-w-0"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 shrink-0">
            <h2 className="text-[13px] font-semibold text-zinc-200">Chart Comparison</h2>
            {trade.screenshotPath && trade.afterScreenshotPath && (
              <button
                type="button"
                onClick={() => openLightbox('SPLIT')}
                className="tap-press inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#16161B] border border-white/[0.08] text-xs font-medium text-zinc-300 hover:text-white hover:bg-white/[0.06] transition-colors cursor-pointer"
              >
                Split
              </button>
            )}
          </div>

          <div className="flex-1 min-h-0 flex flex-col gap-4">
            {(
              [
                {
                  slot: 'BEFORE' as const,
                  label: 'Before Chart',
                  imageUrl: trade.screenshotPath,
                  emptyTitle: 'Upload Before Chart',
                },
                {
                  slot: 'AFTER' as const,
                  label: 'After Chart',
                  imageUrl: trade.afterScreenshotPath,
                  emptyTitle: 'Upload After Chart',
                },
              ] as const
            ).map(({ slot, label, imageUrl, emptyTitle }) => {
              const isDragOver = dragOverSlot === slot;
              return (
                <div
                  key={slot}
                  onMouseEnter={() => setHoveredChartSlot(slot)}
                  onMouseLeave={() =>
                    setHoveredChartSlot((cur) => (cur === slot ? null : cur))
                  }
                  onDragOver={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setDragOverSlot(slot);
                  }}
                  onDragLeave={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                      setDragOverSlot((cur) => (cur === slot ? null : cur));
                    }
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setDragOverSlot(null);
                    const file = e.dataTransfer.files?.[0];
                    if (file) {
                      void applyChartFile(file, slot, 'Dropped');
                    }
                  }}
                  className="flex-1 min-h-0 flex flex-col gap-1.5"
                >
                  <div className="text-xs font-medium text-zinc-400 px-0.5 shrink-0">{label}</div>

                  {imageUrl ? (
                    <div
                      className={`group/chart relative flex-1 min-h-[210px] flex items-center justify-center rounded-2xl bg-[#0B0B0E] border transition-colors overflow-hidden p-2 ${
                        isDragOver
                          ? 'border-white/40 ring-1 ring-white/25'
                          : 'border-white/[0.07]'
                      }`}
                    >
                      <img
                        src={imageUrl}
                        alt={`${label} screenshot`}
                        referrerPolicy="no-referrer"
                        onClick={() => openLightbox(slot)}
                        className="w-full h-full max-h-[240px] lg:max-h-none lg:absolute lg:inset-2 lg:w-[calc(100%-1rem)] lg:h-[calc(100%-1rem)] object-contain cursor-zoom-in"
                      />

                      {/* Hover Controls: Replace, Remove, Expand */}
                      <div className="absolute top-2.5 right-2.5 flex items-center gap-1.5 opacity-0 group-hover/chart:opacity-100 focus-within:opacity-100 transition-opacity z-10">
                        <label
                          onClick={(e) => e.stopPropagation()}
                          title={`Replace ${label}`}
                          aria-label={`Replace ${label}`}
                          className="tap-press p-1.5 rounded-xl bg-black/75 border border-white/[0.12] text-zinc-300 hover:text-white hover:bg-black/90 backdrop-blur-sm transition-colors cursor-pointer"
                        >
                          <ImagePlus className="h-3.5 w-3.5" />
                          <input
                            type="file"
                            accept="image/*"
                            onChange={(e) => {
                              const file = e.target.files?.[0];
                              if (file) {
                                void applyChartFile(file, slot, 'Uploaded');
                              }
                              e.target.value = '';
                            }}
                            className="hidden"
                          />
                        </label>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            updateTradeChartSlot(slot, '', `Removed ${label}`);
                          }}
                          title={`Remove ${label}`}
                          aria-label={`Remove ${label}`}
                          className="tap-press p-1.5 rounded-xl bg-black/75 border border-white/[0.12] text-zinc-300 hover:text-rose-400 hover:bg-black/90 backdrop-blur-sm transition-colors cursor-pointer"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            openLightbox(slot);
                          }}
                          title="Expand chart fullscreen"
                          aria-label={`Expand ${label} fullscreen`}
                          className="tap-press p-1.5 rounded-xl bg-black/75 border border-white/[0.12] text-zinc-300 hover:text-white hover:bg-black/90 backdrop-blur-sm transition-colors cursor-pointer"
                        >
                          <Maximize2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  ) : (
                    <label
                      className={`flex-1 min-h-[210px] flex flex-col items-center justify-center gap-1.5 px-4 py-5 rounded-2xl bg-[#0B0B0E] border border-dashed text-center transition-colors cursor-pointer ${
                        isDragOver
                          ? 'border-white/40 text-white'
                          : 'border-white/[0.08] text-zinc-300 hover:bg-[#121216] hover:border-white/[0.16]'
                      }`}
                    >
                      <div className="inline-flex items-center gap-1.5 text-xs font-medium">
                        <ImagePlus className="h-3.5 w-3.5 text-zinc-400" />
                        <span>{emptyTitle}</span>
                      </div>
                      <input
                        type="file"
                        accept="image/*"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (file) {
                            void applyChartFile(file, slot, 'Uploaded');
                          }
                          e.target.value = '';
                        }}
                        className="hidden"
                      />
                    </label>
                  )}
                </div>
              );
            })}
          </div>
        </BentoEnter>
      </div>

      {/* Action Modals */}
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
        <div
          onClick={() => setActiveAction(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-md p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm bg-[#0B0B0E] border border-white/[0.08] rounded-3xl shadow-2xl shadow-black/80 p-6 space-y-4"
          >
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
                  className="w-full px-3.5 py-2.5 text-sm bg-[#121216] border border-white/[0.08] rounded-xl text-[#F4F4F5] placeholder:text-zinc-600 focus:outline-none focus:border-white/25 transition-colors"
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
                  className="font-num w-full px-3.5 py-2.5 text-sm bg-[#121216] border border-white/[0.08] rounded-xl text-[#F4F4F5] placeholder:text-zinc-600 focus:outline-none focus:border-white/25 transition-colors"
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
                  className="font-num w-full px-3.5 py-2.5 text-sm bg-[#121216] border border-white/[0.08] rounded-xl text-[#F4F4F5] placeholder:text-zinc-600 focus:outline-none focus:border-white/25 transition-colors"
                />
              </div>
              <div>
                <label className="block text-xs text-zinc-400 mb-1.5">Fee ($)</label>
                <input
                  type="number"
                  step="any"
                  value={partialFee}
                  onChange={(e) => setPartialFee(e.target.value)}
                  className="font-num w-full px-3.5 py-2.5 text-sm bg-[#121216] border border-white/[0.08] rounded-xl text-[#F4F4F5] placeholder:text-zinc-600 focus:outline-none focus:border-white/25 transition-colors"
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
                className="w-full px-3.5 py-2.5 text-sm bg-[#121216] border border-white/[0.08] rounded-xl text-[#F4F4F5] placeholder:text-zinc-600 focus:outline-none focus:border-white/25 transition-colors"
              />
            </div>
            <div className="flex gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setActiveAction(null)}
                className="flex-1 py-2.5 rounded-full bg-[#16161B] border border-white/[0.08] text-xs font-medium text-zinc-300 hover:text-white hover:bg-white/[0.06] transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSavePartial}
                className="flex-1 py-2.5 rounded-full bg-[#F4F4F5] hover:bg-white text-[#09090B] text-xs font-semibold transition-colors cursor-pointer"
              >
                Save Partial
              </button>
            </div>
          </div>
        </div>
      )}

      {activeAction === 'CLOSE' && (
        <div
          onClick={() => setActiveAction(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-label={`Quick Close ${trade.pair}`}
            className="w-full max-w-[440px] rounded-2xl bg-[#0B0B0E] border border-white/[0.08] p-5 space-y-4 shadow-2xl"
          >
            {/* Header */}
            <div className="flex items-start justify-between gap-3 pb-3.5 border-b border-white/[0.08]">
              <div className="flex items-start gap-2.5 min-w-0">
                <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <h3 className="text-base font-bold text-white leading-tight truncate">
                    Quick Close · {trade.pair}
                  </h3>
                  <div className="text-xs font-mono text-zinc-400 mt-0.5 truncate">
                    Entry {formatPrice(trade.entryPrice)} · Risk{' '}
                    {formatMoney(sizing.riskDollar, data.settings.displayCurrency, privacyMode)}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setActiveAction(null)}
                aria-label="Close Quick Close modal"
                className="p-1 rounded-lg text-zinc-400 hover:text-white hover:bg-white/[0.06] transition-colors cursor-pointer shrink-0"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Outcome Status Row */}
            <div>
              <div className="text-xs text-zinc-400 mb-2">Outcome Status</div>
              <div className="flex flex-wrap items-center gap-2">
                {(['TP', 'SL', 'BEP', 'CLOSE'] as TradeStatus[]).map((st) => {
                  const isActive = closeStatus === st;
                  return (
                    <button
                      key={st}
                      type="button"
                      onClick={() => {
                        setCloseStatus(st);
                        let nextExit = Number(closeExitPrice);
                        if (st === 'TP' && trade.takeProfitPrice) {
                          nextExit = trade.takeProfitPrice;
                          setCloseExitPrice(String(nextExit));
                        } else if (st === 'SL' && trade.stopLossPrice) {
                          nextExit = trade.stopLossPrice;
                          setCloseExitPrice(String(nextExit));
                        } else if (st === 'BEP') {
                          nextExit = trade.entryPrice;
                          setCloseExitPrice(String(nextExit));
                        }
                        setPnlManuallyEdited(false);
                        setCloseNetPnl(computeAutoNetPnl(nextExit, Number(closeFee) || 0));
                      }}
                      className={`rounded-lg px-3 py-1.5 text-xs font-semibold border transition-colors cursor-pointer ${
                        isActive
                          ? 'border-white bg-white/[0.08] text-white'
                          : 'border-white/[0.08] bg-[#141418] text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      {st}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 2x2 Inputs & Synced Metrics Grid */}
            <div className="space-y-2.5">
              {/* Row 1: Exit Price + Fee ($) */}
              <div className="grid grid-cols-12 gap-2.5">
                <div className="col-span-7">
                  <label className="block text-xs text-zinc-400 mb-1.5">Exit Price</label>
                  <input
                    type="number"
                    step="any"
                    value={closeExitPrice}
                    onChange={(e) => {
                      const val = e.target.value;
                      setCloseExitPrice(val);
                      setPnlManuallyEdited(false);
                      setCloseNetPnl(computeAutoNetPnl(Number(val), Number(closeFee) || 0));
                    }}
                    className="w-full h-[38px] bg-[#121216] border border-white/[0.08] rounded-xl px-3 font-mono text-sm text-white focus:outline-none focus:border-white/25 transition-colors"
                  />
                </div>
                <div className="col-span-5">
                  <label className="block text-xs text-zinc-400 mb-1.5">Fee ($)</label>
                  <input
                    type="number"
                    step="any"
                    value={closeFee}
                    onChange={(e) => {
                      const val = e.target.value;
                      setCloseFee(val);
                      setPnlManuallyEdited(false);
                      setCloseNetPnl(computeAutoNetPnl(Number(closeExitPrice), Number(val) || 0));
                    }}
                    className="w-full h-[38px] bg-[#121216] border border-white/[0.08] rounded-xl px-3 font-mono text-sm text-white focus:outline-none focus:border-white/25 transition-colors"
                  />
                </div>
              </div>

              {/* Row 2: Net PnL ($) + Synced Metrics */}
              <div className="grid grid-cols-12 gap-2.5">
                <div className="col-span-6">
                  <label className="block text-xs text-zinc-400 mb-1.5">Net PnL ($)</label>
                  <input
                    type="number"
                    step="any"
                    value={closeNetPnl}
                    onChange={(e) => {
                      setCloseNetPnl(e.target.value);
                      setPnlManuallyEdited(true);
                    }}
                    className="w-full h-[38px] bg-[#121216] border border-white/[0.08] rounded-xl px-3 font-mono text-sm text-white focus:outline-none focus:border-white/25 transition-colors"
                  />
                </div>
                <div className="col-span-6">
                  <div className="text-xs text-zinc-400 mb-1.5">Synced Metrics</div>
                  <div className="w-full h-[38px] bg-[#121216] border border-white/[0.08] rounded-xl px-3 flex items-center">
                    <span
                      className={`font-mono font-semibold text-sm truncate ${
                        quickCloseMetrics.pnlDollar >= 0 ? 'text-[#10B981]' : 'text-[#F43F5E]'
                      }`}
                    >
                      {quickCloseMetrics.valid
                        ? `${formatR(quickCloseMetrics.pnlRMultiple)} · ${formatPercent(
                            quickCloseMetrics.pnlPercent
                          )}`
                        : '— · —'}
                    </span>
                  </div>
                </div>
              </div>
            </div>

            {priorRealizedPartials !== 0 && (
              <div className="rounded-xl bg-[#121216] border border-white/[0.08] px-3 py-2 font-mono text-[11px] text-zinc-400">
                Booked Partials:{' '}
                <span className={priorRealizedPartials >= 0 ? 'text-[#10B981]' : 'text-[#F43F5E]'}>
                  {formatMoney(priorRealizedPartials, data.settings.displayCurrency, privacyMode, {
                    signed: true,
                  })}
                </span>{' '}
                · Remaining {remainingPct}%
              </div>
            )}

            {/* Execution Grade & Emotion After */}
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <div className="text-xs text-zinc-400 mb-1.5">Execution Grade</div>
                <ObsidianSelect
                  value={closeGrade}
                  onChange={setCloseGrade}
                  ariaLabel="Execution Grade"
                  fullWidth
                  triggerClassName="bg-[#121216] border-white/[0.08] h-[38px] text-sm font-mono text-white"
                  options={QUICK_CLOSE_GRADES.map((g) => ({ value: g, label: g }))}
                />
              </div>
              <div>
                <div className="text-xs text-zinc-400 mb-1.5">Emotion After</div>
                <ObsidianSelect
                  value={closeEmotion}
                  onChange={setCloseEmotion}
                  ariaLabel="Emotion After"
                  fullWidth
                  align="right"
                  triggerClassName="bg-[#121216] border-white/[0.08] h-[38px] text-sm text-white"
                  options={QUICK_CLOSE_EMOTIONS.map((em) => ({ value: em, label: em }))}
                />
              </div>
            </div>

            {/* Lesson Learned */}
            <div>
              <label className="block text-xs text-zinc-400 mb-1.5">Lesson Learned</label>
              <textarea
                rows={4}
                value={closeLesson}
                onChange={(e) => setCloseLesson(e.target.value)}
                placeholder="Key takeaway for next execution..."
                className="w-full min-h-[104px] bg-[#121216] border border-white/[0.08] rounded-xl px-3 py-2 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-white/25 transition-colors resize-none"
              />
            </div>

            {/* Footer Buttons */}
            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setActiveAction(null)}
                className="w-fit px-4 h-9 rounded-xl bg-[#141418] border border-white/[0.12] text-xs font-medium text-zinc-200 hover:bg-[#1C1C22] transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmQuickClose}
                className="w-fit px-4 h-9 rounded-xl bg-white text-[#09090B] text-xs font-semibold hover:bg-zinc-200 transition-colors cursor-pointer"
              >
                Confirm
              </button>
            </div>
          </div>
        </div>
      )}

      {activeAction === 'DELETE' && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Delete #${trade.tradeNumber} ${trade.pair}`}
          onClick={() => setActiveAction(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-2xl bg-[#0B0B0E] border border-white/[0.08] p-5 space-y-4 shadow-2xl"
          >
            <div className="space-y-1.5">
              <h3 className="text-base font-semibold text-[#F4F4F5]">
                Delete #{trade.tradeNumber} <PairLabel pair={trade.pair} />?
              </h3>
              <p className="text-xs text-zinc-400 leading-relaxed">
                This action cannot be undone. All MTM snapshots and partial exit records for this trade will be permanently removed.
              </p>
            </div>
            <div className="flex items-center gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => setActiveAction(null)}
                className="flex-1 h-9 rounded-xl bg-[#141418] border border-white/[0.10] text-xs font-medium text-zinc-300 hover:bg-[#1C1C22] hover:text-white transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  setActiveAction(null);
                  onDelete(trade.id);
                }}
                className="flex-1 h-9 rounded-xl bg-rose-500 hover:bg-rose-600 text-xs font-semibold text-white transition-colors cursor-pointer"
              >
                Delete
              </button>
            </div>
          </div>
        </div>
      )}

      <ManualMtmModal
        trade={activeAction === 'MANUAL_MTM' ? trade : null}
        partialExits={data.partialExits}
        displayCurrency={data.settings.displayCurrency}
        privacyMode={privacyMode}
        onCancel={() => setActiveAction(null)}
        onSave={handleSaveManualMtm}
      />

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

      {/* Fullscreen Chart Zoom Lightbox */}
      <AnimatePresence>
        {lightboxChart && (
          <motion.div
            key="chart-zoom-lightbox"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18, ease: 'easeOut' }}
            onClick={closeLightbox}
            role="dialog"
            aria-modal="true"
            aria-label="Fullscreen chart viewer"
            className="fixed inset-0 z-[90] flex items-center justify-center bg-black/90 backdrop-blur-md p-4 select-none"
          >
            {/* Floating Before | After | Split switcher when both charts exist */}
            {trade.screenshotPath && trade.afterScreenshotPath && (
              <div
                onClick={(e) => e.stopPropagation()}
                className="fixed top-4 left-1/2 -translate-x-1/2 z-10 inline-flex rounded-full bg-[#141419]/95 border border-white/[0.12] p-0.5 shadow-2xl backdrop-blur-md"
              >
                {(['BEFORE', 'AFTER', 'SPLIT'] as const).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => {
                      setLightboxChart(mode);
                      setLightboxZoomed(false);
                      setPanOrigin({ x: 50, y: 50 });
                    }}
                    className={`px-3.5 py-1 rounded-full text-xs font-semibold transition-colors cursor-pointer ${
                      lightboxChart === mode
                        ? 'bg-[#F4F4F5] text-[#09090B]'
                        : 'text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    {mode === 'BEFORE' ? 'Before' : mode === 'AFTER' ? 'After' : 'Split'}
                  </button>
                ))}
              </div>
            )}

            {/* Top-Right Zoom Toggle (Before/After) + Close Controls */}
            <div
              onClick={(e) => e.stopPropagation()}
              className="fixed top-4 right-4 z-10 flex items-center gap-2"
            >
              {lightboxChart !== 'SPLIT' && (
                <button
                  type="button"
                  onClick={() => {
                    setLightboxZoomed((z) => {
                      if (z) setPanOrigin({ x: 50, y: 50 });
                      return !z;
                    });
                  }}
                  title={lightboxZoomed ? 'Zoom out (1x)' : 'Zoom in (1.75x)'}
                  aria-label={lightboxZoomed ? 'Zoom out' : 'Zoom in'}
                  className="tap-press inline-flex items-center gap-1.5 px-3 py-2 rounded-full bg-[#141419]/95 border border-white/[0.12] font-num text-xs font-medium text-zinc-200 hover:text-white hover:bg-[#1E1E26] transition-colors cursor-pointer"
                >
                  {lightboxZoomed ? (
                    <ZoomOut className="h-3.5 w-3.5" />
                  ) : (
                    <ZoomIn className="h-3.5 w-3.5" />
                  )}
                  <span>{lightboxZoomed ? '1.75x' : '1x'}</span>
                </button>
              )}
              <button
                type="button"
                onClick={closeLightbox}
                title="Close (Esc)"
                aria-label="Close fullscreen chart"
                className="tap-press p-2 rounded-full bg-[#141419]/95 border border-white/[0.12] text-zinc-300 hover:text-white hover:bg-[#1E1E26] transition-colors cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {lightboxChart === 'SPLIT' && trade.screenshotPath && trade.afterScreenshotPath ? (
              /* Fullscreen Split Comparison */
              <motion.div
                key="lightbox-split-view"
                initial={{ opacity: 0, scale: 0.96 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.96 }}
                transition={{ duration: 0.2, ease: obsidianEase }}
                onClick={(e) => e.stopPropagation()}
                className="max-w-[92vw] w-full flex flex-col gap-3 pt-8"
              >
                <div className="relative w-full h-[80vh] rounded-2xl overflow-hidden bg-[#09090B] border border-white/[0.10] shadow-2xl select-none">
                  <img
                    src={trade.screenshotPath}
                    alt="Before trade chart fullscreen"
                    referrerPolicy="no-referrer"
                    draggable={false}
                    className="absolute inset-0 w-full h-full object-contain"
                  />
                  <div
                    className="absolute inset-0 overflow-hidden"
                    style={{ clipPath: `inset(0 ${100 - splitPos}% 0 0)` }}
                  >
                    <img
                      src={trade.afterScreenshotPath}
                      alt="After trade chart fullscreen"
                      referrerPolicy="no-referrer"
                      draggable={false}
                      className="w-full h-full object-contain"
                    />
                  </div>
                  <div
                    className="absolute top-0 bottom-0 w-0.5 bg-[#F4F4F5] pointer-events-none"
                    style={{ left: `${splitPos}%` }}
                  />
                  <span className="absolute top-3.5 left-3.5 px-2.5 py-0.5 rounded-md bg-black/75 border border-white/[0.08] text-[11px] font-semibold text-zinc-200">
                    After
                  </span>
                  <span className="absolute top-3.5 right-3.5 px-2.5 py-0.5 rounded-md bg-black/75 border border-white/[0.08] text-[11px] font-semibold text-zinc-200">
                    Before
                  </span>
                </div>
                <div className="flex flex-col items-center gap-2 px-1">
                  <input
                    type="range"
                    min={5}
                    max={95}
                    value={splitPos}
                    onChange={(e) => setSplitPos(Number(e.target.value))}
                    className="w-full accent-[#F4F4F5] cursor-pointer"
                    aria-label="Fullscreen split chart comparison slider"
                  />
                  <div className="pointer-events-none px-3 py-1 rounded-full bg-[#141419]/85 border border-white/[0.08] text-[11px] text-zinc-400 backdrop-blur-md">
                    Drag slider to compare · Esc to close
                  </div>
                </div>
              </motion.div>
            ) : (
              <>
                {/* Centered Zoomable Chart Container */}
                <motion.div
                  key="lightbox-single-view"
                  initial={{ opacity: 0, scale: 0.96 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.96 }}
                  transition={{ duration: 0.2, ease: obsidianEase }}
                  onClick={(e) => e.stopPropagation()}
                  className="relative max-w-[94vw] max-h-[88vh] overflow-auto obsidian-scroll rounded-2xl border border-white/[0.10] bg-[#09090B] shadow-2xl"
                  onMouseMove={(e) => {
                    if (!lightboxZoomed) return;
                    const rect = e.currentTarget.getBoundingClientRect();
                    const x = Math.max(0, Math.min(100, ((e.clientX - rect.left) / rect.width) * 100));
                    const y = Math.max(0, Math.min(100, ((e.clientY - rect.top) / rect.height) * 100));
                    setPanOrigin({ x, y });
                  }}
                >
                  <img
                    src={lightboxChart === 'BEFORE' ? trade.screenshotPath : trade.afterScreenshotPath}
                    alt={lightboxChart === 'BEFORE' ? 'Before trade chart fullscreen' : 'After trade chart fullscreen'}
                    referrerPolicy="no-referrer"
                    draggable={false}
                    onClick={(e) => {
                      e.stopPropagation();
                      if (!lightboxZoomed) {
                        const rect = e.currentTarget.getBoundingClientRect();
                        const x = Math.max(0, Math.min(100, ((e.clientX - rect.left) / rect.width) * 100));
                        const y = Math.max(0, Math.min(100, ((e.clientY - rect.top) / rect.height) * 100));
                        setPanOrigin({ x, y });
                        setLightboxZoomed(true);
                      } else {
                        setLightboxZoomed(false);
                        setPanOrigin({ x: 50, y: 50 });
                      }
                    }}
                    style={{
                      transformOrigin: `${panOrigin.x}% ${panOrigin.y}%`,
                      transform: lightboxZoomed ? 'scale(1.75)' : 'scale(1)',
                      transition: 'transform 200ms cubic-bezier(0.22, 1, 0.36, 1)',
                    }}
                    className={`block max-w-[94vw] max-h-[88vh] object-contain ${
                      lightboxZoomed ? 'cursor-zoom-out' : 'cursor-zoom-in'
                    }`}
                  />
                </motion.div>

                <div className="pointer-events-none fixed bottom-4 left-1/2 -translate-x-1/2 px-3 py-1 rounded-full bg-[#141419]/85 border border-white/[0.08] text-[11px] text-zinc-400 backdrop-blur-md">
                  {lightboxZoomed
                    ? 'Move cursor to pan · Click to reset · Esc to close'
                    : 'Click chart to zoom 1.75x · Esc to close'}
                </div>
              </>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
