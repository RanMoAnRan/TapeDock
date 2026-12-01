import { describe, it, expect } from 'vitest';
import {
  TOTAL_INTRADAY_SLOTS,
  findNearestPointIndex,
  timeToIntradaySlot,
} from '../src/lib/intradayAxis';
import type { IntradayPoint } from '../src/types/market';

describe('timeToIntradaySlot', () => {
  it('maps morning session 09:30-11:30 to slots 0..120', () => {
    expect(TOTAL_INTRADAY_SLOTS).toBe(240);
    expect(timeToIntradaySlot('09:30')).toBe(0);
    expect(timeToIntradaySlot('10:00')).toBe(30);
    expect(timeToIntradaySlot('11:30')).toBe(120);
  });

  it('maps afternoon session 13:00-15:00 to slots 120..240 without jumping during lunch', () => {
    expect(timeToIntradaySlot('13:00')).toBe(120);
    expect(timeToIntradaySlot('13:01')).toBe(121);
    expect(timeToIntradaySlot('14:00')).toBe(180);
    expect(timeToIntradaySlot('15:00')).toBe(240);
  });

  it('clamps out-of-range times safely to 0..240', () => {
    expect(timeToIntradaySlot('09:15')).toBe(0);
    expect(timeToIntradaySlot('12:15')).toBe(120);
    expect(timeToIntradaySlot('15:05')).toBe(240);
    expect(timeToIntradaySlot('bad')).toBe(0);
  });
});

describe('findNearestPointIndex', () => {
  const mkPoint = (time: string): IntradayPoint => ({
    time,
    price: 10,
    avgPrice: 10,
    cumVol: 1,
    deltaVol: 1,
    cumAmount: 1000,
  });

  it('snaps to nearest available point and clamps right-side empty area to latest point', () => {
    const pts = [mkPoint('09:30'), mkPoint('09:31'), mkPoint('09:45')];
    expect(findNearestPointIndex(pts, 0)).toBe(0);
    expect(findNearestPointIndex(pts, 2)).toBe(1);
    expect(findNearestPointIndex(pts, 12)).toBe(2);
    expect(findNearestPointIndex(pts, 200)).toBe(2);
    expect(findNearestPointIndex([], 10)).toBe(-1);
  });
});
