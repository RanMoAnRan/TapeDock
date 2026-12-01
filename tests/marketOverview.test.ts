import { describe, it, expect, vi } from 'vitest';
import {
  fetchMarketBreadth,
  fetchTurnoverBaselines,
  parseEastmoneyBreadth,
  parseEastmoneyPrevDayKlineTurnover,
  parseEastmoneyTwoDayTurnover,
} from '../src/providers/marketOverview';
import {
  classifyVolumeTrend,
  computeMarketOverview,
  lookupCumulativeTurnover,
  resolveComparisonAnchor,
  shouldRefreshTurnoverBaselines,
} from '../src/lib/marketOverview';
import {
  formatSigned,
  formatSignedTurnoverDeltaYuan,
  formatTurnoverYuan,
} from '../src/lib/format';
import type { ExchangeBreadthQuote, ExchangeTurnoverBaseline } from '../src/types/market';

describe('parseEastmoneyBreadth', () => {
  it('parses pure A-share sh (000002), sz (399107), and bj (899050) breadth counts matching A-share totals', () => {
    const payload = {
      rc: 0,
      data: {
        total: 3,
        diff: [
          {
            f2: 3781.55,
            f3: 3.73,
            f6: 929211569126.6,
            f12: '000002',
            f14: 'Ａ股指数',
            f104: 2186,
            f105: 118,
            f106: 11,
          },
          {
            f2: 2123.72,
            f3: 7.23,
            f6: 1069947430860.75,
            f12: '399107',
            f14: '深证Ａ指',
            f104: 2839,
            f105: 63,
            f106: 2,
          },
          {
            f2: 851.79,
            f3: 13.2,
            f6: 17778238634,
            f12: '899050',
            f14: '北证50',
            f104: 357,
            f105: 0,
            f106: 0,
          },
        ],
      },
    };

    const result = parseEastmoneyBreadth(payload);
    expect(result.sh).toEqual({
      exchange: 'sh',
      symbol: 'sh000001',
      name: '沪市',
      up: 2186,
      down: 118,
      flat: 11,
      amountYuan: 929211569126.6,
    });
    expect(result.sz).toEqual({
      exchange: 'sz',
      symbol: 'sz399001',
      name: '深市',
      up: 2839,
      down: 63,
      flat: 2,
      amountYuan: 1069947430860.75,
    });
    expect(result.bj).toEqual({
      exchange: 'bj',
      symbol: 'bj899050',
      name: '北证',
      up: 357,
      down: 0,
      flat: 0,
      amountYuan: 17778238634,
    });
    expect(result.sh!.up + result.sz!.up + result.bj!.up).toBe(5382);
    expect(result.sh!.down + result.sz!.down + result.bj!.down).toBe(181);
  });

  it('ignores malformed, B-share-inclusive (000001/399001), or unknown entries gracefully', () => {
    const payload = {
      data: {
        diff: [
          { f12: '000001', f6: 900000000000, f104: 2227, f105: 118, f106: 11 },
          { f12: '000002', f6: '-', f104: '-', f105: 10, f106: 1 },
          { f12: '399107', f6: 500000000000, f104: 1200, f105: 800, f106: 20 },
        ],
      },
    };

    const result = parseEastmoneyBreadth(payload);
    expect(result.sh).toBeUndefined();
    expect(result.bj).toBeUndefined();
    expect(result.sz).toMatchObject({
      exchange: 'sz',
      up: 1200,
      down: 800,
      flat: 20,
      amountYuan: 500000000000,
    });
  });
});

