import type {
  BoardConstituentSort,
  BoardConstituentStock,
  BoardConstituentsPage,
  StockBoardItem,
  StockSymbol,
} from '../types/market';
import { holdingToStockSymbol } from '../lib/fundEstimate';
import {
  fetchJsonWithTimeout,
  parseOptionalNumber,
  toEastmoneySecid,
} from './shared';
import {
  fetchTencentBoardConstituents,
  resolveTencentBoardCode,
} from './tencentBoards';

const NOISE_BOARD_EXACT = new Set([
  '融资融券',
  '转融券标的',
  '机构重仓',
  '基金重仓',
  '社保重仓',
  'QFII重仓',
  '证金持股',
  '汇金持股',
  '养老金',
  '沪股通',
  '深股通',
  '北交所概念',
  '富时罗素',
  '标准普尔',
  'MSCI中国',
  '中证500',
  '深成500',
  '深证100R',
  '创业板综',
  '昨日涨停',
  '昨日连板',
  '昨日触板',
  '昨日涨停_含一字',
  '昨日连板_含一字',
  '百元股',
  '高价股',
  '低价股',
  '超跌股',
  '破净股',
  '亏损股',
  '微利股',
  '绩优股',
  '连续亏损',
  '扭亏为盈',
  '预盈预增',
  '预亏预减',
  '业绩预增',
  '业绩暴增',
  '高送转',
  '已高送转',
  '送转预期',
  '分红转增',
  '破发次新',
  '增持回购',
  '股权激励',
  '股权转让',
  '次新股',
  '注册制次新股',
  'AB股',
  'AH股',
  '成渝特区',
  '参股新三板',
  '内贸流通',
]);

export function isNoiseBoardName(name: string, regionName?: string | null): boolean {
  const trimmed = name.trim();
  if (!trimmed) return true;
  if (regionName && trimmed === regionName.trim()) return true;
  if (NOISE_BOARD_EXACT.has(trimmed)) return true;
  if (trimmed.endsWith('_') || trimmed.endsWith('板块') || trimmed.endsWith('成份')) return true;
  if (trimmed.startsWith('昨日')) return true;
  if (
    /^(HS300|上证\d+|中证\d+|深证\d+|深成\d+|创业板(?:综|指|\d*)$|科创\d+|国证\d+|北证\d+|央视\d+|MSCI)/i.test(
      trimmed
    )
  ) {
    return true;
  }
  if (/^(大盘|中盘|小盘|微盘|超大盘)(股|成长|价值|蓝筹)?$/.test(trimmed)) return true;
  if (/^(基金|机构|北向|社保|QFII|险资|外资|游资|主力)(重仓|增仓|减仓|新进|持股|青睐)$/i.test(trimmed)) {
    return true;
  }
  if (/^(央企|国企|央国企|地方国资)改革$/.test(trimmed)) return true;
  if (/^参股(银行|券商|保险|期货|新三板|金融|基金|信托|创投)$/.test(trimmed)) return true;
  return false;
}

export function canonicalBoardBaseName(name: string): string {
  const withoutRoman = name.trim().replace(/[ⅠⅡⅢⅣ]+$/, '').trim();
  const withoutSuffix = withoutRoman.replace(/(?:概念|行业)+$/, '').trim();
  return withoutSuffix.length >= 2 ? withoutSuffix : withoutRoman;
}

function shouldPreferBoard(candidate: StockBoardItem, existing: StockBoardItem): boolean {
  if (candidate.isIndustry !== existing.isIndustry) {
    return candidate.isIndustry;
  }
  const candAbs = Math.abs(candidate.changePct);
  const existAbs = Math.abs(existing.changePct);
  if (candAbs !== existAbs) {
    return candAbs > existAbs;
  }
  return candidate.name.length < existing.name.length;
}

interface StockGetBoardPayload {
  data?: {
    f127?: string;
    f128?: string;
  } | null;
}

export function parseStockBoardInfo(json: unknown): {
  industryName: string | null;
  regionName: string | null;
} {
  const payload = json as StockGetBoardPayload | null;
  const rawIndustry = typeof payload?.data?.f127 === 'string' ? payload.data.f127.trim() : '';
  const rawRegion = typeof payload?.data?.f128 === 'string' ? payload.data.f128.trim() : '';
  return {
    industryName: rawIndustry && rawIndustry !== '-' && rawIndustry !== '--' ? rawIndustry : null,
    regionName: rawRegion && rawRegion !== '-' && rawRegion !== '--' ? rawRegion : null,
  };
}

interface SlistRow {
  f3?: number | string;
  f12?: string;
  f14?: string;
}

interface SlistPayload {
  data?: {
    diff?: SlistRow[] | Record<string, SlistRow>;
  } | null;
}

