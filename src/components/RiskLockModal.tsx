import { ShieldAlert } from 'lucide-react';
import { AppLanguage, MarketType, RiskBreach } from '../types/journal';
import { formatCountdown } from '../utils/format';
import { t } from '../utils/i18n';

interface RiskLockModalProps {
  isOpen: boolean;
  marketType: MarketType;
  breaches: RiskBreach[];
  cooldownRemainingMs: number;
  language: AppLanguage;
  onClose: () => void;
}

export function RiskLockModal({
  isOpen,
  marketType,
  breaches,
  cooldownRemainingMs,
  language,
  onClose,
}: RiskLockModalProps) {
  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="risk-lock-title"
    >
      <div className="w-full max-w-md rounded-3xl bg-[#141417] border border-rose-500/25 p-6 shadow-2xl">
        <div className="flex items-center gap-3 mb-4">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-rose-500/15 text-rose-400">
            <ShieldAlert className="h-5 w-5" />
          </div>
          <div>
            <h2 id="risk-lock-title" className="text-lg font-semibold text-[#F4F4F5]">
              {t(language, 'riskLimitLockedTitle')}
            </h2>
            <p className="text-xs text-zinc-400">
              {marketType === 'FUTURE' ? 'Future & Scalp execution locked' : 'Spot execution locked'}
            </p>
          </div>
        </div>

        <p className="text-sm text-zinc-300 leading-relaxed mb-4">
          New entries are strictly blocked until your active risk rule violations clear. Protect your capital and follow your protocol.
        </p>

        <div className="space-y-2.5 mb-6">
          {breaches.map((b) => (
            <div key={b.code} className="rounded-2xl bg-[#1D1D22] p-3.5 border border-rose-500/15">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-medium text-rose-400">{b.title}</span>
                {b.code === 'COOLDOWN' && cooldownRemainingMs > 0 && (
                  <span className="font-num text-xs font-semibold text-amber-400">
                    {formatCountdown(cooldownRemainingMs)}
                  </span>
                )}
              </div>
              <p className="text-xs text-zinc-400 mt-1">{b.detail}</p>
            </div>
          ))}
        </div>

        {/* Strict 1-button Close modal */}
        <button
          type="button"
          onClick={onClose}
          className="w-full py-3 rounded-2xl bg-[#F4F4F5] text-[#09090B] text-sm font-semibold hover:bg-white transition-colors cursor-pointer"
        >
          {t(language, 'close')}
        </button>
      </div>
    </div>
  );
}
