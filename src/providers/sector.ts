import type {
  SectorDayChange,
  SectorFundItem,
  SectorFundSortBy,
  SectorPreset,
  SectorQuoteItem,
} from '../types/market';
import { normalizeFundCode } from '../lib/fundEstimate';
import { getShanghaiDateStr } from '../lib/marketHours';
import { fetchFundBatchNav, searchFundsWithFallback } from './fund';
import { fetchBufferWithTimeout, fetchJsonWithTimeout, parseOptionalNumber } from './shared';

const ULIST_CHUNK_SIZE = 40;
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

export function secidToTencentSymbol(secid: string): string | null {
  const trimmed = secid.trim();
  const dotIdx = trimmed.indexOf('.');
  if (dotIdx <= 0) return null;
  const market = trimmed.slice(0, dotIdx);
  const code = trimmed.slice(dotIdx + 1).trim();
  if (!code) return null;
  if (market === '0') return `sz${code}`;
  if (market === '1') return `sh${code}`;
  if (market === '2') return `cs${code}`;
  return null;
}

function parseTencentQuoteDate(tsStr: string | undefined): string | null {
  if (!tsStr || tsStr.length < 8) return null;
  const y = tsStr.slice(0, 4);
  const m = tsStr.slice(4, 6);
  const d = tsStr.slice(6, 8);
  if (!/^\d{4}$/.test(y) || !/^\d{2}$/.test(m) || !/^\d{2}$/.test(d)) return null;
  return `${y}-${m}-${d}`;
}

export function parseTencentSectorBatchQuotes(
  rawText: string,
  tencentSymToCode?: ReadonlyMap<string, string>
): Record<string, SectorQuoteItem> {
  const map: Record<string, SectorQuoteItem> = {};
  const lines = rawText.split(';');
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;
    const match = line.match(/^v_([^=]+)="([\s\S]*)"$/);
    if (!match) continue;
    const tencentSym = match[1].trim();
    const body = match[2];
    if (!body) continue;

    const fields = body.split('~');
    if (fields.length < 33) continue;

    const rawCode = (fields[2] ?? '').trim().toUpperCase();
    const mappedCode =
      tencentSymToCode?.get(tencentSym) ||
      tencentSymToCode?.get(tencentSym.toLowerCase()) ||
      rawCode;
    if (!mappedCode) continue;

    const name = fields[1]?.trim() || mappedCode;
    const price = parseOptionalNumber(fields[3]);
    const changePct = parseOptionalNumber(fields[32]);

    let amountYuan: number | null = null;
    const combo = fields[35]?.split('/');
    if (combo && combo.length >= 3) {
      amountYuan = parseOptionalNumber(combo[2]);
    }
    if (amountYuan === null) {
      const amountWan = parseOptionalNumber(fields[37]);
      if (amountWan !== null) {
        amountYuan = amountWan * 10000;
      }
    }

    map[mappedCode] = {
      code: mappedCode,
      name,
      price,
      changePct,
      amountYuan,
      upCount: null,
      downCount: null,
      quoteDate: parseTencentQuoteDate(fields[30]),
    };
  }
  return map;
}

