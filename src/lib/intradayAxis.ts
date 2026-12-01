import type { IntradayPoint } from '../types/market';

/**
 * A-share intraday trading spans 240 one-minute intervals across 241 ticks:
 * - Morning: 09:30 (slot 0) .. 11:30 (slot 120)
 * - Afternoon: 13:00 (slot 120) / 13:01 (slot 121) .. 15:00 (slot 240)
 */
export const TOTAL_INTRADAY_SLOTS = 240;

const MORNING_OPEN_MIN = 9 * 60 + 30; // 570
const MORNING_CLOSE_MIN = 11 * 60 + 30; // 690
const AFTERNOON_OPEN_MIN = 13 * 60; // 780
const AFTERNOON_CLOSE_MIN = 15 * 60; // 900

export function timeToIntradaySlot(timeStr: string): number {
  const match = timeStr.match(/^(\d{2}):(\d{2})$/);
  if (!match) return 0;

  const hh = Number(match[1]);
  const mm = Number(match[2]);
  if (!Number.isFinite(hh) || !Number.isFinite(mm)) return 0;

  const totalMin = hh * 60 + mm;
  if (totalMin <= MORNING_OPEN_MIN) return 0;
  if (totalMin <= MORNING_CLOSE_MIN) return totalMin - MORNING_OPEN_MIN;
  if (totalMin < AFTERNOON_OPEN_MIN) return 120;
  if (totalMin <= AFTERNOON_CLOSE_MIN) return 120 + (totalMin - AFTERNOON_OPEN_MIN);
  return TOTAL_INTRADAY_SLOTS;
}

export function findNearestPointIndex(points: IntradayPoint[], targetSlot: number): number {
  if (points.length === 0) return -1;

  let bestIdx = 0;
  let bestDist = Infinity;
  for (let i = 0; i < points.length; i++) {
    const slot = timeToIntradaySlot(points[i].time);
    const dist = Math.abs(slot - targetSlot);
    if (dist <= bestDist) {
      bestDist = dist;
      bestIdx = i;
    }
  }
  return bestIdx;
}
