import { describe, it, expect } from 'vitest';
import { computeIntradayDailyMas } from '../src/lib/intradayMa';
import type { DailyCandle } from '../src/types/market';

function mkCandles(closes: number[], startDay = 1): DailyCandle[] {
  return closes.map((close, i) => ({
    date: `2026-11-${String(startDay + i).padStart(2, '0')}`,
    open: close,
    close,
    high: close,
    low: close,
    volume: 1000,
    ma5: null,
    ma10: null,
    ma20: null,
  }));
}

describe('computeIntradayDailyMas', () => {
  it('computes MA5, MA7, and MA10 replacing today close with livePrice when dates match', () => {
    // 10 days: 2026-11-01 .. 2026-11-10, closes 1..10
    const candles = mkCandles([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 1);
    // Today is 2026-11-10 and livePrice updated to 20
    const res = computeIntradayDailyMas(candles, '20261110', 20);
    // trailing 5: 6,7,8,9,20 -> 50/5 = 10
    expect(res.ma5).toBeCloseTo(10, 4);
    // trailing 7: 4,5,6,7,8,9,20 -> 59/7 = 8.4286
    expect(res.ma7).toBeCloseTo(59 / 7, 4);
    // trailing 10: 1..9 + 20 -> 65/10 = 6.5
    expect(res.ma10).toBeCloseTo(6.5, 4);
  });

  it('appends livePrice when intradayDate is newer than last daily candle', () => {
    // 9 historical days ending 2026-11-09: closes 1..9
    const candles = mkCandles([1, 2, 3, 4, 5, 6, 7, 8, 9], 1);
    const res = computeIntradayDailyMas(candles, '20261110', 10);
    expect(res.ma5).toBeCloseTo(8, 4); // (6+7+8+9+10)/5
    expect(res.ma7).toBeCloseTo(7, 4); // (4+5+6+7+8+9+10)/7
    expect(res.ma10).toBeCloseTo(5.5, 4); // (1..10)/10
  });

  it('returns null for periods longer than available history', () => {
    const candles = mkCandles([10, 12, 14, 16, 18, 20], 1);
    const res = computeIntradayDailyMas(candles, '20261106', 20);
    expect(res.ma5).toBeCloseTo(16, 4);
    expect(res.ma7).toBeNull();
    expect(res.ma10).toBeNull();
  });
});
