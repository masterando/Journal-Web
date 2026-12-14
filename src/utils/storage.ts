import {
  JournalDataV9,
  JournalSettings,
  MarketType,
  RuleCheckStatus,
  Trade,
  TradeSide,
  TradeStatus,
} from '../types/journal';
import {
  canOffloadImagesToIdb,
  deleteImageFromIdb,
  extractIdbImageKey,
  getKnownIdbKeys,
  hasLoadedKnownIdbKeys,
  isIdbImagePointer,
  saveImageToIdb,
  toIdbImagePointer,
} from './imageStore';

export const STORAGE_KEY = 'journal_obsidian_v9_data';

export const DEFAULT_SETTINGS: JournalSettings = {
  defaultRiskPercent: 1,
  dailyLossLimitPct: 6,
  dailyProfitLimitPct: 6,
  weeklyLossLimitPct: 10,
  weeklyProfitLimitPct: 10,
  maxActiveFutures: 3,
  maxTradesPerDay: 2,
  cooldownHoursAfterLosses: 2,
  consecutiveLossesForCooldown: 2,
  lastRiskLimitSavedAtMillis: 0,
  scalpRiskPercent: 1,
  scalpLeverage: 50,
  scalpChecklistItems: ['MA Cross', 'Sideways', 'Break'],
  showScalpShortcut: true,
  defaultMakerFeePct: 0.02,
  defaultTakerFeePct: 0.05,
  autoFillFeeOnClose: true,
  appLanguage: 'EN',
  displayCurrency: 'USD',
  sessionTimezone: 'LOCAL',
  aiCoachStyle: 'BALANCED',
};

