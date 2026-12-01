import type { PositionEntry, QuoteItem, StockSymbol } from '../types/market';

export interface PositionPnl {
  marketValue: number;
  costValue: number;
  totalPnl: number;
  totalPnlPct: number;
  todayPnl: number;
}

export interface PortfolioSummary {
  count: number;
  totalMarketValue: number;
  totalCostValue: number;
  totalPnl: number;
  totalPnlPct: number;
  todayPnl: number;
}

export function isValidPosition(pos?: PositionEntry | null): pos is PositionEntry {
  return Boolean(
    pos &&
      Number.isFinite(pos.shares) &&
      pos.shares > 0 &&
      Number.isFinite(pos.costPrice) &&
      pos.costPrice > 0
  );
}

export function computePositionPnl(
  position: PositionEntry,
  quote: QuoteItem
): PositionPnl | null {
  if (!isValidPosition(position) || !Number.isFinite(quote.price) || quote.price <= 0) {
    return null;
  }

  const marketValue = quote.price * position.shares;
  const costValue = position.costPrice * position.shares;
  const totalPnl = marketValue - costValue;
  const totalPnlPct = costValue > 0 ? (totalPnl / costValue) * 100 : 0;
  const todayBase = quote.prevClose > 0 ? quote.price - quote.prevClose : quote.change;
  const todayPnl = Number.isFinite(todayBase) ? todayBase * position.shares : 0;

  return {
    marketValue,
    costValue,
    totalPnl,
    totalPnlPct,
    todayPnl,
  };
}

export function computePortfolioSummary(
  positions: Record<StockSymbol, PositionEntry>,
  quotes: Record<StockSymbol, QuoteItem>
): PortfolioSummary {
  let count = 0;
  let totalMarketValue = 0;
  let totalCostValue = 0;
  let todayPnl = 0;

  for (const [symbol, pos] of Object.entries(positions)) {
    const quote = quotes[symbol];
    if (!quote) continue;
    const pnl = computePositionPnl(pos, quote);
    if (!pnl) continue;
    count += 1;
    totalMarketValue += pnl.marketValue;
    totalCostValue += pnl.costValue;
    todayPnl += pnl.todayPnl;
  }

  const totalPnl = totalMarketValue - totalCostValue;
  const totalPnlPct = totalCostValue > 0 ? (totalPnl / totalCostValue) * 100 : 0;

  return {
    count,
    totalMarketValue,
    totalCostValue,
    totalPnl,
    totalPnlPct,
    todayPnl,
  };
}

export function formatMoneySigned(val: number, masked = false): string {
  if (masked) return '****';
  if (!Number.isFinite(val)) return '--';
  const sign = val > 0 ? '+' : '';
  if (Math.abs(val) >= 100_000) {
    return `${sign}${(val / 10_000).toFixed(2)}万`;
  }
  return `${sign}${val.toFixed(0)}`;
}