export function parseStockIndustryFromSlist(json: unknown): {
  industryCode: string | null;
  industryName: string | null;
} {
  const payload = json as SlistPayload | null;
  const rawDiff = payload?.data?.diff;
  const rows: SlistRow[] = Array.isArray(rawDiff)
    ? rawDiff
    : rawDiff && typeof rawDiff === 'object'
      ? Object.values(rawDiff)
      : [];

  for (const row of rows) {
    const code = typeof row?.f12 === 'string' ? row.f12.trim().toUpperCase() : '';
    const name = typeof row?.f14 === 'string' ? row.f14.trim() : '';
    if (code.startsWith('BK') && name) {
      return { industryCode: code, industryName: name };
    }
  }
  return { industryCode: null, industryName: null };
}

export function parseStockBoardsList(
  json: unknown,
  meta?: { industryCode?: string | null; industryName?: string | null; regionName?: string | null }
): StockBoardItem[] {
  const payload = json as SlistPayload | null;
  const rawDiff = payload?.data?.diff;
  const rows: SlistRow[] = Array.isArray(rawDiff)
    ? rawDiff
    : rawDiff && typeof rawDiff === 'object'
      ? Object.values(rawDiff)
      : [];

  const industryCode = meta?.industryCode?.trim().toUpperCase() || null;
  const industryName = meta?.industryName?.trim() || null;
  const regionName = meta?.regionName?.trim() || null;

  const items: StockBoardItem[] = [];
  const seenCodes = new Set<string>();
  const baseNameIndex = new Map<string, number>();

  for (const row of rows) {
    const code = typeof row?.f12 === 'string' ? row.f12.trim() : '';
    const name = typeof row?.f14 === 'string' ? row.f14.trim() : '';
    const changePct = parseOptionalNumber(row?.f3);
    if (!code || !name || changePct === null) continue;
    if (seenCodes.has(code)) continue;

    const isIndustry = Boolean(
      (industryCode && code.toUpperCase() === industryCode) ||
        (industryName && name === industryName)
    );
    if (!isIndustry && isNoiseBoardName(name, regionName)) continue;

    const baseName = canonicalBoardBaseName(name);
    const candidate: StockBoardItem = { code, name, changePct, isIndustry };
    const existingIdx = baseNameIndex.get(baseName);
    if (existingIdx !== undefined) {
      if (shouldPreferBoard(candidate, items[existingIdx])) {
        items[existingIdx] = candidate;
        seenCodes.add(code);
      }
      continue;
    }

    seenCodes.add(code);
    baseNameIndex.set(baseName, items.length);
    items.push(candidate);
  }

  return items;
}

export function selectInlinePreviewBoards(
  rankedBoards: StockBoardItem[],
  activeBoard: StockBoardItem | null,
  maxCount = 2
): StockBoardItem[] {
  const limit = Math.max(1, Math.floor(maxCount));
  if (rankedBoards.length <= limit) return [...rankedBoards];
  const head = rankedBoards.slice(0, limit);
  if (!activeBoard) return head;
  if (head.some((b) => b.code === activeBoard.code)) return head;
  const freshActive = rankedBoards.find((b) => b.code === activeBoard.code) ?? activeBoard;
  if (limit === 1) return [freshActive];
  return [...head.slice(0, limit - 1), freshActive];
}

export function rankStockBoards(
  boards: StockBoardItem[],
  stockChangePct: number | null
): StockBoardItem[] {
  if (boards.length <= 1) return [...boards];
  const industryBoards = boards.filter((b) => b.isIndustry);
  const conceptBoards = boards.filter((b) => !b.isIndustry);

  conceptBoards.sort((a, b) => {
    if (stockChangePct !== null && Number.isFinite(stockChangePct) && stockChangePct > 0) {
      const aPos = a.changePct > 0 ? 1 : 0;
      const bPos = b.changePct > 0 ? 1 : 0;
      if (aPos !== bPos) return bPos - aPos;
      return b.changePct - a.changePct;
    }
    if (stockChangePct !== null && Number.isFinite(stockChangePct) && stockChangePct < 0) {
      const aNeg = a.changePct < 0 ? 1 : 0;
      const bNeg = b.changePct < 0 ? 1 : 0;
      if (aNeg !== bNeg) return bNeg - aNeg;
      return a.changePct - b.changePct;
    }
    return Math.abs(b.changePct) - Math.abs(a.changePct);
  });

  return [...industryBoards, ...conceptBoards];
}

export async function fetchStockBoards(
  symbol: StockSymbol,
  fetchImpl: typeof fetch = fetch
): Promise<StockBoardItem[]> {
  const secid = toEastmoneySecid(symbol);
  if (!secid) return [];

  const industrySlistUrl =
    `https://push2.eastmoney.com/api/qt/slist/get?fltt=2&invt=2&fields=f2,f3,f12,f14&secid=${encodeURIComponent(secid)}&spt=1&pi=0&po=1&np=1&pz=10`;
  const slistUrl =
    `https://push2.eastmoney.com/api/qt/slist/get?fltt=2&invt=2&fields=f2,f3,f12,f14&secid=${encodeURIComponent(secid)}&spt=3&pi=0&po=1&np=1&pz=50`;

  const [meta, slistJson] = await Promise.all([
    fetchJsonWithTimeout(industrySlistUrl, 5000, fetchImpl)
      .then((json) => parseStockIndustryFromSlist(json))
      .catch(() => ({ industryCode: null, industryName: null })),
    fetchJsonWithTimeout(slistUrl, 5000, fetchImpl),
  ]);

  return parseStockBoardsList(slistJson, meta);
}

