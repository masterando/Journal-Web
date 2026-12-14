import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Check,
  ChevronRight,
  Clock,
  Cloud,
  CloudDownload,
  CloudUpload,
  Coins,
  Database,
  Eye,
  EyeOff,
  Globe,
  HardDrive,
  Lock,
  LogOut,
  Percent,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  Tag,
  Wallet,
  Zap,
} from 'lucide-react';
import { firebaseDatabaseId, isFirebaseConfigured } from '../services/firebase';
import {
  AppLanguage,
  DisplayCurrency,
  JournalDataV9,
  JournalSettings,
  SessionTimezone,
  SettingsSubPage,
} from '../types/journal';
import { formatDateTime } from '../utils/format';
import { t } from '../utils/i18n';
import { JournalLogo } from './JournalLogo';
import { obsidianSpring } from './MotionPrimitives';
import type { CloudSyncControls } from './SettingsView';

type PreferenceKey = 'LANGUAGE' | 'CURRENCY' | 'PRIVACY' | 'TIMEZONE';

interface DesktopSettingsMenuPopoverProps {
  open: boolean;
  popoverRef: React.RefObject<HTMLDivElement | null>;
  data: JournalDataV9;
  activeSubPage: SettingsSubPage | null;
  privacyMode: boolean;
  isRiskEditLocked: boolean;
  sidebarCollapsed?: boolean;
  onSelectSubPage: (subPage: SettingsSubPage) => void;
  onUpdateSettings: (patch: Partial<JournalSettings>) => void;
  onSetPrivacyMode: (enabled: boolean) => void;
}

