/** Unified symbol format: lowercase exchange prefix + 6-digit code, e.g. "sh000001", "sh600519", "sz300750" */
export type StockSymbol = string;

/** 6-digit OTC public fund code, e.g. "005827", "161725" */
export type FundCode = string;

export type WatchlistTab = 'stocks' | 'funds';

export type FundSortMode = 'custom' | 'change_desc' | 'change_asc';

export type MarketStatus = 'trading' | 'lunch_break' | 'closed' | 'holiday' | 'calendar_unknown';

export type DataFreshness = 'idle' | 'live' | 'partial' | 'cached' | 'error';

export type SecurityKind = 'stock' | 'etf' | 'index' | 'other';

export type ColorScheme = 'cn' | 'intl';

export type FontSize = 'sm' | 'md' | 'lg' | 'xl';

export type SortMode = 'custom' | 'change_desc' | 'change_asc' | 'amount_desc';

export type KlinePeriod = 'day' | 'week' | 'month';

export type RowMetricMode = 'changePct' | 'change' | 'turnoverRate' | 'todayPnl';

export type StealthNotificationMode = 'normal' | 'disguised' | 'silent';

export interface OrderBookLevel {
  price: number;
  volume: number; // hands (手)
}

export interface StockBoardItem {
  code: string;
  name: string;
  changePct: number;
  isIndustry: boolean;
}

export type BoardConstituentSort = 'change_desc' | 'change_asc' | 'amount_desc';

export interface BoardConstituentStock {
  symbol: StockSymbol;
  code: string;
  name: string;
  price: number | null;
  changePct: number | null;
  change: number | null;
  amountYuan: number | null;
  turnoverRate: number | null;
}

export interface BoardConstituentsPage {
  total: number;
  items: BoardConstituentStock[];
  rawCount?: number;
}

export interface QuoteItem {
  symbol: StockSymbol;
  code: string;
  name: string;
  price: number;
  prevClose: number;
  open: number;
  high: number;
  low: number;
  change: number;
  changePct: number;
  volume: number; // hands (手)
  amount: number; // 10k RMB (万元)
  quoteTimeText: string; // "YYYY-MM-DD HH:mm:ss"
  quoteTimestampMs: number | null;
  priceDecimals?: number;
  kind?: SecurityKind;
  turnoverRate?: number | null;
  peRatio?: number | null;
  amplitude?: number | null;
  floatMarketCap?: number | null; // 亿元
  totalMarketCap?: number | null; // 亿元
  limitUp?: number | null;
  limitDown?: number | null;
  volumeRatio?: number | null;
  bids?: OrderBookLevel[];
  asks?: OrderBookLevel[];
}

export interface IntradayPoint {
  time: string; // "09:30"
  price: number;
  avgPrice: number | null; // null when unreliable (e.g. index)
  cumVol: number;
  deltaVol: number;
  cumAmount: number;
}

export interface IntradaySeries {
  symbol: StockSymbol;
  name: string;
  date: string; // "YYYYMMDD"
  prevClose: number;
  points: IntradayPoint[];
  fetchedAt: number;
}

export interface DailyCandle {
  date: string; // "YYYY-MM-DD"
  open: number;
  close: number;
  high: number;
  low: number;
  volume: number; // hands (手)
  ma5: number | null;
  ma10: number | null;
  ma20: number | null;
}

export interface DailyKlineSeries {
  symbol: StockSymbol;
  name: string;
  priceDecimals: number;
  candles: DailyCandle[];
  fetchedAt: number;
}

export interface SearchResultItem {
  symbol: StockSymbol;
  market: 'SH' | 'SZ' | 'BJ';
  code: string;
  name: string;
  pinyin: string;
  type: string;
}

export interface SearchResult {
  source: 'eastmoney' | 'tencent';
  items: SearchResultItem[];
}

export interface FundSearchItem {
  code: FundCode;
  name: string;
  pinyin: string;
  type: string;
  company: string;
  latestNav: number | null;
  navDate: string;
}

export interface FundSearchResult {
  source: 'fundsuggest' | 'eastmoney';
  items: FundSearchItem[];
}

export interface FundNavInfo {
  code: FundCode;
  name: string;
  nav: number;
  accNav: number | null;
  navChangePct: number | null;
  navDate: string; // "YYYY-MM-DD"
}

export interface FundHoldingItem {
  code: string;
  name: string;
  weightPct: number;
  marketCode: string;
  secid: string;
  stockSymbol: StockSymbol | null;
  marketTag: '' | '港' | '美';
  industryName?: string;
  changeType: string;
  changeDelta: number | null;
}

export interface FundSectorShare {
  name: string;
  weightPct: number;
}

