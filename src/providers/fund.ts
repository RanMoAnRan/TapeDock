import type {
  FundCode,
  FundHoldingItem,
  FundHoldingsMeta,
  FundNavHistoryItem,
  FundNavInfo,
  FundSearchItem,
  FundSearchResult,
  HoldingLiveQuote,
} from '../types/market';
import {
  etfCodeToStockSymbol,
  formatQuoteDateFromUnix,
  getMarketTag,
  holdingToStockSymbol,
  normalizeFundCode,
  resolveHoldingMarketCode,
  toEtfSecid,
  toHoldingSecid,
} from '../lib/fundEstimate';
import {
  EASTMONEY_PUBLIC_TOKEN,
  fetchBufferWithTimeout,
  fetchJsonWithTimeout,
  parseOptionalNumber,
} from './shared';

const BATCH_CHUNK_SIZE = 50;
const TENCENT_HOLDING_CHUNK_SIZE = 40;
export const FUND_META_SECTOR_VERSION = 2;

let gbkDecoder: TextDecoder | null = null;

function decodeGbk(buffer: ArrayBuffer): string {
  if (!gbkDecoder) {
    gbkDecoder = new TextDecoder('gbk');
  }
  return gbkDecoder.decode(buffer);
}

function delayMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

interface FundSuggestPayload {
  ErrCode?: number;
  ErrMsg?: string | null;
  Datas?: Array<{
    CODE?: string;
    NAME?: string;
    JP?: string;
    CATEGORY?: number;
    CATEGORYDESC?: string;
    FundBaseInfo?: {
      FTYPE?: string;
      JJGS?: string;
      DWJZ?: number | string;
      FSRQ?: string;
    } | null;
  }>;
}

interface EastmoneyFallbackSuggestPayload {
  QuotationCodeTable?: {
    Data?: Array<{
      Code?: string;
      Name?: string;
      PinYin?: string;
      Classify?: string;
      MktNum?: string;
      SecurityTypeName?: string;
    }>;
  };
}

export function parseFundSuggestSearch(json: unknown): FundSearchItem[] {
  const payload = json as FundSuggestPayload | null;
  const rows = payload?.Datas;
  if (!Array.isArray(rows)) return [];

  const items: FundSearchItem[] = [];
  const seen = new Set<string>();
  for (const row of rows) {
    if (!row || !row.CODE || !row.NAME) continue;
    if (row.CATEGORY !== 700) continue;
    const code = normalizeFundCode(row.CODE);
    if (!code || seen.has(code)) continue;
    seen.add(code);

    const base = row.FundBaseInfo;
    items.push({
      code,
      name: row.NAME.trim(),
      pinyin: (row.JP ?? '').trim(),
      type: (base?.FTYPE ?? row.CATEGORYDESC ?? '公募基金').trim(),
      company: (base?.JJGS ?? '').trim(),
      latestNav: parseOptionalNumber(base?.DWJZ),
      navDate: typeof base?.FSRQ === 'string' ? base.FSRQ.trim() : '',
    });
  }
  return items;
}

export function parseEastmoneyFundFallbackSearch(json: unknown): FundSearchItem[] {
  const payload = json as EastmoneyFallbackSuggestPayload | null;
  const rows = payload?.QuotationCodeTable?.Data;
  if (!Array.isArray(rows)) return [];

  const items: FundSearchItem[] = [];
  const seen = new Set<string>();
  for (const row of rows) {
    if (!row || !row.Code || !row.Name) continue;
    const isOtcFund = row.Classify === 'OTCFUND' || row.MktNum === '150';
    if (!isOtcFund) continue;
    const code = normalizeFundCode(row.Code);
    if (!code || seen.has(code)) continue;
    seen.add(code);

    items.push({
      code,
      name: row.Name.trim(),
      pinyin: (row.PinYin ?? '').trim(),
      type: (row.SecurityTypeName ?? '基金').trim(),
      company: '',
      latestNav: null,
      navDate: '',
    });
  }
  return items;
}

