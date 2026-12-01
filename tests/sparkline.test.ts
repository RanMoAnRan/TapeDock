import { describe, it, expect } from 'vitest';
import {
  buildSparklineGeometry,
  mergeLiveQuoteIntoSeries,
} from '../src/lib/sparkline';
import type { IntradayPoint, IntradaySeries, QuoteItem } from '../src/types/market';

function mkPoint(time: string, price: number): IntradayPoint {
  return {
    time,
    price,
    avgPrice: price,
    cumVol: 100,
    deltaVol: 10,
    cumAmount: price * 10000,
  };
}

function mkSeries(overrides: Partial<IntradaySeries> = {}): IntradaySeries {
  return {
    symbol: 'sh600519',
    name: '贵州茅台',
    date: '20261126',
    prevClose: 1500,
    points: [mkPoint('09:30', 1500), mkPoint('09:31', 1510)],
    fetchedAt: 1700000000000,
    ...overrides,
  };
}

function mkQuote(overrides: Partial<QuoteItem> = {}): QuoteItem {
  return {
    symbol: 'sh600519',
    code: '600519',
    name: '贵州茅台',
    price: 1520,
    prevClose: 1500,
    open: 1500,
    high: 1525,
    low: 1498,
    change: 20,
    changePct: 1.33,
    volume: 1000,
    amount: 15000,
    quoteTimeText: '2026-11-26 09:32:15',
    quoteTimestampMs: 1700000000000,
    ...overrides,
  };
}

describe('mergeLiveQuoteIntoSeries', () => {
  it('updates the last point when quote is in the same minute', () => {
    const series = mkSeries();
    const quote = mkQuote({ price: 1515, quoteTimeText: '2026-11-26 09:31:45' });

    const merged = mergeLiveQuoteIntoSeries(series, quote);
    expect(merged.points).toHaveLength(2);
    expect(merged.points[1].time).toBe('09:31');
    expect(merged.points[1].price).toBe(1515);
    // Does not mutate original series
    expect(series.points[1].price).toBe(1510);
  });

  it('appends a new point when quote is in a newer trading minute', () => {
    const series = mkSeries();
    const quote = mkQuote({ price: 1522, quoteTimeText: '2026-11-26 09:33:03' });

    const merged = mergeLiveQuoteIntoSeries(series, quote);
    expect(merged.points).toHaveLength(3);
    expect(merged.points[2].time).toBe('09:33');
    expect(merged.points[2].price).toBe(1522);
  });

  it('does not merge when quote date differs from series date (cross-day protection)', () => {
    const series = mkSeries({ date: '20261125' });
    const quote = mkQuote({ price: 1530, quoteTimeText: '2026-11-26 09:35:00' });

    const merged = mergeLiveQuoteIntoSeries(series, quote);
    expect(merged).toBe(series);
  });

  it('ignores out-of-session or older quote timestamps', () => {
    const series = mkSeries({
      points: [mkPoint('09:30', 1500), mkPoint('10:00', 1510)],
    });

    expect(
      mergeLiveQuoteIntoSeries(series, mkQuote({ quoteTimeText: '2026-11-26 09:25:00' }))
    ).toBe(series);
    expect(
      mergeLiveQuoteIntoSeries(series, mkQuote({ quoteTimeText: '2026-11-26 09:59:00' }))
    ).toBe(series);
    expect(
      mergeLiveQuoteIntoSeries(series, mkQuote({ quoteTimeText: '2026-11-26 12:15:00' }))
    ).toBe(series);
    expect(
      mergeLiveQuoteIntoSeries(series, mkQuote({ quoteTimeText: '2026-11-26 15:02:00' }))
    ).toBe(series);
    expect(
      mergeLiveQuoteIntoSeries(series, mkQuote({ quoteTimeText: '--' }))
    ).toBe(series);
    expect(
      mergeLiveQuoteIntoSeries(series, mkQuote({ price: 0 }))
    ).toBe(series);
  });
});

describe('buildSparklineGeometry', () => {
  it('returns null for empty points or invalid prevClose', () => {
    expect(buildSparklineGeometry(mkSeries({ points: [] }), 64, 24)).toBeNull();
    expect(buildSparklineGeometry(mkSeries({ prevClose: 0 }), 64, 24)).toBeNull();
  });

  it('computes centered prevCloseY, upward trend, and valid SVG coordinates', () => {
    const series = mkSeries({
      prevClose: 100,
      points: [mkPoint('09:30', 100), mkPoint('11:30', 102), mkPoint('15:00', 104)],
    });

    const geom = buildSparklineGeometry(series, 64, 24, 2);
    expect(geom).not.toBeNull();
    expect(geom!.trend).toBe('up');
    expect(geom!.prevCloseY).toBeCloseTo(12, 1);
    expect(geom!.lastX).toBeCloseTo(64, 1);
    expect(geom!.lastY).toBeCloseTo(2, 1);
    expect(geom!.pointCount).toBe(3);
    expect(geom!.polylinePoints).toContain('0.0,12.0');
    expect(geom!.areaPath.startsWith('M ')).toBe(true);
    expect(geom!.areaPath.endsWith('Z')).toBe(true);
  });

  it('handles downward trend correctly', () => {
    const series = mkSeries({
      prevClose: 100,
      points: [mkPoint('09:30', 100), mkPoint('10:30', 96)],
    });

    const geom = buildSparklineGeometry(series, 64, 24, 2);
    expect(geom).not.toBeNull();
    expect(geom!.trend).toBe('down');
    expect(geom!.lastY).toBeCloseTo(22, 1);
  });

  it('avoids NaN when all prices are flat equal to prevClose', () => {
    const series = mkSeries({
      prevClose: 100,
      points: [mkPoint('09:30', 100), mkPoint('10:00', 100)],
    });

    const geom = buildSparklineGeometry(series, 64, 24, 2);
    expect(geom).not.toBeNull();
    expect(geom!.trend).toBe('flat');
    expect(Number.isFinite(geom!.prevCloseY)).toBe(true);
    expect(geom!.polylinePoints).not.toContain('NaN');
    expect(geom!.areaPath).not.toContain('NaN');
  });

  it('handles single-point series cleanly', () => {
    const series = mkSeries({
      prevClose: 100,
      points: [mkPoint('09:30', 101)],
    });

    const geom = buildSparklineGeometry(series, 64, 24, 2);
    expect(geom).not.toBeNull();
    expect(geom!.pointCount).toBe(1);
    expect(geom!.trend).toBe('up');
    expect(Number.isFinite(geom!.lastX)).toBe(true);
    expect(Number.isFinite(geom!.lastY)).toBe(true);
  });
});
