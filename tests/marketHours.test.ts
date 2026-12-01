import { describe, it, expect } from 'vitest';
import {
  getMarketStatus,
  getMarketStatusLabel,
  getNextFundNavPollDelayMs,
  getNextMarketWakeDelayMs,
  getNextPollDelayMs,
  getNextTradingWakeDelayMs,
  getShanghaiDateStr,
  isMarketHoliday,
} from '../src/lib/marketHours';

describe('getMarketStatus (Asia/Shanghai)', () => {
  it('returns trading during morning call auction and continuous session (09:15-11:30)', () => {
    expect(getMarketStatus(new Date('2026-11-25T09:15:00+08:00'))).toBe('trading');
    expect(getMarketStatus(new Date('2026-11-25T10:30:00+08:00'))).toBe('trading');
    expect(getMarketStatus(new Date('2026-11-25T11:30:59+08:00'))).toBe('trading');
  });

  it('returns lunch_break between 11:31 and 12:59 on weekdays', () => {
    expect(getMarketStatus(new Date('2026-11-25T11:31:00+08:00'))).toBe('lunch_break');
    expect(getMarketStatus(new Date('2026-11-25T12:59:59+08:00'))).toBe('lunch_break');
  });

  it('returns trading during afternoon session (13:00-15:00)', () => {
    expect(getMarketStatus(new Date('2026-11-25T13:00:00+08:00'))).toBe('trading');
    expect(getMarketStatus(new Date('2026-11-25T15:00:59+08:00'))).toBe('trading');
  });

  it('returns closed before 09:15, after 15:01, and on weekends', () => {
    expect(getMarketStatus(new Date('2026-11-25T09:14:59+08:00'))).toBe('closed');
    expect(getMarketStatus(new Date('2026-11-25T15:01:00+08:00'))).toBe('closed');
    // 2026-11-28 is Saturday, 2026-11-29 is Sunday
    expect(getMarketStatus(new Date('2026-11-28T10:00:00+08:00'))).toBe('closed');
    expect(getMarketStatus(new Date('2026-11-29T14:00:00+08:00'))).toBe('closed');
  });
});

describe('getNextPollDelayMs', () => {
  it('returns base interval during trading when healthy', () => {
    expect(getNextPollDelayMs('trading', 0, 3)).toBe(3000);
    expect(getNextPollDelayMs('trading', 0, 5)).toBe(5000);
  });

  it('backs off as 5s -> 15s -> 30s on consecutive errors during trading', () => {
    expect(getNextPollDelayMs('trading', 1, 3)).toBe(5000);
    expect(getNextPollDelayMs('trading', 2, 3)).toBe(15000);
    expect(getNextPollDelayMs('trading', 3, 3)).toBe(30000);
    expect(getNextPollDelayMs('trading', 8, 3)).toBe(30000);
  });

  it('stops polling (returns null) during lunch_break or closed', () => {
    expect(getNextPollDelayMs('lunch_break', 0, 3)).toBeNull();
    expect(getNextPollDelayMs('closed', 0, 3)).toBeNull();
    expect(getNextPollDelayMs('closed', 2, 3)).toBeNull();
    expect(getNextPollDelayMs('holiday', 0, 3)).toBeNull();
  });
});

describe('2026 A-share statutory holidays', () => {
  it('detects official 2026 holidays on weekdays and stops polling', () => {
    expect(getShanghaiDateStr(new Date('2026-10-01T10:30:00+08:00'))).toBe('2026-10-01');
    expect(isMarketHoliday('2026-10-01')).toBe(true);
    expect(isMarketHoliday('2026-02-18')).toBe(true);
    expect(isMarketHoliday('2026-11-25')).toBe(false);
    expect(getMarketStatus(new Date('2026-10-01T10:30:00+08:00'))).toBe('holiday');
    expect(getMarketStatusLabel('holiday')).toBe('节假日休市');
  });
});