export async function searchFundsWithFallback(
  query: string,
  fetchImpl: typeof fetch = fetch
): Promise<FundSearchResult> {
  const trimmed = query.trim();
  if (!trimmed) {
    return { source: 'fundsuggest', items: [] };
  }

  try {
    const url = `https://fundsuggest.eastmoney.com/FundSearch/api/FundSearchAPI.ashx?m=1&key=${encodeURIComponent(trimmed)}`;
    const json = (await fetchJsonWithTimeout(url, 4000, fetchImpl)) as FundSuggestPayload | null;
    if (json && json.ErrCode !== undefined && json.ErrCode !== 0) {
      throw new Error(json.ErrMsg || `ErrCode ${json.ErrCode}`);
    }
    return {
      source: 'fundsuggest',
      items: parseFundSuggestSearch(json),
    };
  } catch {
    const url = `https://searchapi.eastmoney.com/api/suggest/get?input=${encodeURIComponent(trimmed)}&type=14&token=${EASTMONEY_PUBLIC_TOKEN}&count=30`;
    const json = await fetchJsonWithTimeout(url, 4000, fetchImpl);
    return {
      source: 'eastmoney',
      items: parseEastmoneyFundFallbackSearch(json),
    };
  }
}

interface FundMNFInfoPayload {
  Datas?: Array<{
    FCODE?: string;
    SHORTNAME?: string;
    PDATE?: string;
    NAV?: string | number;
    ACCNAV?: string | number;
    NAVCHGRT?: string | number;
  }>;
}

export function parseFundBatchNav(json: unknown): FundNavInfo[] {
  const payload = json as FundMNFInfoPayload | null;
  const rows = payload?.Datas;
  if (!Array.isArray(rows)) return [];

  const result: FundNavInfo[] = [];
  for (const row of rows) {
    if (!row || !row.FCODE) continue;
    const code = normalizeFundCode(row.FCODE);
    if (!code) continue;
    const nav = parseOptionalNumber(row.NAV);
    if (nav === null) continue;

    result.push({
      code,
      name: (row.SHORTNAME ?? code).trim(),
      nav,
      accNav: parseOptionalNumber(row.ACCNAV),
      navChangePct: parseOptionalNumber(row.NAVCHGRT),
      navDate: typeof row.PDATE === 'string' ? row.PDATE.trim() : '',
    });
  }
  return result;
}

export async function fetchFundBatchNav(
  codes: FundCode[],
  fetchImpl: typeof fetch = fetch
): Promise<FundNavInfo[]> {
  const unique = Array.from(
    new Set(codes.map((c) => normalizeFundCode(c)).filter((c): c is FundCode => c !== null))
  );
  if (unique.length === 0) return [];

  const chunks: FundCode[][] = [];
  for (let i = 0; i < unique.length; i += BATCH_CHUNK_SIZE) {
    chunks.push(unique.slice(i, i + BATCH_CHUNK_SIZE));
  }

  const results = await Promise.all(
    chunks.map(async (chunk) => {
      const url =
        `https://fundmobapi.eastmoney.com/FundMNewApi/FundMNFInfo?pageIndex=1&pageSize=${chunk.length}` +
        `&plat=Android&appType=ttjj&product=EFund&Version=1&deviceid=1&Fcodes=${encodeURIComponent(chunk.join(','))}`;
      const json = await fetchJsonWithTimeout(url, 6000, fetchImpl);
      return parseFundBatchNav(json);
    })
  );

  return results.flat();
}

interface FundPositionPayload {
  ErrCode?: number;
  ErrMsg?: string | null;
  Datas?: {
    fundStocks?: Array<{
      GPDM?: string;
      GPJC?: string;
      JZBL?: string | number;
      TEXCH?: string;
      NEWTEXCH?: string;
      INDEXNAME?: string;
      PCTNVCHGTYPE?: string;
      PCTNVCHG?: string | number;
    }>;
    ETFCODE?: string | null;
    ETFSHORTNAME?: string | null;
  } | null;
  Expansion?: string | null;
}

function cleanLabel(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed || trimmed === '--' || trimmed === '-') return '';
  return trimmed;
}

