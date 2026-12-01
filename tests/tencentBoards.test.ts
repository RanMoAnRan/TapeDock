import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  fetchTencentBoardConstituents,
  fetchTencentBoardIntraday,
  fetchTencentBoardKline,
  parseTencentBoardConstituents,
  resetTencentBoardCatalogCacheForTest,
  resolveTencentBoardCode,
} from '../src/providers/tencentBoards';
import { fetchBoardConstituents, isNoiseBoardName } from '../src/providers/stockBoards';

describe('tencentBoards provider', () => {
  beforeEach(() => {
    resetTencentBoardCatalogCacheForTest();
  });

  it('filters 昨日* and 超跌股 noise boards', () => {
    expect(isNoiseBoardName('昨日高振幅')).toBe(true);
    expect(isNoiseBoardName('昨日高换手')).toBe(true);
    expect(isNoiseBoardName('超跌股')).toBe(true);
    expect(isNoiseBoardName('一般零售')).toBe(false);
  });

  it('resolves industry and concept board names to Tencent pt codes with canonical matching', async () => {
    const mockFetch = vi.fn(async (url: string) => {
      if (url.includes('board_type=hy2')) {
        return {
          ok: true,
          json: async () => ({
            code: 0,
            data: {
              total: 2,
              rank_list: [
                { code: 'pt01801203', name: '一般零售' },
                { code: 'pt01801223', name: '通信服务' },
              ],
            },
          }),
        };
      }
      if (url.includes('board_type=hy&')) {
        return {
          ok: true,
          json: async () => ({
            code: 0,
            data: {
              total: 1,
              rank_list: [{ code: 'pt01801770', name: '通信' }],
            },
          }),
        };
      }
      return {
        ok: true,
        json: async () => ({
          code: 0,
          data: {
            total: 2,
            rank_list: [
              { code: 'pt02GN2242', name: '空心杯电机' },
              { code: 'pt02GN1234', name: '小红书' },
            ],
          },
        }),
      };
    });

    expect(
      await resolveTencentBoardCode('一般零售', true, mockFetch as unknown as typeof fetch)
    ).toBe('pt01801203');
    expect(
      await resolveTencentBoardCode('小红书概念', false, mockFetch as unknown as typeof fetch)
    ).toBe('pt02GN1234');
    expect(
      await resolveTencentBoardCode('通信', false, mockFetch as unknown as typeof fetch)
    ).toBe('pt01801770');
  });

  it('parses Tencent board constituents with 万元 -> 元 conversion and sort mapping', async () => {
    const page = parseTencentBoardConstituents({
      code: 0,
      data: {
        total: 60,
        rank_list: [
          {
            code: 'sz002344',
            name: '海宁皮城',
            zxj: '4.07',
            zdf: '10.00',
            zd: '0.37',
            turnover: '3141',
            hsl: '0.60',
          },
          {
            code: 'sh600605',
            name: '汇通能源',
            zxj: '0',
            zdf: '-',
            zd: '-',
            turnover: '0',
            hsl: '0',
          },
        ],
      },
    });

    expect(page.total).toBe(60);
    expect(page.items).toEqual([
      {
        symbol: 'sz002344',
        code: '002344',
        name: '海宁皮城',
        price: 4.07,
        changePct: 10,
        change: 0.37,
        amountYuan: 31_410_000,
        turnoverRate: 0.6,
      },
      {
        symbol: 'sh600605',
        code: '600605',
        name: '汇通能源',
        price: null,
        changePct: null,
        change: null,
        amountYuan: 0,
        turnoverRate: 0,
      },
    ]);

    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ code: 0, data: { total: 0, rank_list: [] } }),
    });
    await fetchTencentBoardConstituents(
      'pt01801203',
      { page: 2, pageSize: 30, sort: 'amount_desc' },
      mockFetch as unknown as typeof fetch
    );
    const calledUrl = String(mockFetch.mock.calls[0][0]);
    expect(calledUrl).toContain('board_code=pt01801203');
    expect(calledUrl).toContain('sort_type=turnover');
    expect(calledUrl).toContain('direct=down');
    expect(calledUrl).toContain('offset=30');
    expect(calledUrl).toContain('count=30');
  });

  it('parses uppercase concept board intraday and kline (pt02GN2242)', async () => {
    const intradayFetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        code: 0,
        data: {
          pt02GN2242: {
            data: {
              date: '20261130',
              prec: '1044.23',
              data: ['0930 1055.95 22141.0', '0931 1063.32 33087.0'],
            },
          },
        },
      }),
    });
    const intraday = await fetchTencentBoardIntraday(
      'pt02GN2242',
      intradayFetch as unknown as typeof fetch
    );
    expect(intraday.points).toHaveLength(2);
    expect(intraday.prevClose).toBe(1044.23);

    const klineFetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        code: 0,
        data: {
          pt02GN2242: {
            day: [['2026-11-30', '1042.06', '1217.47', '1217.55', '1040.04', '649500']],
          },
        },
      }),
    });
    const kline = await fetchTencentBoardKline(
      'pt02GN2242',
      'day',
      10,
      klineFetch as unknown as typeof fetch
    );
    expect(kline.candles).toHaveLength(1);
    expect(kline.candles[0].close).toBe(1217.47);
  });

  it('uses Tencent constituents first in fetchBoardConstituents when boardName matches', async () => {
    const mockFetch = vi.fn(async (url: string) => {
      if (url.includes('board_type=hy2')) {
        return {
          ok: true,
          json: async () => ({
            code: 0,
            data: { total: 1, rank_list: [{ code: 'pt01801203', name: '一般零售' }] },
          }),
        };
      }
      if (url.includes('board_type=')) {
        return {
          ok: true,
          json: async () => ({ code: 0, data: { total: 0, rank_list: [] } }),
        };
      }
      if (url.includes('getBoardRankList')) {
        return {
          ok: true,
          json: async () => ({
            code: 0,
            data: {
              total: 60,
              rank_list: [
                {
                  code: 'sz002344',
                  name: '海宁皮城',
                  zxj: '4.07',
                  zdf: '10.00',
                  zd: '0.37',
                  turnover: '3141',
                  hsl: '0.60',
                },
              ],
            },
          }),
        };
      }
      throw new Error(`Unexpected Eastmoney call: ${url}`);
    });

    const page = await fetchBoardConstituents(
      'BK0482',
      { page: 1, pageSize: 30, sort: 'change_desc', boardName: '一般零售', isIndustry: true },
      mockFetch as unknown as typeof fetch
    );
    expect(page.total).toBe(60);
    expect(page.items[0].name).toBe('海宁皮城');
  });
});
