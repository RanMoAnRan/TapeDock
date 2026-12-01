import { describe, expect, it } from 'vitest';
import type { QuoteItem, StockSymbol } from '../src/types/market';
import {
  buildHoverWatchlistRows,
  clampBallPosition,
  resolveBallCoords,
  resolvePopoverPlacement,
  toBallPositionRatio,
} from '../src/lib/stealthHover';

function makeQuote(symbol: StockSymbol, name: string, changePct: number, price = 100): QuoteItem {
  return {
    symbol,
    code: symbol.replace(/^(sh|sz|bj)/i, ''),
    name,
    price,
    prevClose: 100,
    open: 100,
    high: 102,
    low: 98,
    change: Number((price - 100).toFixed(2)),
    changePct,
    volume: 1000,
    amount: 1000,
    quoteTimeText: '2026-11-28 14:30:00',
    quoteTimestampMs: 1795847400000,
  };
}

describe('stealthHover geometry and row helpers', () => {
  it('defaults ball position to bottom-right and clamps within viewport bounds', () => {
    const def = resolveBallCoords(null, 1440, 900);
    expect(def).toEqual({ left: 1440 - 32 - 20, top: 900 - 32 - 28 });

    expect(clampBallPosition(-50, -20, 1440, 900)).toEqual({ left: 8, top: 8 });
    expect(clampBallPosition(2000, 1200, 1440, 900)).toEqual({
      left: 1440 - 32 - 8,
      top: 900 - 32 - 8,
    });

    // Very small viewport should never yield NaN or negative coordinates
    const tiny = clampBallPosition(50, 50, 32, 32);
    expect(tiny.left).toBeGreaterThanOrEqual(0);
    expect(tiny.top).toBeGreaterThanOrEqual(0);
    expect(Number.isFinite(tiny.left)).toBe(true);
    expect(Number.isFinite(tiny.top)).toBe(true);
  });

  it('round-trips ball coordinates through viewport ratios cleanly', () => {
    const ratio = toBallPositionRatio(700, 420, 1440, 900);
    expect(ratio.xRatio).toBeGreaterThan(0);
    expect(ratio.xRatio).toBeLessThan(1);
    expect(ratio.yRatio).toBeGreaterThan(0);
    expect(ratio.yRatio).toBeLessThan(1);

    const restored = resolveBallCoords(ratio, 1440, 900);
    expect(Math.abs(restored.left - 700)).toBeLessThanOrEqual(1);
    expect(Math.abs(restored.top - 420)).toBeLessThanOrEqual(1);
  });

  it('chooses smart popover direction away from viewport edges', () => {
    // Bottom-right ball -> expand left and up
    expect(resolvePopoverPlacement(1390, 840, 1440, 900)).toEqual({
      horizontal: 'left',
      vertical: 'up',
    });

    // Top-left ball -> expand right and down
    expect(resolvePopoverPlacement(16, 20, 1440, 900)).toEqual({
      horizontal: 'right',
      vertical: 'down',
    });

    // Top-right ball -> expand left and down
    expect(resolvePopoverPlacement(1380, 30, 1440, 900)).toEqual({
      horizontal: 'left',
      vertical: 'down',
    });
  });

  it('formats rows with name, latest price, signed pct, and handles ETF decimals & missing/suspended quotes', () => {
    const quotes: Record<StockSymbol, QuoteItem> = {
      sh600519: makeQuote('sh600519', '贵州茅台', 1.25, 1520.5),
      sz000858: makeQuote('sz000858', '五粮液', -0.42, 132.1),
      sh512480: { ...makeQuote('sh512480', '半导体ETF', 0, 1.028), kind: 'etf', priceDecimals: 3 },
      sz300750: makeQuote('sz300750', '宁德时代', 0, 0),
    };

    const rows = buildHoverWatchlistRows(
      ['sh600519', 'sz000858', 'sh512480', 'sz300750', 'bj899050'],
      quotes
    );

    expect(rows).toEqual([
      { symbol: 'sh600519', name: '贵州茅台', priceText: '1520.50', pctText: '+1.25%', trend: 'up' },
      { symbol: 'sz000858', name: '五粮液', priceText: '132.10', pctText: '-0.42%', trend: 'down' },
      { symbol: 'sh512480', name: '半导体ETF', priceText: '1.028', pctText: '0.00%', trend: 'flat' },
      { symbol: 'sz300750', name: '宁德时代', priceText: '--', pctText: '--', trend: 'flat' },
      { symbol: 'bj899050', name: '899050', priceText: '--', pctText: '--', trend: 'flat' },
    ]);
  });
});
