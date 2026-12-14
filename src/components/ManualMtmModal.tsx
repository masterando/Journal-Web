import { useEffect, useMemo, useRef, useState } from 'react';
import { DisplayCurrency, PartialExit, Trade } from '../types/journal';
import { calculateTradePnlFromExit, getRemainingPositionPercent } from '../utils/calculations';
import { formatMoney, formatR } from '../utils/format';
import { PairLabel } from './PairLabel';

interface ManualMtmModalProps {
  trade: Trade | null;
  partialExits: PartialExit[];
  displayCurrency: DisplayCurrency;
  privacyMode: boolean;
  queuePosition?: { current: number; total: number } | null;
  onCancel: () => void;
  onSave: (trade: Trade, markPrice: number) => void;
}

export function ManualMtmModal({
  trade,
  partialExits,
  displayCurrency,
  privacyMode,
  queuePosition = null,
  onCancel,
  onSave,
}: ManualMtmModalProps) {
  const [priceInput, setPriceInput] = useState('');
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!trade) return;
    setPriceInput('');
    const raf = window.requestAnimationFrame(() => {
      inputRef.current?.focus();
    });
    return () => window.cancelAnimationFrame(raf);
  }, [trade?.id]);

  useEffect(() => {
    if (!trade) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onCancel();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [trade, onCancel]);

  const parsedPrice = useMemo(() => {
    const trimmed = priceInput.trim();
    if (!trimmed) return null;
    const num = Number(trimmed);
    return Number.isFinite(num) && num > 0 ? num : null;
  }, [priceInput]);

  const remainingPct = useMemo(
    () => (trade ? getRemainingPositionPercent(trade.id, partialExits) : 100),
    [trade, partialExits]
  );

  const preview = useMemo(() => {
    if (!trade || parsedPrice === null) return null;
    return calculateTradePnlFromExit({
      accountBalanceAtEntry: trade.accountBalanceAtEntry,
      riskPercent: trade.riskPercent,
      entryPrice: trade.entryPrice,
      stopLossPrice: trade.stopLossPrice,
      exitPrice: parsedPrice,
      side: trade.side,
      leverage: trade.leverage,
      feeDollar: 0,
      fundingDollar: 0,
      remainingPercent: remainingPct,
      priorRealizedPnl: 0,
    });
  }, [trade, parsedPrice, remainingPct]);

  if (!trade) return null;

  const isLong = trade.side === 'LONG';
  const sideLabel =
    trade.marketType === 'SPOT'
      ? `${trade.side} SPOT`
      : trade.leverage > 1
      ? `${trade.side} ${trade.leverage}x`
      : trade.side;

  const handleSubmit = () => {
    if (parsedPrice === null) return;
    onSave(trade, parsedPrice);
  };

  return (
    <div
      onClick={onCancel}
      role="dialog"
      aria-modal="true"
      aria-label={`Manual MTM for ${trade.pair}`}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-md p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-sm bg-[#0B0B0E] border border-white/[0.08] rounded-3xl shadow-2xl shadow-black/80 p-6 space-y-4"
      >
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <h3 className="text-base font-semibold text-[#F4F4F5] shrink-0">Manual MTM</h3>
              {queuePosition && queuePosition.total > 1 && (
                <span className="font-num text-[11px] text-zinc-500 shrink-0">
                  {queuePosition.current}/{queuePosition.total}
                </span>
              )}
            </div>
            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#16161B] border border-white/[0.08] text-[11px] font-medium shrink-0">
              <span className="text-[#F4F4F5] font-semibold">
                <PairLabel pair={trade.pair} />
              </span>
              <span className="text-zinc-600">·</span>
              <span className={isLong ? 'text-emerald-400 font-semibold' : 'text-rose-400 font-semibold'}>
                {sideLabel}
              </span>
            </div>
          </div>
          <p className="text-xs text-zinc-400 leading-relaxed">
            Not found on Binance. Enter mark price manually.
          </p>
        </div>

        <div>
          <label htmlFor="manual-mtm-price-input" className="block text-xs text-zinc-400 mb-1.5">
            Mark Price
          </label>
          <input
            ref={inputRef}
            id="manual-mtm-price-input"
            type="number"
            step="any"
            min="0"
            inputMode="decimal"
            value={priceInput}
            onChange={(e) => setPriceInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && parsedPrice !== null) {
                e.preventDefault();
                handleSubmit();
              }
            }}
            placeholder={`Entry ${trade.entryPrice}`}
            className="font-num w-full px-3.5 py-2.5 text-sm bg-[#121216] border border-white/[0.08] rounded-xl text-[#F4F4F5] placeholder:text-zinc-600 focus:outline-none focus:border-white/25 transition-colors"
          />
        </div>

        <div className="rounded-2xl bg-[#121216] border border-white/[0.06] px-3.5 py-2.5 flex items-center justify-between gap-3">
          <div>
            <div className="text-[11px] text-zinc-500">Unrealized PnL</div>
            <div
              className={`font-num text-sm font-semibold mt-0.5 ${
                preview === null
                  ? 'text-zinc-500'
                  : preview.pnlDollar >= 0
                  ? 'text-emerald-400'
                  : 'text-rose-400'
              }`}
            >
              {preview === null
                ? '—'
                : formatMoney(preview.pnlDollar, displayCurrency, privacyMode, {
                    signed: true,
                  })}
            </div>
          </div>
          <div className="text-right">
            <div className="text-[11px] text-zinc-500">R Multiple</div>
            <div
              className={`font-num text-sm font-semibold mt-0.5 ${
                preview === null
                  ? 'text-zinc-500'
                  : preview.pnlRMultiple >= 0
                  ? 'text-emerald-400'
                  : 'text-rose-400'
              }`}
            >
              {preview === null ? '—' : formatR(preview.pnlRMultiple)}
            </div>
          </div>
        </div>

        <div className="flex gap-2.5 pt-1">
          <button
            type="button"
            onClick={onCancel}
            className="flex-1 py-2.5 rounded-full bg-[#16161B] border border-white/[0.08] text-xs font-medium text-zinc-300 hover:text-white hover:bg-white/[0.06] transition-colors cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={parsedPrice === null}
            onClick={handleSubmit}
            className="flex-1 py-2.5 rounded-full bg-[#F4F4F5] hover:bg-white text-[#09090B] text-xs font-semibold transition-colors disabled:opacity-40 disabled:pointer-events-none cursor-pointer"
          >
            Save MTM
          </button>
        </div>
      </div>
    </div>
  );
}
