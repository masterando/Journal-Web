import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  BarChart3,
  CandlestickChart,
  CheckSquare,
  Coins,
  Eye,
  EyeOff,
  Settings,
  Zap,
} from 'lucide-react';
import { AccountsCapitalManager } from './components/AccountsCapitalManager';
import { CloudBackupModal } from './components/CloudBackupModal';
import { MarketTab } from './components/MarketTab';
import { RecapTab } from './components/RecapTab';
import { RiskLockModal } from './components/RiskLockModal';
import { RulesTab } from './components/RulesTab';
import { ScalpTradeView } from './components/ScalpTradeView';
import { CloudSyncControls, SettingsView } from './components/SettingsView';
import { TradeFormModal } from './components/TradeFormModal';
import {
  CloudBackupPreview,
  fetchCloudSync,
  uploadCloudSync,
} from './services/cloudSync';
import {
  signInWithGoogle,
  signOutFromGoogle,
  subscribeToAuth,
} from './services/firebase';
import {
  JournalDataV9,
  MainTab,
  MarketType,
  RuleCheckStatus,
  SettingsSubPage,
  Trade,
} from './types/journal';
import { evaluateRiskStatus, getTotalBalance } from './utils/calculations';
import { formatMoney } from './utils/format';
import { t } from './utils/i18n';
import { loadJournalData, saveJournalData, uid } from './utils/storage';

const PRIVACY_KEY = 'journal_obsidian_privacy_mode';
const AUTO_SYNC_KEY = 'journal_obsidian_auto_cloud_sync';

