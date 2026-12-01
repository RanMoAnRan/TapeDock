import type {
  DailyKlineSeries,
  FundCode,
  FundHoldingItem,
  FundNavHistoryItem,
  FundPerfRange,
  IntradaySeries,
  KlinePeriod,
  ResolvedFundChartTarget,
} from '../types/market';
import {
  inferDominantThemeFromHoldings,
  matchBuiltinSectorCode,
  type BenchmarkClosePoint,
  type HoldingBoardSample,
  type InferredFundTheme,
} from '../lib/fundPerformance';
import { parseEastmoneyIntraday, parseEastmoneyKline } from './tencent';
import {
  EASTMONEY_PUBLIC_TOKEN,
  fetchJsonWithTimeout,
  parseOptionalNumber,
} from './shared';

const EASTMONEY_KLT_BY_PERIOD: Record<KlinePeriod, number> = {
  day: 101,
  week: 102,
  month: 103,
};

interface FundDiagramPayload {
  Datas?: Array<{
    FSRQ?: string;
    DWJZ?: string | number;
    JZZZL?: string | number;
    LJJZ?: string | number;
  }>;
}

export function parseFundNetDiagram(json: unknown): FundNavHistoryItem[] {
  const payload = json as FundDiagramPayload | null;
  const rows = payload?.Datas;
  if (!Array.isArray(rows)) return [];

  const result: FundNavHistoryItem[] = [];
  const seen = new Set<string>();
  for (const row of rows) {
    const date = typeof row?.FSRQ === 'string' ? row.FSRQ.trim() : '';
    const nav = parseOptionalNumber(row?.DWJZ);
    if (!date || nav === null || nav <= 0 || seen.has(date)) continue;
    seen.add(date);
    result.push({
      date,
      nav,
      accNav: parseOptionalNumber(row?.LJJZ),
      changePct: parseOptionalNumber(row?.JZZZL),
    });
  }
  return result.sort((a, b) => a.date.localeCompare(b.date));
}

export async function fetchFundNetDiagram(
  code: FundCode,
  range: FundPerfRange = '3y',
  fetchImpl: typeof fetch = fetch
): Promise<FundNavHistoryItem[]> {
  const url =
    `https://fundmobapi.eastmoney.com/FundMNewApi/FundMNNetDiagram?FCODE=${encodeURIComponent(code)}` +
    `&RANGE=${encodeURIComponent(range)}&plat=Android&appType=ttjj&product=EFund&Version=6.5.5&deviceid=1`;
  const json = await fetchJsonWithTimeout(url, 6000, fetchImpl);
  return parseFundNetDiagram(json);
}

interface BenchmarkKlinePayload {
  data?: {
    klines?: string[];
  } | null;
}

export function parseBenchmarkCloses(json: unknown): BenchmarkClosePoint[] {
  const payload = json as BenchmarkKlinePayload | null;
  const rows = payload?.data?.klines;
  if (!Array.isArray(rows)) return [];

  const result: BenchmarkClosePoint[] = [];
  for (const row of rows) {
    if (typeof row !== 'string') continue;
    const cols = row.split(',');
    const date = (cols[0] ?? '').trim();
    const close = parseOptionalNumber(cols[2]);
    if (!date || close === null || close <= 0) continue;
    result.push({ date, close });
  }
  return result.sort((a, b) => a.date.localeCompare(b.date));
}

export async function fetchCsi300BenchmarkCloses(
  limit = 1000,
  fetchImpl: typeof fetch = fetch
): Promise<BenchmarkClosePoint[]> {
  const url =
    'https://push2his.eastmoney.com/api/qt/stock/kline/get?secid=1.000300' +
    '&fields1=f1,f2,f3,f4,f5,f6&fields2=f51,f52,f53,f54,f55,f56,f57,f58' +
    `&klt=101&fqt=1&end=20500101&lmt=${limit}`;
  const json = await fetchJsonWithTimeout(url, 6000, fetchImpl);
  return parseBenchmarkCloses(json);
}

interface SuggestSecidPayload {
  QuotationCodeTable?: {
    Data?: Array<{
      Code?: string;
      Name?: string;
      Classify?: string;
      MktNum?: string;
      QuoteID?: string;
    }>;
  };
}

function isTotalReturnIndexName(name: string): boolean {
  return /(全收益|净收益|R$)/i.test(name.trim());
}

