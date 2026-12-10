import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Check, ChevronLeft, ChevronRight, ImagePlus, X } from 'lucide-react';
import {
  JournalDataV9,
  MarketType,
  RuleCheckStatus,
  Trade,
  TradeSide,
  TradeStatus,
} from '../types/journal';
import {
  calculatePositionSizing,
  calculateTradePnlFromExit,
  estimateAutoFeeDollar,
  getAccountBalance,
  getRecommendedPairs,
  getRemainingPositionPercent,
  parseTags,
  serializeTags,
} from '../utils/calculations';
import { formatMoney, toDateTimeLocalInput } from '../utils/format';
import { formatRuleCheckLabel } from '../utils/i18n';
import { uid } from '../utils/storage';
import { obsidianSpring } from './MotionPrimitives';
import { ObsidianDatePicker } from './ObsidianDatePicker';
import { PairLabel } from './PairLabel';
import { TradeNumberBadge } from './TradeNumberBadge';

interface TradeFormModalProps {
  isOpen: boolean;
  marketType: MarketType;
  data: JournalDataV9;
  privacyMode: boolean;
  editingTrade?: Trade | null;
  presetRuleCheck?: RuleCheckStatus;
  onClose: () => void;
  onSave: (trade: Trade, isEdit: boolean, newTagNames: string[]) => void;
}

const GRADES = ['A+', 'A', 'B', 'C', 'D', 'F'];
const EMOTIONS_BEFORE = ['Calm', 'Focused', 'Confident', 'Patient', 'Anxious', 'Impatient', 'FOMO'];
const EMOTIONS_AFTER = ['Disciplined', 'Satisfied', 'Neutral', 'Relieved', 'Frustrated', 'Regret'];
const STEALTH_INPUT =
  'rounded-[14px] bg-[#111115] border border-white/[0.08] text-[#F4F4F5] placeholder:text-zinc-600 focus:outline-none focus:border-white/25 transition-colors';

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