export function parseFundHoldingsPosition(
  json: unknown,
  code: FundCode
): Omit<
  FundHoldingsMeta,
  'stockRatioPct' | 'fundRatioPct' | 'trackingIndexName' | 'sectorVersion' | 'fetchedAt'
> {
  const payload = json as FundPositionPayload | null;
  if (!payload || (payload.ErrCode !== undefined && payload.ErrCode !== 0) || !payload.Datas) {
    throw new Error(payload?.ErrMsg || '基金持仓数据返回异常');
  }
  const data = payload.Datas;
  const rawStocks = Array.isArray(data.fundStocks) ? data.fundStocks : [];

  const holdings: FundHoldingItem[] = [];
  const seen = new Set<string>();

  for (const row of rawStocks) {
    const stockCode = (row.GPDM ?? '').trim();
    const stockName = (row.GPJC ?? '').trim();
    const weightPct = parseOptionalNumber(row.JZBL);
    if (!stockCode || !stockName || weightPct === null || weightPct < 0) continue;

    const marketCode = resolveHoldingMarketCode(row.NEWTEXCH, row.TEXCH);
    const secid = toHoldingSecid(stockCode, marketCode);
    if (seen.has(secid)) continue;
    seen.add(secid);

    holdings.push({
      code: stockCode,
      name: stockName,
      weightPct,
      marketCode,
      secid,
      stockSymbol: holdingToStockSymbol(stockCode, marketCode),
      marketTag: getMarketTag(marketCode),
      industryName: cleanLabel(row.INDEXNAME),
      changeType: (row.PCTNVCHGTYPE ?? '').trim(),
      changeDelta: parseOptionalNumber(row.PCTNVCHG),
    });
  }

  const rawEtfCode = typeof data?.ETFCODE === 'string' ? data.ETFCODE.trim() : '';
  const etfCode = /^\d{6}$/.test(rawEtfCode) ? rawEtfCode : null;

  return {
    code,
    reportDate: typeof payload?.Expansion === 'string' ? payload.Expansion.trim() : '',
    holdings,
    etfCode,
    etfName: etfCode && typeof data?.ETFSHORTNAME === 'string' ? data.ETFSHORTNAME.trim() : null,
    etfSecid: etfCode ? toEtfSecid(etfCode) : null,
    etfStockSymbol: etfCode ? etfCodeToStockSymbol(etfCode) : null,
  };
}

interface FundAssetAllocationPayload {
  Datas?: Array<{
    FSRQ?: string;
    GP?: string | number;
    JJ?: string | number;
  }>;
}

export function parseFundAssetAllocation(json: unknown): {
  stockRatioPct: number | null;
  fundRatioPct: number | null;
} {
  const payload = json as FundAssetAllocationPayload | null;
  const first = Array.isArray(payload?.Datas) ? payload.Datas[0] : null;
  if (!first) {
    return { stockRatioPct: null, fundRatioPct: null };
  }
  return {
    stockRatioPct: parseOptionalNumber(first.GP),
    fundRatioPct: parseOptionalNumber(first.JJ),
  };
}

interface FundDetailInfoPayload {
  Datas?: {
    INDEXNAME?: string | null;
  } | null;
}

export function parseFundTrackingIndex(json: unknown): string | null {
  const payload = json as FundDetailInfoPayload | null;
  const cleaned = cleanLabel(payload?.Datas?.INDEXNAME);
  return cleaned || null;
}