export const HOT_FUND_SECTORS: readonly SectorPreset[] = [
  { code: 'BK0917', name: '半导体', category: 'hot', quoteSecid: '2.H30184' },
  { code: 'BK0800', name: '人工智能', category: 'hot', quoteSecid: '2.930713' },
  { code: 'BK0900', name: '机器人', category: 'hot', quoteSecid: '2.H30590' },
  { code: 'BK0579', name: '云计算', category: 'hot', quoteSecid: '2.930851' },
  { code: 'BK0448', name: '通信设备', category: 'hot', quoteSecid: '2.931160' },
  { code: 'BK0509', name: '游戏', category: 'hot', quoteSecid: '2.930901' },
  { code: 'BK0447', name: '互联网', category: 'hot', quoteSecid: '0.399970' },
  { code: 'BK0493', name: '新能源', category: 'hot', quoteSecid: '0.399808' },
  { code: 'BK0588', name: '光伏', category: 'hot', quoteSecid: '2.931151' },
  { code: 'BK0595', name: '风电', category: 'hot', quoteSecid: '2.931672' },
  { code: 'BK0490', name: '军工', category: 'hot', quoteSecid: '0.399967' },
  { code: 'BK0480', name: '航天航空', category: 'hot', quoteSecid: '0.399973' },
  { code: 'BK0896', name: '白酒', category: 'hot', quoteSecid: '0.399997' },
  { code: 'BK0438', name: '食品饮料', category: 'hot', quoteSecid: '1.000807' },
  { code: 'BK0456', name: '家用电器', category: 'hot', quoteSecid: '2.930697' },
  { code: 'BK0465', name: '化学制药', category: 'hot', quoteSecid: '1.000808' },
  { code: 'BK0727', name: '医疗器械', category: 'hot', quoteSecid: '0.399989' },
  { code: 'BK0548', name: '生物疫苗', category: 'hot', quoteSecid: '2.931992' },
  { code: 'BK0615', name: '中药', category: 'hot', quoteSecid: '2.930641' },
  { code: 'BK0473', name: '证券', category: 'hot', quoteSecid: '0.399975' },
  { code: 'BK0475', name: '银行', category: 'hot', quoteSecid: '0.399986' },
  { code: 'BK0474', name: '保险', category: 'hot', quoteSecid: '0.399809' },
  { code: 'BK0547', name: '黄金', category: 'hot', quoteSecid: '2.931238' },
  { code: 'BK0478', name: '有色金属', category: 'hot', quoteSecid: '1.000819' },
  { code: 'BK0428', name: '电力', category: 'hot', quoteSecid: '2.H30199' },
  { code: 'BK0464', name: '石油石化', category: 'hot', quoteSecid: '2.H30198' },
  { code: 'BK0451', name: '房地产', category: 'hot', quoteSecid: '2.931775' },
  { code: 'BK0481', name: '汽车配件', category: 'hot', quoteSecid: '2.931008' },
] as const;

interface FundSubjectPayload {
  Datas?: Array<{
    INDEXCODE?: string;
    INDEXNAME?: string;
    TYPE?: string | number;
  }>;
}

export function parseFundSubjectList(json: unknown): SectorPreset[] {
  const payload = json as FundSubjectPayload | null;
  const rows = payload?.Datas;
  if (!Array.isArray(rows)) return [];

  const result: SectorPreset[] = [];
  const seen = new Set<string>();
  for (const row of rows) {
    const code = typeof row?.INDEXCODE === 'string' ? row.INDEXCODE.trim().toUpperCase() : '';
    const name = typeof row?.INDEXNAME === 'string' ? row.INDEXNAME.trim() : '';
    if (!code || !/^BK\d{4}$/.test(code) || !name || seen.has(code)) continue;
    seen.add(code);
    const typeStr = String(row?.TYPE ?? '').trim();
    result.push({
      code,
      name,
      category: typeStr === '1' ? 'industry' : 'concept',
    });
  }
  return result;
}

interface SectorUlistRow {
  f2?: unknown;
  f3?: unknown;
  f6?: unknown;
  f12?: unknown;
  f13?: unknown;
  f14?: unknown;
  f104?: unknown;
  f105?: unknown;
  f124?: unknown;
}

interface SectorUlistPayload {
  data?: {
    diff?: SectorUlistRow[] | Record<string, SectorUlistRow>;
  } | null;
}

