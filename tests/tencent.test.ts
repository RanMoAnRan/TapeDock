import { describe, it, expect, vi } from 'vitest';
import {
  fetchTencentBatchQuotes,
  fetchTencentIntraday,
  fetchTencentKline,
  parseEastmoneyIntraday,
  parseEastmoneyKline,
  parseTencentBatchText,
  parseTencentDailyKline,
  parseTencentIntraday,
  parseTencentKline,
} from '../src/providers/tencent';

describe('parseTencentBatchText', () => {
  it('parses indices and stocks with exact timestamps and numeric fields', () => {
    const sample = [
      'v_sh000001="1~上证指数~000001~3548.37~3538.95~3567.84~493526296~0~0~0.00~0~0.00~0~0.00~0~0.00~0~0.00~0~0.00~0~0.00~0~0.00~0~0.00~0~0.00~0~~20261124161427~9.42~0.27~3585.22~3539.01~3548.37/493526296/771861010309~493526296~77186101~1.01";',
      'v_sh600519="1~贵州茅台~600519~1460.00~1439.00~1425.00~42930~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~~20261124161452~21.00~1.46~1468.00~1420.00~1460.00/42930/6215061215~42930~621506~0.34";',
    ].join('\n');

    const quotes = parseTencentBatchText(sample);
    expect(quotes).toHaveLength(2);

    expect(quotes[0]).toMatchObject({
      symbol: 'sh000001',
      code: '000001',
      name: '上证指数',
      price: 3548.37,
      prevClose: 3538.95,
      open: 3567.84,
      high: 3585.22,
      low: 3539.01,
      change: 9.42,
      changePct: 0.27,
      volume: 493526296,
      amount: 77186101,
      quoteTimeText: '2026-11-24 16:14:27',
    });

    expect(quotes[1]).toMatchObject({
      symbol: 'sh600519',
      name: '贵州茅台',
      price: 1460,
      prevClose: 1439,
      changePct: 1.46,
    });
  });

  it('ignores malformed or empty lines and non-finite price rows gracefully', () => {
    expect(parseTencentBatchText('v_invalid="";\n   ')).toEqual([]);
    const nanRow =
      'v_sh600519="1~贵州茅台~600519~NaN~1480.00~1485.00~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~~20261128143000~0~0~0~0~0~0~0";';
    expect(parseTencentBatchText(nanRow)).toEqual([]);
  });
});

