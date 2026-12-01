import { describe, it, expect } from 'vitest';
import {
  computeFundEstimate,
  computeFundSectorDistribution,
  etfCodeToStockSymbol,
  formatQuoteDateFromUnix,
  getMarketTag,
  getVisibleFundCodes,
  holdingToStockSymbol,
  normalizeFundCode,
  resolveHoldingMarketCode,
  toEtfSecid,
  toHoldingSecid,
} from '../src/lib/fundEstimate';
import type { FundHoldingsMeta, FundNavInfo, HoldingLiveQuote } from '../src/types/market';

describe('fund code and holding market mapping', () => {
  it('normalizes valid 6-digit fund codes and rejects invalid inputs', () => {
    expect(normalizeFundCode(' 005827 ')).toBe('005827');
    expect(normalizeFundCode('161725')).toBe('161725');
    expect(normalizeFundCode('sh600519')).toBeNull();
    expect(normalizeFundCode('12345')).toBeNull();
  });

  it('maps A-share, HK, US holdings and ETF codes to secid, stockSymbol, and marketTag', () => {
    expect(resolveHoldingMarketCode('1', '1')).toBe('1');
    expect(resolveHoldingMarketCode('', '2')).toBe('0');
    expect(resolveHoldingMarketCode('', '5')).toBe('116');

    expect(toHoldingSecid('600519', '1')).toBe('1.600519');
    expect(holdingToStockSymbol('600519', '1')).toBe('sh600519');
    expect(getMarketTag('1')).toBe('');

    expect(toHoldingSecid('000858', '0')).toBe('0.000858');
    expect(holdingToStockSymbol('000858', '0')).toBe('sz000858');
    expect(holdingToStockSymbol('835185', '0')).toBe('bj835185');
    expect(getMarketTag('0')).toBe('');

    expect(toHoldingSecid('00700', '116')).toBe('116.00700');
    expect(holdingToStockSymbol('00700', '116')).toBeNull();
    expect(getMarketTag('116')).toBe('港');

    expect(toHoldingSecid('NVDA', '105')).toBe('105.NVDA');
    expect(holdingToStockSymbol('NVDA', '105')).toBeNull();
    expect(getMarketTag('105')).toBe('美');

    expect(toEtfSecid('518880')).toBe('1.518880');
    expect(etfCodeToStockSymbol('518880')).toBe('sh518880');
    expect(toEtfSecid('159941')).toBe('0.159941');
    expect(etfCodeToStockSymbol('159941')).toBe('sz159941');
  });

  it('formats quote dates using America/New_York for US markets and Asia/Shanghai otherwise', () => {
    // 1795640400 = 2026-11-26T05:00:00+08:00 = 2026-11-25T16:00:00-05:00 (US Eastern)
    expect(formatQuoteDateFromUnix(1795640400, '105')).toBe('2026-11-25');
    expect(formatQuoteDateFromUnix(1795640400, '1')).toBe('2026-11-26');
    // 1795767114 = 2026-11-27T16:11:54+08:00
    expect(formatQuoteDateFromUnix(1795767114, '1')).toBe('2026-11-27');
    expect(formatQuoteDateFromUnix(null, '1')).toBeNull();
  });
});

