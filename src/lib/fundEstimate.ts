import type {
  FundCode,
  FundEstimateResult,
  FundHoldingEstimateRow,
  FundHoldingItem,
  FundHoldingsMeta,
  FundNavInfo,
  FundSectorShare,
  FundSortMode,
  HoldingLiveQuote,
  StockSymbol,
} from '../types/market';

const FUND_CODE_RE = /^\d{6}$/;
const US_MARKET_CODES = new Set(['105', '106', '107']);
const HK_MARKET_CODES = new Set(['116', '128']);
const DEFAULT_ETF_FEEDER_RATIO = 95;

export function normalizeFundCode(raw: string): FundCode | null {
  const trimmed = raw.trim();
  return FUND_CODE_RE.test(trimmed) ? trimmed : null;
}

export function resolveHoldingMarketCode(newTexch?: string, texch?: string): string {
  const nt = (newTexch ?? '').trim();
  if (nt) return nt;
  const t = (texch ?? '').trim();
  if (t === '1') return '1';
  if (t === '2') return '0';
  if (t === '5') return '116';
  if (t === '7') return '105';
  return '0';
}

export function toHoldingSecid(code: string, marketCode: string): string {
  return `${marketCode.trim()}.${code.trim()}`;
}

export function toEtfSecid(etfCode: string): string {
  const trimmed = etfCode.trim();
  const prefix = trimmed.startsWith('5') || trimmed.startsWith('6') ? '1' : '0';
  return `${prefix}.${trimmed}`;
}

export function holdingToStockSymbol(code: string, marketCode: string): StockSymbol | null {
  const trimmed = code.trim();
  const mkt = marketCode.trim();
  if (mkt === '1' && /^\d{6}$/.test(trimmed)) {
    return `sh${trimmed}`;
  }
  if (mkt === '0' && /^\d{6}$/.test(trimmed)) {
    if (trimmed.startsWith('4') || trimmed.startsWith('8') || trimmed.startsWith('9')) {
      return `bj${trimmed}`;
    }
    return `sz${trimmed}`;
  }
  return null;
}

export function etfCodeToStockSymbol(etfCode: string): StockSymbol {
  const trimmed = etfCode.trim();
  const prefix = trimmed.startsWith('5') || trimmed.startsWith('6') ? 'sh' : 'sz';
  return `${prefix}${trimmed}`;
}

export function getMarketTag(marketCode: string): '' | '港' | '美' {
  const mkt = marketCode.trim();
  if (HK_MARKET_CODES.has(mkt)) return '港';
  if (US_MARKET_CODES.has(mkt)) return '美';
  return '';
}

const DATE_FMT_BY_TZ: Record<string, Intl.DateTimeFormat> = {
  'Asia/Shanghai': new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }),
  'America/New_York': new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/New_York',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }),
};

function formatDateInTimeZone(date: Date, timeZone: string): string {
  let fmt = DATE_FMT_BY_TZ[timeZone];
  if (!fmt) {
    fmt = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    DATE_FMT_BY_TZ[timeZone] = fmt;
  }
  const parts = fmt.formatToParts(date);
  const y = parts.find((p) => p.type === 'year')?.value ?? '1970';
  const m = parts.find((p) => p.type === 'month')?.value ?? '01';
  const d = parts.find((p) => p.type === 'day')?.value ?? '01';
  return `${y}-${m}-${d}`;
}

export function formatQuoteDateFromUnix(
  unixSec: number | null | undefined,
  marketCode: string
): string | null {
  if (typeof unixSec !== 'number' || !Number.isFinite(unixSec) || unixSec <= 0) {
    return null;
  }
  const date = new Date(unixSec * 1000);
  if (Number.isNaN(date.getTime())) return null;
  const tz = US_MARKET_CODES.has(marketCode.trim()) ? 'America/New_York' : 'Asia/Shanghai';
  return formatDateInTimeZone(date, tz);
}

function isQuoteNewerThanNav(quoteDate: string | null, navDate: string): boolean {
  if (!quoteDate) return false;
  if (!navDate) return true;
  return quoteDate > navDate;
}

function clampPct(value: number): number {
  return Math.max(0, Math.min(100, value));
}