export function uid(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export function createSeedData(): JournalDataV9 {
  const now = Date.now();
  const day = 86_400_000;
  const hour = 3_600_000;

  const mainAccId = 'acc_main';
  const spotAccId = 'acc_spot_vault';

  const accounts = [
    { id: mainAccId, name: 'Main Account', startingBalance: 10000, createdAt: now - 65 * day },
    { id: spotAccId, name: 'Spot Accumulation', startingBalance: 5000, createdAt: now - 60 * day },
  ];

  const capitalTransactions = [
    {
      id: 'cap_1',
      accountId: mainAccId,
      type: 'DEPOSIT' as const,
      amount: 1500,
      note: 'Q4 Top-Up',
      timestamp: now - 35 * day,
    },
    {
      id: 'cap_2',
      accountId: mainAccId,
      type: 'WITHDRAWAL' as const,
      amount: 500,
      note: 'Profit Takeout',
      timestamp: now - 12 * day,
    },
  ];

  const rules = [
    { id: 'r_f1', orderIndex: 0, text: 'Higher timeframe bias (4H/1D) aligned with direction', isChecked: false, marketType: 'FUTURE' as const },
    { id: 'r_f2', orderIndex: 1, text: 'Clear invalidation level & hard Stop Loss placed', isChecked: false, marketType: 'FUTURE' as const },
    { id: 'r_f3', orderIndex: 2, text: 'Minimum 1:2 Risk-to-Reward ratio confirmed', isChecked: false, marketType: 'FUTURE' as const },
    { id: 'r_f4', orderIndex: 3, text: 'Risk sized strictly within account RPT limit', isChecked: false, marketType: 'FUTURE' as const },
    { id: 'r_f5', orderIndex: 4, text: 'No high-impact macro news within 30 minutes', isChecked: false, marketType: 'FUTURE' as const },
    { id: 'r_s1', orderIndex: 0, text: 'Weekly support zone or breakout retest confirmed', isChecked: false, marketType: 'SPOT' as const },
    { id: 'r_s2', orderIndex: 1, text: 'Tokenomics & unlock schedule checked', isChecked: false, marketType: 'SPOT' as const },
    { id: 'r_s3', orderIndex: 2, text: 'Invalidation & scale-out targets defined', isChecked: false, marketType: 'SPOT' as const },
  ];

  const strategies = [
    { id: 'str_1', name: 'Liquidity Sweep' },
    { id: 'str_2', name: 'OB Retest' },
    { id: 'str_3', name: 'Breakout Pullback' },
    { id: 'str_4', name: 'EMA Scalp' },
    { id: 'str_5', name: 'Weekly Accumulation' },
  ];

  const tradeTags = [
    { id: 'tag_1', name: 'Scalp' },
    { id: 'tag_2', name: 'Breakout' },
    { id: 'tag_3', name: 'A+ Setup' },
    { id: 'tag_4', name: 'News Play' },
    { id: 'tag_5', name: 'FOMO' },
    { id: 'tag_6', name: 'Swing' },
  ];

  const trades: Trade[] = [
    {
      id: 'tr_1',
      tradeNumber: 1,
      marketType: 'FUTURE',
      accountId: mainAccId,
      openTimeMillis: now - 48 * day + 2 * hour,
      closeTimeMillis: now - 48 * day + 9 * hour,
      pair: 'BTCUSDT',
      side: 'LONG',
      strategy: 'Liquidity Sweep',
      accountBalanceAtEntry: 10000,
      riskPercent: 1,
      entryPrice: 67200,
      stopLossPrice: 66600,
      takeProfitPrice: 68900,
      exitPrice: 68850,
      feeDollar: 11.4,
      fundingDollar: -1.8,
      isBreakevenMoved: true,
      leverage: 20,
      reasonBefore: 'Swept Asian session lows into 4H demand with strong absorption delta.',
      emotionBefore: 'Calm',
      ruleCheck: 'FULL',
      status: 'TP',
      pnlDollar: 261.8,
      pnlRMultiple: 2.62,
      pnlPercent: 2.62,
      emotionAfter: 'Disciplined',
      grade: 'A+',
      lessonLearned: 'Waiting for the 15m BOS confirmation prevented early entry wick-out.',
      screenshotPath: '',
      afterScreenshotPath: '',
      chartLink: 'https://www.tradingview.com/chart/',
      isDummy: false,
      tags: 'A+ Setup,Swing',
    },
    {
      id: 'tr_2',
      tradeNumber: 2,
      marketType: 'FUTURE',
      accountId: mainAccId,
      openTimeMillis: now - 41 * day + 14 * hour,
      closeTimeMillis: now - 41 * day + 17 * hour,
      pair: 'ETHUSDT',
      side: 'SHORT',
      strategy: 'OB Retest',
      accountBalanceAtEntry: 10261.8,
      riskPercent: 1,
      entryPrice: 3420,
      stopLossPrice: 3465,
      takeProfitPrice: 3310,
      exitPrice: 3465,
      feeDollar: 8.6,
      fundingDollar: 0.4,
      isBreakevenMoved: false,
      leverage: 15,
      reasonBefore: 'Bearish order block test during NY open.',
      emotionBefore: 'Confident',
      ruleCheck: 'PARTIAL',
      status: 'SL',
      pnlDollar: -110.8,
      pnlRMultiple: -1.08,
      pnlPercent: -1.08,
      emotionAfter: 'Neutral',
      grade: 'B',
      lessonLearned: 'BTC was breaking highs; avoid shorting ETH into BTC strength.',
      screenshotPath: '',
      afterScreenshotPath: '',
      chartLink: '',
      isDummy: false,
      tags: 'Breakout',
    },
    {
      id: 'tr_3',
      tradeNumber: 3,
      marketType: 'FUTURE',
      accountId: mainAccId,
      openTimeMillis: now - 28 * day + 8 * hour,
      closeTimeMillis: now - 28 * day + 12 * hour,
      pair: 'SOLUSDT',
      side: 'LONG',
      strategy: 'Breakout Pullback',
      accountBalanceAtEntry: 11651,
      riskPercent: 1,
      entryPrice: 162.4,
      stopLossPrice: 158.9,
      takeProfitPrice: 171.2,
      exitPrice: 170.8,
      feeDollar: 10.2,
      fundingDollar: -0.9,
      isBreakevenMoved: true,
      leverage: 15,
      reasonBefore: 'Clean London breakout of 3-day range with retest on rising volume.',
      emotionBefore: 'Focused',
      ruleCheck: 'FULL',
      status: 'TP',
      pnlDollar: 268.5,
      pnlRMultiple: 2.3,
      pnlPercent: 2.3,
      emotionAfter: 'Satisfied',
      grade: 'A',
      lessonLearned: 'Partialing 50% at 1.5R kept emotions calm during mid-trend pullback.',
      screenshotPath: '',
      afterScreenshotPath: '',
      chartLink: '',
      isDummy: false,
      tags: 'Breakout,A+ Setup',
    },
    {
      id: 'tr_4',
      tradeNumber: 4,
      marketType: 'FUTURE',
      accountId: mainAccId,
      openTimeMillis: now - 19 * day + 21 * hour,
      closeTimeMillis: now - 19 * day + 22 * hour,
      pair: 'BTCUSDT',
      side: 'SHORT',
      strategy: 'EMA Scalp',
      accountBalanceAtEntry: 11919.5,
      riskPercent: 1,
      entryPrice: 71400,
      stopLossPrice: 71680,
      takeProfitPrice: 70750,
      exitPrice: 71680,
      feeDollar: 14.1,
      fundingDollar: 0,
      isBreakevenMoved: false,
      leverage: 50,
      reasonBefore: 'Tried fading late-night expansion candle without sideways base.',
      emotionBefore: 'Impatient',
      ruleCheck: 'NOT_CHECKED',
      status: 'SL',
      pnlDollar: -133.3,
      pnlRMultiple: -1.12,
      pnlPercent: -1.12,
      emotionAfter: 'Frustrated',
      grade: 'D',
      lessonLearned: 'Never skip Pre-Scalp Check during off-session hours.',
      screenshotPath: '',
      afterScreenshotPath: '',
      chartLink: '',
      isDummy: false,
      tags: 'Scalp,FOMO',
    },
    {
      id: 'tr_5',
      tradeNumber: 5,
      marketType: 'FUTURE',
      accountId: mainAccId,
      openTimeMillis: now - 10 * day + 13 * hour,
      closeTimeMillis: now - 10 * day + 16 * hour,
      pair: 'SOLUSDT',
      side: 'LONG',
      strategy: 'EMA Scalp',
      accountBalanceAtEntry: 11286.2,
      riskPercent: 1,
      entryPrice: 178.2,
      stopLossPrice: 176.8,
      takeProfitPrice: 181.5,
      exitPrice: 181.4,
      feeDollar: 11.8,
      fundingDollar: -0.5,
      isBreakevenMoved: true,
      leverage: 50,
      reasonBefore: 'MA cross + tight 15m sideways box + clean volume break at NY open.',
      emotionBefore: 'Calm',
      ruleCheck: 'FULL',
      status: 'TP',
      pnlDollar: 245.7,
      pnlRMultiple: 2.18,
      pnlPercent: 2.18,
      emotionAfter: 'Disciplined',
      grade: 'A+',
      lessonLearned: 'Scalp checklist kept execution mechanical and stress-free.',
      screenshotPath: '',
      afterScreenshotPath: '',
      chartLink: '',
      isDummy: false,
      tags: 'Scalp,A+ Setup',
    },
    {
      id: 'tr_6',
      tradeNumber: 6,
      marketType: 'FUTURE',
      accountId: mainAccId,
      openTimeMillis: now - 5 * day + 9 * hour,
      closeTimeMillis: now - 5 * day + 14 * hour,
      pair: 'ETHUSDT',
      side: 'LONG',
      strategy: 'Liquidity Sweep',
      accountBalanceAtEntry: 11531.9,
      riskPercent: 1,
      entryPrice: 3180,
      stopLossPrice: 3145,
      takeProfitPrice: 3260,
      exitPrice: 3181,
      feeDollar: 6.2,
      fundingDollar: -0.4,
      isBreakevenMoved: true,
      leverage: 20,
      reasonBefore: 'London sweep of prior day low; moved stop to breakeven at +1R.',
      emotionBefore: 'Calm',
      ruleCheck: 'FULL',
      status: 'BEP',
      pnlDollar: -3.3,
      pnlRMultiple: -0.03,
      pnlPercent: -0.03,
      emotionAfter: 'Neutral',
      grade: 'A',
      lessonLearned: 'Breakeven protection saved full 1R when CPI headline reversed momentum.',
      screenshotPath: '',
      afterScreenshotPath: '',
      chartLink: '',
      isDummy: false,
      tags: 'News Play',
    },
    {
      id: 'tr_7',
      tradeNumber: 7,
      marketType: 'FUTURE',
      accountId: mainAccId,
      openTimeMillis: now - 2 * day + 13 * hour,
      closeTimeMillis: null,
      pair: 'BTCUSDT',
      side: 'LONG',
      strategy: 'Breakout Pullback',
      accountBalanceAtEntry: 11528.6,
      riskPercent: 1,
      entryPrice: 89400,
      stopLossPrice: 88500,
      takeProfitPrice: 92100,
      exitPrice: null,
      feeDollar: 5.4,
      fundingDollar: -1.1,
      isBreakevenMoved: true,
      leverage: 20,
      reasonBefore: 'Daily breakout retest holding above VWAP and 4H EMA20.',
      emotionBefore: 'Calm',
      ruleCheck: 'FULL',
      status: 'RUN',
      pnlDollar: 0,
      pnlRMultiple: 0,
      pnlPercent: 0,
      emotionAfter: '',
      grade: '',
      lessonLearned: '',
      screenshotPath: '',
      afterScreenshotPath: '',
      chartLink: '',
      isDummy: false,
      tags: 'Breakout,A+ Setup',
    },
    {
      id: 'tr_8',
      tradeNumber: 8,
      marketType: 'SPOT',
      accountId: spotAccId,
      openTimeMillis: now - 22 * day + 4 * hour,
      closeTimeMillis: now - 8 * day + 6 * hour,
      pair: 'SUIUSDT',
      side: 'LONG',
      strategy: 'Weekly Accumulation',
      accountBalanceAtEntry: 5000,
      riskPercent: 2,
      entryPrice: 1.92,
      stopLossPrice: 1.72,
      takeProfitPrice: 2.55,
      exitPrice: 2.48,
      feeDollar: 2.4,
      fundingDollar: 0,
      isBreakevenMoved: true,
      leverage: 1,
      reasonBefore: 'Multi-week consolidation breakout on spot volume leader.',
      emotionBefore: 'Patient',
      ruleCheck: 'FULL',
      status: 'TP',
      pnlDollar: 277.6,
      pnlRMultiple: 2.78,
      pnlPercent: 5.55,
      emotionAfter: 'Satisfied',
      grade: 'A+',
      lessonLearned: 'Spot patience outperforms over-leveraged noise.',
      screenshotPath: '',
      afterScreenshotPath: '',
      chartLink: '',
      isDummy: false,
      tags: 'Swing,A+ Setup',
    },
    {
      id: 'tr_9',
      tradeNumber: 9,
      marketType: 'SPOT',
      accountId: spotAccId,
      openTimeMillis: now - 4 * day + 3 * hour,
      closeTimeMillis: null,
      pair: 'SOLUSDT',
      side: 'LONG',
      strategy: 'Weekly Accumulation',
      accountBalanceAtEntry: 5277.6,
      riskPercent: 2,
      entryPrice: 194.5,
      stopLossPrice: 179.0,
      takeProfitPrice: 240.0,
      exitPrice: null,
      feeDollar: 1.5,
      fundingDollar: 0,
      isBreakevenMoved: false,
      leverage: 1,
      reasonBefore: 'HTF ascending channel retest during Asia session.',
      emotionBefore: 'Calm',
      ruleCheck: 'FULL',
      status: 'RUN',
      pnlDollar: 0,
      pnlRMultiple: 0,
      pnlPercent: 0,
      emotionAfter: '',
      grade: '',
      lessonLearned: '',
      screenshotPath: '',
      afterScreenshotPath: '',
      chartLink: '',
      isDummy: false,
      tags: 'Swing',
    },
  ];

  const mtmUpdates = [
    {
      id: 'mtm_1',
      tradeId: 'tr_7',
      timestampMillis: now - 36 * hour,
      markPrice: 89950,
      unrealizedPnlDollar: 70.45,
      unrealizedPnlR: 0.61,
      unrealizedPnlPercent: 0.61,
      note: 'London push above 90k',
    },
    {
      id: 'mtm_2',
      tradeId: 'tr_7',
      timestampMillis: now - 18 * hour,
      markPrice: 90650,
      unrealizedPnlDollar: 160.12,
      unrealizedPnlR: 1.39,
      unrealizedPnlPercent: 1.39,
      note: 'Took TP1 35%, moved SL to BEP',
    },
    {
      id: 'mtm_3',
      tradeId: 'tr_7',
      timestampMillis: now - 3 * hour,
      markPrice: 91040,
      unrealizedPnlDollar: 136.55,
      unrealizedPnlR: 1.18,
      unrealizedPnlPercent: 1.18,
      note: 'Holding remaining 65% runner',
    },
    {
      id: 'mtm_4',
      tradeId: 'tr_9',
      timestampMillis: now - 5 * hour,
      markPrice: 201.8,
      unrealizedPnlDollar: 49.71,
      unrealizedPnlR: 0.47,
      unrealizedPnlPercent: 0.94,
      note: 'Steady spot bid',
    },
  ];

  const partialExits = [
    {
      id: 'pe_1',
      tradeId: 'tr_7',
      label: 'TP1',
      closedPercent: 35,
      exitPrice: 90650,
      feeDollar: 1.8,
      realizedPnlDollar: 54.24,
      realizedPnlR: 0.47,
      timestampMillis: now - 18 * hour,
      note: 'Secured partial at +1.4R resistance',
    },
  ];

  return {
    version: 9,
    exportedAt: now,
    accounts,
    capitalTransactions,
    rules,
    strategies,
    tradeTags,
    trades,
    mtmUpdates,
    partialExits,
    settings: { ...DEFAULT_SETTINGS },
  };
}

export function normalizeBackupData(raw: unknown): JournalDataV9 {
  if (!raw || typeof raw !== 'object') {
    throw new Error('Invalid JSON backup structure');
  }
  const obj = raw as Partial<JournalDataV9>;
  const settings: JournalSettings = {
    ...DEFAULT_SETTINGS,
    ...(obj.settings ?? {}),
    scalpChecklistItems:
      Array.isArray(obj.settings?.scalpChecklistItems) && obj.settings.scalpChecklistItems.length > 0
        ? obj.settings.scalpChecklistItems.map(String)
        : [...DEFAULT_SETTINGS.scalpChecklistItems],
    showScalpShortcut: obj.settings?.showScalpShortcut !== false,
  };

  const accounts = Array.isArray(obj.accounts) && obj.accounts.length > 0
    ? obj.accounts.map((a) => ({
        id: String(a.id ?? uid('acc')),
        name: String(a.name ?? 'Main Account'),
        startingBalance: Number(a.startingBalance ?? 0),
        createdAt: Number(a.createdAt ?? Date.now()),
      }))
    : [{ id: 'acc_main', name: 'Main Account', startingBalance: 10000, createdAt: Date.now() }];

  const defaultAccId = accounts[0].id;

  const capitalTransactions = Array.isArray(obj.capitalTransactions)
    ? obj.capitalTransactions.map((c) => ({
        id: String(c.id ?? uid('cap')),
        accountId: String(c.accountId ?? defaultAccId),
        type: (c.type === 'WITHDRAWAL' ? 'WITHDRAWAL' : 'DEPOSIT') as 'DEPOSIT' | 'WITHDRAWAL',
        amount: Number(c.amount ?? 0),
        note: String(c.note ?? ''),
        timestamp: Number(c.timestamp ?? Date.now()),
      }))
    : [];

  const rules = Array.isArray(obj.rules)
    ? obj.rules.map((r, idx) => ({
        id: String(r.id ?? uid('rule')),
        orderIndex: Number(r.orderIndex ?? idx),
        text: String(r.text ?? ''),
        isChecked: Boolean(r.isChecked),
        marketType: (r.marketType === 'SPOT' ? 'SPOT' : 'FUTURE') as MarketType,
      }))
    : [];

  const strategies = Array.isArray(obj.strategies)
    ? obj.strategies.map((s) => ({ id: String(s.id ?? uid('str')), name: String(s.name ?? '') })).filter((s) => s.name)
    : [];

  const tradeTags = Array.isArray(obj.tradeTags)
    ? obj.tradeTags.map((tg) => ({ id: String(tg.id ?? uid('tag')), name: String(tg.name ?? '') })).filter((tg) => tg.name)
    : [];

  const trades: Trade[] = Array.isArray(obj.trades)
    ? obj.trades.map((tr, idx) => ({
        id: String(tr.id ?? uid('tr')),
        tradeNumber: Number(tr.tradeNumber ?? idx + 1),
        marketType: (tr.marketType === 'SPOT' ? 'SPOT' : 'FUTURE') as MarketType,
        accountId: String(tr.accountId ?? defaultAccId),
        openTimeMillis: Number(tr.openTimeMillis ?? Date.now()),
        closeTimeMillis: tr.closeTimeMillis ? Number(tr.closeTimeMillis) : null,
        pair: String(tr.pair ?? '').toUpperCase(),
        side: (tr.side === 'SHORT' ? 'SHORT' : 'LONG') as TradeSide,
        strategy: String(tr.strategy ?? ''),
        accountBalanceAtEntry: Number(tr.accountBalanceAtEntry ?? 0),
        riskPercent: Number(tr.riskPercent ?? settings.defaultRiskPercent),
        entryPrice: Number(tr.entryPrice ?? 0),
        stopLossPrice: tr.stopLossPrice !== null && tr.stopLossPrice !== undefined && tr.stopLossPrice !== ('' as unknown) ? Number(tr.stopLossPrice) : null,
        takeProfitPrice: tr.takeProfitPrice !== null && tr.takeProfitPrice !== undefined && tr.takeProfitPrice !== ('' as unknown) ? Number(tr.takeProfitPrice) : null,
        exitPrice: tr.exitPrice !== null && tr.exitPrice !== undefined && tr.exitPrice !== ('' as unknown) ? Number(tr.exitPrice) : null,
        feeDollar: Number(tr.feeDollar ?? 0),
        fundingDollar: Number(tr.fundingDollar ?? 0),
        isBreakevenMoved: Boolean(tr.isBreakevenMoved),
        leverage: Number(tr.leverage ?? (tr.marketType === 'SPOT' ? 1 : 10)),
        reasonBefore: String(tr.reasonBefore ?? ''),
        emotionBefore: String(tr.emotionBefore ?? ''),
        ruleCheck: (['FULL', 'PARTIAL', 'NOT_CHECKED'].includes(String(tr.ruleCheck))
          ? tr.ruleCheck
          : 'NOT_CHECKED') as RuleCheckStatus,
        status: (['RUN', 'TP', 'SL', 'BEP', 'CLOSE'].includes(String(tr.status))
          ? tr.status
          : 'RUN') as TradeStatus,
        pnlDollar: Number(tr.pnlDollar ?? 0),
        pnlRMultiple: Number(tr.pnlRMultiple ?? 0),
        pnlPercent: Number(tr.pnlPercent ?? 0),
        emotionAfter: String(tr.emotionAfter ?? ''),
        grade: String(tr.grade ?? ''),
        lessonLearned: String(tr.lessonLearned ?? ''),
        screenshotPath: String(tr.screenshotPath ?? ''),
        afterScreenshotPath: String(tr.afterScreenshotPath ?? ''),
        chartLink: String(tr.chartLink ?? ''),
        isDummy: Boolean(tr.isDummy),
        tags: String(tr.tags ?? ''),
      }))
    : [];

  const mtmUpdates = Array.isArray(obj.mtmUpdates)
    ? obj.mtmUpdates.map((m) => ({
        id: String(m.id ?? uid('mtm')),
        tradeId: String(m.tradeId ?? ''),
        timestampMillis: Number(m.timestampMillis ?? Date.now()),
        markPrice: Number(m.markPrice ?? 0),
        unrealizedPnlDollar: Number(m.unrealizedPnlDollar ?? 0),
        unrealizedPnlR: Number(m.unrealizedPnlR ?? 0),
        unrealizedPnlPercent: Number(m.unrealizedPnlPercent ?? 0),
        note: String(m.note ?? ''),
        ...(typeof m.source === 'string' && m.source.trim()
          ? { source: m.source.trim() }
          : {}),
      }))
    : [];

  const partialExits = Array.isArray(obj.partialExits)
    ? obj.partialExits.map((p) => ({
        id: String(p.id ?? uid('pe')),
        tradeId: String(p.tradeId ?? ''),
        label: String(p.label ?? 'TP'),
        closedPercent: Number(p.closedPercent ?? 0),
        exitPrice: Number(p.exitPrice ?? 0),
        feeDollar: Number(p.feeDollar ?? 0),
        realizedPnlDollar: Number(p.realizedPnlDollar ?? 0),
        realizedPnlR: Number(p.realizedPnlR ?? 0),
        timestampMillis: Number(p.timestampMillis ?? Date.now()),
        note: String(p.note ?? ''),
      }))
    : [];

  return {
    version: 9,
    exportedAt: Number(obj.exportedAt ?? Date.now()),
    accounts,
    capitalTransactions,
    rules,
    strategies,
    tradeTags,
    trades,
    mtmUpdates,
    partialExits,
    settings,
  };
}

export function getTradeImageIdbKey(tradeId: string, slot: 'before' | 'after'): string {
  return `${tradeId}_${slot}`;
}

function safeSetLocalStorage(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch (err) {
    // Gracefully handle QuotaExceededError or restricted storage environments without crashing
    console.warn('Unable to write journal data to localStorage:', err);
  }
}

export function getLocalStorageJournalBytes(): number {
  try {
    const raw = localStorage.getItem(STORAGE_KEY) ?? '';
    return new Blob([raw]).size;
  } catch {
    return 0;
  }
}

export function hydrateJournalDataWithImages(
  data: JournalDataV9,
  imageMap: Record<string, string>
): { data: JournalDataV9; changed: boolean } {
  let changed = false;

  const hydratedTrades = data.trades.map((tr) => {
    let nextBefore = tr.screenshotPath;
    let nextAfter = tr.afterScreenshotPath;
    let tradeChanged = false;

    if (isIdbImagePointer(nextBefore)) {
      const key = extractIdbImageKey(nextBefore);
      nextBefore = imageMap[key] ?? '';
      tradeChanged = true;
    }

    if (isIdbImagePointer(nextAfter)) {
      const key = extractIdbImageKey(nextAfter);
      nextAfter = imageMap[key] ?? '';
      tradeChanged = true;
    }

    if (!tradeChanged) return tr;
    changed = true;
    return {
      ...tr,
      screenshotPath: nextBefore,
      afterScreenshotPath: nextAfter,
    };
  });

  if (!changed) {
    return { data, changed: false };
  }

  return {
    data: {
      ...data,
      trades: hydratedTrades,
    },
    changed: true,
  };
}

export function loadJournalData(): JournalDataV9 {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      const seed = createSeedData();
      safeSetLocalStorage(STORAGE_KEY, JSON.stringify(seed));
      return seed;
    }
    return normalizeBackupData(JSON.parse(raw));
  } catch {
    const seed = createSeedData();
    safeSetLocalStorage(STORAGE_KEY, JSON.stringify(seed));
    return seed;
  }
}

