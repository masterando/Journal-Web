import React, { useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ChevronRight,
  Clock,
  Cloud,
  CloudDownload,
  CloudUpload,
  Coins,
  Database,
  Download,
  Eye,
  EyeOff,
  Globe,
  HardDrive,
  KeyRound,
  Lock,
  LogOut,
  Percent,
  Plus,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  Tag,
  Trash2,
  Upload,
  Zap,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import {
  AiCoachStyle,
  getLocalCustomGeminiKey,
  setLocalCustomGeminiKey,
} from '../services/aiCoach';
import { firebaseDatabaseId, isFirebaseConfigured } from '../services/firebase';
import {
  AppLanguage,
  DisplayCurrency,
  JournalDataV9,
  JournalSettings,
  SessionTimezone,
  SettingsSubPage,
} from '../types/journal';
import { formatCountdown, formatDateTime } from '../utils/format';
import { t } from '../utils/i18n';
import {
  createEmptyFreshData,
  exportTradesToCsv,
  importTradesFromCsv,
  normalizeBackupData,
  STORAGE_KEY,
  uid,
} from '../utils/storage';
import { AccountsCapitalManager } from './AccountsCapitalManager';
import { JournalLogo } from './JournalLogo';

export interface CloudSyncControls {
  user: User | null;
  autoSync: boolean;
  isSyncing: boolean;
  lastSyncedAtMillis: number | null;
  syncStatusMessage: string | null;
  syncError: string | null;
  onToggleAutoSync: () => void;
  onSignInGoogle: () => Promise<void>;
  onSignOutGoogle: () => Promise<void>;
  onSyncNow: () => Promise<void>;
  onRestoreCloud: () => Promise<void>;
}

interface SettingsViewProps {
  data: JournalDataV9;
  initialSubPage: SettingsSubPage;
  privacyMode: boolean;
  nowMillis: number;
  cloudSync: CloudSyncControls;
  onTogglePrivacy: () => void;
  onBack: () => void;
  onUpdateData: (updater: (prev: JournalDataV9) => JournalDataV9) => void;
}

const LOCK_DURATION_MS = 24 * 60 * 60 * 1000;

export function SettingsView({
  data,
  initialSubPage,
  privacyMode,
  nowMillis,
  cloudSync,
  onTogglePrivacy,
  onBack,
  onUpdateData,
}: SettingsViewProps) {
  const lang = data.settings.appLanguage;
  const [subPage, setSubPage] = useState<SettingsSubPage>(initialSubPage);
  const [signOutConfirmOpen, setSignOutConfirmOpen] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);

  // Local-only Custom Gemini API Key state (never stored in JournalDataV9 or Firestore payloadJson)
  const [customKeyDraft, setCustomKeyDraft] = useState(() => getLocalCustomGeminiKey());
  const [showCustomKey, setShowCustomKey] = useState(false);
  const [hasSavedCustomKey, setHasSavedCustomKey] = useState(() => Boolean(getLocalCustomGeminiKey()));

  // Risk Limit form draft + 24h lock check
  const [riskDraft, setRiskDraft] = useState(() => ({
    defaultRiskPercent: String(data.settings.defaultRiskPercent),
    dailyLossLimitPct: String(data.settings.dailyLossLimitPct),
    dailyProfitLimitPct: String(data.settings.dailyProfitLimitPct),
    weeklyLossLimitPct: String(data.settings.weeklyLossLimitPct),
    weeklyProfitLimitPct: String(data.settings.weeklyProfitLimitPct),
    maxActiveFutures: String(data.settings.maxActiveFutures),
    maxTradesPerDay: String(data.settings.maxTradesPerDay),
    consecutiveLossesForCooldown: String(data.settings.consecutiveLossesForCooldown),
    cooldownHoursAfterLosses: String(data.settings.cooldownHoursAfterLosses),
  }));
  const [confirmRiskSave, setConfirmRiskSave] = useState(false);

  const lockRemainingMs = useMemo(() => {
    const savedAt = data.settings.lastRiskLimitSavedAtMillis || 0;
    if (!savedAt) return 0;
    return Math.max(0, savedAt + LOCK_DURATION_MS - nowMillis);
  }, [data.settings.lastRiskLimitSavedAtMillis, nowMillis]);
  const isRiskEditLocked = lockRemainingMs > 0;

  // Scalp settings draft
  const [scalpRPT, setScalpRPT] = useState(String(data.settings.scalpRiskPercent));
  const [scalpLev, setScalpLev] = useState(String(data.settings.scalpLeverage));
  const [newScalpItem, setNewScalpItem] = useState('');

  // Fees draft
  const [makerFee, setMakerFee] = useState(String(data.settings.defaultMakerFeePct));
  const [takerFee, setTakerFee] = useState(String(data.settings.defaultTakerFeePct));

  // Tags & Strategies draft
  const [newStrategy, setNewStrategy] = useState('');
  const [newTag, setNewTag] = useState('');

  // Backup/Restore & Storage Reset state
  const [statusBanner, setStatusBanner] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [resetModalOpen, setResetModalOpen] = useState(false);
  const [resetInput, setResetInput] = useState('');
  const jsonInputRef = useRef<HTMLInputElement>(null);
  const csvInputRef = useRef<HTMLInputElement>(null);

  const updateSettings = (patch: Partial<JournalSettings>) => {
    onUpdateData((prev) => ({
      ...prev,
      settings: { ...prev.settings, ...patch },
    }));
  };

  const handleConfirmSaveRiskLimit = () => {
    updateSettings({
      defaultRiskPercent: Math.max(0.1, Number(riskDraft.defaultRiskPercent) || 1),
      dailyLossLimitPct: Math.max(0, Number(riskDraft.dailyLossLimitPct) || 0),
      dailyProfitLimitPct: Math.max(0, Number(riskDraft.dailyProfitLimitPct) || 0),
      weeklyLossLimitPct: Math.max(0, Number(riskDraft.weeklyLossLimitPct) || 0),
      weeklyProfitLimitPct: Math.max(0, Number(riskDraft.weeklyProfitLimitPct) || 0),
      maxActiveFutures: Math.max(0, Math.round(Number(riskDraft.maxActiveFutures) || 0)),
      maxTradesPerDay: Math.max(0, Math.round(Number(riskDraft.maxTradesPerDay) || 0)),
      consecutiveLossesForCooldown: Math.max(
        0,
        Math.round(Number(riskDraft.consecutiveLossesForCooldown) || 0)
      ),
      cooldownHoursAfterLosses: Math.max(0, Number(riskDraft.cooldownHoursAfterLosses) || 0),
      lastRiskLimitSavedAtMillis: Date.now(),
    });
    setConfirmRiskSave(false);
  };

  const handleSaveScalpBasics = () => {
    updateSettings({
      scalpRiskPercent: Math.max(0.1, Number(scalpRPT) || 1),
      scalpLeverage: Math.max(1, Math.round(Number(scalpLev) || 50)),
    });
    setStatusBanner({ type: 'ok', text: 'Scalp parameters updated.' });
    setTimeout(() => setStatusBanner(null), 2500);
  };

  const handleAddScalpChecklist = () => {
    const clean = newScalpItem.trim();
    if (!clean) return;
    updateSettings({
      scalpChecklistItems: [...data.settings.scalpChecklistItems, clean],
    });
    setNewScalpItem('');
  };

  const handleRemoveScalpChecklist = (idx: number) => {
    updateSettings({
      scalpChecklistItems: data.settings.scalpChecklistItems.filter((_, i) => i !== idx),
    });
  };

  const handleSaveFees = () => {
    updateSettings({
      defaultMakerFeePct: Math.max(0, Number(makerFee) || 0),
      defaultTakerFeePct: Math.max(0, Number(takerFee) || 0),
    });
    setStatusBanner({ type: 'ok', text: 'Default fee schedule saved.' });
    setTimeout(() => setStatusBanner(null), 2500);
  };

  const handleExportJson = () => {
    const payload: JournalDataV9 = { ...data, version: 9, exportedAt: Date.now() };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `journal-backup-v9-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setStatusBanner({ type: 'ok', text: 'Exported Android-compatible JSON v9 backup.' });
  };

  const handleImportJson = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = normalizeBackupData(JSON.parse(text));
      onUpdateData(() => parsed);
      setStatusBanner({
        type: 'ok',
        text: `Restored JSON v9 backup (${parsed.trades.length} trades, ${parsed.accounts.length} accounts).`,
      });
    } catch {
      setStatusBanner({ type: 'err', text: 'Invalid JSON backup file. Please select a valid v9 export.' });
    }
    e.target.value = '';
  };

  const handleExportCsv = () => {
    const csv = exportTradesToCsv(data.trades);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `journal-trades-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    setStatusBanner({ type: 'ok', text: `Exported ${data.trades.length} trades to CSV.` });
  };

  const handleImportCsv = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const defaultAccId = data.accounts[0]?.id ?? 'acc_main';
      const maxNum = data.trades.reduce((m, tr) => Math.max(m, tr.tradeNumber), 0);
      const imported = importTradesFromCsv(text, defaultAccId, maxNum + 1);
      if (imported.length === 0) {
        setStatusBanner({ type: 'err', text: 'No valid trade rows found in CSV.' });
      } else {
        onUpdateData((prev) => ({ ...prev, trades: [...prev.trades, ...imported] }));
        setStatusBanner({ type: 'ok', text: `Imported ${imported.length} trades from CSV.` });
      }
    } catch {
      setStatusBanner({ type: 'err', text: 'Failed to parse CSV file.' });
    }
    e.target.value = '';
  };

  const handleResetAllData = () => {
    if (resetInput.trim() !== 'RESET') return;
    onUpdateData(() => createEmptyFreshData());
    setResetInput('');
    setResetModalOpen(false);
    setStatusBanner({ type: 'ok', text: 'All journal data has been reset.' });
  };

  const storageSizeKb = useMemo(() => {
    const raw = localStorage.getItem(STORAGE_KEY) ?? '';
    return (new Blob([raw]).size / 1024).toFixed(1);
  }, [data]);

  const pageTitle = () => {
    switch (subPage) {
      case 'RISK_LIMIT':
        return t(lang, 'riskLimit');
      case 'SCALP':
        return t(lang, 'scalpSettings');
      case 'FEES':
        return t(lang, 'defaultFees');
      case 'ACCOUNTS':
      case 'AI_COACH_CAPITAL':
        return 'AI Coach & Capital';
      case 'TAGS_STRATEGIES':
        return t(lang, 'tagsAndStrategies');
      case 'BACKUP':
        return t(lang, 'backupAndRestore');
      case 'STORAGE':
        return t(lang, 'storageAndCleanup');
      default:
        return t(lang, 'settings');
    }
  };

  const handleSaveCustomGeminiKey = () => {
    setLocalCustomGeminiKey(customKeyDraft);
    const saved = Boolean(customKeyDraft.trim());
    setHasSavedCustomKey(saved);
    setStatusBanner({
      type: 'ok',
      text: saved
        ? 'Local Custom Gemini API Key saved on this browser only (never synced to Cloud).'
        : 'Cleared local Custom Gemini API Key override.',
    });
    setTimeout(() => setStatusBanner(null), 3000);
  };

  const handleClearCustomGeminiKey = () => {
    setCustomKeyDraft('');
    setLocalCustomGeminiKey('');
    setHasSavedCustomKey(false);
    setStatusBanner({ type: 'ok', text: 'Cleared local Custom Gemini API Key override.' });
    setTimeout(() => setStatusBanner(null), 2500);
  };

  const handleGoogleSignInClick = async () => {
    setAuthBusy(true);
    setStatusBanner(null);
    try {
      await cloudSync.onSignInGoogle();
    } catch (err) {
      setStatusBanner({
        type: 'err',
        text: err instanceof Error ? err.message : 'Google Sign-In failed.',
      });
    } finally {
      setAuthBusy(false);
    }
  };

  const handleConfirmSignOut = async () => {
    setSignOutConfirmOpen(false);
    setAuthBusy(true);
    try {
      await cloudSync.onSignOutGoogle();
      setStatusBanner({ type: 'ok', text: 'Signed out of Google Cloud Sync.' });
    } catch (err) {
      setStatusBanner({
        type: 'err',
        text: err instanceof Error ? err.message : 'Sign-out failed.',
      });
    } finally {
      setAuthBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#09090B] text-[#F4F4F5] px-4 py-5 sm:py-8">
      <div className="mx-auto max-w-2xl space-y-5">
        {/* Top Navigation Row */}
        <div className="flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => (subPage === 'HOME' ? onBack() : setSubPage('HOME'))}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-full bg-[#141417] border border-white/[0.08] text-xs font-medium text-zinc-300 hover:text-white cursor-pointer"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            {subPage === 'HOME' ? t(lang, 'back') : t(lang, 'settings')}
          </button>
          <h1 className="text-base font-semibold text-[#F4F4F5]">{pageTitle()}</h1>
          <div className="w-16" />
        </div>

        {statusBanner && (
          <div
            className={`rounded-2xl px-4 py-3 text-xs font-medium border ${
              statusBanner.type === 'ok'
                ? 'bg-emerald-500/10 border-emerald-500/25 text-emerald-300'
                : 'bg-rose-500/10 border-rose-500/25 text-rose-300'
            }`}
          >
            {statusBanner.text}
          </div>
        )}

        {/* ==================== HOME VERTICAL LIST ==================== */}
        {subPage === 'HOME' && (
          <div className="space-y-6">
            {/* Google Profile & Cloud Sync Bento Card at top of Settings */}
            <section className="bento-card p-5 space-y-4">
              {cloudSync.user ? (
                <>
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3.5 min-w-0">
                      {cloudSync.user.photoURL ? (
                        <img
                          src={cloudSync.user.photoURL}
                          alt={cloudSync.user.displayName || 'Google Profile'}
                          referrerPolicy="no-referrer"
                          className="h-11 w-11 rounded-2xl object-cover border border-white/[0.1] shrink-0"
                        />
                      ) : (
                        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[#1D1D22] text-sm font-bold text-[#F4F4F5]">
                          {(cloudSync.user.displayName || cloudSync.user.email || 'U')
                            .slice(0, 1)
                            .toUpperCase()}
                        </div>
                      )}
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-[#F4F4F5] truncate">
                          {cloudSync.user.displayName || 'Google Trader'}
                        </div>
                        <div className="text-xs text-zinc-400 truncate">
                          {cloudSync.user.email}
                        </div>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => setSignOutConfirmOpen(true)}
                      disabled={authBusy}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#1D1D22] text-xs font-medium text-zinc-300 hover:text-rose-400 transition-colors shrink-0 cursor-pointer"
                    >
                      <LogOut className="h-3.5 w-3.5" />
                      Sign Out
                    </button>
                  </div>

                  {/* Auto Cloud Sync Toggle */}
                  <div className="flex items-center justify-between pt-3 border-t border-white/[0.06] gap-3">
                    <div>
                      <div className="text-sm font-medium text-[#F4F4F5]">Auto Cloud Sync</div>
                      <div className="text-xs text-zinc-500">
                        {cloudSync.lastSyncedAtMillis
                          ? `Last synced ${formatDateTime(cloudSync.lastSyncedAtMillis)}`
                          : '2-way sync with Android Firestore (3s debounce)'}
                      </div>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={cloudSync.autoSync}
                      onClick={cloudSync.onToggleAutoSync}
                      className={`w-11 h-6 rounded-full transition-colors p-0.5 shrink-0 cursor-pointer ${
                        cloudSync.autoSync ? 'bg-[#F4F4F5]' : 'bg-[#27272E]'
                      }`}
                    >
                      <span
                        className={`block h-5 w-5 rounded-full transition-transform ${
                          cloudSync.autoSync
                            ? 'translate-x-5 bg-[#09090B]'
                            : 'translate-x-0 bg-zinc-400'
                        }`}
                      />
                    </button>
                  </div>

                  {/* Sync Now & Restore Cloud actions */}
                  <div className="grid grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      disabled={cloudSync.isSyncing}
                      onClick={cloudSync.onSyncNow}
                      className="inline-flex items-center justify-center gap-1.5 py-2.5 px-3.5 rounded-2xl bg-[#F4F4F5] text-[#09090B] text-xs font-semibold hover:bg-white disabled:opacity-50 transition-colors cursor-pointer"
                    >
                      {cloudSync.isSyncing ? (
                        <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <CloudUpload className="h-3.5 w-3.5" />
                      )}
                      {cloudSync.isSyncing ? 'Syncing...' : 'Sync Now'}
                    </button>

                    <button
                      type="button"
                      disabled={cloudSync.isSyncing}
                      onClick={cloudSync.onRestoreCloud}
                      className="inline-flex items-center justify-center gap-1.5 py-2.5 px-3.5 rounded-2xl bg-[#1D1D22] text-[#F4F4F5] text-xs font-semibold hover:bg-[#272730] disabled:opacity-50 transition-colors cursor-pointer"
                    >
                      <CloudDownload className="h-3.5 w-3.5" />
                      Restore Cloud
                    </button>
                  </div>

                  {(cloudSync.syncError || cloudSync.syncStatusMessage) && (
                    <div
                      className={`text-xs rounded-xl px-3 py-2 ${
                        cloudSync.syncError
                          ? 'bg-rose-500/10 text-rose-300 border border-rose-500/20'
                          : 'bg-[#09090B] text-zinc-400 border border-white/[0.06]'
                      }`}
                    >
                      {cloudSync.syncError || cloudSync.syncStatusMessage}
                    </div>
                  )}
                </>
              ) : (
                <div className="space-y-4">
                  <div className="flex items-center gap-3.5">
                    <JournalLogo size={56} />
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-[#F4F4F5]">
                        Google Profile &amp; Cloud Sync
                      </div>
                      <p className="text-xs text-zinc-400 mt-0.5 leading-relaxed">
                        Sign in to enable 2-way Firestore sync with your Android Journal backup.
                      </p>
                      <div className="font-num text-[10px] text-zinc-500 mt-1 truncate">
                        DB: {firebaseDatabaseId}
                      </div>
                    </div>
                  </div>

                  {!isFirebaseConfigured && (
                    <div className="rounded-2xl bg-[#09090B] border border-white/[0.06] px-3.5 py-2.5 text-[11px] text-zinc-400 leading-relaxed">
                      Firebase Web env vars (<span className="font-num text-zinc-300">VITE_FIREBASE_*</span>) are not configured yet. Local journal mode remains fully active.
                    </div>
                  )}

                  <button
                    type="button"
                    disabled={authBusy}
                    onClick={handleGoogleSignInClick}
                    className="w-full inline-flex items-center justify-center gap-2 py-3 px-4 rounded-2xl bg-[#F4F4F5] text-[#09090B] text-xs font-semibold hover:bg-white disabled:opacity-50 transition-colors cursor-pointer"
                  >
                    <Cloud className="h-4 w-4" />
                    {authBusy ? 'Connecting...' : 'Sign in with Google'}
                  </button>
                </div>
              )}
            </section>

            {/* Sign Out Confirmation Modal */}
            {signOutConfirmOpen && (
              <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
                <div className="w-full max-w-sm rounded-3xl bg-[#141417] border border-white/[0.1] p-6 space-y-4">
                  <h3 className="text-base font-semibold text-[#F4F4F5]">Sign Out of Google?</h3>
                  <p className="text-xs text-zinc-400 leading-relaxed">
                    Your local trades will stay saved on this browser, and automatic cloud sync will pause until you sign back in.
                  </p>
                  <div className="flex gap-2.5 pt-1">
                    <button
                      type="button"
                      onClick={() => setSignOutConfirmOpen(false)}
                      className="flex-1 py-2.5 rounded-2xl bg-[#1D1D22] text-xs font-medium text-zinc-300 cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={handleConfirmSignOut}
                      className="flex-1 py-2.5 rounded-2xl bg-rose-500 text-white text-xs font-semibold hover:bg-rose-600 cursor-pointer"
                    >
                      Sign Out
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* TRADING & AI */}
            <section className="space-y-2.5">
              <div className="px-2 text-[11px] font-semibold tracking-[0.12em] text-zinc-500">
                {t(lang, 'tradingAndAi')}
              </div>
              <div className="bento-card divide-y divide-white/[0.06] overflow-hidden">
                <button
                  type="button"
                  onClick={() => setSubPage('RISK_LIMIT')}
                  className="w-full flex items-center justify-between px-5 py-4 hover:bg-white/[0.02] transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-3.5">
                    <ShieldAlert className="h-4 w-4 text-zinc-400" />
                    <div className="text-left">
                      <div className="text-sm font-medium text-[#F4F4F5]">{t(lang, 'riskLimit')}</div>
                      <div className="text-xs text-zinc-500">
                        {isRiskEditLocked
                          ? `Locked · ${formatCountdown(lockRemainingMs)}`
                          : `Daily ±${data.settings.dailyLossLimitPct}% · Max ${data.settings.maxTradesPerDay}/day`}
                      </div>
                    </div>
                  </div>
                  <ChevronRight className="h-4 w-4 text-zinc-600" />
                </button>

                <button
                  type="button"
                  onClick={() => setSubPage('SCALP')}
                  className="w-full flex items-center justify-between px-5 py-4 hover:bg-white/[0.02] transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-3.5">
                    <Zap className="h-4 w-4 text-zinc-400" />
                    <div className="text-left">
                      <div className="text-sm font-medium text-[#F4F4F5]">{t(lang, 'scalpSettings')}</div>
                      <div className="text-xs text-zinc-500">
                        {data.settings.scalpRiskPercent}% RPT · {data.settings.scalpLeverage}x ·{' '}
                        {data.settings.scalpChecklistItems.length} checks
                      </div>
                    </div>
                  </div>
                  <ChevronRight className="h-4 w-4 text-zinc-600" />
                </button>

                <button
                  type="button"
                  onClick={() => setSubPage('FEES')}
                  className="w-full flex items-center justify-between px-5 py-4 hover:bg-white/[0.02] transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-3.5">
                    <Percent className="h-4 w-4 text-zinc-400" />
                    <div className="text-left">
                      <div className="text-sm font-medium text-[#F4F4F5]">{t(lang, 'defaultFees')}</div>
                      <div className="text-xs text-zinc-500">
                        Maker {data.settings.defaultMakerFeePct}% · Taker {data.settings.defaultTakerFeePct}%
                      </div>
                    </div>
                  </div>
                  <ChevronRight className="h-4 w-4 text-zinc-600" />
                </button>

                <button
                  type="button"
                  onClick={() => setSubPage('AI_COACH_CAPITAL')}
                  className="w-full flex items-center justify-between px-5 py-4 hover:bg-white/[0.02] transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-3.5">
                    <Sparkles className="h-4 w-4 text-zinc-400" />
                    <div className="text-left">
                      <div className="text-sm font-medium text-[#F4F4F5]">
                        AI Coach &amp; Capital
                      </div>
                      <div className="text-xs text-zinc-500">
                        Style: {data.settings.aiCoachStyle || 'BALANCED'} · {data.accounts.length}{' '}
                        accounts
                      </div>
                    </div>
                  </div>
                  <ChevronRight className="h-4 w-4 text-zinc-600" />
                </button>

                <button
                  type="button"
                  onClick={() => setSubPage('TAGS_STRATEGIES')}
                  className="w-full flex items-center justify-between px-5 py-4 hover:bg-white/[0.02] transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-3.5">
                    <Tag className="h-4 w-4 text-zinc-400" />
                    <div className="text-left">
                      <div className="text-sm font-medium text-[#F4F4F5]">
                        {t(lang, 'tagsAndStrategies')}
                      </div>
                      <div className="text-xs text-zinc-500">
                        {data.strategies.length} strategies · {data.tradeTags.length} tags
                      </div>
                    </div>
                  </div>
                  <ChevronRight className="h-4 w-4 text-zinc-600" />
                </button>
              </div>
            </section>

            {/* PREFERENCES */}
            <section className="space-y-2.5">
              <div className="px-2 text-[11px] font-semibold tracking-[0.12em] text-zinc-500">
                {t(lang, 'preferences')}
              </div>
              <div className="bento-card divide-y divide-white/[0.06] overflow-hidden">
                {/* Language */}
                <div className="flex items-center justify-between px-5 py-3.5 gap-3">
                  <div className="flex items-center gap-3.5">
                    <Globe className="h-4 w-4 text-zinc-400" />
                    <span className="text-sm font-medium text-[#F4F4F5]">{t(lang, 'language')}</span>
                  </div>
                  <div className="inline-flex rounded-full bg-[#1D1D22] p-1">
                    {(['EN', 'ID'] as AppLanguage[]).map((l) => (
                      <button
                        key={l}
                        type="button"
                        onClick={() => updateSettings({ appLanguage: l })}
                        className={`px-3 py-1 rounded-full text-xs font-semibold transition-colors cursor-pointer ${
                          data.settings.appLanguage === l
                            ? 'bg-[#F4F4F5] text-[#09090B]'
                            : 'text-zinc-400'
                        }`}
                      >
                        {l}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Currency */}
                <div className="flex items-center justify-between px-5 py-3.5 gap-3">
                  <div className="flex items-center gap-3.5">
                    <Coins className="h-4 w-4 text-zinc-400" />
                    <span className="text-sm font-medium text-[#F4F4F5]">{t(lang, 'currency')}</span>
                  </div>
                  <div className="inline-flex rounded-full bg-[#1D1D22] p-1">
                    {(['USD', 'USDT', 'IDR'] as DisplayCurrency[]).map((cur) => (
                      <button
                        key={cur}
                        type="button"
                        onClick={() => updateSettings({ displayCurrency: cur })}
                        className={`px-2.5 py-1 rounded-full font-num text-xs font-semibold transition-colors cursor-pointer ${
                          data.settings.displayCurrency === cur
                            ? 'bg-[#F4F4F5] text-[#09090B]'
                            : 'text-zinc-400'
                        }`}
                      >
                        {cur}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Privacy Mode */}
                <div className="flex items-center justify-between px-5 py-3.5 gap-3">
                  <div className="flex items-center gap-3.5">
                    <Eye className="h-4 w-4 text-zinc-400" />
                    <div>
                      <div className="text-sm font-medium text-[#F4F4F5]">{t(lang, 'privacyMode')}</div>
                      <div className="text-xs text-zinc-500">Mask balances and PnL amounts</div>
                    </div>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={privacyMode}
                    onClick={onTogglePrivacy}
                    className={`w-11 h-6 rounded-full transition-colors p-0.5 cursor-pointer ${
                      privacyMode ? 'bg-[#F4F4F5]' : 'bg-[#27272E]'
                    }`}
                  >
                    <span
                      className={`block h-5 w-5 rounded-full transition-transform ${
                        privacyMode
                          ? 'translate-x-5 bg-[#09090B]'
                          : 'translate-x-0 bg-zinc-400'
                      }`}
                    />
                  </button>
                </div>

                {/* Session Timezone */}
                <div className="flex items-center justify-between px-5 py-3.5 gap-3">
                  <div className="flex items-center gap-3.5">
                    <Clock className="h-4 w-4 text-zinc-400" />
                    <span className="text-sm font-medium text-[#F4F4F5]">
                      {t(lang, 'sessionTimezone')}
                    </span>
                  </div>
                  <div className="inline-flex rounded-full bg-[#1D1D22] p-1">
                    {(['LOCAL', 'WIB', 'UTC'] as SessionTimezone[]).map((tz) => (
                      <button
                        key={tz}
                        type="button"
                        onClick={() => updateSettings({ sessionTimezone: tz })}
                        className={`px-2.5 py-1 rounded-full font-num text-xs font-semibold transition-colors cursor-pointer ${
                          data.settings.sessionTimezone === tz
                            ? 'bg-[#F4F4F5] text-[#09090B]'
                            : 'text-zinc-400'
                        }`}
                      >
                        {tz}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </section>

            {/* DATA & STORAGE */}
            <section className="space-y-2.5">
              <div className="px-2 text-[11px] font-semibold tracking-[0.12em] text-zinc-500">
                {t(lang, 'dataAndStorage')}
              </div>
              <div className="bento-card divide-y divide-white/[0.06] overflow-hidden">
                <button
                  type="button"
                  onClick={() => setSubPage('BACKUP')}
                  className="w-full flex items-center justify-between px-5 py-4 hover:bg-white/[0.02] transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-3.5">
                    <Database className="h-4 w-4 text-zinc-400" />
                    <div className="text-left">
                      <div className="text-sm font-medium text-[#F4F4F5]">
                        {t(lang, 'backupAndRestore')}
                      </div>
                      <div className="text-xs text-zinc-500">Android JSON v9 &amp; CSV import/export</div>
                    </div>
                  </div>
                  <ChevronRight className="h-4 w-4 text-zinc-600" />
                </button>

                <button
                  type="button"
                  onClick={() => setSubPage('STORAGE')}
                  className="w-full flex items-center justify-between px-5 py-4 hover:bg-white/[0.02] transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-3.5">
                    <HardDrive className="h-4 w-4 text-zinc-400" />
                    <div className="text-left">
                      <div className="text-sm font-medium text-[#F4F4F5]">
                        {t(lang, 'storageAndCleanup')}
                      </div>
                      <div className="text-xs text-zinc-500 font-num">{storageSizeKb} KB used</div>
                    </div>
                  </div>
                  <ChevronRight className="h-4 w-4 text-zinc-600" />
                </button>
              </div>
            </section>
          </div>
        )}

        {/* ==================== RISK LIMIT SUBPAGE ==================== */}
        {subPage === 'RISK_LIMIT' && (
          <div className="space-y-4">
            {isRiskEditLocked && (
              <div className="bento-card p-4 border-amber-500/30 bg-amber-500/[0.06] flex items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                  <Lock className="h-4 w-4 text-amber-400 shrink-0" />
                  <div>
                    <div className="text-sm font-semibold text-amber-300">24-Hour Discipline Lock Active</div>
                    <div className="text-xs text-zinc-400">
                      Risk limits cannot be loosened until the cooldown expires.
                    </div>
                  </div>
                </div>
                <div className="font-num text-base font-bold text-amber-400 shrink-0">
                  {formatCountdown(lockRemainingMs)}
                </div>
              </div>
            )}

            <div className="bento-card p-5 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs text-zinc-400 mb-1.5">Default Risk Per Trade (%)</label>
                  <input
                    type="number"
                    step="0.1"
                    disabled={isRiskEditLocked}
                    value={riskDraft.defaultRiskPercent}
                    onChange={(e) => setRiskDraft((d) => ({ ...d, defaultRiskPercent: e.target.value }))}
                    className="obsidian-input font-num w-full px-3.5 py-2.5 text-sm disabled:opacity-50"
                  />
                </div>
                <div>
                  <label className="block text-xs text-zinc-400 mb-1.5">Max Active Futures</label>
                  <input
                    type="number"
                    step="1"
                    disabled={isRiskEditLocked}
                    value={riskDraft.maxActiveFutures}
                    onChange={(e) => setRiskDraft((d) => ({ ...d, maxActiveFutures: e.target.value }))}
                    className="obsidian-input font-num w-full px-3.5 py-2.5 text-sm disabled:opacity-50"
                  />
                </div>
                <div>
                  <label className="block text-xs text-zinc-400 mb-1.5">Daily Loss Limit (%)</label>
                  <input
                    type="number"
                    step="0.5"
                    disabled={isRiskEditLocked}
                    value={riskDraft.dailyLossLimitPct}
                    onChange={(e) => setRiskDraft((d) => ({ ...d, dailyLossLimitPct: e.target.value }))}
                    className="obsidian-input font-num w-full px-3.5 py-2.5 text-sm disabled:opacity-50"
                  />
                </div>
                <div>
                  <label className="block text-xs text-zinc-400 mb-1.5">Daily Profit Cap (%)</label>
                  <input
                    type="number"
                    step="0.5"
                    disabled={isRiskEditLocked}
                    value={riskDraft.dailyProfitLimitPct}
                    onChange={(e) => setRiskDraft((d) => ({ ...d, dailyProfitLimitPct: e.target.value }))}
                    className="obsidian-input font-num w-full px-3.5 py-2.5 text-sm disabled:opacity-50"
                  />
                </div>
                <div>
                  <label className="block text-xs text-zinc-400 mb-1.5">Weekly Loss Limit (%)</label>
                  <input
                    type="number"
                    step="0.5"
                    disabled={isRiskEditLocked}
                    value={riskDraft.weeklyLossLimitPct}
                    onChange={(e) => setRiskDraft((d) => ({ ...d, weeklyLossLimitPct: e.target.value }))}
                    className="obsidian-input font-num w-full px-3.5 py-2.5 text-sm disabled:opacity-50"
                  />
                </div>
                <div>
                  <label className="block text-xs text-zinc-400 mb-1.5">Weekly Profit Cap (%)</label>
                  <input
                    type="number"
                    step="0.5"
                    disabled={isRiskEditLocked}
                    value={riskDraft.weeklyProfitLimitPct}
                    onChange={(e) => setRiskDraft((d) => ({ ...d, weeklyProfitLimitPct: e.target.value }))}
                    className="obsidian-input font-num w-full px-3.5 py-2.5 text-sm disabled:opacity-50"
                  />
                </div>
                <div>
                  <label className="block text-xs text-zinc-400 mb-1.5">Max Trades Per Day</label>
                  <input
                    type="number"
                    step="1"
                    disabled={isRiskEditLocked}
                    value={riskDraft.maxTradesPerDay}
                    onChange={(e) => setRiskDraft((d) => ({ ...d, maxTradesPerDay: e.target.value }))}
                    className="obsidian-input font-num w-full px-3.5 py-2.5 text-sm disabled:opacity-50"
                  />
                </div>
                <div>
                  <label className="block text-xs text-zinc-400 mb-1.5">Consecutive Losses for Cool-Down</label>
                  <input
                    type="number"
                    step="1"
                    disabled={isRiskEditLocked}
                    value={riskDraft.consecutiveLossesForCooldown}
                    onChange={(e) =>
                      setRiskDraft((d) => ({ ...d, consecutiveLossesForCooldown: e.target.value }))
                    }
                    className="obsidian-input font-num w-full px-3.5 py-2.5 text-sm disabled:opacity-50"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs text-zinc-400 mb-1.5">Cool-Down Duration (Hours)</label>
                  <input
                    type="number"
                    step="0.5"
                    disabled={isRiskEditLocked}
                    value={riskDraft.cooldownHoursAfterLosses}
                    onChange={(e) =>
                      setRiskDraft((d) => ({ ...d, cooldownHoursAfterLosses: e.target.value }))
                    }
                    className="obsidian-input font-num w-full px-3.5 py-2.5 text-sm disabled:opacity-50"
                  />
                </div>
              </div>

              <button
                type="button"
                disabled={isRiskEditLocked}
                onClick={() => setConfirmRiskSave(true)}
                className="w-full py-3 rounded-2xl bg-[#F4F4F5] text-[#09090B] text-sm font-semibold hover:bg-white disabled:opacity-40 cursor-pointer"
              >
                {isRiskEditLocked
                  ? `Locked for ${formatCountdown(lockRemainingMs)}`
                  : 'Save Risk Limits'}
              </button>
            </div>

            {/* Save Confirmation Popup */}
            {confirmRiskSave && (
              <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
                <div className="w-full max-w-sm rounded-3xl bg-[#141417] border border-white/[0.1] p-6 space-y-4">
                  <h3 className="text-base font-semibold text-[#F4F4F5]">Lock Risk Limits for 24h?</h3>
                  <p className="text-xs text-zinc-400 leading-relaxed">
                    Once saved, these Risk Limit parameters will be strictly locked for{' '}
                    <span className="text-[#F4F4F5] font-semibold">24 hours</span> to protect you from impulsive rule changes mid-session.
                  </p>
                  <div className="flex gap-2.5 pt-1">
                    <button
                      type="button"
                      onClick={() => setConfirmRiskSave(false)}
                      className="flex-1 py-2.5 rounded-2xl bg-[#1D1D22] text-xs font-medium text-zinc-300 cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={handleConfirmSaveRiskLimit}
                      className="flex-1 py-2.5 rounded-2xl bg-[#F4F4F5] text-[#09090B] text-xs font-semibold cursor-pointer"
                    >
                      Confirm &amp; Lock
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* ==================== SCALP SETTINGS ==================== */}
        {subPage === 'SCALP' && (
          <div className="space-y-4">
            <div className="bento-card p-5 flex items-center justify-between gap-4">
              <div className="min-w-0">
                <div className="text-sm font-semibold text-[#F4F4F5]">Navigation Shortcut</div>
                <div className="text-xs text-zinc-400 mt-0.5">
                  Show ⚡ ScalpTrade button in sidebar &amp; bottom dock
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={data.settings.showScalpShortcut !== false}
                aria-label="Show ScalpTrade Shortcut in Navigation"
                onClick={() =>
                  updateSettings({
                    showScalpShortcut: !(data.settings.showScalpShortcut !== false),
                  })
                }
                className={`shrink-0 w-11 h-6 rounded-full transition-colors p-0.5 cursor-pointer ${
                  data.settings.showScalpShortcut !== false ? 'bg-[#F4F4F5]' : 'bg-[#27272E]'
                }`}
              >
                <span
                  className={`block h-5 w-5 rounded-full transition-transform ${
                    data.settings.showScalpShortcut !== false
                      ? 'translate-x-5 bg-[#09090B]'
                      : 'translate-x-0 bg-zinc-400'
                  }`}
                />
              </button>
            </div>

            <div className="bento-card p-5 space-y-4">
              <div className="grid grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs text-zinc-400 mb-1.5">Scalp Risk % (RPT)</label>
                  <input
                    type="number"
                    step="0.1"
                    value={scalpRPT}
                    onChange={(e) => setScalpRPT(e.target.value)}
                    className="obsidian-input font-num w-full px-3.5 py-2.5 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs text-zinc-400 mb-1.5">Scalp Leverage (x)</label>
                  <input
                    type="number"
                    step="1"
                    value={scalpLev}
                    onChange={(e) => setScalpLev(e.target.value)}
                    className="obsidian-input font-num w-full px-3.5 py-2.5 text-sm"
                  />
                </div>
              </div>
              <button
                type="button"
                onClick={handleSaveScalpBasics}
                className="w-full py-2.5 rounded-2xl bg-[#F4F4F5] text-[#09090B] text-xs font-semibold hover:bg-white cursor-pointer"
              >
                Save Scalp Defaults
              </button>
            </div>

            <div className="bento-card p-5 space-y-4">
              <h3 className="text-sm font-semibold text-[#F4F4F5]">Custom Pre-Scalp Checklist</h3>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={newScalpItem}
                  onChange={(e) => setNewScalpItem(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && handleAddScalpChecklist()}
                  placeholder="e.g. Volume Spike"
                  className="obsidian-input flex-1 px-3.5 py-2 text-sm"
                />
                <button
                  type="button"
                  onClick={handleAddScalpChecklist}
                  className="inline-flex items-center gap-1 px-4 py-2 rounded-2xl bg-[#F4F4F5] text-[#09090B] text-xs font-semibold cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" /> Add
                </button>
              </div>

              <div className="divide-y divide-white/[0.06]">
                {data.settings.scalpChecklistItems.map((item, idx) => (
                  <div key={`${item}_${idx}`} className="flex items-center justify-between py-2.5">
                    <span className="text-sm text-[#F4F4F5]">{item}</span>
                    <button
                      type="button"
                      onClick={() => handleRemoveScalpChecklist(idx)}
                      className="p-1.5 rounded-lg text-zinc-500 hover:text-rose-400 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* ==================== DEFAULT FEES ==================== */}
        {subPage === 'FEES' && (
          <div className="bento-card p-5 space-y-4">
            <div className="grid grid-cols-2 gap-3.5">
              <div>
                <label className="block text-xs text-zinc-400 mb-1.5">Default Maker Fee (%)</label>
                <input
                  type="number"
                  step="0.005"
                  value={makerFee}
                  onChange={(e) => setMakerFee(e.target.value)}
                  className="obsidian-input font-num w-full px-3.5 py-2.5 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs text-zinc-400 mb-1.5">Default Taker Fee (%)</label>
                <input
                  type="number"
                  step="0.005"
                  value={takerFee}
                  onChange={(e) => setTakerFee(e.target.value)}
                  className="obsidian-input font-num w-full px-3.5 py-2.5 text-sm"
                />
              </div>
            </div>

            <div className="flex items-center justify-between py-2 border-t border-white/[0.06]">
              <div>
                <div className="text-sm font-medium text-[#F4F4F5]">Auto-Fill Fee on Close</div>
                <div className="text-xs text-zinc-500">
                  Pre-calculate exchange fees during Quick Close and Partial TP
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={data.settings.autoFillFeeOnClose}
                onClick={() => updateSettings({ autoFillFeeOnClose: !data.settings.autoFillFeeOnClose })}
                className={`w-11 h-6 rounded-full transition-colors p-0.5 cursor-pointer ${
                  data.settings.autoFillFeeOnClose ? 'bg-[#F4F4F5]' : 'bg-[#27272E]'
                }`}
              >
                <span
                  className={`block h-5 w-5 rounded-full transition-transform ${
                    data.settings.autoFillFeeOnClose
                      ? 'translate-x-5 bg-[#09090B]'
                      : 'translate-x-0 bg-zinc-400'
                  }`}
                />
              </button>
            </div>

            <button
              type="button"
              onClick={handleSaveFees}
              className="w-full py-2.5 rounded-2xl bg-[#F4F4F5] text-[#09090B] text-xs font-semibold hover:bg-white cursor-pointer"
            >
              Save Fee Settings
            </button>
          </div>
        )}

        {/* ==================== AI COACH & CAPITAL (FULLSCREEN) ==================== */}
        {(subPage === 'ACCOUNTS' || subPage === 'AI_COACH_CAPITAL') && (
          <div className="space-y-5">
            {/* AI Coach Style & Local Custom Gemini API Key Override */}
            <div className="bento-card p-5 space-y-5">
              <div className="flex items-center gap-2.5">
                <Sparkles className="h-4 w-4 text-[#F4F4F5]" />
                <h3 className="text-sm font-semibold text-[#F4F4F5]">Gemini 4 Hydrogen AI Coach</h3>
              </div>

              <div>
                <label className="block text-xs text-zinc-400 mb-2">Coaching Style</label>
                <div className="grid grid-cols-3 gap-2">
                  {(['STRICT', 'BALANCED', 'CONCISE'] as AiCoachStyle[]).map((style) => {
                    const active = (data.settings.aiCoachStyle || 'BALANCED').toUpperCase() === style;
                    return (
                      <button
                        key={style}
                        type="button"
                        onClick={() => updateSettings({ aiCoachStyle: style })}
                        className={`py-2.5 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
                          active
                            ? 'bg-[#F4F4F5] text-[#09090B]'
                            : 'bg-[#1D1D22] text-zinc-400 hover:text-zinc-200'
                        }`}
                      >
                        {style}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="pt-4 border-t border-white/[0.06] space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs text-zinc-400 flex items-center gap-1.5">
                    <KeyRound className="h-3.5 w-3.5" />
                    Custom Gemini API Key (Optional · Local Only)
                  </label>
                  {hasSavedCustomKey && (
                    <span className="font-num text-[10px] text-emerald-400">Override Active</span>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <div className="relative flex-1">
                    <input
                      type={showCustomKey ? 'text' : 'password'}
                      value={customKeyDraft}
                      onChange={(e) => setCustomKeyDraft(e.target.value)}
                      placeholder="Leave blank to use built-in server key"
                      autoComplete="off"
                      className="obsidian-input font-num w-full pl-3.5 pr-10 py-2.5 text-xs"
                    />
                    <button
                      type="button"
                      onClick={() => setShowCustomKey((v) => !v)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-zinc-500 hover:text-zinc-200 cursor-pointer"
                      aria-label={showCustomKey ? 'Hide key' : 'Show key'}
                    >
                      {showCustomKey ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={handleSaveCustomGeminiKey}
                    className="px-4 py-2.5 rounded-xl bg-[#F4F4F5] text-[#09090B] text-xs font-semibold hover:bg-white cursor-pointer shrink-0"
                  >
                    Save
                  </button>
                  {hasSavedCustomKey && (
                    <button
                      type="button"
                      onClick={handleClearCustomGeminiKey}
                      className="px-3 py-2.5 rounded-xl bg-[#1D1D22] text-zinc-400 hover:text-rose-400 text-xs font-medium cursor-pointer shrink-0"
                    >
                      Clear
                    </button>
                  )}
                </div>

                <p className="text-[11px] text-zinc-500 leading-relaxed">
                  Stored strictly in this browser&apos;s isolated local storage and excluded from Firestore cloud sync and JSON backups.
                </p>
              </div>
            </div>

            {/* Accounts & Capital */}
            <AccountsCapitalManager
              data={data}
              privacyMode={privacyMode}
              mode="fullscreen"
              onUpdateData={onUpdateData}
            />
          </div>
        )}

        {/* ==================== TAGS & STRATEGIES ==================== */}
        {subPage === 'TAGS_STRATEGIES' && (
          <div className="space-y-4">
            <div className="bento-card p-5 space-y-3.5">
              <h3 className="text-sm font-semibold text-[#F4F4F5]">Strategies</h3>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={newStrategy}
                  onChange={(e) => setNewStrategy(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && newStrategy.trim()) {
                      onUpdateData((prev) => ({
                        ...prev,
                        strategies: [...prev.strategies, { id: uid('str'), name: newStrategy.trim() }],
                      }));
                      setNewStrategy('');
                    }
                  }}
                  placeholder="Add strategy..."
                  className="obsidian-input flex-1 px-3.5 py-2 text-sm"
                />
                <button
                  type="button"
                  onClick={() => {
                    if (!newStrategy.trim()) return;
                    onUpdateData((prev) => ({
                      ...prev,
                      strategies: [...prev.strategies, { id: uid('str'), name: newStrategy.trim() }],
                    }));
                    setNewStrategy('');
                  }}
                  className="px-4 py-2 rounded-2xl bg-[#F4F4F5] text-[#09090B] text-xs font-semibold cursor-pointer"
                >
                  Add
                </button>
              </div>
              <div className="divide-y divide-white/[0.06]">
                {data.strategies.map((s) => (
                  <div key={s.id} className="flex items-center justify-between py-2.5">
                    <span className="text-sm text-[#F4F4F5]">{s.name}</span>
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateData((prev) => ({
                          ...prev,
                          strategies: prev.strategies.filter((item) => item.id !== s.id),
                        }))
                      }
                      className="p-1.5 rounded-lg text-zinc-500 hover:text-rose-400 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </div>

            <div className="bento-card p-5 space-y-3.5">
              <h3 className="text-sm font-semibold text-[#F4F4F5]">Custom Trade Tags</h3>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={newTag}
                  onChange={(e) => setNewTag(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && newTag.trim()) {
                      onUpdateData((prev) => ({
                        ...prev,
                        tradeTags: [...prev.tradeTags, { id: uid('tag'), name: newTag.trim() }],
                      }));
                      setNewTag('');
                    }
                  }}
                  placeholder="Add tag..."
                  className="obsidian-input flex-1 px-3.5 py-2 text-sm"
                />
                <button
                  type="button"
                  onClick={() => {
                    if (!newTag.trim()) return;
                    onUpdateData((prev) => ({
                      ...prev,
                      tradeTags: [...prev.tradeTags, { id: uid('tag'), name: newTag.trim() }],
                    }));
                    setNewTag('');
                  }}
                  className="px-4 py-2 rounded-2xl bg-[#F4F4F5] text-[#09090B] text-xs font-semibold cursor-pointer"
                >
                  Add
                </button>
              </div>
              <div className="divide-y divide-white/[0.06]">
                {data.tradeTags.map((tg) => (
                  <div key={tg.id} className="flex items-center justify-between py-2.5">
                    <span className="text-sm text-[#F4F4F5]">#{tg.name}</span>
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateData((prev) => ({
                          ...prev,
                          tradeTags: prev.tradeTags.filter((item) => item.id !== tg.id),
                        }))
                      }
                      className="p-1.5 rounded-lg text-zinc-500 hover:text-rose-400 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* ==================== BACKUP & RESTORE ==================== */}
        {subPage === 'BACKUP' && (
          <div className="space-y-4">
            <div className="bento-card p-5 space-y-3.5">
              <div>
                <h3 className="text-sm font-semibold text-[#F4F4F5]">Full JSON Backup (Schema v9)</h3>
                <p className="text-xs text-zinc-400 mt-1">
                  100% compatible with the Journal Android app. Includes accounts, capital flows, rules, trades, MTM updates, partial exits, and settings.
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={handleExportJson}
                  className="inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-2xl bg-[#F4F4F5] text-[#09090B] text-xs font-semibold hover:bg-white cursor-pointer"
                >
                  <Download className="h-4 w-4" />
                  Export JSON v9
                </button>
                <button
                  type="button"
                  onClick={() => jsonInputRef.current?.click()}
                  className="inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-2xl bg-[#1D1D22] text-[#F4F4F5] text-xs font-semibold hover:bg-[#27272F] cursor-pointer"
                >
                  <Upload className="h-4 w-4" />
                  Import JSON v9
                </button>
                <input
                  ref={jsonInputRef}
                  type="file"
                  accept="application/json,.json"
                  onChange={handleImportJson}
                  className="hidden"
                />
              </div>
            </div>

            <div className="bento-card p-5 space-y-3.5">
              <div>
                <h3 className="text-sm font-semibold text-[#F4F4F5]">Trades CSV</h3>
                <p className="text-xs text-zinc-400 mt-1">
                  Export or append trades using spreadsheet-compatible CSV format.
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={handleExportCsv}
                  className="inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-2xl bg-[#1D1D22] text-[#F4F4F5] text-xs font-semibold hover:bg-[#27272F] cursor-pointer"
                >
                  <Download className="h-4 w-4" />
                  Export CSV
                </button>
                <button
                  type="button"
                  onClick={() => csvInputRef.current?.click()}
                  className="inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-2xl bg-[#1D1D22] text-[#F4F4F5] text-xs font-semibold hover:bg-[#27272F] cursor-pointer"
                >
                  <Upload className="h-4 w-4" />
                  Import CSV
                </button>
                <input
                  ref={csvInputRef}
                  type="file"
                  accept=".csv,text/csv"
                  onChange={handleImportCsv}
                  className="hidden"
                />
              </div>
            </div>
          </div>
        )}

        {/* ==================== STORAGE & CLEAN-UP ==================== */}
        {subPage === 'STORAGE' && (
          <div className="space-y-4">
            <div className="bento-card p-5 space-y-3">
              <h3 className="text-sm font-semibold text-[#F4F4F5]">Local Storage Footprint</h3>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-1">
                <div>
                  <div className="text-[11px] text-zinc-500">Storage</div>
                  <div className="font-num text-sm font-semibold text-[#F4F4F5] mt-0.5">
                    {storageSizeKb} KB
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-zinc-500">Trades</div>
                  <div className="font-num text-sm font-semibold text-[#F4F4F5] mt-0.5">
                    {data.trades.length}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-zinc-500">MTM Logs</div>
                  <div className="font-num text-sm font-semibold text-[#F4F4F5] mt-0.5">
                    {data.mtmUpdates.length}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-zinc-500">Partials</div>
                  <div className="font-num text-sm font-semibold text-[#F4F4F5] mt-0.5">
                    {data.partialExits.length}
                  </div>
                </div>
              </div>
            </div>

            <div className="bento-card p-5 border-rose-500/20 space-y-3">
              <h3 className="text-sm font-semibold text-rose-400">Danger Zone</h3>
              <p className="text-xs text-zinc-400 leading-relaxed">
                Resetting wipes all accounts, trades, checklists, MTM history, and restores default settings. Export a JSON v9 backup first.
              </p>
              <button
                type="button"
                onClick={() => setResetModalOpen(true)}
                className="px-4 py-2.5 rounded-2xl bg-rose-500/15 text-rose-400 border border-rose-500/25 text-xs font-semibold hover:bg-rose-500/25 cursor-pointer"
              >
                Reset All Data
              </button>
            </div>

            {resetModalOpen && (
              <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4">
                <div className="w-full max-w-sm rounded-3xl bg-[#141417] border border-rose-500/25 p-6 space-y-4">
                  <h3 className="text-base font-semibold text-rose-400">Reset All Data</h3>
                  <p className="text-xs text-zinc-400 leading-relaxed">
                    Type <span className="font-num font-bold text-[#F4F4F5]">RESET</span> below to permanently erase all local journal records.
                  </p>
                  <div>
                    <label className="block text-xs text-zinc-400 mb-1.5">Confirmation</label>
                    <input
                      type="text"
                      value={resetInput}
                      onChange={(e) => setResetInput(e.target.value)}
                      placeholder="RESET"
                      className="obsidian-input font-num w-full px-3.5 py-2.5 text-sm uppercase"
                      autoFocus
                    />
                  </div>
                  <div className="flex gap-2.5">
                    <button
                      type="button"
                      onClick={() => {
                        setResetModalOpen(false);
                        setResetInput('');
                      }}
                      className="flex-1 py-2.5 rounded-2xl bg-[#1D1D22] text-xs font-medium text-zinc-300 cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={resetInput.trim() !== 'RESET'}
                      onClick={handleResetAllData}
                      className="flex-1 py-2.5 rounded-2xl bg-rose-500 text-white text-xs font-semibold disabled:opacity-35 cursor-pointer"
                    >
                      Erase Everything
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