export function parseSectorBatchQuotes(
  json: unknown,
  secidToCode?: ReadonlyMap<string, string>
): Record<string, SectorQuoteItem> {
  const payload = json as SectorUlistPayload | null;
  const rawDiff = payload?.data?.diff;
  const rows: SectorUlistRow[] = Array.isArray(rawDiff)
    ? rawDiff
    : rawDiff && typeof rawDiff === 'object'
      ? Object.values(rawDiff)
      : [];

  const map: Record<string, SectorQuoteItem> = {};
  for (const row of rows) {
    const rawCode = typeof row?.f12 === 'string' ? row.f12.trim().toUpperCase() : '';
    if (!rawCode) continue;
    const mkt = row.f13 !== undefined && row.f13 !== null ? String(row.f13).trim() : '';
    const fullSecid = mkt ? `${mkt}.${rawCode}` : '';
    const mappedCode = (fullSecid && secidToCode?.get(fullSecid)) || rawCode;

    const name = typeof row?.f14 === 'string' && row.f14.trim() ? row.f14.trim() : mappedCode;
    const upRaw = parseOptionalNumber(row.f104);
    const downRaw = parseOptionalNumber(row.f105);
    const unixSec = parseOptionalNumber(row.f124);

    map[mappedCode] = {
      code: mappedCode,
      name,
      price: parseOptionalNumber(row.f2),
      changePct: parseOptionalNumber(row.f3),
      amountYuan: parseOptionalNumber(row.f6),
      upCount: upRaw !== null ? Math.round(upRaw) : null,
      downCount: downRaw !== null ? Math.round(downRaw) : null,
      quoteDate:
        unixSec !== null && unixSec > 0 ? getShanghaiDateStr(new Date(unixSec * 1000)) : null,
    };
  }
  return map;
}

interface SectorKlinePayload {
  data?: {
    klines?: string[];
  } | null;
}

export function parseSectorKlineChanges(json: unknown): SectorDayChange[] {
  const payload = json as SectorKlinePayload | null;
  const rows = payload?.data?.klines;
  if (!Array.isArray(rows) || rows.length === 0) return [];

  const list: SectorDayChange[] = [];
  for (const row of rows) {
    if (typeof row !== 'string') continue;
    const cols = row.split(',');
    const date = (cols[0] ?? '').trim();
    const changePct = parseOptionalNumber(cols[8]);
    if (!date || changePct === null) continue;
    list.push({ date, changePct });
  }
  return list.sort((a, b) => a.date.localeCompare(b.date));
}

interface FundRankRow {
  FCODE?: string;
  SHORTNAME?: string;
  FSRQ?: string;
  DWJZ?: string | number;
  RZDF?: string | number;
  SYL_Y?: string | number;
  SYL_1N?: string | number;
}

interface FundRankPayload {
  Datas?: FundRankRow[];
}

export function parseSectorFundRank(json: unknown): SectorFundItem[] {
  const payload = json as FundRankPayload | null;
  const rows = payload?.Datas;
  if (!Array.isArray(rows)) return [];

  const result: SectorFundItem[] = [];
  const seen = new Set<string>();
  for (const row of rows) {
    if (!row || !row.FCODE) continue;
    const code = normalizeFundCode(row.FCODE);
    if (!code || seen.has(code)) continue;
    seen.add(code);

    const name = typeof row.SHORTNAME === 'string' && row.SHORTNAME.trim() ? row.SHORTNAME.trim() : code;
    const rawDate = typeof row.FSRQ === 'string' ? row.FSRQ.trim() : '';
    const navDate = rawDate === '--' ? '' : rawDate;

    result.push({
      code,
      name,
      nav: parseOptionalNumber(row.DWJZ),
      navDate,
      dayChangePct: parseOptionalNumber(row.RZDF),
      monthChangePct: parseOptionalNumber(row.SYL_Y),
      yearChangePct: parseOptionalNumber(row.SYL_1N),
    });
  }
  return result;
}

export async function fetchAllFundSubjects(
  fetchImpl: typeof fetch = fetch
): Promise<SectorPreset[]> {
  const pageSize = 100;
  const maxPages = 3;
  const merged: SectorPreset[] = [...HOT_FUND_SECTORS];
  const seen = new Set(HOT_FUND_SECTORS.map((s) => s.code));

  for (let page = 1; page <= maxPages; page++) {
    const url =
      'https://fundmobapi.eastmoney.com/FundMNewApi/FundMNSubjectList' +
      `?plat=Android&appType=ttjj&product=EFund&Version=6.5.5&deviceid=1&pageIndex=${page}&pageSize=${pageSize}`;
    const json = await fetchJsonWithTimeout(url, 6000, fetchImpl);
    const rawRows = (json as FundSubjectPayload | null)?.Datas;
    const fetched = parseFundSubjectList(json);

    for (const item of fetched) {
      if (!seen.has(item.code)) {
        seen.add(item.code);
        merged.push(item);
      }
    }

    if (!Array.isArray(rawRows) || rawRows.length < pageSize) {
      break;
    }
  }

  return merged;
}

