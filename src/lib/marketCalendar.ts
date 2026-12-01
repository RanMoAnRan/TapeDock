/**
 * Official 2026 A-share (SSE/SZSE/BSE) weekday statutory market closures.
 * https://www.sse.com.cn/disclosure/dealinstruc/closed/c/c_20251222_10802510.shtml
 */
const holidays2026 = new Set<string>([
  // 元旦 (Jan 1-3)
  '2026-01-01',
  '2026-01-02',
  // 春节 (Feb 15-23)
  '2026-02-16',
  '2026-02-17',
  '2026-02-18',
  '2026-02-19',
  '2026-02-20',
  '2026-02-23',
  // 清明节 (Apr 4-6)
  '2026-04-06',
  // 劳动节 (May 1-5)
  '2026-05-01',
  '2026-05-04',
  '2026-05-05',
  // 端午节 (Jun 19-21)
  '2026-06-19',
  // 中秋节 (Sep 25-27)
  '2026-09-25',
  // 国庆节 (Oct 1-7)
  '2026-10-01',
  '2026-10-02',
  '2026-10-05',
  '2026-10-06',
  '2026-10-07',
]);

// 2027 uses the published national holiday schedule pending exchange-specific notices.
// Weekend makeup workdays do not reopen exchanges.
// https://chinajob.mohrss.gov.cn/h5/c/2026-11-09/635850.shtml
const holidays2027 = new Set<string>([
  '2027-01-01',
  '2027-02-05', '2027-02-08', '2027-02-09', '2027-02-10', '2027-02-11', '2027-02-12',
  '2027-04-05',
  '2027-05-03', '2027-05-04', '2027-05-05',
  '2027-06-09',
  '2027-09-15',
  '2027-10-01', '2027-10-04', '2027-10-05', '2027-10-06', '2027-10-07',
]);

const holidaysByYear = new Map([
  ['2026', holidays2026],
  ['2027', holidays2027],
]);

export function getMarketHolidayCalendar(dateStr: string): ReadonlySet<string> | undefined {
  return holidaysByYear.get(dateStr.slice(0, 4));
}
