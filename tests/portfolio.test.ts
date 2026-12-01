import { describe, it, expect } from 'vitest';
import { computePortfolioSummary, computePositionPnl } from '../src/lib/portfolio';
import type { QuoteItem } from '../src/types/market';

function mkQuote(symbol: string, price: number, prevClose: number): QuoteItem {
  return {
    symbol,
    code: symbol.slice(2),
    name: symbol,
    price,
    prevClose,
    open: prevClose,
    high: price,
    low: prevClose,
    change: price - prevClose,
    changePct: ((price - prevClose) / prevClose) * 100,
    volume: 1000,
    amount: 1000,
    quoteTimeText: '2026-11-25 14:30:00',
    quoteTimestampMs: 1,
  };
}

describe('portfolio P&L calculation', () => {
  it('computes single position market value, total P&L, and today P&L', () => {
    const res = computePositionPnl(
      { shares: 200, costPrice: 100 },
      mkQuote('sh600519', 110, 105)
    );
    expect(res).toEqual({
      marketValue: 22000,
      costValue: 20000,
      totalPnl: 2000,
      totalPnlPct: 10,
      todayPnl: 1000,
    });
  });

  it('aggregates multiple positions and ignores invalid or missing quotes', () => {
    const summary = computePortfolioSummary(
      {
        sh600519: { shares: 100, costPrice: 100 },
        sz300750: { shares: 200, costPrice: 50 },
        sh601318: { shares: 0, costPrice: 50 },
        sz000858: { shares: 100, costPrice: 80 }, // missing quote
      },
      {
        sh600519: mkQuote('sh600519', 110, 108),
        sz300750: mkQuote('sz300750', 45, 50),
      }
    );

    expect(summary.count).toBe(2);
    expect(summary.totalMarketValue).toBe(20000);
    expect(summary.totalCostValue).toBe(20000);
    expect(summary.totalPnl).toBe(0);
    expect(summary.totalPnlPct).toBe(0);
    expect(summary.todayPnl).toBe(-800); // +200 + (-1000)
  });
});