export function saveJournalData(data: JournalDataV9): void {
  const offloadToIdb = canOffloadImagesToIdb();
  const activeIdbKeys = new Set<string>();

  const storageTrades = offloadToIdb
    ? data.trades.map((tr) => {
        let storageBefore = tr.screenshotPath;
        let storageAfter = tr.afterScreenshotPath;
        let changed = false;

        if (storageBefore && storageBefore.startsWith('data:image/')) {
          const key = getTradeImageIdbKey(tr.id, 'before');
          activeIdbKeys.add(key);
          void saveImageToIdb(key, storageBefore);
          storageBefore = toIdbImagePointer(key);
          changed = true;
        } else if (isIdbImagePointer(storageBefore)) {
          activeIdbKeys.add(extractIdbImageKey(storageBefore));
        }

        if (storageAfter && storageAfter.startsWith('data:image/')) {
          const key = getTradeImageIdbKey(tr.id, 'after');
          activeIdbKeys.add(key);
          void saveImageToIdb(key, storageAfter);
          storageAfter = toIdbImagePointer(key);
          changed = true;
        } else if (isIdbImagePointer(storageAfter)) {
          activeIdbKeys.add(extractIdbImageKey(storageAfter));
        }

        if (!changed) return tr;
        return {
          ...tr,
          screenshotPath: storageBefore,
          afterScreenshotPath: storageAfter,
        };
      })
    : data.trades;

  // Prune any orphaned screenshots in IndexedDB after edits, deletes, restores, or resets
  if (offloadToIdb && hasLoadedKnownIdbKeys()) {
    for (const existingKey of getKnownIdbKeys()) {
      if (!activeIdbKeys.has(existingKey)) {
        void deleteImageFromIdb(existingKey);
      }
    }
  }

  const payload: JournalDataV9 = {
    ...data,
    version: 9,
    exportedAt: Date.now(),
    trades: storageTrades,
  };
  safeSetLocalStorage(STORAGE_KEY, JSON.stringify(payload));
}

