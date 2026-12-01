import type {
  BoardConstituentSort,
  BoardConstituentStock,
  BoardConstituentsPage,
  DailyKlineSeries,
  IntradaySeries,
  KlinePeriod,
} from '../types/market';
import {
  fetchBufferWithTimeout,
  fetchJsonWithTimeout,
  parseOptionalNumber,
} from './shared';
import { parseTencentIntraday, parseTencentKline } from './tencent';

const TENCENT_RANK_URL = 'https://proxy.finance.qq.com/cgi/cgi-bin/rank/pt/getRank';
const TENCENT_BOARD_STOCKS_URL =
  'https://proxy.finance.qq.com/cgi/cgi-bin/rank/hs/getBoardRankList';
const RANK_PAGE_SIZE = 200;
const MAX_GN_PAGES = 6;
const CATALOG_TTL_MS = 6 * 3600 * 1000;

interface TencentRankBoardRow {
  code?: unknown;
  name?: unknown;
}

interface TencentRankPayload {
  code?: number;
  data?: {
    total?: unknown;
    rank_list?: TencentRankBoardRow[];
  } | null;
}

interface TencentBoardCatalog {
  fetchedAt: number;
  industryExact: Map<string, string>;
  industryBase: Map<string, string>;
  conceptExact: Map<string, string>;
  conceptBase: Map<string, string>;
}

let cachedCatalog: TencentBoardCatalog | null = null;
let inflightCatalog: Promise<TencentBoardCatalog | null> | null = null;

export function resetTencentBoardCatalogCacheForTest(): void {
  cachedCatalog = null;
  inflightCatalog = null;
}

function normalizeBoardMatchKey(name: string): string {
  return name
    .trim()
    .replace(/[（(][^）)]*[）)]/g, '')
    .replace(/\s+/g, '')
    .toLowerCase();
}

function canonicalTencentBaseKey(name: string): string {
  const norm = normalizeBoardMatchKey(name).replace(/[ⅠⅡⅢⅣ]+$/g, '');
  const stripped = norm.replace(/(?:概念|行业|板块)+$/g, '');
  return stripped.length >= 2 ? stripped : norm;
}

async function fetchRankBoardType(
  boardType: 'hy' | 'hy2' | 'gn',
  fetchImpl: typeof fetch
): Promise<Array<{ code: string; name: string }>> {
  const results: Array<{ code: string; name: string }> = [];
  const maxPages = boardType === 'gn' ? MAX_GN_PAGES : 2;

  for (let page = 0; page < maxPages; page += 1) {
    const offset = page * RANK_PAGE_SIZE;
    const url =
      `${TENCENT_RANK_URL}?board_type=${boardType}` +
      `&sort_type=priceRatio&direct=down&offset=${offset}&count=${RANK_PAGE_SIZE}`;
    const json = (await fetchJsonWithTimeout(url, 6000, fetchImpl)) as TencentRankPayload | null;
    const list = json?.data?.rank_list;
    if (!Array.isArray(list) || list.length === 0) break;

    for (const row of list) {
      const code = typeof row?.code === 'string' ? row.code.trim() : '';
      const name = typeof row?.name === 'string' ? row.name.trim() : '';
      if (code && name) {
        results.push({ code, name });
      }
    }

    const total = parseOptionalNumber(json?.data?.total);
    if (list.length < RANK_PAGE_SIZE || (total !== null && offset + list.length >= total)) {
      break;
    }
  }

  return results;
}