export async function fetchFundMeta(
  code: FundCode,
  fetchImpl: typeof fetch = fetch
): Promise<FundHoldingsMeta> {
  const posUrl =
    `https://fundmobapi.eastmoney.com/FundMNewApi/FundMNInverstPosition?FCODE=${encodeURIComponent(code)}` +
    '&deviceid=Wap&plat=Wap&product=EFund&version=2.0.0';
  const allocUrl =
    `https://fundmobapi.eastmoney.com/FundMNewApi/FundMNAssetAllocation?FCODE=${encodeURIComponent(code)}` +
    '&deviceid=Wap&plat=Wap&product=EFund&version=2.0.0';

  const [posJson, allocResult] = await Promise.all([
    fetchJsonWithTimeout(posUrl, 6000, fetchImpl),
    fetchJsonWithTimeout(allocUrl, 6000, fetchImpl)
      .then((json) => parseFundAssetAllocation(json))
      .catch(() => ({ stockRatioPct: null, fundRatioPct: null })),
  ]);

  const parsedPos = parseFundHoldingsPosition(posJson, code);
  const hasHoldingIndustry = parsedPos.holdings.some((h) => Boolean(h.industryName));

  let trackingIndexName: string | null = null;
  if (!hasHoldingIndustry) {
    const detailUrl =
      `https://fundmobapi.eastmoney.com/FundMNewApi/FundMNDetailInformation?FCODE=${encodeURIComponent(code)}` +
      '&deviceid=Wap&plat=Wap&product=EFund&version=2.0.0';
    trackingIndexName = await fetchJsonWithTimeout(detailUrl, 6000, fetchImpl)
      .then((json) => parseFundTrackingIndex(json))
      .catch(() => null);
  }

  return {
    ...parsedPos,
    stockRatioPct: allocResult.stockRatioPct,
    fundRatioPct: allocResult.fundRatioPct,
    trackingIndexName,
    sectorVersion: FUND_META_SECTOR_VERSION,
    fetchedAt: Date.now(),
  };
}

interface EastmoneyUlistRow {
  f2?: number | string;
  f3?: number | string;
  f4?: number | string;
  f12?: string;
  f13?: number | string;
  f14?: string;
  f124?: number | string;
}

interface EastmoneyUlistPayload {
  data?: {
    diff?: EastmoneyUlistRow[] | Record<string, EastmoneyUlistRow>;
  } | null;
}

export function parseHoldingLiveQuotes(json: unknown): Record<string, HoldingLiveQuote> {
  const payload = json as EastmoneyUlistPayload | null;
  const rawDiff = payload?.data?.diff;
  const rows: EastmoneyUlistRow[] = Array.isArray(rawDiff)
    ? rawDiff
    : rawDiff && typeof rawDiff === 'object'
      ? Object.values(rawDiff)
      : [];
  if (rows.length === 0) return {};

  const map: Record<string, HoldingLiveQuote> = {};
  for (const row of rows) {
    if (!row || !row.f12 || row.f13 === undefined || row.f13 === null) continue;
    const price = parseOptionalNumber(row.f2);
    const changePct = parseOptionalNumber(row.f3);
    if (price === null || changePct === null) continue;

    const code = String(row.f12).trim();
    const marketCode = String(row.f13).trim();
    const secid = `${marketCode}.${code}`;
    const quoteTimestampSec = parseOptionalNumber(row.f124);

    map[secid] = {
      secid,
      code,
      name: typeof row.f14 === 'string' ? row.f14.trim() : code,
      marketCode,
      price,
      changePct,
      change: parseOptionalNumber(row.f4) ?? 0,
      quoteTimestampSec,
      quoteDate: formatQuoteDateFromUnix(quoteTimestampSec, marketCode),
    };
  }
  return map;
}

export function holdingSecidToTencentSymbol(secid: string): string | null {
  const trimmed = secid.trim();
  const dotIdx = trimmed.indexOf('.');
  if (dotIdx <= 0) return null;
  const marketCode = trimmed.slice(0, dotIdx).trim();
  const code = trimmed.slice(dotIdx + 1).trim();
  if (!code) return null;

  if (marketCode === '1' && /^\d{6}$/.test(code)) {
    return `sh${code}`;
  }
  if (marketCode === '0' && /^\d{6}$/.test(code)) {
    if (code.startsWith('4') || code.startsWith('8') || code.startsWith('9')) {
      return `bj${code}`;
    }
    return `sz${code}`;
  }
  if ((marketCode === '116' || marketCode === '128') && /^\d{1,5}$/.test(code)) {
    return `hk${code.padStart(5, '0')}`;
  }
  if ((marketCode === '105' || marketCode === '106' || marketCode === '107') && /^[A-Za-z0-9._-]+$/.test(code)) {
    return `us${code.toUpperCase()}`;
  }
  return null;
}

