import type { StockSymbol } from '../types/market';

const STOCK_SYMBOL_RE = /^(sh|sz|bj)\d{6}$/;

export function normalizeStockSymbol(raw: unknown): StockSymbol | null {
  if (typeof raw !== 'string') return null;
  const symbol = raw.trim().toLowerCase();
  return STOCK_SYMBOL_RE.test(symbol) ? symbol : null;
}

export function normalizeStockSymbols(raw: unknown): StockSymbol[] {
  if (!Array.isArray(raw)) return [];
  return [...new Set(raw.map(normalizeStockSymbol).filter((symbol) => symbol !== null))];
}