function resolveDisplayExposure(meta?: FundHoldingsMeta): number | null {
  if (!meta) return null;
  if (meta.etfCode) {
    if (meta.fundRatioPct !== null && Number.isFinite(meta.fundRatioPct) && meta.fundRatioPct > 0) {
      return clampPct(meta.fundRatioPct);
    }
    if (meta.stockRatioPct !== null && Number.isFinite(meta.stockRatioPct) && meta.stockRatioPct > 0) {
      return clampPct(meta.stockRatioPct);
    }
    return null;
  }
  if (meta.stockRatioPct !== null && Number.isFinite(meta.stockRatioPct) && meta.stockRatioPct >= 0) {
    return clampPct(meta.stockRatioPct);
  }
  if (meta.fundRatioPct !== null && Number.isFinite(meta.fundRatioPct) && meta.fundRatioPct > 0) {
    return clampPct(meta.fundRatioPct);
  }
  return null;
}

export function computeFundEstimate(params: {
  code: FundCode;
  navInfo?: FundNavInfo;
  meta?: FundHoldingsMeta;
  holdingQuotes: Record<string, HoldingLiveQuote>;
  todayDateStr: string;
}): FundEstimateResult {
  const { code, navInfo, meta, holdingQuotes, todayDateStr } = params;
  const officialNav = navInfo && Number.isFinite(navInfo.nav) && navInfo.nav > 0 ? navInfo.nav : null;
  const officialChangePct =
    navInfo && navInfo.navChangePct !== null && Number.isFinite(navInfo.navChangePct)
      ? navInfo.navChangePct
      : null;
  const officialNavDate = navInfo?.navDate ?? '';

  const etfQuote = meta?.etfSecid ? holdingQuotes[meta.etfSecid] : undefined;
  const etfLivePrice =
    etfQuote && Number.isFinite(etfQuote.price) && etfQuote.price > 0 ? etfQuote.price : null;
  const etfLiveChangePct =
    etfQuote && Number.isFinite(etfQuote.changePct) ? etfQuote.changePct : null;
  const etfIsNewer = Boolean(
    etfQuote &&
      etfLiveChangePct !== null &&
      isQuoteNewerThanNav(etfQuote.quoteDate, officialNavDate)
  );

  const holdings = meta?.holdings ?? [];
  let matchedWeight = 0;
  let weightedSum = 0;

  const holdingRows: FundHoldingEstimateRow[] = holdings.map((item) => {
    const q = holdingQuotes[item.secid];
    const livePrice = q && Number.isFinite(q.price) && q.price > 0 ? q.price : null;
    const liveChangePct = q && Number.isFinite(q.changePct) ? q.changePct : null;
    const quoteDate = q?.quoteDate ?? null;
    const newer = liveChangePct !== null && isQuoteNewerThanNav(quoteDate, officialNavDate);
    const usedInEstimate = newer && item.weightPct > 0;

    if (usedInEstimate && liveChangePct !== null) {
      matchedWeight += item.weightPct;
      weightedSum += item.weightPct * liveChangePct;
    }

    return {
      ...item,
      livePrice,
      liveChangePct,
      quoteDate,
      contributionPct:
        liveChangePct !== null && item.weightPct > 0
          ? (item.weightPct / 100) * liveChangePct
          : null,
      usedInEstimate,
    };
  });

  const hasConfiguredHoldingsOrEtf = Boolean(meta?.etfCode) || holdings.length > 0;
  const hasAnyNewerQuote = etfIsNewer || matchedWeight > 0;
  const isOfficialToday = Boolean(officialNavDate && officialNavDate >= todayDateStr);

  // 1. Official NAV already updated for today, or configured fund has no quote newer than navDate
  if (navInfo && (isOfficialToday || (hasConfiguredHoldingsOrEtf && !hasAnyNewerQuote))) {
    if (officialChangePct !== null) {
      return {
        code,
        status: 'confirmed',
        source: 'official',
        displayNav: officialNav,
        displayChangePct: officialChangePct,
        estNav: null,
        estChangePct: null,
        officialNav,
        officialChangePct,
        officialNavDate,
        exposurePct: resolveDisplayExposure(meta),
        matchedWeightPct: matchedWeight,
        holdingRows,
        etfLivePrice,
        etfLiveChangePct,
      };
    }
  }

  // 2. ETF feeder fund real-time estimation
  if (meta?.etfCode && etfIsNewer && etfLiveChangePct !== null) {
    const effectiveRatio =
      meta.fundRatioPct !== null && Number.isFinite(meta.fundRatioPct) && meta.fundRatioPct > 0
        ? clampPct(meta.fundRatioPct)
        : DEFAULT_ETF_FEEDER_RATIO;
    const estChangePct = etfLiveChangePct * (effectiveRatio / 100);
    const estNav = officialNav !== null ? officialNav * (1 + estChangePct / 100) : null;
    return {
      code,
      status: 'estimated',
      source: 'etf',
      displayNav: estNav ?? officialNav,
      displayChangePct: estChangePct,
      estNav,
      estChangePct,
      officialNav,
      officialChangePct,
      officialNavDate,
      exposurePct: effectiveRatio,
      matchedWeightPct: effectiveRatio,
      holdingRows,
      etfLivePrice,
      etfLiveChangePct,
    };
  }

  // 3. Top-10 stock holdings weighted estimation
  if (matchedWeight > 0) {
    const top10AvgPct = weightedSum / matchedWeight;
    const stockRatio =
      meta?.stockRatioPct !== null &&
      meta?.stockRatioPct !== undefined &&
      Number.isFinite(meta.stockRatioPct) &&
      meta.stockRatioPct >= 0
        ? meta.stockRatioPct
        : null;
    const exposurePct =
      stockRatio !== null
        ? clampPct(Math.max(matchedWeight, stockRatio))
        : clampPct(matchedWeight);
    const estChangePct = top10AvgPct * (exposurePct / 100);
    const estNav = officialNav !== null ? officialNav * (1 + estChangePct / 100) : null;

    return {
      code,
      status: 'estimated',
      source: 'holdings',
      displayNav: estNav ?? officialNav,
      displayChangePct: estChangePct,
      estNav,
      estChangePct,
      officialNav,
      officialChangePct,
      officialNavDate,
      exposurePct,
      matchedWeightPct: matchedWeight,
      holdingRows,
      etfLivePrice,
      etfLiveChangePct,
    };
  }

  // 4. Estimation unavailable (e.g. pure bond / money market fund or missing data)
  return {
    code,
    status: 'unavailable',
    source: 'none',
    displayNav: officialNav,
    displayChangePct: officialChangePct,
    estNav: null,
    estChangePct: null,
    officialNav,
    officialChangePct,
    officialNavDate,
    exposurePct: resolveDisplayExposure(meta),
    matchedWeightPct: 0,
    holdingRows,
    etfLivePrice,
    etfLiveChangePct,
  };
}

