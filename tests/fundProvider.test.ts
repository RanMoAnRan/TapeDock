import { describe, it, expect, vi } from 'vitest';
import {
  fetchFundMeta,
  fetchHoldingLiveQuotes,
  holdingSecidToTencentSymbol,
  parseEastmoneyFundFallbackSearch,
  parseFundAssetAllocation,
  parseFundBatchNav,
  parseFundHoldingsPosition,
  parseFundNavHistory,
  parseFundSuggestSearch,
  parseFundTrackingIndex,
  parseHoldingLiveQuotes,
  parseTencentHoldingLiveQuotes,
  searchFundsWithFallback,
} from '../src/providers/fund';

describe('fund search parsers and fallback', () => {
  it('parses Eastmoney fundsuggest payload and keeps only 6-digit fund items', () => {
    const payload = {
      ErrCode: 0,
      Datas: [
        {
          CODE: '005827',
          NAME: '易方达蓝筹精选混合',
          JP: 'YFDLCJXHH',
          CATEGORY: 700,
          FundBaseInfo: {
            FTYPE: '混合型-偏股',
            JJGS: '易方达基金',
            DWJZ: 1.3711,
            FSRQ: '2026-11-27',
          },
        },
        {
          CODE: '600519',
          NAME: '贵州茅台',
          JP: 'GZMT',
          CATEGORY: 100,
        },
        {
          CODE: '000001',
          NAME: '缺分类条目',
          JP: 'QFL',
        },
      ],
    };

    const items = parseFundSuggestSearch(payload);
    expect(items).toEqual([
      {
        code: '005827',
        name: '易方达蓝筹精选混合',
        pinyin: 'YFDLCJXHH',
        type: '混合型-偏股',
        company: '易方达基金',
        latestNav: 1.3711,
        navDate: '2026-11-27',
      },
    ]);
  });

  it('falls back to Eastmoney searchapi when fundsuggest fails and filters to OTCFUND', async () => {
    const fallbackPayload = {
      QuotationCodeTable: {
        Data: [
          {
            Code: '005827',
            Name: '易方达蓝筹精选混合',
            PinYin: 'YFDLCJXHH',
            Classify: 'OTCFUND',
            MktNum: '150',
            SecurityTypeName: '基金',
          },
          {
            Code: '600519',
            Name: '贵州茅台',
            PinYin: 'GZMT',
            Classify: 'AStock',
            MktNum: '1',
            SecurityTypeName: '沪A',
          },
        ],
      },
    };

    expect(parseEastmoneyFundFallbackSearch(fallbackPayload)).toHaveLength(1);

    const mockFetch = vi
      .fn()
      .mockRejectedValueOnce(new Error('fundsuggest down'))
      .mockResolvedValueOnce({
        ok: true,
        json: async () => fallbackPayload,
      });

    const res = await searchFundsWithFallback('005827', mockFetch as unknown as typeof fetch);
    expect(res.source).toBe('eastmoney');
    expect(res.items).toEqual([
      {
        code: '005827',
        name: '易方达蓝筹精选混合',
        pinyin: 'YFDLCJXHH',
        type: '基金',
        company: '',
        latestNav: null,
        navDate: '',
      },
    ]);

    const errCodeFetch = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ ErrCode: 1001, ErrMsg: 'busy', Datas: [] }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => fallbackPayload,
      });

    const res2 = await searchFundsWithFallback('005827', errCodeFetch as unknown as typeof fetch);
    expect(res2.source).toBe('eastmoney');
    expect(res2.items).toHaveLength(1);
  });
});