export function TradeFormModal({
  isOpen,
  marketType,
  data,
  privacyMode,
  editingTrade,
  presetRuleCheck,
  onClose,
  onSave,
}: TradeFormModalProps) {
  const isEdit = Boolean(editingTrade);
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [stepDirection, setStepDirection] = useState<1 | -1>(1);

  const navigateStep = (next: 1 | 2 | 3, clearError = true) => {
    if (clearError) setErrorMsg('');
    if (next !== step) {
      setStepDirection(next > step ? 1 : -1);
      setStep(next);
    }
  };

  const defaultAccId = editingTrade?.accountId ?? data.accounts[0]?.id ?? 'acc_main';

  const recommendedPairs = useMemo(
    () => getRecommendedPairs(data.trades, marketType),
    [data.trades, marketType]
  );

  const [accountId, setAccountId] = useState(defaultAccId);
  const [pair, setPair] = useState(
    () =>
      editingTrade?.pair ??
      recommendedPairs[0] ??
      (marketType === 'FUTURE' ? 'BTCUSDT.P' : 'BTCUSDT')
  );
  const [side, setSide] = useState<TradeSide>(editingTrade?.side ?? 'LONG');
  const [leverage, setLeverage] = useState(
    String(editingTrade?.leverage ?? (marketType === 'SPOT' ? 1 : 20))
  );
  const [strategy, setStrategy] = useState(
    editingTrade?.strategy ?? data.strategies[0]?.name ?? ''
  );
  const [riskPercent, setRiskPercent] = useState(
    String(editingTrade?.riskPercent ?? data.settings.defaultRiskPercent)
  );
  const [entryPrice, setEntryPrice] = useState(
    editingTrade ? String(editingTrade.entryPrice) : ''
  );
  const [stopLossPrice, setStopLossPrice] = useState(
    editingTrade?.stopLossPrice ? String(editingTrade.stopLossPrice) : ''
  );
  const [takeProfitPrice, setTakeProfitPrice] = useState(
    editingTrade?.takeProfitPrice ? String(editingTrade.takeProfitPrice) : ''
  );
  const [openTimeStr, setOpenTimeStr] = useState(
    toDateTimeLocalInput(editingTrade?.openTimeMillis ?? Date.now())
  );

  // Step 2: Plan & Chart
  const [ruleCheck, setRuleCheck] = useState<RuleCheckStatus>(
    editingTrade?.ruleCheck ?? presetRuleCheck ?? 'NOT_CHECKED'
  );
  const [selectedTags, setSelectedTags] = useState<string[]>(
    editingTrade ? parseTags(editingTrade.tags) : []
  );
  const [reasonBefore, setReasonBefore] = useState(editingTrade?.reasonBefore ?? '');
  const [emotionBefore, setEmotionBefore] = useState(editingTrade?.emotionBefore ?? 'Calm');
  const [screenshotPath, setScreenshotPath] = useState(editingTrade?.screenshotPath ?? '');

  // Step 3: Outcome
  const [status, setStatus] = useState<TradeStatus>(editingTrade?.status ?? 'RUN');
  const [exitPrice, setExitPrice] = useState(
    editingTrade?.exitPrice ? String(editingTrade.exitPrice) : ''
  );
  const [feeDollar, setFeeDollar] = useState(String(editingTrade?.feeDollar ?? 0));
  const fundingDollar = String(editingTrade?.fundingDollar ?? 0);
  const [emotionAfter, setEmotionAfter] = useState(editingTrade?.emotionAfter ?? '');
  const [grade, setGrade] = useState(editingTrade?.grade ?? '');
  const [lessonLearned, setLessonLearned] = useState(editingTrade?.lessonLearned ?? '');
  const [afterScreenshotPath, setAfterScreenshotPath] = useState(
    editingTrade?.afterScreenshotPath ?? ''
  );
  const [errorMsg, setErrorMsg] = useState('');
  const [activeChartSlot, setActiveChartSlot] = useState<'BEFORE' | 'AFTER' | null>(null);
  const [dragOverSlot, setDragOverSlot] = useState<'BEFORE' | 'AFTER' | null>(null);
  const [pasteToast, setPasteToast] = useState<string | null>(null);
  const pasteToastTimerRef = useRef<number | null>(null);

  const selectedAccount = useMemo(
    () => data.accounts.find((a) => a.id === accountId) ?? data.accounts[0],
    [data.accounts, accountId]
  );

  const accountBalance = useMemo(() => {
    if (editingTrade) return editingTrade.accountBalanceAtEntry;
    if (!selectedAccount) return 10000;
    return getAccountBalance(selectedAccount, data.capitalTransactions, data.trades, data.partialExits);
  }, [editingTrade, selectedAccount, data]);

  const effectiveSide: TradeSide = marketType === 'SPOT' ? 'LONG' : side;
  const entryNum = Number(entryPrice) || 0;
  const slNum = stopLossPrice ? Number(stopLossPrice) : null;
  const tpNum = takeProfitPrice ? Number(takeProfitPrice) : null;
  const exitNum = exitPrice ? Number(exitPrice) : null;
  const riskNum = Number(riskPercent) || 0;
  const levNum = marketType === 'SPOT' ? 1 : Math.max(1, Number(leverage) || 1);

  const resolvedExitNum = useMemo(() => {
    if (status === 'RUN') return null;
    if (exitNum && exitNum > 0) return exitNum;
    if (status === 'TP' && tpNum && tpNum > 0) return tpNum;
    if (status === 'SL' && slNum && slNum > 0) return slNum;
    if (entryNum > 0) return entryNum;
    return null;
  }, [status, exitNum, tpNum, slNum, entryNum]);

  const sizing = useMemo(
    () =>
      calculatePositionSizing({
        accountBalance,
        riskPercent: riskNum,
        entryPrice: entryNum,
        stopLossPrice: slNum,
        takeProfitPrice: tpNum,
        side: effectiveSide,
        leverage: levNum,
      }),
    [accountBalance, riskNum, entryNum, slNum, tpNum, effectiveSide, levNum]
  );

  const tradePartials = useMemo(
    () =>
      editingTrade
        ? data.partialExits.filter((p) => p.tradeId === editingTrade.id)
        : [],
    [data.partialExits, editingTrade]
  );

  const remainingPct = useMemo(
    () =>
      editingTrade
        ? getRemainingPositionPercent(editingTrade.id, data.partialExits)
        : 100,
    [editingTrade, data.partialExits]
  );

  const priorRealizedPnl = useMemo(
    () => tradePartials.reduce((s, p) => s + p.realizedPnlDollar, 0),
    [tradePartials]
  );

  const computedOutcome = useMemo(() => {
    if (status === 'RUN' || !resolvedExitNum || entryNum <= 0) {
      return { pnlDollar: 0, pnlRMultiple: 0, pnlPercent: 0 };
    }
    return calculateTradePnlFromExit({
      accountBalanceAtEntry: accountBalance,
      riskPercent: riskNum,
      entryPrice: entryNum,
      stopLossPrice: slNum,
      exitPrice: resolvedExitNum,
      side: effectiveSide,
      leverage: levNum,
      feeDollar: Number(feeDollar) || 0,
      fundingDollar: Number(fundingDollar) || 0,
      remainingPercent: remainingPct,
      priorRealizedPnl,
    });
  }, [
    status,
    resolvedExitNum,
    entryNum,
    accountBalance,
    riskNum,
    slNum,
    effectiveSide,
    levNum,
    feeDollar,
    fundingDollar,
    remainingPct,
    priorRealizedPnl,
  ]);

  const showChartToast = useCallback((message: string) => {
    setPasteToast(message);
    if (pasteToastTimerRef.current) {
      window.clearTimeout(pasteToastTimerRef.current);
    }
    pasteToastTimerRef.current = window.setTimeout(() => {
      setPasteToast(null);
      pasteToastTimerRef.current = null;
    }, 2400);
  }, []);

  const applyChartFile = useCallback(
    async (file: File, slot: 'BEFORE' | 'AFTER', sourceVerb?: 'Pasted' | 'Dropped') => {
      try {
        const url = await compressImageToDataUrl(file);
        if (slot === 'BEFORE') {
          setScreenshotPath(url);
        } else {
          setAfterScreenshotPath(url);
        }
        if (sourceVerb) {
          showChartToast(`${sourceVerb} ${slot === 'BEFORE' ? 'Before' : 'After'} chart`);
        }
      } catch {
        // ignore invalid image
      }
    },
    [showChartToast]
  );

  useEffect(() => {
    return () => {
      if (pasteToastTimerRef.current) {
        window.clearTimeout(pasteToastTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  useEffect(() => {
    if (!isOpen || (step !== 2 && step !== 3)) return;

    const handlePaste = (e: ClipboardEvent) => {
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
        step === 3
          ? 'AFTER'
          : activeChartSlot ?? (screenshotPath ? 'AFTER' : 'BEFORE');

      void applyChartFile(imageFile, targetSlot, 'Pasted');
      if (step === 2 && targetSlot === 'BEFORE') {
        setActiveChartSlot(null);
      }
    };

    window.addEventListener('paste', handlePaste);
    return () => window.removeEventListener('paste', handlePaste);
  }, [isOpen, step, activeChartSlot, screenshotPath, applyChartFile]);

  if (!isOpen) return null;

  const toggleTag = (tagName: string) => {
    setSelectedTags((prev) =>
      prev.includes(tagName) ? prev.filter((t) => t !== tagName) : [...prev, tagName]
    );
  };

  const handleStatusChange = (nextStatus: TradeStatus) => {
    setStatus(nextStatus);
    if (nextStatus !== 'RUN') {
      if (nextStatus === 'TP') {
        if (tpNum && tpNum > 0) setExitPrice(String(tpNum));
        else if (!exitPrice && entryNum > 0) setExitPrice(String(entryNum));
      } else if (nextStatus === 'SL') {
        if (slNum && slNum > 0) setExitPrice(String(slNum));
        else if (!exitPrice && entryNum > 0) setExitPrice(String(entryNum));
      } else if (nextStatus === 'BEP') {
        if (entryNum > 0) setExitPrice(String(entryNum));
      } else if (nextStatus === 'CLOSE') {
        if (!exitPrice && entryNum > 0) setExitPrice(String(entryNum));
      }
      if (data.settings.autoFillFeeOnClose && (!Number(feeDollar) || Number(feeDollar) === 0)) {
        const feePct =
          nextStatus === 'TP' ? data.settings.defaultMakerFeePct : data.settings.defaultTakerFeePct;
        const est = estimateAutoFeeDollar({
          accountBalanceAtEntry: accountBalance,
          riskPercent: riskNum,
          entryPrice: entryNum,
          stopLossPrice: slNum,
          side: effectiveSide,
          leverage: levNum,
          feePct,
          roundTrip: true,
        });
        setFeeDollar(String(est));
      }
    }
  };

  const handleFileChange = async (
    e: React.ChangeEvent<HTMLInputElement>,
    slot: 'BEFORE' | 'AFTER'
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    await applyChartFile(file, slot);
    e.target.value = '';
  };

  const handleDropChart = (e: React.DragEvent, slot: 'BEFORE' | 'AFTER') => {
    e.preventDefault();
    e.stopPropagation();
    setDragOverSlot(null);
    setActiveChartSlot(slot);
    const file = e.dataTransfer?.files?.[0];
    if (file && file.type.startsWith('image/')) {
      void applyChartFile(file, slot, 'Dropped');
    }
  };

  const handleSubmit = () => {
    if (!pair.trim()) {
      setErrorMsg('Asset pair is required.');
      navigateStep(1, false);
      return;
    }
    if (!entryNum || entryNum <= 0) {
      setErrorMsg('Valid entry price is required.');
      navigateStep(1, false);
      return;
    }

    const nextTradeNumber = editingTrade
      ? editingTrade.tradeNumber
      : data.trades.reduce((max, t) => Math.max(max, t.tradeNumber), 0) + 1;

    const openMillis = new Date(openTimeStr).getTime() || Date.now();
    const closeMillis =
      status === 'RUN' ? null : (editingTrade?.closeTimeMillis ?? Date.now());

    const trade: Trade = {
      id: editingTrade?.id ?? uid('tr'),
      tradeNumber: nextTradeNumber,
      marketType,
      accountId,
      openTimeMillis: openMillis,
      closeTimeMillis: closeMillis,
      pair: pair.trim().toUpperCase(),
      side: effectiveSide,
      strategy,
      accountBalanceAtEntry: accountBalance,
      riskPercent: riskNum,
      entryPrice: entryNum,
      stopLossPrice: slNum,
      takeProfitPrice: tpNum,
      exitPrice: status === 'RUN' ? null : resolvedExitNum,
      feeDollar: Number(feeDollar) || 0,
      fundingDollar: Number(fundingDollar) || 0,
      isBreakevenMoved: editingTrade?.isBreakevenMoved ?? false,
      leverage: levNum,
      reasonBefore: reasonBefore.trim(),
      emotionBefore,
      ruleCheck,
      status,
      pnlDollar: status === 'RUN' ? 0 : computedOutcome.pnlDollar,
      pnlRMultiple: status === 'RUN' ? 0 : computedOutcome.pnlRMultiple,
      pnlPercent: status === 'RUN' ? 0 : computedOutcome.pnlPercent,
      emotionAfter,
      grade,
      lessonLearned: lessonLearned.trim(),
      screenshotPath,
      afterScreenshotPath,
      chartLink: editingTrade?.chartLink ?? '',
      isDummy: false,
      tags: serializeTags(selectedTags),
    };

    const existingTagNames = new Set(data.tradeTags.map((t) => t.name.toLowerCase()));
    const newTags = selectedTags.filter((tg) => !existingTagNames.has(tg.toLowerCase()));
    onSave(trade, isEdit, newTags);
  };

  const allAvailableTags = Array.from(
    new Set([...data.tradeTags.map((t) => t.name), ...selectedTags])
  );

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.16 }}
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-md p-3 sm:p-5"
      role="dialog"
      aria-modal="true"
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.96, y: 8 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.97, y: 6 }}
        transition={obsidianSpring}
        onClick={(e) => e.stopPropagation()}
        className="relative w-full max-w-[420px] max-h-[92vh] flex flex-col rounded-3xl bg-[#0B0B0E] border border-white/[0.08] shadow-[0_24px_80px_rgba(0,0,0,0.85)] overflow-hidden"
      >
        {/* Minimal Header */}
        <div className="flex items-center justify-between px-4 py-3.5 border-b border-white/[0.08]">
          <h2 className="text-lg sm:text-xl font-bold tracking-tight text-[#F4F4F5] flex items-center gap-2">
            {isEdit && editingTrade ? (
              <>
                <span>Edit Trade</span>
                <TradeNumberBadge number={editingTrade.tradeNumber} size="sm" />
              </>
            ) : (
              `Log ${marketType === 'FUTURE' ? 'Future' : 'Spot'} Trade`
            )}
          </h2>
        </div>

        {/* 3-Step Switcher */}
        <div className="grid grid-cols-3 gap-1.5 px-4 pt-3.5">
          {[
            { num: 1 as const, label: 'Setup & Risk' },
            { num: 2 as const, label: 'Plan & Chart' },
            { num: 3 as const, label: 'Outcome' },
          ].map((item) => (
            <button
              key={item.num}
              type="button"
              onClick={() => navigateStep(item.num)}
              className={`py-2 px-1.5 rounded-xl text-[11px] font-medium border transition-colors whitespace-nowrap truncate cursor-pointer ${
                step === item.num
                  ? 'bg-[#F4F4F5] text-[#09090B] border-transparent'
                  : 'bg-[#111115] border-white/[0.08] text-zinc-400 hover:text-zinc-200 hover:border-white/[0.14]'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto overflow-x-hidden obsidian-scroll px-4 py-4 space-y-3.5">
          {errorMsg && (
            <div className="rounded-2xl bg-rose-500/10 border border-rose-500/25 px-4 py-2.5 text-xs text-rose-400">
              {errorMsg}
            </div>
          )}

          <AnimatePresence mode="wait" initial={false} custom={stepDirection}>
            <motion.div
              key={`trade-form-step-${step}`}
              custom={stepDirection}
              variants={{
                enter: (dir: number) => ({ opacity: 0, x: dir * 16 }),
                center: { opacity: 1, x: 0 },
                exit: (dir: number) => ({ opacity: 0, x: dir * -16 }),
              }}
              initial="enter"
              animate="center"
              exit="exit"
              transition={{ duration: 0.16, ease: 'easeOut' }}
            >
          {step === 1 && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs text-zinc-400 mb-1.5">Account</label>
                  <select
                    value={accountId}
                    onChange={(e) => setAccountId(e.target.value)}
                    className={`${STEALTH_INPUT} w-full px-3.5 py-2.5 text-sm [color-scheme:dark]`}
                  >
                    {data.accounts.map((acc) => (
                      <option key={acc.id} value={acc.id} className="bg-[#0B0B0E]">
                        {acc.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs text-zinc-400 mb-1.5">Strategy</label>
                  <select
                    value={strategy}
                    onChange={(e) => setStrategy(e.target.value)}
                    className={`${STEALTH_INPUT} w-full px-3.5 py-2.5 text-sm [color-scheme:dark]`}
                  >
                    <option value="" className="bg-[#0B0B0E]">
                      Select Strategy
                    </option>
                    {data.strategies.map((s) => (
                      <option key={s.id} value={s.name} className="bg-[#0B0B0E]">
                        {s.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Pair + Side (Direction hidden for Spot trades) */}
              <div className="flex items-end gap-3">
                <div className="flex-1 min-w-0">
                  <label className="block text-xs text-zinc-400 mb-1.5">Asset Pair</label>
                  <input
                    type="text"
                    value={pair}
                    onChange={(e) => setPair(e.target.value.toUpperCase())}
                    placeholder={marketType === 'FUTURE' ? 'BTCUSDT.P' : 'BTCUSDT'}
                    className={`${STEALTH_INPUT} font-num w-full px-3.5 py-2.5 text-sm uppercase`}
                  />
                </div>
                {marketType === 'FUTURE' && (
                  <div>
                    <label className="block text-xs text-zinc-400 mb-1.5">Direction</label>
                    <div className="inline-flex rounded-xl bg-[#111115] border border-white/[0.08] p-1 h-[42px] items-center">
                      <button
                        type="button"
                        onClick={() => setSide('LONG')}
                        className={`px-3.5 h-full rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                          side === 'LONG' ? 'bg-emerald-500/20 text-emerald-400' : 'text-zinc-400 hover:text-zinc-200'
                        }`}
                      >
                        LONG
                      </button>
                      <button
                        type="button"
                        onClick={() => setSide('SHORT')}
                        className={`px-3.5 h-full rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                          side === 'SHORT' ? 'bg-rose-500/20 text-rose-400' : 'text-zinc-400 hover:text-zinc-200'
                        }`}
                      >
                        SHORT
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* 3 Dynamic Recommended Pair Chips */}
              <div className="grid grid-cols-3 gap-1.5">
                {recommendedPairs.map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => setPair(p)}
                    className={`px-2.5 py-1.5 rounded-lg font-num text-[11px] font-medium text-center truncate border transition-colors cursor-pointer ${
                      pair.trim().toUpperCase() === p
                        ? 'bg-[#F4F4F5] text-[#09090B] border-transparent'
                        : 'bg-[#111115] border-white/[0.08] text-zinc-400 hover:text-zinc-200 hover:border-white/[0.14]'
                    }`}
                  >
                    <PairLabel pair={p} />
                  </button>
                ))}
              </div>

              {/* Prices */}
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="block text-[11px] text-zinc-400 mb-1 truncate">Entry Price</label>
                  <input
                    type="number"
                    step="any"
                    value={entryPrice}
                    onChange={(e) => setEntryPrice(e.target.value)}
                    placeholder="0.00"
                    className={`${STEALTH_INPUT} font-num w-full px-2.5 py-2 text-xs`}
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-zinc-400 mb-1 truncate">Stop Loss</label>
                  <input
                    type="number"
                    step="any"
                    value={stopLossPrice}
                    onChange={(e) => setStopLossPrice(e.target.value)}
                    placeholder="0.00"
                    className={`${STEALTH_INPUT} font-num w-full px-2.5 py-2 text-xs`}
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-zinc-400 mb-1 truncate">Take Profit</label>
                  <input
                    type="number"
                    step="any"
                    value={takeProfitPrice}
                    onChange={(e) => setTakeProfitPrice(e.target.value)}
                    placeholder="0.00"
                    className={`${STEALTH_INPUT} font-num w-full px-2.5 py-2 text-xs`}
                  />
                </div>
              </div>

              <div className={marketType === 'FUTURE' ? 'grid grid-cols-2 gap-2.5' : 'space-y-3'}>
                <div>
                  <label className="block text-xs text-zinc-400 mb-1.5">Risk % (RPT)</label>
                  <input
                    type="number"
                    step="0.1"
                    value={riskPercent}
                    onChange={(e) => setRiskPercent(e.target.value)}
                    className={`${STEALTH_INPUT} font-num w-full px-3 py-2 text-sm`}
                  />
                </div>
                {marketType === 'FUTURE' && (
                  <div>
                    <label className="block text-xs text-zinc-400 mb-1.5">Leverage (x)</label>
                    <input
                      type="number"
                      step="1"
                      value={leverage}
                      onChange={(e) => setLeverage(e.target.value)}
                      className={`${STEALTH_INPUT} font-num w-full px-3 py-2 text-sm`}
                    />
                  </div>
                )}
              </div>

              <div>
                <label className="block text-xs text-zinc-400 mb-1.5">Open Time</label>
                <ObsidianDatePicker
                  includeTime
                  fullWidth
                  variant="modal"
                  value={openTimeStr}
                  onChange={setOpenTimeStr}
                  placeholder="Select open time"
                  ariaLabel="Open Time"
                  triggerClassName="rounded-[14px] px-3 py-2"
                />
              </div>

              {/* Live Risk Summary */}
              <div className="grid grid-cols-3 gap-2 rounded-2xl bg-[#09090B] border border-white/[0.08] p-3">
                <div>
                  <div className="text-[11px] text-zinc-500">Position Size</div>
                  <div className="font-num text-sm font-semibold text-[#F4F4F5] mt-0.5">
                    {formatMoney(sizing.positionSizeUsd, data.settings.displayCurrency, privacyMode, { compact: true })}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-zinc-500">Est. R:R</div>
                  <div className="font-num text-sm font-semibold text-emerald-400 mt-0.5">
                    {sizing.estRR ? `1 : ${sizing.estRR.toFixed(2)}` : '—'}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-zinc-500">Risk $</div>
                  <div className="font-num text-sm font-semibold text-amber-400 mt-0.5">
                    {formatMoney(sizing.riskDollar, data.settings.displayCurrency, privacyMode)}
                  </div>
                </div>
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-4">
              <div>
                <label className="block text-xs text-zinc-400 mb-1.5">Rule Check</label>
                <div className="grid grid-cols-3 gap-2">
                  {(['FULL', 'PARTIAL', 'NOT_CHECKED'] as RuleCheckStatus[]).map((rc) => {
                    const active = ruleCheck === rc;
                    const colorClass =
                      rc === 'FULL'
                        ? active
                          ? 'bg-emerald-500/20 text-emerald-400 border-emerald-500/40'
                          : 'bg-[#111115] text-zinc-400 border-white/[0.08] hover:text-zinc-200'
                        : rc === 'PARTIAL'
                        ? active
                          ? 'bg-amber-500/20 text-amber-400 border-amber-500/40'
                          : 'bg-[#111115] text-zinc-400 border-white/[0.08] hover:text-zinc-200'
                        : active
                        ? 'bg-rose-500/20 text-rose-400 border-rose-500/40'
                        : 'bg-[#111115] text-zinc-400 border-white/[0.08] hover:text-zinc-200';
                    return (
                      <button
                        key={rc}
                        type="button"
                        onClick={() => setRuleCheck(rc)}
                        className={`py-2.5 rounded-xl text-xs font-semibold border transition-colors cursor-pointer ${colorClass}`}
                      >
                        {formatRuleCheckLabel(rc)}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Custom Tags */}
              <div>
                <label className="block text-xs text-zinc-400 mb-1.5">Custom Tags</label>
                {allAvailableTags.length > 0 ? (
                  <div className="flex flex-wrap gap-1.5">
                    {allAvailableTags.map((tg) => {
                      const active = selectedTags.includes(tg);
                      return (
                        <button
                          key={tg}
                          type="button"
                          onClick={() => toggleTag(tg)}
                          className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-full text-xs font-medium border transition-colors cursor-pointer ${
                            active
                              ? 'bg-[#F4F4F5] text-[#09090B] border-transparent'
                              : 'bg-[#111115] border-white/[0.08] text-zinc-400 hover:text-zinc-200 hover:border-white/[0.14]'
                          }`}
                        >
                          {active && <Check className="h-3 w-3" />}
                          {tg}
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <p className="text-xs text-zinc-500">No tags available.</p>
                )}
              </div>

              <div>
                <label className="block text-xs text-zinc-400 mb-1.5">Emotion Before</label>
                <div className="flex flex-wrap gap-1.5">
                  {EMOTIONS_BEFORE.map((emo) => (
                    <button
                      key={emo}
                      type="button"
                      onClick={() => setEmotionBefore(emo)}
                      className={`px-3 py-1.5 rounded-xl text-xs font-medium border transition-colors cursor-pointer ${
                        emotionBefore === emo
                          ? 'bg-[#F4F4F5] text-[#09090B] border-transparent'
                          : 'bg-[#111115] border-white/[0.08] text-zinc-400 hover:text-zinc-200 hover:border-white/[0.14]'
                      }`}
                    >
                      {emo}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs text-zinc-400 mb-1.5">Entry Reason / Thesis</label>
                <textarea
                  rows={3}
                  value={reasonBefore}
                  onChange={(e) => setReasonBefore(e.target.value)}
                  placeholder="Confluence, HTF structure, entry trigger..."
                  className={`${STEALTH_INPUT} w-full px-3.5 py-2.5 text-sm resize-none`}
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                {(['BEFORE', 'AFTER'] as const).map((slot) => {
                  const isBefore = slot === 'BEFORE';
                  const imgSrc = isBefore ? screenshotPath : afterScreenshotPath;
                  const isDragOver = dragOverSlot === slot;
                  const isTargeted =
                    activeChartSlot === slot ||
                    (activeChartSlot === null &&
                      ((isBefore && !screenshotPath) || (!isBefore && Boolean(screenshotPath) && !afterScreenshotPath)));

                  return (
                    <div
                      key={slot}
                      tabIndex={0}
                      onClick={() => setActiveChartSlot(slot)}
                      onFocus={() => setActiveChartSlot(slot)}
                      onDragEnter={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        setDragOverSlot(slot);
                      }}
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
                      onDrop={(e) => handleDropChart(e, slot)}
                      className="space-y-1.5 outline-none"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <label className="block text-xs text-zinc-400">
                          {isBefore ? 'Before Chart Screenshot' : 'After Chart Screenshot'}
                        </label>
                        {isTargeted && (
                          <span className="font-num text-[10px] text-zinc-500">Ctrl+V ready</span>
                        )}
                      </div>

                      {imgSrc ? (
                        <div
                          className={`relative rounded-2xl overflow-hidden border transition-colors bg-[#09090B] ${
                            isDragOver
                              ? 'border-white/40 ring-1 ring-white/25'
                              : activeChartSlot === slot
                              ? 'border-white/25'
                              : 'border-white/[0.08]'
                          }`}
                        >
                          <img
                            src={imgSrc}
                            alt={isBefore ? 'Before entry chart' : 'After outcome chart'}
                            referrerPolicy="no-referrer"
                            className="w-full h-32 object-cover"
                          />
                          <div className="absolute top-2 right-2 flex items-center gap-1.5">
                            <label
                              onClick={(e) => e.stopPropagation()}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-full bg-black/75 text-[10px] font-medium text-zinc-200 hover:bg-black hover:text-white cursor-pointer"
                            >
                              <ImagePlus className="h-3 w-3" />
                              Replace
                              <input
                                type="file"
                                accept="image/*"
                                onChange={(e) => handleFileChange(e, slot)}
                                className="hidden"
                              />
                            </label>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                if (isBefore) setScreenshotPath('');
                                else setAfterScreenshotPath('');
                              }}
                              aria-label={isBefore ? 'Remove Before chart' : 'Remove After chart'}
                              className="p-1.5 rounded-full bg-black/75 text-white hover:bg-black cursor-pointer"
                            >
                              <X className="h-3 w-3" />
                            </button>
                          </div>
                        </div>
                      ) : (
                        <label
                          className={`flex flex-col items-center justify-center gap-1 min-h-[82px] px-3 py-3 rounded-[14px] border border-dashed text-center transition-colors cursor-pointer ${
                            isDragOver
                              ? 'bg-[#191922] border-white/40 text-white'
                              : activeChartSlot === slot
                              ? 'bg-[#14141A] border-white/25 text-zinc-200'
                              : 'bg-[#111115] border-white/[0.10] text-zinc-300 hover:bg-[#17171D] hover:border-white/[0.18]'
                          }`}
                        >
                          <div className="inline-flex items-center gap-1.5 text-xs font-medium">
                            <ImagePlus className="h-3.5 w-3.5 text-zinc-400" />
                            <span>{isBefore ? 'Upload Before Chart' : 'Upload After Chart'}</span>
                          </div>
                          <span className="text-[10px] text-zinc-500">
                            Click, drag, or press Ctrl+V to paste
                          </span>
                          <input
                            type="file"
                            accept="image/*"
                            onChange={(e) => handleFileChange(e, slot)}
                            className="hidden"
                          />
                        </label>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-4">
              <div>
                <label className="block text-xs text-zinc-400 mb-1.5">Trade Status</label>
                <div className="grid grid-cols-5 gap-1.5">
                  {(['RUN', 'TP', 'SL', 'BEP', 'CLOSE'] as TradeStatus[]).map((st) => {
                    const active = status === st;
                    return (
                      <button
                        key={st}
                        type="button"
                        onClick={() => handleStatusChange(st)}
                        className={`py-2.5 rounded-xl text-xs font-semibold border transition-colors cursor-pointer ${
                          active
                            ? st === 'TP'
                              ? 'bg-emerald-500/20 text-emerald-400 border-emerald-500/35'
                              : st === 'SL'
                              ? 'bg-rose-500/20 text-rose-400 border-rose-500/35'
                              : st === 'RUN'
                              ? 'bg-amber-500/20 text-amber-400 border-amber-500/35'
                              : 'bg-[#F4F4F5] text-[#09090B] border-transparent'
                            : 'bg-[#111115] border-white/[0.08] text-zinc-400 hover:text-zinc-200 hover:border-white/[0.14]'
                        }`}
                      >
                        {st}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label className="block text-xs text-zinc-400 mb-1.5">Execution Grade</label>
                <div className="flex flex-wrap gap-1.5">
                  {GRADES.map((g) => (
                    <button
                      key={g}
                      type="button"
                      onClick={() => setGrade(grade === g ? '' : g)}
                      className={`px-3.5 py-1.5 rounded-xl font-num text-xs font-semibold border transition-colors cursor-pointer ${
                        grade === g
                          ? 'bg-[#F4F4F5] text-[#09090B] border-transparent'
                          : 'bg-[#111115] border-white/[0.08] text-zinc-400 hover:text-zinc-200 hover:border-white/[0.14]'
                      }`}
                    >
                      {g}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs text-zinc-400 mb-1.5">Emotion After</label>
                <div className="flex flex-wrap gap-1.5">
                  {EMOTIONS_AFTER.map((emo) => (
                    <button
                      key={emo}
                      type="button"
                      onClick={() => setEmotionAfter(emotionAfter === emo ? '' : emo)}
                      className={`px-3 py-1.5 rounded-xl text-xs font-medium border transition-colors cursor-pointer ${
                        emotionAfter === emo
                          ? 'bg-[#F4F4F5] text-[#09090B] border-transparent'
                          : 'bg-[#111115] border-white/[0.08] text-zinc-400 hover:text-zinc-200 hover:border-white/[0.14]'
                      }`}
                    >
                      {emo}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs text-zinc-400 mb-1.5">Lesson Learned</label>
                <textarea
                  rows={2}
                  value={lessonLearned}
                  onChange={(e) => setLessonLearned(e.target.value)}
                  placeholder="Key takeaway for next execution..."
                  className={`${STEALTH_INPUT} w-full px-3.5 py-2.5 text-sm resize-none`}
                />
              </div>

              <div
                onDragEnter={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setDragOverSlot('AFTER');
                }}
                onDragOver={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setDragOverSlot('AFTER');
                }}
                onDragLeave={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                    setDragOverSlot((cur) => (cur === 'AFTER' ? null : cur));
                  }
                }}
                onDrop={(e) => handleDropChart(e, 'AFTER')}
              >
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <label className="block text-xs text-zinc-400">After Chart Screenshot</label>
                  <span className="font-num text-[10px] text-zinc-500">Ctrl+V ready</span>
                </div>
                <label
                  className={`flex flex-col items-center justify-center gap-1 min-h-[64px] px-3.5 py-2.5 rounded-[14px] border border-dashed text-center transition-colors cursor-pointer ${
                    dragOverSlot === 'AFTER'
                      ? 'bg-[#191922] border-white/40 text-white'
                      : 'bg-[#111115] border-white/[0.10] text-zinc-300 hover:bg-[#17171D] hover:border-white/[0.18]'
                  }`}
                >
                  <div className="inline-flex items-center gap-2 text-xs font-medium">
                    <ImagePlus className="h-3.5 w-3.5 text-zinc-400" />
                    <span>{afterScreenshotPath ? 'Replace After Image' : 'Upload After Chart'}</span>
                  </div>
                  <span className="text-[10px] text-zinc-500">
                    Click, drag, or press Ctrl+V to paste
                  </span>
                  <input
                    type="file"
                    accept="image/*"
                    onChange={(e) => handleFileChange(e, 'AFTER')}
                    className="hidden"
                  />
                </label>
                {afterScreenshotPath && (
                  <div className="relative mt-2.5 rounded-2xl overflow-hidden border border-white/[0.08] bg-[#09090B]">
                    <img
                      src={afterScreenshotPath}
                      alt="After outcome chart"
                      referrerPolicy="no-referrer"
                      className="w-full max-h-44 object-cover"
                    />
                    <button
                      type="button"
                      onClick={() => setAfterScreenshotPath('')}
                      aria-label="Remove After chart"
                      className="absolute top-2 right-2 p-1.5 rounded-full bg-black/70 text-white hover:bg-black cursor-pointer"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}
            </motion.div>
          </AnimatePresence>
        </div>

        {/* Footer Controls */}
        <div className="flex items-center justify-between gap-2.5 px-4 py-3.5 border-t border-white/[0.06]">
          <button
            type="button"
            onClick={() => (step > 1 ? navigateStep((step - 1) as 1 | 2 | 3) : onClose())}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-2xl bg-[#111115] border border-white/[0.07] text-xs font-medium text-zinc-300 hover:text-white hover:bg-[#17171D] transition-colors cursor-pointer"
          >
            <ChevronLeft className="h-3.5 w-3.5" />
            {step === 1 ? 'Cancel' : 'Back'}
          </button>

          <div className="flex items-center gap-2">
            {step < 3 && (
              <button
                type="button"
                onClick={() => navigateStep((step + 1) as 1 | 2 | 3)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-2xl bg-[#111115] border border-white/[0.07] text-xs font-semibold text-[#F4F4F5] hover:bg-[#17171D] transition-colors cursor-pointer"
              >
                Next
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            )}
            <button
              type="button"
              onClick={handleSubmit}
              className="tap-press px-4 py-2 rounded-2xl bg-[#F4F4F5] text-[#09090B] text-xs font-semibold hover:bg-white cursor-pointer"
            >
              {isEdit ? 'Save Changes' : 'Save Trade'}
            </button>
          </div>
        </div>
        {/* Subtle Paste / Drop Confirmation Toast */}
        <AnimatePresence>
          {pasteToast && (
            <motion.div
              key="chart-paste-toast"
              initial={{ opacity: 0, y: 8, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 6, scale: 0.96 }}
              transition={{ duration: 0.16, ease: 'easeOut' }}
              className="pointer-events-none absolute bottom-16 left-1/2 -translate-x-1/2 z-30 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#18181F]/95 border border-emerald-500/30 text-xs font-medium text-emerald-400 shadow-2xl backdrop-blur-md whitespace-nowrap"
            >
              <Check className="h-3.5 w-3.5 shrink-0" />
              <span>{pasteToast}</span>
            </motion.div>
          )}
        </AnimatePresence>
      </motion.div>
    </motion.div>
  );
}