export interface FundHoldingsMeta {
  code: FundCode;
  reportDate: string;
  holdings: FundHoldingItem[];
  etfCode: string | null;
  etfName: string | null;
  etfSecid: string | null;
  etfStockSymbol: StockSymbol | null;
  stockRatioPct: number | null;
  fundRatioPct: number | null;
  trackingIndexName?: string | null;
  sectorVersion?: number;
  fetchedAt: number;
}

export interface HoldingLiveQuote {
  secid: string;
  code: string;
  name: string;
  marketCode: string;
  price: number;
  changePct: number;
  change: number;
  quoteTimestampSec: number | null;
  quoteDate: string | null; // "YYYY-MM-DD" in market timezone
}

export type FundEstimateStatus = 'confirmed' | 'estimated' | 'unavailable';

export type FundEstimateSource = 'official' | 'etf' | 'holdings' | 'none';

export interface FundHoldingEstimateRow extends FundHoldingItem {
  livePrice: number | null;
  liveChangePct: number | null;
  quoteDate: string | null;
  contributionPct: number | null;
  usedInEstimate: boolean;
}

export interface FundEstimateResult {
  code: FundCode;
  status: FundEstimateStatus;
  source: FundEstimateSource;
  displayNav: number | null;
  displayChangePct: number | null;
  estNav: number | null;
  estChangePct: number | null;
  officialNav: number | null;
  officialChangePct: number | null;
  officialNavDate: string;
  exposurePct: number | null;
  matchedWeightPct: number;
  holdingRows: FundHoldingEstimateRow[];
  etfLivePrice: number | null;
  etfLiveChangePct: number | null;
}

export interface FundNavHistoryItem {
  date: string; // "YYYY-MM-DD"
  nav: number;
  accNav: number | null;
  changePct: number | null;
}

export interface FundCacheSnapshot {
  fetchedAt: number;
  navMap: Record<FundCode, FundNavInfo>;
  metaMap: Record<FundCode, FundHoldingsMeta>;
}

export interface WatchlistGroup {
  id: string;
  name: string;
  symbols: StockSymbol[];
}

export interface PositionEntry {
  shares: number;
  costPrice: number;
}

export type AlertCondition = 'price_above' | 'price_below' | 'pct_above' | 'pct_below';

export interface AlertRule {
  id: string;
  symbol: StockSymbol;
  condition: AlertCondition;
  threshold: number;
  enabled: boolean;
  lastTriggeredDate?: string; // "YYYY-MM-DD" in Asia/Shanghai
}

export interface BossTodoItem {
  id: string;
  text: string;
  done: boolean;
}

export interface AppSettings {
  stealthMode: boolean;
  pollIntervalSec: number;
  colorScheme: ColorScheme;
  indices: StockSymbol[];
  maskAmounts: boolean;
  hideNamesInStealth: boolean;
  lowContrastStealth: boolean;
  minimalStealth: boolean;
  hoverWatchlistInStealth: boolean;
  stealthNotificationMode: StealthNotificationMode;
  badgeSymbol: StockSymbol | null;
  badgeAlertThresholdPct: number;
  showSparkline: boolean;
  activeGroupId: string;
  sortMode: SortMode;
  metricMode: RowMetricMode;
  bossJsonPageUrl: string;
  activeTab: WatchlistTab;
  fundSortMode: FundSortMode;
  fontSize: FontSize;
}

export interface BackupData {
  version: number;
  exportedAt: string;
  watchlist: StockSymbol[];
  fundWatchlist?: FundCode[];
  groups: WatchlistGroup[];
  positions: Record<StockSymbol, PositionEntry>;
  alerts: AlertRule[];
  notes?: Record<StockSymbol, string>;
  bossTodos?: BossTodoItem[];
  settings: AppSettings;
}

export interface QuoteCacheSnapshot {
  fetchedAt: number;
  quotes: Record<StockSymbol, QuoteItem>;
}

export type MarketExchangeId = 'sh' | 'sz' | 'bj';

export interface ExchangeBreadthQuote {
  exchange: MarketExchangeId;
  symbol: StockSymbol;
  name: string;
  up: number;
  down: number;
  flat: number;
  amountYuan: number;
}

export interface ExchangeTurnoverBaseline {
  exchange: MarketExchangeId;
  symbol: StockSymbol;
  prevDate: string;
  prevFullDayYuan: number;
  prevCumByTime: Record<string, number>;
  latestDate: string | null;
  latestTime: string | null;
  latestFullDayYuan?: number;
}

export type TurnoverCompareMode = 'intraday' | 'full_day' | 'pre_open';

export type VolumeTrend = 'surge' | 'shrink' | 'flat' | 'unknown';

export interface ExchangeOverviewMetric {
  exchange: MarketExchangeId;
  label: string;
  symbol: StockSymbol;
  up: number;
  down: number;
  flat: number;
  amountYuan: number;
  prevRefYuan: number | null;
  deltaYuan: number | null;
  deltaPct: number | null;
  trend: VolumeTrend;
}

