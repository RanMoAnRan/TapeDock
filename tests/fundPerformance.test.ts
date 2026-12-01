import { describe, it, expect, vi } from 'vitest';
import {
  parseBenchmarkCloses,
  parseFundNetDiagram,
  parseSectorSuggestSecid,
  resolveSectorSecidByName,
} from '../src/providers/fundCharts';
import {
  buildFundPerformanceSeries,
  inferDominantThemeFromHoldings,
  matchBuiltinSectorCode,
} from '../src/lib/fundPerformance';
import { parseEastmoneyIntraday } from '../src/providers/tencent';

describe('fundCharts provider parsers', () => {
  it('parses FundMNNetDiagram chronologically with nav and daily changePct', () => {
    const payload = {
      Datas: [
        { FSRQ: '2026-10-28', DWJZ: '1.3806', JZZZL: '0.52', LJJZ: '1.3806' },
        { FSRQ: '2026-10-27', DWJZ: '1.3734', JZZZL: '-0.86', LJJZ: '1.3734' },
        { FSRQ: '2026-10-29', DWJZ: '1.3632', JZZZL: '--', LJJZ: '1.3632' },
      ],
    };
    expect(parseFundNetDiagram(payload)).toEqual([
      { date: '2026-10-27', nav: 1.3734, accNav: 1.3734, changePct: -0.86 },
      { date: '2026-10-28', nav: 1.3806, accNav: 1.3806, changePct: 0.52 },
      { date: '2026-10-29', nav: 1.3632, accNav: 1.3632, changePct: null },
    ]);
  });

  it('parses benchmark daily closes from Eastmoney kline payload', () => {
    const payload = {
      data: {
        klines: [
          '2026-10-27,3900.0,4000.0,4010.0,3890.0,100,1000,1.0',
          '2026-10-28,4000.0,4040.0,4050.0,3990.0,100,1000,1.0',
        ],
      },
    };
    expect(parseBenchmarkCloses(payload)).toEqual([
      { date: '2026-10-27', close: 4000 },
      { date: '2026-10-28', close: 4040 },
    ]);
  });

  it('prefers official CSI/CNI index over BK sector and skips total-return R variants in searchapi results', () => {
    const payload = {
      QuotationCodeTable: {
        Data: [
          { Code: '98014801', Name: '电力设备R', Classify: 'Index', MktNum: '0', QuoteID: '0.98014801' },
          { Code: 'BK1200', Name: '电力设备', Classify: 'BK', MktNum: '90', QuoteID: '90.BK1200' },
          { Code: '980148', Name: '电力设备', Classify: 'Index', MktNum: '0', QuoteID: '0.980148' },
        ],
      },
    };
    expect(parseSectorSuggestSecid(payload)).toEqual({
      secid: '0.980148',
      name: '电力设备',
      kind: 'index',
    });

    // Falls back to BK only when no official index exists
    const bkOnly = {
      QuotationCodeTable: {
        Data: [
          { Code: 'BK1201', Name: '电子', Classify: 'BK', MktNum: '90', QuoteID: '90.BK1201' },
        ],
      },
    };
    expect(parseSectorSuggestSecid(bkOnly)).toEqual({
      secid: '90.BK1201',
      name: '电子',
      kind: 'sector',
    });
  });

  it('resolves builtin sectors to CSI/CNI official indices without network and queries searchapi for unknown sectors', async () => {
    expect(matchBuiltinSectorCode('半导体Ⅱ')).toEqual({
      code: 'BK0917',
      name: '半导体',
      quoteSecid: '2.H30184',
    });
    expect(matchBuiltinSectorCode('医药生物')).toEqual({
      code: 'BK0465',
      name: '医药生物',
      quoteSecid: '1.000808',
    });
    expect(matchBuiltinSectorCode('人形机器人')).toEqual({
      code: 'BK0900',
      name: '机器人',
      quoteSecid: '2.H30590',
    });
    expect(matchBuiltinSectorCode('芯片概念')).toEqual({
      code: 'BK0917',
      name: '半导体',
      quoteSecid: '2.H30184',
    });
    expect(matchBuiltinSectorCode('冷门未知板块')).toBeNull();

    const mockFetch = vi.fn(async () =>
      new Response(
        JSON.stringify({
          QuotationCodeTable: {
            Data: [
              { Code: '000932', Name: '中证消费', Classify: 'Index', MktNum: '1', QuoteID: '1.000932' },
              { Code: 'BK0477', Name: '酿酒行业', Classify: 'BK', MktNum: '90', QuoteID: '90.BK0477' },
            ],
          },
        }),
        { status: 200 }
      )
    ) as unknown as typeof fetch;

    const hitBuiltin = await resolveSectorSecidByName('半导体', mockFetch);
    expect(hitBuiltin).toEqual({
      secid: '2.H30184',
      name: '半导体',
      kind: 'index',
      sourceSectorName: '半导体',
    });
    expect(mockFetch).not.toHaveBeenCalled();

    const hitRemote = await resolveSectorSecidByName('冷门未知板块', mockFetch);
    expect(hitRemote).toEqual({
      secid: '1.000932',
      name: '中证消费',
      kind: 'index',
      sourceSectorName: '冷门未知板块',
    });
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });

  it('suppresses unreliable avgPrice for 90.BKxxxx and Eastmoney CSI/CNI index secids', () => {
    const payload = {
      data: {
        name: '指数',
        preClose: 2000,
        trends: ['2026-11-27 09:30,2010,2020,2025,2005,1000,1000000,2015'],
      },
    };
    expect(parseEastmoneyIntraday(payload, '90.BK0917', 1700000000000).points[0].avgPrice).toBeNull();
    expect(parseEastmoneyIntraday(payload, '1.000300', 1700000000000).points[0].avgPrice).toBeNull();
    expect(parseEastmoneyIntraday(payload, '0.399006', 1700000000000).points[0].avgPrice).toBeNull();
    expect(parseEastmoneyIntraday(payload, '2.H30184', 1700000000000).points[0].avgPrice).toBeNull();
    expect(parseEastmoneyIntraday(payload, '2.930713', 1700000000000).points[0].avgPrice).toBeNull();
    expect(parseEastmoneyIntraday(payload, '0.980148', 1700000000000).points[0].avgPrice).toBeNull();
  });

  it('falls back to Index QuoteID in searchapi suggest when no BK entry exists', () => {
    const payload = {
      QuotationCodeTable: {
        Data: [
          { Code: '000300', Name: '沪深300', Classify: 'Index', MktNum: '1', QuoteID: '1.000300' },
        ],
      },
    };
    expect(parseSectorSuggestSecid(payload)).toEqual({
      secid: '1.000300',
      name: '沪深300',
      kind: 'index',
    });
  });
});