export function createEmptyFreshData(): JournalDataV9 {
  const now = Date.now();
  return {
    version: 9,
    exportedAt: now,
    accounts: [{ id: 'acc_main', name: 'Main Account', startingBalance: 10000, createdAt: now }],
    capitalTransactions: [],
    rules: [],
    strategies: [{ id: 'str_1', name: 'Breakout' }],
    tradeTags: [{ id: 'tag_1', name: 'Scalp' }],
    trades: [],
    mtmUpdates: [],
    partialExits: [],
    settings: { ...DEFAULT_SETTINGS },
  };
}

const CSV_HEADERS = [
  'tradeNumber',
  'marketType',
  'accountId',
  'openTimeMillis',
  'closeTimeMillis',
  'pair',
  'side',
  'strategy',
  'accountBalanceAtEntry',
  'riskPercent',
  'entryPrice',
  'stopLossPrice',
  'takeProfitPrice',
  'exitPrice',
  'feeDollar',
  'fundingDollar',
  'isBreakevenMoved',
  'leverage',
  'ruleCheck',
  'status',
  'pnlDollar',
  'pnlRMultiple',
  'pnlPercent',
  'emotionBefore',
  'emotionAfter',
  'grade',
  'tags',
  'reasonBefore',
  'lessonLearned',
  'chartLink',
] as const;