describe('parseEastmoneyTwoDayTurnover', () => {
  it('accumulates previous trading day minute turnover and records latest day/time', () => {
    const payload = {
      data: {
        trends: [
          '2026-11-26 09:30,3490,3490,3490,3490,100,1000000000.00,3490',
          '2026-11-26 09:31,3491,3491,3491,3491,120,2500000000.00,3490',
          '2026-11-26 15:00,3476,3476,3476,3476,300,6500000000.00,3480',
          '2026-11-27 09:30,3482,3482,3482,3482,110,1200000000.00,3482',
          '2026-11-27 09:31,3485,3485,3485,3485,150,2800000000.00,3484',
        ],
      },
    };

    const baseline = parseEastmoneyTwoDayTurnover(payload, 'sh');
    expect(baseline).toEqual({
      exchange: 'sh',
      symbol: 'sh000001',
      prevDate: '2026-11-26',
      prevFullDayYuan: 10_000_000_000,
      prevCumByTime: {
        '09:30': 1_000_000_000,
        '09:31': 3_500_000_000,
        '15:00': 10_000_000_000,
      },
      latestDate: '2026-11-27',
      latestTime: '09:31',
      latestFullDayYuan: 4_000_000_000,
    });
  });

  it('returns null when fewer than 2 trading days are present', () => {
    const payload = {
      data: {
        trends: ['2026-11-27 09:30,3482,3482,3482,3482,110,1200000000.00,3482'],
      },
    };
    expect(parseEastmoneyTwoDayTurnover(payload, 'sh')).toBeNull();
  });
});

describe('parseEastmoneyPrevDayKlineTurnover', () => {
  it('picks previous day turnover strictly before excludeDate', () => {
    const payload = {
      data: {
        klines: [
          '2026-11-26,765.95,752.44,771.97,743.25,5355421,8769216687.00,3.80',
          '2026-11-27,755.10,851.79,852.93,754.41,9926376,17778238634.00,13.09',
        ],
      },
    };

    const baseline = parseEastmoneyPrevDayKlineTurnover(payload, 'bj', '2026-11-27');
    expect(baseline).toEqual({
      exchange: 'bj',
      symbol: 'bj899050',
      prevDate: '2026-11-26',
      prevFullDayYuan: 8_769_216_687,
      prevCumByTime: {},
      latestDate: '2026-11-27',
      latestTime: null,
      latestFullDayYuan: 17_778_238_634,
    });
  });

  it('on weekend/holiday excludeDate still compares last trading day against the one before it (never itself)', () => {
    const payload = {
      data: {
        klines: [
          '2026-11-26,765.95,752.44,771.97,743.25,5355421,8769216687.00,3.80',
          '2026-11-27,755.10,851.79,852.93,754.41,9926376,17778238634.00,13.09',
        ],
      },
    };
    const baseline = parseEastmoneyPrevDayKlineTurnover(payload, 'bj', '2026-11-28');
    expect(baseline?.prevDate).toBe('2026-11-26');
    expect(baseline?.prevFullDayYuan).toBe(8_769_216_687);
    expect(baseline?.latestDate).toBe('2026-11-27');
  });

  it('returns null when only today candle exists so today is never compared to itself', () => {
    const payload = {
      data: {
        klines: ['2026-11-27,755.10,851.79,852.93,754.41,9926376,17778238634.00,13.09'],
      },
    };
    expect(parseEastmoneyPrevDayKlineTurnover(payload, 'bj', '2026-11-27')).toBeNull();
  });
});

