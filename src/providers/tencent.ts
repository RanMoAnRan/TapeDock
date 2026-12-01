import type {
  DailyCandle,
  DailyKlineSeries,
  IntradayPoint,
  IntradaySeries,
  KlinePeriod,
  OrderBookLevel,
  QuoteItem,
  SecurityKind,
  StockSymbol,
} from '../types/market';
import { fetchBufferWithTimeout, fetchJsonWithTimeout, toEastmoneySecid } from './shared';

const BATCH_CHUNK_SIZE = 30;
let gbkDecoder: TextDecoder | null = null;

function decodeGbk(buffer: ArrayBuffer): string {
  if (!gbkDecoder) {
    gbkDecoder = new TextDecoder('gbk');
  }
  return gbkDecoder.decode(buffer);
}

function parseTencentTime(tsStr: string): { text: string; ms: number | null } {
  if (!tsStr || tsStr.length < 14) {
    return { text: '--', ms: null };
  }
  const y = tsStr.slice(0, 4);
  const m = tsStr.slice(4, 6);
  const d = tsStr.slice(6, 8);
  const hh = tsStr.slice(8, 10);
  const mm = tsStr.slice(10, 12);
  const ss = tsStr.slice(12, 14);
  const date = new Date(`${y}-${m}-${d}T${hh}:${mm}:${ss}+08:00`);
  if (Number.isNaN(date.getTime())) {
    return { text: '--', ms: null };
  }
  return {
    text: `${y}-${m}-${d} ${hh}:${mm}:${ss}`,
    ms: date.getTime(),
  };
}

function parseNullableFloat(raw: string | undefined, positiveOnly = false): number | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const num = Number(trimmed);
  if (!Number.isFinite(num)) return null;
  if (positiveOnly && num <= 0) return null;
  return num;
}

function inferSecurityKind(symbol: string, rawType?: string): SecurityKind {
  const t = (rawType ?? '').trim().toUpperCase();
  if (t === 'ETF' || t === 'LOF') return 'etf';
  if (t === 'ZS') return 'index';
  if (t.startsWith('GP')) return 'stock';
  // Fallback heuristics for older short payloads
  if (
    symbol.startsWith('sh000') ||
    symbol.startsWith('sz399') ||
    symbol.startsWith('bj899') ||
    symbol.startsWith('90.') ||
    symbol.startsWith('1.000') ||
    symbol.startsWith('0.399') ||
    symbol.startsWith('0.899') ||
    symbol.startsWith('0.98') ||
    symbol.startsWith('2.')
  ) {
    return 'index';
  }
  if (
    symbol.startsWith('sh51') ||
    symbol.startsWith('sh58') ||
    symbol.startsWith('sz15') ||
    symbol.startsWith('sz16') ||
    symbol.startsWith('1.51') ||
    symbol.startsWith('1.58') ||
    symbol.startsWith('0.15') ||
    symbol.startsWith('0.16')
  ) {
    return 'etf';
  }
  return 'stock';
}

function inferPriceDecimals(rawPrice: string | undefined, kind: SecurityKind): number {
  if (kind === 'etf') return 3;
  const dotIdx = rawPrice?.indexOf('.') ?? -1;
  if (dotIdx !== -1 && rawPrice) {
    const fracLen = rawPrice.trim().length - dotIdx - 1;
    if (fracLen >= 3) return 3;
  }
  return 2;
}

function parseOrderBook(parts: string[], startIndex: number): OrderBookLevel[] {
  const levels: OrderBookLevel[] = [];
  for (let i = 0; i < 5; i++) {
    const price = Number(parts[startIndex + i * 2]);
    const volume = Number(parts[startIndex + i * 2 + 1]);
    if (Number.isFinite(price) && price > 0 && Number.isFinite(volume) && volume > 0) {
      levels.push({ price, volume });
    }
  }
  return levels;
}