async function fetchEastmoneySectorChunk(
  chunk: readonly string[],
  secidToCode: ReadonlyMap<string, string>,
  fetchImpl: typeof fetch
): Promise<Record<string, SectorQuoteItem>> {
  const query =
    `fltt=2&secids=${encodeURIComponent(chunk.join(','))}` +
    '&fields=f2,f3,f6,f12,f13,f14,f104,f105,f124';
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
      return parseSectorBatchQuotes(json, secidToCode);
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error('东方财富板块行情拉取失败');
}

export async function fetchSectorQuotes(
  targets: readonly (string | SectorPreset)[],
  fetchImpl: typeof fetch = fetch
): Promise<Record<string, SectorQuoteItem>> {
  const secidToCode = new Map<string, string>();
  const tencentSymToCode = new Map<string, string>();
  const tencentSyms: string[] = [];
  const tencentSymToSecid = new Map<string, string>();
  const eastmoneyOnlySecids: string[] = [];
  const seenSecid = new Set<string>();

  for (const t of targets) {
    let code: string;
    let secid: string;
    if (typeof t === 'string') {
      code = t.trim().toUpperCase();
      if (!/^BK\d{4}$/.test(code)) continue;
      secid = `90.${code}`;
    } else {
      code = t.code.trim().toUpperCase();
      secid = (t.quoteSecid?.trim() || `90.${code}`).toUpperCase();
    }
    if (seenSecid.has(secid)) continue;
    seenSecid.add(secid);
    secidToCode.set(secid, code);

    const tencentSym = secidToTencentSymbol(secid);
    if (tencentSym) {
      tencentSyms.push(tencentSym);
      tencentSymToCode.set(tencentSym, code);
      tencentSymToSecid.set(tencentSym, secid);
    } else {
      eastmoneyOnlySecids.push(secid);
    }
  }
  if (seenSecid.size === 0) return {};

  const combined: Record<string, SectorQuoteItem> = {};
  let lastError: unknown = null;

  // 1. Primary path for index-backed sectors: Tencent qt.gtimg.cn (fast & reliable)
  const fallbackSecids: string[] = [...eastmoneyOnlySecids];
  if (tencentSyms.length > 0) {
    const tencentChunks: string[][] = [];
    for (let i = 0; i < tencentSyms.length; i += ULIST_CHUNK_SIZE) {
      tencentChunks.push(tencentSyms.slice(i, i + ULIST_CHUNK_SIZE));
    }

    const tencentPartials = await Promise.allSettled(
      tencentChunks.map(async (chunk) => {
        const url = `https://qt.gtimg.cn/q=${chunk.join(',')}`;
        const buf = await fetchBufferWithTimeout(url, 6000, fetchImpl);
        return parseTencentSectorBatchQuotes(decodeGbk(buf), tencentSymToCode);
      })
    );

    for (let i = 0; i < tencentPartials.length; i += 1) {
      const res = tencentPartials[i];
      if (res.status === 'fulfilled') {
        Object.assign(combined, res.value);
      } else {
        lastError = res.reason;
      }
      // Queue any symbols that didn't come back from Tencent for Eastmoney fallback
      for (const sym of tencentChunks[i]) {
        const code = tencentSymToCode.get(sym);
        const secid = tencentSymToSecid.get(sym);
        if (code && secid && !combined[code]) {
          fallbackSecids.push(secid);
        }
      }
    }
  }

  // 2. Eastmoney path for BK-only sectors (and any Tencent misses), with pushguest fallback + retry
  if (fallbackSecids.length > 0) {
    const chunks: string[][] = [];
    for (let i = 0; i < fallbackSecids.length; i += ULIST_CHUNK_SIZE) {
      chunks.push(fallbackSecids.slice(i, i + ULIST_CHUNK_SIZE));
    }

    const partials = await Promise.allSettled(
      chunks.map((chunk) => fetchEastmoneySectorChunk(chunk, secidToCode, fetchImpl))
    );

    for (const res of partials) {
      if (res.status === 'fulfilled') {
        Object.assign(combined, res.value);
      } else {
        lastError = res.reason;
      }
    }
  }

  if (Object.keys(combined).length === 0) {
    if (lastError instanceof Error && lastError.message) {
      throw lastError;
    }
    throw new Error('板块实时行情返回为空');
  }
  return combined;
}

