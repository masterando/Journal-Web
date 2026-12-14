import { useEffect, useMemo, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { Check, Zap } from 'lucide-react';
import { JournalDataV9, RuleCheckStatus, Trade, TradeSide } from '../types/journal';
import {
  calculatePositionSizing,
  getAccountBalance,
  getMainAccount,
  getRecommendedPairs,
} from '../utils/calculations';
import { formatMoney } from '../utils/format';
import { t } from '../utils/i18n';
import { uid } from '../utils/storage';
import { PairLabel } from './PairLabel';

interface ScalpTradeViewProps {
  data: JournalDataV9;
  privacyMode: boolean;
  onBack: () => void;
  onLogScalpTrade: (trade: Trade) => void;
}

const MODAL_EASE = [0.22, 1, 0.36, 1] as const;

export function ScalpTradeView({
  data,
  privacyMode,
  onBack,
  onLogScalpTrade,
}: ScalpTradeViewProps) {
  const prefersReducedMotion = useReducedMotion();
  const lang = data.settings.appLanguage;
  const mainAccount = useMemo(() => getMainAccount(data.accounts), [data.accounts]);
  const mainBalance = useMemo(() => {
    if (!mainAccount) return 10000;
    return getAccountBalance(mainAccount, data.capitalTransactions, data.trades, data.partialExits);
  }, [mainAccount, data]);

  const recommendedPairs = useMemo(
    () => getRecommendedPairs(data.trades, 'FUTURE'),
    [data.trades]
  );

  const checklistItems = data.settings.scalpChecklistItems;
  const [checkedIndices, setCheckedIndices] = useState<number[]>([]);
  const [pair, setPair] = useState(() => recommendedPairs[0] ?? 'BTCUSDT.P');
  const [side, setSide] = useState<TradeSide>('LONG');
  const [entryPrice, setEntryPrice] = useState('');
  const [stopLossPrice, setStopLossPrice] = useState('');
  const [takeProfitPrice, setTakeProfitPrice] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onBack();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onBack]);

  const allChecked = checklistItems.length > 0 && checkedIndices.length === checklistItems.length;

  const entryNum = Number(entryPrice) || 0;
  const slNum = stopLossPrice ? Number(stopLossPrice) : null;
  const tpNum = takeProfitPrice ? Number(takeProfitPrice) : null;

  const sizing = useMemo(
    () =>
      calculatePositionSizing({
        accountBalance: mainBalance,
        riskPercent: data.settings.scalpRiskPercent,
        entryPrice: entryNum,
        stopLossPrice: slNum,
        takeProfitPrice: tpNum,
        side,
        leverage: data.settings.scalpLeverage,
      }),
    [
      mainBalance,
      data.settings.scalpRiskPercent,
      entryNum,
      slNum,
      tpNum,
      side,
      data.settings.scalpLeverage,
    ]
  );

  const toggleCheck = (idx: number) => {
    setCheckedIndices((prev) =>
      prev.includes(idx) ? prev.filter((i) => i !== idx) : [...prev, idx]
    );
  };

  const handleSubmit = () => {
    setErrorMsg('');
    if (!pair.trim()) {
      setErrorMsg('Asset pair is required.');
      return;
    }
    if (!entryNum || entryNum <= 0) {
      setErrorMsg('Valid entry price is required.');
      return;
    }
    if (!slNum || slNum <= 0 || slNum === entryNum) {
      setErrorMsg('Valid stop loss price is required.');
      return;
    }

    const ruleCheck: RuleCheckStatus = allChecked
      ? 'FULL'
      : checkedIndices.length > 0
      ? 'PARTIAL'
      : 'NOT_CHECKED';

    const nextTradeNumber = data.trades.reduce((max, tr) => Math.max(max, tr.tradeNumber), 0) + 1;

    const newTrade: Trade = {
      id: uid('tr'),
      tradeNumber: nextTradeNumber,
      marketType: 'FUTURE',
      accountId: mainAccount?.id ?? data.accounts[0]?.id ?? 'acc_main',
      openTimeMillis: Date.now(),
      closeTimeMillis: null,
      pair: pair.trim().toUpperCase(),
      side,
      strategy: 'EMA Scalp',
      accountBalanceAtEntry: mainBalance,
      riskPercent: data.settings.scalpRiskPercent,
      entryPrice: entryNum,
      stopLossPrice: slNum,
      takeProfitPrice: tpNum,
      exitPrice: null,
      feeDollar: 0,
      fundingDollar: 0,
      isBreakevenMoved: false,
      leverage: data.settings.scalpLeverage,
      reasonBefore: allChecked
        ? `Pre-Scalp Check passed (${checklistItems.join(', ')})`
        : 'Rapid Scalp execution',
      emotionBefore: 'Focused',
      ruleCheck,
      status: 'RUN',
      pnlDollar: 0,
      pnlRMultiple: 0,
      pnlPercent: 0,
      emotionAfter: '',
      grade: '',
      lessonLearned: '',
      screenshotPath: '',
      afterScreenshotPath: '',
      chartLink: '',
      isDummy: false,
      tags: 'Scalp',
    };

    onLogScalpTrade(newTrade);
  };

  const isMissingRequiredFields =
    !pair.trim() || !entryPrice.trim() || !stopLossPrice.trim();

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={
        prefersReducedMotion
          ? { duration: 0 }
          : { duration: 0.18, ease: MODAL_EASE }
      }
      onClick={onBack}
      role="dialog"
      aria-modal="true"
      aria-labelledby="scalp-trade-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/55 backdrop-blur-md text-[#F4F4F5]"
    >
      <motion.div
        initial={
          prefersReducedMotion
            ? { opacity: 0 }
            : { opacity: 0, scale: 0.97, y: 8 }
        }
        animate={
          prefersReducedMotion
            ? { opacity: 1 }
            : { opacity: 1, scale: 1, y: 0 }
        }
        exit={
          prefersReducedMotion
            ? { opacity: 0 }
            : { opacity: 0, scale: 0.98, y: 4 }
        }
        transition={
          prefersReducedMotion
            ? { duration: 0 }
            : { duration: 0.18, ease: MODAL_EASE }
        }
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[420px] max-h-[90vh] overflow-y-auto obsidian-scroll rounded-3xl bg-[#0B0B0E] border border-white/[0.09] shadow-[0_24px_72px_rgba(0,0,0,0.88)] divide-y divide-white/[0.07]"
      >
        {/* Section 1: Clean Asymmetric Header */}
        <div className="px-6 py-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <Zap className="h-4 w-4 text-[#F4F4F5] fill-[#F4F4F5] shrink-0" aria-hidden="true" />
            <h2
              id="scalp-trade-title"
              className="text-base font-semibold tracking-[-0.02em] text-[#F4F4F5] truncate"
            >
              {t(lang, 'scalpTrade')}
            </h2>
          </div>
          <span className="tabular-nums text-[13px] text-zinc-400 shrink-0">
            {data.settings.scalpLeverage}x · {data.settings.scalpRiskPercent}% risk
          </span>
        </div>

        {/* Section 2: Pair, Side Toggle & Quick Picks */}
        <div className="px-6 py-4 space-y-3">
          <div className="flex items-end gap-2.5">
            <div className="flex-1 min-w-0">
              <label
                htmlFor="scalp-pair-input"
                className="block text-xs text-zinc-400 mb-1.5"
              >
                {t(lang, 'assetPair')}
              </label>
              <input
                id="scalp-pair-input"
                type="text"
                value={pair}
                onChange={(e) => {
                  setPair(e.target.value.toUpperCase());
                  if (errorMsg) setErrorMsg('');
                }}
                placeholder="BTCUSDT.P"
                className="w-full h-10 px-3 rounded-xl bg-[#121216] border border-white/[0.08] text-sm font-semibold uppercase text-[#F4F4F5] tabular-nums placeholder:text-zinc-600 focus:outline-none focus:border-white/25 transition-colors"
              />
            </div>

            <div className="shrink-0">
              <span className="block text-xs text-zinc-400 mb-1.5">Side</span>
              <div
                role="group"
                aria-label="Position side"
                className="inline-flex rounded-full bg-[#121216] border border-white/[0.08] p-0.5 h-10 items-center"
              >
                <button
                  type="button"
                  onClick={() => setSide('LONG')}
                  className={`px-3 h-full rounded-full text-xs font-semibold transition-colors cursor-pointer ${
                    side === 'LONG'
                      ? 'bg-emerald-500/20 text-emerald-400'
                      : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  LONG
                </button>
                <button
                  type="button"
                  onClick={() => setSide('SHORT')}
                  className={`px-3 h-full rounded-full text-xs font-semibold transition-colors cursor-pointer ${
                    side === 'SHORT'
                      ? 'bg-rose-500/20 text-rose-400'
                      : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  SHORT
                </button>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2">
            {recommendedPairs.map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => setPair(p)}
                className={`h-8 px-2 rounded-full text-xs font-medium tabular-nums text-center truncate transition-colors cursor-pointer ${
                  pair.trim().toUpperCase() === p
                    ? 'bg-[#F4F4F5] text-[#09090B]'
                    : 'bg-[#121216] border border-white/[0.07] text-zinc-400 hover:text-zinc-200 hover:border-white/[0.15]'
                }`}
              >
                <PairLabel pair={p} />
              </button>
            ))}
          </div>
        </div>

        {/* Section 3: Pre-Scalp Check */}
        <div className="px-6 py-4 space-y-2">
          <div className="flex items-center justify-between">
            <h3 className="text-[13px] font-medium text-zinc-300">
              {t(lang, 'preScalpCheck')}
            </h3>
            <span
              className={`tabular-nums text-[13px] font-medium ${
                allChecked ? 'text-emerald-400' : 'text-zinc-500'
              }`}
            >
              {checkedIndices.length}/{checklistItems.length}
            </span>
          </div>

          <div className="divide-y divide-white/[0.05]">
            {checklistItems.map((item, idx) => {
              const isChecked = checkedIndices.includes(idx);
              return (
                <button
                  key={`${item}_${idx}`}
                  type="button"
                  onClick={() => toggleCheck(idx)}
                  className="w-full py-2 flex items-center gap-3 text-left text-sm text-[#F4F4F5] hover:text-white transition-colors cursor-pointer"
                >
                  <motion.div
                    animate={
                      prefersReducedMotion || !isChecked
                        ? { scale: 1 }
                        : { scale: [1, 1.15, 1] }
                    }
                    transition={
                      prefersReducedMotion
                        ? { duration: 0 }
                        : { duration: 0.2, ease: MODAL_EASE }
                    }
                    className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border transition-colors ${
                      isChecked
                        ? 'bg-emerald-500 border-emerald-500 text-[#09090B]'
                        : 'border-white/25'
                    }`}
                  >
                    {isChecked && <Check className="h-3 w-3 stroke-[3]" />}
                  </motion.div>
                  <span className="leading-snug">{item}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Section 4: Prices & Seamless Live Risk Strip */}
        <div className="px-6 py-4 space-y-4">
          <div className="grid grid-cols-3 gap-2.5">
            <div>
              <label
                htmlFor="scalp-entry-input"
                className="block text-xs text-zinc-400 mb-1.5 truncate"
              >
                {t(lang, 'entryPrice')}
              </label>
              <input
                id="scalp-entry-input"
                type="number"
                step="any"
                value={entryPrice}
                onChange={(e) => {
                  setEntryPrice(e.target.value);
                  if (errorMsg) setErrorMsg('');
                }}
                placeholder="0.00"
                className="w-full h-10 px-3 rounded-xl bg-[#121216] border border-white/[0.08] text-[13px] font-medium tabular-nums text-[#F4F4F5] placeholder:text-zinc-600 focus:outline-none focus:border-white/25 transition-colors"
              />
            </div>

            <div>
              <label
                htmlFor="scalp-sl-input"
                className="block text-xs text-zinc-400 mb-1.5 truncate"
              >
                {t(lang, 'stopLoss')}
              </label>
              <input
                id="scalp-sl-input"
                type="number"
                step="any"
                value={stopLossPrice}
                onChange={(e) => {
                  setStopLossPrice(e.target.value);
                  if (errorMsg) setErrorMsg('');
                }}
                placeholder="0.00"
                className="w-full h-10 px-3 rounded-xl bg-[#121216] border border-white/[0.08] text-[13px] font-medium tabular-nums text-[#F4F4F5] placeholder:text-zinc-600 focus:outline-none focus:border-white/25 transition-colors"
              />
            </div>

            <div>
              <label
                htmlFor="scalp-tp-input"
                className="block text-xs text-zinc-400 mb-1.5 truncate"
              >
                {t(lang, 'takeProfit')}
              </label>
              <input
                id="scalp-tp-input"
                type="number"
                step="any"
                value={takeProfitPrice}
                onChange={(e) => setTakeProfitPrice(e.target.value)}
                placeholder="0.00"
                className="w-full h-10 px-3 rounded-xl bg-[#121216] border border-white/[0.08] text-[13px] font-medium tabular-nums text-[#F4F4F5] placeholder:text-zinc-600 focus:outline-none focus:border-white/25 transition-colors"
              />
            </div>
          </div>

          <div className="pt-3.5 border-t border-white/[0.06] grid grid-cols-3 divide-x divide-white/[0.06]">
            <div className="min-w-0 pr-3">
              <div className="text-xs text-zinc-500 truncate">{t(lang, 'positionSize')}</div>
              <div className="tabular-nums text-[15px] font-semibold text-[#F4F4F5] mt-0.5 truncate">
                {formatMoney(sizing.positionSizeUsd, data.settings.displayCurrency, privacyMode, {
                  compact: true,
                })}
              </div>
            </div>

            <div className="min-w-0 px-3">
              <div className="text-xs text-zinc-500 truncate">{t(lang, 'estRR')}</div>
              <div className="tabular-nums text-[15px] font-semibold text-emerald-400 mt-0.5 truncate">
                {sizing.estRR ? `1 : ${sizing.estRR.toFixed(2)}` : '—'}
              </div>
            </div>

            <div className="min-w-0 pl-3">
              <div className="text-xs text-zinc-500 truncate">{t(lang, 'riskDollar')}</div>
              <div className="tabular-nums text-[15px] font-semibold text-amber-400 mt-0.5 truncate">
                {formatMoney(sizing.riskDollar, data.settings.displayCurrency, privacyMode)}
              </div>
            </div>
          </div>

          {errorMsg && (
            <p className="text-xs text-rose-400">{errorMsg}</p>
          )}
        </div>

        {/* Section 5: Compact Bottom-Right Footer */}
        <div className="px-6 py-4 flex items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={onBack}
            className="px-4 h-9 rounded-full bg-[#16161B] border border-white/[0.08] text-xs font-medium text-zinc-300 hover:text-white hover:bg-white/[0.06] transition-colors cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleSubmit}
            disabled={isMissingRequiredFields}
            className="px-5 h-9 rounded-full bg-[#F4F4F5] hover:bg-white text-[#09090B] text-xs font-bold tracking-tight transition-colors cursor-pointer disabled:opacity-40"
          >
            Log Scalp
          </button>
        </div>
      </motion.div>
    </motion.div>
  );
}
