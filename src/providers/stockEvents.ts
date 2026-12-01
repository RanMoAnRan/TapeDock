import type { StockSymbol } from '../types/market';
import {
  parseCalendarDate,
  shiftCalendarDate,
  type StockEvent,
  type StockEventKind,
  type StockEventRange,
} from '../lib/stockEvents';
import { normalizeStockSymbols } from '../lib/marketSymbols';
import { fetchJsonWithTimeout, parseOptionalNumber } from './shared';

const DATA_ENDPOINT = 'https://datacenter-web.eastmoney.com/api/data/v1/get';
const NOTICE_ENDPOINT = 'https://np-anotice-stock.eastmoney.com/api/security/ann';
const BATCH_SIZE = 30;
const PAGE_SIZE = 100;

const REPORTS = [
  { name: 'RPT_PUBLIC_BS_APPOIN', field: 'ACTUAL_PUBLISH_DATE', kind: 'earnings' },
  { name: 'RPT_PUBLIC_BS_APPOIN', field: 'APPOINT_PUBLISH_DATE', kind: 'earnings' },
  { name: 'RPT_SHAREBONUS_DET', field: 'EQUITY_RECORD_DATE', kind: 'dividend' },
  { name: 'RPT_SHAREBONUS_DET', field: 'EX_DIVIDEND_DATE', kind: 'dividend' },
  { name: 'RPT_LIFT_STAGE', field: 'FREE_DATE', kind: 'unlock' },
] as const;

type Report = (typeof REPORTS)[number];
type RecordRow = Record<string, unknown>;
type RequestJson = (url: string) => Promise<unknown>;

interface NoticeLookup {
  kind: 'dividend' | 'unlock';
  start: string;
  end: string;
  matchedDate: string;
}

interface DraftEvent {
  event: StockEvent;
  lookup?: NoticeLookup;
}

export interface StockEventsResult {
  events: StockEvent[];
  incompleteKinds: StockEventKind[];
}

function asRecord(value: unknown): RecordRow | undefined {
  return value !== null && typeof value === 'object' ? value as RecordRow : undefined;
}

function readText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function noticeUrl(symbol: StockSymbol, id: unknown): string | null {
  return typeof id === 'string' && /^AN\d{14,24}$/.test(id)
    ? `https://data.eastmoney.com/notices/detail/${symbol.slice(2)}/${id}.html`
    : null;
}

async function fetchReport(
  request: RequestJson,
  report: Report,
  secucodes: string[],
  range: StockEventRange,
  onRow: (row: RecordRow) => void
): Promise<void> {
  const { name, field } = report;
  const filter = `(SECUCODE in (${secucodes.map((code) => `"${code}"`).join(',')}))` +
    `(${field}>='${range.start}')(${field}<'${shiftCalendarDate(range.end, 1)}')`;
  for (let page = 1; ; page += 1) {
    const params = new URLSearchParams({
      reportName: name, columns: 'ALL', pageNumber: String(page), pageSize: String(PAGE_SIZE),
      source: 'WEB', client: 'WEB', filter, sortColumns: field, sortTypes: '1',
    });
    const payload = asRecord(await request(`${DATA_ENDPOINT}?${params}`));
    if (payload?.success === false && payload.code === 9201 && page === 1) return;
    const result = asRecord(payload?.result);
    if (payload?.success !== true || !Array.isArray(result?.data) ||
        typeof result.pages !== 'number' || !Number.isInteger(result.pages) || result.pages < 0) {
      throw new Error(`事件接口返回无效数据：${name}`);
    }
    for (const value of result.data) {
      const row = asRecord(value);
      if (row) onRow(row);
    }
    if (page >= result.pages) return;
    if (page >= 20) throw new Error(`事件接口超出分页限制：${name}`);
  }
}

function parseReportRow(
  row: RecordRow,
  report: Report,
  symbols: ReadonlyMap<string, StockSymbol>,
  range: StockEventRange
): DraftEvent | null {
  const symbol = symbols.get(readText(row.SECUCODE).toUpperCase());
  const actual = report.kind === 'earnings' ? parseCalendarDate(row.ACTUAL_PUBLISH_DATE) : null;
  const date = actual ?? parseCalendarDate(row[report.field]);
  if (!symbol || !date || date < range.start || date > range.end) return null;

  const kind = report.kind;
  const name = readText(row.SECURITY_NAME_ABBR);
  const reportDate = parseCalendarDate(row.REPORT_DATE);
  const base = { kind, symbol, name, date, originalUrl: null };
  if (kind === 'earnings') {
    const title = readText(row.REPORT_TYPE_NAME) || '定期报告披露';
    return {
      event: {
        ...base, id: `${symbol}:earnings:${reportDate ?? title}`, title,
        detail: reportDate ? `报告期 ${reportDate}` : null, scheduled: !actual,
        originalUrl: actual ? noticeUrl(symbol, row.INFO_CODE) : null,
      },
    };
  }

  if (kind === 'dividend') {
    const noticeDate = parseCalendarDate(row.NOTICE_DATE);
    return {
      event: {
        ...base, id: `${symbol}:${report.field}:${date}:${reportDate ?? ''}`,
        title: report.field === 'EQUITY_RECORD_DATE' ? '股权登记日' : '除权除息日',
        detail: readText(row.IMPL_PLAN_PROFILE) || null,
      },
      lookup: noticeDate && noticeDate <= date
        ? { kind, start: noticeDate, end: noticeDate, matchedDate: noticeDate }
        : undefined,
    };
  }

  const type = readText(row.FREE_SHARES_TYPE);
  const shares = parseOptionalNumber(row.ABLE_FREE_SHARES) ?? parseOptionalNumber(row.CURRENT_FREE_SHARES);
  const detail = [
    type,
    shares !== null && shares > 0 ? `${shares.toLocaleString('zh-CN', { maximumFractionDigits: 4 })} 万股` : '',
  ].filter(Boolean).join(' · ');
  const updated = parseCalendarDate(row.EUTIME);
  return {
    event: {
      ...base, id: `${symbol}:unlock:${date}:${type}`, title: '限售股份解禁', detail: detail || null,
    },
    // Compare the source's update day with the announcement's ingest day;
    // a nearby unlock notice alone can refer to a different tranche.
    lookup: updated && updated <= date && updated >= shiftCalendarDate(date, -14)
      ? { kind, start: updated, end: shiftCalendarDate(updated, 1), matchedDate: updated }
      : undefined,
  };
}

