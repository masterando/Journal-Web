import { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  Pencil,
  Plus,
  RotateCcw,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import {
  AppLanguage,
  DisplayCurrency,
  JournalDataV9,
  MarketType,
  RiskBreach,
  RiskStatus,
  RuleCheckStatus,
  RuleItem,
  SessionTimezone,
  Trade,
} from '../types/journal';
import { formatCountdown, formatMoney, formatPercent } from '../utils/format';
import { t } from '../utils/i18n';
import { uid } from '../utils/storage';
import { EmptyStateCandles } from './EmptyStateCandles';
import { AnimatedNumber, KpiSheenBar, obsidianEase, obsidianSpring } from './MotionPrimitives';
import { PairLabel } from './PairLabel';
import { TradeNumberBadge } from './TradeNumberBadge';

interface RulesTabProps {
  data: JournalDataV9;
  riskStatus: RiskStatus;
  privacyMode: boolean;
  onUpdateData: (updater: (prev: JournalDataV9) => JournalDataV9) => void;
  onOpenRiskLimitSettings: () => void;
  onLogTradeFromChecklist: (market: MarketType) => void;
}

function ruleCheckLabel(status: RuleCheckStatus): string {
  if (status === 'FULL') return 'Checked';
  if (status === 'PARTIAL') return 'Some';
  return 'Not Checked';
}

interface UnifiedChecklistCardProps {
  marketType: MarketType;
  onChangeMarketType: (market: MarketType) => void;
  rules: RuleItem[];
  breaches: RiskBreach[];
  lang: AppLanguage;
  onUpdateData: (updater: (prev: JournalDataV9) => JournalDataV9) => void;
  onLogTradeFromChecklist: (market: MarketType) => void;
}

function UnifiedChecklistCard({
  marketType,
  onChangeMarketType,
  rules,
  breaches,
  lang,
  onUpdateData,
  onLogTradeFromChecklist,
}: UnifiedChecklistCardProps) {
  const [editMode, setEditMode] = useState(false);
  const [addingRule, setAddingRule] = useState(false);
  const [newRuleText, setNewRuleText] = useState('');
  const [editingRuleId, setEditingRuleId] = useState<string | null>(null);
  const [editingRuleText, setEditingRuleText] = useState('');

  const checkedCount = rules.filter((r) => r.isChecked).length;
  const totalCount = rules.length;
  const progressPct = totalCount > 0 ? (checkedCount / totalCount) * 100 : 0;
  const allChecked = totalCount > 0 && checkedCount === totalCount;
  const allRulesPassedAndSafe = allChecked && breaches.length === 0;

  const handleSwitchMarket = (next: MarketType) => {
    if (next === marketType) return;
    onChangeMarketType(next);
    setEditingRuleId(null);
    setEditingRuleText('');
  };

  const toggleRule = (id: string) => {
    if (editMode) return;
    onUpdateData((prev) => ({
      ...prev,
      rules: prev.rules.map((r) => (r.id === id ? { ...r, isChecked: !r.isChecked } : r)),
    }));
  };

  const handleResetChecklist = () => {
    onUpdateData((prev) => ({
      ...prev,
      rules: prev.rules.map((r) =>
        r.marketType === marketType ? { ...r, isChecked: false } : r
      ),
    }));
  };

  const handleAddRule = () => {
    const text = newRuleText.trim();
    if (!text) return;
    const maxOrder = rules.reduce((m, r) => Math.max(m, r.orderIndex), -1);
    const created: RuleItem = {
      id: uid('rule'),
      orderIndex: maxOrder + 1,
      text,
      isChecked: false,
      marketType,
    };
    onUpdateData((prev) => ({
      ...prev,
      rules: [...prev.rules, created],
    }));
    setNewRuleText('');
    setAddingRule(false);
  };

  const handleSaveEditRule = (id: string) => {
    const text = editingRuleText.trim();
    if (!text) return;
    onUpdateData((prev) => ({
      ...prev,
      rules: prev.rules.map((r) => (r.id === id ? { ...r, text } : r)),
    }));
    setEditingRuleId(null);
    setEditingRuleText('');
  };

  const handleDeleteRule = (id: string) => {
    onUpdateData((prev) => ({
      ...prev,
      rules: prev.rules.filter((r) => r.id !== id),
    }));
  };

  const handleMoveRule = (index: number, direction: -1 | 1) => {
    const targetIdx = index + direction;
    if (targetIdx < 0 || targetIdx >= rules.length) return;
    const reordered = [...rules];
    const [moved] = reordered.splice(index, 1);
    reordered.splice(targetIdx, 0, moved);
    const orderMap = new Map(reordered.map((r, i) => [r.id, i]));
    onUpdateData((prev) => ({
      ...prev,
      rules: prev.rules.map((r) =>
        orderMap.has(r.id) ? { ...r, orderIndex: orderMap.get(r.id)! } : r
      ),
    }));
  };

  return (
    <section className="w-full rounded-3xl bg-[#141419] border border-white/[0.08] overflow-hidden h-fit">
      <div className="p-4 pb-3.5 space-y-3">
        {/* Row 1: Pre-Trade Checklist + N/M pill */}
        <div className="flex items-center gap-2 min-w-0">
          <h2 className="text-base font-semibold text-[#F4F4F5] truncate">
            {t(lang, 'preTradeChecklist')}
          </h2>
          <span
            className={`px-2.5 py-0.5 rounded-full font-num text-[11px] font-semibold shrink-0 ${
              allChecked
                ? 'bg-emerald-500/15 text-emerald-400'
                : 'bg-[#22222A] border border-white/[0.08] text-zinc-300'
            }`}
          >
            {checkedCount}/{totalCount}
          </span>
        </div>

        {/* Row 2: Compact Future | Spot Toggle (left) + Edit / Reset / + Add (right) */}
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="inline-grid grid-cols-2 shrink-0 rounded-lg bg-[#22222A] border border-white/[0.08] p-0.5">
            <button
              type="button"
              onClick={() => handleSwitchMarket('FUTURE')}
              className={`relative px-3 py-1 rounded-md text-xs font-semibold text-center transition-colors cursor-pointer ${
                marketType === 'FUTURE'
                  ? 'text-[#09090B]'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              {marketType === 'FUTURE' && (
                <motion.div
                  layoutId="rules-market-pill"
                  layoutDependency={marketType}
                  transition={obsidianSpring}
                  className="absolute inset-0 z-0 pointer-events-none rounded-md bg-[#F4F4F5]"
                />
              )}
              <span className="relative z-10">{t(lang, 'future')}</span>
            </button>
            <button
              type="button"
              onClick={() => handleSwitchMarket('SPOT')}
              className={`relative px-3 py-1 rounded-md text-xs font-semibold text-center transition-colors cursor-pointer ${
                marketType === 'SPOT'
                  ? 'text-[#09090B]'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              {marketType === 'SPOT' && (
                <motion.div
                  layoutId="rules-market-pill"
                  layoutDependency={marketType}
                  transition={obsidianSpring}
                  className="absolute inset-0 z-0 pointer-events-none rounded-md bg-[#F4F4F5]"
                />
              )}
              <span className="relative z-10">{t(lang, 'spot')}</span>
            </button>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                setEditMode((v) => !v);
                setEditingRuleId(null);
              }}
              className={`p-2 rounded-xl transition-colors cursor-pointer ${
                editMode
                  ? 'bg-[#F4F4F5] text-[#09090B]'
                  : 'bg-[#22222A] border border-white/[0.08] text-zinc-400 hover:text-[#F4F4F5]'
              }`}
              title={editMode ? 'Finish editing' : 'Edit checklist'}
              aria-label="Toggle edit mode"
            >
              <Pencil className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={handleResetChecklist}
              className="p-2 rounded-xl bg-[#22222A] border border-white/[0.08] text-zinc-400 hover:text-[#F4F4F5] transition-colors cursor-pointer"
              title="Reset checks"
              aria-label="Reset checklist"
            >
              <RotateCcw className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setAddingRule((v) => !v)}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-[#F4F4F5] text-[#09090B] text-xs font-semibold hover:bg-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              {t(lang, 'add')}
            </button>
          </div>
        </div>

        {/* Thin Animated Progress Bar */}
        <div className="h-1 w-full rounded-full bg-[#262630] overflow-hidden">
          <div
            className={`h-full rounded-full transition-all duration-300 ease-out ${
              allChecked ? 'bg-emerald-500' : 'bg-[#F4F4F5]'
            }`}
            style={{ width: `${progressPct}%` }}
          />
        </div>
      </div>

      {/* Add Rule Input Row */}
      {addingRule && (
        <div className="px-4 pb-3.5 flex items-center gap-2">
          <input
            type="text"
            value={newRuleText}
            onChange={(e) => setNewRuleText(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && handleAddRule()}
            placeholder={`Add ${marketType === 'FUTURE' ? 'Future' : 'Spot'} checklist rule...`}
            className="obsidian-input flex-1 px-3 py-2 text-sm"
            autoFocus
          />
          <button
            type="button"
            onClick={handleAddRule}
            className="px-3.5 py-2 rounded-xl bg-[#F4F4F5] text-[#09090B] text-xs font-semibold hover:bg-white cursor-pointer"
          >
            Save
          </button>
          <button
            type="button"
            onClick={() => {
              setAddingRule(false);
              setNewRuleText('');
            }}
            className="p-2 rounded-xl bg-[#22222A] border border-white/[0.08] text-zinc-400 hover:text-white cursor-pointer"
            aria-label="Cancel add rule"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Clean Divider-Separated Checklist Rows */}
      <div className="flex flex-col">
        {rules.length === 0 ? (
          <div className="flex items-center justify-center px-5 py-8 bg-[#0D0D11] border-t border-white/[0.06]">
            <EmptyStateCandles
              compact
              title={`No ${marketType === 'FUTURE' ? 'Future' : 'Spot'} Rules Found`}
              subtitle={
                <>
                  Tap <span className="text-zinc-300 font-medium">+ Add</span> to build your
                  checklist.
                </>
              }
            />
          </div>
        ) : (
          <div className="divide-y divide-white/[0.06] border-t border-white/[0.06]">
            {rules.map((rule, idx) => {
              const isEditingThis = editingRuleId === rule.id;
              return (
                <div
                  key={rule.id}
                  onClick={() => !editMode && toggleRule(rule.id)}
                  className={`flex items-center justify-between gap-3 px-4 py-3 transition-colors ${
                    !editMode ? 'hover:bg-white/[0.02] cursor-pointer select-none' : ''
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    {!editMode && (
                      <motion.div
                        animate={rule.isChecked ? { scale: [1, 1.18, 1] } : { scale: 1 }}
                        transition={{ duration: 0.24, ease: obsidianEase }}
                        className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md border transition-colors ${
                          rule.isChecked
                            ? 'bg-emerald-500 border-emerald-500 text-[#09090B]'
                            : 'border-white/20 bg-transparent'
                        }`}
                      >
                        {rule.isChecked && <Check className="h-3.5 w-3.5 stroke-[3]" />}
                      </motion.div>
                    )}

                    {isEditingThis ? (
                      <div className="flex items-center gap-2 flex-1">
                        <input
                          type="text"
                          value={editingRuleText}
                          onChange={(e) => setEditingRuleText(e.target.value)}
                          onKeyDown={(e) => e.key === 'Enter' && handleSaveEditRule(rule.id)}
                          className="obsidian-input flex-1 px-3 py-1.5 text-sm"
                          autoFocus
                        />
                        <button
                          type="button"
                          onClick={() => handleSaveEditRule(rule.id)}
                          className="px-3 py-1.5 rounded-lg bg-[#F4F4F5] text-[#09090B] text-xs font-semibold cursor-pointer"
                        >
                          Save
                        </button>
                      </div>
                    ) : (
                      <span
                        className={`text-sm leading-snug transition-colors ${
                          rule.isChecked && !editMode
                            ? 'text-zinc-500'
                            : 'text-[#F4F4F5]'
                        }`}
                      >
                        {rule.text}
                      </span>
                    )}
                  </div>

                  {editMode && !isEditingThis && (
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => handleMoveRule(idx, -1)}
                        className="p-1.5 rounded-lg bg-[#22222A] border border-white/[0.08] text-zinc-400 hover:text-white disabled:opacity-30 cursor-pointer"
                        aria-label="Move rule up"
                      >
                        <ArrowUp className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === rules.length - 1}
                        onClick={() => handleMoveRule(idx, 1)}
                        className="p-1.5 rounded-lg bg-[#22222A] border border-white/[0.08] text-zinc-400 hover:text-white disabled:opacity-30 cursor-pointer"
                        aria-label="Move rule down"
                      >
                        <ArrowDown className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingRuleId(rule.id);
                          setEditingRuleText(rule.text);
                        }}
                        className="p-1.5 rounded-lg bg-[#22222A] border border-white/[0.08] text-zinc-400 hover:text-white cursor-pointer"
                        aria-label="Edit rule text"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteRule(rule.id)}
                        className="p-1.5 rounded-lg bg-[#22222A] border border-white/[0.08] text-zinc-400 hover:text-rose-400 cursor-pointer"
                        aria-label="Delete rule"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Emerald CTA when 100% checked & SAFE */}
      <AnimatePresence initial={false}>
        {allRulesPassedAndSafe && (
          <motion.div
            key="all-rules-passed-cta"
            initial={{ opacity: 0, y: 8, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 4, scale: 0.98 }}
            transition={{ duration: 0.22, ease: obsidianEase }}
            className="p-3.5 border-t border-white/[0.06] bg-emerald-500/[0.04]"
          >
            <button
              type="button"
              onClick={() => onLogTradeFromChecklist(marketType)}
              className="cta-sheen-sweep tap-press w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-emerald-500 text-[#09090B] text-sm font-semibold hover:bg-emerald-400 transition-colors cursor-pointer"
            >
              All Rules Passed · Log {marketType === 'FUTURE' ? 'Future' : 'Spot'}
              <ArrowRight className="h-4 w-4" />
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </section>
  );
}

interface SystemDisciplineCardProps {
  trades: Trade[];
}

function SystemDisciplineCard({ trades }: SystemDisciplineCardProps) {
  const [hoveredSlot, setHoveredSlot] = useState<number | null>(null);

  const metrics = useMemo(() => {
    const ordered = trades
      .filter((tr) => !tr.isDummy)
      .slice()
      .sort((a, b) => a.openTimeMillis - b.openTimeMillis || a.tradeNumber - b.tradeNumber);

    const total = ordered.length;
    const fullCount = ordered.filter((tr) => tr.ruleCheck === 'FULL').length;
    const score = total > 0 ? (fullCount / total) * 100 : 0;

    let currentStreak = 0;
    for (let i = ordered.length - 1; i >= 0; i -= 1) {
      if (ordered[i].ruleCheck === 'FULL') {
        currentStreak += 1;
      } else {
        break;
      }
    }

    let bestStreak = 0;
    let runningStreak = 0;
    for (const tr of ordered) {
      if (tr.ruleCheck === 'FULL') {
        runningStreak += 1;
        if (runningStreak > bestStreak) bestStreak = runningStreak;
      } else {
        runningStreak = 0;
      }
    }

    const last15 = ordered.slice(-15);
    const slots: Array<Trade | null> = Array.from({ length: 15 }, (_, idx) => last15[idx] ?? null);

    return {
      total,
      score,
      currentStreak,
      bestStreak,
      slots,
    };
  }, [trades]);

  const scoreColorClass =
    metrics.total === 0
      ? 'text-zinc-500'
      : metrics.score >= 80
      ? 'text-emerald-400'
      : metrics.score >= 50
      ? 'text-amber-400'
      : 'text-rose-400';

  return (
    <section className="rounded-2xl bg-[#141419] border border-white/[0.08] p-3 h-fit space-y-2.5">
      {/* Header */}
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-[#F4F4F5]">System Discipline</h2>
        <span className="text-[11px] font-medium text-zinc-500">Last 15 trades</span>
      </div>

      {/* Top 3-Column Compact KPI Strip */}
      <div className="grid grid-cols-3 gap-2">
        <div className="rounded-xl bg-[#0E0E13] border border-white/[0.06] p-2">
          <div className="text-[10px] text-zinc-400 truncate">Score</div>
          <div className={`font-num text-base font-bold mt-0.5 leading-tight ${scoreColorClass}`}>
            {metrics.total > 0 ? (
              <AnimatedNumber
                value={metrics.score}
                format={(v) => `${v.toFixed(0)}%`}
              />
            ) : (
              '—'
            )}
          </div>
        </div>

        <div className="rounded-xl bg-[#0E0E13] border border-white/[0.06] p-2">
          <div className="text-[10px] text-zinc-400 truncate">Current Streak</div>
          <div className="font-num text-base font-bold text-[#F4F4F5] mt-0.5 leading-tight">
            🔥 {metrics.currentStreak}
          </div>
        </div>

        <div className="rounded-xl bg-[#0E0E13] border border-white/[0.06] p-2">
          <div className="text-[10px] text-zinc-400 truncate">Best Streak</div>
          <div className="font-num text-base font-bold text-[#F4F4F5] mt-0.5 leading-tight">
            {metrics.bestStreak}
          </div>
        </div>
      </div>

      {/* Sleek 15-Trade GitHub Dot Strip */}
      {metrics.total === 0 ? (
        <div className="rounded-xl bg-[#0D0D11] border border-white/[0.06] px-3 py-5">
          <EmptyStateCandles
            compact
            title="No Discipline History Yet"
            subtitle="Log trades to track rule compliance streaks."
          />
        </div>
      ) : (
      <div className="space-y-1.5">
        <div className="flex items-center gap-1">
          {metrics.slots.map((trade, idx) => {
            if (!trade) {
              return (
                <motion.div
                  key={`empty-${idx}`}
                  initial={{ opacity: 0, scaleY: 0.35 }}
                  animate={{ opacity: 1, scaleY: 1 }}
                  transition={{ delay: idx * 0.02, duration: 0.2, ease: 'easeOut' }}
                  style={{ transformOrigin: 'bottom' }}
                  className="h-3.5 flex-1 rounded bg-[#262630]"
                  aria-hidden="true"
                />
              );
            }

            const bgColor =
              trade.ruleCheck === 'FULL'
                ? 'bg-[#10B981]'
                : trade.ruleCheck === 'PARTIAL'
                ? 'bg-[#F59E0B]'
                : 'bg-[#F43F5E]';

            const tooltipText = `Trade ${trade.tradeNumber} ${trade.pair} · ${ruleCheckLabel(
              trade.ruleCheck
            )} · ${trade.status}`;

            const tooltipAlignClass =
              idx <= 3
                ? 'left-0'
                : idx >= 11
                ? 'right-0'
                : 'left-1/2 -translate-x-1/2';

            return (
              <div
                key={trade.id}
                className="relative flex-1"
                onMouseEnter={() => setHoveredSlot(idx)}
                onMouseLeave={() => setHoveredSlot((prev) => (prev === idx ? null : prev))}
              >
                <motion.div
                  initial={{ opacity: 0, scaleY: 0.35 }}
                  animate={{ opacity: 1, scaleY: 1 }}
                  transition={{ delay: idx * 0.02, duration: 0.2, ease: 'easeOut' }}
                  style={{ transformOrigin: 'bottom' }}
                >
                  <button
                    type="button"
                    onFocus={() => setHoveredSlot(idx)}
                    onBlur={() => setHoveredSlot((prev) => (prev === idx ? null : prev))}
                    title={tooltipText}
                    aria-label={tooltipText}
                    className={`block h-3.5 w-full rounded ${bgColor} transition-transform duration-150 hover:scale-y-125 hover:brightness-110 focus:outline-none focus:ring-1 focus:ring-white/60 cursor-pointer`}
                  />
                </motion.div>
                {hoveredSlot === idx && (
                  <div
                    role="tooltip"
                    className={`pointer-events-none absolute bottom-full mb-2 z-20 ${tooltipAlignClass} rounded-lg bg-[#09090B] border border-white/[0.12] px-2.5 py-1 text-[11px] font-medium text-[#F4F4F5] whitespace-nowrap shadow-xl flex items-center gap-1.5`}
                  >
                    <TradeNumberBadge number={trade.tradeNumber} size="xs" />
                    <span>
                      <PairLabel pair={trade.pair} /> · {ruleCheckLabel(trade.ruleCheck)} · {trade.status}
                    </span>
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* Tiny Legend */}
        <div className="flex items-center gap-3 flex-wrap text-[10px] text-zinc-500">
          <span className="inline-flex items-center gap-1">
            <span className="h-1.5 w-1.5 rounded-full bg-[#10B981]" />
            Checked
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-1.5 w-1.5 rounded-full bg-[#F59E0B]" />
            Some
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-1.5 w-1.5 rounded-full bg-[#F43F5E]" />
            Not Checked
          </span>
        </div>
      </div>
      )}
    </section>
  );
}

interface CostOfBreakingRulesCardProps {
  trades: Trade[];
  currency: DisplayCurrency;
  privacyMode: boolean;
}

function CostOfBreakingRulesCard({
  trades,
  currency,
  privacyMode,
}: CostOfBreakingRulesCardProps) {
  const impact = useMemo(() => {
    const closed = trades.filter((tr) => !tr.isDummy && tr.status !== 'RUN');

    let followedCount = 0;
    let followedWins = 0;
    let followedTotalR = 0;
    let followedNetPnl = 0;

    let brokeCount = 0;
    let brokeWins = 0;
    let brokeTotalR = 0;
    let brokeNetPnl = 0;

    for (const tr of closed) {
      if (tr.ruleCheck === 'FULL') {
        followedCount += 1;
        if (tr.pnlDollar > 0) followedWins += 1;
        followedTotalR += tr.pnlRMultiple;
        followedNetPnl += tr.pnlDollar;
      } else if (tr.ruleCheck === 'PARTIAL' || tr.ruleCheck === 'NOT_CHECKED') {
        brokeCount += 1;
        if (tr.pnlDollar > 0) brokeWins += 1;
        brokeTotalR += tr.pnlRMultiple;
        brokeNetPnl += tr.pnlDollar;
      }
    }

    const followedWinRate = followedCount > 0 ? (followedWins / followedCount) * 100 : 0;
    const followedAvgR = followedCount > 0 ? followedTotalR / followedCount : 0;
    const brokeWinRate = brokeCount > 0 ? (brokeWins / brokeCount) * 100 : 0;
    const brokeAvgR = brokeCount > 0 ? brokeTotalR / brokeCount : 0;

    return {
      followed: {
        count: followedCount,
        winRate: followedWinRate,
        avgR: followedAvgR,
        netPnlDollar: followedNetPnl,
      },
      broke: {
        count: brokeCount,
        winRate: brokeWinRate,
        avgR: brokeAvgR,
        netPnlDollar: brokeNetPnl,
      },
    };
  }, [trades]);

  const { followed, broke } = impact;
  const wrGap = followed.winRate - broke.winRate;

  return (
    <section className="rounded-2xl bg-[#141419] border border-white/[0.08] p-3 h-fit space-y-2">
      {/* Header */}
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-zinc-100">Cost of Breaking Rules</h2>
        <span className="text-[11px] text-zinc-500">Followed vs. Broke</span>
      </div>

      {/* 2-Column Compact Side-by-Side Comparison */}
      <div className="grid grid-cols-2 gap-2">
        {/* Left Tile — Followed (Checked) */}
        <div className="rounded-xl bg-[#0E0E13] p-2.5 border border-emerald-500/25 min-w-0">
          <div className="flex items-center gap-1.5 text-[11px] text-zinc-400">
            <span className="h-1.5 w-1.5 rounded-full bg-[#10B981] shrink-0" />
            <span className="truncate">Followed Rules</span>
          </div>
          <div
            className={`font-num text-base font-bold mt-1 leading-tight truncate ${
              followed.netPnlDollar < 0 ? 'text-[#F43F5E]' : 'text-[#10B981]'
            }`}
          >
            <AnimatedNumber
              value={followed.netPnlDollar}
              privacyMode={privacyMode}
              format={(v) => formatMoney(v, currency, privacyMode, { signed: true })}
            />
          </div>
          <div className="font-num text-[11px] text-zinc-300 mt-0.5 truncate">
            {followed.winRate.toFixed(0)}% WR · {followed.avgR >= 0 ? '+' : ''}
            {followed.avgR.toFixed(2)}R
          </div>
          <div className="font-num text-[10px] text-zinc-500">
            {followed.count} {followed.count === 1 ? 'trade' : 'trades'}
          </div>
        </div>

        {/* Right Tile — Broke (Some / Not) */}
        <div className="rounded-xl bg-[#0E0E13] p-2.5 border border-rose-500/25 min-w-0">
          <div className="flex items-center gap-1.5 text-[11px] text-zinc-400">
            <span className="h-1.5 w-1.5 rounded-full bg-[#F43F5E] shrink-0" />
            <span className="truncate">Broke Rules</span>
          </div>
          <div
            className={`font-num text-base font-bold mt-1 leading-tight truncate ${
              broke.netPnlDollar > 0 ? 'text-[#10B981]' : 'text-[#F43F5E]'
            }`}
          >
            <AnimatedNumber
              value={broke.netPnlDollar}
              privacyMode={privacyMode}
              format={(v) => formatMoney(v, currency, privacyMode, { signed: true })}
            />
          </div>
          <div className="font-num text-[11px] text-zinc-300 mt-0.5 truncate">
            {broke.winRate.toFixed(0)}% WR · {broke.avgR >= 0 ? '+' : ''}
            {broke.avgR.toFixed(2)}R
          </div>
          <div className="font-num text-[10px] text-zinc-500">
            {broke.count} {broke.count === 1 ? 'trade' : 'trades'}
          </div>
        </div>
      </div>

      {/* Compact Bottom 1-Line Insight Strip */}
      <div
        className={`rounded-xl bg-[#0E0E13] border border-white/[0.06] py-1.5 px-2.5 text-[11px] leading-snug ${
          broke.count === 0
            ? 'text-emerald-400'
            : broke.netPnlDollar < 0
            ? 'text-rose-400'
            : 'text-zinc-300'
        }`}
      >
        {broke.count === 0
          ? '100% rule compliance so far — keep protecting your edge.'
          : broke.netPnlDollar < 0
          ? `Breaking rules has cost you ${formatMoney(
              Math.abs(broke.netPnlDollar),
              currency,
              privacyMode
            )} (${wrGap.toFixed(0)}% WR gap).`
          : `Followed WR ${followed.winRate.toFixed(0)}% vs. Broke WR ${broke.winRate.toFixed(0)}%.`}
      </div>
    </section>
  );
}

type UtcSessionKey = 'Asia' | 'London' | 'New York' | 'Late / Off-Session';

function getUtcSessionKey(timestampMillis: number): UtcSessionKey {
  const utcHour = new Date(timestampMillis).getUTCHours();
  if (utcHour >= 0 && utcHour < 8) return 'Asia';
  if (utcHour >= 8 && utcHour < 13) return 'London';
  if (utcHour >= 13 && utcHour < 21) return 'New York';
  return 'Late / Off-Session';
}

function getSessionDisplayName(session: UtcSessionKey): string {
  if (session === 'Late / Off-Session') return 'Late / Off-Session';
  return `${session} Session`;
}

function formatCompactSessionClock(timestampMillis: number, tz: SessionTimezone): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  if (tz === 'UTC') {
    const d = new Date(timestampMillis);
    return `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
  }
  if (tz === 'WIB') {
    const wib = new Date(timestampMillis + 7 * 3_600_000);
    return `${pad(wib.getUTCHours())}:${pad(wib.getUTCMinutes())}`;
  }
  const local = new Date(timestampMillis);
  return `${pad(local.getHours())}:${pad(local.getMinutes())}`;
}

interface LiveSessionEdgeCardProps {
  trades: Trade[];
  sessionTimezone: SessionTimezone;
  currency: DisplayCurrency;
  privacyMode: boolean;
}

function LiveSessionEdgeCard({
  trades,
  sessionTimezone,
  currency,
  privacyMode,
}: LiveSessionEdgeCardProps) {
  const [nowMillis, setNowMillis] = useState(() => Date.now());

  useEffect(() => {
    const timer = window.setInterval(() => {
      setNowMillis(Date.now());
    }, 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const activeSession = getUtcSessionKey(nowMillis);
  const clockHHMM = formatCompactSessionClock(nowMillis, sessionTimezone);

  const stats = useMemo(() => {
    const matching = trades.filter(
      (tr) =>
        !tr.isDummy &&
        tr.status !== 'RUN' &&
        getUtcSessionKey(tr.openTimeMillis) === activeSession
    );
    const sessionTrades = matching.length;
    const wins = matching.filter((tr) => tr.pnlDollar > 0).length;
    const sessionWinRate = sessionTrades > 0 ? (wins / sessionTrades) * 100 : 0;
    const sessionNetPnl = matching.reduce((sum, tr) => sum + tr.pnlDollar, 0);

    return {
      sessionTrades,
      sessionWinRate,
      sessionNetPnl,
    };
  }, [trades, activeSession]);

  const edgeBadge =
    stats.sessionTrades >= 3 && stats.sessionWinRate >= 55
      ? {
          label: 'Strong Edge',
          className: 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/20',
        }
      : stats.sessionTrades >= 3 && stats.sessionWinRate < 40
      ? {
          label: 'Caution',
          className: 'bg-rose-500/15 text-rose-400 border border-rose-500/20',
        }
      : {
          label: 'Active',
          className: 'bg-[#22222A] text-zinc-300 border border-white/[0.08]',
        };

  return (
    <section className="rounded-2xl bg-[#141419] border border-white/[0.08] p-3 h-full flex flex-col justify-between gap-2">
      {/* Top Line */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <span
            className="live-dot-pulse inline-flex h-2 w-2 shrink-0 rounded-full bg-emerald-500"
            aria-hidden="true"
          />
          <span
            className="font-num text-[10px] font-semibold uppercase tracking-wider text-zinc-400 whitespace-nowrap"
            title={`Timezone: ${sessionTimezone}`}
          >
            LIVE · {clockHHMM}
          </span>
        </div>

        <span
          className={`px-2 py-0.5 rounded-full text-[10px] font-semibold whitespace-nowrap shrink-0 ${edgeBadge.className}`}
        >
          {edgeBadge.label}
        </span>
      </div>

      {/* Bottom Line */}
      <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5">
        <h2 className="text-sm font-semibold text-[#F4F4F5] truncate">
          {getSessionDisplayName(activeSession)}
        </h2>

        {stats.sessionTrades > 0 ? (
          <div className="font-num text-xs text-zinc-300 flex items-center gap-1 whitespace-nowrap">
            <span>{stats.sessionWinRate.toFixed(0)}% WR</span>
            <span className="text-zinc-600">·</span>
            <span
              className={`font-semibold ${
                stats.sessionNetPnl > 0
                  ? 'text-emerald-400'
                  : stats.sessionNetPnl < 0
                  ? 'text-rose-400'
                  : 'text-zinc-300'
              }`}
            >
              {formatMoney(stats.sessionNetPnl, currency, privacyMode, { signed: true })}
            </span>
          </div>
        ) : (
          <span className="text-[11px] text-zinc-500">No closed trades yet</span>
        )}
      </div>
    </section>
  );
}

type MindsetOption = 'Calm' | 'Tired' | 'FOMO' | 'Tilted';

const MINDSET_OPTIONS: MindsetOption[] = ['Calm', 'Tired', 'FOMO', 'Tilted'];

function getTodayDateKey(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function getMindsetStorageKey(dateKey: string): string {
  return `journal_pre_session_mindset_${dateKey}`;
}

function PreSessionMindsetCard() {
  const todayKey = useMemo(() => getTodayDateKey(), []);
  const [mindset, setMindset] = useState<MindsetOption | null>(() => {
    try {
      const saved = window.localStorage.getItem(getMindsetStorageKey(todayKey));
      if (saved === 'Calm' || saved === 'Tired' || saved === 'FOMO' || saved === 'Tilted') {
        return saved;
      }
    } catch {
      // Ignore storage errors
    }
    return null;
  });

  const handleSelect = (option: MindsetOption) => {
    const next = mindset === option ? null : option;
    setMindset(next);
    try {
      const key = getMindsetStorageKey(todayKey);
      if (next) {
        window.localStorage.setItem(key, next);
      } else {
        window.localStorage.removeItem(key);
      }
    } catch {
      // Ignore storage errors
    }
  };

  const statusMeta =
    mindset === 'Calm'
      ? { label: 'Ready', className: 'text-emerald-400' }
      : mindset === 'Tired'
      ? { label: 'Reduce Risk', className: 'text-amber-400' }
      : mindset === 'FOMO' || mindset === 'Tilted'
      ? { label: 'Do Not Trade', className: 'text-rose-400' }
      : { label: 'Check in', className: 'text-zinc-500' };

  return (
    <section className="rounded-2xl bg-[#141419] border border-white/[0.08] p-3 h-full flex flex-col justify-between gap-2">
      {/* Top Line */}
      <div className="flex items-center justify-between gap-2">
        <span className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
          MINDSET
        </span>
        <span className={`text-[10px] font-semibold whitespace-nowrap ${statusMeta.className}`}>
          {statusMeta.label}
        </span>
      </div>

      {/* 4 Compact 1-Tap Pill Buttons in ONE Row */}
      <div className="grid grid-cols-4 gap-1.5">
        {MINDSET_OPTIONS.map((option) => {
          const isActive = mindset === option;
          const activeStyle =
            option === 'Calm'
              ? 'bg-emerald-500/20 text-emerald-400 border-emerald-500/40'
              : option === 'Tired'
              ? 'bg-amber-500/20 text-amber-400 border-amber-500/40'
              : 'bg-rose-500/20 text-rose-400 border-rose-500/40';

          return (
            <button
              key={option}
              type="button"
              onClick={() => handleSelect(option)}
              className={`tap-press py-1 px-1 text-[11px] font-semibold rounded-lg border transition-all duration-150 cursor-pointer truncate ${
                isActive
                  ? activeStyle
                  : 'bg-[#101015] text-zinc-400 border-white/[0.06] hover:text-zinc-200 hover:border-white/[0.12]'
              }`}
            >
              <motion.span
                key={isActive ? 'active' : 'idle'}
                initial={isActive ? { scale: 0.9 } : false}
                animate={{ scale: 1 }}
                transition={{ duration: 0.16, ease: 'easeOut' }}
                className="inline-block"
              >
                {option}
              </motion.span>
            </button>
          );
        })}
      </div>

      {/* Crisp 1-Line Contextual Warning */}
      {(mindset === 'FOMO' || mindset === 'Tilted') && (
        <div className="text-[11px] text-rose-400 leading-tight">
          Pause 30m — step away from charts before entering.
        </div>
      )}
      {mindset === 'Tired' && (
        <div className="text-[11px] text-amber-400 leading-tight">
          Half risk or skip low-conviction setups.
        </div>
      )}
    </section>
  );
}

export function RulesTab({
  data,
  riskStatus,
  privacyMode,
  onUpdateData,
  onOpenRiskLimitSettings,
  onLogTradeFromChecklist,
}: RulesTabProps) {
  const lang = data.settings.appLanguage;
  const [protocolOpen, setProtocolOpen] = useState(false);
  const [checklistMarket, setChecklistMarket] = useState<MarketType>('FUTURE');

  const futureRules = useMemo(
    () =>
      data.rules
        .filter((r) => r.marketType === 'FUTURE')
        .sort((a, b) => a.orderIndex - b.orderIndex),
    [data.rules]
  );

  const spotRules = useMemo(
    () =>
      data.rules
        .filter((r) => r.marketType === 'SPOT')
        .sort((a, b) => a.orderIndex - b.orderIndex),
    [data.rules]
  );

  const activeChecklistRules = checklistMarket === 'FUTURE' ? futureRules : spotRules;
  const activeChecklistBreaches =
    checklistMarket === 'FUTURE' ? riskStatus.futureBreaches : riskStatus.spotBreaches;

  const activeBreaches = riskStatus.futureBreaches;
  const dailyBreached = activeBreaches.some(
    (b) => b.code === 'DAILY_LOSS' || b.code === 'DAILY_PROFIT'
  );
  const weeklyBreached = activeBreaches.some(
    (b) => b.code === 'WEEKLY_LOSS' || b.code === 'WEEKLY_PROFIT'
  );
  const futuresBreached = activeBreaches.some((b) => b.code === 'MAX_ACTIVE_FUTURES');
  const tradesTodayBreached = activeBreaches.some((b) => b.code === 'MAX_TRADES_TODAY');

  return (
    <div className="space-y-3">
      {/* Collapsible DISCIPLINE PROTOCOL Banner */}
      <div className="rounded-3xl bg-[#141419] border border-white/[0.08] overflow-hidden">
        <button
          type="button"
          onClick={() => setProtocolOpen((v) => !v)}
          className="w-full flex items-center justify-between gap-3 px-4 py-2.5 text-left hover:bg-white/[0.02] transition-colors cursor-pointer"
        >
          <div className="flex items-center gap-2 min-w-0">
            <ShieldCheck className="h-4 w-4 text-zinc-400 shrink-0" />
            <span className="text-xs font-semibold tracking-[0.12em] text-zinc-300 truncate">
              {t(lang, 'disciplineProtocol')}
            </span>
          </div>
          {protocolOpen ? (
            <ChevronUp className="h-4 w-4 text-zinc-500 shrink-0" />
          ) : (
            <ChevronDown className="h-4 w-4 text-zinc-500 shrink-0" />
          )}
        </button>

        {protocolOpen && (
          <div className="px-4 pb-3 pt-1.5 border-t border-white/[0.06] space-y-1.5 text-xs text-zinc-400 leading-relaxed">
            <p>1. Capital preservation precedes every setup. Never override a breached Risk Limit.</p>
            <p>2. Every entry requires pre-defined invalidation, position sizing, and checklist verification.</p>
            <p>3. Accept outcomes neutrally; grade the process, not the PnL of a single trade.</p>
          </div>
        )}
      </div>

      {/* Risk Limit Section */}
      <section className="space-y-2">
        <div className="flex items-center gap-2 px-1">
          <h2 className="text-sm font-semibold text-[#F4F4F5]">{t(lang, 'riskLimit')}</h2>
          {activeBreaches.length === 0 ? (
            <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-400 font-num text-[10px] font-semibold">
              {t(lang, 'safe')}
            </span>
          ) : (
            <span className="px-2 py-0.5 rounded-full bg-rose-500/15 text-rose-400 font-num text-[10px] font-semibold">
              {activeBreaches.length} {t(lang, 'alert')}
            </span>
          )}
        </div>

        {/* Live Consecutive-Loss Cool-Down Timer */}
        {riskStatus.cooldownRemainingMs > 0 && (
          <div className="w-fit max-w-full inline-flex items-center gap-4 rounded-full bg-amber-500/[0.05] border border-white/[0.06] px-4 py-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-amber-500/15 text-amber-400">
                <Clock className="h-4 w-4" />
              </div>
              <div className="min-w-0">
                <div className="text-xs font-semibold text-amber-300">
                  Loss Cool-Down Active ({riskStatus.consecutiveLosses} consecutive losses)
                </div>
                <div className="text-[11px] text-zinc-400">
                  Mandatory pause before next entry to prevent tilt trading.
                </div>
              </div>
            </div>
            <div className="text-amber-400 font-mono font-bold text-xs tabular-nums shrink-0">
              {formatCountdown(riskStatus.cooldownRemainingMs)}
            </div>
          </div>
        )}

        {/* Unified 4-Column Desktop / 2x2 Mobile KPI Strip (clickable -> Settings -> Risk Limit) */}
        <KpiSheenBar className="rounded-2xl bg-[#1A1A20] border border-white/[0.10] grid grid-cols-2 lg:grid-cols-4 lg:divide-x divide-white/[0.08] overflow-hidden">
          {/* Daily PnL */}
          <button
            type="button"
            onClick={onOpenRiskLimitSettings}
            className={`p-4 text-left hover:bg-[#202028] transition-colors cursor-pointer min-w-0 border-b border-r border-white/[0.08] lg:border-b-0 lg:border-r-0 ${
              dailyBreached ? 'bg-rose-500/[0.06] ring-1 ring-inset ring-rose-500/35' : ''
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs text-zinc-400">{t(lang, 'dailyPnl')}</span>
              <span className="font-num text-[11px] text-zinc-500">
                -{data.settings.dailyLossLimitPct}% / +{data.settings.dailyProfitLimitPct}%
              </span>
            </div>
            <div
              className={`font-num text-lg font-bold mt-1 leading-tight ${
                riskStatus.dailyPnlPct > 0
                  ? 'text-emerald-400'
                  : riskStatus.dailyPnlPct < 0
                  ? 'text-rose-400'
                  : 'text-[#F4F4F5]'
              }`}
            >
              {formatPercent(riskStatus.dailyPnlPct)}
            </div>
            <div className="font-num text-[11px] text-zinc-500 mt-0.5">
              {formatMoney(riskStatus.dailyPnlDollar, data.settings.displayCurrency, privacyMode, {
                signed: true,
              })}
            </div>
          </button>

          {/* Weekly PnL */}
          <button
            type="button"
            onClick={onOpenRiskLimitSettings}
            className={`p-4 text-left hover:bg-[#202028] transition-colors cursor-pointer min-w-0 border-b border-white/[0.08] lg:border-b-0 ${
              weeklyBreached ? 'bg-rose-500/[0.06] ring-1 ring-inset ring-rose-500/35' : ''
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs text-zinc-400">{t(lang, 'weeklyPnl')}</span>
              <span className="font-num text-[11px] text-zinc-500">
                -{data.settings.weeklyLossLimitPct}% / +{data.settings.weeklyProfitLimitPct}%
              </span>
            </div>
            <div
              className={`font-num text-lg font-bold mt-1 leading-tight ${
                riskStatus.weeklyPnlPct > 0
                  ? 'text-emerald-400'
                  : riskStatus.weeklyPnlPct < 0
                  ? 'text-rose-400'
                  : 'text-[#F4F4F5]'
              }`}
            >
              {formatPercent(riskStatus.weeklyPnlPct)}
            </div>
            <div className="font-num text-[11px] text-zinc-500 mt-0.5">
              {formatMoney(riskStatus.weeklyPnlDollar, data.settings.displayCurrency, privacyMode, {
                signed: true,
              })}
            </div>
          </button>

          {/* Active Futures */}
          <button
            type="button"
            onClick={onOpenRiskLimitSettings}
            className={`p-4 text-left hover:bg-[#202028] transition-colors cursor-pointer min-w-0 border-r border-white/[0.08] lg:border-r-0 ${
              futuresBreached ? 'bg-rose-500/[0.06] ring-1 ring-inset ring-rose-500/35' : ''
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs text-zinc-400">{t(lang, 'activeFutures')}</span>
              <span className="font-num text-[11px] text-zinc-500">
                Max {data.settings.maxActiveFutures}
              </span>
            </div>
            <div
              className={`font-num text-lg font-bold mt-1 leading-tight ${
                futuresBreached ? 'text-rose-400' : 'text-[#F4F4F5]'
              }`}
            >
              {riskStatus.activeFuturesCount}{' '}
              <span className="text-xs font-normal text-zinc-500">
                / {data.settings.maxActiveFutures}
              </span>
            </div>
            <div className="mt-1.5 h-1 w-full rounded-full bg-[#262630] overflow-hidden">
              <motion.div
                initial={{ scaleX: 0 }}
                animate={{ scaleX: 1 }}
                transition={{ duration: 0.45, ease: obsidianEase }}
                className={`h-full rounded-full transition-[width,background-color] duration-300 ease-out ${
                  futuresBreached ? 'bg-rose-500' : 'bg-[#F4F4F5]'
                }`}
                style={{
                  transformOrigin: 'left',
                  width: `${Math.min(
                    100,
                    data.settings.maxActiveFutures > 0
                      ? (riskStatus.activeFuturesCount / data.settings.maxActiveFutures) * 100
                      : 0
                  )}%`,
                }}
              />
            </div>
          </button>

          {/* Trades Today */}
          <button
            type="button"
            onClick={onOpenRiskLimitSettings}
            className={`p-4 text-left hover:bg-[#202028] transition-colors cursor-pointer min-w-0 ${
              tradesTodayBreached ? 'bg-rose-500/[0.06] ring-1 ring-inset ring-rose-500/35' : ''
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs text-zinc-400">{t(lang, 'tradesToday')}</span>
              <span className="font-num text-[11px] text-zinc-500">
                Max {data.settings.maxTradesPerDay}
              </span>
            </div>
            <div
              className={`font-num text-lg font-bold mt-1 leading-tight ${
                tradesTodayBreached ? 'text-rose-400' : 'text-[#F4F4F5]'
              }`}
            >
              {riskStatus.tradesTodayCount}{' '}
              <span className="text-xs font-normal text-zinc-500">
                / {data.settings.maxTradesPerDay}
              </span>
            </div>
            <div className="mt-1.5 h-1 w-full rounded-full bg-[#262630] overflow-hidden">
              <motion.div
                initial={{ scaleX: 0 }}
                animate={{ scaleX: 1 }}
                transition={{ duration: 0.45, delay: 0.05, ease: obsidianEase }}
                className={`h-full rounded-full transition-[width,background-color] duration-300 ease-out ${
                  tradesTodayBreached ? 'bg-rose-500' : 'bg-[#F4F4F5]'
                }`}
                style={{
                  transformOrigin: 'left',
                  width: `${Math.min(
                    100,
                    data.settings.maxTradesPerDay > 0
                      ? (riskStatus.tradesTodayCount / data.settings.maxTradesPerDay) * 100
                      : 0
                  )}%`,
                }}
              />
            </div>
          </button>
        </KpiSheenBar>
      </section>

      {/* Flexible Row Layout: Auto-Fit Pre-Trade Checklist (left) + Compact Right Column */}
      <div className="flex flex-col lg:flex-row lg:items-start gap-3">
        <div className="w-full lg:w-fit lg:min-w-[340px] lg:max-w-[58%] shrink-0 h-fit">
          <UnifiedChecklistCard
            marketType={checklistMarket}
            onChangeMarketType={setChecklistMarket}
            rules={activeChecklistRules}
            breaches={activeChecklistBreaches}
            lang={lang}
            onUpdateData={onUpdateData}
            onLogTradeFromChecklist={onLogTradeFromChecklist}
          />
        </div>

        <div className="flex-1 min-w-0 flex flex-col gap-3">
          {/* Row 1: Compact Live Session + Pre-Session Mindset (1-Tap) */}
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-3">
            <LiveSessionEdgeCard
              trades={data.trades}
              sessionTimezone={data.settings.sessionTimezone}
              currency={data.settings.displayCurrency}
              privacyMode={privacyMode}
            />
            <PreSessionMindsetCard />
          </div>

          <SystemDisciplineCard trades={data.trades} />

          <CostOfBreakingRulesCard
            trades={data.trades}
            currency={data.settings.displayCurrency}
            privacyMode={privacyMode}
          />
        </div>
      </div>
    </div>
  );
}