describe('parseTencentIntraday', () => {
  it('computes deltaVol and valid avgPrice for regular A-share stocks', () => {
    const payload = {
      code: 0,
      data: {
        sh600519: {
          data: {
            date: '20261124',
            data: [
              '0930 1425.00 763 108727500.00',
              '0931 1420.58 2477 352485381.00',
            ],
          },
          qt: {
            sh600519: ['1', '贵州茅台', '600519', '1460.00', '1439.00'],
          },
        },
      },
    };

    const series = parseTencentIntraday(payload, 'sh600519', 1700000000000);
    expect(series.name).toBe('贵州茅台');
    expect(series.date).toBe('20261124');
    expect(series.prevClose).toBe(1439);
    expect(series.points).toHaveLength(2);
    expect(series.points[0]).toMatchObject({
      time: '09:30',
      price: 1425,
      cumVol: 763,
      deltaVol: 763,
    });
    expect(series.points[0].avgPrice).toBeCloseTo(1425, 1);
    expect(series.points[1].deltaVol).toBe(2477 - 763);
    expect(series.points[1].avgPrice).toBeCloseTo(1423.03, 1);
  });

  it('hides unreliable avgPrice (sets null) when volume/amount ratio diverges wildly (e.g. indices)', () => {
    const payload = {
      code: 0,
      data: {
        sh000001: {
          data: {
            date: '20261124',
            data: ['0930 3567.84 5000000 5000000000.00'], // amount/(vol*100) = 10, way off 3567.84
          },
          qt: {
            sh000001: ['1', '上证指数', '000001', '3548.37', '3538.95'],
          },
        },
      },
    };

    const series = parseTencentIntraday(payload, 'sh000001', 1700000000000);
    expect(series.points[0].avgPrice).toBeNull();
  });

  it('parses Tencent day/query array payload using the latest trading day', () => {
    const payload = {
      code: 0,
      data: {
        sh600519: {
          data: [
            {
              date: '20261127',
              prec: '1469.00',
              data: [
                '0930 1469.99 491 72176509.00',
                '0931 1462.48 1074 157491763.00',
              ],
            },
            {
              date: '20261126',
              prec: '1474.84',
              data: ['0930 1470.00 555 81585000.00'],
            },
          ],
          qt: {
            sh600519: ['1', '贵州茅台', '600519', '1472.36', '1469.00'],
          },
        },
      },
    };

    const series = parseTencentIntraday(payload, 'sh600519', 1700000000000);
    expect(series.name).toBe('贵州茅台');
    expect(series.date).toBe('20261127');
    expect(series.prevClose).toBe(1469);
    expect(series.points).toHaveLength(2);
    expect(series.points[0]).toMatchObject({
      time: '09:30',
      price: 1469.99,
      cumVol: 491,
      deltaVol: 491,
    });
    expect(series.points[1].deltaVol).toBe(1074 - 491);
  });

  it('parses Eastmoney trends2 payload, folds pre-09:30 auction volume into 09:30, and formats date as YYYYMMDD', () => {
    const payload = {
      rc: 0,
      data: {
        code: '600519',
        market: 1,
        name: '贵州茅台',
        preClose: 1469.0,
        trends: [
          '2026-11-27 09:25,1480.00,1470.00,1480.00,1470.00,0,0.00,1469.000',
          '2026-11-27 09:26,1469.99,1469.99,1469.99,1469.99,491,72176509.00,1469.990',
          '2026-11-27 09:30,1469.99,1469.99,1469.99,1469.99,0,0.00,1469.990',
          '2026-11-27 09:31,1467.52,1462.48,1470.00,1460.97,583,85315254.00,1466.404',
        ],
      },
    };

    const series = parseEastmoneyIntraday(payload, 'sh600519', 1700000000000);
    expect(series.name).toBe('贵州茅台');
    expect(series.date).toBe('20261127');
    expect(series.prevClose).toBe(1469);
    expect(series.points).toHaveLength(2);
    expect(series.points[0]).toMatchObject({
      time: '09:30',
      price: 1469.99,
      deltaVol: 491,
      cumVol: 491,
      cumAmount: 72176509,
    });
    expect(series.points[0].avgPrice).toBeCloseTo(1469.99, 2);
    expect(series.points[1]).toMatchObject({
      time: '09:31',
      price: 1462.48,
      deltaVol: 583,
      cumVol: 1074,
    });
    expect(series.points[1].avgPrice).toBeCloseTo(1466.404, 2);
  });

  it('uses Eastmoney trends2 first and falls back to Tencent day/query on error', async () => {
    const mockFetch = vi.fn().mockImplementation(async (url: string) => {
      if (url.includes('push2.eastmoney.com/api/qt/stock/trends2/get')) {
        return { ok: false, status: 503 };
      }
      if (url.includes('web.ifzq.gtimg.cn/appstock/app/day/query')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            code: 0,
            data: {
              sh600519: {
                data: [
                  {
                    date: '20261127',
                    prec: '1469.00',
                    data: ['0930 1469.99 491 72176509.00'],
                  },
                ],
                qt: {
                  sh600519: ['1', '贵州茅台', '600519', '1472.36', '1469.00'],
                },
              },
            },
          }),
        };
      }
      return { ok: false, status: 404 };
    });

    const series = await fetchTencentIntraday('sh600519', mockFetch as unknown as typeof fetch);
    expect(mockFetch).toHaveBeenCalledTimes(2);
    expect(mockFetch.mock.calls[0][0]).toContain('secid=1.600519');
    expect(mockFetch.mock.calls[1][0]).toContain('/appstock/app/day/query?code=sh600519');
    expect(series.points).toHaveLength(1);
    expect(series.points[0].price).toBe(1469.99);
  });
});