function parseTencentHoldingDate(tsStr: string | undefined): {
  quoteDate: string | null;
  quoteTimestampSec: number | null;
} {
  const raw = (tsStr ?? '').trim();
  if (!raw) return { quoteDate: null, quoteTimestampSec: null };

  const compact = raw.match(/^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})$/);
  if (compact) {
    const [, y, m, d, hh, mm, ss] = compact;
    const date = new Date(`${y}-${m}-${d}T${hh}:${mm}:${ss}+08:00`);
    return {
      quoteDate: `${y}-${m}-${d}`,
      quoteTimestampSec: Number.isNaN(date.getTime()) ? null : Math.floor(date.getTime() / 1000),
    };
  }

  const sep = raw.match(/^(\d{4})[/-](\d{2})[/-](\d{2})/);
  if (sep) {
    const [, y, m, d] = sep;
    return { quoteDate: `${y}-${m}-${d}`, quoteTimestampSec: null };
  }

  return { quoteDate: null, quoteTimestampSec: null };
}

export function parseTencentHoldingLiveQuotes(
  rawText: string,
  tencentSymToSecid: ReadonlyMap<string, string>
): Record<string, HoldingLiveQuote> {
  const map: Record<string, HoldingLiveQuote> = {};
  const lines = rawText.split(';');

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;
    const match = line.match(/^v_([^=]+)="([\s\S]*)"$/);
    if (!match) continue;
    const tencentSym = match[1].trim();
    const body = match[2];
    if (!body) continue;

    const secid = tencentSymToSecid.get(tencentSym);
    if (!secid) continue;

    const fields = body.split('~');
    if (fields.length < 33) continue;

    const price = parseOptionalNumber(fields[3]);
    const changePct = parseOptionalNumber(fields[32]);
    if (price === null || price <= 0 || changePct === null) continue;

    const dotIdx = secid.indexOf('.');
    const marketCode = dotIdx > 0 ? secid.slice(0, dotIdx) : '';
    const code = dotIdx > 0 ? secid.slice(dotIdx + 1) : (fields[2] ?? '').trim();
    const { quoteDate, quoteTimestampSec } = parseTencentHoldingDate(fields[30]);

    map[secid] = {
      secid,
      code,
      name: fields[1]?.trim() || code,
      marketCode,
      price,
      changePct,
      change: parseOptionalNumber(fields[31]) ?? 0,
      quoteTimestampSec,
      quoteDate,
    };
  }

  return map;
}

