import { describe, expect, it, vi } from 'vitest';
import { getStockEventRange, parseCalendarDate } from '../src/lib/stockEvents';
import { fetchStockEvents } from '../src/providers/stockEvents';

const WEEK = { start: '2026-11-30', end: '2026-12-06' };
const noRows = { success: false, code: 9201, result: null };
const rows = (data: unknown[], pages = 1) => ({ success: true, result: { data, pages } });
const articles = (list: unknown[], totalHits = list.length) => ({
  success: 1, data: { list, total_hits: totalHits },
});
const releaseId = 'AN202611241831997180';
const divId = 'AN202611261832071861';
const noticeId = 'AN202612011832218847';
const unlock = {
  SECUCODE: '600062.SH', SECURITY_NAME_ABBR: '华润双鹤', FREE_DATE: '2026-11-30 00:00:00',
  FREE_SHARES_TYPE: '股权激励限售股份', ABLE_FREE_SHARES: 34.7064, EUTIME: '2026-11-24 19:14:52',
};
const dividend = {
  SECUCODE: '600483.SH', SECURITY_NAME_ABBR: '福能股份', EQUITY_RECORD_DATE: '2026-12-02',
  EX_DIVIDEND_DATE: '2026-12-03', REPORT_DATE: '2026-06-30', NOTICE_DATE: '2026-11-27',
  IMPL_PLAN_PROFILE: '10派0.71元(含税)',
};
const earnings = {
  SECUCODE: '000001.SZ', REPORT_DATE: '2026-09-30', REPORT_TYPE_NAME: '2026年 三季报',
  APPOINT_PUBLISH_DATE: '2026-12-01', ACTUAL_PUBLISH_DATE: '2026-12-02', INFO_CODE: noticeId,
};

function mockFetch(reply: (url: URL) => unknown) {
  return vi.fn<typeof fetch>(async (input) => Response.json(reply(new URL(String(input)))));
}

function article(id: string, code: string, day: string, column: string, exchange = 'SH') {
  return {
    art_code: id, codes: [{ stock_code: code, ann_type: `A,${exchange}A` }],
    notice_date: day, eiTime: `${day} 18:00:00:000`, columns: [{ column_code: column }],
  };
}

