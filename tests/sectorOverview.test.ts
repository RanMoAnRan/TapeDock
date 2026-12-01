import { describe, it, expect, vi } from 'vitest';
import {
  HOT_FUND_SECTORS,
  fetchSectorFunds,
  fetchSectorKlineHistory,
  fetchSectorQuotes,
  parseFundSubjectList,
  parseSectorBatchQuotes,
  parseSectorFundRank,
  parseSectorKlineChanges,
  parseTencentSectorBatchQuotes,
  secidToTencentSymbol,
} from '../src/providers/sector';
import {
  buildSectorOverviewItems,
  computeSectorStreakDays,
  formatStreakLabel,
} from '../src/lib/sectorOverview';

describe('sector provider parsers', () => {
  it('exposes curated hot fund sectors with unique BK codes and verified CSI/CNI quoteSecids', () => {
    expect(HOT_FUND_SECTORS.length).toBeGreaterThanOrEqual(20);
    const codes = new Set(HOT_FUND_SECTORS.map((s) => s.code));
    expect(codes.size).toBe(HOT_FUND_SECTORS.length);
    expect(HOT_FUND_SECTORS.every((s) => Boolean(s.quoteSecid && /^\d+\.[A-Za-z0-9]+$/.test(s.quoteSecid)))).toBe(
      true
    );
    expect(HOT_FUND_SECTORS.find((s) => s.code === 'BK0917')?.quoteSecid).toBe('2.H30184');
    expect(HOT_FUND_SECTORS.find((s) => s.code === 'BK0896')?.quoteSecid).toBe('0.399997');
  });

  it('parses FundMNSubjectList into normalized SectorPreset entries', () => {
    const payload = {
      Datas: [
        { INDEXCODE: 'BK0474', INDEXNAME: '保险Ⅱ', TYPE: '1' },
        { INDEXCODE: 'BK0588', INDEXNAME: '光伏概念', TYPE: '2' },
        { INDEXCODE: 'BK0474', INDEXNAME: '重复', TYPE: '1' },
        { INDEXCODE: '', INDEXNAME: '无效' },
      ],
    };
    expect(parseFundSubjectList(payload)).toEqual([
      { code: 'BK0474', name: '保险Ⅱ', category: 'industry' },
      { code: 'BK0588', name: '光伏概念', category: 'concept' },
    ]);
  });

  it('parses Eastmoney ulist.np batch sector quotes including f124 quoteDate', () => {
    const payload = {
      data: {
        diff: [
          {
            f12: 'BK0917',
            f14: '半导体概念',
            f2: 2086.73,
            f3: 15.0,
            f6: 278657630942,
            f104: 188,
            f105: 0,
            f124: 1795765197, // 2026-11-27 in Asia/Shanghai
          },
          { f12: 'BK0475', f14: '银行Ⅱ', f2: '-', f3: '-', f6: '-', f104: '-', f105: '-' },
        ],
      },
    };
    const quotes = parseSectorBatchQuotes(payload);
    expect(quotes['BK0917']).toEqual({
      code: 'BK0917',
      name: '半导体概念',
      price: 2086.73,
      changePct: 15,
      amountYuan: 278657630942,
      upCount: 188,
      downCount: 0,
      quoteDate: '2026-11-27',
    });
    expect(quotes['BK0475']).toEqual({
      code: 'BK0475',
      name: '银行Ⅱ',
      price: null,
      changePct: null,
      amountYuan: null,
      upCount: null,
      downCount: null,
      quoteDate: null,
    });
  });

  it('parses daily K-line % changes sorted chronologically', () => {
    const payload = {
      data: {
        klines: [
          '2026-11-25,1939.18,1827.66,1964.41,1827.66,30162643,178810010992.00,6.89,-7.97',
          '2026-11-26,1858.69,1814.52,1871.08,1784.77,28136491,159687751405.00,4.72,-0.72',
          '2026-11-27,1829.59,2086.73,2087.23,1827.21,46620807,278657630942.00,14.33,15.00',
        ],
      },
    };
    expect(parseSectorKlineChanges(payload)).toEqual([
      { date: '2026-11-25', changePct: -7.97 },
      { date: '2026-11-26', changePct: -0.72 },
      { date: '2026-11-27', changePct: 15 },
    ]);
  });

  it('parses FundMNRank sector funds with deduplication and nullable returns', () => {
    const payload = {
      Datas: [
        {
          FCODE: '025686',
          SHORTNAME: '国泰半导体制造精选混合发起A',
          FSRQ: '2026-11-27',
          DWJZ: '1.5686',
          RZDF: '18.16',
          SYL_Y: '14.61',
          SYL_1N: '68.90',
        },
        {
          FCODE: '025686',
          SHORTNAME: '重复项',
          FSRQ: '2026-11-27',
          DWJZ: '1.5686',
          RZDF: '18.16',
        },
        {
          FCODE: '005827',
          SHORTNAME: '易方达蓝筹精选混合',
          FSRQ: '2026-11-27',
          DWJZ: '1.3711',
          RZDF: '--',
          SYL_Y: '-1.20',
          SYL_1N: '--',
        },
      ],
    };
    expect(parseSectorFundRank(payload)).toEqual([
      {
        code: '025686',
        name: '国泰半导体制造精选混合发起A',
        nav: 1.5686,
        navDate: '2026-11-27',
        dayChangePct: 18.16,
        monthChangePct: 14.61,
        yearChangePct: 68.9,
      },
      {
        code: '005827',
        name: '易方达蓝筹精选混合',
        nav: 1.3711,
        navDate: '2026-11-27',
        dayChangePct: null,
        monthChangePct: -1.2,
        yearChangePct: null,
      },
    ]);
  });

  it('falls back to keyword fund search + batch NAV when TOPICAL returns empty, strips stacked suffixes, filters "--", and sorts by RZDF', async () => {
    let seenQuery = '';
    const mockFetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('FundMNRank')) {
        return new Response(JSON.stringify({ Datas: [], TotalCount: 0 }), { status: 200 });
      }
      if (url.includes('FundSearchAPI')) {
        seenQuery = decodeURIComponent(url.split('key=')[1] ?? '');
        return new Response(
          JSON.stringify({
            ErrCode: 0,
            Datas: [
              {
                CODE: '011598',
                NAME: '低涨幅半导体基金',
                CATEGORY: 700,
                FundBaseInfo: { DWJZ: '1.1000', FSRQ: '--' },
              },
              {
                CODE: '011599',
                NAME: '国联安半导体主题',
                CATEGORY: 700,
                FundBaseInfo: { DWJZ: '1.2345', FSRQ: '2026-11-27' },
              },
            ],
          }),
          { status: 200 }
        );
      }
      if (url.includes('FundMNFInfo')) {
        return new Response(
          JSON.stringify({
            Datas: [
              {
                FCODE: '011598',
                SHORTNAME: '低涨幅半导体基金',
                PDATE: '--',
                NAV: '1.1000',
                NAVCHGRT: '2.10',
              },
              {
                FCODE: '011599',
                SHORTNAME: '国联安半导体主题',
                PDATE: '2026-11-27',
                NAV: '1.2345',
                NAVCHGRT: '9.85',
              },
            ],
          }),
          { status: 200 }
        );
      }
      return new Response('not found', { status: 404 });
    }) as unknown as typeof fetch;

    const funds = await fetchSectorFunds('BK1036', '半导体概念Ⅱ', 'RZDF', 30, mockFetch);
    expect(seenQuery).toBe('半导体');
    expect(funds).toEqual([
      {
        code: '011599',
        name: '国联安半导体主题',
        nav: 1.2345,
        navDate: '2026-11-27',
        dayChangePct: 9.85,
        monthChangePct: null,
        yearChangePct: null,
      },
      {
        code: '011598',
        name: '低涨幅半导体基金',
        nav: 1.1,
        navDate: '',
        dayChangePct: 2.1,
        monthChangePct: null,
        yearChangePct: null,
      },
    ]);
  });

  it('maps Eastmoney index secids to Tencent symbols and leaves Eastmoney-only BK codes null', () => {
    expect(secidToTencentSymbol('2.H30184')).toBe('csH30184');
    expect(secidToTencentSymbol('2.930713')).toBe('cs930713');
    expect(secidToTencentSymbol('0.399997')).toBe('sz399997');
    expect(secidToTencentSymbol('1.000807')).toBe('sh000807');
    expect(secidToTencentSymbol('90.BK0917')).toBeNull();
  });

  it('parses Tencent qt.gtimg.cn batch index quotes into SectorQuoteItem map', () => {
    const line = [
      '65', '半导体', 'H30184', '10862.94', '10138.15', '10303.20',
      '28950372', '0', '0', '0', '0', '0', '0', '0', '0', '0', '0', '0', '0', '0',
      '0', '0', '0', '0', '0', '0', '0', '0', '0', '',
      '20261130141950', '724.79', '7.15', '10887.75', '10141.16',
      '10862.94/28950372/247360458841', '28950372', '24736045.88',
    ].join('~');
    const raw = `v_csH30184="${line}";\n`;
    const map = parseTencentSectorBatchQuotes(raw, new Map([['csH30184', 'BK0917']]));
    expect(map['BK0917']).toEqual({
      code: 'BK0917',
      name: '半导体',
      price: 10862.94,
      changePct: 7.15,
      amountYuan: 247360458841,
      upCount: null,
      downCount: null,
      quoteDate: '2026-11-30',
    });
  });

  it('fetches index-backed sector quotes via Tencent qt.gtimg.cn without calling Eastmoney push2', async () => {
    const calledUrls: string[] = [];
    const line = [
      '65', 'Semiconductor', 'H30184', '10862.94', '10138.15', '10303.20',
      '28950372', '0', '0', '0', '0', '0', '0', '0', '0', '0', '0', '0', '0', '0',
      '0', '0', '0', '0', '0', '0', '0', '0', '0', '',
      '20261130141950', '724.79', '7.15', '10887.75', '10141.16',
      '10862.94/28950372/247360458841', '28950372', '24736045.88',
    ].join('~');
    const mockFetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      calledUrls.push(url);
      if (url.includes('qt.gtimg.cn')) {
        return new Response(`v_csH30184="${line}";\n`, { status: 200 });
      }
      throw new Error('unexpected eastmoney call');
    }) as unknown as typeof fetch;

    const result = await fetchSectorQuotes(
      [{ code: 'BK0917', name: '半导体', category: 'hot', quoteSecid: '2.H30184' }],
      mockFetch
    );
    expect(calledUrls).toHaveLength(1);
    expect(calledUrls[0]).toContain('https://qt.gtimg.cn/q=csH30184');
    expect(result['BK0917']?.changePct).toBe(7.15);
  });

  it('falls back to pushguest.eastmoney.com when push2.eastmoney.com drops connection for BK-only targets', async () => {
    const calledUrls: string[] = [];
    const mockFetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      calledUrls.push(url);
      if (url.includes('push2.eastmoney.com')) {
        throw new TypeError('Failed to fetch');
      }
      if (url.includes('pushguest.eastmoney.com')) {
        return new Response(
          JSON.stringify({
            data: {
              diff: [{ f12: 'BK1234', f13: 90, f14: '测试板块', f2: 1000, f3: 2.5, f6: 1e9 }],
            },
          }),
          { status: 200 }
        );
      }
      throw new Error('unexpected url');
    }) as unknown as typeof fetch;

    const result = await fetchSectorQuotes(['BK1234'], mockFetch);
    expect(calledUrls.some((u) => u.includes('pushguest.eastmoney.com'))).toBe(true);
    expect(result['BK1234']?.changePct).toBe(2.5);
  });

  it('retries fetchSectorKlineHistory once on transient network failure', async () => {
    let attempts = 0;
    const mockFetch = vi.fn(async () => {
      attempts += 1;
      if (attempts === 1) throw new TypeError('Failed to fetch');
      return new Response(
        JSON.stringify({
          data: {
            klines: ['2026-11-30,100,105,106,99,1000,100000,7.0,5.0'],
          },
        }),
        { status: 200 }
      );
    }) as unknown as typeof fetch;

    const rows = await fetchSectorKlineHistory('2.H30184', 15, mockFetch);
    expect(attempts).toBe(2);
    expect(rows).toEqual([{ date: '2026-11-30', changePct: 5 }]);
  });
});

