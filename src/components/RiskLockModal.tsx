import { useEffect } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { Gauge, Layers, ShieldAlert, Timer, Trophy } from 'lucide-react';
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

type BreachSeverity = 'loss' | 'caution' | 'profit';

function getBreachSeverity(code: RiskBreach['code']): BreachSeverity {
  if (code === 'DAILY_LOSS' || code === 'WEEKLY_LOSS') return 'loss';
  if (code === 'DAILY_PROFIT' || code === 'WEEKLY_PROFIT') return 'profit';
  return 'caution';
}

function getBreachIcon(code: RiskBreach['code']) {
  switch (code) {
    case 'COOLDOWN':
      return Timer;
    case 'DAILY_LOSS':
    case 'WEEKLY_LOSS':
      return ShieldAlert;
    case 'DAILY_PROFIT':
    case 'WEEKLY_PROFIT':
      return Trophy;
    case 'MAX_ACTIVE_FUTURES':
      return Layers;
    case 'MAX_TRADES_TODAY':
      return Gauge;
  }
}

const SEVERITY_STYLES: Record<
  BreachSeverity,
  {
    text: string;
    dot: string;
  }
> = {
  loss: {
    text: 'text-rose-400',
    dot: 'bg-rose-400',
  },
  caution: {
    text: 'text-amber-400',
    dot: 'bg-amber-400',
  },
  profit: {
    text: 'text-emerald-400',
    dot: 'bg-emerald-400',
  },
};

const MODAL_EASE = [0.22, 1, 0.36, 1] as const;

export function RiskLockModal({
  isOpen,
  marketType,
  breaches,
  cooldownRemainingMs,
  language,
  onClose,
}: RiskLockModalProps) {
  const prefersReducedMotion = useReducedMotion();

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  const primaryBreach =
    breaches.find((b) => getBreachSeverity(b.code) === 'loss') ??
    breaches.find((b) => b.code === 'COOLDOWN') ??
    breaches.find((b) => getBreachSeverity(b.code) === 'caution') ??
    breaches[0];

  const primarySeverity: BreachSeverity = primaryBreach
    ? getBreachSeverity(primaryBreach.code)
    : 'loss';
  const primaryColor = SEVERITY_STYLES[primarySeverity];
  const PrimaryIcon = primaryBreach ? getBreachIcon(primaryBreach.code) : ShieldAlert;

  const hasCooldown = breaches.some((b) => b.code === 'COOLDOWN') && cooldownRemainingMs > 0;

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          key="risk-lock-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={
            prefersReducedMotion
              ? { duration: 0 }
              : { duration: 0.16, ease: MODAL_EASE }
          }
          onClick={onClose}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-md p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="risk-lock-title"
        >
          <motion.div
            key="risk-lock-card"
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
            className="w-full max-w-[356px] max-h-[calc(100dvh-2rem)] overflow-y-auto obsidian-scroll rounded-3xl bg-[#0B0B0E] border border-white/[0.08] shadow-[0_24px_72px_rgba(0,0,0,0.85)] px-6 pt-7 pb-6"
          >
            {/* Direct Left-Aligned Typographic Header */}
            <div className="text-left">
              <PrimaryIcon
                size={22}
                strokeWidth={1.9}
                className={primaryColor.text}
                aria-hidden="true"
              />

              <h2
                id="risk-lock-title"
                className="mt-3 text-xl font-semibold tracking-[-0.03em] text-[#F4F4F5] leading-snug"
              >
                {t(language, 'riskLimitLockedTitle')}
              </h2>

              <p className="mt-1 text-[13px] text-zinc-400">
                {marketType === 'FUTURE'
                  ? 'Future and Scalp entries are paused'
                  : 'Spot entries are paused'}
              </p>
            </div>

            {/* Architectural Countdown Stage */}
            {hasCooldown && (
              <div className="pt-5 pb-1">
                <div className="tabular-nums text-[40px] font-semibold tracking-[-0.04em] leading-none text-amber-400">
                  {formatCountdown(cooldownRemainingMs)}
                </div>
                <p className="text-[13px] text-zinc-500 mt-1.5">
                  Remaining cool-down
                </p>
              </div>
            )}

            {/* Flat Hairline Breach List */}
            {breaches.length > 0 && (
              <div className="mt-5 border-t border-white/[0.06] divide-y divide-white/[0.06]">
                {breaches.map((b) => {
                  const rowColor = SEVERITY_STYLES[getBreachSeverity(b.code)];
                  return (
                    <div key={b.code} className="py-3.5 last:pb-1">
                      <div className="flex items-center gap-2.5">
                        <span
                          className={`h-1.5 w-1.5 rounded-full shrink-0 ${rowColor.dot}`}
                          aria-hidden="true"
                        />
                        <span className={`text-sm font-medium leading-snug ${rowColor.text}`}>
                          {b.title}
                        </span>
                      </div>
                      <p className="text-[13px] text-zinc-400 mt-1 pl-4 leading-relaxed">
                        {b.detail}
                      </p>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Action Footer */}
            <div className="mt-6 flex justify-end">
              <button
                type="button"
                onClick={onClose}
                className="px-5 h-9 rounded-full bg-[#F4F4F5] hover:bg-white text-[#09090B] text-[13px] font-semibold transition-colors cursor-pointer"
              >
                Understood
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