describe('computeFundEstimate', () => {
  const baseNav: FundNavInfo = {
    code: '005827',
    name: '易方达蓝筹精选混合',
    nav: 1.5,
    accNav: 1.5,
    navChangePct: 0.85,
    navDate: '2026-11-26',
  };

  const mixedMeta: FundHoldingsMeta = {
    code: '005827',
    reportDate: '2026-09-30',
    holdings: [
      {
        code: '600519',
        name: '贵州茅台',
        weightPct: 6,
        marketCode: '1',
        secid: '1.600519',
        stockSymbol: 'sh600519',
        marketTag: '',
        changeType: '增持',
        changeDelta: 0.5,
      },
      {
        code: '00700',
        name: '腾讯控股',
        weightPct: 4,
        marketCode: '116',
        secid: '116.00700',
        stockSymbol: null,
        marketTag: '港',
        changeType: '增持',
        changeDelta: 0.2,
      },
      {
        code: '000858',
        name: '五粮液',
        weightPct: 5,
        marketCode: '0',
        secid: '0.000858',
        stockSymbol: 'sz000858',
        marketTag: '',
        changeType: '不变',
        changeDelta: 0,
      },
    ],
    etfCode: null,
    etfName: null,
    etfSecid: null,
    etfStockSymbol: null,
    stockRatioPct: 80,
    fundRatioPct: null,
    fetchedAt: 1700000000000,
  };

  it('returns confirmed official NAV when navDate >= todayDateStr', () => {
    const todayNav: FundNavInfo = { ...baseNav, navDate: '2026-11-27', nav: 1.54, navChangePct: 2.67 };
    const quotes: Record<string, HoldingLiveQuote> = {
      '1.600519': {
        secid: '1.600519',
        code: '600519',
        name: '贵州茅台',
        marketCode: '1',
        price: 1500,
        changePct: 5,
        change: 70,
        quoteTimestampSec: 1795767114,
        quoteDate: '2026-11-27',
      },
    };

    const res = computeFundEstimate({
      code: '005827',
      navInfo: todayNav,
      meta: mixedMeta,
      holdingQuotes: quotes,
      todayDateStr: '2026-11-27',
    });

    expect(res.status).toBe('confirmed');
    expect(res.source).toBe('official');
    expect(res.displayNav).toBe(1.54);
    expect(res.displayChangePct).toBe(2.67);
  });

  it('prevents double-counting on weekends/pre-market when holding quotes are not newer than navDate', () => {
    const fridayNav: FundNavInfo = { ...baseNav, navDate: '2026-11-27', nav: 1.54, navChangePct: 2.67 };
    const fridayQuotes: Record<string, HoldingLiveQuote> = {
      '1.600519': {
        secid: '1.600519',
        code: '600519',
        name: '贵州茅台',
        marketCode: '1',
        price: 1500,
        changePct: 2.5,
        change: 36,
        quoteTimestampSec: 1795767114,
        quoteDate: '2026-11-27',
      },
    };

    const res = computeFundEstimate({
      code: '005827',
      navInfo: fridayNav,
      meta: mixedMeta,
      holdingQuotes: fridayQuotes,
      todayDateStr: '2026-11-28', // Saturday
    });

    expect(res.status).toBe('confirmed');
    expect(res.source).toBe('official');
    expect(res.displayNav).toBe(1.54);
    expect(res.displayChangePct).toBe(2.67);
    expect(res.estChangePct).toBeNull();
  });

  it('computes weighted A+HK holdings estimate scaled by stockRatioPct even with missing quotes', () => {
    const quotes: Record<string, HoldingLiveQuote> = {
      '1.600519': {
        secid: '1.600519',
        code: '600519',
        name: '贵州茅台',
        marketCode: '1',
        price: 1500,
        changePct: 2,
        change: 30,
        quoteTimestampSec: 1795767114,
        quoteDate: '2026-11-27',
      },
      '116.00700': {
        secid: '116.00700',
        code: '00700',
        name: '腾讯控股',
        marketCode: '116',
        price: 360,
        changePct: 4,
        change: 14,
        quoteTimestampSec: 1795766936,
        quoteDate: '2026-11-27',
      },
      // 0.000858 intentionally missing (e.g. suspended)
    };

    const res = computeFundEstimate({
      code: '005827',
      navInfo: baseNav,
      meta: mixedMeta,
      holdingQuotes: quotes,
      todayDateStr: '2026-11-27',
    });

    // top10Avg = (6*2 + 4*4) / 10 = 2.8%; exposure = max(10, 80) = 80%; est = 2.8 * 0.8 = 2.24%
    expect(res.status).toBe('estimated');
    expect(res.source).toBe('holdings');
    expect(res.matchedWeightPct).toBeCloseTo(10, 5);
    expect(res.exposurePct).toBe(80);
    expect(res.estChangePct).toBeCloseTo(2.24, 5);
    expect(res.estNav).toBeCloseTo(1.5 * 1.0224, 6);
    expect(res.holdingRows[0].contributionPct).toBeCloseTo(0.12, 5);
    expect(res.holdingRows[0].usedInEstimate).toBe(true);
    expect(res.holdingRows[2].usedInEstimate).toBe(false);
  });

  it('scales bond-hybrid funds conservatively using low stockRatioPct or matchedWeight when ratio missing', () => {
    const bondHybridMeta: FundHoldingsMeta = {
      ...mixedMeta,
      holdings: mixedMeta.holdings.slice(0, 1), // weightPct: 6
      stockRatioPct: 10,
    };
    const quotes: Record<string, HoldingLiveQuote> = {
      '1.600519': {
        secid: '1.600519',
        code: '600519',
        name: '贵州茅台',
        marketCode: '1',
        price: 1500,
        changePct: 5,
        change: 70,
        quoteTimestampSec: 1795767114,
        quoteDate: '2026-11-27',
      },
    };

    const withRatio = computeFundEstimate({
      code: '000171',
      navInfo: baseNav,
      meta: bondHybridMeta,
      holdingQuotes: quotes,
      todayDateStr: '2026-11-27',
    });
    expect(withRatio.estChangePct).toBeCloseTo(0.5, 5); // 5% * 10%

    const withoutRatio = computeFundEstimate({
      code: '000171',
      navInfo: baseNav,
      meta: { ...bondHybridMeta, stockRatioPct: null },
      holdingQuotes: quotes,
      todayDateStr: '2026-11-27',
    });
    expect(withoutRatio.estChangePct).toBeCloseTo(0.3, 5); // 5% * 6%
  });

  it('estimates ETF feeder funds using linked ETF live change and default 95% ratio', () => {
    const etfMeta: FundHoldingsMeta = {
      code: '000216',
      reportDate: '2026-09-30',
      holdings: [],
      etfCode: '518880',
      etfName: '黄金ETF华安',
      etfSecid: '1.518880',
      etfStockSymbol: 'sh518880',
      stockRatioPct: null,
      fundRatioPct: null,
      fetchedAt: 1700000000000,
    };
    const quotes: Record<string, HoldingLiveQuote> = {
      '1.518880': {
        secid: '1.518880',
        code: '518880',
        name: '黄金ETF华安',
        marketCode: '1',
        price: 7.441,
        changePct: 2.0,
        change: 0.146,
        quoteTimestampSec: 1795767110,
        quoteDate: '2026-11-27',
      },
    };

    const res = computeFundEstimate({
      code: '000216',
      navInfo: { ...baseNav, code: '000216', nav: 2.0 },
      meta: etfMeta,
      holdingQuotes: quotes,
      todayDateStr: '2026-11-27',
    });

    expect(res.status).toBe('estimated');
    expect(res.source).toBe('etf');
    expect(res.estChangePct).toBeCloseTo(1.9, 5);
    expect(res.estNav).toBeCloseTo(2.038, 5);
    expect(res.etfLivePrice).toBe(7.441);
    expect(res.etfLiveChangePct).toBe(2.0);
  });

  it('preserves ETF feeder fundRatioPct instead of 0% stockRatioPct in confirmed and unavailable states', () => {
    const etfMetaWithZeroStock: FundHoldingsMeta = {
      code: '000216',
      reportDate: '2026-09-30',
      holdings: [],
      etfCode: '518880',
      etfName: '黄金ETF华安',
      etfSecid: '1.518880',
      etfStockSymbol: 'sh518880',
      stockRatioPct: 0,
      fundRatioPct: 94.5,
      fetchedAt: 1700000000000,
    };

    const confirmedRes = computeFundEstimate({
      code: '000216',
      navInfo: { ...baseNav, code: '000216', navDate: '2026-11-27', nav: 2.1, navChangePct: 1.5 },
      meta: etfMetaWithZeroStock,
      holdingQuotes: {},
      todayDateStr: '2026-11-27',
    });
    expect(confirmedRes.status).toBe('confirmed');
    expect(confirmedRes.exposurePct).toBe(94.5);

    const unavailableRes = computeFundEstimate({
      code: '000216',
      navInfo: { ...baseNav, code: '000216', navDate: '2026-11-26', nav: 2.1, navChangePct: null },
      meta: etfMetaWithZeroStock,
      holdingQuotes: {},
      todayDateStr: '2026-11-27',
    });
    expect(unavailableRes.status).toBe('unavailable');
    expect(unavailableRes.exposurePct).toBe(94.5);
  });

  it('estimates QDII US fund when US holding quoteDate is newer than T-2 navDate', () => {
    const qdiiMeta: FundHoldingsMeta = {
      code: '000043',
      reportDate: '2026-09-30',
      holdings: [
        {
          code: 'NVDA',
          name: '英伟达',
          weightPct: 10,
          marketCode: '105',
          secid: '105.NVDA',
          stockSymbol: null,
          marketTag: '美',
          changeType: '增持',
          changeDelta: 0.85,
        },
      ],
      etfCode: null,
      etfName: null,
      etfSecid: null,
      etfStockSymbol: null,
      stockRatioPct: 90,
      fundRatioPct: null,
      fetchedAt: 1700000000000,
    };
    const quotes: Record<string, HoldingLiveQuote> = {
      '105.NVDA': {
        secid: '105.NVDA',
        code: 'NVDA',
        name: '英伟达',
        marketCode: '105',
        price: 149.3,
        changePct: -3.0,
        change: -4.6,
        quoteTimestampSec: 1795640400,
        quoteDate: '2026-11-25',
      },
    };

    const res = computeFundEstimate({
      code: '000043',
      navInfo: { ...baseNav, code: '000043', navDate: '2026-11-24', nav: 2.0 },
      meta: qdiiMeta,
      holdingQuotes: quotes,
      todayDateStr: '2026-11-27',
    });

    expect(res.status).toBe('estimated');
    expect(res.source).toBe('holdings');
    expect(res.estChangePct).toBeCloseTo(-2.7, 5);
  });

  it('returns unavailable without faking 0% for pure bond/money funds with no holdings or ETF', () => {
    const emptyMeta: FundHoldingsMeta = {
      code: '110006',
      reportDate: '2026-09-30',
      holdings: [],
      etfCode: null,
      etfName: null,
      etfSecid: null,
      etfStockSymbol: null,
      stockRatioPct: null,
      fundRatioPct: null,
      fetchedAt: 1700000000000,
    };

    const res = computeFundEstimate({
      code: '110006',
      navInfo: { ...baseNav, code: '110006', nav: 1.05, navChangePct: 0.02, navDate: '2026-11-26' },
      meta: emptyMeta,
      holdingQuotes: {},
      todayDateStr: '2026-11-27',
    });

    expect(res.status).toBe('unavailable');
    expect(res.source).toBe('none');
    expect(res.estChangePct).toBeNull();
    expect(res.displayNav).toBe(1.05);
    expect(res.displayChangePct).toBe(0.02);
  });
});