export function parseTencentBatchText(text: string): QuoteItem[] {
  const quotes: QuoteItem[] = [];
  const lines = text
    .split(';')
    .map((line) => line.trim())
    .filter(Boolean);

  for (const line of lines) {
    const match = line.match(/^v_([a-z0-9]+)="([^"]*)"$/i);
    if (!match) continue;
    const symbol = match[1].toLowerCase();
    const parts = match[2].split('~');
    if (parts.length < 38) continue;

    const price = Number(parts[3]);
    if (!Number.isFinite(price) || price < 0) continue;

    const prevCloseRaw = Number(parts[4]);
    const openRaw = Number(parts[5]);
    const highRaw = Number(parts[33]);
    const lowRaw = Number(parts[34]);
    const changeRaw = Number(parts[31]);
    const changePctRaw = Number(parts[32]);

    const { text: quoteTimeText, ms: quoteTimestampMs } = parseTencentTime(parts[30]);
    const kind = inferSecurityKind(symbol, parts[61]);
    const priceDecimals = inferPriceDecimals(parts[3], kind);
    const bids = kind === 'index' ? [] : parseOrderBook(parts, 9);
    const asks = kind === 'index' ? [] : parseOrderBook(parts, 19);

    quotes.push({
      symbol,
      code: parts[2],
      name: parts[1],
      price,
      prevClose: Number.isFinite(prevCloseRaw) ? prevCloseRaw : 0,
      open: Number.isFinite(openRaw) ? openRaw : 0,
      volume: Number(parts[36]) || Number(parts[6]) || 0,
      amount: Number(parts[37]) || 0,
      change: Number.isFinite(changeRaw) ? changeRaw : 0,
      changePct: Number.isFinite(changePctRaw) ? changePctRaw : 0,
      high: Number.isFinite(highRaw) ? highRaw : 0,
      low: Number.isFinite(lowRaw) ? lowRaw : 0,
      quoteTimeText,
      quoteTimestampMs,
      priceDecimals,
      kind,
      turnoverRate: parseNullableFloat(parts[38]),
      peRatio: parseNullableFloat(parts[39]),
      amplitude: parseNullableFloat(parts[43]),
      floatMarketCap: parseNullableFloat(parts[44], true),
      totalMarketCap: parseNullableFloat(parts[45], true),
      limitUp: kind === 'index' ? null : parseNullableFloat(parts[47], true),
      limitDown: kind === 'index' ? null : parseNullableFloat(parts[48], true),
      volumeRatio: parseNullableFloat(parts[49], true),
      bids,
      asks,
    });
  }

  return quotes;
}

export async function fetchTencentBatchQuotes(
  symbols: StockSymbol[],
  fetchImpl: typeof fetch = fetch
): Promise<QuoteItem[]> {
  if (symbols.length === 0) return [];
  const unique = Array.from(new Set(symbols.map((s) => s.toLowerCase())));
  const chunks: StockSymbol[][] = [];
  for (let i = 0; i < unique.length; i += BATCH_CHUNK_SIZE) {
    chunks.push(unique.slice(i, i + BATCH_CHUNK_SIZE));
  }

  const results = await Promise.allSettled(
    chunks.map(async (chunk) => {
      const url = `https://qt.gtimg.cn/q=${chunk.join(',')}`;
      const buffer = await fetchBufferWithTimeout(url, 6000, fetchImpl);
      const text = decodeGbk(buffer);
      return parseTencentBatchText(text);
    })
  );

  const quotes = results.flatMap((result) => result.status === 'fulfilled' ? result.value : []);
  if (quotes.length === 0) {
    const failure = results.find((result) => result.status === 'rejected');
    if (failure?.status === 'rejected') throw failure.reason;
    throw new Error('腾讯批量报价返回为空');
  }
  return quotes;
}

interface TencentMinuteDay {
  date?: string;
  data?: string[];
  prec?: string | number;
}

interface TencentMinutePayload {
  data?: Record<
    string,
    {
      data?: TencentMinuteDay | TencentMinuteDay[];
      qt?: Record<string, string[]>;
    }
  >;
}

interface EastmoneyTrendsPayload {
  data?: {
    code?: string;
    name?: string;
    preClose?: number;
    trends?: string[];
  } | null;
}