describe('computeSectorStreakDays & formatStreakLabel', () => {
  it('replaces today candle with live changePct when kline already includes todayDate', () => {
    const history = [
      { date: '2026-11-24', changePct: -1.2 },
      { date: '2026-11-25', changePct: 1.5 },
      { date: '2026-11-26', changePct: 2.3 },
      { date: '2026-11-27', changePct: -0.5 }, // stale intraday kline
    ];
    // Live turned positive -> 3 consecutive up days (25, 26, 27)
    expect(
      computeSectorStreakDays(history, 1.8, { todayDate: '2026-11-27', marketStatus: 'trading' })
    ).toBe(3);

    // Live turned negative -> 1 consecutive down day
    expect(
      computeSectorStreakDays(history, -0.4, { todayDate: '2026-11-27', marketStatus: 'trading' })
    ).toBe(-1);
  });

  it('appends live today changePct during trading/lunch_break when kline ends yesterday, but not on closed/holiday', () => {
    const history = [
      { date: '2026-11-25', changePct: -1.0 },
      { date: '2026-11-26', changePct: 2.0 },
    ];
    // Intraday on 2026-11-27 with positive live change -> 2 up days
    expect(
      computeSectorStreakDays(history, 0.9, { todayDate: '2026-11-27', marketStatus: 'trading' })
    ).toBe(2);
    expect(
      computeSectorStreakDays(history, 0.9, { todayDate: '2026-11-27', marketStatus: 'lunch_break' })
    ).toBe(2);

    // Closed weekend (2026-11-28): live changePct is from 2026-11-26's close, must NOT double-count!
    expect(
      computeSectorStreakDays(history, 2.0, { todayDate: '2026-11-28', marketStatus: 'closed' })
    ).toBe(1);
    expect(
      computeSectorStreakDays(history, 2.0, { todayDate: '2026-11-28', marketStatus: 'holiday' })
    ).toBe(1);

    // Pre-open (09:15-09:29) stale yesterday f3 (liveQuoteDate=2026-11-26 < todayDate=2026-11-27):
    // must NOT append yesterday's f3 as today (+2 would be fake!)
    expect(
      computeSectorStreakDays(history, 2.0, {
        todayDate: '2026-11-27',
        marketStatus: 'trading',
        liveQuoteDate: '2026-11-26',
      })
    ).toBe(1);

    // Empty kline history (loading or kline failed) must NEVER fabricate +1/-1 during trading
    expect(
      computeSectorStreakDays([], 3.5, {
        todayDate: '2026-11-27',
        marketStatus: 'trading',
        liveQuoteDate: '2026-11-27',
      })
    ).toBeNull();
  });

  it('handles flat (0%), negative streaks, and empty data cleanly', () => {
    expect(
      computeSectorStreakDays(
        [
          { date: '2026-11-25', changePct: 2.0 },
          { date: '2026-11-26', changePct: 0 },
        ],
        null,
        { todayDate: '2026-11-26', marketStatus: 'closed' }
      )
    ).toBe(0);

    expect(
      computeSectorStreakDays(
        [
          { date: '2026-11-24', changePct: 1.0 },
          { date: '2026-11-25', changePct: -0.5 },
          { date: '2026-11-26', changePct: -2.1 },
        ],
        null,
        { todayDate: '2026-11-26', marketStatus: 'closed' }
      )
    ).toBe(-2);

    expect(
      computeSectorStreakDays([], null, { todayDate: '2026-11-27', marketStatus: 'closed' })
    ).toBeNull();

    expect(formatStreakLabel(3)).toBe('连涨3天');
    expect(formatStreakLabel(-2)).toBe('连跌2天');
    expect(formatStreakLabel(0)).toBe('平');
    expect(formatStreakLabel(null)).toBe('--');
  });
});