export function parseSectorSuggestSecid(
  json: unknown
): { secid: string; name: string; kind: 'sector' | 'index' } | null {
  const payload = json as SuggestSecidPayload | null;
  const rows = payload?.QuotationCodeTable?.Data;
  if (!Array.isArray(rows) || rows.length === 0) return null;

  // 1. Prefer official CSI/CNI market-cap weighted index (excluding total-return *R variants)
  const idx = rows.find((r) => {
    if (!r || typeof r.QuoteID !== 'string') return false;
    const qid = r.QuoteID.trim();
    const nm = (r.Name ?? '').trim();
    return (
      /^(0|1|2)\.[A-Za-z0-9]+$/.test(qid) &&
      (r.Classify === 'Index' || r.Classify === '24') &&
      !isTotalReturnIndexName(nm)
    );
  });
  if (idx && idx.QuoteID) {
    return {
      secid: idx.QuoteID.trim(),
      name: (idx.Name ?? idx.Code ?? idx.QuoteID).trim(),
      kind: 'index',
    };
  }

  // 2. Fallback to Eastmoney BK sector when no official index exists
  const bk = rows.find(
    (r) =>
      r &&
      typeof r.QuoteID === 'string' &&
      (r.Classify === 'BK' || r.MktNum === '90' || r.QuoteID.startsWith('90.BK'))
  );
  if (bk && bk.QuoteID) {
    return {
      secid: bk.QuoteID.trim(),
      name: (bk.Name ?? bk.Code ?? bk.QuoteID).trim(),
      kind: 'sector',
    };
  }

  return null;
}

export async function resolveSectorSecidByName(
  sectorName: string,
  fetchImpl: typeof fetch = fetch
): Promise<ResolvedFundChartTarget | null> {
  const trimmed = sectorName.trim();
  if (!trimmed) return null;

  const builtin = matchBuiltinSectorCode(trimmed);
  if (builtin) {
    return {
      secid: builtin.quoteSecid,
      name: builtin.name,
      kind: builtin.quoteSecid.startsWith('90.') ? 'sector' : 'index',
      sourceSectorName: trimmed,
    };
  }

  const query = trimmed.replace(/(Ⅰ|Ⅱ|Ⅲ)+$/g, '').trim() || trimmed;
  const url =
    `https://searchapi.eastmoney.com/api/suggest/get?input=${encodeURIComponent(query)}` +
    `&type=14&token=${EASTMONEY_PUBLIC_TOKEN}&count=10`;
  const json = await fetchJsonWithTimeout(url, 5000, fetchImpl);
  const parsed = parseSectorSuggestSecid(json);
  if (!parsed) return null;
  return {
    ...parsed,
    sourceSectorName: trimmed,
  };
}

interface FundDetailIndexPayload {
  Datas?: {
    INDEXCODE?: string | null;
    INDEXNAME?: string | null;
  } | null;
}

export async function fetchFundTrackingIndexTarget(
  fundCode: FundCode,
  fetchImpl: typeof fetch = fetch
): Promise<ResolvedFundChartTarget | null> {
  const detailUrl =
    `https://fundmobapi.eastmoney.com/FundMNewApi/FundMNDetailInformation?FCODE=${encodeURIComponent(fundCode)}` +
    '&deviceid=Wap&plat=Wap&product=EFund&version=2.0.0';
  const json = (await fetchJsonWithTimeout(detailUrl, 5000, fetchImpl)) as FundDetailIndexPayload | null;
  const rawCode = typeof json?.Datas?.INDEXCODE === 'string' ? json.Datas.INDEXCODE.trim() : '';
  const rawName = typeof json?.Datas?.INDEXNAME === 'string' ? json.Datas.INDEXNAME.trim() : '';
  if (!rawCode || rawCode === '--' || rawCode === '-') return null;

  const suggestUrl =
    `https://searchapi.eastmoney.com/api/suggest/get?input=${encodeURIComponent(rawCode)}` +
    `&type=14&token=${EASTMONEY_PUBLIC_TOKEN}&count=5`;
  const suggestJson = await fetchJsonWithTimeout(suggestUrl, 5000, fetchImpl);
  const parsed = parseSectorSuggestSecid(suggestJson);
  if (!parsed) return null;

  return {
    secid: parsed.secid,
    name: parsed.name || (rawName && rawName !== '--' ? rawName : rawCode),
    kind: parsed.kind,
  };
}

interface HoldingBoardsSlistPayload {
  data?: {
    diff?: Array<{ f12?: string; f14?: string }> | Record<string, { f12?: string; f14?: string }>;
  } | null;
}