export interface MarketOverviewMetrics {
  up: number;
  down: number;
  flat: number;
  totalCount: number;
  amountYuan: number;
  prevRefYuan: number | null;
  prevFullDayYuan: number | null;
  deltaYuan: number | null;
  deltaPct: number | null;
  estimatedFullDayYuan: number | null;
  compareMode: TurnoverCompareMode;
  anchorTime: string | null;
  trend: VolumeTrend;
  exchanges: ExchangeOverviewMetric[];
  updatedAt: number;
}

export type FundSubView = 'watchlist' | 'sectors';

export type SectorScope = 'hot' | 'all';

export type SectorSortMode = 'change_desc' | 'change_asc' | 'streak_desc' | 'streak_asc';

export type SectorFundSortBy = 'RZDF' | 'SYL_Y' | 'SYL_1N';

export interface SectorPreset {
  code: string; // e.g. "BK0917" (used for Eastmoney TOPICAL fund filtering)
  name: string;
  category: 'hot' | 'industry' | 'concept';
  quoteSecid?: string; // Official CSI/CNI market-cap weighted index secid, e.g. "2.H30184", "0.399997"
}

export interface SectorQuoteItem {
  code: string;
  name: string;
  price: number | null;
  changePct: number | null;
  amountYuan: number | null;
  upCount: number | null;
  downCount: number | null;
  quoteDate?: string | null;
}

export interface SectorDayChange {
  date: string; // "YYYY-MM-DD"
  changePct: number;
}

export interface SectorOverviewItem {
  code: string;
  name: string;
  category: 'hot' | 'industry' | 'concept';
  quoteSecid?: string;
  changePct: number | null;
  streakDays: number | null;
  amountYuan: number | null;
  upCount: number | null;
  downCount: number | null;
}

export interface SectorFundItem {
  code: FundCode;
  name: string;
  nav: number | null;
  navDate: string;
  dayChangePct: number | null;
  monthChangePct: number | null;
  yearChangePct: number | null;
}

export type FundPerfRange = 'y' | '3y' | '6y' | 'n' | '3n';

export type FundDetailChartTab = 'perf' | 'sector';

export type SectorChartPeriod = 'intraday' | KlinePeriod;

export interface FundPerfPoint {
  date: string; // "YYYY-MM-DD"
  nav: number;
  dayChangePct: number | null;
  fundReturnPct: number;
  benchmarkReturnPct: number | null;
}

export interface FundPerfSeries {
  code: FundCode;
  range: FundPerfRange;
  points: FundPerfPoint[];
  fundTotalReturnPct: number | null;
  benchmarkTotalReturnPct: number | null;
}

export interface ResolvedFundChartTarget {
  secid: string; // e.g. "90.BK0917" or "1.512480"
  name: string;
  kind: 'sector' | 'etf' | 'index';
  sourceSectorName?: string;
}

export interface IndexPreset {
  symbol: StockSymbol;
  name: string;
}

export const INDEX_PRESETS: IndexPreset[] = [
  { symbol: 'sh000001', name: '上证指数' },
  { symbol: 'sz399001', name: '深证成指' },
  { symbol: 'sz399006', name: '创业板指' },
  { symbol: 'sh000688', name: '科创50' },
  { symbol: 'sh000300', name: '沪深300' },
  { symbol: 'bj899050', name: '北证50' },
];

export const DEFAULT_INDICES: StockSymbol[] = ['sh000001', 'sz399001', 'sz399006'];

export const DEFAULT_WATCHLIST: StockSymbol[] = [
  'sh600519',
  'sz000858',
  'sz300750',
  'sh601318',
];

export const DEFAULT_BOSS_TODOS: BossTodoItem[] = [
  { id: 't1', text: '整理 Q4 需求评审纪要并同步团队', done: false },
  { id: 't2', text: '跟进接口联调进度与异常日志排查', done: false },
  { id: 't3', text: '更新本周周报与下周排期计划', done: true },
];

export const DEFAULT_BOSS_JSON_PAGE_URL =
  'chrome-extension://hgjccjcpplholndifgionhehodlehogp/pages/jsonPages.html';

export const DEFAULT_SETTINGS: AppSettings = {
  stealthMode: false,
  pollIntervalSec: 3,
  colorScheme: 'cn',
  indices: [...DEFAULT_INDICES],
  maskAmounts: false,
  hideNamesInStealth: false,
  lowContrastStealth: false,
  minimalStealth: true,
  hoverWatchlistInStealth: true,
  stealthNotificationMode: 'disguised',
  badgeSymbol: null,
  badgeAlertThresholdPct: 0,
  showSparkline: true,
  activeGroupId: 'all',
  sortMode: 'custom',
  metricMode: 'changePct',
  bossJsonPageUrl: DEFAULT_BOSS_JSON_PAGE_URL,
  activeTab: 'stocks',
  fundSortMode: 'custom',
  fontSize: 'md',
};