export function parseTencentIntraday(
  json: unknown,
  symbol: StockSymbol,
  fetchedAt: number = Date.now()
): IntradaySeries {
  const code = symbol.toLowerCase();
  const payload = json as TencentMinutePayload | null;
  const entry = payload?.data?.[symbol] ?? payload?.data?.[code];
  const dayEntry = Array.isArray(entry?.data)
    ? entry.data.find((d) => Array.isArray(d?.data) && d.data.length > 0) ?? entry.data[0]
    : entry?.data;
  const rawPoints = dayEntry?.data;

  if (!Array.isArray(rawPoints) || rawPoints.length === 0) {
    throw new Error('分时数据为空');
  }

  const qt = entry?.qt?.[symbol] ?? entry?.qt?.[code] ?? [];
  const firstPrice = Number(rawPoints[0]?.split(' ')[1]) || 0;
  const prevClose = Number(dayEntry?.prec) || Number(qt[4]) || firstPrice;

  let prevCumVol = 0;
  const points: IntradayPoint[] = rawPoints.map((row) => {
    const [hhmm = '0000', priceStr = '0', cumVolStr = '0', cumAmtStr = '0'] = row.split(' ');
    const price = Number(priceStr);
    const cumVol = Number(cumVolStr);
    const cumAmount = Number(cumAmtStr);
    const deltaVol = Math.max(0, cumVol - prevCumVol);
    prevCumVol = cumVol;

    // A-share stocks report cumVol in hands (100 shares) and cumAmount in RMB.
    // For indices, volume/amount units differ so hide avgPrice if it diverges >20% from price.
    let avgPrice: number | null = null;
    if (cumVol > 0 && cumAmount > 0 && price > 0) {
      const candidate = cumAmount / (cumVol * 100);
      if (Number.isFinite(candidate) && Math.abs(candidate - price) / price <= 0.2) {
        avgPrice = candidate;
      }
    }

    return {
      time: `${hhmm.slice(0, 2)}:${hhmm.slice(2, 4)}`,
      price,
      avgPrice,
      cumVol,
      deltaVol,
      cumAmount,
    };
  });

  return {
    symbol: code,
    name: qt[1] || code,
    date: dayEntry?.date || '',
    prevClose,
    points,
    fetchedAt,
  };
}

export function parseEastmoneyIntraday(
  json: unknown,
  symbol: StockSymbol,
  fetchedAt: number = Date.now()
): IntradaySeries {
  const code = symbol.toLowerCase();
  const payload = json as EastmoneyTrendsPayload | null;
  const data = payload?.data;
  const trends = data?.trends;

  if (!Array.isArray(trends) || trends.length === 0) {
    throw new Error('分时数据为空');
  }

  const isIndex = inferSecurityKind(code) === 'index';
  let date = '';
  let preOpenVol = 0;
  let preOpenAmt = 0;
  let cumVol = 0;
  let cumAmount = 0;
  let foldedPreOpen = false;
  const points: IntradayPoint[] = [];

  for (const row of trends) {
    const cols = row.split(',');
    if (cols.length < 7) continue;
    const [datePart = '', timePart = ''] = cols[0].trim().split(' ');
    if (!timePart) continue;
    if (!date && datePart) {
      date = datePart.replace(/-/g, '');
    }

    const price = Number(cols[2]);
    const vol = Math.max(0, Number(cols[5]) || 0);
    const amt = Math.max(0, Number(cols[6]) || 0);
    const rawAvg = Number(cols[7]);
    if (!Number.isFinite(price) || price <= 0) continue;

    if (timePart < '09:30') {
      preOpenVol += vol;
      preOpenAmt += amt;
      continue;
    }

    const deltaVol = foldedPreOpen ? vol : vol + preOpenVol;
    const deltaAmt = foldedPreOpen ? amt : amt + preOpenAmt;
    foldedPreOpen = true;
    cumVol += deltaVol;
    cumAmount += deltaAmt;

    let avgPrice: number | null = null;
    if (
      !isIndex &&
      Number.isFinite(rawAvg) &&
      rawAvg > 0 &&
      Math.abs(rawAvg - price) / price <= 0.2
    ) {
      avgPrice = rawAvg;
    }

    points.push({
      time: timePart.slice(0, 5),
      price,
      avgPrice,
      cumVol,
      deltaVol,
      cumAmount,
    });
  }

  if (points.length === 0) {
    throw new Error('分时数据为空');
  }

  const prevClose = Number(data?.preClose) || points[0].price;

  return {
    symbol: code,
    name: data?.name || code,
    date,
    prevClose,
    points,
    fetchedAt,
  };
}