describe('calendar rollover', () => {
  it('skips 2027 New Year and weekend makeup workdays', () => {
    expect(getMarketStatus(new Date('2027-01-01T10:00:00+08:00'))).toBe('holiday');
    expect(getMarketStatus(new Date('2027-01-04T10:00:00+08:00'))).toBe('trading');
    expect(getMarketStatus(new Date('2027-02-14T10:00:00+08:00'))).toBe('closed');
    const close = new Date('2026-12-31T15:01:00+08:00');
    expect(getNextTradingWakeDelayMs(close)).toBe(Date.parse('2027-01-04T09:15:02+08:00') - close.getTime());
  });

  it('does not declare a trading session in years outside the bundled calendar', () => {
    const date = new Date('2028-01-03T10:00:00+08:00');
    expect(getMarketStatus(date)).toBe('calendar_unknown');
    expect(getNextTradingWakeDelayMs(date)).toBeNull();
    expect(getNextFundNavPollDelayMs(true, new Date('2028-01-03T18:00:00+08:00'))).toBeNull();
    expect(getNextTradingWakeDelayMs(new Date('2027-12-31T23:59:58+08:00'))).toBe(2_000);
    expect(getMarketStatus(new Date('2028-01-01T00:00:00+08:00'))).toBe('calendar_unknown');
  });
});

describe('getNextMarketWakeDelayMs', () => {
  it('computes delay until 09:15:02 during pre-open and 13:00:02 during lunch break', () => {
    expect(getNextMarketWakeDelayMs(new Date('2026-11-25T09:10:00+08:00'))).toBe((5 * 60 + 2) * 1000);
    expect(getNextMarketWakeDelayMs(new Date('2026-11-25T12:50:00+08:00'))).toBe((10 * 60 + 2) * 1000);
  });

  it('returns null during active trading, after close, weekends, and holidays', () => {
    expect(getNextMarketWakeDelayMs(new Date('2026-11-25T10:00:00+08:00'))).toBeNull();
    expect(getNextMarketWakeDelayMs(new Date('2026-11-25T15:30:00+08:00'))).toBeNull();
    expect(getNextMarketWakeDelayMs(new Date('2026-11-28T12:30:00+08:00'))).toBeNull();
    expect(getNextMarketWakeDelayMs(new Date('2026-10-01T12:30:00+08:00'))).toBeNull();
  });
});

describe('getNextFundNavPollDelayMs', () => {
  it('waits until 18:00:02 between 15:00 and 18:00 when today NAV is pending', () => {
    expect(getNextFundNavPollDelayMs(true, new Date('2026-11-25T16:00:00+08:00'))).toBe(
      (2 * 3600 + 2) * 1000
    );
  });

  it('polls every 5 minutes between 18:00 and 23:30 when today NAV is pending', () => {
    expect(getNextFundNavPollDelayMs(true, new Date('2026-11-25T19:30:00+08:00'))).toBe(
      5 * 60 * 1000
    );
    expect(getNextFundNavPollDelayMs(true, new Date('2026-11-25T23:30:00+08:00'))).toBe(
      5 * 60 * 1000
    );
  });

  it('stops polling when no funds are pending, outside evening window, or on weekends/holidays', () => {
    expect(getNextFundNavPollDelayMs(false, new Date('2026-11-25T19:30:00+08:00'))).toBeNull();
    expect(getNextFundNavPollDelayMs(true, new Date('2026-11-25T23:31:00+08:00'))).toBeNull();
    expect(getNextFundNavPollDelayMs(true, new Date('2026-11-25T10:00:00+08:00'))).toBeNull();
    expect(getNextFundNavPollDelayMs(true, new Date('2026-11-28T19:30:00+08:00'))).toBeNull();
    expect(getNextFundNavPollDelayMs(true, new Date('2026-10-01T19:30:00+08:00'))).toBeNull();
  });
});

describe('getNextTradingWakeDelayMs & midnight formatting', () => {
  it('handles midnight 00:xx cleanly and wakes at next trading day 09:15:02', () => {
    const midnight = new Date('2026-11-25T00:15:00+08:00');
    expect(getMarketStatus(midnight)).toBe('closed');
    expect(getNextTradingWakeDelayMs(midnight)).toBe((9 * 3600 + 2) * 1000);

    // Friday after close (2026-11-27 16:00) -> Monday 2026-11-30 09:15:02
    const fridayClose = new Date('2026-11-27T16:00:00+08:00');
    const mondayOpen = new Date('2026-11-30T09:15:02+08:00');
    expect(getNextTradingWakeDelayMs(fridayClose)).toBe(mondayOpen.getTime() - fridayClose.getTime());

    // Pre-National-Day close (2026-09-30 16:00) -> skips Oct 1-7 holidays -> Oct 8 09:15:02
    const preHoliday = new Date('2026-09-30T16:00:00+08:00');
    const postHolidayOpen = new Date('2026-10-08T09:15:02+08:00');
    expect(getNextTradingWakeDelayMs(preHoliday)).toBe(
      postHolidayOpen.getTime() - preHoliday.getTime()
    );
  });
});
