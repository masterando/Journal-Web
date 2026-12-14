import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive,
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
  FileJson,
  FileSpreadsheet,
  Globe,
  HardDrive,
  KeyRound,
  LogOut,
  Percent,
  Plus,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  Tag,
  Trash2,
  Upload,
  Wallet,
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
  clearAllImagesFromIdb,
  getIdbImagesTotalBytes,
  isIdbImagePointer,
} from '../utils/imageStore';
import {
  createEmptyFreshData,
  exportTradesToCsv,
  getLocalStorageJournalBytes,
  importTradesFromCsv,
  normalizeBackupData,
  uid,
} from '../utils/storage';
import { exportFullZipBackup, importFullZipBackup } from '../utils/zipBackup';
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
  cooldownRemainingMs?: number;
  cloudSync: CloudSyncControls;
  embedded?: boolean;
  openedFromHome?: boolean;
  onTogglePrivacy: () => void;
  onBack: () => void;
  onUpdateData: (updater: (prev: JournalDataV9) => JournalDataV9) => void;
}

const LOCK_DURATION_MS = 7 * 24 * 3600 * 1000;

export function SettingsView({
  data,
  initialSubPage,
  privacyMode,
  nowMillis,
  cooldownRemainingMs = 0,
  cloudSync,
  embedded = false,
  openedFromHome = true,
  onTogglePrivacy,
  onBack,
  onUpdateData,
}: SettingsViewProps) {
  const lang = data.settings.appLanguage;
  const [subPage, setSubPage] = useState<SettingsSubPage>(initialSubPage);
  const [signOutConfirmOpen, setSignOutConfirmOpen] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);

  useEffect(() => {
    setSubPage(initialSubPage);
    setStatusBanner(null);
  }, [initialSubPage]);

  // Local-only Custom Gemini API Key state (never stored in JournalDataV9 or Firestore payloadJson)
  const [customKeyDraft, setCustomKeyDraft] = useState(() => getLocalCustomGeminiKey());
  const [showCustomKey, setShowCustomKey] = useState(false);
  const [hasSavedCustomKey, setHasSavedCustomKey] = useState(() => Boolean(getLocalCustomGeminiKey()));

  // Risk Limit form draft + 7-day lock check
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
  const isCooldownLocked = cooldownRemainingMs > 0;
  const isRiskLocked = isRiskEditLocked || isCooldownLocked;

  useEffect(() => {
    if (isRiskLocked) {
      setConfirmRiskSave(false);
    }
  }, [isRiskLocked]);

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
  const [zipBusy, setZipBusy] = useState<'export' | 'import' | null>(null);
  const [resetModalOpen, setResetModalOpen] = useState(false);
  const [resetInput, setResetInput] = useState('');
  const zipInputRef = useRef<HTMLInputElement>(null);
  const jsonInputRef = useRef<HTMLInputElement>(null);
  const csvInputRef = useRef<HTMLInputElement>(null);

  const updateSettings = (patch: Partial<JournalSettings>) => {
    onUpdateData((prev) => ({
      ...prev,
      settings: { ...prev.settings, ...patch },
    }));
  };

  const handleConfirmSaveRiskLimit = () => {
    if (isRiskLocked) return;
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

  const handleExportZip = async () => {
    setZipBusy('export');
    setStatusBanner(null);
    try {
      const result = await exportFullZipBackup(data);
      const url = URL.createObjectURL(result.blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = result.filename;
      a.click();
      URL.revokeObjectURL(url);
      setStatusBanner({
        type: 'ok',
        text: `Exported Full ZIP backup (${result.tradeCount} trades, ${result.photoCount} chart ${
          result.photoCount === 1 ? 'photo' : 'photos'
        }).`,
      });
    } catch (err) {
      setStatusBanner({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to create Full ZIP backup.',
      });
    } finally {
      setZipBusy(null);
    }
  };

  const handleImportZip = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setZipBusy('import');
    setStatusBanner(null);
    try {
      const result = await importFullZipBackup(file);
      onUpdateData(() => result.data);
      setStatusBanner({
        type: 'ok',
        text: `Restored Full ZIP backup (${result.tradeCount} trades, ${result.photoCount} chart ${
          result.photoCount === 1 ? 'photo' : 'photos'
        }, ${result.data.accounts.length} accounts).`,
      });
    } catch (err) {
      setStatusBanner({
        type: 'err',
        text:
          err instanceof Error
            ? err.message
            : 'Invalid ZIP backup archive. Ensure it contains a valid v9 backup.json.',
      });
    } finally {
      setZipBusy(null);
      e.target.value = '';
    }
  };

  const handleExportJson = () => {
    const safeTrades = data.trades.map((tr) => {
      const hasIdbBefore = isIdbImagePointer(tr.screenshotPath);
      const hasIdbAfter = isIdbImagePointer(tr.afterScreenshotPath);
      if (!hasIdbBefore && !hasIdbAfter) return tr;
      return {
        ...tr,
        screenshotPath: hasIdbBefore ? '' : tr.screenshotPath,
        afterScreenshotPath: hasIdbAfter ? '' : tr.afterScreenshotPath,
      };
    });
    const payload: JournalDataV9 = {
      ...data,
      trades: safeTrades,
      version: 9,
      exportedAt: Date.now(),
    };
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
    void clearAllImagesFromIdb().then(() => {
      setIdbImagesBytes(0);
    });
    onUpdateData(() => createEmptyFreshData());
    setResetInput('');
    setResetModalOpen(false);
    setStatusBanner({ type: 'ok', text: 'All journal data has been reset.' });
  };

  const [idbImagesBytes, setIdbImagesBytes] = useState<number>(0);

  useEffect(() => {
    let cancelled = false;
    void getIdbImagesTotalBytes().then((bytes) => {
      if (!cancelled) setIdbImagesBytes(bytes);
    });
    return () => {
      cancelled = true;
    };
  }, [data, subPage]);

  const localStorageBytes = useMemo(() => getLocalStorageJournalBytes(), [data]);

  const formatByteSize = (bytes: number): { value: string; unit: 'KB' | 'MB'; label: string } => {
    if (bytes >= 1024 * 1024) {
      const value = (bytes / (1024 * 1024)).toFixed(2);
      return { value, unit: 'MB', label: `${value} MB` };
    }
    const value = (bytes / 1024).toFixed(1);
    return { value, unit: 'KB', label: `${value} KB` };
  };

  const journalDataSize = useMemo(() => formatByteSize(localStorageBytes), [localStorageBytes]);
  const chartPhotosSize = useMemo(() => formatByteSize(idbImagesBytes), [idbImagesBytes]);
  const totalStorageSize = useMemo(
    () => formatByteSize(localStorageBytes + idbImagesBytes),
    [localStorageBytes, idbImagesBytes]
  );

  const embeddedPhotoCount = useMemo(() => {
    let count = 0;
    for (const tr of data.trades) {
      if (
        tr.screenshotPath &&
        (tr.screenshotPath.startsWith('data:image/') || isIdbImagePointer(tr.screenshotPath))
      ) {
        count++;
      }
      if (
        tr.afterScreenshotPath &&
        (tr.afterScreenshotPath.startsWith('data:image/') ||
          isIdbImagePointer(tr.afterScreenshotPath))
      ) {
        count++;
      }
    }
    return count;
  }, [data.trades]);

  const pageTitle = () => {
    switch (subPage) {
      case 'RISK_LIMIT':
        return t(lang, 'riskLimit');
      case 'SCALP':
        return t(lang, 'scalpSettings');
      case 'FEES':
        return t(lang, 'defaultFees');
      case 'ACCOUNTS':
        return 'Accounts & Capital';
      case 'AI_COACH':
        return 'AI Coach';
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

  const showBackToSettingsHome = subPage !== 'HOME' && openedFromHome;
  const isBorderlessPage =
    subPage === 'RISK_LIMIT' ||
    subPage === 'SCALP' ||
    subPage === 'FEES' ||
    subPage === 'ACCOUNTS' ||
    subPage === 'AI_COACH' ||
    subPage === 'TAGS_STRATEGIES' ||
    subPage === 'BACKUP' ||
    subPage === 'STORAGE';

  return (
    <div
      className={
        embedded
          ? 'w-full text-[#F4F4F5] py-3 md:py-0'
          : 'min-h-screen bg-[#09090B] text-[#F4F4F5] px-4 py-5 sm:py-8'
      }
    >
      <div
        className={`mx-auto space-y-5 ${
          isBorderlessPage
            ? 'max-w-6xl w-full px-4 sm:px-6 py-6 sm:py-8'
            : embedded
            ? 'max-w-4xl'
            : 'max-w-2xl'
        }`}
      >
        {/* Top Navigation Row (hidden on borderless desktop sub-pages which render their own top-left header & mobile-only back button) */}
        {!isBorderlessPage && (
          <div className="flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => (showBackToSettingsHome ? setSubPage('HOME') : onBack())}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-full bg-[#1E1E25] border border-white/[0.12] text-xs font-medium text-zinc-300 hover:text-white hover:bg-[#272730] transition-colors cursor-pointer"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              {showBackToSettingsHome ? t(lang, 'settings') : t(lang, 'back')}
            </button>
            <h1 className="text-base font-semibold text-[#F4F4F5]">{pageTitle()}</h1>
            <div className="w-16" />
          </div>
        )}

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
                        {isCooldownLocked
                          ? `Cooldown Locked · ${formatCountdown(cooldownRemainingMs)}`
                          : isRiskEditLocked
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
                  onClick={() => setSubPage('ACCOUNTS')}
                  className="w-full flex items-center justify-between px-5 py-4 hover:bg-white/[0.02] transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-3.5">
                    <Wallet className="h-4 w-4 text-zinc-400" />
                    <div className="text-left">
                      <div className="text-sm font-medium text-[#F4F4F5]">
                        Accounts &amp; Capital
                      </div>
                      <div className="text-xs text-zinc-500">
                        {data.accounts.length} accounts · Starting balance &amp; capital flows
                      </div>
                    </div>
                  </div>
                  <ChevronRight className="h-4 w-4 text-zinc-600" />
                </button>

                <button
                  type="button"
                  onClick={() => setSubPage('AI_COACH')}
                  className="w-full flex items-center justify-between px-5 py-4 hover:bg-white/[0.02] transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-3.5">
                    <Sparkles className="h-4 w-4 text-zinc-400" />
                    <div className="text-left">
                      <div className="text-sm font-medium text-[#F4F4F5]">
                        AI Coach
                      </div>
                      <div className="text-xs text-zinc-500">
                        Style: {data.settings.aiCoachStyle || 'BALANCED'}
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
                      <div className="text-xs text-zinc-500 font-num">
                        {totalStorageSize.label} used
                      </div>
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
          <div>
            {/* Mobile-only Back button */}
            <div className="md:hidden mb-4">
              <button
                type="button"
                onClick={() => (showBackToSettingsHome ? setSubPage('HOME') : onBack())}
                className="inline-flex items-center gap-2 px-3.5 py-2 rounded-full bg-[#1E1E25] border border-white/[0.12] text-xs font-medium text-zinc-300 hover:text-white hover:bg-[#272730] transition-colors cursor-pointer"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                {showBackToSettingsHome ? t(lang, 'settings') : t(lang, 'back')}
              </button>
            </div>

            {/* Top-Left Large Title */}
            <div className="pb-6 border-b border-white/[0.08]">
              <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-[#F4F4F5] text-left">
                {t(lang, 'riskLimit')}
              </h1>
            </div>

            {/* Scaled-Up Borderless 2-Row Risk Limit Grid */}
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-x-7 gap-y-10 mt-9">
              <div>
                <label className="text-sm font-medium text-zinc-300 leading-snug mb-3 min-h-[2.5rem] flex items-end">
                  Default Risk Per Trade (%)
                </label>
                <input
                  type="number"
                  step="0.1"
                  disabled={isRiskLocked}
                  value={riskDraft.defaultRiskPercent}
                  onChange={(e) => setRiskDraft((d) => ({ ...d, defaultRiskPercent: e.target.value }))}
                  className="w-full max-w-[160px] h-13 px-4 py-3 rounded-2xl bg-[#16161B] border border-white/[0.12] font-num text-lg font-semibold text-[#F4F4F5] focus:outline-none focus:border-white/40 transition-colors disabled:opacity-50"
                />
              </div>

              <div>
                <label className="text-sm font-medium text-zinc-300 leading-snug mb-3 min-h-[2.5rem] flex items-end">
                  Max Active Futures
                </label>
                <input
                  type="number"
                  step="1"
                  disabled={isRiskLocked}
                  value={riskDraft.maxActiveFutures}
                  onChange={(e) => setRiskDraft((d) => ({ ...d, maxActiveFutures: e.target.value }))}
                  className="w-full max-w-[160px] h-13 px-4 py-3 rounded-2xl bg-[#16161B] border border-white/[0.12] font-num text-lg font-semibold text-[#F4F4F5] focus:outline-none focus:border-white/40 transition-colors disabled:opacity-50"
                />
              </div>

              <div>
                <label className="text-sm font-medium text-zinc-300 leading-snug mb-3 min-h-[2.5rem] flex items-end">
                  Daily Loss Limit (%)
                </label>
                <input
                  type="number"
                  step="0.5"
                  disabled={isRiskLocked}
                  value={riskDraft.dailyLossLimitPct}
                  onChange={(e) => setRiskDraft((d) => ({ ...d, dailyLossLimitPct: e.target.value }))}
                  className="w-full max-w-[160px] h-13 px-4 py-3 rounded-2xl bg-[#16161B] border border-white/[0.12] font-num text-lg font-semibold text-[#F4F4F5] focus:outline-none focus:border-white/40 transition-colors disabled:opacity-50"
                />
              </div>

              <div>
                <label className="text-sm font-medium text-zinc-300 leading-snug mb-3 min-h-[2.5rem] flex items-end">
                  Daily Profit Cap (%)
                </label>
                <input
                  type="number"
                  step="0.5"
                  disabled={isRiskLocked}
                  value={riskDraft.dailyProfitLimitPct}
                  onChange={(e) => setRiskDraft((d) => ({ ...d, dailyProfitLimitPct: e.target.value }))}
                  className="w-full max-w-[160px] h-13 px-4 py-3 rounded-2xl bg-[#16161B] border border-white/[0.12] font-num text-lg font-semibold text-[#F4F4F5] focus:outline-none focus:border-white/40 transition-colors disabled:opacity-50"
                />
              </div>

              <div>
                <label className="text-sm font-medium text-zinc-300 leading-snug mb-3 min-h-[2.5rem] flex items-end">
                  Weekly Loss Limit (%)
                </label>
                <input
                  type="number"
                  step="0.5"
                  disabled={isRiskLocked}
                  value={riskDraft.weeklyLossLimitPct}
                  onChange={(e) => setRiskDraft((d) => ({ ...d, weeklyLossLimitPct: e.target.value }))}
                  className="w-full max-w-[160px] h-13 px-4 py-3 rounded-2xl bg-[#16161B] border border-white/[0.12] font-num text-lg font-semibold text-[#F4F4F5] focus:outline-none focus:border-white/40 transition-colors disabled:opacity-50"
                />
              </div>

              <div>
                <label className="text-sm font-medium text-zinc-300 leading-snug mb-3 min-h-[2.5rem] flex items-end">
                  Weekly Profit Cap (%)
                </label>
                <input
                  type="number"
                  step="0.5"
                  disabled={isRiskLocked}
                  value={riskDraft.weeklyProfitLimitPct}
                  onChange={(e) => setRiskDraft((d) => ({ ...d, weeklyProfitLimitPct: e.target.value }))}
                  className="w-full max-w-[160px] h-13 px-4 py-3 rounded-2xl bg-[#16161B] border border-white/[0.12] font-num text-lg font-semibold text-[#F4F4F5] focus:outline-none focus:border-white/40 transition-colors disabled:opacity-50"
                />
              </div>

              <div>
                <label className="text-sm font-medium text-zinc-300 leading-snug mb-3 min-h-[2.5rem] flex items-end">
                  Max Trades Per Day
                </label>
                <input
                  type="number"
                  step="1"
                  disabled={isRiskLocked}
                  value={riskDraft.maxTradesPerDay}
                  onChange={(e) => setRiskDraft((d) => ({ ...d, maxTradesPerDay: e.target.value }))}
                  className="w-full max-w-[160px] h-13 px-4 py-3 rounded-2xl bg-[#16161B] border border-white/[0.12] font-num text-lg font-semibold text-[#F4F4F5] focus:outline-none focus:border-white/40 transition-colors disabled:opacity-50"
                />
              </div>

              <div>
                <label className="text-sm font-medium text-zinc-300 leading-snug mb-3 min-h-[2.5rem] flex items-end">
                  Consecutive Losses for Cool-Down
                </label>
                <input
                  type="number"
                  step="1"
                  disabled={isRiskLocked}
                  value={riskDraft.consecutiveLossesForCooldown}
                  onChange={(e) =>
                    setRiskDraft((d) => ({ ...d, consecutiveLossesForCooldown: e.target.value }))
                  }
                  className="w-full max-w-[160px] h-13 px-4 py-3 rounded-2xl bg-[#16161B] border border-white/[0.12] font-num text-lg font-semibold text-[#F4F4F5] focus:outline-none focus:border-white/40 transition-colors disabled:opacity-50"
                />
              </div>

              <div>
                <label className="text-sm font-medium text-zinc-300 leading-snug mb-3 min-h-[2.5rem] flex items-end">
                  Cool-Down Duration (Hours)
                </label>
                <input
                  type="number"
                  step="0.5"
                  disabled={isRiskLocked}
                  value={riskDraft.cooldownHoursAfterLosses}
                  onChange={(e) =>
                    setRiskDraft((d) => ({ ...d, cooldownHoursAfterLosses: e.target.value }))
                  }
                  className="w-full max-w-[160px] h-13 px-4 py-3 rounded-2xl bg-[#16161B] border border-white/[0.12] font-num text-lg font-semibold text-[#F4F4F5] focus:outline-none focus:border-white/40 transition-colors disabled:opacity-50"
                />
              </div>
            </div>

            {/* Larger Save Button at Bottom-Right */}
            <div className="flex justify-end mt-12 pt-6 border-t border-white/[0.08]">
              <button
                type="button"
                disabled={isRiskLocked}
                onClick={() => setConfirmRiskSave(true)}
                className="px-8 py-3.5 min-w-[210px] rounded-2xl bg-[#F4F4F5] text-[#09090B] text-sm font-semibold hover:bg-white transition-colors disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
              >
                {isCooldownLocked
                  ? `Cooldown Lock · ${formatCountdown(cooldownRemainingMs)}`
                  : isRiskEditLocked
                  ? `Locked for ${formatCountdown(lockRemainingMs)}`
                  : 'Save Risk Limits'}
              </button>
            </div>

            {/* Save Confirmation Popup */}
            {confirmRiskSave && (
              <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
                <div className="w-full max-w-sm rounded-3xl bg-[#141417] border border-white/[0.1] p-6 space-y-4">
                  <h3 className="text-base font-semibold text-[#F4F4F5]">Lock Risk Limits for 1 week?</h3>
                  <p className="text-xs text-zinc-400 leading-relaxed">
                    Once saved, these Risk Limit parameters will be strictly locked for{' '}
                    <span className="text-[#F4F4F5] font-semibold">7 days</span> to protect you from impulsive rule changes mid-session.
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
          <div>
            {/* Mobile-only Back button */}
            <div className="md:hidden mb-4">
              <button
                type="button"
                onClick={() => (showBackToSettingsHome ? setSubPage('HOME') : onBack())}
                className="inline-flex items-center gap-2 px-3.5 py-2 rounded-full bg-[#1E1E25] border border-white/[0.12] text-xs font-medium text-zinc-300 hover:text-white hover:bg-[#272730] transition-colors cursor-pointer"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                {showBackToSettingsHome ? t(lang, 'settings') : t(lang, 'back')}
              </button>
            </div>

            {/* Top-Left Large Title */}
            <div className="pb-6 border-b border-white/[0.08]">
              <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-[#F4F4F5] text-left">
                {t(lang, 'scalpSettings')}
              </h1>
            </div>

            {/* Top Horizontal Row: Compact Numeric Inputs + Navigation Shortcut Toggle */}
            <div className="mt-8 flex flex-wrap items-end gap-8">
              <div>
                <label className="block text-sm font-medium text-zinc-300 mb-2.5">
                  Scalp Risk Per Trade (%)
                </label>
                <input
                  type="number"
                  step="0.1"
                  value={scalpRPT}
                  onChange={(e) => setScalpRPT(e.target.value)}
                  className="w-full max-w-[160px] h-13 px-4 py-3 rounded-2xl bg-[#16161B] border border-white/[0.12] font-num text-lg font-semibold text-[#F4F4F5] focus:outline-none focus:border-white/40 transition-colors"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-zinc-300 mb-2.5">
                  Scalp Leverage (x)
                </label>
                <input
                  type="number"
                  step="1"
                  value={scalpLev}
                  onChange={(e) => setScalpLev(e.target.value)}
                  className="w-full max-w-[160px] h-13 px-4 py-3 rounded-2xl bg-[#16161B] border border-white/[0.12] font-num text-lg font-semibold text-[#F4F4F5] focus:outline-none focus:border-white/40 transition-colors"
                />
              </div>

              <div className="flex items-center gap-5 h-13 px-5 rounded-2xl bg-[#16161B] border border-white/[0.12]">
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-[#F4F4F5] leading-tight">
                    Navigation Shortcut
                  </div>
                  <div className="text-xs text-zinc-500 mt-0.5">
                    Show ScalpTrade in sidebar &amp; dock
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
            </div>

            {/* Pre-Scalp Checklist */}
            <div className="mt-8 pt-8 border-t border-white/[0.08]">
              <div className="flex items-baseline justify-between gap-3">
                <div>
                  <h2 className="text-base font-semibold text-[#F4F4F5]">Pre-Scalp Checklist</h2>
                  <p className="text-xs text-zinc-500 mt-1">
                    Quick execution checks shown before opening a scalp position.
                  </p>
                </div>
                <span className="font-num text-xs text-zinc-500">
                  {data.settings.scalpChecklistItems.length} items
                </span>
              </div>

              <div className="flex items-center gap-3 mt-5 max-w-xl">
                <input
                  type="text"
                  value={newScalpItem}
                  onChange={(e) => setNewScalpItem(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && handleAddScalpChecklist()}
                  placeholder="Add checklist item (e.g. Volume Spike)..."
                  className="flex-1 h-12 px-4 rounded-2xl bg-[#16161B] border border-white/[0.12] text-sm font-medium text-[#F4F4F5] placeholder:text-zinc-500 focus:outline-none focus:border-white/40 transition-colors"
                />
                <button
                  type="button"
                  onClick={handleAddScalpChecklist}
                  className="inline-flex items-center gap-1.5 h-12 px-5 rounded-2xl bg-[#1E1E25] border border-white/[0.12] text-sm font-semibold text-[#F4F4F5] hover:bg-[#272730] transition-colors cursor-pointer shrink-0"
                >
                  <Plus className="h-4 w-4" />
                  Add
                </button>
              </div>

              {data.settings.scalpChecklistItems.length === 0 ? (
                <p className="text-sm text-zinc-500 mt-5">No pre-scalp checklist items added yet.</p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-5 max-w-3xl">
                  {data.settings.scalpChecklistItems.map((item, idx) => (
                    <div
                      key={`${item}_${idx}`}
                      className="flex items-center justify-between gap-3 px-4 py-3 rounded-2xl bg-[#16161B] border border-white/[0.09]"
                    >
                      <span className="text-sm font-medium text-[#F4F4F5] truncate">{item}</span>
                      <button
                        type="button"
                        onClick={() => handleRemoveScalpChecklist(idx)}
                        className="p-1.5 rounded-lg text-zinc-500 hover:text-rose-400 hover:bg-rose-500/10 transition-colors cursor-pointer shrink-0"
                        aria-label={`Remove ${item}`}
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Bottom-Right Save Button */}
            <div className="flex justify-end mt-10 pt-6 border-t border-white/[0.08]">
              <button
                type="button"
                onClick={handleSaveScalpBasics}
                className="px-8 py-3.5 min-w-[200px] rounded-2xl bg-[#F4F4F5] text-[#09090B] text-sm font-semibold hover:bg-white transition-colors cursor-pointer"
              >
                Save Scalp Settings
              </button>
            </div>
          </div>
        )}

        {/* ==================== DEFAULT FEES ==================== */}
        {subPage === 'FEES' && (
          <div>
            {/* Mobile-only Back button */}
            <div className="md:hidden mb-4">
              <button
                type="button"
                onClick={() => (showBackToSettingsHome ? setSubPage('HOME') : onBack())}
                className="inline-flex items-center gap-2 px-3.5 py-2 rounded-full bg-[#1E1E25] border border-white/[0.12] text-xs font-medium text-zinc-300 hover:text-white hover:bg-[#272730] transition-colors cursor-pointer"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                {showBackToSettingsHome ? t(lang, 'settings') : t(lang, 'back')}
              </button>
            </div>

            {/* Top-Left Large Title */}
            <div className="pb-6 border-b border-white/[0.08]">
              <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-[#F4F4F5] text-left">
                {t(lang, 'defaultFees')}
              </h1>
            </div>

            {/* Horizontal Row: Compact Maker/Taker Inputs + Auto-Fill Switch */}
            <div className="mt-8 flex flex-wrap items-end gap-8">
              <div>
                <label className="block text-sm font-medium text-zinc-300 mb-2.5">
                  Default Maker Fee (%)
                </label>
                <input
                  type="number"
                  step="0.005"
                  value={makerFee}
                  onChange={(e) => setMakerFee(e.target.value)}
                  className="w-full max-w-[180px] h-13 px-4 py-3 rounded-2xl bg-[#16161B] border border-white/[0.12] font-num text-lg font-semibold text-[#F4F4F5] focus:outline-none focus:border-white/40 transition-colors"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-zinc-300 mb-2.5">
                  Default Taker Fee (%)
                </label>
                <input
                  type="number"
                  step="0.005"
                  value={takerFee}
                  onChange={(e) => setTakerFee(e.target.value)}
                  className="w-full max-w-[180px] h-13 px-4 py-3 rounded-2xl bg-[#16161B] border border-white/[0.12] font-num text-lg font-semibold text-[#F4F4F5] focus:outline-none focus:border-white/40 transition-colors"
                />
              </div>

              <div className="flex items-center gap-5 h-13 px-5 rounded-2xl bg-[#16161B] border border-white/[0.12]">
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-[#F4F4F5] leading-tight">
                    Auto-Fill Fee on Close
                  </div>
                  <div className="text-xs text-zinc-500 mt-0.5">
                    Pre-calculate fees during Quick Close &amp; Partial TP
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={data.settings.autoFillFeeOnClose}
                  aria-label="Auto-Fill Fee on Close"
                  onClick={() => updateSettings({ autoFillFeeOnClose: !data.settings.autoFillFeeOnClose })}
                  className={`shrink-0 w-11 h-6 rounded-full transition-colors p-0.5 cursor-pointer ${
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
            </div>

            <p className="text-xs text-zinc-500 mt-6 max-w-2xl leading-relaxed">
              Fee rates are applied per side when closing positions or logging partial take-profits. You can always override the exact fee on any individual trade.
            </p>

            {/* Bottom-Right Save Button */}
            <div className="flex justify-end mt-12 pt-6 border-t border-white/[0.08]">
              <button
                type="button"
                onClick={handleSaveFees}
                className="px-8 py-3.5 min-w-[200px] rounded-2xl bg-[#F4F4F5] text-[#09090B] text-sm font-semibold hover:bg-white transition-colors cursor-pointer"
              >
                Save Fee Schedule
              </button>
            </div>
          </div>
        )}

        {/* ==================== ACCOUNTS & CAPITAL SUBPAGE ==================== */}
        {subPage === 'ACCOUNTS' && (
          <div>
            {/* Mobile-only Back button */}
            <div className="md:hidden mb-4">
              <button
                type="button"
                onClick={() => (showBackToSettingsHome ? setSubPage('HOME') : onBack())}
                className="inline-flex items-center gap-2 px-3.5 py-2 rounded-full bg-[#1E1E25] border border-white/[0.12] text-xs font-medium text-zinc-300 hover:text-white hover:bg-[#272730] transition-colors cursor-pointer"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                {showBackToSettingsHome ? t(lang, 'settings') : t(lang, 'back')}
              </button>
            </div>

            {/* Top-Left Large Title */}
            <div className="pb-6 border-b border-white/[0.08]">
              <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-[#F4F4F5] text-left">
                Accounts &amp; Capital
              </h1>
            </div>

            <div className="mt-8">
              <AccountsCapitalManager
                data={data}
                privacyMode={privacyMode}
                mode="fullscreen"
                onUpdateData={onUpdateData}
              />
            </div>
          </div>
        )}

        {/* ==================== AI COACH SUBPAGE ==================== */}
        {subPage === 'AI_COACH' && (
          <div>
            {/* Mobile-only Back button */}
            <div className="md:hidden mb-4">
              <button
                type="button"
                onClick={() => (showBackToSettingsHome ? setSubPage('HOME') : onBack())}
                className="inline-flex items-center gap-2 px-3.5 py-2 rounded-full bg-[#1E1E25] border border-white/[0.12] text-xs font-medium text-zinc-300 hover:text-white hover:bg-[#272730] transition-colors cursor-pointer"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                {showBackToSettingsHome ? t(lang, 'settings') : t(lang, 'back')}
              </button>
            </div>

            {/* Top-Left Large Title */}
            <div className="pb-6 border-b border-white/[0.08]">
              <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-[#F4F4F5] text-left">
                AI Coach
              </h1>
            </div>

            {/* Top Section: AI Coach Style */}
            <div className="mt-8">
              <div className="flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-zinc-300" />
                <h2 className="text-base font-semibold text-[#F4F4F5]">AI Coach Style</h2>
              </div>
              <p className="text-xs text-zinc-500 mt-1">
                Choose the coaching tone used for individual trade reviews and portfolio recaps.
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mt-5 max-w-4xl">
                {(
                  [
                    {
                      id: 'STRICT' as AiCoachStyle,
                      label: 'Strict',
                      desc: 'Direct risk-desk critique with zero sugar-coating.',
                    },
                    {
                      id: 'BALANCED' as AiCoachStyle,
                      label: 'Balanced',
                      desc: 'Objective review of repeatable strengths and leaks.',
                    },
                    {
                      id: 'ENCOURAGING' as AiCoachStyle,
                      label: 'Encouraging',
                      desc: 'Supportive coaching focused on building discipline.',
                    },
                  ] as const
                ).map((option) => {
                  const active = (data.settings.aiCoachStyle || 'BALANCED').toUpperCase() === option.id;
                  return (
                    <button
                      key={option.id}
                      type="button"
                      onClick={() => updateSettings({ aiCoachStyle: option.id })}
                      className={`text-left px-5 py-4 rounded-2xl border transition-colors cursor-pointer ${
                        active
                          ? 'bg-[#F4F4F5] border-[#F4F4F5] text-[#09090B]'
                          : 'bg-[#16161B] border-white/[0.12] text-[#F4F4F5] hover:border-white/[0.24]'
                      }`}
                    >
                      <div className="text-sm font-semibold tracking-tight">{option.label}</div>
                      <div
                        className={`text-xs mt-1 leading-snug ${
                          active ? 'text-zinc-700' : 'text-zinc-400'
                        }`}
                      >
                        {option.desc}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Custom Gemini API Key (Local Only) */}
            <div className="mt-8 pt-8 border-t border-white/[0.08]">
              <div className="flex items-center gap-3">
                <label className="text-base font-semibold text-[#F4F4F5] flex items-center gap-2">
                  <KeyRound className="h-4 w-4 text-zinc-300" />
                  Custom Gemini API Key (Local Only)
                </label>
                {hasSavedCustomKey && (
                  <span className="font-num text-xs font-medium text-emerald-400">
                    Override Active
                  </span>
                )}
              </div>

              <div className="relative max-w-xl mt-4">
                <input
                  type={showCustomKey ? 'text' : 'password'}
                  value={customKeyDraft}
                  onChange={(e) => setCustomKeyDraft(e.target.value)}
                  placeholder="Leave blank to use built-in server key"
                  autoComplete="off"
                  className="w-full h-12 pl-4 pr-11 rounded-2xl bg-[#16161B] border border-white/[0.12] font-num text-sm font-semibold text-[#F4F4F5] placeholder:text-zinc-500 placeholder:font-normal focus:outline-none focus:border-white/40 transition-colors"
                />
                <button
                  type="button"
                  onClick={() => setShowCustomKey((v) => !v)}
                  className="absolute right-3.5 top-1/2 -translate-y-1/2 p-1 text-zinc-500 hover:text-zinc-200 cursor-pointer"
                  aria-label={showCustomKey ? 'Hide key' : 'Show key'}
                >
                  {showCustomKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>

              <p className="text-xs text-zinc-500 mt-3 max-w-xl leading-relaxed">
                Stored strictly in this browser&apos;s isolated local storage and excluded from Firestore cloud sync and JSON backups.
              </p>
            </div>

            {/* Bottom-Right Clear + Save Key Buttons */}
            <div className="flex justify-end items-center gap-3 mt-10 pt-6 border-t border-white/[0.08]">
              {(hasSavedCustomKey || customKeyDraft.trim().length > 0) && (
                <button
                  type="button"
                  onClick={handleClearCustomGeminiKey}
                  className="px-6 py-3.5 rounded-2xl bg-[#16161B] border border-white/[0.12] text-sm font-semibold text-zinc-300 hover:text-rose-400 hover:border-rose-500/30 transition-colors cursor-pointer"
                >
                  Clear
                </button>
              )}
              <button
                type="button"
                onClick={handleSaveCustomGeminiKey}
                className="px-8 py-3.5 min-w-[200px] rounded-2xl bg-[#F4F4F5] text-[#09090B] text-sm font-semibold hover:bg-white transition-colors cursor-pointer"
              >
                Save Key
              </button>
            </div>
          </div>
        )}

        {/* ==================== TAGS & STRATEGIES ==================== */}
        {subPage === 'TAGS_STRATEGIES' && (
          <div>
            {/* Mobile-only Back button */}
            <div className="md:hidden mb-4">
              <button
                type="button"
                onClick={() => (showBackToSettingsHome ? setSubPage('HOME') : onBack())}
                className="inline-flex items-center gap-2 px-3.5 py-2 rounded-full bg-[#1E1E25] border border-white/[0.12] text-xs font-medium text-zinc-300 hover:text-white hover:bg-[#272730] transition-colors cursor-pointer"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                {showBackToSettingsHome ? t(lang, 'settings') : t(lang, 'back')}
              </button>
            </div>

            {/* Top-Left Large Title */}
            <div className="pb-6 border-b border-white/[0.08]">
              <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-[#F4F4F5] text-left">
                {t(lang, 'tagsAndStrategies')}
              </h1>
            </div>

            {/* Borderless 2-Column Layout: Strategies (Left) & Trade Tags (Right) */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-10 mt-8">
              {/* Left Column: Strategies */}
              <div>
                <div className="flex items-baseline justify-between gap-2 mb-4">
                  <h2 className="text-base font-semibold text-[#F4F4F5]">Strategies</h2>
                  <span className="font-num text-xs text-zinc-500">{data.strategies.length}</span>
                </div>

                <div className="flex items-center gap-3">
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
                    className="flex-1 h-12 px-4 rounded-2xl bg-[#16161B] border border-white/[0.12] text-sm font-medium text-[#F4F4F5] placeholder:text-zinc-500 focus:outline-none focus:border-white/40 transition-colors"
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
                    className="inline-flex items-center gap-1.5 h-12 px-5 rounded-2xl bg-[#F4F4F5] text-[#09090B] text-sm font-semibold hover:bg-white transition-colors cursor-pointer shrink-0"
                  >
                    <Plus className="h-4 w-4" />
                    Add
                  </button>
                </div>

                {data.strategies.length === 0 ? (
                  <p className="text-sm text-zinc-500 mt-5">No strategies configured yet.</p>
                ) : (
                  <div className="divide-y divide-white/[0.08] border-t border-white/[0.08] mt-6">
                    {data.strategies.map((s) => (
                      <div key={s.id} className="flex items-center justify-between gap-3 py-3.5">
                        <span className="text-sm font-medium text-[#F4F4F5]">{s.name}</span>
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateData((prev) => ({
                              ...prev,
                              strategies: prev.strategies.filter((item) => item.id !== s.id),
                            }))
                          }
                          className="p-1.5 rounded-lg text-zinc-500 hover:text-rose-400 hover:bg-rose-500/10 transition-colors cursor-pointer"
                          aria-label={`Delete strategy ${s.name}`}
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Right Column: Trade Tags */}
              <div className="lg:border-l lg:border-white/[0.08] lg:pl-10">
                <div className="flex items-baseline justify-between gap-2 mb-4">
                  <h2 className="text-base font-semibold text-[#F4F4F5]">Trade Tags</h2>
                  <span className="font-num text-xs text-zinc-500">{data.tradeTags.length}</span>
                </div>

                <div className="flex items-center gap-3">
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
                    className="flex-1 h-12 px-4 rounded-2xl bg-[#16161B] border border-white/[0.12] text-sm font-medium text-[#F4F4F5] placeholder:text-zinc-500 focus:outline-none focus:border-white/40 transition-colors"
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
                    className="inline-flex items-center gap-1.5 h-12 px-5 rounded-2xl bg-[#F4F4F5] text-[#09090B] text-sm font-semibold hover:bg-white transition-colors cursor-pointer shrink-0"
                  >
                    <Plus className="h-4 w-4" />
                    Add
                  </button>
                </div>

                {data.tradeTags.length === 0 ? (
                  <p className="text-sm text-zinc-500 mt-5">No trade tags configured yet.</p>
                ) : (
                  <div className="flex flex-wrap gap-2.5 mt-6">
                    {data.tradeTags.map((tg) => (
                      <div
                        key={tg.id}
                        className="inline-flex items-center gap-2.5 pl-4 pr-2.5 py-2.5 rounded-2xl bg-[#16161B] border border-white/[0.10]"
                      >
                        <span className="text-sm font-medium text-[#F4F4F5]">#{tg.name}</span>
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateData((prev) => ({
                              ...prev,
                              tradeTags: prev.tradeTags.filter((item) => item.id !== tg.id),
                            }))
                          }
                          className="p-1 rounded-lg text-zinc-500 hover:text-rose-400 hover:bg-rose-500/10 transition-colors cursor-pointer"
                          aria-label={`Delete tag ${tg.name}`}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* ==================== BACKUP & RESTORE ==================== */}
        {subPage === 'BACKUP' && (
          <div>
            {/* Mobile-only Back button */}
            <div className="md:hidden mb-4">
              <button
                type="button"
                onClick={() => (showBackToSettingsHome ? setSubPage('HOME') : onBack())}
                className="inline-flex items-center gap-2 px-3.5 py-2 rounded-full bg-[#1E1E25] border border-white/[0.12] text-xs font-medium text-zinc-300 hover:text-white hover:bg-[#272730] transition-colors cursor-pointer"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                {showBackToSettingsHome ? t(lang, 'settings') : t(lang, 'back')}
              </button>
            </div>

            {/* Top-Left Large Title */}
            <div className="pb-6 border-b border-white/[0.08]">
              <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-[#F4F4F5] text-left">
                {t(lang, 'backupAndRestore')}
              </h1>
            </div>

            {/* 3-Column Borderless Backup Options */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-8 lg:gap-10 mt-9">
              {/* Column 1: Full Backup (.ZIP) — Primary Highlighted Option */}
              <div className="flex flex-col justify-between space-y-6">
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <Archive className="h-5 w-5 text-[#F4F4F5]" />
                      <h2 className="text-base font-semibold text-[#F4F4F5]">Full Backup (.ZIP)</h2>
                    </div>
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-emerald-400">
                      Recommended
                    </span>
                  </div>
                  <p className="text-sm text-zinc-400 leading-relaxed">
                    Complete archive compatible with Android <span className="font-num text-zinc-300">BackupManager</span>. Packages all accounts, rules, trades, MTM logs, partial exits, settings, and Before/After chart screenshots.
                  </p>
                  <div className="font-num text-xs text-zinc-500 pt-1">
                    {data.trades.length} trades · {embeddedPhotoCount} chart{' '}
                    {embeddedPhotoCount === 1 ? 'photo' : 'photos'}
                  </div>
                </div>

                <div className="space-y-2.5 pt-2">
                  <button
                    type="button"
                    disabled={zipBusy !== null}
                    onClick={handleExportZip}
                    className="w-full inline-flex items-center justify-center gap-2 py-3.5 px-5 rounded-2xl bg-[#F4F4F5] text-[#09090B] text-sm font-semibold hover:bg-white transition-colors disabled:opacity-50 cursor-pointer"
                  >
                    <Download className="h-4 w-4" />
                    {zipBusy === 'export' ? 'Packaging ZIP...' : 'Export Full ZIP'}
                  </button>
                  <button
                    type="button"
                    disabled={zipBusy !== null}
                    onClick={() => zipInputRef.current?.click()}
                    className="w-full inline-flex items-center justify-center gap-2 py-3.5 px-5 rounded-2xl bg-[#16161B] border border-white/[0.12] text-[#F4F4F5] text-sm font-semibold hover:bg-[#1E1E25] hover:border-white/[0.2] transition-colors disabled:opacity-50 cursor-pointer"
                  >
                    <Upload className="h-4 w-4" />
                    {zipBusy === 'import' ? 'Restoring ZIP...' : 'Import Full ZIP'}
                  </button>
                  <input
                    ref={zipInputRef}
                    type="file"
                    accept=".zip,application/zip,application/x-zip-compressed"
                    onChange={handleImportZip}
                    className="hidden"
                  />
                </div>
              </div>

              {/* Column 2: JSON v9 Backup (.JSON) */}
              <div className="flex flex-col justify-between space-y-6 lg:border-l lg:border-white/[0.08] lg:pl-10">
                <div className="space-y-3">
                  <div className="flex items-center gap-2.5">
                    <FileJson className="h-5 w-5 text-zinc-300" />
                    <h2 className="text-base font-semibold text-[#F4F4F5]">JSON v9 Backup (.JSON)</h2>
                  </div>
                  <p className="text-sm text-zinc-400 leading-relaxed">
                    Lightweight Schema v9 data-only export compatible with the Android app. Includes accounts, capital flows, rules, trades, MTM history, partial exits, and settings.
                  </p>
                  <div className="font-num text-xs text-zinc-500 pt-1">
                    {data.accounts.length} accounts · {data.rules.length} rules
                  </div>
                </div>

                <div className="space-y-2.5 pt-2">
                  <button
                    type="button"
                    onClick={handleExportJson}
                    className="w-full inline-flex items-center justify-center gap-2 py-3.5 px-5 rounded-2xl bg-[#16161B] border border-white/[0.12] text-[#F4F4F5] text-sm font-semibold hover:bg-[#1E1E25] hover:border-white/[0.2] transition-colors cursor-pointer"
                  >
                    <Download className="h-4 w-4" />
                    Export JSON v9
                  </button>
                  <button
                    type="button"
                    onClick={() => jsonInputRef.current?.click()}
                    className="w-full inline-flex items-center justify-center gap-2 py-3.5 px-5 rounded-2xl bg-[#16161B] border border-white/[0.12] text-zinc-300 text-sm font-semibold hover:text-[#F4F4F5] hover:bg-[#1E1E25] hover:border-white/[0.2] transition-colors cursor-pointer"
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

              {/* Column 3: CSV Trades (.CSV) */}
              <div className="flex flex-col justify-between space-y-6 lg:border-l lg:border-white/[0.08] lg:pl-10">
                <div className="space-y-3">
                  <div className="flex items-center gap-2.5">
                    <FileSpreadsheet className="h-5 w-5 text-zinc-300" />
                    <h2 className="text-base font-semibold text-[#F4F4F5]">CSV Trades (.CSV)</h2>
                  </div>
                  <p className="text-sm text-zinc-400 leading-relaxed">
                    Spreadsheet-friendly trade ledger for Excel or Google Sheets analysis. Importing a CSV appends new trade rows without overwriting existing history.
                  </p>
                  <div className="font-num text-xs text-zinc-500 pt-1">
                    {data.trades.length} trade rows ready
                  </div>
                </div>

                <div className="space-y-2.5 pt-2">
                  <button
                    type="button"
                    onClick={handleExportCsv}
                    className="w-full inline-flex items-center justify-center gap-2 py-3.5 px-5 rounded-2xl bg-[#16161B] border border-white/[0.12] text-[#F4F4F5] text-sm font-semibold hover:bg-[#1E1E25] hover:border-white/[0.2] transition-colors cursor-pointer"
                  >
                    <Download className="h-4 w-4" />
                    Export CSV
                  </button>
                  <button
                    type="button"
                    onClick={() => csvInputRef.current?.click()}
                    className="w-full inline-flex items-center justify-center gap-2 py-3.5 px-5 rounded-2xl bg-[#16161B] border border-white/[0.12] text-zinc-300 text-sm font-semibold hover:text-[#F4F4F5] hover:bg-[#1E1E25] hover:border-white/[0.2] transition-colors cursor-pointer"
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

            <div className="mt-10 pt-6 border-t border-white/[0.08] text-xs text-zinc-500 leading-relaxed">
              Your local-only Custom Gemini API Key is stored exclusively in this browser and is automatically excluded from all ZIP, JSON, and CSV exports.
            </div>
          </div>
        )}

        {/* ==================== STORAGE & CLEAN-UP ==================== */}
        {subPage === 'STORAGE' && (
          <div>
            {/* Mobile-only Back button */}
            <div className="md:hidden mb-4">
              <button
                type="button"
                onClick={() => (showBackToSettingsHome ? setSubPage('HOME') : onBack())}
                className="inline-flex items-center gap-2 px-3.5 py-2 rounded-full bg-[#1E1E25] border border-white/[0.12] text-xs font-medium text-zinc-300 hover:text-white hover:bg-[#272730] transition-colors cursor-pointer"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                {showBackToSettingsHome ? t(lang, 'settings') : t(lang, 'back')}
              </button>
            </div>

            {/* Top-Left Large Title */}
            <div className="pb-6 border-b border-white/[0.08]">
              <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-[#F4F4F5] text-left">
                {t(lang, 'storageAndCleanup')}
              </h1>
            </div>

            {/* Clean Horizontal Stat Row directly on #09090B */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-x-8 gap-y-8 mt-9">
              <div>
                <div className="text-sm font-medium text-zinc-400">Journal Data</div>
                <div className="font-num text-3xl sm:text-4xl font-bold text-[#F4F4F5] mt-2">
                  {journalDataSize.value}{' '}
                  <span className="text-lg font-semibold text-zinc-400">{journalDataSize.unit}</span>
                </div>
                <div className="font-num text-xs text-zinc-500 mt-1.5">
                  localStorage · {totalStorageSize.label} total
                </div>
              </div>

              <div>
                <div className="text-sm font-medium text-zinc-400">Chart Photos</div>
                <div className="font-num text-3xl sm:text-4xl font-bold text-[#F4F4F5] mt-2">
                  {chartPhotosSize.value}{' '}
                  <span className="text-lg font-semibold text-zinc-400">{chartPhotosSize.unit}</span>
                </div>
                <div className="font-num text-xs text-zinc-500 mt-1.5">
                  {embeddedPhotoCount} {embeddedPhotoCount === 1 ? 'photo' : 'photos'} in IndexedDB
                </div>
              </div>

              <div>
                <div className="text-sm font-medium text-zinc-400">Trades Stored</div>
                <div className="font-num text-3xl sm:text-4xl font-bold text-[#F4F4F5] mt-2">
                  {data.trades.length}
                </div>
                <div className="font-num text-xs text-zinc-500 mt-1.5">
                  {data.mtmUpdates.length} MTM · {data.partialExits.length} partials
                </div>
              </div>

              <div>
                <div className="text-sm font-medium text-zinc-400">Accounts</div>
                <div className="font-num text-3xl sm:text-4xl font-bold text-[#F4F4F5] mt-2">
                  {data.accounts.length}
                </div>
                <div className="font-num text-xs text-zinc-500 mt-1.5">
                  {data.rules.length} rules · {data.capitalTransactions.length} capital logs
                </div>
              </div>
            </div>

            {/* Subtle Divider + Clean Borderless Danger Zone */}
            <div className="mt-12 pt-8 border-t border-white/[0.08] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-6">
              <div className="max-w-xl">
                <h2 className="text-base font-semibold text-rose-400">Danger Zone</h2>
                <p className="text-sm text-zinc-400 mt-1.5 leading-relaxed">
                  Resetting permanently wipes all local accounts, trades, embedded chart photos, checklists, MTM history, and restores default settings. Export a Full ZIP backup first if you want to keep your records.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setResetModalOpen(true)}
                className="shrink-0 px-7 py-3.5 min-w-[190px] rounded-2xl bg-rose-500/15 text-rose-400 border border-rose-500/30 text-sm font-semibold hover:bg-rose-500/25 transition-colors cursor-pointer"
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
