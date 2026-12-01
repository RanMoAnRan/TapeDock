import type {
  ExchangeBreadthQuote,
  ExchangeOverviewMetric,
  ExchangeTurnoverBaseline,
  MarketExchangeId,
  MarketOverviewMetrics,
  MarketStatus,
  TurnoverCompareMode,
  VolumeTrend,
} from '../types/market';
import { getShanghaiDateStr } from './marketHours';

const EXCHANGE_ORDER: readonly MarketExchangeId[] = ['sh', 'sz', 'bj'];
const FLAT_VOLUME_PCT_THRESHOLD = 0.05;
const STALE_PREOPEN_RETRY_MS = 30_000;
const PARTIAL_BASELINE_RETRY_MS = 60_000;

function extractHhmmFromQuoteTime(
  quoteTimeText: string | null | undefined,
  expectedDate: string
): string | null {
  if (!quoteTimeText) return null;
  const dateMatch = quoteTimeText.match(/\b(\d{4}-\d{2}-\d{2})\b/);
  if (dateMatch && dateMatch[1] !== expectedDate) {
    return null;
  }
  const match = quoteTimeText.match(/\b(\d{2}:\d{2})(?::\d{2})?\b/);
  return match ? match[1] : null;
}

const SHANGHAI_HHMM_FMT = new Intl.DateTimeFormat('en-US', {
  timeZone: 'Asia/Shanghai',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

function getShanghaiHhmm(now: Date): string {
  const parts = SHANGHAI_HHMM_FMT.formatToParts(now);
  const hh = parts.find((p) => p.type === 'hour')?.value ?? '00';
  const mm = parts.find((p) => p.type === 'minute')?.value ?? '00';
  return `${hh === '24' ? '00' : hh}:${mm}`;
}

export function resolveComparisonAnchor(
  marketStatus: MarketStatus,
  quoteTimeText?: string | null,
  now: Date = new Date()
): { mode: TurnoverCompareMode; anchorTime: string | null } {
  if (marketStatus === 'closed' || marketStatus === 'holiday') {
    return { mode: 'full_day', anchorTime: '15:00' };
  }

  if (marketStatus === 'lunch_break') {
    return { mode: 'intraday', anchorTime: '11:30' };
  }

  const expectedDate = getShanghaiDateStr(now);
  const hhmm = extractHhmmFromQuoteTime(quoteTimeText, expectedDate) ?? getShanghaiHhmm(now);

  if (hhmm >= '15:00') {
    return { mode: 'full_day', anchorTime: '15:00' };
  }

  if (hhmm > '11:30' && hhmm < '13:00') {
    return { mode: 'intraday', anchorTime: '11:30' };
  }

  if (hhmm < '09:30') {
    return { mode: 'pre_open', anchorTime: null };
  }

  return { mode: 'intraday', anchorTime: hhmm };
}

export function shouldRefreshTurnoverBaselines(params: {
  baselines: Partial<Record<MarketExchangeId, ExchangeTurnoverBaseline>>;
  lastFetchedDate: string | null;
  lastAttemptAt: number;
  todayDate: string;
  marketStatus: MarketStatus;
  now?: Date;
  force?: boolean;
}): boolean {
  if (params.force) return true;
  if (Object.keys(params.baselines).length === 0 || params.lastFetchedDate !== params.todayDate) {
    return true;
  }

  const now = params.now ?? new Date();
  const elapsed = now.getTime() - params.lastAttemptAt;
  const shHhmm = getShanghaiHhmm(now);
  const isActivePostOpen =
    (params.marketStatus === 'trading' || params.marketStatus === 'lunch_break') &&
    shHhmm >= '09:30';

  if (
    isActivePostOpen &&
    Object.values(params.baselines).some((b) => b && b.latestDate !== params.todayDate)
  ) {
    return elapsed >= STALE_PREOPEN_RETRY_MS;
  }

  if (EXCHANGE_ORDER.some((ex) => !params.baselines[ex])) {
    return elapsed >= PARTIAL_BASELINE_RETRY_MS;
  }

  return false;
}

export function lookupCumulativeTurnover(
  cumByTime: Record<string, number>,
  anchorTime: string
): number | null {
  let bestKey: string | null = null;
  for (const key of Object.keys(cumByTime)) {
    if (key <= anchorTime && (bestKey === null || key > bestKey)) {
      bestKey = key;
    }
  }
  if (bestKey === null) return null;
  const val = cumByTime[bestKey];
  return Number.isFinite(val) && val > 0 ? val : null;
}

export function classifyVolumeTrend(deltaPct: number | null): VolumeTrend {
  if (deltaPct === null || !Number.isFinite(deltaPct)) return 'unknown';
  if (Math.abs(deltaPct) < FLAT_VOLUME_PCT_THRESHOLD) return 'flat';
  return deltaPct > 0 ? 'surge' : 'shrink';
}

export function computeMarketOverview(
  breadth: Partial<Record<MarketExchangeId, ExchangeBreadthQuote>>,
  baselines: Partial<Record<MarketExchangeId, ExchangeTurnoverBaseline>>,
  options: {
    marketStatus: MarketStatus;
    quoteTimeText?: string | null;
    now?: Date;
    updatedAt?: number;
  }
): MarketOverviewMetrics | null {
  const presentExchanges = EXCHANGE_ORDER.filter((ex) => Boolean(breadth[ex]));
  if (presentExchanges.length === 0) return null;

  const now = options.now ?? new Date();
  const todayStr = getShanghaiDateStr(now);
  const { mode, anchorTime } = resolveComparisonAnchor(
    options.marketStatus,
    options.quoteTimeText,
    now
  );

  let up = 0;
  let down = 0;
  let flat = 0;
  let amountYuan = 0;

  let comparedTodayYuan = 0;
  let comparedPrevRefYuan = 0;
  let comparedPrevFullDayYuan = 0;
  let totalPrevFullDayYuan = 0;
  let hasAnyFullDay = false;

  const exchanges: ExchangeOverviewMetric[] = [];

  for (const ex of presentExchanges) {
    const q = breadth[ex]!;
    const base = baselines[ex];

    up += q.up;
    down += q.down;
    flat += q.flat;
    amountYuan += q.amountYuan;

    const isStalePreOpenBaseline = Boolean(base?.latestDate && base.latestDate < todayStr);
    const displayPrevFullDayYuan =
      mode === 'pre_open' && isStalePreOpenBaseline && base?.latestFullDayYuan && base.latestFullDayYuan > 0
        ? base.latestFullDayYuan
        : base?.prevFullDayYuan ?? 0;

    if (Number.isFinite(displayPrevFullDayYuan) && displayPrevFullDayYuan > 0) {
      totalPrevFullDayYuan += displayPrevFullDayYuan;
      hasAnyFullDay = true;
    }

    let prevRefYuan: number | null = null;
    if (base && mode !== 'pre_open') {
      if (mode === 'full_day') {
        prevRefYuan = base.prevFullDayYuan > 0 ? base.prevFullDayYuan : null;
      } else if (anchorTime && !isStalePreOpenBaseline) {
        prevRefYuan = lookupCumulativeTurnover(base.prevCumByTime, anchorTime);
      }
    }

    let deltaYuan: number | null = null;
    let deltaPct: number | null = null;
    if (prevRefYuan !== null && prevRefYuan > 0 && q.amountYuan > 0) {
      deltaYuan = q.amountYuan - prevRefYuan;
      deltaPct = (deltaYuan / prevRefYuan) * 100;
      comparedTodayYuan += q.amountYuan;
      comparedPrevRefYuan += prevRefYuan;
      if (base && base.prevFullDayYuan > 0) {
        comparedPrevFullDayYuan += base.prevFullDayYuan;
      }
    }

    exchanges.push({
      exchange: ex,
      label: q.name,
      symbol: q.symbol,
      up: q.up,
      down: q.down,
      flat: q.flat,
      amountYuan: q.amountYuan,
      prevRefYuan,
      deltaYuan,
      deltaPct,
      trend: classifyVolumeTrend(deltaPct),
    });
  }

  const hasValidComparison = comparedPrevRefYuan > 0 && comparedTodayYuan > 0 && mode !== 'pre_open';
  const prevRefYuan = hasValidComparison ? comparedPrevRefYuan : null;
  const deltaYuan = hasValidComparison ? comparedTodayYuan - comparedPrevRefYuan : null;
  const deltaPct =
    hasValidComparison && deltaYuan !== null ? (deltaYuan / comparedPrevRefYuan) * 100 : null;
  const trend = classifyVolumeTrend(deltaPct);

  const estimatedFullDayYuan =
    mode === 'intraday' && hasValidComparison && comparedPrevFullDayYuan > 0
      ? comparedPrevFullDayYuan * (comparedTodayYuan / comparedPrevRefYuan)
      : null;

  return {
    up,
    down,
    flat,
    totalCount: up + down + flat,
    amountYuan,
    prevRefYuan,
    prevFullDayYuan: hasAnyFullDay ? totalPrevFullDayYuan : null,
    deltaYuan,
    deltaPct,
    estimatedFullDayYuan,
    compareMode: mode,
    anchorTime,
    trend,
    exchanges,
    updatedAt: options.updatedAt ?? Date.now(),
  };
}