export async function fetchInferredFundThemeTarget(
  holdings: readonly FundHoldingItem[],
  fetchImpl: typeof fetch = fetch
): Promise<InferredFundTheme | null> {
  // Intersect concept/industry boards of top 8 A-share holdings
  const aShareHoldings = holdings
    .filter((h) => h.marketCode === '1' || h.marketCode === '0')
    .slice(0, 8);
  if (aShareHoldings.length < 2) return null;

  const samples = await Promise.all(
    aShareHoldings.map(async (h): Promise<HoldingBoardSample | null> => {
      try {
        const url =
          `https://push2.eastmoney.com/api/qt/slist/get?fltt=2&invt=2&fields=f12,f14` +
          `&secid=${encodeURIComponent(h.secid)}&spt=3&pi=0&po=1&np=1&pz=50`;
        const json = (await fetchJsonWithTimeout(url, 4500, fetchImpl)) as HoldingBoardsSlistPayload | null;
        const rawDiff = json?.data?.diff;
        const rows = Array.isArray(rawDiff)
          ? rawDiff
          : rawDiff && typeof rawDiff === 'object'
            ? Object.values(rawDiff)
            : [];
        const boards = rows
          .map((r) => ({
            code: typeof r?.f12 === 'string' ? r.f12.trim() : '',
            name: typeof r?.f14 === 'string' ? r.f14.trim() : '',
          }))
          .filter((b) => Boolean(b.code && b.name));
        return boards.length > 0 ? { weightPct: h.weightPct, boards } : null;
      } catch {
        return null;
      }
    })
  );

  const valid = samples.filter((s): s is HoldingBoardSample => s !== null);
  return inferDominantThemeFromHoldings(valid);
}

export async function fetchSecidIntraday(
  secid: string,
  fetchImpl: typeof fetch = fetch
): Promise<IntradaySeries> {
  const query =
    `secid=${encodeURIComponent(secid)}` +
    '&fields1=f1,f2,f3,f4,f5,f6,f7,f8,f9,f10,f11,f12,f13' +
    '&fields2=f51,f52,f53,f54,f55,f56,f57,f58&ndays=1';
  const candidates = [
    `https://push2.eastmoney.com/api/qt/stock/trends2/get?${query}`,
    `https://push2his.eastmoney.com/api/qt/stock/trends2/get?${query}`,
    `https://push2.eastmoney.com/api/qt/stock/trends2/get?${query}`,
  ];

  let lastErr: unknown;
  for (let i = 0; i < candidates.length; i += 1) {
    if (i === 2) {
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
    try {
      const json = await fetchJsonWithTimeout(candidates[i], 6000, fetchImpl);
      return parseEastmoneyIntraday(json, secid, Date.now());
    } catch (err) {
      lastErr = err;
    }
  }

  throw lastErr instanceof Error ? lastErr : new Error('分时加载失败');
}

export async function fetchSecidKline(
  secid: string,
  period: KlinePeriod = 'day',
  count = 250,
  fetchImpl: typeof fetch = fetch
): Promise<DailyKlineSeries> {
  const klt = EASTMONEY_KLT_BY_PERIOD[period];
  const url =
    `https://push2his.eastmoney.com/api/qt/stock/kline/get?secid=${encodeURIComponent(secid)}` +
    '&fields1=f1,f2,f3,f4,f5,f6&fields2=f51,f52,f53,f54,f55,f56,f57,f58' +
    `&klt=${klt}&fqt=1&end=20500101&lmt=${count}`;
  const json = await fetchJsonWithTimeout(url, 6000, fetchImpl);
  return parseEastmoneyKline(json, secid, period, Date.now());
}

interface SecidQuotePayload {
  data?: {
    diff?: Array<{ f2?: unknown; f3?: unknown; f14?: unknown }>;
  } | null;
}

export async function fetchSecidQuote(
  secid: string,
  fetchImpl: typeof fetch = fetch
): Promise<{ price: number | null; changePct: number | null; name: string | null }> {
  const url =
    `https://push2.eastmoney.com/api/qt/ulist.np/get?fltt=2&secids=${encodeURIComponent(secid)}` +
    '&fields=f2,f3,f12,f14';
  const json = (await fetchJsonWithTimeout(url, 6000, fetchImpl)) as SecidQuotePayload | null;
  const row = json?.data?.diff?.[0];
  return {
    price: parseOptionalNumber(row?.f2),
    changePct: parseOptionalNumber(row?.f3),
    name: typeof row?.f14 === 'string' && row.f14.trim() ? row.f14.trim() : null,
  };
}
