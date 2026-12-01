import type { QuoteItem, StockSymbol } from '../types/market';
import { getShanghaiDateStr } from './marketHours';

type QuoteMap = Record<StockSymbol, QuoteItem>;

export function mergeQuoteItems(
  previous: QuoteMap,
  items: Iterable<QuoteItem>,
  limit: number,
  preferredSymbols: readonly StockSymbol[] = []
): QuoteMap {
  const quotes = { ...previous };
  for (const item of items) {
    const old = quotes[item.symbol];
    if (old && (old.quoteTimestampMs ?? -Infinity) > (item.quoteTimestampMs ?? -Infinity)) continue;
    quotes[item.symbol] = item;
  }

  const keys = Object.keys(quotes);
  if (keys.length <= limit) return quotes;

  const preferred = new Set(preferredSymbols);
  keys.sort((a, b) => {
    return Number(preferred.has(b)) - Number(preferred.has(a)) ||
      (quotes[b].quoteTimestampMs ?? 0) - (quotes[a].quoteTimestampMs ?? 0);
  });
  return Object.fromEntries(keys.slice(0, limit).map((key) => [key, quotes[key]]));
}

export function isCompleteQuoteBatch(
  symbols: readonly StockSymbol[],
  items: readonly QuoteItem[],
  tradingAt?: Date
): boolean {
  const dayStart = tradingAt ? Date.parse(`${getShanghaiDateStr(tradingAt)}T00:00:00+08:00`) : null;
  const returned = new Set(items.filter((item) => {
    if (!Number.isFinite(item.price) || item.price <= 0) return false;
    const stamp = item.quoteTimestampMs;
    return dayStart === null || (stamp !== null && stamp >= dayStart && stamp < dayStart + 86_400_000);
  }).map((item) => item.symbol));
  return symbols.every((symbol) => returned.has(symbol));
}
