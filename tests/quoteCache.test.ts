import { expect, it, vi } from 'vitest';
import { shareInFlight } from '../src/lib/cache';
import { isCompleteQuoteBatch, mergeQuoteItems } from '../src/lib/quoteCache';
import type { QuoteItem } from '../src/types/market';

const today = new Date('2026-11-30T10:00:00+08:00');
const friday = Date.parse('2026-11-27T15:00:00+08:00');
const quote = (symbol: string, quoteTimestampMs: number | null, price = 12): QuoteItem => ({
  symbol, code: symbol.slice(2), name: symbol, quoteTimestampMs, price,
  prevClose: 11, open: 11, high: 12, low: 11, change: 1, changePct: 1,
  amount: 0, volume: 0, priceDecimals: 2, quoteTimeText: '',
});

it('retains the newer quote, prioritizes active symbols and bounds historical quotes', () => {
  const next = mergeQuoteItems(
    { a: quote('a', today.getTime()), b: quote('b', friday) },
    [quote('a', friday, 9), quote('c', today.getTime())],
    2,
    ['b']
  );
  expect(Object.keys(next)).toEqual(['b', 'a']);
  expect(next.a.price).toBe(12);
});

it('does not count old, invalid or missing quotes as a complete trading batch', () => {
  const current = quote('a', today.getTime());
  expect(isCompleteQuoteBatch(['a', 'b'], [current, quote('b', friday)], today)).toBe(false);
  expect(isCompleteQuoteBatch(['a', 'b'], [current], today)).toBe(false);
  expect(isCompleteQuoteBatch(['a', 'b'], [current, quote('b', today.getTime(), 0)], today)).toBe(false);
  expect(isCompleteQuoteBatch(['a', 'b'], [current, quote('b', today.getTime())], today)).toBe(true);
});

it('coalesces identical requests and clears failed requests so they can be retried', async () => {
  const pending = new Map<string, Promise<number>>();
  const start = vi.fn<() => Promise<number>>().mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(42);
  const first = shareInFlight(pending, 'a', start);
  expect(shareInFlight(pending, 'a', start)).toBe(first);
  await expect(first).rejects.toThrow('offline');
  await expect(shareInFlight(pending, 'a', start)).resolves.toBe(42);
  expect(start).toHaveBeenCalledTimes(2);
});