export function DesktopSettingsMenuPopover({
  open,
  popoverRef,
  data,
  activeSubPage,
  privacyMode,
  isRiskEditLocked,
  sidebarCollapsed = false,
  onSelectSubPage,
  onUpdateSettings,
  onSetPrivacyMode,
}: DesktopSettingsMenuPopoverProps) {
  const lang = data.settings.appLanguage;
  const [activePref, setActivePref] = useState<PreferenceKey | null>(null);
  const closeTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (!open) {
      setActivePref(null);
      if (closeTimerRef.current) {
        window.clearTimeout(closeTimerRef.current);
        closeTimerRef.current = null;
      }
    }
  }, [open]);

  useEffect(() => {
    return () => {
      if (closeTimerRef.current) {
        window.clearTimeout(closeTimerRef.current);
      }
    };
  }, []);

  const cancelCloseTimer = () => {
    if (closeTimerRef.current) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  };

  const openPref = (key: PreferenceKey) => {
    cancelCloseTimer();
    setActivePref(key);
  };

  const scheduleClosePref = () => {
    cancelCloseTimer();
    closeTimerRef.current = window.setTimeout(() => {
      setActivePref(null);
    }, 120);
  };

  const tradingItems: {
    id: SettingsSubPage;
    label: string;
    icon: React.ReactNode;
    trailing?: React.ReactNode;
  }[] = [
    {
      id: 'RISK_LIMIT',
      label: t(lang, 'riskLimit'),
      icon: <ShieldAlert className="h-4 w-4 text-zinc-400 shrink-0" />,
      trailing: isRiskEditLocked ? (
        <Lock className="h-3.5 w-3.5 text-amber-400 shrink-0" />
      ) : undefined,
    },
    {
      id: 'SCALP',
      label: t(lang, 'scalpSettings'),
      icon: <Zap className="h-4 w-4 text-zinc-400 shrink-0" />,
    },
    {
      id: 'FEES',
      label: t(lang, 'defaultFees'),
      icon: <Percent className="h-4 w-4 text-zinc-400 shrink-0" />,
    },
    {
      id: 'ACCOUNTS',
      label: 'Accounts & Capital',
      icon: <Wallet className="h-4 w-4 text-zinc-400 shrink-0" />,
    },
    {
      id: 'AI_COACH',
      label: 'AI Coach',
      icon: <Sparkles className="h-4 w-4 text-zinc-400 shrink-0" />,
    },
    {
      id: 'TAGS_STRATEGIES',
      label: t(lang, 'tagsAndStrategies'),
      icon: <Tag className="h-4 w-4 text-zinc-400 shrink-0" />,
    },
  ];

  const dataItems: {
    id: SettingsSubPage;
    label: string;
    icon: React.ReactNode;
  }[] = [
    {
      id: 'BACKUP',
      label: t(lang, 'backupAndRestore'),
      icon: <Database className="h-4 w-4 text-zinc-400 shrink-0" />,
    },
    {
      id: 'STORAGE',
      label: t(lang, 'storageAndCleanup'),
      icon: <HardDrive className="h-4 w-4 text-zinc-400 shrink-0" />,
    },
  ];

  const preferenceRows: {
    key: PreferenceKey;
    label: string;
    valueLabel: string;
    icon: React.ReactNode;
    options: {
      label: string;
      selected: boolean;
      onSelect: () => void;
    }[];
  }[] = [
    {
      key: 'LANGUAGE',
      label: t(lang, 'language'),
      valueLabel: data.settings.appLanguage,
      icon: <Globe className="h-4 w-4 text-zinc-400 shrink-0" />,
      options: (
        [
          { value: 'EN' as AppLanguage, label: 'English (EN)' },
          { value: 'ID' as AppLanguage, label: 'Indonesia (ID)' },
        ]
      ).map((opt) => ({
        label: opt.label,
        selected: data.settings.appLanguage === opt.value,
        onSelect: () => onUpdateSettings({ appLanguage: opt.value }),
      })),
    },
    {
      key: 'CURRENCY',
      label: t(lang, 'currency'),
      valueLabel: data.settings.displayCurrency,
      icon: <Coins className="h-4 w-4 text-zinc-400 shrink-0" />,
      options: (['USD', 'USDT', 'IDR'] as DisplayCurrency[]).map((cur) => ({
        label: cur,
        selected: data.settings.displayCurrency === cur,
        onSelect: () => onUpdateSettings({ displayCurrency: cur }),
      })),
    },
    {
      key: 'PRIVACY',
      label: t(lang, 'privacyMode'),
      valueLabel: privacyMode ? 'On' : 'Off',
      icon: privacyMode ? (
        <EyeOff className="h-4 w-4 text-zinc-300 shrink-0" />
      ) : (
        <Eye className="h-4 w-4 text-zinc-400 shrink-0" />
      ),
      options: [
        {
          label: 'On',
          selected: privacyMode,
          onSelect: () => onSetPrivacyMode(true),
        },
        {
          label: 'Off',
          selected: !privacyMode,
          onSelect: () => onSetPrivacyMode(false),
        },
      ],
    },
    {
      key: 'TIMEZONE',
      label: t(lang, 'sessionTimezone'),
      valueLabel: data.settings.sessionTimezone,
      icon: <Clock className="h-4 w-4 text-zinc-400 shrink-0" />,
      options: (['LOCAL', 'WIB', 'UTC'] as SessionTimezone[]).map((tz) => ({
        label: tz,
        selected: data.settings.sessionTimezone === tz,
        onSelect: () => onUpdateSettings({ sessionTimezone: tz }),
      })),
    },
  ];

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          key="desktop-settings-popover"
          ref={popoverRef}
          role="menu"
          aria-label="Settings menu"
          initial={{ opacity: 0, scale: 0.96, y: 6 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.97, y: 4 }}
          transition={obsidianSpring}
          style={{ transformOrigin: 'bottom left' }}
          className={`hidden md:block fixed ${
            sidebarCollapsed ? 'left-2 bottom-[84px]' : 'bottom-3 left-[236px]'
          } z-50 w-[264px] max-h-[calc(100vh-24px)] rounded-2xl bg-[#16161B] border border-white/[0.12] shadow-2xl shadow-black/70 p-2 select-none`}
        >
      {/* Trading & AI */}
      <div className="space-y-0.5" onMouseEnter={() => setActivePref(null)}>
        <div className="px-2.5 pt-1 pb-1 text-[10px] font-semibold uppercase tracking-[0.12em] text-zinc-500">
          {t(lang, 'tradingAndAi')}
        </div>
        {tradingItems.map((item) => {
          const isCurrent = activeSubPage === item.id;
          return (
            <button
              key={item.id}
              type="button"
              role="menuitem"
              onClick={() => onSelectSubPage(item.id)}
              className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl text-xs font-medium transition-colors cursor-pointer ${
                isCurrent
                  ? 'bg-[#23232B] text-white'
                  : 'text-zinc-200 hover:bg-white/[0.06] hover:text-white'
              }`}
            >
              <span className="flex items-center gap-2.5 min-w-0">
                {item.icon}
                <span className="truncate">{item.label}</span>
              </span>
              {item.trailing}
            </button>
          );
        })}
      </div>

      <div className="my-1.5 border-t border-white/[0.07]" />

      {/* Preferences (with cascading right-side flyouts) */}
      <div className="space-y-0.5" onMouseLeave={scheduleClosePref}>
        <div className="px-2.5 pt-1 pb-1 text-[10px] font-semibold uppercase tracking-[0.12em] text-zinc-500">
          {t(lang, 'preferences')}
        </div>
        {preferenceRows.map((pref) => {
          const isFlyoutOpen = activePref === pref.key;
          return (
            <div
              key={pref.key}
              className="relative"
              onMouseEnter={() => openPref(pref.key)}
            >
              <button
                type="button"
                role="menuitem"
                aria-haspopup="menu"
                aria-expanded={isFlyoutOpen}
                onClick={() =>
                  setActivePref((prev) => (prev === pref.key ? null : pref.key))
                }
                className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl text-xs font-medium transition-colors cursor-pointer ${
                  isFlyoutOpen
                    ? 'bg-white/[0.08] text-white'
                    : 'text-zinc-200 hover:bg-white/[0.06] hover:text-white'
                }`}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  {pref.icon}
                  <span className="truncate">{pref.label}</span>
                </span>
                <span className="flex items-center gap-1 shrink-0">
                  <span className="font-num text-[11px] text-zinc-500">
                    {pref.valueLabel}
                  </span>
                  <ChevronRight className="h-3.5 w-3.5 text-zinc-500" />
                </span>
              </button>

              {/* Cascading Flyout Submenu aligned vertically centered on this row */}
              <div className="absolute left-full top-1/2 -translate-y-1/2 pl-1.5 z-[60] pointer-events-none">
                <AnimatePresence>
                  {isFlyoutOpen && (
                    <motion.div
                      key={`pref-flyout-${pref.key}`}
                      initial={{ opacity: 0, x: -6, scale: 0.97 }}
                      animate={{ opacity: 1, x: 0, scale: 1 }}
                      exit={{ opacity: 0, x: -4, scale: 0.98 }}
                      transition={obsidianSpring}
                      style={{ transformOrigin: 'left center' }}
                      onMouseEnter={cancelCloseTimer}
                      onMouseLeave={scheduleClosePref}
                      className="pointer-events-auto"
                    >
                      <div
                        role="menu"
                        aria-label={`${pref.label} options`}
                        className="min-w-[168px] rounded-2xl bg-[#1B1B22] border border-white/[0.12] shadow-2xl shadow-black/75 p-1.5 space-y-0.5"
                      >
                        {pref.options.map((opt) => (
                          <button
                            key={opt.label}
                            type="button"
                            role="menuitemradio"
                            aria-checked={opt.selected}
                            onClick={opt.onSelect}
                            className={`w-full flex items-center justify-between gap-3 px-2.5 py-1.5 rounded-xl text-xs transition-colors cursor-pointer ${
                              opt.selected
                                ? 'bg-white/[0.08] text-white font-semibold'
                                : 'text-zinc-300 hover:bg-white/[0.06] hover:text-white font-medium'
                            }`}
                          >
                            <span className="whitespace-nowrap">{opt.label}</span>
                            {opt.selected && (
                              <Check className="h-3.5 w-3.5 text-[#F4F4F5] shrink-0" />
                            )}
                          </button>
                        ))}
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            </div>
          );
        })}
      </div>

      <div className="my-1.5 border-t border-white/[0.07]" />

      {/* Data & Storage */}
      <div className="space-y-0.5" onMouseEnter={() => setActivePref(null)}>
        <div className="px-2.5 pt-1 pb-1 text-[10px] font-semibold uppercase tracking-[0.12em] text-zinc-500">
          {t(lang, 'dataAndStorage')}
        </div>
        {dataItems.map((item) => {
          const isCurrent = activeSubPage === item.id;
          return (
            <button
              key={item.id}
              type="button"
              role="menuitem"
              onClick={() => onSelectSubPage(item.id)}
              className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl text-xs font-medium transition-colors cursor-pointer ${
                isCurrent
                  ? 'bg-[#23232B] text-white'
                  : 'text-zinc-200 hover:bg-white/[0.06] hover:text-white'
              }`}
            >
              <span className="flex items-center gap-2.5 min-w-0">
                {item.icon}
                <span className="truncate">{item.label}</span>
              </span>
            </button>
          );
        })}
      </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

interface DesktopAccountPopoverProps {
  open: boolean;
  popoverRef: React.RefObject<HTMLDivElement | null>;
  cloudSync: CloudSyncControls;
  sidebarCollapsed?: boolean;
  onRequestSignOut: () => void;
}

export function DesktopAccountPopover({
  open,
  popoverRef,
  cloudSync,
  sidebarCollapsed = false,
  onRequestSignOut,
}: DesktopAccountPopoverProps) {
  const [authBusy, setAuthBusy] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      setLocalError(null);
    }
  }, [open]);

  const handleSignInClick = async () => {
    setAuthBusy(true);
    setLocalError(null);
    try {
      await cloudSync.onSignInGoogle();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Google Sign-In failed.';
      if (!msg.includes('popup-closed-by-user')) {
        setLocalError(msg);
      }
    } finally {
      setAuthBusy(false);
    }
  };

  const displayedError = localError || cloudSync.syncError;

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          key="desktop-account-popover"
          ref={popoverRef}
          role="dialog"
          aria-label="Account and Cloud Sync"
          initial={{ opacity: 0, scale: 0.96, y: 6 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.97, y: 4 }}
          transition={obsidianSpring}
          style={{ transformOrigin: 'bottom left' }}
          className={`hidden md:block fixed ${
            sidebarCollapsed ? 'left-[58px] bottom-2.5' : 'bottom-[66px] left-3'
          } z-50 w-[264px] rounded-2xl bg-[#16161B] border border-white/[0.12] shadow-2xl shadow-black/70 p-3.5 space-y-3`}
        >
      {cloudSync.user ? (
        <>
          {/* Profile header */}
          <div className="flex items-center gap-2.5 min-w-0">
            {cloudSync.user.photoURL ? (
              <img
                src={cloudSync.user.photoURL}
                alt={cloudSync.user.displayName || 'Google Profile'}
                referrerPolicy="no-referrer"
                className="h-9 w-9 rounded-xl object-cover border border-white/[0.12] shrink-0"
              />
            ) : (
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#22222A] text-xs font-bold text-[#F4F4F5]">
                {(cloudSync.user.displayName || cloudSync.user.email || 'U')
                  .slice(0, 1)
                  .toUpperCase()}
              </div>
            )}
            <div className="min-w-0">
              <div className="text-xs font-semibold text-[#F4F4F5] truncate">
                {cloudSync.user.displayName || 'Google Trader'}
              </div>
              <div className="text-[11px] text-zinc-400 truncate">
                {cloudSync.user.email}
              </div>
            </div>
          </div>

          {/* Auto Cloud Sync Toggle */}
          <div className="flex items-center justify-between pt-2.5 border-t border-white/[0.07] gap-2.5">
            <div className="min-w-0">
              <div className="text-xs font-medium text-[#F4F4F5]">Auto Cloud Sync</div>
              <div className="text-[10px] text-zinc-500 truncate mt-0.5">
                {cloudSync.lastSyncedAtMillis
                  ? `Synced ${formatDateTime(cloudSync.lastSyncedAtMillis)}`
                  : '2-way Firestore sync (3s)'}
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={cloudSync.autoSync}
              onClick={cloudSync.onToggleAutoSync}
              className={`w-10 h-5.5 rounded-full transition-colors p-0.5 shrink-0 cursor-pointer ${
                cloudSync.autoSync ? 'bg-[#F4F4F5]' : 'bg-[#27272E]'
              }`}
            >
              <span
                className={`block h-4.5 w-4.5 rounded-full transition-transform ${
                  cloudSync.autoSync
                    ? 'translate-x-4.5 bg-[#09090B]'
                    : 'translate-x-0 bg-zinc-400'
                }`}
              />
            </button>
          </div>

          {/* Sync Now & Restore Cloud */}
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              disabled={cloudSync.isSyncing}
              onClick={cloudSync.onSyncNow}
              className="inline-flex items-center justify-center gap-1.5 py-2 px-2.5 rounded-xl bg-[#F4F4F5] text-[#09090B] text-[11px] font-semibold hover:bg-white disabled:opacity-50 transition-colors cursor-pointer"
            >
              {cloudSync.isSyncing ? (
                <RefreshCw className="h-3 w-3 animate-spin" />
              ) : (
                <CloudUpload className="h-3 w-3" />
              )}
              {cloudSync.isSyncing ? 'Syncing...' : 'Sync Now'}
            </button>

            <button
              type="button"
              disabled={cloudSync.isSyncing}
              onClick={cloudSync.onRestoreCloud}
              className="inline-flex items-center justify-center gap-1.5 py-2 px-2.5 rounded-xl bg-[#22222A] border border-white/[0.08] text-[#F4F4F5] text-[11px] font-semibold hover:bg-[#2A2A34] disabled:opacity-50 transition-colors cursor-pointer"
            >
              <CloudDownload className="h-3 w-3" />
              Restore Cloud
            </button>
          </div>

          {(displayedError || cloudSync.syncStatusMessage) && (
            <div
              className={`text-[11px] rounded-xl px-2.5 py-2 leading-snug ${
                displayedError
                  ? 'bg-rose-500/10 text-rose-300 border border-rose-500/20'
                  : 'bg-[#111116] text-zinc-400 border border-white/[0.07]'
              }`}
            >
              {displayedError || cloudSync.syncStatusMessage}
            </div>
          )}

          {/* Sign Out */}
          <div className="pt-2 border-t border-white/[0.07]">
            <button
              type="button"
              onClick={onRequestSignOut}
              className="w-full inline-flex items-center justify-center gap-1.5 py-1.5 px-3 rounded-xl bg-[#1E1E25] border border-white/[0.08] text-xs font-medium text-zinc-300 hover:text-rose-400 hover:border-rose-500/25 hover:bg-rose-500/10 transition-colors cursor-pointer"
            >
              <LogOut className="h-3.5 w-3.5" />
              Sign Out
            </button>
          </div>
        </>
      ) : (
        <div className="space-y-3">
          <div className="flex items-start gap-2.5">
            <JournalLogo size={36} />
            <div className="min-w-0">
              <div className="text-xs font-semibold text-[#F4F4F5]">
                Google Profile &amp; Cloud Sync
              </div>
              <p className="text-[11px] text-zinc-400 mt-0.5 leading-relaxed">
                Sign in to enable 2-way Firestore sync with your Android Journal backup.
              </p>
              <div className="font-num text-[10px] text-zinc-500 mt-1 truncate">
                DB: {firebaseDatabaseId}
              </div>
            </div>
          </div>

          {!isFirebaseConfigured && (
            <div className="rounded-xl bg-[#111116] border border-white/[0.07] px-2.5 py-2 text-[10px] text-zinc-400 leading-relaxed">
              Firebase Web env vars (<span className="font-num text-zinc-300">VITE_FIREBASE_*</span>) are not configured yet. Local mode remains active.
            </div>
          )}

          {displayedError && (
            <div className="text-[11px] rounded-xl px-2.5 py-2 bg-rose-500/10 text-rose-300 border border-rose-500/20 leading-snug">
              {displayedError}
            </div>
          )}

          <button
            type="button"
            disabled={authBusy}
            onClick={handleSignInClick}
            className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl bg-[#F4F4F5] text-[#09090B] text-xs font-semibold hover:bg-white disabled:opacity-50 transition-colors cursor-pointer"
          >
            <Cloud className="h-3.5 w-3.5" />
            {authBusy ? 'Connecting...' : 'Sign in with Google'}
          </button>
        </div>
      )}
        </motion.div>
      )}
    </AnimatePresence>
  );
}
