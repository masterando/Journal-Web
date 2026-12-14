export type MarketType = 'FUTURE' | 'SPOT';
export type TradeSide = 'LONG' | 'SHORT';
export type RuleCheckStatus = 'FULL' | 'PARTIAL' | 'NOT_CHECKED';
export type TradeStatus = 'RUN' | 'TP' | 'SL' | 'BEP' | 'CLOSE';
export type CapitalTxType = 'DEPOSIT' | 'WITHDRAWAL';
export type AppLanguage = 'EN' | 'ID';
export type DisplayCurrency = 'USD' | 'USDT' | 'IDR';
export type SessionTimezone = 'LOCAL' | 'WIB' | 'UTC';

export interface Account {
  id: string;
  name: string;
  startingBalance: number;
  createdAt: number;
}

export interface CapitalTransaction {
  id: string;
  accountId: string;
  type: CapitalTxType;
  amount: number;
  note: string;
  timestamp: number;
}

export interface RuleItem {
  id: string;
  orderIndex: number;
  text: string;
  isChecked: boolean;
  marketType: MarketType;
}

export interface StrategyItem {
  id: string;
  name: string;
}

export interface TradeTagItem {
  id: string;
  name: string;
}

export interface Trade {
  id: string;
  tradeNumber: number;
  marketType: MarketType;
  accountId: string;
  openTimeMillis: number;
  closeTimeMillis: number | null;
  pair: string;
  side: TradeSide;
  strategy: string;
  accountBalanceAtEntry: number;
  riskPercent: number;
  entryPrice: number;
  stopLossPrice: number | null;
  takeProfitPrice: number | null;
  exitPrice: number | null;
  feeDollar: number;
  fundingDollar: number;
  isBreakevenMoved: boolean;
  leverage: number;
  reasonBefore: string;
  emotionBefore: string;
  ruleCheck: RuleCheckStatus;
  status: TradeStatus;
  pnlDollar: number;
  pnlRMultiple: number;
  pnlPercent: number;
  emotionAfter: string;
  grade: string;
  lessonLearned: string;
  screenshotPath: string;
  afterScreenshotPath: string;
  chartLink: string;
  isDummy: boolean;
  tags: string; // comma-separated string, e.g. "Scalp,Breakout"
}

export interface MtmUpdate {
  id: string;
  tradeId: string;
  timestampMillis: number;
  markPrice: number;
  unrealizedPnlDollar: number;
  unrealizedPnlR: number;
  unrealizedPnlPercent: number;
  note: string;
  source?: string;
}

export interface PartialExit {
  id: string;
  tradeId: string;
  label: string;
  closedPercent: number;
  exitPrice: number;
  feeDollar: number;
  realizedPnlDollar: number;
  realizedPnlR: number;
  timestampMillis: number;
  note: string;
}

export interface JournalSettings {
  defaultRiskPercent: number;
  dailyLossLimitPct: number;
  dailyProfitLimitPct: number;
  weeklyLossLimitPct: number;
  weeklyProfitLimitPct: number;
  maxActiveFutures: number;
  maxTradesPerDay: number;
  cooldownHoursAfterLosses: number;
  consecutiveLossesForCooldown: number;
  lastRiskLimitSavedAtMillis: number;
  scalpRiskPercent: number;
  scalpLeverage: number;
  scalpChecklistItems: string[];
  showScalpShortcut: boolean;
  defaultMakerFeePct: number;
  defaultTakerFeePct: number;
  autoFillFeeOnClose: boolean;
  appLanguage: AppLanguage;
  displayCurrency: DisplayCurrency;
  sessionTimezone: SessionTimezone;
  aiCoachStyle: string;
}

export interface JournalDataV9 {
  version: 9;
  exportedAt: number;
  accounts: Account[];
  capitalTransactions: CapitalTransaction[];
  rules: RuleItem[];
  strategies: StrategyItem[];
  tradeTags: TradeTagItem[];
  trades: Trade[];
  mtmUpdates: MtmUpdate[];
  partialExits: PartialExit[];
  settings: JournalSettings;
}

export type MainTab = 'RULES' | 'FUTURE' | 'SPOT' | 'RECAP';
export type SettingsSubPage =
  | 'HOME'
  | 'RISK_LIMIT'
  | 'SCALP'
  | 'FEES'
  | 'ACCOUNTS'
  | 'AI_COACH'
  | 'TAGS_STRATEGIES'
  | 'BACKUP'
  | 'STORAGE';

export interface RiskBreach {
  code:
    | 'DAILY_LOSS'
    | 'DAILY_PROFIT'
    | 'WEEKLY_LOSS'
    | 'WEEKLY_PROFIT'
    | 'MAX_ACTIVE_FUTURES'
    | 'MAX_TRADES_TODAY'
    | 'COOLDOWN';
  title: string;
  detail: string;
}

export interface RiskStatus {
  dailyPnlDollar: number;
  dailyPnlPct: number;
  weeklyPnlDollar: number;
  weeklyPnlPct: number;
  activeFuturesCount: number;
  tradesTodayCount: number;
  consecutiveLosses: number;
  cooldownEndsAtMillis: number | null;
  cooldownRemainingMs: number;
  futureBreaches: RiskBreach[];
  spotBreaches: RiskBreach[];
}
