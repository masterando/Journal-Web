import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import {
  BarChart3,
  CandlestickChart,
  CheckSquare,
  Coins,
  Eye,
  EyeOff,
  PanelLeftClose,
  PanelLeftOpen,
  Settings,
  Zap,
} from 'lucide-react';
import { AccountsCapitalManager } from './components/AccountsCapitalManager';
import { CloudBackupModal } from './components/CloudBackupModal';
import {
  DesktopAccountPopover,
  DesktopSettingsMenuPopover,
} from './components/DesktopSidebarPopovers';
import { JournalLogo } from './components/JournalLogo';
import { MarketTab } from './components/MarketTab';
import { obsidianEase, obsidianSpring } from './components/MotionPrimitives';
import { RecapTab } from './components/RecapTab';
import { RiskLockModal } from './components/RiskLockModal';
import { RulesTab } from './components/RulesTab';
import { ScalpTradeView } from './components/ScalpTradeView';
import { CloudSyncControls, SettingsView } from './components/SettingsView';
import { TitleBar } from './components/TitleBar';
import { TradeFormModal } from './components/TradeFormModal';
import {
  CloudBackupPreview,
  fetchCloudSync,
  subscribeCloudSync,
  uploadCloudSync,
} from './services/cloudSync';
import {
  signInWithGoogle,
  signOutFromGoogle,
  subscribeToAuth,
} from './services/firebase';
import {
  JournalDataV9,
  JournalSettings,
  MainTab,
  MarketType,
  RuleCheckStatus,
  SettingsSubPage,
  Trade,
} from './types/journal';
import { evaluateRiskStatus, getTotalBalance } from './utils/calculations';
import { formatMoney, getLiveIdrRate, refreshLiveIdrRate } from './utils/format';
import { t } from './utils/i18n';
import {
  deleteImageFromIdb,
  getAllImagesFromIdb,
  isIdbImagePointer,
} from './utils/imageStore';
import {
  getTradeImageIdbKey,
  hydrateJournalDataWithImages,
  loadJournalData,
  saveJournalData,
  uid,
} from './utils/storage';