describe('fetchMarketBreadth & fetchTurnoverBaselines', () => {
  it('fetches market breadth and throws when empty', async () => {
    const okFetch = vi.fn(async () =>
      new Response(
        JSON.stringify({
          data: {
            diff: [{ f12: '000002', f6: 900000000000, f104: 2000, f105: 200, f106: 10 }],
          },
        }),
        { status: 200 }
      )
    ) as unknown as typeof fetch;

    const map = await fetchMarketBreadth(okFetch);
    expect(map.sh?.up).toBe(2000);

    const emptyFetch = vi.fn(async () =>
      new Response(JSON.stringify({ data: { diff: [] } }), { status: 200 })
    ) as unknown as typeof fetch;
    await expect(fetchMarketBreadth(emptyFetch)).rejects.toThrow();
  });

  it('falls back to kline for an exchange with 1-day trends2 and tolerates partial failure', async () => {
    const mockFetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('trends2') && url.includes('secid=1.000002')) {
        return new Response(
          JSON.stringify({
            data: {
              trends: [
                '2026-11-26 09:30,3490,3490,3490,3490,100,1000000000.00,3490',
                '2026-11-27 09:30,3482,3482,3482,3482,110,1200000000.00,3482',
              ],
            },
          }),
          { status: 200 }
        );
      }
      if (url.includes('trends2') && url.includes('secid=0.399107')) {
        // Only 1 day -> triggers kline fallback
        return new Response(
          JSON.stringify({
            data: {
              trends: ['2026-11-27 09:30,10100,10100,10100,10100,100,2000000000.00,10100'],
            },
          }),
          { status: 200 }
        );
      }
      if (url.includes('kline/get') && url.includes('secid=0.399107')) {
        return new Response(
          JSON.stringify({
            data: {
              klines: [
                '2026-11-26,10000,10100,10200,9900,100,600000000000.00,2.0',
                '2026-11-27,10100,10800,10810,10050,150,900000000000.00,7.0',
              ],
            },
          }),
          { status: 200 }
        );
      }
      // bj fails completely
      return new Response('err', { status: 500 });
    }) as unknown as typeof fetch;

    const baselines = await fetchTurnoverBaselines('2026-11-27', mockFetch);
    expect(baselines.sh?.prevFullDayYuan).toBe(1_000_000_000);
    expect(baselines.sh?.prevCumByTime['09:30']).toBe(1_000_000_000);
    expect(baselines.sz?.prevFullDayYuan).toBe(600_000_000_000);
    expect(baselines.sz?.prevCumByTime).toEqual({});
    expect(baselines.bj).toBeUndefined();
  });
});

describe('resolveComparisonAnchor & lookupCumulativeTurnover', () => {
  it('resolves morning intraday, lunch clamp, pre-open, and post-close anchors', () => {
    const tradingDay = new Date('2026-11-27T10:15:30+08:00');
    expect(resolveComparisonAnchor('trading', '2026-11-27 10:15:30', tradingDay)).toEqual({
      mode: 'intraday',
      anchorTime: '10:15',
    });
    expect(
      resolveComparisonAnchor('lunch_break', '2026-11-27 12:10:00', new Date('2026-11-27T12:10:00+08:00'))
    ).toEqual({
      mode: 'intraday',
      anchorTime: '11:30',
    });
    expect(
      resolveComparisonAnchor('trading', '2026-11-27 09:20:00', new Date('2026-11-27T09:20:00+08:00'))
    ).toEqual({
      mode: 'pre_open',
      anchorTime: null,
    });
    expect(
      resolveComparisonAnchor('trading', '2026-11-27 15:00:00', new Date('2026-11-27T15:00:00+08:00'))
    ).toEqual({
      mode: 'full_day',
      anchorTime: '15:00',
    });
    expect(
      resolveComparisonAnchor('closed', '2026-11-27 15:00:05', new Date('2026-11-27T15:05:00+08:00'))
    ).toEqual({
      mode: 'full_day',
      anchorTime: '15:00',
    });
    expect(resolveComparisonAnchor('holiday', null, new Date('2026-10-01T10:00:00+08:00'))).toEqual({
      mode: 'full_day',
      anchorTime: '15:00',
    });
  });

  it('ignores stale previous-day quoteTimeText during pre-open, intraday cold start, and lunch break', () => {
    // Yesterday 15:00:03 cached quote time must NOT force full_day at 09:20 pre-open
    expect(
      resolveComparisonAnchor('trading', '2026-11-26 15:00:03', new Date('2026-11-27T09:20:00+08:00'))
    ).toEqual({
      mode: 'pre_open',
      anchorTime: null,
    });
    // At 09:32 intraday with stale yesterday quote time, fall back to current Shanghai time 09:32
    expect(
      resolveComparisonAnchor('trading', '2026-11-26 15:00:03', new Date('2026-11-27T09:32:00+08:00'))
    ).toEqual({
      mode: 'intraday',
      anchorTime: '09:32',
    });
    // During lunch break with stale quote time, clamp to 11:30
    expect(
      resolveComparisonAnchor('lunch_break', '2026-11-26 15:00:03', new Date('2026-11-27T12:10:00+08:00'))
    ).toEqual({
      mode: 'intraday',
      anchorTime: '11:30',
    });
  });

  it('looks up latest cumulative turnover at or before anchorTime', () => {
    const cum = { '09:30': 100, '09:31': 250, '11:30': 900 };
    expect(lookupCumulativeTurnover(cum, '09:31')).toBe(250);
    expect(lookupCumulativeTurnover(cum, '10:00')).toBe(250);
    expect(lookupCumulativeTurnover(cum, '09:29')).toBeNull();
    expect(lookupCumulativeTurnover({}, '10:00')).toBeNull();
  });
});