function buildCatalog(
  industryRows: ReadonlyArray<{ code: string; name: string }>,
  conceptRows: ReadonlyArray<{ code: string; name: string }>
): TencentBoardCatalog {
  const industryExact = new Map<string, string>();
  const industryBase = new Map<string, string>();
  const conceptExact = new Map<string, string>();
  const conceptBase = new Map<string, string>();

  for (const row of industryRows) {
    const exact = normalizeBoardMatchKey(row.name);
    const base = canonicalTencentBaseKey(row.name);
    if (exact && !industryExact.has(exact)) industryExact.set(exact, row.code);
    if (base && !industryBase.has(base)) industryBase.set(base, row.code);
  }

  for (const row of conceptRows) {
    const exact = normalizeBoardMatchKey(row.name);
    const base = canonicalTencentBaseKey(row.name);
    if (exact && !conceptExact.has(exact)) conceptExact.set(exact, row.code);
    if (base && !conceptBase.has(base)) conceptBase.set(base, row.code);
  }

  return {
    fetchedAt: Date.now(),
    industryExact,
    industryBase,
    conceptExact,
    conceptBase,
  };
}

export function matchBoardCodeFromCatalog(
  catalog: TencentBoardCatalog,
  boardName: string,
  isIndustry?: boolean
): string | null {
  const exact = normalizeBoardMatchKey(boardName);
  const base = canonicalTencentBaseKey(boardName);
  if (!exact) return null;

  const primaryExact = isIndustry ? catalog.industryExact : catalog.conceptExact;
  const secondaryExact = isIndustry ? catalog.conceptExact : catalog.industryExact;
  const primaryBase = isIndustry ? catalog.industryBase : catalog.conceptBase;
  const secondaryBase = isIndustry ? catalog.conceptBase : catalog.industryBase;

  return (
    primaryExact.get(exact) ??
    secondaryExact.get(exact) ??
    primaryBase.get(base) ??
    secondaryBase.get(base) ??
    null
  );
}

async function getTencentBoardCatalog(
  fetchImpl: typeof fetch
): Promise<TencentBoardCatalog | null> {
  if (cachedCatalog && Date.now() - cachedCatalog.fetchedAt < CATALOG_TTL_MS) {
    return cachedCatalog;
  }
  if (inflightCatalog) {
    return inflightCatalog;
  }

  inflightCatalog = (async () => {
    try {
      const [hy2, hy1, gn] = await Promise.all([
        fetchRankBoardType('hy2', fetchImpl).catch(() => []),
        fetchRankBoardType('hy', fetchImpl).catch(() => []),
        fetchRankBoardType('gn', fetchImpl).catch(() => []),
      ]);
      if (hy2.length === 0 && hy1.length === 0 && gn.length === 0) {
        return null;
      }
      // Prefer hy2 (more specific, e.g. 通信服务/一般零售) before hy1 (通信/商贸零售)
      const catalog = buildCatalog([...hy2, ...hy1], gn);
      cachedCatalog = catalog;
      return catalog;
    } catch {
      return null;
    } finally {
      inflightCatalog = null;
    }
  })();

  return inflightCatalog;
}

export async function resolveTencentBoardCode(
  boardName: string,
  isIndustry?: boolean,
  fetchImpl: typeof fetch = fetch
): Promise<string | null> {
  const trimmed = boardName.trim();
  if (!trimmed) return null;
  const catalog = await getTencentBoardCatalog(fetchImpl);
  if (!catalog) return null;
  return matchBoardCodeFromCatalog(catalog, trimmed, isIndustry);
}

interface TencentBoardConstituentRow {
  code?: unknown;
  name?: unknown;
  zxj?: unknown;
  zdf?: unknown;
  zd?: unknown;
  turnover?: unknown;
  hsl?: unknown;
}

interface TencentBoardConstituentsPayload {
  code?: number;
  data?: {
    total?: unknown;
    rank_list?: TencentBoardConstituentRow[];
  } | null;
}

