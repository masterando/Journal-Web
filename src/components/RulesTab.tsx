import { useMemo, useState } from 'react';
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
  JournalDataV9,
  MarketType,
  RiskBreach,
  RiskStatus,
  RuleItem,
} from '../types/journal';
import { formatCountdown, formatMoney, formatPercent } from '../utils/format';
import { t } from '../utils/i18n';
import { uid } from '../utils/storage';

interface RulesTabProps {
  data: JournalDataV9;
  riskStatus: RiskStatus;
  privacyMode: boolean;
  onUpdateData: (updater: (prev: JournalDataV9) => JournalDataV9) => void;
  onOpenRiskLimitSettings: () => void;
  onLogTradeFromChecklist: (market: MarketType) => void;
}

interface ChecklistCardProps {
  marketType: MarketType;
  title: string;
  rules: RuleItem[];
  breaches: RiskBreach[];
  lang: AppLanguage;
  onUpdateData: (updater: (prev: JournalDataV9) => JournalDataV9) => void;
  onLogTradeFromChecklist: (market: MarketType) => void;
}

function ChecklistCard({
  marketType,
  title,
  rules,
  breaches,
  lang,
  onUpdateData,
  onLogTradeFromChecklist,
}: ChecklistCardProps) {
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
    <section className="bento-card overflow-hidden flex flex-col h-full">
      <div className="p-4 pb-3.5 space-y-3">
        {/* Title + N/M Pill on Left, Edit / Reset / + Add on Right */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <h2 className="text-base font-semibold text-[#F4F4F5] truncate">{title}</h2>
            <span
              className={`px-2.5 py-0.5 rounded-full font-num text-[11px] font-semibold shrink-0 ${
                allChecked
                  ? 'bg-emerald-500/15 text-emerald-400'
                  : 'bg-[#1D1D22] text-zinc-300'
              }`}
            >
              {checkedCount}/{totalCount}
            </span>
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
                  : 'bg-[#1D1D22] text-zinc-400 hover:text-[#F4F4F5]'
              }`}
              title={editMode ? 'Finish editing' : `Edit ${title}`}
              aria-label={`Toggle edit mode for ${title}`}
            >
              <Pencil className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={handleResetChecklist}
              className="p-2 rounded-xl bg-[#1D1D22] text-zinc-400 hover:text-[#F4F4F5] transition-colors cursor-pointer"
              title="Reset checks"
              aria-label={`Reset ${title}`}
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
        <div className="h-1 w-full rounded-full bg-[#1D1D22] overflow-hidden">
          <div
            className={`h-full rounded-full transition-all duration-300 ${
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
            className="p-2 rounded-xl bg-[#1D1D22] text-zinc-400 hover:text-white cursor-pointer"
            aria-label="Cancel add rule"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Clean Divider-Separated Checklist Rows */}
      <div className="flex-1 flex flex-col">
        {rules.length === 0 ? (
          <div className="flex-1 flex items-center justify-center px-5 py-8 text-center text-xs text-zinc-500 border-t border-white/[0.06]">
            <span>
              No {marketType === 'FUTURE' ? 'Future' : 'Spot'} rules configured yet. Tap{' '}
              <span className="text-zinc-300 font-medium">+ Add</span> to build your checklist.
            </span>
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
                      <div
                        className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md border transition-colors ${
                          rule.isChecked
                            ? 'bg-emerald-500 border-emerald-500 text-[#09090B]'
                            : 'border-white/20 bg-transparent'
                        }`}
                      >
                        {rule.isChecked && <Check className="h-3.5 w-3.5 stroke-[3]" />}
                      </div>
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
                            ? 'text-zinc-500 line-through'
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
                        className="p-1.5 rounded-lg bg-[#1D1D22] text-zinc-400 hover:text-white disabled:opacity-30 cursor-pointer"
                        aria-label="Move rule up"
                      >
                        <ArrowUp className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === rules.length - 1}
                        onClick={() => handleMoveRule(idx, 1)}
                        className="p-1.5 rounded-lg bg-[#1D1D22] text-zinc-400 hover:text-white disabled:opacity-30 cursor-pointer"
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
                        className="p-1.5 rounded-lg bg-[#1D1D22] text-zinc-400 hover:text-white cursor-pointer"
                        aria-label="Edit rule text"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteRule(rule.id)}
                        className="p-1.5 rounded-lg bg-[#1D1D22] text-zinc-400 hover:text-rose-400 cursor-pointer"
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
      {allRulesPassedAndSafe && (
        <div className="p-3.5 border-t border-white/[0.06] bg-emerald-500/[0.04]">
          <button
            type="button"
            onClick={() => onLogTradeFromChecklist(marketType)}
            className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-emerald-500 text-[#09090B] text-sm font-semibold hover:bg-emerald-400 transition-colors cursor-pointer"
          >
            All Rules Passed · Log {marketType === 'FUTURE' ? 'Future' : 'Spot'}
            <ArrowRight className="h-4 w-4" />
          </button>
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
  const [mobileChecklistMarket, setMobileChecklistMarket] = useState<MarketType>('FUTURE');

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
    <div className="space-y-4">
      {/* Collapsible DISCIPLINE PROTOCOL Banner */}
      <div className="bento-card overflow-hidden">
        <button
          type="button"
          onClick={() => setProtocolOpen((v) => !v)}
          className="w-full flex items-center justify-between gap-3 px-5 py-3.5 text-left hover:bg-white/[0.02] transition-colors cursor-pointer"
        >
          <div className="flex items-center gap-2.5 min-w-0">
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
          <div className="px-5 pb-4 pt-1 border-t border-white/[0.06] space-y-2 text-xs text-zinc-400 leading-relaxed">
            <p>1. Capital preservation precedes every setup. Never override a breached Risk Limit.</p>
            <p>2. Every entry requires pre-defined invalidation, position sizing, and checklist verification.</p>
            <p>3. Accept outcomes neutrally; grade the process, not the PnL of a single trade.</p>
          </div>
        )}
      </div>

      {/* Risk Limit Section */}
      <section className="space-y-3">
        <div className="flex items-center gap-2.5 px-1">
          <h2 className="text-base font-semibold text-[#F4F4F5]">{t(lang, 'riskLimit')}</h2>
          {activeBreaches.length === 0 ? (
            <span className="px-2.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-400 font-num text-[11px] font-semibold">
              {t(lang, 'safe')}
            </span>
          ) : (
            <span className="px-2.5 py-0.5 rounded-full bg-rose-500/15 text-rose-400 font-num text-[11px] font-semibold">
              {activeBreaches.length} {t(lang, 'alert')}
            </span>
          )}
        </div>

        {/* Live Consecutive-Loss Cool-Down Timer */}
        {riskStatus.cooldownRemainingMs > 0 && (
          <div className="bento-card p-4 border-amber-500/25 bg-amber-500/[0.05] flex items-center justify-between gap-4">
            <div className="flex items-center gap-3 min-w-0">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-amber-500/15 text-amber-400">
                <Clock className="h-4 w-4" />
              </div>
              <div className="min-w-0">
                <div className="text-sm font-semibold text-amber-300">
                  Loss Cool-Down Active ({riskStatus.consecutiveLosses} consecutive losses)
                </div>
                <div className="text-xs text-zinc-400 mt-0.5">
                  Mandatory pause before next entry to prevent tilt trading.
                </div>
              </div>
            </div>
            <div className="font-num text-lg font-bold text-amber-400 shrink-0">
              {formatCountdown(riskStatus.cooldownRemainingMs)}
            </div>
          </div>
        )}

        {/* 4-Column Desktop / 2x2 Mobile Bento Tiles (clickable -> Settings -> Risk Limit) */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          {/* Daily PnL */}
          <button
            type="button"
            onClick={onOpenRiskLimitSettings}
            className={`bento-card p-3.5 text-left hover:bg-[#18181C] transition-colors cursor-pointer ${
              dailyBreached ? 'border-rose-500/35' : ''
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs text-zinc-400">{t(lang, 'dailyPnl')}</span>
              <span className="font-num text-[11px] text-zinc-500">
                -{data.settings.dailyLossLimitPct}% / +{data.settings.dailyProfitLimitPct}%
              </span>
            </div>
            <div
              className={`font-num text-xl font-bold mt-1.5 ${
                riskStatus.dailyPnlPct > 0
                  ? 'text-emerald-400'
                  : riskStatus.dailyPnlPct < 0
                  ? 'text-rose-400'
                  : 'text-[#F4F4F5]'
              }`}
            >
              {formatPercent(riskStatus.dailyPnlPct)}
            </div>
            <div className="font-num text-xs text-zinc-500 mt-0.5">
              {formatMoney(riskStatus.dailyPnlDollar, data.settings.displayCurrency, privacyMode, {
                signed: true,
              })}
            </div>
          </button>

          {/* Weekly PnL */}
          <button
            type="button"
            onClick={onOpenRiskLimitSettings}
            className={`bento-card p-3.5 text-left hover:bg-[#18181C] transition-colors cursor-pointer ${
              weeklyBreached ? 'border-rose-500/35' : ''
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs text-zinc-400">{t(lang, 'weeklyPnl')}</span>
              <span className="font-num text-[11px] text-zinc-500">
                -{data.settings.weeklyLossLimitPct}% / +{data.settings.weeklyProfitLimitPct}%
              </span>
            </div>
            <div
              className={`font-num text-xl font-bold mt-1.5 ${
                riskStatus.weeklyPnlPct > 0
                  ? 'text-emerald-400'
                  : riskStatus.weeklyPnlPct < 0
                  ? 'text-rose-400'
                  : 'text-[#F4F4F5]'
              }`}
            >
              {formatPercent(riskStatus.weeklyPnlPct)}
            </div>
            <div className="font-num text-xs text-zinc-500 mt-0.5">
              {formatMoney(riskStatus.weeklyPnlDollar, data.settings.displayCurrency, privacyMode, {
                signed: true,
              })}
            </div>
          </button>

          {/* Active Futures */}
          <button
            type="button"
            onClick={onOpenRiskLimitSettings}
            className={`bento-card p-3.5 text-left hover:bg-[#18181C] transition-colors cursor-pointer ${
              futuresBreached ? 'border-rose-500/35' : ''
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs text-zinc-400">{t(lang, 'activeFutures')}</span>
              <span className="font-num text-[11px] text-zinc-500">
                Max {data.settings.maxActiveFutures}
              </span>
            </div>
            <div
              className={`font-num text-xl font-bold mt-1.5 ${
                futuresBreached ? 'text-rose-400' : 'text-[#F4F4F5]'
              }`}
            >
              {riskStatus.activeFuturesCount}{' '}
              <span className="text-sm font-normal text-zinc-500">
                / {data.settings.maxActiveFutures}
              </span>
            </div>
            <div className="mt-2 h-1 w-full rounded-full bg-[#1D1D22] overflow-hidden">
              <div
                className={`h-full rounded-full transition-all ${
                  futuresBreached ? 'bg-rose-500' : 'bg-[#F4F4F5]'
                }`}
                style={{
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
            className={`bento-card p-3.5 text-left hover:bg-[#18181C] transition-colors cursor-pointer ${
              tradesTodayBreached ? 'border-rose-500/35' : ''
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs text-zinc-400">{t(lang, 'tradesToday')}</span>
              <span className="font-num text-[11px] text-zinc-500">
                Max {data.settings.maxTradesPerDay}
              </span>
            </div>
            <div
              className={`font-num text-xl font-bold mt-1.5 ${
                tradesTodayBreached ? 'text-rose-400' : 'text-[#F4F4F5]'
              }`}
            >
              {riskStatus.tradesTodayCount}{' '}
              <span className="text-sm font-normal text-zinc-500">
                / {data.settings.maxTradesPerDay}
              </span>
            </div>
            <div className="mt-2 h-1 w-full rounded-full bg-[#1D1D22] overflow-hidden">
              <div
                className={`h-full rounded-full transition-all ${
                  tradesTodayBreached ? 'bg-rose-500' : 'bg-[#F4F4F5]'
                }`}
                style={{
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
        </div>
      </section>

      {/* Pre-Trade Checklists: Mobile Compact Toggle + Side-by-Side Equal-Height Desktop Bento Cards */}
      <div className="space-y-3">
        {/* Compact Future | Spot toggle strictly for mobile (< lg) */}
        <div className="lg:hidden flex items-center justify-between gap-2 px-1">
          <h2 className="text-base font-semibold text-[#F4F4F5]">
            {t(lang, 'preTradeChecklist')}
          </h2>
          <div className="inline-flex rounded-full bg-[#1D1D22] p-1">
            <button
              type="button"
              onClick={() => setMobileChecklistMarket('FUTURE')}
              className={`px-3 py-1 rounded-full text-xs font-semibold transition-colors cursor-pointer ${
                mobileChecklistMarket === 'FUTURE'
                  ? 'bg-[#F4F4F5] text-[#09090B]'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              {t(lang, 'future')}
            </button>
            <button
              type="button"
              onClick={() => setMobileChecklistMarket('SPOT')}
              className={`px-3 py-1 rounded-full text-xs font-semibold transition-colors cursor-pointer ${
                mobileChecklistMarket === 'SPOT'
                  ? 'bg-[#F4F4F5] text-[#09090B]'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              {t(lang, 'spot')}
            </button>
          </div>
        </div>

        {/* Two independent equal-height Bento cards side by side on desktop (lg:grid-cols-2) */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-stretch">
          <div
            className={
              mobileChecklistMarket === 'FUTURE' ? 'flex flex-col' : 'hidden lg:flex lg:flex-col'
            }
          >
            <ChecklistCard
              marketType="FUTURE"
              title="Future Checklist"
              rules={futureRules}
              breaches={riskStatus.futureBreaches}
              lang={lang}
              onUpdateData={onUpdateData}
              onLogTradeFromChecklist={onLogTradeFromChecklist}
            />
          </div>

          <div
            className={
              mobileChecklistMarket === 'SPOT' ? 'flex flex-col' : 'hidden lg:flex lg:flex-col'
            }
          >
            <ChecklistCard
              marketType="SPOT"
              title="Spot Checklist"
              rules={spotRules}
              breaches={riskStatus.spotBreaches}
              lang={lang}
              onUpdateData={onUpdateData}
              onLogTradeFromChecklist={onLogTradeFromChecklist}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