function JournalAppIcon() {
  return (
    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl bg-[#1D1D22] border border-white/[0.08]">
      <svg
        viewBox="0 0 24 24"
        className="h-4.5 w-4.5 text-[#F4F4F5]"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.1"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M5 17L10 12L13.5 15.5L19 8" />
        <path d="M15.5 8H19V11.5" />
      </svg>
    </div>
  );
}

export default function App() {
  const [data, setData] = useState<JournalDataV9>(() => loadJournalData());
  const [activeTab, setActiveTab] = useState<MainTab>('RULES');
  const [privacyMode, setPrivacyMode] = useState<boolean>(() => {
    try {
      return localStorage.getItem(PRIVACY_KEY) === 'true';
    } catch {
      return false;
    }
  });

  // Full-screen overlay views
  const [scalpOpen, setScalpOpen] = useState(false);
  const [settingsSubPage, setSettingsSubPage] = useState<SettingsSubPage | null>(null);

  // Selected in-tab trade details
  const [selectedFutureTradeId, setSelectedFutureTradeId] = useState<string | null>(null);
  const [selectedSpotTradeId, setSelectedSpotTradeId] = useState<string | null>(null);

  // Modals
  const [accountsModalOpen, setAccountsModalOpen] = useState(false);
  const [riskLockMarket, setRiskLockMarket] = useState<MarketType | null>(null);
  const [tradeFormState, setTradeFormState] = useState<{
    open: boolean;
    marketType: MarketType;
    editingTrade: Trade | null;
    presetRuleCheck?: RuleCheckStatus;
    resetChecklistAfterSave?: boolean;
  }>({
    open: false,
    marketType: 'FUTURE',
    editingTrade: null,
  });

  // Live clock for countdown timers
  const [nowMillis, setNowMillis] = useState(() => Date.now());

  // Firebase Auth & 2-Way Cloud Sync state
  const [authUser, setAuthUser] = useState<User | null>(null);
  const [autoCloudSync, setAutoCloudSync] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem(AUTO_SYNC_KEY);
      return saved === null ? true : saved === 'true';
    } catch {
      return true;
    }
  });
  const [isSyncing, setIsSyncing] = useState(false);
  const [lastSyncedAtMillis, setLastSyncedAtMillis] = useState<number | null>(null);
  const [syncStatusMessage, setSyncStatusMessage] = useState<string | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [cloudBackupPreview, setCloudBackupPreview] = useState<CloudBackupPreview | null>(null);
  const [sidebarSigningIn, setSidebarSigningIn] = useState(false);

  // Track mutations for 3-second debounced auto-sync (skip auto-upload immediately after restoring from cloud)
  const [mutationTick, setMutationTick] = useState(0);
  const debounceTimerRef = useRef<number | null>(null);
  const latestDataRef = useRef<JournalDataV9>(data);
  latestDataRef.current = data;

  const updateData = useCallback(
    (updater: (prev: JournalDataV9) => JournalDataV9, options?: { skipAutoSync?: boolean }) => {
      setData((prev) => {
        const next = updater(prev);
        saveJournalData(next);
        return next;
      });
      if (!options?.skipAutoSync) {
        setMutationTick((n) => n + 1);
      }
    },
    []
  );

  // Subscribe to Firebase Auth state
  useEffect(() => {
    return subscribeToAuth((user) => {
      setAuthUser(user);
      if (!user) {
        setCloudBackupPreview(null);
        setSyncError(null);
        setSyncStatusMessage(null);
      }
    });
  }, []);

  const checkCloudBackupForUser = useCallback(async (uidStr: string, showNotFoundMessage = false) => {
    setIsSyncing(true);
    setSyncError(null);
    try {
      const backup = await fetchCloudSync(uidStr);
      if (backup) {
        setCloudBackupPreview(backup);
      } else if (showNotFoundMessage) {
        setSyncStatusMessage('No cloud backup found for this Google account yet.');
      }
    } catch (err) {
      setSyncError(err instanceof Error ? err.message : 'Failed to check cloud backup.');
    } finally {
      setIsSyncing(false);
    }
  }, []);

  const handleSignInGoogle = useCallback(async () => {
    const user = await signInWithGoogle();
    setAuthUser(user);
    await checkCloudBackupForUser(user.uid, false);
  }, [checkCloudBackupForUser]);

  const handleSignOutGoogle = useCallback(async () => {
    if (debounceTimerRef.current) {
      window.clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    await signOutFromGoogle();
    setAuthUser(null);
    setLastSyncedAtMillis(null);
    setSyncStatusMessage(null);
    setSyncError(null);
  }, []);

  const handleSyncNow = useCallback(async () => {
    if (!authUser) return;
    setIsSyncing(true);
    setSyncError(null);
    try {
      const res = await uploadCloudSync(authUser.uid, latestDataRef.current);
      setLastSyncedAtMillis(res.updatedAtMillis);
      setSyncStatusMessage(
        `Synced ${res.tradeCount} trades (${(res.byteSize / 1024).toFixed(1)} KB) to Cloud.`
      );
    } catch (err) {
      setSyncError(err instanceof Error ? err.message : 'Cloud sync failed.');
    } finally {
      setIsSyncing(false);
    }
  }, [authUser]);

  const handleRestoreCloudClick = useCallback(async () => {
    if (!authUser) return;
    await checkCloudBackupForUser(authUser.uid, true);
  }, [authUser, checkCloudBackupForUser]);

  const handleToggleAutoSync = useCallback(() => {
    setAutoCloudSync((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(AUTO_SYNC_KEY, String(next));
      } catch {
        // ignore
      }
      return next;
    });
  }, []);

  // 3-second debounced Auto Cloud Sync on any journal mutation
  useEffect(() => {
    if (!authUser || !autoCloudSync || mutationTick === 0 || cloudBackupPreview !== null) {
      return;
    }
    if (debounceTimerRef.current) {
      window.clearTimeout(debounceTimerRef.current);
    }
    debounceTimerRef.current = window.setTimeout(async () => {
      setIsSyncing(true);
      setSyncError(null);
      try {
        const res = await uploadCloudSync(authUser.uid, latestDataRef.current);
        setLastSyncedAtMillis(res.updatedAtMillis);
        setSyncStatusMessage(
          `Auto-synced ${res.tradeCount} trades (${(res.byteSize / 1024).toFixed(1)} KB).`
        );
      } catch (err) {
        setSyncError(err instanceof Error ? err.message : 'Auto cloud sync failed.');
      } finally {
        setIsSyncing(false);
      }
    }, 3000);

    return () => {
      if (debounceTimerRef.current) {
        window.clearTimeout(debounceTimerRef.current);
      }
    };
  }, [authUser, autoCloudSync, mutationTick, cloudBackupPreview]);

  const handleConfirmRestoreCloud = () => {
    if (!cloudBackupPreview) return;
    updateData(() => cloudBackupPreview.parsedData, { skipAutoSync: true });
    setLastSyncedAtMillis(cloudBackupPreview.updatedAtMillis);
    setSyncStatusMessage(
      `Restored ${cloudBackupPreview.tradeCount} trades from ${cloudBackupPreview.deviceName}.`
    );
    setCloudBackupPreview(null);
  };

  const handleKeepLocalBackup = () => {
    setCloudBackupPreview(null);
    setSyncStatusMessage('Kept local browser data.');
  };

  const cloudSyncControls: CloudSyncControls = {
    user: authUser,
    autoSync: autoCloudSync,
    isSyncing,
    lastSyncedAtMillis,
    syncStatusMessage,
    syncError,
    onToggleAutoSync: handleToggleAutoSync,
    onSignInGoogle: handleSignInGoogle,
    onSignOutGoogle: handleSignOutGoogle,
    onSyncNow: handleSyncNow,
    onRestoreCloud: handleRestoreCloudClick,
  };

  const togglePrivacy = useCallback(() => {
    setPrivacyMode((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(PRIVACY_KEY, String(next));
      } catch {
        // ignore
      }
      return next;
    });
  }, []);

  const riskStatus = useMemo(() => evaluateRiskStatus(data, nowMillis), [data, nowMillis]);
  const totalBalance = useMemo(() => getTotalBalance(data), [data]);

  const hasLiveTimer = useMemo(() => {
    const lockActive =
      data.settings.lastRiskLimitSavedAtMillis > 0 &&
      data.settings.lastRiskLimitSavedAtMillis + 24 * 3600 * 1000 > nowMillis;
    return riskStatus.cooldownRemainingMs > 0 || lockActive;
  }, [data.settings.lastRiskLimitSavedAtMillis, riskStatus.cooldownRemainingMs, nowMillis]);

  useEffect(() => {
    if (!hasLiveTimer) return;
    const id = window.setInterval(() => setNowMillis(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [hasLiveTimer]);

  const lang = data.settings.appLanguage;

  const handleOpenScalp = () => {
    if (riskStatus.futureBreaches.length > 0) {
      setRiskLockMarket('FUTURE');
      return;
    }
    setScalpOpen(true);
  };

  const handleRequestAddTrade = (market: MarketType) => {
    const breaches = market === 'FUTURE' ? riskStatus.futureBreaches : riskStatus.spotBreaches;
    if (breaches.length > 0) {
      setRiskLockMarket(market);
      return;
    }
    setTradeFormState({
      open: true,
      marketType: market,
      editingTrade: null,
      presetRuleCheck: 'NOT_CHECKED',
      resetChecklistAfterSave: false,
    });
  };

  const handleLogTradeFromChecklist = (market: MarketType) => {
    const breaches = market === 'FUTURE' ? riskStatus.futureBreaches : riskStatus.spotBreaches;
    if (breaches.length > 0) {
      setRiskLockMarket(market);
      return;
    }
    setTradeFormState({
      open: true,
      marketType: market,
      editingTrade: null,
      presetRuleCheck: 'FULL',
      resetChecklistAfterSave: true,
    });
  };

  const handleSaveTrade = (trade: Trade, isEdit: boolean, newTagNames: string[]) => {
    const shouldResetChecklist = tradeFormState.resetChecklistAfterSave && !isEdit;
    const targetMarket = trade.marketType;

    updateData((prev) => {
      const updatedTrades = isEdit
        ? prev.trades.map((tr) => (tr.id === trade.id ? trade : tr))
        : [trade, ...prev.trades];

      const addedTags = newTagNames.map((name) => ({ id: uid('tag'), name }));
      const updatedRules = shouldResetChecklist
        ? prev.rules.map((r) =>
            r.marketType === targetMarket ? { ...r, isChecked: false } : r
          )
        : prev.rules;

      return {
        ...prev,
        trades: updatedTrades,
        tradeTags: [...prev.tradeTags, ...addedTags],
        rules: updatedRules,
      };
    });

    setTradeFormState((s) => ({ ...s, open: false, editingTrade: null }));
    if (!isEdit) {
      setActiveTab(trade.marketType);
      if (trade.marketType === 'FUTURE') setSelectedFutureTradeId(trade.id);
      else setSelectedSpotTradeId(trade.id);
    }
  };

  const handleDeleteTrade = (tradeId: string) => {
    updateData((prev) => ({
      ...prev,
      trades: prev.trades.filter((tr) => tr.id !== tradeId),
      mtmUpdates: prev.mtmUpdates.filter((m) => m.tradeId !== tradeId),
      partialExits: prev.partialExits.filter((p) => p.tradeId !== tradeId),
    }));
  };

  const handleLogScalpTrade = (trade: Trade) => {
    updateData((prev) => {
      const hasScalpTag = prev.tradeTags.some((tg) => tg.name.toLowerCase() === 'scalp');
      return {
        ...prev,
        trades: [trade, ...prev.trades],
        tradeTags: hasScalpTag
          ? prev.tradeTags
          : [...prev.tradeTags, { id: uid('tag'), name: 'Scalp' }],
      };
    });
    setScalpOpen(false);
    setActiveTab('FUTURE');
    setSelectedFutureTradeId(trade.id);
  };

  // Full-screen Settings View
  if (settingsSubPage !== null) {
    return (
      <>
        <SettingsView
          data={data}
          initialSubPage={settingsSubPage}
          privacyMode={privacyMode}
          nowMillis={nowMillis}
          cloudSync={cloudSyncControls}
          onTogglePrivacy={togglePrivacy}
          onBack={() => setSettingsSubPage(null)}
          onUpdateData={updateData}
        />
        <CloudBackupModal
          backup={cloudBackupPreview}
          onRestore={handleConfirmRestoreCloud}
          onKeepLocal={handleKeepLocalBackup}
        />
      </>
    );
  }

  // Full-screen ScalpTrade View
  if (scalpOpen) {
    return (
      <ScalpTradeView
        data={data}
        privacyMode={privacyMode}
        onBack={() => setScalpOpen(false)}
        onLogScalpTrade={handleLogScalpTrade}
      />
    );
  }

  const formattedBalance = formatMoney(totalBalance, data.settings.displayCurrency, privacyMode);
  const futureLocked = riskStatus.futureBreaches.length > 0;

  return (
    <div className="min-h-screen bg-[#09090B] text-[#F4F4F5] flex">
      {/* Desktop Left Sidebar (EXACTLY 4 tabs + ScalpTrade — NO extra tabs) */}
      <aside className="hidden md:flex md:flex-col md:w-52 md:fixed md:inset-y-0 md:left-0 bg-[#09090B] border-r border-white/[0.07] px-3 py-5 z-30">
        {/* Brand + Compact Balance Pill underneath (NO Equity label, NO pulsing dot) */}
        <div className="flex items-start gap-2.5 px-1.5 mb-6">
          <JournalAppIcon />
          <div className="min-w-0">
            <div className="text-base font-bold tracking-tight text-[#F4F4F5] leading-tight">
              Journal
            </div>
            <div className="inline-block mt-1 px-2.5 py-0.5 rounded-full bg-[#141417] border border-white/[0.08] font-num text-xs font-semibold text-zinc-200">
              {formattedBalance}
            </div>
          </div>
        </div>

        {/* Navigation Links: Rules, Future, ScalpTrade, Spot, Recap */}
        <nav className="flex-1 space-y-1" aria-label="Primary navigation">
          <button
            type="button"
            onClick={() => setActiveTab('RULES')}
            className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-sm font-medium transition-colors cursor-pointer ${
              activeTab === 'RULES'
                ? 'bg-[#141417] text-[#F4F4F5] border border-white/[0.08]'
                : 'text-zinc-400 hover:text-[#F4F4F5] hover:bg-white/[0.03] border border-transparent'
            }`}
          >
            <CheckSquare className="h-4 w-4 shrink-0" />
            <span>{t(lang, 'rules')}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setActiveTab('FUTURE');
              setSelectedFutureTradeId(null);
            }}
            className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-sm font-medium transition-colors cursor-pointer ${
              activeTab === 'FUTURE'
                ? 'bg-[#141417] text-[#F4F4F5] border border-white/[0.08]'
                : 'text-zinc-400 hover:text-[#F4F4F5] hover:bg-white/[0.03] border border-transparent'
            }`}
          >
            <CandlestickChart className="h-4 w-4 shrink-0" />
            <span>{t(lang, 'future')}</span>
          </button>

          {/* Center ScalpTrade Action */}
          <div className="py-1.5">
            <button
              type="button"
              onClick={handleOpenScalp}
              className={`w-full flex items-center justify-start gap-2.5 px-3 py-2.5 rounded-xl text-sm font-semibold transition-colors cursor-pointer ${
                futureLocked
                  ? 'bg-[#1D1D22] text-zinc-500 opacity-65'
                  : 'bg-[#F4F4F5] text-[#09090B] hover:bg-white'
              }`}
            >
              <Zap className="h-4 w-4 fill-current shrink-0" />
              <span>{t(lang, 'scalpTrade')}</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => {
              setActiveTab('SPOT');
              setSelectedSpotTradeId(null);
            }}
            className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-sm font-medium transition-colors cursor-pointer ${
              activeTab === 'SPOT'
                ? 'bg-[#141417] text-[#F4F4F5] border border-white/[0.08]'
                : 'text-zinc-400 hover:text-[#F4F4F5] hover:bg-white/[0.03] border border-transparent'
            }`}
          >
            <Coins className="h-4 w-4 shrink-0" />
            <span>{t(lang, 'spot')}</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('RECAP')}
            className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-sm font-medium transition-colors cursor-pointer ${
              activeTab === 'RECAP'
                ? 'bg-[#141417] text-[#F4F4F5] border border-white/[0.08]'
                : 'text-zinc-400 hover:text-[#F4F4F5] hover:bg-white/[0.03] border border-transparent'
            }`}
          >
            <BarChart3 className="h-4 w-4 shrink-0" />
            <span>{t(lang, 'recap')}</span>
          </button>
        </nav>

        {/* Bottom Google Account Card + Utility Icons on Desktop Sidebar */}
        <div className="pt-3 border-t border-white/[0.06] space-y-2">
          {authUser ? (
            <button
              type="button"
              onClick={() => setSettingsSubPage('HOME')}
              className="w-full rounded-xl bg-[#141417] border border-white/[0.08] p-2.5 flex items-center gap-2.5 text-left hover:bg-[#18181C] hover:border-white/[0.12] transition-colors cursor-pointer"
              title="Open Cloud Sync & Settings"
            >
              {authUser.photoURL ? (
                <img
                  src={authUser.photoURL}
                  alt={authUser.displayName ?? 'Google Account'}
                  referrerPolicy="no-referrer"
                  className="w-7 h-7 rounded-full object-cover shrink-0 border border-white/[0.1]"
                />
              ) : (
                <div className="w-7 h-7 rounded-full bg-[#1D1D22] border border-white/[0.1] flex items-center justify-center text-[11px] font-semibold text-zinc-200 shrink-0">
                  {(authUser.displayName ?? authUser.email ?? 'U').slice(0, 1).toUpperCase()}
                </div>
              )}
              <div className="min-w-0 flex-1">
                <div className="text-xs font-medium text-zinc-100 truncate leading-tight">
                  {authUser.displayName || 'Google Account'}
                </div>
                <div className="text-[10px] text-zinc-400 truncate mt-0.5 leading-tight">
                  {authUser.email || 'Cloud Sync connected'}
                </div>
              </div>
              <span
                className="h-2 w-2 rounded-full bg-emerald-400 shrink-0"
                title={autoCloudSync ? 'Cloud Sync active' : 'Signed in'}
              />
            </button>
          ) : (
            <button
              type="button"
              disabled={sidebarSigningIn}
              onClick={async () => {
                setSidebarSigningIn(true);
                setSyncError(null);
                try {
                  await handleSignInGoogle();
                } catch (err) {
                  const message = err instanceof Error ? err.message : 'Google sign-in failed.';
                  if (!message.includes('popup-closed-by-user')) {
                    setSyncError(message);
                    setSettingsSubPage('HOME');
                  }
                } finally {
                  setSidebarSigningIn(false);
                }
              }}
              className="w-full rounded-xl bg-[#141417] border border-white/[0.08] p-2.5 flex items-center gap-2.5 text-left hover:bg-[#18181C] hover:border-white/[0.12] disabled:opacity-60 transition-colors cursor-pointer"
            >
              <svg
                viewBox="0 0 24 24"
                className="h-4 w-4 shrink-0"
                aria-hidden="true"
              >
                <path
                  fill="#EA4335"
                  d="M12 5.04c1.68 0 3.19.58 4.38 1.71l3.28-3.28C17.68 1.62 15.08.6 12 .6 7.45.6 3.53 3.21 1.64 7.01l3.82 2.96C6.37 7.12 8.96 5.04 12 5.04z"
                />
                <path
                  fill="#4285F4"
                  d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58l3.7 2.87c2.16-1.99 3.72-4.93 3.72-8.69z"
                />
                <path
                  fill="#FBBC05"
                  d="M5.46 14.03a6.94 6.94 0 0 1 0-4.06L1.64 7.01a11.4 11.4 0 0 0 0 9.98l3.82-2.96z"
                />
                <path
                  fill="#34A853"
                  d="M12 23.4c3.24 0 5.95-1.07 7.94-2.91l-3.7-2.87c-1.07.72-2.45 1.15-4.24 1.15-3.04 0-5.63-2.08-6.54-4.93l-3.82 2.96C3.53 20.79 7.45 23.4 12 23.4z"
                />
              </svg>
              <span className="text-xs font-medium text-zinc-200 truncate">
                {sidebarSigningIn ? 'Signing in...' : 'Sign in with Google'}
              </span>
            </button>
          )}

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={togglePrivacy}
              className="flex-1 inline-flex items-center justify-center gap-1.5 py-2 px-2.5 rounded-xl bg-[#141417] border border-white/[0.08] text-xs font-medium text-zinc-300 hover:text-white cursor-pointer"
              title={privacyMode ? 'Disable Privacy Mode' : 'Enable Privacy Mode'}
            >
              {privacyMode ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
              <span>{privacyMode ? 'Hidden' : 'Visible'}</span>
            </button>
            <button
              type="button"
              onClick={() => setSettingsSubPage('HOME')}
              className="p-2 rounded-xl bg-[#141417] border border-white/[0.08] text-zinc-300 hover:text-white cursor-pointer"
              aria-label="Settings"
              title={t(lang, 'settings')}
            >
              <Settings className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 md:pl-52 flex flex-col min-w-0">
        {/* Mobile-Only Top Floating Bar */}
        <header className="md:hidden fixed top-0 left-0 right-0 z-40 pointer-events-none px-4 pt-3">
          <div className="mx-auto w-full max-w-5xl pointer-events-auto rounded-3xl bg-[#141417]/80 backdrop-blur-md border border-white/[0.10] shadow-lg shadow-black/40 px-4 py-2.5 flex items-center justify-between gap-4">
            {/* Left: App icon + "Journal" + compact balance pill underneath (NO Equity label, NO pulsing dot) */}
            <div className="flex items-center gap-3 min-w-0">
              <JournalAppIcon />
              <div className="min-w-0">
                <div className="text-sm font-bold tracking-tight text-[#F4F4F5] leading-none">
                  Journal
                </div>
                <div className="inline-block mt-1 px-2 py-0.5 rounded-full bg-[#1D1D22] font-num text-[11px] font-semibold text-zinc-200 leading-tight">
                  {formattedBalance}
                </div>
              </div>
            </div>

            {/* Right: Eye (Privacy Mode) + Settings gear */}
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={togglePrivacy}
                className={`p-2.5 rounded-full transition-colors cursor-pointer ${
                  privacyMode
                    ? 'bg-[#F4F4F5] text-[#09090B]'
                    : 'bg-[#1D1D22] text-zinc-300 hover:text-white'
                }`}
                aria-label="Toggle Privacy Mode"
                title={t(lang, 'privacyMode')}
              >
                {privacyMode ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>

              <button
                type="button"
                onClick={() => setSettingsSubPage('HOME')}
                className="p-2.5 rounded-full bg-[#1D1D22] text-zinc-300 hover:text-white transition-colors cursor-pointer"
                aria-label="Open Settings"
                title={t(lang, 'settings')}
              >
                <Settings className="h-4 w-4" />
              </button>
            </div>
          </div>
        </header>

        {/* Active Tab Viewport */}
        <main className="flex-1 pt-24 md:pt-5 pb-28 md:pb-8">
          <div className="w-full max-w-[1600px] mx-auto px-4 md:px-6">
            {activeTab === 'RULES' && (
              <RulesTab
                data={data}
                riskStatus={riskStatus}
                privacyMode={privacyMode}
                onUpdateData={updateData}
                onOpenRiskLimitSettings={() => setSettingsSubPage('RISK_LIMIT')}
                onLogTradeFromChecklist={handleLogTradeFromChecklist}
              />
            )}

            {activeTab === 'FUTURE' && (
              <MarketTab
                marketType="FUTURE"
                data={data}
                riskStatus={riskStatus}
                privacyMode={privacyMode}
                selectedTradeId={selectedFutureTradeId}
                onSelectTrade={setSelectedFutureTradeId}
                onRequestAddTrade={handleRequestAddTrade}
                onEditTrade={(trade) =>
                  setTradeFormState({
                    open: true,
                    marketType: 'FUTURE',
                    editingTrade: trade,
                  })
                }
                onDeleteTrade={handleDeleteTrade}
                onUpdateData={updateData}
              />
            )}

            {activeTab === 'SPOT' && (
              <MarketTab
                marketType="SPOT"
                data={data}
                riskStatus={riskStatus}
                privacyMode={privacyMode}
                selectedTradeId={selectedSpotTradeId}
                onSelectTrade={setSelectedSpotTradeId}
                onRequestAddTrade={handleRequestAddTrade}
                onEditTrade={(trade) =>
                  setTradeFormState({
                    open: true,
                    marketType: 'SPOT',
                    editingTrade: trade,
                  })
                }
                onDeleteTrade={handleDeleteTrade}
                onUpdateData={updateData}
              />
            )}

            {activeTab === 'RECAP' && (
              <RecapTab
                data={data}
                privacyMode={privacyMode}
                onOpenAccountsModal={() => setAccountsModalOpen(true)}
              />
            )}
          </div>
        </main>
      </div>

      {/* Mobile Floating Translucent Dark Pill Dock (Rules, Future, center crisp white ⚡, Spot, Recap) */}
      <nav
        className="md:hidden fixed bottom-4 left-1/2 -translate-x-1/2 z-30 w-[calc(100%-2rem)] max-w-md"
        aria-label="Mobile navigation"
      >
        <div className="flex items-center justify-between px-3 py-2 rounded-full bg-[#141417]/85 backdrop-blur-xl border border-white/[0.1] shadow-2xl">
          <button
            type="button"
            onClick={() => setActiveTab('RULES')}
            className={`flex flex-col items-center justify-center min-w-[54px] py-1 rounded-2xl transition-colors cursor-pointer ${
              activeTab === 'RULES' ? 'text-[#F4F4F5]' : 'text-zinc-500'
            }`}
          >
            <CheckSquare className="h-4.5 w-4.5" />
            <span className="text-[10px] font-medium mt-0.5">{t(lang, 'rules')}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setActiveTab('FUTURE');
              setSelectedFutureTradeId(null);
            }}
            className={`flex flex-col items-center justify-center min-w-[54px] py-1 rounded-2xl transition-colors cursor-pointer ${
              activeTab === 'FUTURE' ? 'text-[#F4F4F5]' : 'text-zinc-500'
            }`}
          >
            <CandlestickChart className="h-4.5 w-4.5" />
            <span className="text-[10px] font-medium mt-0.5">{t(lang, 'future')}</span>
          </button>

          {/* Center crisp white ⚡ button */}
          <button
            type="button"
            onClick={handleOpenScalp}
            aria-label={t(lang, 'scalpTrade')}
            className={`flex h-12 w-12 items-center justify-center rounded-full shadow-lg transition-transform active:scale-95 cursor-pointer ${
              futureLocked
                ? 'bg-[#27272E] text-zinc-500'
                : 'bg-[#F4F4F5] text-[#09090B] hover:bg-white'
            }`}
          >
            <Zap className="h-5 w-5 fill-current" />
          </button>

          <button
            type="button"
            onClick={() => {
              setActiveTab('SPOT');
              setSelectedSpotTradeId(null);
            }}
            className={`flex flex-col items-center justify-center min-w-[54px] py-1 rounded-2xl transition-colors cursor-pointer ${
              activeTab === 'SPOT' ? 'text-[#F4F4F5]' : 'text-zinc-500'
            }`}
          >
            <Coins className="h-4.5 w-4.5" />
            <span className="text-[10px] font-medium mt-0.5">{t(lang, 'spot')}</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('RECAP')}
            className={`flex flex-col items-center justify-center min-w-[54px] py-1 rounded-2xl transition-colors cursor-pointer ${
              activeTab === 'RECAP' ? 'text-[#F4F4F5]' : 'text-zinc-500'
            }`}
          >
            <BarChart3 className="h-4.5 w-4.5" />
            <span className="text-[10px] font-medium mt-0.5">{t(lang, 'recap')}</span>
          </button>
        </div>
      </nav>

      {/* Modals */}
      <RiskLockModal
        isOpen={riskLockMarket !== null}
        marketType={riskLockMarket ?? 'FUTURE'}
        breaches={
          riskLockMarket === 'SPOT' ? riskStatus.spotBreaches : riskStatus.futureBreaches
        }
        cooldownRemainingMs={riskStatus.cooldownRemainingMs}
        language={lang}
        onClose={() => setRiskLockMarket(null)}
      />

      {accountsModalOpen && (
        <AccountsCapitalManager
          data={data}
          privacyMode={privacyMode}
          mode="modal"
          onClose={() => setAccountsModalOpen(false)}
          onUpdateData={updateData}
        />
      )}

      {tradeFormState.open && (
        <TradeFormModal
          isOpen={tradeFormState.open}
          marketType={tradeFormState.marketType}
          data={data}
          privacyMode={privacyMode}
          editingTrade={tradeFormState.editingTrade}
          presetRuleCheck={tradeFormState.presetRuleCheck}
          onClose={() =>
            setTradeFormState((s) => ({ ...s, open: false, editingTrade: null }))
          }
          onSave={handleSaveTrade}
        />
      )}

      <CloudBackupModal
        backup={cloudBackupPreview}
        onRestore={handleConfirmRestoreCloud}
        onKeepLocal={handleKeepLocalBackup}
      />
    </div>
  );
}