describe('buildSectorOverviewItems sorting', () => {
  const presets = [
    { code: 'BK0917', name: '半导体', category: 'hot' as const },
    { code: 'BK0800', name: '人工智能', category: 'hot' as const },
    { code: 'BK0547', name: '黄金', category: 'hot' as const },
    { code: 'BK0475', name: '银行', category: 'hot' as const },
  ];
  const quotesMap = {
    BK0917: { code: 'BK0917', name: '半导体概念', price: 2000, changePct: 5.0, amountYuan: 1e11, upCount: 100, downCount: 5 },
    BK0800: { code: 'BK0800', name: '人工智能', price: 1500, changePct: 2.0, amountYuan: 8e10, upCount: 80, downCount: 10 },
    BK0547: { code: 'BK0547', name: '黄金概念', price: 1200, changePct: -1.5, amountYuan: 3e10, upCount: 10, downCount: 30 },
  };
  const historyMap = {
    BK0917: [
      { date: '2026-11-26', changePct: -0.5 },
      { date: '2026-11-27', changePct: 5.0 },
    ], // streak +1
    BK0800: [
      { date: '2026-11-25', changePct: 1.0 },
      { date: '2026-11-26', changePct: 1.2 },
      { date: '2026-11-27', changePct: 2.0 },
    ], // streak +3
    BK0547: [
      { date: '2026-11-26', changePct: -1.0 },
      { date: '2026-11-27', changePct: -1.5 },
    ], // streak -2
  };

  it('sorts by change_desc, change_asc, streak_desc, streak_asc with nulls last', () => {
    const opts = { todayDate: '2026-11-27', marketStatus: 'closed' as const };
    expect(
      buildSectorOverviewItems(presets, quotesMap, historyMap, { ...opts, sortMode: 'change_desc' }).map(
        (i) => i.code
      )
    ).toEqual(['BK0917', 'BK0800', 'BK0547', 'BK0475']);

    expect(
      buildSectorOverviewItems(presets, quotesMap, historyMap, { ...opts, sortMode: 'change_asc' }).map(
        (i) => i.code
      )
    ).toEqual(['BK0547', 'BK0800', 'BK0917', 'BK0475']);

    expect(
      buildSectorOverviewItems(presets, quotesMap, historyMap, { ...opts, sortMode: 'streak_desc' }).map(
        (i) => i.code
      )
    ).toEqual(['BK0800', 'BK0917', 'BK0547', 'BK0475']);

    expect(
      buildSectorOverviewItems(presets, quotesMap, historyMap, { ...opts, sortMode: 'streak_asc' }).map(
        (i) => i.code
      )
    ).toEqual(['BK0547', 'BK0917', 'BK0800', 'BK0475']);
  });
});