export function toBoardSecid(boardCode: string): string {
  const trimmed = boardCode.trim().toUpperCase();
  if (trimmed.includes('.')) return trimmed;
  return `90.${trimmed}`;
}

interface ClistConstituentRow {
  f2?: unknown;
  f3?: unknown;
  f4?: unknown;
  f6?: unknown;
  f8?: unknown;
  f12?: unknown;
  f13?: unknown;
  f14?: unknown;
}

interface ClistConstituentsPayload {
  data?: {
    total?: unknown;
    diff?: ClistConstituentRow[] | Record<string, ClistConstituentRow>;
  } | null;
}

export function parseBoardConstituents(json: unknown): BoardConstituentsPage {
  const payload = json as ClistConstituentsPayload | null;
  const rawDiff = payload?.data?.diff;
  const rows: ClistConstituentRow[] = Array.isArray(rawDiff)
    ? rawDiff
    : rawDiff && typeof rawDiff === 'object'
      ? Object.values(rawDiff)
      : [];

  const items: BoardConstituentStock[] = [];
  const seen = new Set<string>();

  for (const row of rows) {
    const code = typeof row?.f12 === 'string' ? row.f12.trim() : '';
    const marketCode = row?.f13 !== undefined && row?.f13 !== null ? String(row.f13).trim() : '';
    if (!code || !marketCode) continue;

    const symbol = holdingToStockSymbol(code, marketCode);
    if (!symbol || seen.has(symbol)) continue;
    seen.add(symbol);

    const name = typeof row?.f14 === 'string' && row.f14.trim() ? row.f14.trim() : code;
    const rawPrice = parseOptionalNumber(row?.f2);

    items.push({
      symbol,
      code,
      name,
      price: rawPrice !== null && rawPrice > 0 ? rawPrice : null,
      changePct: parseOptionalNumber(row?.f3),
      change: parseOptionalNumber(row?.f4),
      amountYuan: parseOptionalNumber(row?.f6),
      turnoverRate: parseOptionalNumber(row?.f8),
    });
  }

  const rawTotal = parseOptionalNumber(payload?.data?.total);
  const total =
    rawTotal !== null && rawTotal >= items.length ? Math.round(rawTotal) : items.length;

  return { total, items, rawCount: rows.length };
}

function delayMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function fetchBoardConstituents(
  boardCode: string,
  options?: {
    page?: number;
    pageSize?: number;
    sort?: BoardConstituentSort;
    boardName?: string;
    isIndustry?: boolean;
  },
  fetchImpl: typeof fetch = fetch
): Promise<BoardConstituentsPage> {
  const code = boardCode.trim().toUpperCase().replace(/^90\./, '');
  if (!code) return { total: 0, items: [] };

  const page = Math.max(1, Math.floor(options?.page ?? 1));
  const pageSize = Math.min(100, Math.max(1, Math.floor(options?.pageSize ?? 30)));
  const sort: BoardConstituentSort = options?.sort ?? 'change_desc';

  if (options?.boardName) {
    try {
      const tencentCode = await resolveTencentBoardCode(
        options.boardName,
        options.isIndustry,
        fetchImpl
      );
      if (tencentCode) {
        const tencentPage = await fetchTencentBoardConstituents(
          tencentCode,
          { page, pageSize, sort },
          fetchImpl
        );
        if (tencentPage.items.length > 0 || tencentPage.total > 0) {
          return tencentPage;
        }
      }
    } catch {
      // Fall through to Eastmoney endpoints
    }
  }

  const fid = sort === 'amount_desc' ? 'f6' : 'f3';
  const po = sort === 'change_asc' ? 0 : 1;
  const query =
    `pn=${page}&pz=${pageSize}&po=${po}` +
    `&np=1&fltt=2&invt=2&fid=${fid}&fs=${encodeURIComponent(`b:${code}+f:!50`)}` +
    '&fields=f2,f3,f4,f6,f8,f12,f13,f14';

  const candidates = [
    `https://pushguest.eastmoney.com/api/qt/clist/get?timil=1&${query}`,
    `https://push2.eastmoney.com/api/qt/clist/get?${query}`,
    `https://pushguest.eastmoney.com/api/qt/clist/get?timil=1&${query}`,
  ];

  let lastErr: unknown;
  for (let i = 0; i < candidates.length; i += 1) {
    if (i === 2) {
      await delayMs(200);
    }
    try {
      const json = await fetchJsonWithTimeout(candidates[i], 6000, fetchImpl);
      return parseBoardConstituents(json);
    } catch (err) {
      lastErr = err;
    }
  }

  throw lastErr instanceof Error ? lastErr : new Error('板块成分股加载失败');
}