export async function fetchTencentIntraday(
  symbol: StockSymbol,
  fetchImpl: typeof fetch = fetch
): Promise<IntradaySeries> {
  const code = symbol.toLowerCase();
  const secid = toEastmoneySecid(code);

  if (secid) {
    try {
      const primaryUrl =
        `https://push2.eastmoney.com/api/qt/stock/trends2/get?secid=${encodeURIComponent(secid)}` +
        '&fields1=f1,f2,f3,f4,f5,f6,f7,f8,f9,f10,f11,f12,f13' +
        '&fields2=f51,f52,f53,f54,f55,f56,f57,f58&ndays=1';
      const json = await fetchJsonWithTimeout(primaryUrl, 6000, fetchImpl);
      return parseEastmoneyIntraday(json, code, Date.now());
    } catch {
      // Fall back to Tencent day/query if Eastmoney fails
    }
  }

  const fallbackUrl = `https://web.ifzq.gtimg.cn/appstock/app/day/query?code=${encodeURIComponent(code)}`;
  const json = await fetchJsonWithTimeout(fallbackUrl, 6000, fetchImpl);
  return parseTencentIntraday(json, code, Date.now());
}

interface TencentKlinePayload {
  data?: Record<
    string,
    {
      qfqday?: Array<Array<string | number>>;
      day?: Array<Array<string | number>>;
      qfqweek?: Array<Array<string | number>>;
      week?: Array<Array<string | number>>;
      qfqmonth?: Array<Array<string | number>>;
      month?: Array<Array<string | number>>;
      qt?: Record<string, string[]>;
    }
  >;
}

function calcSma(closes: number[], index: number, period: number): number | null {
  if (index + 1 < period) return null;
  let sum = 0;
  for (let i = index - period + 1; i <= index; i++) {
    sum += closes[i];
  }
  return sum / period;
}

export function parseTencentKline(
  json: unknown,
  symbol: StockSymbol,
  period: KlinePeriod = 'day',
  fetchedAt: number = Date.now()
): DailyKlineSeries {
  const code = symbol.toLowerCase();
  const payload = json as TencentKlinePayload | null;
  const entry = payload?.data?.[symbol] ?? payload?.data?.[code];
  const rawRows =
    period === 'week'
      ? entry?.qfqweek ?? entry?.week
      : period === 'month'
        ? entry?.qfqmonth ?? entry?.month
        : entry?.qfqday ?? entry?.day;

  if (!Array.isArray(rawRows) || rawRows.length === 0) {
    const label = period === 'week' ? '周K' : period === 'month' ? '月K' : '日K';
    throw new Error(`${label}数据为空`);
  }

  const qt = entry?.qt?.[symbol] ?? entry?.qt?.[code] ?? [];
  const kind = inferSecurityKind(code, qt[61]);
  const priceDecimals = inferPriceDecimals(qt[3], kind);

  const baseRows = rawRows
    .map((row) => ({
      date: String(row[0] ?? ''),
      open: Number(row[1]),
      close: Number(row[2]),
      high: Number(row[3]),
      low: Number(row[4]),
      volume: Number(row[5]) || 0,
    }))
    .filter(
      (r) =>
        r.date &&
        Number.isFinite(r.open) &&
        Number.isFinite(r.close) &&
        Number.isFinite(r.high) &&
        Number.isFinite(r.low)
    );

  if (baseRows.length === 0) {
    throw new Error('K线数据格式异常');
  }

  const closes = baseRows.map((r) => r.close);
  const candles: DailyCandle[] = baseRows.map((r, i) => ({
    ...r,
    ma5: calcSma(closes, i, 5),
    ma10: calcSma(closes, i, 10),
    ma20: calcSma(closes, i, 20),
  }));

  return {
    symbol: code,
    name: qt[1] || code,
    priceDecimals,
    candles,
    fetchedAt,
  };
}