async function findOriginalNotice(
  request: RequestJson,
  symbol: StockSymbol,
  lookup: NoticeLookup
): Promise<string | null> {
  const code = symbol.slice(2);
  const exchange = symbol.slice(0, 2).toUpperCase();
  const params = new URLSearchParams({
    stock_list: code, begin_time: lookup.start, end_time: lookup.end,
    sr: '-1', page_index: '1', page_size: '50', ann_type: 'A', client_source: 'web',
    f_node: '0', s_node: '0',
  });
  const payload = asRecord(await request(`${NOTICE_ENDPOINT}?${params}`));
  const data = asRecord(payload?.data);
  if (payload?.success !== 1 || !Array.isArray(data?.list) ||
      typeof data.total_hits !== 'number' || data.total_hits > data.list.length) return null;
  const column = lookup.kind === 'dividend' ? '001002002001005' : '001002002003';
  const matches = new Set<string>();
  for (const raw of data.list) {
    const row = asRecord(raw);
    if (!row || !Array.isArray(row.codes) || !Array.isArray(row.columns)) continue;
    const sameStock = row.codes.some((rawCode) => {
      const entry = asRecord(rawCode);
      if (entry?.stock_code !== code) return false;
      const exchangeTag = readText(entry.ann_type).split(',').find((tag) => /^(SH|SZ|BJ)A$/.test(tag));
      return !exchangeTag || exchangeTag === `${exchange}A`;
    });
    const date = parseCalendarDate(lookup.kind === 'dividend' ? row.notice_date : row.eiTime);
    if (!sameStock || date !== lookup.matchedDate ||
        !row.columns.some((item) => asRecord(item)?.column_code === column)) continue;
    const url = noticeUrl(symbol, row.art_code);
    if (url) matches.add(url);
  }
  return matches.size === 1 ? [...matches][0] : null;
}

export async function fetchStockEvents(
  watchlist: StockSymbol[],
  range: StockEventRange,
  options: { signal?: AbortSignal; fetchImpl?: typeof fetch } = {}
): Promise<StockEventsResult> {
  const symbols = new Map(normalizeStockSymbols(watchlist).map((symbol) => [
    `${symbol.slice(2)}.${symbol.slice(0, 2).toUpperCase()}`, symbol,
  ]));
  const { signal, fetchImpl = fetch } = options;
  const request: RequestJson = (url) => fetchJsonWithTimeout(url, 6000, (input, init) =>
    fetchImpl(input, {
      ...init,
      signal: signal && init?.signal ? AbortSignal.any([signal, init.signal]) : signal ?? init?.signal,
    })
  );
  const codes = [...symbols.keys()];
  const drafts = new Map<string, DraftEvent>();
  const incompleteKinds = new Set<StockEventKind>();
  for (let start = 0; start < codes.length; start += BATCH_SIZE) {
    signal?.throwIfAborted();
    const batch = codes.slice(start, start + BATCH_SIZE);
    await Promise.all(REPORTS.map(async (report) => {
      try {
        await fetchReport(request, report, batch, range, (row) => {
          const parsed = parseReportRow(row, report, symbols, range);
          if (!parsed) return;
          const previous = drafts.get(parsed.event.id);
          if (!previous || (previous.event.scheduled && !parsed.event.scheduled)) {
            drafts.set(parsed.event.id, parsed);
          }
        });
      } catch {
        incompleteKinds.add(report.kind);
      }
    }));
  }

  const lookupGroups = new Map<string, { lookup: NoticeLookup; events: StockEvent[] }>();
  for (const { event, lookup } of drafts.values()) {
    if (!lookup) continue;
    const key = `${event.symbol}:${lookup.kind}:${lookup.matchedDate}`;
    const group = lookupGroups.get(key);
    if (group) group.events.push(event);
    else lookupGroups.set(key, { lookup, events: [event] });
  }
  const groups = [...lookupGroups.values()];
  for (let start = 0; start < groups.length; start += 5) {
    signal?.throwIfAborted();
    await Promise.all(groups.slice(start, start + 5).map(async ({ lookup, events }) => {
      if (lookup.kind === 'unlock' && events.length !== 1) return;
      try {
        const url = await findOriginalNotice(request, events[0].symbol, lookup);
        for (const event of events) event.originalUrl = url;
      } catch {
        // The event itself is still usable; offer the issuer's notice index instead.
      }
    }));
  }
  signal?.throwIfAborted();
  const events = [...drafts.values()].map(({ event }) => event).sort(
    (a, b) => a.date.localeCompare(b.date) || a.symbol.localeCompare(b.symbol) || a.id.localeCompare(b.id)
  );
  return { events, incompleteKinds: [...incompleteKinds].sort() };
}