describe('computeMarketOverview', () => {
  const sampleBreadth: Partial<Record<'sh' | 'sz' | 'bj', ExchangeBreadthQuote>> = {
    sh: { exchange: 'sh', symbol: 'sh000001', name: '沪市', up: 1500, down: 700, flat: 50, amountYuan: 600e9 },
    sz: { exchange: 'sz', symbol: 'sz399001', name: '深市', up: 1800, down: 900, flat: 60, amountYuan: 800e9 },
    bj: { exchange: 'bj', symbol: 'bj899050', name: '北证', up: 200, down: 50, flat: 10, amountYuan: 20e9 },
  };

  const sampleBaselines: Partial<Record<'sh' | 'sz' | 'bj', ExchangeTurnoverBaseline>> = {
    sh: {
      exchange: 'sh',
      symbol: 'sh000001',
      prevDate: '2026-11-26',
      prevFullDayYuan: 800e9,
      prevCumByTime: { '10:15': 500e9, '11:30': 600e9 },
      latestDate: '2026-11-27',
      latestTime: '10:15',
    },
    sz: {
      exchange: 'sz',
      symbol: 'sz399001',
      prevDate: '2026-11-26',
      prevFullDayYuan: 1000e9,
      prevCumByTime: { '10:15': 700e9, '11:30': 800e9 },
      latestDate: '2026-11-27',
      latestTime: '10:15',
    },
    bj: {
      exchange: 'bj',
      symbol: 'bj899050',
      prevDate: '2026-11-26',
      prevFullDayYuan: 25e9,
      prevCumByTime: { '10:15': 15e9, '11:30': 18e9 },
      latestDate: '2026-11-27',
      latestTime: '10:15',
    },
  };

  it('aggregates breadth, same-time surge, and proportional full-day projection intraday', () => {
    const res = computeMarketOverview(sampleBreadth, sampleBaselines, {
      marketStatus: 'trading',
      quoteTimeText: '2026-11-27 10:15:00',
      now: new Date('2026-11-27T10:15:00+08:00'),
      updatedAt: 1700000000000,
    });
    expect(res).not.toBeNull();
    expect(res!.up).toBe(3500);
    expect(res!.down).toBe(1650);
    expect(res!.flat).toBe(120);
    expect(res!.totalCount).toBe(5270);
    expect(res!.amountYuan).toBe(1420e9);
    expect(res!.prevRefYuan).toBe(1215e9);
    expect(res!.deltaYuan).toBe(205e9);
    expect(res!.deltaPct).toBeCloseTo((205 / 1215) * 100, 4);
    expect(res!.trend).toBe('surge');
    expect(res!.compareMode).toBe('intraday');
    // prevFullDay (1825e9) * (1420e9 / 1215e9)
    expect(res!.estimatedFullDayYuan).toBeCloseTo(1825e9 * (1420 / 1215), -3);
    expect(res!.exchanges.map((e) => e.exchange)).toEqual(['sh', 'sz', 'bj']);
  });

  it('classifies shrink, flat (within 0.05%), and full_day without projection', () => {
    expect(classifyVolumeTrend(-5.2)).toBe('shrink');
    expect(classifyVolumeTrend(0.03)).toBe('flat');
    expect(classifyVolumeTrend(-0.04)).toBe('flat');
    expect(classifyVolumeTrend(0.1)).toBe('surge');
    expect(classifyVolumeTrend(null)).toBe('unknown');

    const closed = computeMarketOverview(sampleBreadth, sampleBaselines, {
      marketStatus: 'closed',
      quoteTimeText: '2026-11-27 15:00:00',
    });
    expect(closed!.compareMode).toBe('full_day');
    expect(closed!.prevRefYuan).toBe(1825e9);
    expect(closed!.deltaYuan).toBe(1420e9 - 1825e9);
    expect(closed!.trend).toBe('shrink');
    expect(closed!.estimatedFullDayYuan).toBeNull();
  });

  it('guards against pre-open / zero baseline division and keeps partial baselines apples-to-apples', () => {
    const preOpen = computeMarketOverview(sampleBreadth, sampleBaselines, {
      marketStatus: 'trading',
      quoteTimeText: '2026-11-27 09:20:00',
      now: new Date('2026-11-27T09:20:00+08:00'),
    });
    expect(preOpen!.compareMode).toBe('pre_open');
    expect(preOpen!.deltaYuan).toBeNull();
    expect(preOpen!.deltaPct).toBeNull();
    expect(preOpen!.estimatedFullDayYuan).toBeNull();
    expect(preOpen!.trend).toBe('unknown');

    // During pre-open when trends2 still returns [T-2, T-1] (latestDate < todayStr),
    // prevFullDayYuan should show T-1 (latestFullDayYuan), NOT T-2
    const preOpenStaleBaseline = computeMarketOverview(
      { sh: sampleBreadth.sh },
      {
        sh: {
          exchange: 'sh',
          symbol: 'sh000001',
          prevDate: '2026-11-25',
          prevFullDayYuan: 700e9,
          prevCumByTime: { '15:00': 700e9 },
          latestDate: '2026-11-26',
          latestTime: '15:00',
          latestFullDayYuan: 850e9,
        },
      },
      {
        marketStatus: 'trading',
        quoteTimeText: '2026-11-27 09:20:00',
        now: new Date('2026-11-27T09:20:00+08:00'),
      }
    );
    expect(preOpenStaleBaseline!.compareMode).toBe('pre_open');
    expect(preOpenStaleBaseline!.prevFullDayYuan).toBe(850e9);

    // Missing bj baseline: total turnover still includes bj (1420e9),
    // but comparison uses sh+sz today (1400e9) vs sh+sz prev (1200e9) => +200e9
    const partial = computeMarketOverview(
      sampleBreadth,
      { sh: sampleBaselines.sh, sz: sampleBaselines.sz },
      {
        marketStatus: 'trading',
        quoteTimeText: '2026-11-27 10:15:00',
        now: new Date('2026-11-27T10:15:00+08:00'),
      }
    );
    expect(partial!.amountYuan).toBe(1420e9);
    expect(partial!.prevRefYuan).toBe(1200e9);
    expect(partial!.deltaYuan).toBe(200e9);
    expect(partial!.exchanges.find((e) => e.exchange === 'bj')?.deltaPct).toBeNull();

    expect(computeMarketOverview({}, {}, { marketStatus: 'closed' })).toBeNull();
  });
});

