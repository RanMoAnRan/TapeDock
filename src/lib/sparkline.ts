import type { IntradayPoint, IntradaySeries, QuoteItem } from '../types/market';
import { TOTAL_INTRADAY_SLOTS, timeToIntradaySlot } from './intradayAxis';

export type SparklineTrend = 'up' | 'down' | 'flat';

export interface SparklineGeometry {
  polylinePoints: string;
  areaPath: string;
  prevCloseY: number;
  lastX: number;
  lastY: number;
  trend: SparklineTrend;
  pointCount: number;
}

const MORNING_OPEN_MIN = 9 * 60 + 30; // 09:30
const MORNING_CLOSE_MIN = 11 * 60 + 30; // 11:30
const AFTERNOON_OPEN_MIN = 13 * 60; // 13:00
const AFTERNOON_CLOSE_MIN = 15 * 60; // 15:00

function parseQuoteDateAndTime(
  quoteTimeText: string
): { date: string; time: string; totalMin: number } | null {
  const match = quoteTimeText.match(/^(\d{4})-(\d{2})-(\d{2})\s+(\d{2}):(\d{2}):\d{2}$/);
  if (!match) return null;

  const hh = Number(match[4]);
  const mm = Number(match[5]);
  if (!Number.isFinite(hh) || !Number.isFinite(mm)) return null;

  return {
    date: `${match[1]}${match[2]}${match[3]}`,
    time: `${match[4]}:${match[5]}`,
    totalMin: hh * 60 + mm,
  };
}

function isWithinTradingSession(totalMin: number): boolean {
  return (
    (totalMin >= MORNING_OPEN_MIN && totalMin <= MORNING_CLOSE_MIN) ||
    (totalMin >= AFTERNOON_OPEN_MIN && totalMin <= AFTERNOON_CLOSE_MIN)
  );
}

/**
 * Merges a live 3-second batch quote into an intraday minute series without
 * mutating the input. Protects against cross-day staleness and out-of-session ticks.
 */
export function mergeLiveQuoteIntoSeries(
  series: IntradaySeries,
  quote?: QuoteItem
): IntradaySeries {
  if (!quote || !Number.isFinite(quote.price) || quote.price <= 0) {
    return series;
  }
  if (series.points.length === 0) {
    return series;
  }

  const parsed = parseQuoteDateAndTime(quote.quoteTimeText);
  if (!parsed || !isWithinTradingSession(parsed.totalMin)) {
    return series;
  }

  if (series.date && series.date !== parsed.date) {
    return series;
  }

  const lastPoint = series.points[series.points.length - 1];
  const quoteSlot = timeToIntradaySlot(parsed.time);
  const lastSlot = timeToIntradaySlot(lastPoint.time);

  if (quoteSlot < lastSlot) {
    return series;
  }

  if (quoteSlot === lastSlot) {
    if (lastPoint.price === quote.price) {
      return series;
    }
    const nextPoints = series.points.slice();
    nextPoints[nextPoints.length - 1] = {
      ...lastPoint,
      price: quote.price,
    };
    return {
      ...series,
      points: nextPoints,
    };
  }

  const appended: IntradayPoint = {
    time: parsed.time,
    price: quote.price,
    avgPrice: lastPoint.avgPrice,
    cumVol: lastPoint.cumVol,
    deltaVol: 0,
    cumAmount: lastPoint.cumAmount,
  };

  return {
    ...series,
    points: [...series.points, appended],
  };
}

/**
 * Computes SVG polyline, area fill path, and reference baseline coordinates for
 * an intraday sparkline mapped across the full 240-minute A-share trading axis.
 */
export function buildSparklineGeometry(
  series: IntradaySeries,
  width: number,
  height: number,
  padY = 2
): SparklineGeometry | null {
  const { points, prevClose } = series;
  if (
    points.length === 0 ||
    !Number.isFinite(prevClose) ||
    prevClose <= 0 ||
    width <= 0 ||
    height <= 0
  ) {
    return null;
  }

  let maxDelta = Math.max(prevClose * 0.005, 0.01);
  for (const p of points) {
    if (Number.isFinite(p.price)) {
      const delta = Math.abs(p.price - prevClose);
      if (delta > maxDelta) maxDelta = delta;
    }
  }

  const minP = prevClose - maxDelta;
  const maxP = prevClose + maxDelta;
  const innerH = Math.max(1, height - padY * 2);

  const toX = (time: string) => (timeToIntradaySlot(time) / TOTAL_INTRADAY_SLOTS) * width;
  const toY = (price: number) => padY + ((maxP - price) / (maxP - minP)) * innerH;

  const coords = points.map((p) => ({
    x: toX(p.time),
    y: toY(p.price),
  }));

  const first = coords[0];
  const last = coords[coords.length - 1];
  const coordStrs = coords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`);
  const polylinePoints = coordStrs.join(' ');
  const bottomY = (height - padY).toFixed(1);
  const areaPath =
    coords.length > 1
      ? `M ${coordStrs[0]} L ${coordStrs.join(' L ')} L ${last.x.toFixed(1)},${bottomY} L ${first.x.toFixed(1)},${bottomY} Z`
      : '';

  const lastPrice = points[points.length - 1].price;
  const trend: SparklineTrend =
    lastPrice > prevClose ? 'up' : lastPrice < prevClose ? 'down' : 'flat';

  return {
    polylinePoints,
    areaPath,
    prevCloseY: toY(prevClose),
    lastX: last.x,
    lastY: last.y,
    trend,
    pointCount: points.length,
  };
}