export function getVisibleFundCodes(
  fundWatchlist: FundCode[],
  estimates: Record<FundCode, FundEstimateResult>,
  sortMode: FundSortMode
): FundCode[] {
  if (sortMode === 'custom') {
    return [...fundWatchlist];
  }

  return [...fundWatchlist].sort((a, b) => {
    const pctA = estimates[a]?.displayChangePct;
    const pctB = estimates[b]?.displayChangePct;
    const validA = pctA !== null && pctA !== undefined && Number.isFinite(pctA);
    const validB = pctB !== null && pctB !== undefined && Number.isFinite(pctB);
    if (!validA && !validB) return 0;
    if (!validA) return 1;
    if (!validB) return -1;

    if (sortMode === 'change_desc') {
      return pctB - pctA;
    }
    return pctA - pctB;
  });
}

export function computeFundSectorDistribution(holdings: FundHoldingItem[]): FundSectorShare[] {
  const bySector = new Map<string, number>();
  for (const item of holdings) {
    const raw = (item.industryName ?? '').trim();
    if (!raw || raw === '--' || raw === '-') continue;
    const weight = Number.isFinite(item.weightPct) && item.weightPct > 0 ? item.weightPct : 0;
    if (weight <= 0) continue;
    bySector.set(raw, (bySector.get(raw) ?? 0) + weight);
  }

  return Array.from(bySector.entries())
    .map(([name, weightPct]) => ({
      name,
      weightPct: Math.round(weightPct * 100) / 100,
    }))
    .sort((a, b) => b.weightPct - a.weightPct);
}