describe('parseTencentBatchText extended fields', () => {
  it('parses 5-level order book, fundamentals, price limits, and 3-decimal ETF precision', () => {
    const fullSample = [
      'v_sh600519="1~贵州茅台~600519~1474.84~1460.00~1458.00~46674~26701~19973~1474.37~1~1473.50~2~1473.00~4~1472.50~2~1472.41~1~1474.84~6~1474.89~1~1474.94~6~1474.95~2~1474.99~2~~20261125161439~14.84~1.02~1480.00~1447.00~1474.84/46674/6842335769~46674~684234~0.37~22.44~~1480.00~1447.00~2.26~18436.70~18436.70~6.80~1606.00~1314.00~0.97~-8~1465.97~21.45~22.40~~~-0.06~684233.5769~162.2324~11~   A~GP-A~";',
      'v_sh510300="1~沪深300ETF华泰柏瑞~510300~3.970~4.033~4.004~19830746~8586346~11244400~3.969~3799~3.968~5968~3.967~4302~3.966~4770~3.965~9954~3.970~145207~3.971~2598~3.972~6802~3.973~702~3.974~760~~20261125161445~-0.063~-1.56~4.013~3.962~3.970/19830746/7911780481~19830746~791178~3.62~~~4.013~3.962~1.26~2175.98~2175.98~0.00~4.436~3.630~0.83~-127276~3.990~~~~~~791178.0481~315.8532~7956~   A~ETF~";',
      'v_sh000001="1~上证指数~000001~3476.47~3548.37~3522.59~472561427~0~0~0.00~0~0.00~0~0.00~0~0.00~0~0.00~0~0.00~0~0.00~0~0.00~0~0.00~0~0.00~0~~20261125161427~-71.90~-2.03~3526.34~3468.65~3476.47/472561427/652709381596~472561427~65270938~0.97~15.95~~3526.34~3468.65~1.63~549163.47~607080.53~0.00~-1~-1~1.01~0~3502.96~~~~~~65270938.1596~0.0000~0~ ~ZS~";',
    ].join('\n');

    const quotes = parseTencentBatchText(fullSample);
    expect(quotes).toHaveLength(3);

    expect(quotes[0]).toMatchObject({
      kind: 'stock',
      priceDecimals: 2,
      turnoverRate: 0.37,
      peRatio: 22.44,
      amplitude: 2.26,
      floatMarketCap: 18436.7,
      totalMarketCap: 18436.7,
      limitUp: 1606,
      limitDown: 1314,
      volumeRatio: 0.97,
    });
    expect(quotes[0].bids).toEqual([
      { price: 1474.37, volume: 1 },
      { price: 1473.5, volume: 2 },
      { price: 1473.0, volume: 4 },
      { price: 1472.5, volume: 2 },
      { price: 1472.41, volume: 1 },
    ]);
    expect(quotes[0].asks).toHaveLength(5);
    expect(quotes[0].asks?.[0]).toEqual({ price: 1474.84, volume: 6 });

    expect(quotes[1]).toMatchObject({
      kind: 'etf',
      priceDecimals: 3,
      peRatio: null,
      limitUp: 4.436,
      limitDown: 3.63,
    });

    expect(quotes[2]).toMatchObject({
      kind: 'index',
      priceDecimals: 2,
      limitUp: null,
      limitDown: null,
      bids: [],
      asks: [],
    });
  });

  it('chunks batch quote requests into groups of 30 symbols', async () => {
    const symbols = Array.from({ length: 35 }, (_, i) => `sh6000${String(i).padStart(2, '0')}`);
    const mockFetch = vi.fn().mockImplementation(async (url: string) => {
      const q = url.split('q=')[1] || '';
      const batchSyms = q.split(',');
      const body = batchSyms
        .map(
          (s) =>
            `v_${s}="1~股票${s}~${s.slice(2)}~10.00~9.90~9.95~100~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~~20261125150000~0.10~1.01~10.10~9.85~x~100~1000";`
        )
        .join('\n');
      const encoded = new TextEncoder().encode(body);
      return {
        ok: true,
        arrayBuffer: async () => encoded.buffer,
      };
    });

    const quotes = await fetchTencentBatchQuotes(symbols, mockFetch as unknown as typeof fetch);
    expect(mockFetch).toHaveBeenCalledTimes(2);
    expect(quotes).toHaveLength(35);
  });

  it('returns quotes from successful chunks when a different chunk fails', async () => {
    const symbols = Array.from({ length: 31 }, (_, i) => `sh600${String(i).padStart(3, '0')}`);
    const first = Array<string>(38).fill('0');
    Object.assign(first, { 1: 'sample', 2: '600000', 3: '10', 30: '20261125150000' });
    const mockFetch = vi.fn()
      .mockResolvedValueOnce(new Response(`v_sh600000="${first.join('~')}";`))
      .mockResolvedValueOnce(new Response(null, { status: 503 }));
    await expect(fetchTencentBatchQuotes(symbols, mockFetch)).resolves.toMatchObject([{ symbol: 'sh600000', price: 10 }]);
  });
});