describe('buildFundPerformanceSeries', () => {
  it('compounds JZZZL to stay accurate across dividend ex-dates and aligns CSI300 with forward-fill', () => {
    // Day 2 has a big dividend drop in DWJZ (1.00 -> 0.80) while true dividend-adjusted JZZZL is +2.0%
    const navItems = [
      { date: '2026-10-27', nav: 1.0, accNav: 1.0, changePct: 0.5 },
      { date: '2026-10-28', nav: 0.8, accNav: 1.02, changePct: 2.0 },
      { date: '2026-10-29', nav: 0.808, accNav: 1.028, changePct: 1.0 },
      { date: '2026-10-30', nav: 0.8, accNav: 1.02, changePct: -0.99 },
    ];
    // CSI300 missing 2026-10-29 (e.g. QDII holiday mismatch) -> should forward-fill 2026-10-28's 4080
    const benchmark = [
      { date: '2026-10-26', close: 3980 },
      { date: '2026-10-27', close: 4000 },
      { date: '2026-10-28', close: 4080 },
      { date: '2026-10-30', close: 4040 },
    ];

    const series = buildFundPerformanceSeries('005827', 'y', navItems, benchmark);
    expect(series.points).toHaveLength(4);
    expect(series.points[0].fundReturnPct).toBeCloseTo(0, 5);
    expect(series.points[1].fundReturnPct).toBeCloseTo(2.0, 4); // NOT -20%!
    expect(series.points[2].fundReturnPct).toBeCloseTo(3.02, 4); // (1.02 * 1.01 - 1) * 100
    expect(series.points[0].benchmarkReturnPct).toBeCloseTo(0, 5);
    expect(series.points[1].benchmarkReturnPct).toBeCloseTo(2.0, 4);
    expect(series.points[2].benchmarkReturnPct).toBeCloseTo(2.0, 4); // forward-filled!
    expect(series.points[3].benchmarkReturnPct).toBeCloseTo(1.0, 4);
    expect(series.fundTotalReturnPct).toBeCloseTo(series.points[3].fundReturnPct, 4);
    expect(series.benchmarkTotalReturnPct).toBeCloseTo(1.0, 4);
  });

  it('omits benchmark instead of mid-range zeroing when benchmark starts >7 days after fund start, and guards dirty JZZZL <= -100', () => {
    const navItems = [
      { date: '2023-01-03', nav: 1.0, accNav: 1.0, changePct: 0.2 },
      { date: '2023-02-01', nav: 1.1, accNav: 1.1, changePct: null }, // falls back to DWJZ ratio (+10%)
      { date: '2023-06-01', nav: 1.21, accNav: 1.21, changePct: -120 }, // dirty <= -100 -> fall back to DWJZ (+10%)
    ];
    const lateBenchmark = [
      { date: '2023-06-01', close: 4000 },
      { date: '2023-06-02', close: 4100 },
    ];

    const series = buildFundPerformanceSeries('005827', '3n', navItems, lateBenchmark);
    expect(series.points.every((p) => p.benchmarkReturnPct === null)).toBe(true);
    expect(series.benchmarkTotalReturnPct).toBeNull();
    expect(series.points[1].fundReturnPct).toBeCloseTo(10, 4);
    expect(series.points[2].fundReturnPct).toBeCloseTo(21, 4);
  });

  it('handles empty nav list cleanly without NaN', () => {
    const empty = buildFundPerformanceSeries('005827', '3y', [], []);
    expect(empty.points).toEqual([]);
    expect(empty.fundTotalReturnPct).toBeNull();
    expect(empty.benchmarkTotalReturnPct).toBeNull();
  });
});