function escapeCsvCell(val: unknown): string {
  const s = val === null || val === undefined ? '' : String(val);
  if (s.includes(',') || s.includes('"') || s.includes('\n')) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function exportTradesToCsv(trades: Trade[]): string {
  const lines = [CSV_HEADERS.join(',')];
  for (const tr of trades) {
    lines.push(CSV_HEADERS.map((h) => escapeCsvCell(tr[h])).join(','));
  }
  return lines.join('\n');
}

function parseCsvLine(line: string): string[] {
  const result: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cur += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      result.push(cur);
      cur = '';
    } else {
      cur += ch;
    }
  }
  result.push(cur);
  return result;
}

export function importTradesFromCsv(csvText: string, defaultAccountId: string, startingNumber: number): Trade[] {
  const lines = csvText
    .replace(/\r\n/g, '\n')
    .split('\n')
    .filter((l) => l.trim().length > 0);
  if (lines.length < 2) return [];
  const headers = parseCsvLine(lines[0]).map((h) => h.trim());
  const imported: Trade[] = [];

  for (let i = 1; i < lines.length; i++) {
    const cols = parseCsvLine(lines[i]);
    const row: Record<string, string> = {};
    headers.forEach((h, idx) => {
      row[h] = cols[idx] ?? '';
    });
    if (!row.pair) continue;

    const marketType: MarketType = row.marketType?.toUpperCase() === 'SPOT' ? 'SPOT' : 'FUTURE';
    const side: TradeSide = row.side?.toUpperCase() === 'SHORT' ? 'SHORT' : 'LONG';
    const statusCandidate = row.status?.toUpperCase();
    const status: TradeStatus = (['RUN', 'TP', 'SL', 'BEP', 'CLOSE'].includes(statusCandidate)
      ? statusCandidate
      : 'CLOSE') as TradeStatus;
    const ruleCandidate = row.ruleCheck?.toUpperCase();
    const ruleCheck: RuleCheckStatus = (['FULL', 'PARTIAL', 'NOT_CHECKED'].includes(ruleCandidate)
      ? ruleCandidate
      : 'NOT_CHECKED') as RuleCheckStatus;

    imported.push({
      id: uid('tr'),
      tradeNumber: Number(row.tradeNumber) || startingNumber + imported.length,
      marketType,
      accountId: row.accountId || defaultAccountId,
      openTimeMillis: Number(row.openTimeMillis) || Date.now(),
      closeTimeMillis: row.closeTimeMillis ? Number(row.closeTimeMillis) : null,
      pair: row.pair.toUpperCase(),
      side,
      strategy: row.strategy || '',
      accountBalanceAtEntry: Number(row.accountBalanceAtEntry) || 10000,
      riskPercent: Number(row.riskPercent) || 1,
      entryPrice: Number(row.entryPrice) || 0,
      stopLossPrice: row.stopLossPrice ? Number(row.stopLossPrice) : null,
      takeProfitPrice: row.takeProfitPrice ? Number(row.takeProfitPrice) : null,
      exitPrice: row.exitPrice ? Number(row.exitPrice) : null,
      feeDollar: Number(row.feeDollar) || 0,
      fundingDollar: Number(row.fundingDollar) || 0,
      isBreakevenMoved: row.isBreakevenMoved === 'true',
      leverage: Number(row.leverage) || (marketType === 'SPOT' ? 1 : 10),
      reasonBefore: row.reasonBefore || '',
      emotionBefore: row.emotionBefore || '',
      ruleCheck,
      status,
      pnlDollar: Number(row.pnlDollar) || 0,
      pnlRMultiple: Number(row.pnlRMultiple) || 0,
      pnlPercent: Number(row.pnlPercent) || 0,
      emotionAfter: row.emotionAfter || '',
      grade: row.grade || '',
      lessonLearned: row.lessonLearned || '',
      screenshotPath: '',
      afterScreenshotPath: '',
      chartLink: row.chartLink || '',
      isDummy: false,
      tags: row.tags || '',
    });
  }
  return imported;
}

const ORIGINAL_SL_MAP_KEY = 'journal_original_sl_map';

function loadOriginalSlMap(): Record<string, number> {
  try {
    const raw = window.localStorage.getItem(ORIGINAL_SL_MAP_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, number>) : {};
  } catch {
    return {};
  }
}

function saveOriginalSlMap(map: Record<string, number>): void {
  try {
    window.localStorage.setItem(ORIGINAL_SL_MAP_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage errors
  }
}

export function saveOriginalSlForTrade(tradeId: string, stopLossPrice: number | null): void {
  if (stopLossPrice === null || !Number.isFinite(stopLossPrice) || stopLossPrice <= 0) return;
  const map = loadOriginalSlMap();
  map[tradeId] = stopLossPrice;
  saveOriginalSlMap(map);
}

export function popOriginalSlForTrade(tradeId: string): number | null {
  const map = loadOriginalSlMap();
  const saved = map[tradeId];
  if (Object.prototype.hasOwnProperty.call(map, tradeId)) {
    delete map[tradeId];
    saveOriginalSlMap(map);
  }
  return typeof saved === 'number' && Number.isFinite(saved) && saved > 0 ? saved : null;
}

