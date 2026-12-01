import { useEffect, useMemo, useState } from 'react';
import { motion } from 'motion/react';
import { ArrowLeft, Check, Zap } from 'lucide-react';
import { JournalDataV9, RuleCheckStatus, Trade, TradeSide } from '../types/journal';
import { calculatePositionSizing, getAccountBalance, getMainAccount } from '../utils/calculations';
import { formatMoney } from '../utils/format';
import { t } from '../utils/i18n';
import { uid } from '../utils/storage';

interface ScalpTradeViewProps {
  data: JournalDataV9;
  privacyMode: boolean;
  onBack: () => void;
  onLogScalpTrade: (trade: Trade) => void;
}

const SCALP_QUICK_PAIRS = [
  { label: 'BTC', value: 'BTCUSDT' },
  { label: 'ETH', value: 'ETHUSDT' },
  { label: 'SOL', value: 'SOLUSDT' },
  { label: 'XRP', value: 'XRPUSDT' },
  { label: 'BNB', value: 'BNBUSDT' },
  { label: 'DOGE', value: 'DOGEUSDT' },
];

export function ScalpTradeView({
  data,
  privacyMode,
  onBack,
  onLogScalpTrade,
}: ScalpTradeViewProps) {
  const lang = data.settings.appLanguage;
  const mainAccount = useMemo(() => getMainAccount(data.accounts), [data.accounts]);
  const mainBalance = useMemo(() => {
    if (!mainAccount) return 10000;
    return getAccountBalance(mainAccount, data.capitalTransactions, data.trades, data.partialExits);
  }, [mainAccount, data]);

  const checklistItems = data.settings.scalpChecklistItems;
  const [checkedIndices, setCheckedIndices] = useState<number[]>([]);
  const [pair, setPair] = useState('BTCUSDT');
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

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.18 }}
      onClick={onBack}
      role="dialog"
      aria-modal="true"
      aria-label={t(lang, 'scalpTrade')}
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/55 backdrop-blur-md text-[#F4F4F5]"
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.97, y: 10 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[380px] max-h-[90vh] overflow-y-auto obsidian-scroll rounded-3xl bg-[#121216]/95 border border-white/70 shadow-2xl shadow-black/70 p-3.5 space-y-2.5"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3 pb-0.5">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#1A1A20] border border-white/[0.10] text-xs font-medium text-zinc-300 hover:text-white cursor-pointer"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            {t(lang, 'back')}
          </button>

          <div className="flex items-center gap-1.5">
            <Zap className="h-4 w-4 text-[#F4F4F5] fill-[#F4F4F5]" />
            <span className="text-sm font-semibold">{t(lang, 'scalpTrade')}</span>
          </div>

          <div className="font-num text-xs text-zinc-400">
            {data.settings.scalpRiskPercent}% · {data.settings.scalpLeverage}x
          </div>
        </div>

        {/* Asset Pair + Compact LONG | SHORT Toggle + Quick Pair Chips */}
        <div className="rounded-2xl bg-[#1A1A20] border border-white/[0.10] p-3 space-y-2.5">
          <div className="flex items-end gap-2">
            <div className="flex-1 min-w-0">
              <label className="block text-[11px] text-zinc-400 mb-1">
                {t(lang, 'assetPair')} *
              </label>
              <input
                type="text"
                value={pair}
                onChange={(e) => setPair(e.target.value.toUpperCase())}
                placeholder="BTCUSDT"
                className="obsidian-input font-num w-full px-2.5 py-2 text-sm font-semibold uppercase"
              />
            </div>

            <div className="shrink-0">
              <label className="block text-[11px] text-zinc-400 mb-1">Side</label>
              <div className="inline-flex rounded-[12px] bg-[#1D1D22] p-0.5 h-[38px] items-center">
                <button
                  type="button"
                  onClick={() => setSide('LONG')}
                  className={`px-2.5 h-full rounded-[10px] text-xs font-semibold transition-colors cursor-pointer ${
                    side === 'LONG' ? 'bg-emerald-500/20 text-emerald-400' : 'text-zinc-400'
                  }`}
                >
                  LONG
                </button>
                <button
                  type="button"
                  onClick={() => setSide('SHORT')}
                  className={`px-2.5 h-full rounded-[10px] text-xs font-semibold transition-colors cursor-pointer ${
                    side === 'SHORT' ? 'bg-rose-500/20 text-rose-400' : 'text-zinc-400'
                  }`}
                >
                  SHORT
                </button>
              </div>
            </div>
          </div>

          {/* Quick Pair Chips */}
          <div className="grid grid-cols-6 gap-1">
            {SCALP_QUICK_PAIRS.map((p) => (
              <button
                key={p.value}
                type="button"
                onClick={() => setPair(p.value)}
                className={`py-1 rounded-full font-num text-[11px] font-medium text-center transition-colors cursor-pointer ${
                  pair === p.value
                    ? 'bg-[#F4F4F5] text-[#09090B]'
                    : 'bg-[#1D1D22] text-zinc-400 hover:text-zinc-200'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>

        {/* Dynamic Pre-Scalp Check with Frosted Done Overlay */}
        <div className="rounded-2xl bg-[#1A1A20] border border-white/[0.10] p-3 space-y-2">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <h2 className="text-xs font-semibold text-[#F4F4F5]">{t(lang, 'preScalpCheck')}</h2>
              <span
                className={`px-2 py-0.5 rounded-full font-num text-[10px] font-semibold ${
                  allChecked
                    ? 'bg-emerald-500/15 text-emerald-400'
                    : 'bg-[#1D1D22] text-zinc-400'
                }`}
              >
                {checkedIndices.length}/{checklistItems.length}
              </span>
            </div>
            <span
              className={`text-[11px] font-medium ${
                allChecked
                  ? 'text-emerald-400'
                  : checkedIndices.length > 0
                  ? 'text-amber-400'
                  : 'text-zinc-500'
              }`}
            >
              RULE: {allChecked ? 'Checked' : checkedIndices.length > 0 ? 'Some' : 'Not Checked'}
            </span>
          </div>

          <div className="relative rounded-xl overflow-hidden">
            <div
              className={`divide-y divide-white/[0.06] transition-all duration-200 ${
                allChecked ? 'blur-[2px] opacity-35 pointer-events-none select-none' : ''
              }`}
            >
              {checklistItems.map((item, idx) => {
                const isChecked = checkedIndices.includes(idx);
                return (
                  <button
                    key={`${item}_${idx}`}
                    type="button"
                    onClick={() => toggleCheck(idx)}
                    className="w-full flex items-center gap-2.5 py-1.5 text-left hover:bg-white/[0.02] cursor-pointer"
                  >
                    <div
                      className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border transition-colors ${
                        isChecked
                          ? 'bg-emerald-500 border-emerald-500 text-[#09090B]'
                          : 'border-white/20'
                      }`}
                    >
                      {isChecked && <Check className="h-3 w-3 stroke-[3]" />}
                    </div>
                    <span className="text-sm text-[#F4F4F5]">{item}</span>
                  </button>
                );
              })}
            </div>

            {/* Translucent frosted "✓ Done" overlay when all items checked */}
            {allChecked && (
              <button
                type="button"
                onClick={() => setCheckedIndices([])}
                className="absolute inset-0 flex flex-col items-center justify-center bg-[#1A1A20]/60 backdrop-blur-md cursor-pointer transition-opacity"
                title="Click to reset Pre-Scalp Check"
              >
                <span className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-emerald-500/20 border border-emerald-500/35 text-emerald-300 text-xs font-semibold">
                  <Check className="h-3.5 w-3.5 stroke-[2.5]" />
                  Done
                </span>
                <span className="text-[10px] text-zinc-400 mt-1">Tap to re-check</span>
              </button>
            )}
          </div>
        </div>

        {/* Prices + Live Calculations */}
        <div className="rounded-2xl bg-[#1A1A20] border border-white/[0.10] p-3 space-y-2.5">
          <div className="grid grid-cols-3 gap-2">
            <div>
              <label className="block text-[11px] text-zinc-400 mb-1 truncate">
                {t(lang, 'entryPrice')} *
              </label>
              <input
                type="number"
                step="any"
                value={entryPrice}
                onChange={(e) => setEntryPrice(e.target.value)}
                placeholder="0.00"
                className="obsidian-input font-num w-full px-2.5 py-2 text-xs"
              />
            </div>
            <div>
              <label className="block text-[11px] text-zinc-400 mb-1 truncate">
                {t(lang, 'stopLoss')} *
              </label>
              <input
                type="number"
                step="any"
                value={stopLossPrice}
                onChange={(e) => setStopLossPrice(e.target.value)}
                placeholder="0.00"
                className="obsidian-input font-num w-full px-2.5 py-2 text-xs"
              />
            </div>
            <div>
              <label className="block text-[11px] text-zinc-400 mb-1 truncate">
                {t(lang, 'takeProfit')}
              </label>
              <input
                type="number"
                step="any"
                value={takeProfitPrice}
                onChange={(e) => setTakeProfitPrice(e.target.value)}
                placeholder="0.00"
                className="obsidian-input font-num w-full px-2.5 py-2 text-xs"
              />
            </div>
          </div>

          {/* Live Position Size, Est. R:R, Risk $ */}
          <div className="grid grid-cols-3 gap-2 rounded-xl bg-[#09090B] border border-white/[0.06] p-2.5">
            <div className="min-w-0">
              <div className="text-[11px] text-zinc-500">{t(lang, 'positionSize')}</div>
              <div className="font-num text-sm font-bold text-[#F4F4F5] mt-0.5 truncate">
                {formatMoney(sizing.positionSizeUsd, data.settings.displayCurrency, privacyMode, {
                  compact: true,
                })}
              </div>
              <div className="font-num text-[10px] text-zinc-500 mt-0.5 truncate">
                {sizing.positionUnits > 0 ? `${sizing.positionUnits.toFixed(4)} units` : '—'}
              </div>
            </div>

            <div className="min-w-0">
              <div className="text-[11px] text-zinc-500">{t(lang, 'estRR')}</div>
              <div className="font-num text-sm font-bold text-emerald-400 mt-0.5 truncate">
                {sizing.estRR ? `1 : ${sizing.estRR.toFixed(2)}` : '—'}
              </div>
              <div className="font-num text-[10px] text-zinc-500 mt-0.5 truncate">
                Margin {formatMoney(sizing.marginRequired, data.settings.displayCurrency, privacyMode, { compact: true })}
              </div>
            </div>

            <div className="min-w-0">
              <div className="text-[11px] text-zinc-500">{t(lang, 'riskDollar')}</div>
              <div className="font-num text-sm font-bold text-amber-400 mt-0.5 truncate">
                {formatMoney(sizing.riskDollar, data.settings.displayCurrency, privacyMode)}
              </div>
              <div className="font-num text-[10px] text-zinc-500 mt-0.5 truncate">
                {mainAccount?.name ?? 'Main Account'}
              </div>
            </div>
          </div>

          {errorMsg && (
            <div className="rounded-xl bg-rose-500/10 border border-rose-500/25 px-3 py-2 text-xs text-rose-400">
              {errorMsg}
            </div>
          )}

          <button
            type="button"
            onClick={handleSubmit}
            className="w-full h-10 rounded-xl bg-[#F4F4F5] text-[#09090B] text-sm font-semibold hover:bg-white transition-colors cursor-pointer flex items-center justify-center gap-2"
          >
            <Zap className="h-4 w-4 fill-[#09090B]" />
            {t(lang, 'logScalpTrade')}
          </button>
        </div>
      </motion.div>
    </motion.div>
  );
}