describe('getVisibleFundCodes', () => {
  const mk = (code: string, pct: number | null) => ({
    code,
    status: pct === null ? ('unavailable' as const) : ('estimated' as const),
    source: 'holdings' as const,
    displayNav: 1,
    displayChangePct: pct,
    estNav: 1,
    estChangePct: pct,
    officialNav: 1,
    officialChangePct: null,
    officialNavDate: '2026-11-26',
    exposurePct: 80,
    matchedWeightPct: 40,
    holdingRows: [],
    etfLivePrice: null,
    etfLiveChangePct: null,
  });

  it('preserves order in custom mode and sorts by displayChangePct with nulls last', () => {
    const codes = ['000001', '000002', '000003', '000004'];
    const estimates = {
      '000001': mk('000001', 1.2),
      '000002': mk('000002', null),
      '000003': mk('000003', 3.5),
      '000004': mk('000004', -0.8),
    };

    expect(getVisibleFundCodes(codes, estimates, 'custom')).toEqual(codes);
    expect(getVisibleFundCodes(codes, estimates, 'change_desc')).toEqual([
      '000003',
      '000001',
      '000004',
      '000002',
    ]);
    expect(getVisibleFundCodes(codes, estimates, 'change_asc')).toEqual([
      '000004',
      '000001',
      '000003',
      '000002',
    ]);
  });
});

