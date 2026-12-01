import type {
  ExchangeBreadthQuote,
  ExchangeTurnoverBaseline,
  MarketExchangeId,
  StockSymbol,
} from '../types/market';
import { fetchJsonWithTimeout } from './shared';

interface ExchangeMeta {
  exchange: MarketExchangeId;
  secid: string;
  code: string;
  symbol: StockSymbol;
  name: string;
}

export const MARKET_EXCHANGES: readonly ExchangeMeta[] = [
  { exchange: 'sh', secid: '1.000002', code: '000002', symbol: 'sh000001', name: '沪市' },
  { exchange: 'sz', secid: '0.399107', code: '399107', symbol: 'sz399001', name: '深市' },
  { exchange: 'bj', secid: '0.899050', code: '899050', symbol: 'bj899050', name: '北证' },
] as const;

const META_BY_CODE: Record<string, ExchangeMeta> = Object.fromEntries(
  MARKET_EXCHANGES.map((m) => [m.code, m])
);

const META_BY_EXCHANGE: Record<MarketExchangeId, ExchangeMeta> = {
  sh: MARKET_EXCHANGES[0],
  sz: MARKET_EXCHANGES[1],
  bj: MARKET_EXCHANGES[2],
};

function toFiniteNonNegative(val: unknown): number | null {
  if (typeof val === 'number') {
    return Number.isFinite(val) && val >= 0 ? val : null;
  }
  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (!trimmed) return null;
    const num = Number(trimmed);
    return Number.isFinite(num) && num >= 0 ? num : null;
  }
  return null;
}

interface EastmoneyBreadthRow {
  f6?: unknown;
  f12?: unknown;
  f104?: unknown;
  f105?: unknown;
  f106?: unknown;
}

interface EastmoneyBreadthPayload {
  data?: {
    diff?: EastmoneyBreadthRow[] | Record<string, EastmoneyBreadthRow>;
  } | null;
}

export function parseEastmoneyBreadth(
  json: unknown
): Partial<Record<MarketExchangeId, ExchangeBreadthQuote>> {
  const payload = json as EastmoneyBreadthPayload | null;
  const rawDiff = payload?.data?.diff;
  const rows: EastmoneyBreadthRow[] = Array.isArray(rawDiff)
    ? rawDiff
    : rawDiff && typeof rawDiff === 'object'
      ? Object.values(rawDiff)
      : [];

  const result: Partial<Record<MarketExchangeId, ExchangeBreadthQuote>> = {};

  for (const row of rows) {
    const code = typeof row?.f12 === 'string' ? row.f12.trim() : '';
    const meta = META_BY_CODE[code];
    if (!meta) continue;

    const up = toFiniteNonNegative(row.f104);
    const down = toFiniteNonNegative(row.f105);
    const flat = toFiniteNonNegative(row.f106);
    const amountYuan = toFiniteNonNegative(row.f6);

    if (up === null || down === null || flat === null || amountYuan === null) {
      continue;
    }

    result[meta.exchange] = {
      exchange: meta.exchange,
      symbol: meta.symbol,
      name: meta.name,
      up: Math.round(up),
      down: Math.round(down),
      flat: Math.round(flat),
      amountYuan,
    };
  }

  return result;
}

interface EastmoneyTrendsPayload {
  data?: {
    trends?: string[];
  } | null;
}

export function parseEastmoneyTwoDayTurnover(
  json: unknown,
  exchange: MarketExchangeId
): ExchangeTurnoverBaseline | null {
  const payload = json as EastmoneyTrendsPayload | null;
  const trends = payload?.data?.trends;
  if (!Array.isArray(trends) || trends.length === 0) return null;

  const byDate = new Map<string, Array<{ time: string; amountYuan: number }>>();

  for (const row of trends) {
    if (typeof row !== 'string') continue;
    const cols = row.split(',');
    if (cols.length < 7) continue;
    const [datePart = '', timePart = ''] = cols[0].trim().split(' ');
    if (!datePart || timePart.length < 5) continue;
    const amountYuan = toFiniteNonNegative(cols[6]);
    if (amountYuan === null) continue;

    const hhmm = timePart.slice(0, 5);
    let list = byDate.get(datePart);
    if (!list) {
      list = [];
      byDate.set(datePart, list);
    }
    list.push({ time: hhmm, amountYuan });
  }

  const dates = Array.from(byDate.keys()).sort();
  if (dates.length < 2) return null;

  const prevDate = dates[dates.length - 2];
  const latestDate = dates[dates.length - 1];
  const prevRows = byDate.get(prevDate) ?? [];
  const latestRows = byDate.get(latestDate) ?? [];
  if (prevRows.length === 0) return null;

  let running = 0;
  const prevCumByTime: Record<string, number> = {};
  for (const pt of prevRows) {
    running += pt.amountYuan;
    if (pt.time >= '09:30') {
      prevCumByTime[pt.time] = running;
    }
  }

  if (running <= 0) return null;

  const latestTime = latestRows.length > 0 ? latestRows[latestRows.length - 1].time : null;
  const latestFullDayYuan = latestRows.reduce((sum, pt) => sum + pt.amountYuan, 0);
  const meta = META_BY_EXCHANGE[exchange];

  return {
    exchange,
    symbol: meta.symbol,
    prevDate,
    prevFullDayYuan: running,
    prevCumByTime,
    latestDate,
    latestTime,
    latestFullDayYuan,
  };
}