describe('stock events calendar', () => {
  it('uses Monday to Sunday in Shanghai and handles year and month boundaries', () => {
    expect(getStockEventRange('week', '2026-12-06')).toEqual(WEEK);
    expect(getStockEventRange('week', '2027-01-01')).toEqual({ start: '2026-12-28', end: '2027-01-03' });
    expect(getStockEventRange('upcoming', '2026-12-15')).toEqual({ start: '2026-12-15', end: '2027-01-13' });
    expect(parseCalendarDate('2026-02-30 00:00:00')).toBeNull();
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date('2026-11-29T16:01:00Z'));
      expect(getStockEventRange('week')).toEqual(WEEK);
    } finally {
      vi.useRealTimers();
    }
  });

  it('requests only self-selected exchange-qualified codes, prioritizes actual dates and attaches matching originals', async () => {
    const fetchImpl = mockFetch((url) => {
      const { searchParams: p } = url;
      if (url.pathname === '/api/security/ann') {
        if (p.get('stock_list') === '600483') {
          expect(p.get('begin_time')).toBe('2026-11-27');
          expect(p.get('end_time')).toBe('2026-11-27');
          return articles([
            article(divId, '600483', '2026-11-27', '001002002001005'),
            article(noticeId, '600483', '2026-11-27', 'other'),
          ]);
        }
        expect(p.get('stock_list')).toBe('600062');
        return articles([
          { ...article(releaseId, '600062', '2026-11-24', '001002002003'), notice_date: '2026-11-25' },
          article(noticeId, '600062', '2026-11-24', '001002002003', 'SZ'),
          article(noticeId, '600062', '2026-11-23', '001002002003'),
        ]);
      }
      const filter = p.get('filter');
      expect(filter).toContain('(SECUCODE in ("000001.SZ","600483.SH","600062.SH"))');
      expect(filter).toContain(">='2026-11-30'");
      expect(filter).toContain("<'2026-12-07'");
      switch (p.get('reportName')) {
        case 'RPT_PUBLIC_BS_APPOIN':
          return rows([
            earnings,
            { ...earnings, SECUCODE: '000001.SH' },
            { ...earnings, REPORT_DATE: '2025-12-31', ACTUAL_PUBLISH_DATE: '2026-11-29' },
          ]);
        case 'RPT_SHAREBONUS_DET': return rows([dividend]);
        case 'RPT_LIFT_STAGE': return rows([unlock, unlock]);
        default: return noRows;
      }
    });
    const result = await fetchStockEvents([' SZ000001 ', 'sh600483', 'sh600062', 'sh600062', 'invalid'], WEEK, { fetchImpl });
    expect(result.incompleteKinds).toEqual([]);
    expect(result.events.map(({ date, title, originalUrl }) => [date, title, originalUrl])).toEqual([
      ['2026-11-30', '限售股份解禁', `https://data.eastmoney.com/notices/detail/600062/${releaseId}.html`],
      ['2026-12-02', '股权登记日', `https://data.eastmoney.com/notices/detail/600483/${divId}.html`],
      ['2026-12-02', '2026年 三季报', `https://data.eastmoney.com/notices/detail/000001/${noticeId}.html`],
      ['2026-12-03', '除权除息日', `https://data.eastmoney.com/notices/detail/600483/${divId}.html`],
    ]);
    expect(fetchImpl).toHaveBeenCalledTimes(7);
  });

  it('does not label unconfirmed, ambiguous or truncated candidates as originals', async () => {
    const fetchImpl = mockFetch((url) => {
      const p = url.searchParams;
      if (url.pathname === '/api/security/ann') {
        return p.get('stock_list') === '600062'
          ? articles([
              article(releaseId, '600062', '2026-11-24', '001002002003'),
              article(noticeId, '600062', '2026-11-24', '001002002003'),
            ])
          : articles([article(divId, '600483', '2026-11-27', '001002002001005')], 51);
      }
      switch (p.get('sortColumns')) {
        case 'APPOINT_PUBLISH_DATE': return rows([{ ...earnings, ACTUAL_PUBLISH_DATE: null }]);
        case 'EQUITY_RECORD_DATE': return rows([dividend]);
        case 'FREE_DATE': return rows([unlock]);
        default: return noRows;
      }
    });
    const { events, incompleteKinds } = await fetchStockEvents(['sz000001', 'sh600483', 'sh600062'], WEEK, { fetchImpl });
    expect(incompleteKinds).toEqual([]);
    expect(events).toHaveLength(3);
    expect(events.every((event) => event.originalUrl === null)).toBe(true);
    expect(events.find((event) => event.kind === 'earnings')).toMatchObject({ scheduled: true, date: '2026-12-01' });
  });

  it('keeps good events for a partial outage, follows pages and handles real no-data responses', async () => {
    const fetchImpl = mockFetch((url) => {
      if (url.pathname === '/api/security/ann') return articles([]);
      const p = url.searchParams;
      if (p.get('reportName') === 'RPT_SHAREBONUS_DET') return { success: false, code: 9501 };
      if (p.get('sortColumns') !== 'FREE_DATE') return noRows;
      return p.get('pageNumber') === '1'
        ? rows([unlock], 2)
        : rows([{ ...unlock, FREE_DATE: '2026-12-06', EUTIME: null }], 2);
    });
    expect(await fetchStockEvents(['sh600062'], WEEK, { fetchImpl })).toMatchObject({
      incompleteKinds: ['dividend'],
      events: [{ date: '2026-11-30' }, { date: '2026-12-06' }],
    });
    expect(fetchImpl.mock.calls.filter(([url]) => new URL(String(url)).searchParams.get('pageNumber') === '2')).toHaveLength(1);
    fetchImpl.mockClear();
    expect(await fetchStockEvents([], WEEK, { fetchImpl })).toEqual({ events: [], incompleteKinds: [] });
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});