describe('parseTencentDailyKline', () => {
  it('parses stock qfqday candles and computes MA5/MA10/MA20', () => {
    const qfqday = Array.from({ length: 22 }, (_, i) => [
      `2026-11-${String(i + 1).padStart(2, '0')}`,
      String(10 + i),
      String(11 + i),
      String(12 + i),
      String(9 + i),
      String(1000 + i * 10),
    ]);
    const payload = {
      code: 0,
      data: {
        sh600519: {
          qfqday,
          qt: {
            sh600519: ['1', '贵州茅台', '600519', '32.00'],
          },
        },
      },
    };

    const series = parseTencentDailyKline(payload, 'sh600519', 1700000000000);
    expect(series.name).toBe('贵州茅台');
    expect(series.priceDecimals).toBe(2);
    expect(series.candles).toHaveLength(22);
    expect(series.candles[0].ma5).toBeNull();
    expect(series.candles[4].ma5).toBeCloseTo(13, 4); // (11+12+13+14+15)/5
    expect(series.candles[9].ma10).toBeCloseTo(15.5, 4);
    expect(series.candles[19].ma20).toBeCloseTo(20.5, 4);
  });

  it('parses index day field when qfqday is absent and detects 3-decimal ETF', () => {
    const payload = {
      code: 0,
      data: {
        sh000001: {
          day: [
            ['2026-11-24', '3567.840', '3548.370', '3585.220', '3539.010', '493526296.000'],
            ['2026-11-25', '3522.590', '3476.470', '3526.340', '3468.650', '472561427.000'],
          ],
          qt: {
            sh000001: ['1', '上证指数', '000001', '3476.47'],
          },
        },
      },
    };

    const series = parseTencentDailyKline(payload, 'sh000001', 1700000000000);
    expect(series.candles).toHaveLength(2);
    expect(series.candles[1]).toMatchObject({
      date: '2026-11-25',
      open: 3522.59,
      close: 3476.47,
      high: 3526.34,
      low: 3468.65,
      volume: 472561427,
      ma5: null,
    });
  });

  it('parses week and month K-line payloads via parseTencentKline', () => {
    const payload = {
      code: 0,
      data: {
        sh600519: {
          qfqweek: [
            ['2026-11-20', '1450', '1480', '1495', '1440', '200000'],
          ],
          qfqmonth: [
            ['2026-11-26', '1400', '1480', '1510', '1390', '900000'],
          ],
          qt: { sh600519: ['1', '贵州茅台', '600519', '1480.00'] },
        },
      },
    };

    const week = parseTencentKline(payload, 'sh600519', 'week', 1700000000000);
    expect(week.candles).toHaveLength(1);
    expect(week.candles[0].date).toBe('2026-11-20');

    const month = parseTencentKline(payload, 'sh600519', 'month', 1700000000000);
    expect(month.candles).toHaveLength(1);
    expect(month.candles[0].open).toBe(1400);
  });

  it('parses Eastmoney kline payload with decimal precision and MA5/MA10/MA20', () => {
    const klines = Array.from({ length: 6 }, (_, i) =>
      `2026-11-${String(i + 1).padStart(2, '0')},${(4.0 + i * 0.1).toFixed(3)},${(4.1 + i * 0.1).toFixed(3)},${(4.2 + i * 0.1).toFixed(3)},${(3.9 + i * 0.1).toFixed(3)},${1000 + i * 100},500000,2.5`
    );
    const payload = {
      rc: 0,
      data: {
        code: '510300',
        name: '沪深300ETF华泰柏瑞',
        decimal: 3,
        klines,
      },
    };

    const series = parseEastmoneyKline(payload, 'sh510300', 'day', 1700000000000);
    expect(series.name).toBe('沪深300ETF华泰柏瑞');
    expect(series.priceDecimals).toBe(3);
    expect(series.candles).toHaveLength(6);
    expect(series.candles[0].ma5).toBeNull();
    expect(series.candles[4].ma5).toBeCloseTo(4.3, 4);
    expect(series.candles[5].close).toBeCloseTo(4.6, 4);
  });

  it('fetches day/week/month K-line from Eastmoney first and falls back to Tencent kline/kline when needed', async () => {
    const mockFetch = vi.fn().mockImplementation(async (url: string) => {
      if (url.includes('push2his.eastmoney.com') && url.includes('klt=102')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            rc: 0,
            data: {
              code: '600519',
              name: '贵州茅台',
              decimal: 2,
              klines: ['2026-11-27,1475.35,1472.36,1481.41,1420.00,218791,31877207076.00,4.13'],
            },
          }),
        };
      }
      if (url.includes('push2his.eastmoney.com') && url.includes('klt=103')) {
        return { ok: false, status: 503 };
      }
      if (url.includes('/appstock/app/fqkline/get')) {
        return { ok: false, status: 501 };
      }
      if (url.includes('/appstock/app/kline/kline')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            code: 0,
            data: {
              sh600519: {
                month: [['2026-11-27', '1410.00', '1472.36', '1489.09', '1388.11', '907288']],
                qt: { sh600519: ['1', '贵州茅台', '600519', '1472.36'] },
              },
            },
          }),
        };
      }
      return { ok: false, status: 404 };
    });

    const week = await fetchTencentKline('sh600519', 'week', 500, mockFetch as unknown as typeof fetch);
    expect(week.candles).toHaveLength(1);
    expect(week.candles[0].close).toBe(1472.36);

    const month = await fetchTencentKline('sh600519', 'month', 500, mockFetch as unknown as typeof fetch);
    expect(month.candles).toHaveLength(1);
    expect(month.candles[0].open).toBe(1410);
  });
});
