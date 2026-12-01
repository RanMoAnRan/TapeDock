import { describe, it, expect } from 'vitest';
import {
  assignSymbolToGroup,
  dedupeExclusiveGroups,
  getVisibleWatchlistSymbols,
  moveWatchlistGroup,
  moveWatchlistSymbol,
  POSITIONS_GROUP_ID,
} from '../src/lib/watchlist';
import type { QuoteItem, WatchlistGroup } from '../src/types/market';

function mkQuote(symbol: string, changePct: number, amount: number): QuoteItem {
  return {
    symbol,
    code: symbol.slice(2),
    name: symbol,
    price: 10,
    prevClose: 10,
    open: 10,
    high: 10,
    low: 10,
    change: 0,
    changePct,
    volume: 100,
    amount,
    quoteTimeText: '2026-11-25 15:00:00',
    quoteTimestampMs: 1,
  };
}

describe('getVisibleWatchlistSymbols', () => {
  const watchlist = ['sh600519', 'sz000858', 'sz300750', 'sh601318'];
  const groups: WatchlistGroup[] = [
    { id: 'g1', name: '白酒', symbols: ['sz000858', 'sh600519', 'sh999999'] },
  ];
  const quotes = {
    sh600519: mkQuote('sh600519', 1.2, 600),
    sz000858: mkQuote('sz000858', -2.5, 300),
    sz300750: mkQuote('sz300750', 4.8, 900),
  };

  it('returns only ungrouped symbols in custom order when activeGroupId is "all"', () => {
    expect(getVisibleWatchlistSymbols(watchlist, groups, 'all', quotes, 'custom')).toEqual([
      'sz300750',
      'sh601318',
    ]);
    expect(getVisibleWatchlistSymbols(watchlist, [], 'all', quotes, 'custom')).toEqual(watchlist);
  });

  it('filters to group symbols that still exist in watchlist', () => {
    expect(getVisibleWatchlistSymbols(watchlist, groups, 'g1', quotes, 'custom')).toEqual([
      'sz000858',
      'sh600519',
    ]);
  });

  it('sorts by change_desc, change_asc, and amount_desc with missing quotes at the bottom', () => {
    expect(getVisibleWatchlistSymbols(watchlist, [], 'all', quotes, 'change_desc')).toEqual([
      'sz300750',
      'sh600519',
      'sz000858',
      'sh601318',
    ]);
    expect(getVisibleWatchlistSymbols(watchlist, [], 'all', quotes, 'change_asc')).toEqual([
      'sz000858',
      'sh600519',
      'sz300750',
      'sh601318',
    ]);
    expect(getVisibleWatchlistSymbols(watchlist, [], 'all', quotes, 'amount_desc')).toEqual([
      'sz300750',
      'sh600519',
      'sz000858',
      'sh601318',
    ]);
  });

  it('filters to held positions when activeGroupId is POSITIONS_GROUP_ID even if grouped', () => {
    const positions = {
      sh600519: { shares: 100, costPrice: 1400 },
      sh601318: { shares: 200, costPrice: 50 },
    };
    expect(
      getVisibleWatchlistSymbols(watchlist, groups, POSITIONS_GROUP_ID, quotes, 'custom', positions)
    ).toEqual(['sh600519', 'sh601318']);
  });
});

describe('dedupeExclusiveGroups', () => {
  it('normalizes symbols and keeps only the first group when a symbol appears in multiple groups', () => {
    const raw: WatchlistGroup[] = [
      { id: 'g1', name: '白酒', symbols: ['SH600519', 'sz000858', 'sh600519'] },
      { id: 'g2', name: '消费', symbols: ['sh600519', 'sz300750'] },
    ];
    expect(dedupeExclusiveGroups(raw)).toEqual([
      { id: 'g1', name: '白酒', symbols: ['sh600519', 'sz000858'] },
      { id: 'g2', name: '消费', symbols: ['sz300750'] },
    ]);
  });
});

describe('assignSymbolToGroup', () => {
  const initial: WatchlistGroup[] = [
    { id: 'g1', name: '白酒', symbols: ['sh600519', 'sz000858'] },
    { id: 'g2', name: '新能源', symbols: ['sz300750'] },
  ];

  it('moves an ungrouped symbol into a custom group (append by default, prepend with option)', () => {
    expect(assignSymbolToGroup(initial, 'SH601318', 'g2')).toEqual([
      { id: 'g1', name: '白酒', symbols: ['sh600519', 'sz000858'] },
      { id: 'g2', name: '新能源', symbols: ['sz300750', 'sh601318'] },
    ]);
    expect(assignSymbolToGroup(initial, 'sh601318', 'g2', { prepend: true })).toEqual([
      { id: 'g1', name: '白酒', symbols: ['sh600519', 'sz000858'] },
      { id: 'g2', name: '新能源', symbols: ['sh601318', 'sz300750'] },
    ]);
  });

  it('moves a symbol exclusively from one custom group to another', () => {
    expect(assignSymbolToGroup(initial, 'sh600519', 'g2')).toEqual([
      { id: 'g1', name: '白酒', symbols: ['sz000858'] },
      { id: 'g2', name: '新能源', symbols: ['sz300750', 'sh600519'] },
    ]);
  });

  it('moves a symbol back to "all" by removing it from all custom groups', () => {
    expect(assignSymbolToGroup(initial, 'sz000858', 'all')).toEqual([
      { id: 'g1', name: '白酒', symbols: ['sh600519'] },
      { id: 'g2', name: '新能源', symbols: ['sz300750'] },
    ]);
  });

  it('is a no-op preserving order when moving a symbol to its current group', () => {
    const next = assignSymbolToGroup(initial, 'sh600519', 'g1');
    expect(next).toEqual(initial);
  });
});

describe('moveWatchlistSymbol', () => {
  it('moves fromSymbol to toSymbol index even when other symbols sit between them', () => {
    const wl = ['sh600519', 'sz000858', 'sz300750', 'sh601318'];
    expect(moveWatchlistSymbol(wl, 'sh601318', 'sh600519')).toEqual([
      'sh601318',
      'sh600519',
      'sz000858',
      'sz300750',
    ]);
    expect(moveWatchlistSymbol(wl, 'sh600519', 'sz300750')).toEqual([
      'sz000858',
      'sz300750',
      'sh600519',
      'sh601318',
    ]);
  });

  it('is a no-op when symbols are equal or not found', () => {
    const wl = ['sh600519', 'sz000858'];
    expect(moveWatchlistSymbol(wl, 'sh600519', 'sh600519')).toBe(wl);
    expect(moveWatchlistSymbol(wl, 'sh999999', 'sh600519')).toBe(wl);
  });
});

describe('moveWatchlistGroup', () => {
  const groups: WatchlistGroup[] = [
    { id: 'g1', name: '白酒', symbols: ['sh600519'] },
    { id: 'g2', name: '新能源', symbols: ['sz300750'] },
    { id: 'g3', name: '金融', symbols: ['sh601318'] },
  ];

  it('reorders groups by id in both directions', () => {
    expect(moveWatchlistGroup(groups, 'g3', 'g1').map((g) => g.id)).toEqual(['g3', 'g1', 'g2']);
    expect(moveWatchlistGroup(groups, 'g1', 'g3').map((g) => g.id)).toEqual(['g2', 'g3', 'g1']);
  });

  it('is a no-op when ids are equal or missing', () => {
    expect(moveWatchlistGroup(groups, 'g1', 'g1')).toBe(groups);
    expect(moveWatchlistGroup(groups, 'missing', 'g1')).toBe(groups);
  });
});
