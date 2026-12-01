import type { StockSymbol } from '../types/market';
import { getShanghaiDateStr } from './marketHours';

export const STOCK_EVENT_LABELS = {
  earnings: '业绩披露',
  dividend: '分红除权',
  unlock: '限售解禁',
} as const;

export type StockEventKind = keyof typeof STOCK_EVENT_LABELS;
export type StockEventScope = 'week' | 'upcoming';

export interface StockEventRange {
  start: string;
  end: string;
}

export interface StockEvent {
  id: string;
  kind: StockEventKind;
  symbol: StockSymbol;
  name: string;
  date: string;
  title: string;
  detail: string | null;
  scheduled?: boolean;
  originalUrl: string | null;
}

export function shiftCalendarDate(date: string, days: number): string {
  const utc = new Date(`${date}T00:00:00Z`);
  utc.setUTCDate(utc.getUTCDate() + days);
  return utc.toISOString().slice(0, 10);
}

export function parseCalendarDate(value: unknown): string | null {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}(?:$|[ T])/.test(value)) return null;
  const date = value.slice(0, 10);
  const utc = new Date(`${date}T00:00:00Z`);
  return Number.isFinite(utc.getTime()) && utc.toISOString().slice(0, 10) === date
    ? date
    : null;
}

export function getStockEventRange(
  scope: StockEventScope,
  today = getShanghaiDateStr()
): StockEventRange {
  if (scope === 'upcoming') return { start: today, end: shiftCalendarDate(today, 29) };
  const day = new Date(`${today}T00:00:00Z`).getUTCDay();
  const monday = shiftCalendarDate(today, -((day + 6) % 7));
  return { start: monday, end: shiftCalendarDate(monday, 6) };
}

export function getStockNoticeListUrl(symbol: StockSymbol): string {
  return `https://data.eastmoney.com/notices/stock/${symbol.slice(2)}.html`;
}