const PRIVACY_KEY = 'journal_obsidian_privacy_mode';
const AUTO_SYNC_KEY = 'journal_obsidian_auto_cloud_sync';
const LAST_SYNCED_KEY = 'journal_obsidian_last_synced_at';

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

  // Overlay views & desktop sidebar popovers
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [isDesktop, setIsDesktop] = useState<boolean>(() => {
    if (typeof window === 'undefined') return true;
    return window.matchMedia('(min-width: 768px)').matches;
  });
  const [scalpOpen, setScalpOpen] = useState(false);

  useEffect(() => {
    const mq = window.matchMedia('(min-width: 768px)');
    const handleChange = (e: MediaQueryListEvent) => setIsDesktop(e.matches);
    setIsDesktop(mq.matches);
    mq.addEventListener('change', handleChange);
    return () => mq.removeEventListener('change', handleChange);
  }, []);
  const [settingsSubPage, setSettingsSubPage] = useState<SettingsSubPage | null>(null);
  const [openedSettingsFromHome, setOpenedSettingsFromHome] = useState(false);
  const [settingsMenuOpen, setSettingsMenuOpen] = useState(false);
  const [accountPopoverOpen, setAccountPopoverOpen] = useState(false);
  const [signOutConfirmOpen, setSignOutConfirmOpen] = useState(false);

  const settingsTriggerRef = useRef<HTMLButtonElement | null>(null);
  const accountTriggerRef = useRef<HTMLButtonElement | null>(null);
  const settingsPopoverRef = useRef<HTMLDivElement | null>(null);
  const accountPopoverRef = useRef<HTMLDivElement | null>(null);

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

  // Live USD -> IDR exchange rate state (triggers immediate UI re-render when updated)
  const [, setLiveIdrRate] = useState<number>(() => getLiveIdrRate());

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
  const [lastSyncedAtMillis, setLastSyncedAtMillis] = useState<number | null>(() => {
    try {
      const raw = localStorage.getItem(LAST_SYNCED_KEY);
      if (!raw) return null;
      const parsed = Number(raw);
      return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
    } catch {
      return null;
    }
  });
  const [syncStatusMessage, setSyncStatusMessage] = useState<string | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [cloudBackupPreview, setCloudBackupPreview] = useState<CloudBackupPreview | null>(null);

  // Track mutations & sync refs for debounced 2-way auto-sync without upload loops
  const [mutationTick, setMutationTick] = useState(0);
  const debounceTimerRef = useRef<number | null>(null);
  const latestDataRef = useRef<JournalDataV9>(data);
  latestDataRef.current = data;
  const lastSyncedRef = useRef<number | null>(lastSyncedAtMillis);
  lastSyncedRef.current = lastSyncedAtMillis;
  const isUploadingRef = useRef(false);
  const isCheckingInitialBackupRef = useRef(false);
  const dismissedRemoteAtRef = useRef<number | null>(null);
  const cloudBackupPreviewRef = useRef<CloudBackupPreview | null>(cloudBackupPreview);
  cloudBackupPreviewRef.current = cloudBackupPreview;

  const setPersistedLastSyncedAt = useCallback((ts: number | null) => {
    lastSyncedRef.current = ts;
    setLastSyncedAtMillis(ts);
    try {
      if (ts === null) {
        localStorage.removeItem(LAST_SYNCED_KEY);
      } else {
        localStorage.setItem(LAST_SYNCED_KEY, String(ts));
      }
    } catch {
      // ignore
    }
  }, []);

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

  // Hydrate IndexedDB chart screenshots on startup without triggering cloud auto-sync,
  // and transparently migrate any legacy inline localStorage base64 screenshots into IndexedDB
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const initialTrades = latestDataRef.current.trades;
      const hasLegacyInline = initialTrades.some(
        (tr) =>
          tr.screenshotPath.startsWith('data:image/') ||
          tr.afterScreenshotPath.startsWith('data:image/')
      );
      const hasPointers = initialTrades.some(
        (tr) =>
          isIdbImagePointer(tr.screenshotPath) ||
          isIdbImagePointer(tr.afterScreenshotPath)
      );

      const imageMap = await getAllImagesFromIdb();
      if (cancelled) return;

      if (hasPointers) {
        setData((prev) => {
          const { data: hydrated, changed } = hydrateJournalDataWithImages(prev, imageMap);
          return changed ? hydrated : prev;
        });
      }

      if (hasLegacyInline) {
        saveJournalData(latestDataRef.current);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  // Refresh live USD -> IDR exchange rate on mount and whenever displayCurrency is IDR
  useEffect(() => {
    let cancelled = false;
    void refreshLiveIdrRate().then((rate) => {
      if (!cancelled) {
        setLiveIdrRate(rate);
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (data.settings.displayCurrency !== 'IDR') return;
    let cancelled = false;
    void refreshLiveIdrRate().then((rate) => {
      if (!cancelled) {
        setLiveIdrRate(rate);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [data.settings.displayCurrency]);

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
    isCheckingInitialBackupRef.current = true;
    try {
      const user = await signInWithGoogle();
      setAuthUser(user);
      await checkCloudBackupForUser(user.uid, false);
    } finally {
      isCheckingInitialBackupRef.current = false;
    }
  }, [checkCloudBackupForUser]);

  const handleSignOutGoogle = useCallback(async () => {
    if (debounceTimerRef.current) {
      window.clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    await signOutFromGoogle();
    dismissedRemoteAtRef.current = null;
    setAuthUser(null);
    setPersistedLastSyncedAt(null);
    setSyncStatusMessage(null);
    setSyncError(null);
  }, [setPersistedLastSyncedAt]);

  const handleSyncNow = useCallback(async () => {
    if (!authUser) return;
    setIsSyncing(true);
    setSyncError(null);
    isUploadingRef.current = true;
    try {
      const res = await uploadCloudSync(authUser.uid, latestDataRef.current);
      setPersistedLastSyncedAt(res.updatedAtMillis);
      setSyncStatusMessage(
        `Synced ${res.tradeCount} trades (${(res.byteSize / 1024).toFixed(1)} KB) to Cloud.`
      );
    } catch (err) {
      setSyncError(err instanceof Error ? err.message : 'Cloud sync failed.');
    } finally {
      isUploadingRef.current = false;
      setIsSyncing(false);
    }
  }, [authUser, setPersistedLastSyncedAt]);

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

  // Real-time 2-way Cloud Sync pull (onSnapshot) when signed in & Auto Cloud Sync is enabled
  useEffect(() => {
    if (!authUser || !autoCloudSync || cloudBackupPreview !== null) {
      return;
    }

    const unsubscribe = subscribeCloudSync(authUser.uid, (remote) => {
      if (
        isUploadingRef.current ||
        isCheckingInitialBackupRef.current ||
        cloudBackupPreviewRef.current !== null
      ) {
        return;
      }

      const baseline = Math.max(
        lastSyncedRef.current ?? 0,
        dismissedRemoteAtRef.current ?? 0
      );

      if (remote.updatedAtMillis > baseline + 500) {
        updateData(() => remote.parsedData, { skipAutoSync: true });
        setPersistedLastSyncedAt(remote.updatedAtMillis);
        setSyncStatusMessage(`Auto-synced from ${remote.deviceName}.`);
        setSyncError(null);
      }
    });

    return () => {
      unsubscribe();
    };
  }, [authUser, autoCloudSync, cloudBackupPreview, updateData, setPersistedLastSyncedAt]);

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
      isUploadingRef.current = true;
      try {
        const res = await uploadCloudSync(authUser.uid, latestDataRef.current);
        setPersistedLastSyncedAt(res.updatedAtMillis);
        setSyncStatusMessage(
          `Auto-synced ${res.tradeCount} trades (${(res.byteSize / 1024).toFixed(1)} KB).`
        );
      } catch (err) {
        setSyncError(err instanceof Error ? err.message : 'Auto cloud sync failed.');
      } finally {
        isUploadingRef.current = false;
        setIsSyncing(false);
      }
    }, 3000);

    return () => {
      if (debounceTimerRef.current) {
        window.clearTimeout(debounceTimerRef.current);
      }
    };
  }, [authUser, autoCloudSync, mutationTick, cloudBackupPreview, setPersistedLastSyncedAt]);

  const handleConfirmRestoreCloud = () => {
    if (!cloudBackupPreview) return;
    dismissedRemoteAtRef.current = null;
    updateData(() => cloudBackupPreview.parsedData, { skipAutoSync: true });
    setPersistedLastSyncedAt(cloudBackupPreview.updatedAtMillis);
    setSyncStatusMessage(
      `Restored ${cloudBackupPreview.tradeCount} trades from ${cloudBackupPreview.deviceName}.`
    );
    setCloudBackupPreview(null);
  };

  const handleKeepLocalBackup = () => {
    if (cloudBackupPreview) {
      dismissedRemoteAtRef.current = cloudBackupPreview.updatedAtMillis;
    }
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

  const setPrivacyModeValue = useCallback((next: boolean) => {
    setPrivacyMode(next);
    try {
      localStorage.setItem(PRIVACY_KEY, String(next));
    } catch {
      // ignore
    }
  }, []);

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

  const updateSettings = useCallback(
    (patch: Partial<JournalSettings>) => {
      updateData((prev) => ({
        ...prev,
        settings: { ...prev.settings, ...patch },
      }));
    },
    [updateData]
  );

  // Dismiss desktop Settings & Account popovers on outside click
  useEffect(() => {
    if (!settingsMenuOpen && !accountPopoverOpen) return;

    const handleMouseDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (settingsMenuOpen) {
        const inPopover = settingsPopoverRef.current?.contains(target);
        const inTrigger = settingsTriggerRef.current?.contains(target);
        if (!inPopover && !inTrigger) {
          setSettingsMenuOpen(false);
        }
      }
      if (accountPopoverOpen) {
        const inPopover = accountPopoverRef.current?.contains(target);
        const inTrigger = accountTriggerRef.current?.contains(target);
        if (!inPopover && !inTrigger) {
          setAccountPopoverOpen(false);
        }
      }
    };

    document.addEventListener('mousedown', handleMouseDown);
    return () => {
      document.removeEventListener('mousedown', handleMouseDown);
    };
  }, [settingsMenuOpen, accountPopoverOpen]);

  const riskStatus = useMemo(() => evaluateRiskStatus(data, nowMillis), [data, nowMillis]);
  const totalBalance = useMemo(() => getTotalBalance(data), [data]);

  const isRiskEditLocked = useMemo(
    () =>
      data.settings.lastRiskLimitSavedAtMillis > 0 &&
      data.settings.lastRiskLimitSavedAtMillis + 7 * 24 * 3600 * 1000 > nowMillis,
    [data.settings.lastRiskLimitSavedAtMillis, nowMillis]
  );

  const hasLiveTimer = useMemo(
    () => riskStatus.cooldownRemainingMs > 0 || isRiskEditLocked,
    [riskStatus.cooldownRemainingMs, isRiskEditLocked]
  );

  useEffect(() => {
    if (!hasLiveTimer) return;
    const id = window.setInterval(() => setNowMillis(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [hasLiveTimer]);

  const lang = data.settings.appLanguage;

  const handleSelectMainTab = useCallback((tab: MainTab) => {
    setSettingsSubPage(null);
    setSettingsMenuOpen(false);
    setAccountPopoverOpen(false);
    setActiveTab(tab);
    if (tab === 'FUTURE') setSelectedFutureTradeId(null);
    if (tab === 'SPOT') setSelectedSpotTradeId(null);
  }, []);

  const handleOpenScalp = useCallback(() => {
    setSettingsMenuOpen(false);
    setAccountPopoverOpen(false);
    if (riskStatus.futureBreaches.length > 0) {
      setRiskLockMarket('FUTURE');
      return;
    }
    setScalpOpen(true);
  }, [riskStatus.futureBreaches.length]);

  const handleRequestAddTrade = useCallback(
    (market: MarketType) => {
      setSettingsMenuOpen(false);
      setAccountPopoverOpen(false);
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
    },
    [riskStatus.futureBreaches, riskStatus.spotBreaches]
  );

  // Conflict-free global desktop keyboard shortcuts
  useEffect(() => {
    const isEditableElement = (el: EventTarget | null): boolean => {
      if (!(el instanceof HTMLElement)) return false;
      const tag = el.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
      if (el.isContentEditable || el.getAttribute('contenteditable') === 'true') return true;
      return Boolean(el.closest('input, textarea, select, [contenteditable="true"]'));
    };

    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing) return;

      // Escape closes the topmost open App-level popover/modal cleanly
      if (e.key === 'Escape') {
        if (signOutConfirmOpen) {
          setSignOutConfirmOpen(false);
          return;
        }
        if (cloudBackupPreview !== null) {
          setCloudBackupPreview(null);
          return;
        }
        if (riskLockMarket !== null) {
          setRiskLockMarket(null);
          return;
        }
        if (tradeFormState.open) {
          // TradeFormModal handles its own Escape listener cleanly
          return;
        }
        if (scalpOpen) {
          setScalpOpen(false);
          return;
        }
        if (accountsModalOpen) {
          setAccountsModalOpen(false);
          return;
        }
        if (settingsMenuOpen || accountPopoverOpen) {
          setSettingsMenuOpen(false);
          setAccountPopoverOpen(false);
          return;
        }
        return;
      }

      // Strictly ignore whenever modifier keys are held or repeating
      if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;

      // Strictly ignore whenever focus is inside any editable form field
      if (isEditableElement(e.target) || isEditableElement(document.activeElement)) return;

      // Ignore single-key shortcuts while any blocking modal is open (including AiCoachModal / Lightbox)
      const hasBlockingModal =
        scalpOpen ||
        tradeFormState.open ||
        riskLockMarket !== null ||
        cloudBackupPreview !== null ||
        accountsModalOpen ||
        signOutConfirmOpen ||
        Boolean(document.querySelector('[role="dialog"][aria-modal="true"]'));

      if (hasBlockingModal) return;

      const key = e.key;
      if (key === '1') {
        e.preventDefault();
        handleSelectMainTab('RULES');
      } else if (key === '2') {
        e.preventDefault();
        handleSelectMainTab('FUTURE');
      } else if (key === '3') {
        e.preventDefault();
        handleSelectMainTab('SPOT');
      } else if (key === '4') {
        e.preventDefault();
        handleSelectMainTab('RECAP');
      } else if (key === 's' || key === 'S') {
        e.preventDefault();
        handleOpenScalp();
      } else if (key === 'n' || key === 'N') {
        e.preventDefault();
        handleRequestAddTrade(activeTab === 'SPOT' ? 'SPOT' : 'FUTURE');
      } else if (key === 'h' || key === 'H') {
        e.preventDefault();
        togglePrivacy();
      }
    };

    window.addEventListener('keydown', handleGlobalKeyDown);
    return () => window.removeEventListener('keydown', handleGlobalKeyDown);
  }, [
    activeTab,
    scalpOpen,
    tradeFormState.open,
    riskLockMarket,
    cloudBackupPreview,
    accountsModalOpen,
    signOutConfirmOpen,
    settingsMenuOpen,
    accountPopoverOpen,
    handleSelectMainTab,
    handleOpenScalp,
    handleRequestAddTrade,
    togglePrivacy,
  ]);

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
    void deleteImageFromIdb(getTradeImageIdbKey(tradeId, 'before'));
    void deleteImageFromIdb(getTradeImageIdbKey(tradeId, 'after'));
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

  const formattedBalance = formatMoney(totalBalance, data.settings.displayCurrency, privacyMode);
  const futureLocked = riskStatus.futureBreaches.length > 0;
  const showScalpShortcut = data.settings.showScalpShortcut !== false;

  return (
    <MotionConfig reducedMotion="user">
    <div className="h-screen bg-[#09090B] text-[#F4F4F5] flex flex-col overflow-hidden">
      <TitleBar
        onOpenSettings={() => {
          setSettingsMenuOpen(false);
          setAccountPopoverOpen(false);
          setOpenedSettingsFromHome(true);
          setSettingsSubPage('HOME');
        }}
      />
      <div className="flex-1 min-h-0 flex relative overflow-hidden">
      {/* Desktop Left Sidebar (EXACTLY 4 tabs + ScalpTrade — ALWAYS visible on desktop) */}
      <motion.aside
        initial={false}
        animate={{ width: sidebarCollapsed ? 52 : 228 }}
        transition={{
          duration: 0.2,
          delay: sidebarCollapsed ? 0.05 : 0,
          ease: [0.22, 1, 0.36, 1],
        }}
        className={`hidden md:flex md:flex-col md:fixed md:top-9 md:bottom-0 md:left-0 overflow-hidden transition-colors duration-200 z-30 ${
          sidebarCollapsed
            ? 'bg-transparent border-r border-transparent px-1.5 pt-2.5 pb-2.5'
            : 'bg-[#141418] border-r border-white/[0.10] px-3 py-5'
        }`}
      >
        {/* Brand + Compact Balance Pill underneath (NO Equity label, NO pulsing dot) */}
        <div
          className={`flex items-start ${
            sidebarCollapsed ? 'pl-0.5 mb-5' : 'justify-between gap-2 px-1.5 mb-6'
          }`}
        >
          <div className="flex items-start gap-2.5 min-w-0">
            {sidebarCollapsed ? (
              <button
                type="button"
                onClick={() => setSidebarCollapsed(false)}
                className="group tap-press w-9 h-9 shrink-0 rounded-xl flex items-center justify-center text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.06] transition-colors cursor-pointer"
                aria-label="Open sidebar"
                title="Open sidebar"
              >
                <span className="relative flex items-center justify-center w-5 h-5">
                  <span className="flex items-center justify-center transition-opacity duration-[120ms] opacity-100 group-hover:opacity-0">
                    <JournalLogo size={20} />
                  </span>
                  <PanelLeftOpen className="absolute inset-0 m-auto h-[18px] w-[18px] transition-opacity duration-[120ms] opacity-0 group-hover:opacity-100" />
                </span>
              </button>
            ) : (
              <JournalLogo size={32} />
            )}

            <AnimatePresence initial={false}>
              {!sidebarCollapsed && (
                <motion.div
                  key="sidebar-brand-text"
                  initial={{ opacity: 0 }}
                  animate={{
                    opacity: 1,
                    transition: { duration: 0.18, delay: 0.1, ease: 'easeOut' },
                  }}
                  exit={{
                    opacity: 0,
                    transition: { duration: 0.09, ease: 'easeOut' },
                  }}
                  className="min-w-0 whitespace-nowrap overflow-hidden"
                >
                  <div className="text-base font-bold tracking-tight text-[#F4F4F5] leading-tight">
                    Journal
                  </div>
                  <div className="inline-block mt-1 px-2.5 py-0.5 rounded-full bg-[#1C1C23] border border-white/[0.10] font-num text-xs font-semibold text-zinc-200">
                    <AnimatePresence mode="wait" initial={false}>
                      <motion.span
                        key={privacyMode ? 'masked' : 'visible'}
                        initial={{ filter: 'blur(4px)', opacity: 0 }}
                        animate={{ filter: 'blur(0px)', opacity: 1 }}
                        exit={{ filter: 'blur(4px)', opacity: 0 }}
                        transition={{ duration: 0.16, ease: obsidianEase }}
                        className="inline-block privacy-blur-transition"
                      >
                        {formattedBalance}
                      </motion.span>
                    </AnimatePresence>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {!sidebarCollapsed && (
            <button
              type="button"
              onClick={() => setSidebarCollapsed(true)}
              className="tap-press p-1.5 -mr-1 rounded-lg text-zinc-500 hover:text-zinc-200 hover:bg-white/[0.06] transition-colors cursor-pointer shrink-0"
              aria-label="Collapse sidebar"
              title="Collapse sidebar"
            >
              <PanelLeftClose className="h-4 w-4" />
            </button>
          )}
        </div>

        {/* Navigation Links: Rules, Future, ScalpTrade, Spot, Recap */}
        <nav className="flex-1 space-y-1" aria-label="Primary navigation">
          <button
            type="button"
            onClick={() => handleSelectMainTab('RULES')}
            title={sidebarCollapsed ? t(lang, 'rules') : undefined}
            aria-label={t(lang, 'rules')}
            className={`relative z-10 flex items-center justify-start rounded-xl text-sm font-medium transition-colors cursor-pointer border border-transparent overflow-hidden ${
              sidebarCollapsed
                ? 'w-9 h-9 mx-auto pl-2.5 pr-0'
                : 'w-full gap-2.5 px-3 py-2'
            } ${
              activeTab === 'RULES' && settingsSubPage === null
                ? 'text-white'
                : 'text-zinc-300 hover:text-white hover:bg-white/[0.06]'
            }`}
          >
            {activeTab === 'RULES' && settingsSubPage === null && (
              <motion.div
                layoutId="sidebar-active-pill"
                transition={obsidianSpring}
                className="absolute inset-0 z-0 pointer-events-none rounded-xl bg-[#23232B] border border-white/[0.10]"
              />
            )}
            <span className="relative z-10 flex items-center gap-2.5 min-w-0">
              <CheckSquare className="h-4 w-4 shrink-0" />
              <AnimatePresence initial={false}>
                {!sidebarCollapsed && (
                  <motion.span
                    key="sidebar-label-rules"
                    initial={{ opacity: 0 }}
                    animate={{
                      opacity: 1,
                      transition: { duration: 0.18, delay: 0.1, ease: 'easeOut' },
                    }}
                    exit={{
                      opacity: 0,
                      transition: { duration: 0.09, ease: 'easeOut' },
                    }}
                    className="whitespace-nowrap overflow-hidden"
                  >
                    {t(lang, 'rules')}
                  </motion.span>
                )}
              </AnimatePresence>
            </span>
          </button>

          <button
            type="button"
            onClick={() => handleSelectMainTab('FUTURE')}
            title={sidebarCollapsed ? t(lang, 'future') : undefined}
            aria-label={t(lang, 'future')}
            className={`relative z-10 flex items-center justify-start rounded-xl text-sm font-medium transition-colors cursor-pointer border border-transparent overflow-hidden ${
              sidebarCollapsed
                ? 'w-9 h-9 mx-auto pl-2.5 pr-0'
                : 'w-full gap-2.5 px-3 py-2'
            } ${
              activeTab === 'FUTURE' && settingsSubPage === null
                ? 'text-white'
                : 'text-zinc-300 hover:text-white hover:bg-white/[0.06]'
            }`}
          >
            {activeTab === 'FUTURE' && settingsSubPage === null && (
              <motion.div
                layoutId="sidebar-active-pill"
                transition={obsidianSpring}
                className="absolute inset-0 z-0 pointer-events-none rounded-xl bg-[#23232B] border border-white/[0.10]"
              />
            )}
            <span className="relative z-10 flex items-center gap-2.5 min-w-0">
              <CandlestickChart className="h-4 w-4 shrink-0" />
              <AnimatePresence initial={false}>
                {!sidebarCollapsed && (
                  <motion.span
                    key="sidebar-label-future"
                    initial={{ opacity: 0 }}
                    animate={{
                      opacity: 1,
                      transition: { duration: 0.18, delay: 0.1, ease: 'easeOut' },
                    }}
                    exit={{
                      opacity: 0,
                      transition: { duration: 0.09, ease: 'easeOut' },
                    }}
                    className="whitespace-nowrap overflow-hidden"
                  >
                    {t(lang, 'future')}
                  </motion.span>
                )}
              </AnimatePresence>
            </span>
          </button>

          {/* Center ScalpTrade Action */}
          {showScalpShortcut && (
            <div className="py-1.5">
              <button
                type="button"
                onClick={handleOpenScalp}
                title={sidebarCollapsed ? t(lang, 'scalpTrade') : undefined}
                aria-label={t(lang, 'scalpTrade')}
                className={`relative z-30 tap-press flex items-center justify-start rounded-xl text-sm font-semibold transition-colors cursor-pointer bg-transparent border border-transparent overflow-hidden ${
                  sidebarCollapsed
                    ? 'w-9 h-9 mx-auto pl-2.5 pr-0'
                    : 'w-full gap-2.5 px-3 py-2'
                } ${
                  futureLocked
                    ? 'text-zinc-500 opacity-65 hover:bg-white/[0.06]'
                    : 'text-zinc-100 hover:text-white hover:bg-white/[0.06]'
                }`}
              >
                <Zap className="h-4 w-4 fill-current shrink-0" />
                <AnimatePresence initial={false}>
                  {!sidebarCollapsed && (
                    <motion.span
                      key="sidebar-label-scalp"
                      initial={{ opacity: 0 }}
                      animate={{
                        opacity: 1,
                        transition: { duration: 0.18, delay: 0.1, ease: 'easeOut' },
                      }}
                      exit={{
                        opacity: 0,
                        transition: { duration: 0.09, ease: 'easeOut' },
                      }}
                      className="whitespace-nowrap overflow-hidden"
                    >
                      {t(lang, 'scalpTrade')}
                    </motion.span>
                  )}
                </AnimatePresence>
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={() => handleSelectMainTab('SPOT')}
            title={sidebarCollapsed ? t(lang, 'spot') : undefined}
            aria-label={t(lang, 'spot')}
            className={`relative z-10 flex items-center justify-start rounded-xl text-sm font-medium transition-colors cursor-pointer border border-transparent overflow-hidden ${
              sidebarCollapsed
                ? 'w-9 h-9 mx-auto pl-2.5 pr-0'
                : 'w-full gap-2.5 px-3 py-2'
            } ${
              activeTab === 'SPOT' && settingsSubPage === null
                ? 'text-white'
                : 'text-zinc-300 hover:text-white hover:bg-white/[0.06]'
            }`}
          >
            {activeTab === 'SPOT' && settingsSubPage === null && (
              <motion.div
                layoutId="sidebar-active-pill"
                transition={obsidianSpring}
                className="absolute inset-0 z-0 pointer-events-none rounded-xl bg-[#23232B] border border-white/[0.10]"
              />
            )}
            <span className="relative z-10 flex items-center gap-2.5 min-w-0">
              <Coins className="h-4 w-4 shrink-0" />
              <AnimatePresence initial={false}>
                {!sidebarCollapsed && (
                  <motion.span
                    key="sidebar-label-spot"
                    initial={{ opacity: 0 }}
                    animate={{
                      opacity: 1,
                      transition: { duration: 0.18, delay: 0.1, ease: 'easeOut' },
                    }}
                    exit={{
                      opacity: 0,
                      transition: { duration: 0.09, ease: 'easeOut' },
                    }}
                    className="whitespace-nowrap overflow-hidden"
                  >
                    {t(lang, 'spot')}
                  </motion.span>
                )}
              </AnimatePresence>
            </span>
          </button>

          <button
            type="button"
            onClick={() => handleSelectMainTab('RECAP')}
            title={sidebarCollapsed ? t(lang, 'recap') : undefined}
            aria-label={t(lang, 'recap')}
            className={`relative z-10 flex items-center justify-start rounded-xl text-sm font-medium transition-colors cursor-pointer border border-transparent overflow-hidden ${
              sidebarCollapsed
                ? 'w-9 h-9 mx-auto pl-2.5 pr-0'
                : 'w-full gap-2.5 px-3 py-2'
            } ${
              activeTab === 'RECAP' && settingsSubPage === null
                ? 'text-white'
                : 'text-zinc-300 hover:text-white hover:bg-white/[0.06]'
            }`}
          >
            {activeTab === 'RECAP' && settingsSubPage === null && (
              <motion.div
                layoutId="sidebar-active-pill"
                transition={obsidianSpring}
                className="absolute inset-0 z-0 pointer-events-none rounded-xl bg-[#23232B] border border-white/[0.10]"
              />
            )}
            <span className="relative z-10 flex items-center gap-2.5 min-w-0">
              <BarChart3 className="h-4 w-4 shrink-0" />
              <AnimatePresence initial={false}>
                {!sidebarCollapsed && (
                  <motion.span
                    key="sidebar-label-recap"
                    initial={{ opacity: 0 }}
                    animate={{
                      opacity: 1,
                      transition: { duration: 0.18, delay: 0.1, ease: 'easeOut' },
                    }}
                    exit={{
                      opacity: 0,
                      transition: { duration: 0.09, ease: 'easeOut' },
                    }}
                    className="whitespace-nowrap overflow-hidden"
                  >
                    {t(lang, 'recap')}
                  </motion.span>
                )}
              </AnimatePresence>
            </span>
          </button>
        </nav>

        {/* Bottom Footer: Collapsed icon stack OR Expanded Google Account + Settings Box */}
        <div
          className={`transition-colors duration-200 ${
            sidebarCollapsed
              ? 'pt-0 border-t border-transparent'
              : 'pt-3 border-t border-white/[0.08]'
          }`}
        >
          <div
            className={`w-full flex transition-colors duration-200 ${
              sidebarCollapsed
                ? 'flex-col-reverse items-center gap-2 bg-transparent border border-transparent p-0'
                : 'flex-row items-center justify-between gap-2 rounded-xl bg-[#1C1C23] border border-white/[0.10] px-2.5 py-2'
            }`}
          >
            <button
              ref={accountTriggerRef}
              type="button"
              onClick={() => {
                setSettingsMenuOpen(false);
                setAccountPopoverOpen((prev) => !prev);
              }}
              aria-expanded={accountPopoverOpen}
              aria-haspopup="dialog"
              className={`tap-press flex items-center overflow-hidden cursor-pointer transition-colors ${
                sidebarCollapsed
                  ? `w-9 h-9 rounded-full justify-start pl-1 pr-0 ${
                      accountPopoverOpen ? 'ring-2 ring-white/25 bg-white/[0.08]' : 'hover:bg-white/[0.06]'
                    }`
                  : `gap-2 flex-1 min-w-0 text-left rounded-lg px-1 py-0.5 -mx-1 ${
                      accountPopoverOpen ? 'bg-white/[0.08]' : 'hover:bg-white/[0.05]'
                    }`
              }`}
              aria-label={authUser ? 'Account & Cloud Sync' : 'Sign in & Cloud Sync'}
              title={authUser ? 'Account & Cloud Sync' : 'Sign in & Cloud Sync'}
            >
              {authUser ? (
                <>
                  {authUser.photoURL ? (
                    <img
                      src={authUser.photoURL}
                      alt={authUser.displayName ?? 'Google Account'}
                      referrerPolicy="no-referrer"
                      className={`rounded-full object-cover shrink-0 ${
                        sidebarCollapsed
                          ? 'w-7 h-7 border border-white/[0.14]'
                          : 'w-6 h-6 border border-white/[0.1]'
                      }`}
                    />
                  ) : (
                    <div
                      className={`rounded-full bg-[#1D1D22] flex items-center justify-center font-semibold text-zinc-200 shrink-0 ${
                        sidebarCollapsed
                          ? 'w-7 h-7 border border-white/[0.14] text-[11px]'
                          : 'w-6 h-6 border border-white/[0.1] text-[10px]'
                      }`}
                    >
                      {(authUser.displayName ?? authUser.email ?? 'U').slice(0, 1).toUpperCase()}
                    </div>
                  )}
                  <AnimatePresence initial={false}>
                    {!sidebarCollapsed && (
                      <motion.span
                        key="sidebar-account-name"
                        initial={{ opacity: 0 }}
                        animate={{
                          opacity: 1,
                          transition: { duration: 0.18, delay: 0.1, ease: 'easeOut' },
                        }}
                        exit={{
                          opacity: 0,
                          transition: { duration: 0.09, ease: 'easeOut' },
                        }}
                        className="text-xs font-medium text-zinc-100 truncate min-w-0 whitespace-nowrap overflow-hidden"
                      >
                        {authUser.displayName || 'Google Account'}
                      </motion.span>
                    )}
                  </AnimatePresence>
                </>
              ) : (
                <>
                  <span
                    className={`flex items-center justify-center shrink-0 ${
                      sidebarCollapsed ? 'w-7 h-7' : ''
                    }`}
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
                  </span>
                  <AnimatePresence initial={false}>
                    {!sidebarCollapsed && (
                      <motion.span
                        key="sidebar-account-signin"
                        initial={{ opacity: 0 }}
                        animate={{
                          opacity: 1,
                          transition: { duration: 0.18, delay: 0.1, ease: 'easeOut' },
                        }}
                        exit={{
                          opacity: 0,
                          transition: { duration: 0.09, ease: 'easeOut' },
                        }}
                        className="text-xs font-medium text-zinc-200 truncate min-w-0 whitespace-nowrap overflow-hidden"
                      >
                        Sign in
                      </motion.span>
                    )}
                  </AnimatePresence>
                </>
              )}
            </button>

            <div className="flex items-center gap-1 shrink-0">
              <button
                ref={settingsTriggerRef}
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setAccountPopoverOpen(false);
                  setSettingsMenuOpen((prev) => !prev);
                }}
                aria-expanded={settingsMenuOpen}
                aria-haspopup="menu"
                className={`tap-press flex items-center justify-center cursor-pointer transition-colors ${
                  sidebarCollapsed ? 'w-9 h-9 rounded-xl' : 'p-1 rounded-lg'
                } ${
                  settingsMenuOpen || settingsSubPage !== null
                    ? 'text-[#F4F4F5] bg-white/[0.10] hover:bg-white/[0.14]'
                    : 'text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.06]'
                }`}
                aria-label="Settings"
                title={t(lang, 'settings')}
              >
                <Settings className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>
      </motion.aside>

      {/* Main Content Area */}
      <motion.div
        initial={false}
        animate={{ paddingLeft: isDesktop ? (sidebarCollapsed ? 52 : 228) : 0 }}
        transition={{
          duration: 0.2,
          delay: sidebarCollapsed ? 0.05 : 0,
          ease: [0.22, 1, 0.36, 1],
        }}
        className="flex-1 h-full overflow-y-auto obsidian-scroll flex flex-col min-w-0"
      >
        {/* Mobile-Only Top Floating Bar (hidden while viewing mobile full-screen Settings) */}
        <header
          className={`${
            settingsSubPage !== null ? 'hidden' : 'md:hidden'
          } fixed top-9 left-0 right-0 z-40 pointer-events-none px-4 pt-3`}
        >
          <div className="mx-auto w-full max-w-5xl pointer-events-auto rounded-3xl bg-[#141417]/80 backdrop-blur-md border border-white/[0.10] shadow-lg shadow-black/40 px-4 py-2.5 flex items-center justify-between gap-4">
            {/* Left: App icon + "Journal" + compact balance pill underneath (NO Equity label, NO pulsing dot) */}
            <div className="flex items-center gap-3 min-w-0">
              <JournalLogo size={32} />
              <div className="min-w-0">
                <div className="text-sm font-bold tracking-tight text-[#F4F4F5] leading-none">
                  Journal
                </div>
                <div className="inline-block mt-1 px-2 py-0.5 rounded-full bg-[#1D1D22] font-num text-[11px] font-semibold text-zinc-200 leading-tight">
                  <AnimatePresence mode="wait" initial={false}>
                    <motion.span
                      key={privacyMode ? 'masked' : 'visible'}
                      initial={{ filter: 'blur(4px)', opacity: 0 }}
                      animate={{ filter: 'blur(0px)', opacity: 1 }}
                      exit={{ filter: 'blur(4px)', opacity: 0 }}
                      transition={{ duration: 0.16, ease: obsidianEase }}
                      className="inline-block privacy-blur-transition"
                    >
                      {formattedBalance}
                    </motion.span>
                  </AnimatePresence>
                </div>
              </div>
            </div>

            {/* Right: Eye (Privacy Mode) + Settings gear */}
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={togglePrivacy}
                className={`tap-press p-2.5 rounded-full cursor-pointer ${
                  privacyMode
                    ? 'bg-[#F4F4F5] text-[#09090B]'
                    : 'bg-[#1D1D22] text-zinc-300 hover:text-white'
                }`}
                aria-label="Toggle Privacy Mode"
                title={t(lang, 'privacyMode')}
              >
                <AnimatePresence mode="wait" initial={false}>
                  <motion.span
                    key={privacyMode ? 'eye-off' : 'eye-on'}
                    initial={{ scale: 0.75, opacity: 0 }}
                    animate={{ scale: 1, opacity: 1 }}
                    exit={{ scale: 0.75, opacity: 0 }}
                    transition={{ duration: 0.16, ease: obsidianEase }}
                    className="flex items-center justify-center"
                  >
                    {privacyMode ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </motion.span>
                </AnimatePresence>
              </button>

              <button
                type="button"
                onClick={() => {
                  setOpenedSettingsFromHome(true);
                  setSettingsSubPage('HOME');
                }}
                className="tap-press p-2.5 rounded-full bg-[#1D1D22] text-zinc-300 hover:text-white cursor-pointer"
                aria-label="Open Settings"
                title={t(lang, 'settings')}
              >
                <span
                  aria-hidden="true"
                  className="h-4 w-4 flex flex-col items-center justify-center gap-[5px]"
                >
                  <span className="w-[18px] h-[2px] rounded-full bg-current" />
                  <span className="w-[18px] h-[2px] rounded-full bg-current" />
                </span>
              </button>
            </div>
          </div>
        </header>

        {/* Active Tab or Embedded Settings Sub-Page Viewport */}
        <main
          className={`flex-1 ${
            settingsSubPage !== null
              ? 'pt-3 pb-10 md:pt-5 md:pb-8'
              : 'pt-24 md:pt-5 pb-28 md:pb-8'
          }`}
        >
          <div className="w-full max-w-[1600px] md:max-w-[min(1600px,calc(100vw-228px))] mx-auto px-4 md:px-6">
            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={settingsSubPage !== null ? `settings-${settingsSubPage}` : `tab-${activeTab}`}
                initial={{ opacity: 0, y: 5 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -3 }}
                transition={{ duration: 0.16, ease: obsidianEase }}
              >
                {settingsSubPage !== null ? (
                  <SettingsView
                    data={data}
                    initialSubPage={settingsSubPage}
                    privacyMode={privacyMode}
                    nowMillis={nowMillis}
                    cooldownRemainingMs={riskStatus.cooldownRemainingMs}
                    cloudSync={cloudSyncControls}
                    embedded
                    openedFromHome={openedSettingsFromHome}
                    onTogglePrivacy={togglePrivacy}
                    onBack={() => setSettingsSubPage(null)}
                    onUpdateData={updateData}
                  />
                ) : (
                  <>
                    {activeTab === 'RULES' && (
                      <RulesTab
                        data={data}
                        riskStatus={riskStatus}
                        privacyMode={privacyMode}
                        onUpdateData={updateData}
                        onOpenRiskLimitSettings={() => {
                          setOpenedSettingsFromHome(false);
                          setSettingsSubPage('RISK_LIMIT');
                        }}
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
                  </>
                )}
              </motion.div>
            </AnimatePresence>
          </div>
        </main>
      </motion.div>
      </div>

      {/* Desktop Floating Secondary Settings Menu + Cascading Preferences Flyout */}
      <DesktopSettingsMenuPopover
        open={settingsMenuOpen}
        popoverRef={settingsPopoverRef}
        data={data}
        activeSubPage={settingsSubPage}
        privacyMode={privacyMode}
        isRiskEditLocked={isRiskEditLocked}
        sidebarCollapsed={sidebarCollapsed}
        onSelectSubPage={(page) => {
          setSettingsMenuOpen(false);
          setAccountPopoverOpen(false);
          setOpenedSettingsFromHome(false);
          setSettingsSubPage(page);
        }}
        onUpdateSettings={updateSettings}
        onSetPrivacyMode={setPrivacyModeValue}
      />

      {/* Desktop Floating Account & Cloud Sync Popover */}
      <DesktopAccountPopover
        open={accountPopoverOpen}
        popoverRef={accountPopoverRef}
        cloudSync={cloudSyncControls}
        sidebarCollapsed={sidebarCollapsed}
        onRequestSignOut={() => {
          setAccountPopoverOpen(false);
          setSignOutConfirmOpen(true);
        }}
      />

      {/* Mobile Floating Translucent Dark Pill Dock (Rules, Future, center crisp white ⚡, Spot, Recap) */}
      <nav
        className={`${
          settingsSubPage !== null ? 'hidden' : 'md:hidden'
        } fixed bottom-4 left-1/2 -translate-x-1/2 z-30 w-[calc(100%-2rem)] max-w-md`}
        aria-label="Mobile navigation"
      >
        <div className="flex items-center justify-between px-3 py-2 rounded-full bg-[#141417]/85 backdrop-blur-xl border border-white/[0.1] shadow-2xl">
          <button
            type="button"
            onClick={() => handleSelectMainTab('RULES')}
            className={`flex flex-col items-center justify-center min-w-[54px] py-1 rounded-2xl transition-colors cursor-pointer ${
              activeTab === 'RULES' ? 'text-[#F4F4F5]' : 'text-zinc-500'
            }`}
          >
            <CheckSquare className="h-4.5 w-4.5" />
            <span className="text-[10px] font-medium mt-0.5">{t(lang, 'rules')}</span>
          </button>

          <button
            type="button"
            onClick={() => handleSelectMainTab('FUTURE')}
            className={`flex flex-col items-center justify-center min-w-[54px] py-1 rounded-2xl transition-colors cursor-pointer ${
              activeTab === 'FUTURE' ? 'text-[#F4F4F5]' : 'text-zinc-500'
            }`}
          >
            <CandlestickChart className="h-4.5 w-4.5" />
            <span className="text-[10px] font-medium mt-0.5">{t(lang, 'future')}</span>
          </button>

          {/* Center crisp white ⚡ button */}
          {showScalpShortcut && (
            <button
              type="button"
              onClick={handleOpenScalp}
              aria-label={t(lang, 'scalpTrade')}
              className={`tap-press flex h-12 w-12 items-center justify-center rounded-full shadow-lg cursor-pointer ${
                futureLocked
                  ? 'bg-[#27272E] text-zinc-500'
                  : 'bg-[#F4F4F5] text-[#09090B] hover:bg-white'
              }`}
            >
              <Zap className="h-5 w-5 fill-current" />
            </button>
          )}

          <button
            type="button"
            onClick={() => handleSelectMainTab('SPOT')}
            className={`flex flex-col items-center justify-center min-w-[54px] py-1 rounded-2xl transition-colors cursor-pointer ${
              activeTab === 'SPOT' ? 'text-[#F4F4F5]' : 'text-zinc-500'
            }`}
          >
            <Coins className="h-4.5 w-4.5" />
            <span className="text-[10px] font-medium mt-0.5">{t(lang, 'spot')}</span>
          </button>

          <button
            type="button"
            onClick={() => handleSelectMainTab('RECAP')}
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

      <AnimatePresence>
        {tradeFormState.open && (
          <TradeFormModal
            key={tradeFormState.editingTrade?.id ?? `new-${tradeFormState.marketType}`}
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
      </AnimatePresence>

      <AnimatePresence>
        {scalpOpen && (
          <ScalpTradeView
            key="scalp-trade-modal"
            data={data}
            privacyMode={privacyMode}
            onBack={() => setScalpOpen(false)}
            onLogScalpTrade={handleLogScalpTrade}
          />
        )}
      </AnimatePresence>

      {/* Desktop Account Sign Out Confirmation Modal */}
      <AnimatePresence>
        {signOutConfirmOpen && (
          <motion.div
            key="signout-confirm-modal"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.96, y: 8 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.97, y: 6 }}
              transition={obsidianSpring}
              className="w-full max-w-sm rounded-3xl bg-[#1A1A20] border border-white/[0.12] p-6 space-y-4 shadow-2xl"
            >
              <h3 className="text-base font-semibold text-[#F4F4F5]">Sign Out of Google?</h3>
              <p className="text-xs text-zinc-400 leading-relaxed">
                Your local trades will stay saved on this browser, and automatic cloud sync will pause until you sign back in.
              </p>
              <div className="flex gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => setSignOutConfirmOpen(false)}
                  className="tap-press flex-1 py-2.5 rounded-2xl bg-[#22222A] text-xs font-medium text-zinc-300 hover:bg-[#2A2A34] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    setSignOutConfirmOpen(false);
                    try {
                      await handleSignOutGoogle();
                    } catch (err) {
                      setSyncError(err instanceof Error ? err.message : 'Sign-out failed.');
                    }
                  }}
                  className="tap-press flex-1 py-2.5 rounded-2xl bg-rose-500 text-white text-xs font-semibold hover:bg-rose-600 cursor-pointer"
                >
                  Sign Out
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      <CloudBackupModal
        backup={cloudBackupPreview}
        onRestore={handleConfirmRestoreCloud}
        onKeepLocal={handleKeepLocalBackup}
      />
    </div>
    </MotionConfig>
  );
}