describe('fund NAV, holdings, allocation, live quotes, and history parsers', () => {
  it('parses FundMNFInfo batch official NAVs', () => {
    const payload = {
      Datas: [
        {
          FCODE: '005827',
          SHORTNAME: '易方达蓝筹精选混合',
          PDATE: '2026-11-27',
          NAV: '1.3711',
          ACCNAV: '1.3711',
          NAVCHGRT: '2.62',
        },
        {
          FCODE: '110006',
          SHORTNAME: '易方达货币A',
          PDATE: '2026-11-27',
          NAV: '1.0000',
          ACCNAV: '--',
          NAVCHGRT: '--',
        },
      ],
    };

    const items = parseFundBatchNav(payload);
    expect(items).toEqual([
      {
        code: '005827',
        name: '易方达蓝筹精选混合',
        nav: 1.3711,
        accNav: 1.3711,
        navChangePct: 2.62,
        navDate: '2026-11-27',
      },
      {
        code: '110006',
        name: '易方达货币A',
        nav: 1,
        accNav: null,
        navChangePct: null,
        navDate: '2026-11-27',
      },
    ]);
  });

  it('parses mixed A/HK/US holdings and ETF feeder metadata', () => {
    const mixed = parseFundHoldingsPosition(
      {
        Datas: {
          fundStocks: [
            {
              GPDM: '600519',
              GPJC: '贵州茅台',
              JZBL: '6.37',
              TEXCH: '1',
              NEWTEXCH: '1',
              INDEXNAME: '食品饮料',
              PCTNVCHGTYPE: '增持',
              PCTNVCHG: '0.75',
            },
            {
              GPDM: '00700',
              GPJC: '腾讯控股',
              JZBL: '6.06',
              TEXCH: '5',
              NEWTEXCH: '116',
              INDEXNAME: '传媒',
              PCTNVCHGTYPE: '增持',
              PCTNVCHG: '0.34',
            },
            {
              GPDM: 'NVDA',
              GPJC: '英伟达',
              JZBL: '8.66',
              TEXCH: '7',
              NEWTEXCH: '105',
              INDEXNAME: '--',
              PCTNVCHGTYPE: '新增',
              PCTNVCHG: '--',
            },
          ],
          ETFCODE: null,
          ETFSHORTNAME: null,
        },
        Expansion: '2026-09-30',
      },
      '005827'
    );

    expect(mixed.reportDate).toBe('2026-09-30');
    expect(mixed.holdings).toHaveLength(3);
    expect(mixed.holdings[0]).toMatchObject({
      secid: '1.600519',
      stockSymbol: 'sh600519',
      marketTag: '',
      industryName: '食品饮料',
      weightPct: 6.37,
    });
    expect(mixed.holdings[1]).toMatchObject({
      secid: '116.00700',
      stockSymbol: null,
      marketTag: '港',
      industryName: '传媒',
    });
    expect(mixed.holdings[2]).toMatchObject({
      secid: '105.NVDA',
      stockSymbol: null,
      marketTag: '美',
      industryName: '',
      changeDelta: null,
    });

    const feeder = parseFundHoldingsPosition(
      {
        Datas: {
          fundStocks: [],
          ETFCODE: '518880',
          ETFSHORTNAME: '黄金ETF华安',
        },
        Expansion: '2026-09-30',
      },
      '000216'
    );
    expect(feeder.etfCode).toBe('518880');
    expect(feeder.etfSecid).toBe('1.518880');
    expect(feeder.etfStockSymbol).toBe('sh518880');
  });

  it('throws on HTTP 200 error envelope or null Datas in parseFundHoldingsPosition to avoid cache poisoning', () => {
    expect(() =>
      parseFundHoldingsPosition({ ErrCode: 1001, ErrMsg: 'rate limited', Datas: null }, '005827')
    ).toThrow();
    expect(() =>
      parseFundHoldingsPosition({ ErrCode: 0, Datas: null }, '005827')
    ).toThrow();
  });

  it('parses tracking index name and fetches detail info only when holdings have no industry names', async () => {
    expect(parseFundTrackingIndex({ Datas: { INDEXNAME: '黄金9999' } })).toBe('黄金9999');
    expect(parseFundTrackingIndex({ Datas: { INDEXNAME: '--' } })).toBeNull();
    expect(parseFundTrackingIndex({ Datas: null })).toBeNull();

    const feederFetch = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          Datas: { fundStocks: [], ETFCODE: '518880', ETFSHORTNAME: '黄金ETF华安' },
          Expansion: '2026-09-30',
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ Datas: [{ GP: '0.00', JJ: '94.50' }] }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ Datas: { INDEXNAME: '黄金9999' } }),
      });

    const feederMeta = await fetchFundMeta('000216', feederFetch as unknown as typeof fetch);
    expect(feederMeta.trackingIndexName).toBe('黄金9999');
    expect(feederFetch).toHaveBeenCalledTimes(3);

    const stockFundFetch = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          Datas: {
            fundStocks: [
              { GPDM: '600519', GPJC: '贵州茅台', JZBL: '6.37', NEWTEXCH: '1', INDEXNAME: '食品饮料' },
            ],
            ETFCODE: null,
            ETFSHORTNAME: null,
          },
          Expansion: '2026-09-30',
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ Datas: [{ GP: '87.05', JJ: '--' }] }),
      });

    const stockMeta = await fetchFundMeta('005827', stockFundFetch as unknown as typeof fetch);
    expect(stockMeta.trackingIndexName).toBeNull();
    expect(stockFundFetch).toHaveBeenCalledTimes(2);
  });

  it('parses asset allocation, push2 holding quotes with f124 dates, and NAV history', () => {
    expect(
      parseFundAssetAllocation({
        Datas: [{ FSRQ: '2026-09-30', GP: '87.05', JJ: '--' }],
      })
    ).toEqual({ stockRatioPct: 87.05, fundRatioPct: null });

    const quotes = parseHoldingLiveQuotes({
      data: {
        diff: [
          { f2: 1472.36, f3: 0.23, f4: 3.36, f12: '600519', f13: 1, f14: '贵州茅台', f124: 1795767114 },
          { f2: 149.3, f3: -3.91, f4: -6.08, f12: 'NVDA', f13: 105, f14: '英伟达', f124: 1795640400 },
          { f2: '-', f3: '-', f4: '-', f12: '000001', f13: 0, f14: '停牌股', f124: 1795767114 },
        ],
      },
    });
    expect(quotes['1.600519']).toMatchObject({
      price: 1472.36,
      changePct: 0.23,
      quoteDate: '2026-11-27',
    });
    expect(quotes['105.NVDA']).toMatchObject({
      price: 149.3,
      changePct: -3.91,
      quoteDate: '2026-11-25',
    });
    expect(quotes['0.000001']).toBeUndefined();

    const objectDiffQuotes = parseHoldingLiveQuotes({
      data: {
        diff: {
          '0': { f2: 1472.36, f3: 0.23, f4: 3.36, f12: '600519', f13: 1, f14: '贵州茅台', f124: 1795767114 },
        },
      },
    });
    expect(objectDiffQuotes['1.600519']).toMatchObject({
      price: 1472.36,
      changePct: 0.23,
      quoteDate: '2026-11-27',
    });

    const hist = parseFundNavHistory({
      Datas: [
        { FSRQ: '2026-11-27', DWJZ: '1.3711', JZZZL: '2.62', LJJZ: '1.3711' },
        { FSRQ: '2026-11-26', DWJZ: '1.3361', JZZZL: '--', LJJZ: '--' },
      ],
    });
    expect(hist).toEqual([
      { date: '2026-11-27', nav: 1.3711, accNav: 1.3711, changePct: 2.62 },
      { date: '2026-11-26', nav: 1.3361, accNav: null, changePct: null },
    ]);
  });

  it('maps A/ETF/BJ/HK/US holding secids to Tencent symbols', () => {
    expect(holdingSecidToTencentSymbol('1.600519')).toBe('sh600519');
    expect(holdingSecidToTencentSymbol('1.512480')).toBe('sh512480');
    expect(holdingSecidToTencentSymbol('0.300750')).toBe('sz300750');
    expect(holdingSecidToTencentSymbol('0.430047')).toBe('bj430047');
    expect(holdingSecidToTencentSymbol('116.00700')).toBe('hk00700');
    expect(holdingSecidToTencentSymbol('116.700')).toBe('hk00700');
    expect(holdingSecidToTencentSymbol('105.NVDA')).toBe('usNVDA');
    expect(holdingSecidToTencentSymbol('999.UNKNOWN')).toBeNull();
  });

  it('parses Tencent qt.gtimg.cn holding quotes across A, HK, and US timestamp formats', () => {
    const mkLine = (mkt: string, name: string, code: string, price: string, ts: string, chg: string, pct: string) =>
      [
        mkt, name, code, price, '100', '100',
        '1000', '0', '0', '0', '0', '0', '0', '0', '0', '0', '0', '0', '0', '0',
        '0', '0', '0', '0', '0', '0', '0', '0', '0', '',
        ts, chg, pct,
      ].join('~');

    const raw = [
      `v_sh600519="${mkLine('1', '贵州茅台', '600519', '1465.01', '20261130145923', '-7.35', '-0.50')}";`,
      `v_hk00700="${mkLine('100', '腾讯控股', '00700', '359.000', '2026/11/30 14:44:23', '7.000', '1.99')}";`,
      `v_usNVDA="${mkLine('200', '英伟达', 'NVDA.OQ', '150.49', '2026-11-27 13:00:01', '1.19', '0.80')}";`,
    ].join('\n');

    const symToSecid = new Map([
      ['sh600519', '1.600519'],
      ['hk00700', '116.00700'],
      ['usNVDA', '105.NVDA'],
    ]);
    const parsed = parseTencentHoldingLiveQuotes(raw, symToSecid);
    expect(parsed['1.600519']).toMatchObject({
      secid: '1.600519',
      code: '600519',
      marketCode: '1',
      price: 1465.01,
      change: -7.35,
      changePct: -0.5,
      quoteDate: '2026-11-30',
    });
    expect(parsed['116.00700']).toMatchObject({
      secid: '116.00700',
      code: '00700',
      marketCode: '116',
      price: 359,
      change: 7,
      changePct: 1.99,
      quoteDate: '2026-11-30',
    });
    expect(parsed['105.NVDA']).toMatchObject({
      secid: '105.NVDA',
      code: 'NVDA',
      marketCode: '105',
      price: 150.49,
      change: 1.19,
      changePct: 0.8,
      quoteDate: '2026-11-27',
    });
  });

  it('fetches holding live quotes via Tencent qt.gtimg.cn and falls back to Eastmoney pushguest for misses', async () => {
    const calledUrls: string[] = [];
    const line = [
      '1', 'Moutai', '600519', '1465.01', '1472.36', '1470.00',
      '1000', '0', '0', '0', '0', '0', '0', '0', '0', '0', '0', '0', '0', '0',
      '0', '0', '0', '0', '0', '0', '0', '0', '0', '',
      '20261130145923', '-7.35', '-0.50',
    ].join('~');

    const mockFetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      calledUrls.push(url);
      if (url.includes('qt.gtimg.cn')) {
        return new Response(`v_sh600519="${line}";\n`, { status: 200 });
      }
      if (url.includes('push2.eastmoney.com')) {
        throw new TypeError('Failed to fetch');
      }
      if (url.includes('pushguest.eastmoney.com')) {
        return new Response(
          JSON.stringify({
            data: {
              diff: [{ f2: 12.34, f3: 3.21, f4: 0.38, f12: 'EXOTIC', f13: 999, f14: 'Exotic', f124: 1796019470 }],
            },
          }),
          { status: 200 }
        );
      }
      throw new Error('unexpected url');
    }) as unknown as typeof fetch;

    const quotes = await fetchHoldingLiveQuotes(['1.600519', '999.EXOTIC'], mockFetch);
    expect(calledUrls.some((u) => u.includes('https://qt.gtimg.cn/q=sh600519'))).toBe(true);
    expect(calledUrls.some((u) => u.includes('pushguest.eastmoney.com'))).toBe(true);
    expect(quotes['1.600519']?.changePct).toBe(-0.5);
    expect(quotes['999.EXOTIC']?.changePct).toBe(3.21);
  });
});