async function fetchEastmoneyHoldingChunk(
  chunk: readonly string[],
  fetchImpl: typeof fetch
): Promise<Record<string, HoldingLiveQuote>> {
  const query =
    `fltt=2&secids=${encodeURIComponent(chunk.join(','))}` +
    '&fields=f2,f3,f4,f12,f13,f14,f124';
  const candidates = [
    `https://push2.eastmoney.com/api/qt/ulist.np/get?${query}`,
    `https://pushguest.eastmoney.com/api/qt/ulist.np/get?${query}`,
    `https://push2.eastmoney.com/api/qt/ulist.np/get?${query}`,
  ];

  let lastErr: unknown;
  for (let i = 0; i < candidates.length; i += 1) {
    if (i === 2) {
      await delayMs(200);
    }
    try {
      const json = await fetchJsonWithTimeout(candidates[i], 6000, fetchImpl);
      return parseHoldingLiveQuotes(json);
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error('持仓实时行情拉取失败');
}

export async function fetchHoldingLiveQuotes(
  secids: string[],
  fetchImpl: typeof fetch = fetch
): Promise<Record<string, HoldingLiveQuote>> {
  const unique = Array.from(new Set(secids.map((s) => s.trim()).filter(Boolean)));
  if (unique.length === 0) return {};

  const tencentSyms: string[] = [];
  const tencentSymToSecid = new Map<string, string>();
  const eastmoneyOnlySecids: string[] = [];

  for (const secid of unique) {
    const tencentSym = holdingSecidToTencentSymbol(secid);
    if (tencentSym && !tencentSymToSecid.has(tencentSym)) {
      tencentSyms.push(tencentSym);
      tencentSymToSecid.set(tencentSym, secid);
    } else if (!tencentSym) {
      eastmoneyOnlySecids.push(secid);
    }
  }

  const combined: Record<string, HoldingLiveQuote> = {};
  const fallbackSecids: string[] = [...eastmoneyOnlySecids];
  let lastError: unknown = null;

  // 1. Primary path: Tencent qt.gtimg.cn (supports A/ETF/BJ/HK/US in one batch)
  if (tencentSyms.length > 0) {
    const tencentChunks: string[][] = [];
    for (let i = 0; i < tencentSyms.length; i += TENCENT_HOLDING_CHUNK_SIZE) {
      tencentChunks.push(tencentSyms.slice(i, i + TENCENT_HOLDING_CHUNK_SIZE));
    }

    const tencentPartials = await Promise.allSettled(
      tencentChunks.map(async (chunk) => {
        const url = `https://qt.gtimg.cn/q=${chunk.join(',')}`;
        const buf = await fetchBufferWithTimeout(url, 6000, fetchImpl);
        return parseTencentHoldingLiveQuotes(decodeGbk(buf), tencentSymToSecid);
      })
    );

    for (let i = 0; i < tencentPartials.length; i += 1) {
      const res = tencentPartials[i];
      if (res.status === 'fulfilled') {
        Object.assign(combined, res.value);
      } else {
        lastError = res.reason;
      }
      for (const sym of tencentChunks[i]) {
        const secid = tencentSymToSecid.get(sym);
        if (secid && !combined[secid]) {
          fallbackSecids.push(secid);
        }
      }
    }
  }

  // 2. Fallback path: Eastmoney push2 -> pushguest -> retry for any unsupported or missing secids
  if (fallbackSecids.length > 0) {
    const chunks: string[][] = [];
    for (let i = 0; i < fallbackSecids.length; i += BATCH_CHUNK_SIZE) {
      chunks.push(fallbackSecids.slice(i, i + BATCH_CHUNK_SIZE));
    }

    const partials = await Promise.allSettled(
      chunks.map((chunk) => fetchEastmoneyHoldingChunk(chunk, fetchImpl))
    );

    for (const res of partials) {
      if (res.status === 'fulfilled') {
        Object.assign(combined, res.value);
      } else {
        lastError = res.reason;
      }
    }
  }

  if (Object.keys(combined).length === 0 && lastError instanceof Error) {
    throw lastError;
  }

  return combined;
}

interface FundHisNetPayload {
  Datas?: Array<{
    FSRQ?: string;
    DWJZ?: string | number;
    JZZZL?: string | number;
    LJJZ?: string | number;
  }>;
}

export function parseFundNavHistory(json: unknown): FundNavHistoryItem[] {
  const payload = json as FundHisNetPayload | null;
  const rows = payload?.Datas;
  if (!Array.isArray(rows)) return [];

  const result: FundNavHistoryItem[] = [];
  for (const row of rows) {
    const date = typeof row?.FSRQ === 'string' ? row.FSRQ.trim() : '';
    const nav = parseOptionalNumber(row?.DWJZ);
    if (!date || nav === null) continue;
    result.push({
      date,
      nav,
      accNav: parseOptionalNumber(row?.LJJZ),
      changePct: parseOptionalNumber(row?.JZZZL),
    });
  }
  return result;
}

export async function fetchFundNavHistory(
  code: FundCode,
  pageSize = 10,
  fetchImpl: typeof fetch = fetch
): Promise<FundNavHistoryItem[]> {
  const url =
    `https://fundmobapi.eastmoney.com/FundMNewApi/FundMNHisNetList?FCODE=${encodeURIComponent(code)}` +
    `&pageIndex=1&pageSize=${pageSize}&deviceid=Wap&plat=Wap&product=EFund&version=2.0.0`;
  const json = await fetchJsonWithTimeout(url, 6000, fetchImpl);
  return parseFundNavHistory(json);
}