describe('computeFundSectorDistribution', () => {
  it('aggregates holding weights by industryName descending and ignores empty or placeholder industries', () => {
    const dist = computeFundSectorDistribution([
      {
        code: '600519',
        name: '贵州茅台',
        weightPct: 6.37,
        marketCode: '1',
        secid: '1.600519',
        stockSymbol: 'sh600519',
        marketTag: '',
        industryName: '食品饮料',
        changeType: '增持',
        changeDelta: 0.75,
      },
      {
        code: '000568',
        name: '泸州老窖',
        weightPct: 4.58,
        marketCode: '0',
        secid: '0.000568',
        stockSymbol: 'sz000568',
        marketTag: '',
        industryName: '食品饮料',
        changeType: '减持',
        changeDelta: -0.04,
      },
      {
        code: '00700',
        name: '腾讯控股',
        weightPct: 6.06,
        marketCode: '116',
        secid: '116.00700',
        stockSymbol: null,
        marketTag: '港',
        industryName: '传媒',
        changeType: '增持',
        changeDelta: 0.34,
      },
      {
        code: 'NVDA',
        name: '英伟达',
        weightPct: 8.66,
        marketCode: '105',
        secid: '105.NVDA',
        stockSymbol: null,
        marketTag: '美',
        industryName: '--',
        changeType: '增持',
        changeDelta: 0.85,
      },
    ]);

    expect(dist).toEqual([
      { name: '食品饮料', weightPct: 10.95 },
      { name: '传媒', weightPct: 6.06 },
    ]);
  });
});