export function parseTencentDailyKline(
  json: unknown,
  symbol: StockSymbol,
  fetchedAt: number = Date.now()
): DailyKlineSeries {
  return parseTencentKline(json, symbol, 'day', fetchedAt);
}

interface EastmoneyKlinePayload {
  data?: {
    code?: string;
    name?: string;
    decimal?: number;
    klines?: string[];
  } | null;
}

const EASTMONEY_KLT_BY_PERIOD: Record<KlinePeriod, number> = {
  day: 101,
  week: 102,
  month: 103,
};

export function parseEastmoneyKline(
  json: unknown,
  symbol: StockSymbol,
  period: KlinePeriod = 'day',
  fetchedAt: number = Date.now()
): DailyKlineSeries {
  const code = symbol.toLowerCase();
  const payload = json as EastmoneyKlinePayload | null;
  const data = payload?.data;
  const rawRows = data?.klines;

  if (!Array.isArray(rawRows) || rawRows.length === 0) {
    const label = period === 'week' ? '周K' : period === 'month' ? '月K' : '日K';
    throw new Error(`${label}数据为空`);
  }

  const kind = inferSecurityKind(code);
  const priceDecimals =
    typeof data?.decimal === 'number' &&
    Number.isInteger(data.decimal) &&
    data.decimal >= 0 &&
    data.decimal <= 4
      ? data.decimal
      : inferPriceDecimals(undefined, kind);

  const baseRows = rawRows
    .map((row) => {
      const cols = row.split(',');
      return {
        date: String(cols[0] ?? '').trim(),
        open: Number(cols[1]),
        close: Number(cols[2]),
        high: Number(cols[3]),
        low: Number(cols[4]),
        volume: Number(cols[5]) || 0,
      };
    })
    .filter(
      (r) =>
        r.date &&
        Number.isFinite(r.open) &&
        Number.isFinite(r.close) &&
        Number.isFinite(r.high) &&
        Number.isFinite(r.low)
    );

  if (baseRows.length === 0) {
    throw new Error('K线数据格式异常');
  }

  const closes = baseRows.map((r) => r.close);
  const candles: DailyCandle[] = baseRows.map((r, i) => ({
    ...r,
    ma5: calcSma(closes, i, 5),
    ma10: calcSma(closes, i, 10),
    ma20: calcSma(closes, i, 20),
  }));

  return {
    symbol: code,
    name: data?.name || code,
    priceDecimals,
    candles,
    fetchedAt,
  };
}

export async function fetchTencentKline(
  symbol: StockSymbol,
  period: KlinePeriod = 'day',
  count = 60,
  fetchImpl: typeof fetch = fetch
): Promise<DailyKlineSeries> {
  const code = symbol.toLowerCase();
  const secid = toEastmoneySecid(code);

  if (secid) {
    try {
      const klt = EASTMONEY_KLT_BY_PERIOD[period];
      const emUrl =
        `https://push2his.eastmoney.com/api/qt/stock/kline/get?secid=${encodeURIComponent(secid)}` +
        `&fields1=f1,f2,f3,f4,f5,f6&fields2=f51,f52,f53,f54,f55,f56,f57,f58` +
        `&klt=${klt}&fqt=1&end=20500101&lmt=${count}`;
      const json = await fetchJsonWithTimeout(emUrl, 6000, fetchImpl);
      return parseEastmoneyKline(json, code, period, Date.now());
    } catch {
      // Fall back to Tencent K-line endpoints below
    }
  }

  const fqklineUrl = `https://web.ifzq.gtimg.cn/appstock/app/fqkline/get?param=${encodeURIComponent(code)},${period},,,${count},qfq`;
  try {
    const json = await fetchJsonWithTimeout(fqklineUrl, 6000, fetchImpl);
    return parseTencentKline(json, code, period, Date.now());
  } catch {
    const klineUrl = `https://web.ifzq.gtimg.cn/appstock/app/kline/kline?param=${encodeURIComponent(code)},${period},,,${count}`;
    const json = await fetchJsonWithTimeout(klineUrl, 6000, fetchImpl);
    return parseTencentKline(json, code, period, Date.now());
  }
}