export async function fetchSectorKlineHistory(
  codeOrSecid: string,
  limit = 15,
  fetchImpl: typeof fetch = fetch
): Promise<SectorDayChange[]> {
  const trimmed = codeOrSecid.trim();
  const secid = trimmed.includes('.')
    ? trimmed
    : /^BK\d{4}$/i.test(trimmed)
      ? `90.${trimmed.toUpperCase()}`
      : '';
  if (!secid) return [];
  const url =
    `https://push2his.eastmoney.com/api/qt/stock/kline/get?secid=${encodeURIComponent(secid)}` +
    '&fields1=f1,f2,f3,f4,f5,f6&fields2=f51,f52,f53,f54,f55,f56,f57,f58,f59' +
    `&klt=101&fqt=1&end=20500101&lmt=${limit}`;

  let lastErr: unknown;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    if (attempt > 0) {
      await delayMs(200);
    }
    try {
      const json = await fetchJsonWithTimeout(url, 6000, fetchImpl);
      return parseSectorKlineChanges(json);
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error('板块日K拉取失败');
}

export async function fetchSectorFunds(
  code: string,
  name: string,
  sortBy: SectorFundSortBy = 'RZDF',
  pageSize = 30,
  fetchImpl: typeof fetch = fetch
): Promise<SectorFundItem[]> {
  const normalized = code.trim().toUpperCase();
  const rankUrl =
    'https://fundmobapi.eastmoney.com/FundMNewApi/FundMNRank' +
    `?FundType=0&SortColumn=${encodeURIComponent(sortBy)}&Sort=desc` +
    `&pageIndex=1&pageSize=${pageSize}` +
    '&plat=Android&appType=ttjj&product=EFund&Version=6.5.5&deviceid=1' +
    `&TOPICAL=${encodeURIComponent(normalized)}`;

  try {
    const json = await fetchJsonWithTimeout(rankUrl, 6000, fetchImpl);
    const parsed = parseSectorFundRank(json);
    if (parsed.length > 0) {
      return parsed;
    }
  } catch {
    // Fall back to keyword search + batch NAV below
  }

  const keyword = name.replace(/(概念|主题|行业|板块|Ⅰ|Ⅱ|Ⅲ)+$/g, '').trim() || name.trim();
  if (!keyword) return [];

  const searchRes = await searchFundsWithFallback(keyword, fetchImpl);
  if (searchRes.items.length === 0) return [];

  const codes = searchRes.items.slice(0, pageSize).map((item) => item.code);
  const navList = await fetchFundBatchNav(codes, fetchImpl).catch(() => []);
  const navByCode = new Map(navList.map((n) => [n.code, n]));

  const cleanDate = (d: string | undefined): string => {
    const t = (d ?? '').trim();
    return t === '--' || t === '-' ? '' : t;
  };

  const fallbackItems: SectorFundItem[] = searchRes.items.slice(0, pageSize).map((item) => {
    const navInfo = navByCode.get(item.code);
    return {
      code: item.code,
      name: navInfo?.name || item.name,
      nav: navInfo?.nav ?? item.latestNav,
      navDate: cleanDate(navInfo?.navDate) || cleanDate(item.navDate),
      dayChangePct: navInfo?.navChangePct ?? null,
      monthChangePct: null,
      yearChangePct: null,
    };
  });

  if (sortBy === 'RZDF') {
    fallbackItems.sort((a, b) => {
      const aValid = a.dayChangePct !== null && Number.isFinite(a.dayChangePct);
      const bValid = b.dayChangePct !== null && Number.isFinite(b.dayChangePct);
      if (!aValid && !bValid) return 0;
      if (!aValid) return 1;
      if (!bValid) return -1;
      return b.dayChangePct! - a.dayChangePct!;
    });
  }

  return fallbackItems;
}