interface EastmoneyKlinePayload {
  data?: {
    klines?: string[];
  } | null;
}

export function parseEastmoneyPrevDayKlineTurnover(
  json: unknown,
  exchange: MarketExchangeId,
  excludeDate?: string | null
): ExchangeTurnoverBaseline | null {
  const payload = json as EastmoneyKlinePayload | null;
  const klines = payload?.data?.klines;
  if (!Array.isArray(klines) || klines.length === 0) return null;

  const parsed = klines
    .map((row) => {
      if (typeof row !== 'string') return null;
      const cols = row.split(',');
      const date = (cols[0] ?? '').trim();
      const amountYuan = toFiniteNonNegative(cols[6]);
      if (!date || amountYuan === null || amountYuan <= 0) return null;
      return { date, amountYuan };
    })
    .filter((x): x is { date: string; amountYuan: number } => x !== null)
    .sort((a, b) => a.date.localeCompare(b.date));

  if (parsed.length < 2) return null;

  const hasExcludedToday = Boolean(excludeDate && parsed.some((r) => r.date === excludeDate));
  const prevRow = hasExcludedToday
    ? parsed.filter((r) => r.date < excludeDate!).slice(-1)[0]
    : parsed[parsed.length - 2];
  const latestRow = hasExcludedToday
    ? parsed.find((r) => r.date === excludeDate!) ?? parsed[parsed.length - 1]
    : parsed[parsed.length - 1];

  if (!prevRow) return null;

  const meta = META_BY_EXCHANGE[exchange];
  return {
    exchange,
    symbol: meta.symbol,
    prevDate: prevRow.date,
    prevFullDayYuan: prevRow.amountYuan,
    prevCumByTime: {},
    latestDate: latestRow.date,
    latestTime: null,
    latestFullDayYuan: latestRow.amountYuan,
  };
}

export async function fetchMarketBreadth(
  fetchImpl: typeof fetch = fetch
): Promise<Partial<Record<MarketExchangeId, ExchangeBreadthQuote>>> {
  const secids = MARKET_EXCHANGES.map((m) => m.secid).join(',');
  const url =
    `https://push2.eastmoney.com/api/qt/ulist.np/get?fltt=2&secids=${encodeURIComponent(secids)}` +
    '&fields=f2,f3,f4,f6,f12,f14,f104,f105,f106';
  const json = await fetchJsonWithTimeout(url, 6000, fetchImpl);
  const parsed = parseEastmoneyBreadth(json);
  if (Object.keys(parsed).length === 0) {
    throw new Error('大盘涨跌家数返回为空');
  }
  return parsed;
}

async function fetchSingleExchangeBaseline(
  meta: ExchangeMeta,
  todayDate: string | null | undefined,
  fetchImpl: typeof fetch
): Promise<ExchangeTurnoverBaseline | null> {
  try {
    const trendsUrl =
      `https://push2his.eastmoney.com/api/qt/stock/trends2/get?secid=${encodeURIComponent(meta.secid)}` +
      '&fields1=f1,f2,f3,f4,f5,f6,f7,f8,f9,f10,f11,f12,f13' +
      '&fields2=f51,f52,f53,f54,f55,f56,f57,f58&ndays=2';
    const json = await fetchJsonWithTimeout(trendsUrl, 6000, fetchImpl);
    const baseline = parseEastmoneyTwoDayTurnover(json, meta.exchange);
    if (baseline) return baseline;
  } catch {
    // Fall through to daily K-line fallback below
  }

  try {
    const klineUrl =
      `https://push2his.eastmoney.com/api/qt/stock/kline/get?secid=${encodeURIComponent(meta.secid)}` +
      '&fields1=f1,f2,f3,f4,f5,f6&fields2=f51,f52,f53,f54,f55,f56,f57,f58' +
      '&klt=101&fqt=1&end=20500101&lmt=2';
    const json = await fetchJsonWithTimeout(klineUrl, 6000, fetchImpl);
    return parseEastmoneyPrevDayKlineTurnover(json, meta.exchange, todayDate);
  } catch {
    return null;
  }
}

export async function fetchTurnoverBaselines(
  todayDate?: string | null,
  fetchImpl: typeof fetch = fetch
): Promise<Partial<Record<MarketExchangeId, ExchangeTurnoverBaseline>>> {
  const settled = await Promise.all(
    MARKET_EXCHANGES.map((meta) => fetchSingleExchangeBaseline(meta, todayDate, fetchImpl))
  );

  const map: Partial<Record<MarketExchangeId, ExchangeTurnoverBaseline>> = {};
  for (const item of settled) {
    if (item) {
      map[item.exchange] = item;
    }
  }
  return map;
}
