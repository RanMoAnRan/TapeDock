import type { QuoteItem, StockSymbol } from '../types/market';

export const HOVER_BALL_POS_KEY = 'tapedock_hover_ball_pos';
export const HOVER_BALL_SIZE = 32;
export const HOVER_BALL_MARGIN = 8;

export interface HoverBallPosition {
  xRatio: number;
  yRatio: number;
}

export interface HoverWatchlistRow {
  symbol: StockSymbol;
  name: string;
  priceText: string;
  pctText: string;
  trend: 'up' | 'down' | 'flat';
}

export interface PopoverPlacement {
  horizontal: 'left' | 'right';
  vertical: 'up' | 'down';
}

function clamp(val: number, min: number, max: number): number {
  if (!Number.isFinite(val)) return min;
  if (max < min) return Math.max(0, min);
  return Math.min(max, Math.max(min, val));
}

export function clampBallPosition(
  left: number,
  top: number,
  viewportW: number,
  viewportH: number,
  ballSize = HOVER_BALL_SIZE,
  margin = HOVER_BALL_MARGIN
): { left: number; top: number } {
  const safeW = Math.max(ballSize, Number.isFinite(viewportW) ? viewportW : ballSize);
  const safeH = Math.max(ballSize, Number.isFinite(viewportH) ? viewportH : ballSize);
  const effMarginX = safeW - ballSize >= margin * 2 ? margin : Math.max(0, Math.floor((safeW - ballSize) / 2));
  const effMarginY = safeH - ballSize >= margin * 2 ? margin : Math.max(0, Math.floor((safeH - ballSize) / 2));
  const maxLeft = Math.max(effMarginX, safeW - ballSize - effMarginX);
  const maxTop = Math.max(effMarginY, safeH - ballSize - effMarginY);
  return {
    left: Math.round(clamp(left, effMarginX, maxLeft)),
    top: Math.round(clamp(top, effMarginY, maxTop)),
  };
}

export function resolveBallCoords(
  pos: HoverBallPosition | null | undefined,
  viewportW: number,
  viewportH: number,
  ballSize = HOVER_BALL_SIZE,
  margin = HOVER_BALL_MARGIN
): { left: number; top: number } {
  if (
    !pos ||
    typeof pos.xRatio !== 'number' ||
    typeof pos.yRatio !== 'number' ||
    !Number.isFinite(pos.xRatio) ||
    !Number.isFinite(pos.yRatio)
  ) {
    // Default bottom-right corner
    return clampBallPosition(
      viewportW - ballSize - 20,
      viewportH - ballSize - 28,
      viewportW,
      viewportH,
      ballSize,
      margin
    );
  }

  const maxRangeX = Math.max(0, viewportW - ballSize - margin * 2);
  const maxRangeY = Math.max(0, viewportH - ballSize - margin * 2);
  const rawLeft = margin + clamp(pos.xRatio, 0, 1) * maxRangeX;
  const rawTop = margin + clamp(pos.yRatio, 0, 1) * maxRangeY;
  return clampBallPosition(rawLeft, rawTop, viewportW, viewportH, ballSize, margin);
}

export function toBallPositionRatio(
  left: number,
  top: number,
  viewportW: number,
  viewportH: number,
  ballSize = HOVER_BALL_SIZE,
  margin = HOVER_BALL_MARGIN
): HoverBallPosition {
  const clamped = clampBallPosition(left, top, viewportW, viewportH, ballSize, margin);
  const maxRangeX = Math.max(1, viewportW - ballSize - margin * 2);
  const maxRangeY = Math.max(1, viewportH - ballSize - margin * 2);
  return {
    xRatio: clamp((clamped.left - margin) / maxRangeX, 0, 1),
    yRatio: clamp((clamped.top - margin) / maxRangeY, 0, 1),
  };
}

export function resolvePopoverPlacement(
  ballLeft: number,
  ballTop: number,
  viewportW: number,
  viewportH: number,
  ballSize = HOVER_BALL_SIZE
): PopoverPlacement {
  const centerX = ballLeft + ballSize / 2;
  const centerY = ballTop + ballSize / 2;
  return {
    horizontal: centerX >= viewportW / 2 ? 'left' : 'right',
    vertical: centerY >= viewportH / 2 ? 'up' : 'down',
  };
}

function stripMarketPrefix(symbol: StockSymbol): string {
  return symbol.replace(/^(sh|sz|bj)/i, '');
}

export function buildHoverWatchlistRows(
  symbols: StockSymbol[],
  quotes: Record<StockSymbol, QuoteItem>
): HoverWatchlistRow[] {
  return symbols.map((sym) => {
    const quote = quotes[sym] ?? quotes[sym.toLowerCase()];
    const fallbackCode = quote?.code?.trim() || stripMarketPrefix(sym);
    const name = quote?.name?.trim() || fallbackCode;

    if (!quote || !Number.isFinite(quote.price) || quote.price <= 0) {
      return { symbol: sym, name, priceText: '--', pctText: '--', trend: 'flat' };
    }

    const decimals = quote.priceDecimals ?? (quote.kind === 'etf' ? 3 : 2);
    const priceText = quote.price.toFixed(decimals);

    if (!Number.isFinite(quote.changePct)) {
      return { symbol: sym, name, priceText, pctText: '--', trend: 'flat' };
    }

    const pct = quote.changePct;
    const sign = pct > 0 ? '+' : '';
    const trend: 'up' | 'down' | 'flat' = pct > 0 ? 'up' : pct < 0 ? 'down' : 'flat';
    return {
      symbol: sym,
      name,
      priceText,
      pctText: `${sign}${pct.toFixed(2)}%`,
      trend,
    };
  });
}