export function parseTencentBoardConstituents(json: unknown): BoardConstituentsPage {
  const payload = json as TencentBoardConstituentsPayload | null;
  const rows = Array.isArray(payload?.data?.rank_list) ? payload.data.rank_list : [];

  const items: BoardConstituentStock[] = [];
  const seen = new Set<string>();

  for (const row of rows) {
    const rawCode = typeof row?.code === 'string' ? row.code.trim().toLowerCase() : '';
    if (!/^(sh|sz|bj)\d{6}$/.test(rawCode) || seen.has(rawCode)) continue;
    seen.add(rawCode);

    const code = rawCode.slice(2);
    const name = typeof row?.name === 'string' && row.name.trim() ? row.name.trim() : code;
    const rawPrice = parseOptionalNumber(row?.zxj);
    const turnoverWan = parseOptionalNumber(row?.turnover);

    items.push({
      symbol: rawCode,
      code,
      name,
      price: rawPrice !== null && rawPrice > 0 ? rawPrice : null,
      changePct: parseOptionalNumber(row?.zdf),
      change: parseOptionalNumber(row?.zd),
      amountYuan: turnoverWan !== null ? turnoverWan * 10_000 : null,
      turnoverRate: parseOptionalNumber(row?.hsl),
    });
  }

  const rawTotal = parseOptionalNumber(payload?.data?.total);
  const total =
    rawTotal !== null && rawTotal >= items.length ? Math.round(rawTotal) : items.length;

  return { total, items, rawCount: rows.length };
}

export async function fetchTencentBoardConstituents(
  tencentBoardCode: string,
  options?: {
    page?: number;
    pageSize?: number;
    sort?: BoardConstituentSort;
  },
  fetchImpl: typeof fetch = fetch
): Promise<BoardConstituentsPage> {
  const code = tencentBoardCode.trim();
  if (!code) return { total: 0, items: [] };

  const page = Math.max(1, Math.floor(options?.page ?? 1));
  const pageSize = Math.min(100, Math.max(1, Math.floor(options?.pageSize ?? 30)));
  const sort: BoardConstituentSort = options?.sort ?? 'change_desc';

  const sortType = sort === 'amount_desc' ? 'turnover' : 'priceRatio';
  const direct = sort === 'change_asc' ? 'up' : 'down';
  const offset = (page - 1) * pageSize;

  const url =
    `${TENCENT_BOARD_STOCKS_URL}?_appver=11.17.0` +
    `&board_code=${encodeURIComponent(code)}` +
    `&sort_type=${sortType}&direct=${direct}&offset=${offset}&count=${pageSize}`;

  const json = await fetchJsonWithTimeout(url, 6000, fetchImpl);
  return parseTencentBoardConstituents(json);
}

export async function fetchTencentBoardIntraday(
  tencentBoardCode: string,
  fetchImpl: typeof fetch = fetch
): Promise<IntradaySeries> {
  const code = tencentBoardCode.trim();
  const url = `https://web.ifzq.gtimg.cn/appstock/app/minute/query?code=${encodeURIComponent(code)}`;
  const json = await fetchJsonWithTimeout(url, 6000, fetchImpl);
  return parseTencentIntraday(json, code, Date.now());
}

export async function fetchTencentBoardKline(
  tencentBoardCode: string,
  period: KlinePeriod = 'day',
  count = 250,
  fetchImpl: typeof fetch = fetch
): Promise<DailyKlineSeries> {
  const code = tencentBoardCode.trim();
  const url = `https://web.ifzq.gtimg.cn/appstock/app/fqkline/get?param=${encodeURIComponent(code)},${period},,,${count},qfq`;
  const json = await fetchJsonWithTimeout(url, 6000, fetchImpl);
  return parseTencentKline(json, code, period, Date.now());
}

export async function fetchTencentBoardQuote(
  tencentBoardCode: string,
  fetchImpl: typeof fetch = fetch
): Promise<{ price: number | null; changePct: number | null; name: string | null }> {
  const code = tencentBoardCode.trim();
  const url = `https://qt.gtimg.cn/q=${encodeURIComponent(code)}`;
  const buf = await fetchBufferWithTimeout(url, 5000, fetchImpl);
  const text = new TextDecoder('gbk').decode(buf);
  const match = text.match(/="([^"]*)"/);
  if (!match) {
    return { price: null, changePct: null, name: null };
  }
  const fields = match[1].split('~');
  const price = parseOptionalNumber(fields[3]);
  const changePct = parseOptionalNumber(fields[32]);
  const name = fields[1]?.trim() || null;
  return { price, changePct, name };
}