describe('shouldRefreshTurnoverBaselines', () => {
  const fullTodayBaselines: Partial<Record<'sh' | 'sz' | 'bj', ExchangeTurnoverBaseline>> = {
    sh: {
      exchange: 'sh',
      symbol: 'sh000001',
      prevDate: '2026-11-26',
      prevFullDayYuan: 800e9,
      prevCumByTime: { '09:30': 5e9 },
      latestDate: '2026-11-27',
      latestTime: '09:31',
    },
    sz: {
      exchange: 'sz',
      symbol: 'sz399001',
      prevDate: '2026-11-26',
      prevFullDayYuan: 900e9,
      prevCumByTime: { '09:30': 6e9 },
      latestDate: '2026-11-27',
      latestTime: '09:31',
    },
    bj: {
      exchange: 'bj',
      symbol: 'bj899050',
      prevDate: '2026-11-26',
      prevFullDayYuan: 20e9,
      prevCumByTime: { '09:30': 1e8 },
      latestDate: '2026-11-27',
      latestTime: '09:31',
    },
  };

  it('refreshes pre-open baselines once trading crosses 09:30 and retries missing exchanges after cooldown', () => {
    const preOpenCached: Partial<Record<'sh' | 'sz' | 'bj', ExchangeTurnoverBaseline>> = {
      sh: { ...fullTodayBaselines.sh!, prevDate: '2026-11-25', latestDate: '2026-11-26' },
      sz: { ...fullTodayBaselines.sz!, prevDate: '2026-11-25', latestDate: '2026-11-26' },
      bj: { ...fullTodayBaselines.bj!, prevDate: '2026-11-25', latestDate: '2026-11-26' },
    };

    const at0931 = new Date('2026-11-27T09:31:00+08:00');
    // Cached during pre-open (latestDate=2026-11-26), now 09:31 and 40s since last attempt -> MUST refresh
    expect(
      shouldRefreshTurnoverBaselines({
        baselines: preOpenCached,
        lastFetchedDate: '2026-11-27',
        lastAttemptAt: at0931.getTime() - 40_000,
        todayDate: '2026-11-27',
        marketStatus: 'trading',
        now: at0931,
      })
    ).toBe(true);

    // Within 30s cooldown -> skip to avoid hammering Eastmoney
    expect(
      shouldRefreshTurnoverBaselines({
        baselines: preOpenCached,
        lastFetchedDate: '2026-11-27',
        lastAttemptAt: at0931.getTime() - 10_000,
        todayDate: '2026-11-27',
        marketStatus: 'trading',
        now: at0931,
      })
    ).toBe(false);

    // Partial baselines (bj failed on cold start) -> retry after 60s cooldown
    expect(
      shouldRefreshTurnoverBaselines({
        baselines: { sh: fullTodayBaselines.sh, sz: fullTodayBaselines.sz },
        lastFetchedDate: '2026-11-27',
        lastAttemptAt: at0931.getTime() - 65_000,
        todayDate: '2026-11-27',
        marketStatus: 'trading',
        now: at0931,
      })
    ).toBe(true);

    // All 3 exchanges fresh for today -> no refresh needed
    expect(
      shouldRefreshTurnoverBaselines({
        baselines: fullTodayBaselines,
        lastFetchedDate: '2026-11-27',
        lastAttemptAt: at0931.getTime() - 120_000,
        todayDate: '2026-11-27',
        marketStatus: 'trading',
        now: at0931,
      })
    ).toBe(false);
  });
});

describe('formatTurnoverYuan & formatSignedTurnoverDeltaYuan', () => {
  it('formats yuan amounts and signed deltas cleanly', () => {
    expect(formatTurnoverYuan(1.42e12)).toBe('1.42万亿');
    expect(formatTurnoverYuan(9297.7e8)).toBe('9298亿');
    expect(formatTurnoverYuan(85.2e8)).toBe('85.2亿');
    expect(formatTurnoverYuan(0)).toBe('--');
    expect(formatTurnoverYuan(null)).toBe('--');

    expect(formatSignedTurnoverDeltaYuan(1680e8)).toBe('+1680亿');
    expect(formatSignedTurnoverDeltaYuan(-920e8)).toBe('-920亿');
    expect(formatSignedTurnoverDeltaYuan(8.5e8)).toBe('+8.5亿');
    expect(formatSignedTurnoverDeltaYuan(1.15e12)).toBe('+1.15万亿');
    expect(formatSignedTurnoverDeltaYuan(0)).toBe('0万');
    expect(formatSignedTurnoverDeltaYuan(null)).toBe('--');
    expect(formatSigned(-0.02, '%', 1)).toBe('0.0%');
    expect(formatSigned(-0.001, '%', 2)).toBe('0.00%');
  });
});