describe('inferDominantThemeFromHoldings', () => {
  it('detects shared theme (e.g. 017994 -> 机器人) across top holdings split across legacy Shenwan industries', () => {
    const holdingBoards = [
      {
        weightPct: 10.14,
        boards: [
          { code: 'BK0596', name: '融资融券' },
          { code: 'BK1689', name: '基金减仓' },
          { code: 'BK1713', name: '科技风格' },
          { code: 'BK1737', name: '回购计划' },
          { code: 'BK1184', name: '人形机器人' },
          { code: 'BK1090', name: '机器人概念' },
          { code: 'BK1211', name: '汽车' },
        ],
      },
      {
        weightPct: 9.32,
        boards: [
          { code: 'BK0596', name: '融资融券' },
          { code: 'BK1184', name: '人形机器人' },
          { code: 'BK1090', name: '机器人概念' },
          { code: 'BK1211', name: '汽车' },
        ],
      },
      {
        weightPct: 8.54,
        boards: [
          { code: 'BK0596', name: '融资融券' },
          { code: 'BK1184', name: '人形机器人' },
          { code: 'BK1090', name: '机器人概念' },
          { code: 'BK1201', name: '电子' },
        ],
      },
      {
        weightPct: 7.73,
        boards: [
          { code: 'BK0596', name: '融资融券' },
          { code: 'BK1184', name: '人形机器人' },
          { code: 'BK1201', name: '电子' },
        ],
      },
      {
        weightPct: 6.03,
        boards: [
          { code: 'BK0596', name: '融资融券' },
          { code: 'BK1184', name: '人形机器人' },
          { code: 'BK1200', name: '电力设备' },
        ],
      },
    ];

    const theme = inferDominantThemeFromHoldings(holdingBoards);
    expect(theme).toEqual({
      secid: '2.H30590',
      name: '机器人',
      kind: 'index',
      sourceSectorName: '机器人',
      matchedCount: 5,
      matchedWeightPct: 41.76,
    });
  });

  it('returns null when holdings have no shared theme consensus', () => {
    const dispersed = [
      { weightPct: 8, boards: [{ code: 'BK0896', name: '白酒' }] },
      { weightPct: 8, boards: [{ code: 'BK0475', name: '银行' }] },
      { weightPct: 8, boards: [{ code: 'BK0917', name: '半导体概念' }] },
      { weightPct: 8, boards: [{ code: 'BK0547', name: '黄金概念' }] },
    ];
    expect(inferDominantThemeFromHoldings(dispersed)).toBeNull();
  });
});
