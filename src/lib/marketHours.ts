import type { MarketStatus } from '../types/market';
import { getMarketHolidayCalendar } from './marketCalendar';

const BACKOFF_MS = [5_000, 15_000, 30_000];

const SHANGHAI_DATE_FMT = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Shanghai',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

const SHANGHAI_HM_FMT = new Intl.DateTimeFormat('en-US', {
  timeZone: 'Asia/Shanghai',
  weekday: 'short',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

const SHANGHAI_HMS_FMT = new Intl.DateTimeFormat('en-US', {
  timeZone: 'Asia/Shanghai',
  weekday: 'short',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: false,
});

function parseShanghaiParts(
  fmt: Intl.DateTimeFormat,
  date: Date
): { weekday: string; hour: number; minute: number; second: number } {
  const parts = fmt.formatToParts(date);
  const weekday = parts.find((p) => p.type === 'weekday')?.value ?? '';
  const hourRaw = Number(parts.find((p) => p.type === 'hour')?.value ?? '0');
  const hour = hourRaw === 24 ? 0 : hourRaw;
  const minute = Number(parts.find((p) => p.type === 'minute')?.value ?? '0');
  const second = Number(parts.find((p) => p.type === 'second')?.value ?? '0');
  return { weekday, hour, minute, second };
}

export function getShanghaiDateStr(date: Date = new Date()): string {
  const parts = SHANGHAI_DATE_FMT.formatToParts(date);

  const y = parts.find((p) => p.type === 'year')?.value ?? '1970';
  const m = parts.find((p) => p.type === 'month')?.value ?? '01';
  const d = parts.find((p) => p.type === 'day')?.value ?? '01';
  return `${y}-${m}-${d}`;
}

export function isMarketHoliday(dateStr: string): boolean {
  return getMarketHolidayCalendar(dateStr)?.has(dateStr) ?? false;
}

/**
 * Determine A-share market session status in Asia/Shanghai timezone.
 * - Statutory holiday -> 'holiday'
 * - Weekdays 09:15-11:30 and 13:00-15:00 -> 'trading'
 * - Weekdays 11:31-12:59 -> 'lunch_break'
 * - Weekends and other known off-hours -> 'closed'
 * - Dates in uncovered years -> 'calendar_unknown'
 */
export function getMarketStatus(date: Date = new Date()): MarketStatus {
  const dateStr = getShanghaiDateStr(date);
  const calendar = getMarketHolidayCalendar(dateStr);
  if (!calendar) return 'calendar_unknown';
  if (calendar.has(dateStr)) return 'holiday';

  const { weekday, hour, minute } = parseShanghaiParts(SHANGHAI_HM_FMT, date);
  if (weekday === 'Sat' || weekday === 'Sun') {
    return 'closed';
  }

  const totalMinutes = hour * 60 + minute;

  const MORNING_START = 9 * 60 + 15; // 09:15
  const MORNING_END = 11 * 60 + 30; // 11:30 (inclusive through 11:30:59)
  const AFTERNOON_START = 13 * 60; // 13:00
  const AFTERNOON_END = 15 * 60; // 15:00 (inclusive through 15:00:59)

  if (
    (totalMinutes >= MORNING_START && totalMinutes <= MORNING_END) ||
    (totalMinutes >= AFTERNOON_START && totalMinutes <= AFTERNOON_END)
  ) {
    return 'trading';
  }

  if (totalMinutes > MORNING_END && totalMinutes < AFTERNOON_START) {
    return 'lunch_break';
  }

  return 'closed';
}

/**
 * Returns next polling delay in ms, or null when polling should pause.
 * Consecutive errors during trading back off 5s -> 15s -> 30s.
 */
export function getNextPollDelayMs(
  status: MarketStatus,
  consecutiveErrors: number,
  baseSec = 3
): number | null {
  if (status !== 'trading') {
    return null;
  }
  if (consecutiveErrors > 0) {
    const idx = Math.min(consecutiveErrors - 1, BACKOFF_MS.length - 1);
    return BACKOFF_MS[idx];
  }
  return Math.max(2, baseSec) * 1000;
}

export function getMarketStatusLabel(status: MarketStatus): string {
  if (status === 'trading') return '交易中';
  if (status === 'lunch_break') return '午间休市';
  if (status === 'holiday') return '节假日休市';
  if (status === 'calendar_unknown') return '交易日历未更新';
  return '已收盘';
}

/**
 * Computes milliseconds until the next intraday session start on a trading weekday:
 * - Pre-open (08:30..09:14:59) -> wakes at 09:15:02
 * - Lunch break (11:31..12:59:59) -> wakes at 13:00:02
 * Returns null on weekends, holidays, during active trading, or outside these windows.
 */
export function getNextMarketWakeDelayMs(date: Date = new Date()): number | null {
  const dateStr = getShanghaiDateStr(date);
  if (!getMarketHolidayCalendar(dateStr) || isMarketHoliday(dateStr)) return null;

  const { weekday, hour, minute, second } = parseShanghaiParts(SHANGHAI_HMS_FMT, date);
  if (weekday === 'Sat' || weekday === 'Sun') return null;

  const totalSec = hour * 3600 + minute * 60 + second;

  const PRE_OPEN_START = 8 * 3600 + 30 * 60; // 08:30:00
  const MORNING_OPEN = 9 * 3600 + 15 * 60; // 09:15:00
  const LUNCH_START = 11 * 3600 + 31 * 60; // 11:31:00
  const AFTERNOON_OPEN = 13 * 3600; // 13:00:00

  if (totalSec >= PRE_OPEN_START && totalSec < MORNING_OPEN) {
    return (MORNING_OPEN - totalSec + 2) * 1000;
  }
  if (totalSec >= LUNCH_START && totalSec < AFTERNOON_OPEN) {
    return (AFTERNOON_OPEN - totalSec + 2) * 1000;
  }
  return null;
}

/**
 * Computes milliseconds until the next trading session open (including overnight, weekends,
 * and statutory holidays) so long-lived open panels automatically resume at 09:15:02.
 * If the next year is uncovered, recheck at its first local midnight instead of guessing.
 */
export function getNextTradingWakeDelayMs(date: Date = new Date()): number | null {
  const sameDay = getNextMarketWakeDelayMs(date);
  if (sameDay !== null) return sameDay;
  const status = getMarketStatus(date);
  if (status === 'trading' || status === 'calendar_unknown') return null;

  const todayStr = getShanghaiDateStr(date);
  const todayOpenMs = Date.parse(`${todayStr}T09:15:02+08:00`);
  if (!Number.isFinite(todayOpenMs)) return null;

  const nowMs = date.getTime();
  for (let dayOffset = 0; dayOffset <= 14; dayOffset += 1) {
    const targetMs = todayOpenMs + dayOffset * 86_400_000;
    if (targetMs <= nowMs) continue;
    const probe = new Date(targetMs);
    const probeDateStr = getShanghaiDateStr(probe);
    if (!getMarketHolidayCalendar(probeDateStr)) {
      const midnight = Date.parse(`${probeDateStr}T00:00:00+08:00`);
      return midnight > nowMs ? midnight - nowMs : null;
    }
    if (isMarketHoliday(probeDateStr)) continue;
    const { weekday } = parseShanghaiParts(SHANGHAI_HM_FMT, probe);
    if (weekday === 'Sat' || weekday === 'Sun') continue;
    return targetMs - nowMs;
  }
  return null;
}

const FUND_NAV_EVENING_POLL_MS = 5 * 60 * 1000;

/**
 * Computes milliseconds until the next evening official fund NAV check on a trading weekday:
 * - 15:00..17:59:59 with pending today NAV -> wakes at 18:00:02
 * - 18:00..23:30:00 with pending today NAV -> polls every 5 minutes
 * Returns null when all funds are updated, outside evening windows, or on weekends/holidays.
 */
export function getNextFundNavPollDelayMs(
  hasPendingTodayNav: boolean,
  date: Date = new Date()
): number | null {
  if (!hasPendingTodayNav) return null;

  const dateStr = getShanghaiDateStr(date);
  if (!getMarketHolidayCalendar(dateStr) || isMarketHoliday(dateStr)) return null;

  const { weekday, hour, minute, second } = parseShanghaiParts(SHANGHAI_HMS_FMT, date);
  if (weekday === 'Sat' || weekday === 'Sun') return null;

  const totalSec = hour * 3600 + minute * 60 + second;

  const MARKET_CLOSE = 15 * 3600; // 15:00:00
  const EVENING_START = 18 * 3600; // 18:00:00
  const EVENING_END = 23 * 3600 + 30 * 60; // 23:30:00

  if (totalSec >= MARKET_CLOSE && totalSec < EVENING_START) {
    return (EVENING_START - totalSec + 2) * 1000;
  }
  if (totalSec >= EVENING_START && totalSec <= EVENING_END) {
    return FUND_NAV_EVENING_POLL_MS;
  }
  return null;
}
