import type {
  PositionEntry,
  QuoteItem,
  SortMode,
  StockSymbol,
  WatchlistGroup,
} from '../types/market';

export const POSITIONS_GROUP_ID = '__positions__';

function getUngroupedSymbols(
  watchlist: StockSymbol[],
  groups: WatchlistGroup[]
): StockSymbol[] {
  if (groups.length === 0) return [...watchlist];
  const grouped = new Set<StockSymbol>();
  for (const g of groups) {
    for (const sym of g.symbols) {
      grouped.add(sym.toLowerCase());
    }
  }
  return watchlist.filter((sym) => !grouped.has(sym.toLowerCase()));
}

export function dedupeExclusiveGroups(groups: WatchlistGroup[]): WatchlistGroup[] {
  const seen = new Set<StockSymbol>();
  return groups.map((g) => {
    const symbols: StockSymbol[] = [];
    for (const raw of g.symbols) {
      if (typeof raw !== 'string') continue;
      const sym = raw.trim().toLowerCase();
      if (!sym || seen.has(sym)) continue;
      seen.add(sym);
      symbols.push(sym);
    }
    return { ...g, symbols };
  });
}

export function assignSymbolToGroup(
  groups: WatchlistGroup[],
  symbol: StockSymbol,
  targetGroupId: string,
  options?: { prepend?: boolean }
): WatchlistGroup[] {
  const normalized = symbol.toLowerCase();
  const isCustomTarget = targetGroupId !== 'all' && targetGroupId !== POSITIONS_GROUP_ID;
  const targetExists = isCustomTarget && groups.some((g) => g.id === targetGroupId);
  const prepend = Boolean(options?.prepend);

  let changed = false;
  const next = groups.map((g) => {
    const hasSym = g.symbols.some((s) => s.toLowerCase() === normalized);
    if (targetExists && g.id === targetGroupId) {
      if (hasSym) return g;
      changed = true;
      return {
        ...g,
        symbols: prepend ? [normalized, ...g.symbols] : [...g.symbols, normalized],
      };
    }
    if (!hasSym) return g;
    changed = true;
    return {
      ...g,
      symbols: g.symbols.filter((s) => s.toLowerCase() !== normalized),
    };
  });

  return changed ? next : groups;
}

export function moveWatchlistSymbol(
  watchlist: StockSymbol[],
  fromSymbol: StockSymbol,
  toSymbol: StockSymbol
): StockSymbol[] {
  if (fromSymbol === toSymbol) return watchlist;
  const fromIdx = watchlist.indexOf(fromSymbol);
  const toIdx = watchlist.indexOf(toSymbol);
  if (fromIdx === -1 || toIdx === -1 || fromIdx === toIdx) return watchlist;
  const next = [...watchlist];
  const [moved] = next.splice(fromIdx, 1);
  next.splice(toIdx, 0, moved);
  return next;
}

export function moveWatchlistGroup(
  groups: WatchlistGroup[],
  fromGroupId: string,
  toGroupId: string
): WatchlistGroup[] {
  if (fromGroupId === toGroupId) return groups;
  const fromIdx = groups.findIndex((g) => g.id === fromGroupId);
  const toIdx = groups.findIndex((g) => g.id === toGroupId);
  if (fromIdx === -1 || toIdx === -1 || fromIdx === toIdx) return groups;
  const next = [...groups];
  const [moved] = next.splice(fromIdx, 1);
  next.splice(toIdx, 0, moved);
  return next;
}

export function getVisibleWatchlistSymbols(
  watchlist: StockSymbol[],
  groups: WatchlistGroup[],
  activeGroupId: string,
  quotes: Record<StockSymbol, QuoteItem>,
  sortMode: SortMode,
  positions?: Record<StockSymbol, PositionEntry>
): StockSymbol[] {
  let base: StockSymbol[];
  if (activeGroupId === 'all') {
    base = getUngroupedSymbols(watchlist, groups);
  } else if (activeGroupId === POSITIONS_GROUP_ID) {
    base = positions ? watchlist.filter((sym) => Boolean(positions[sym])) : [];
  } else {
    const group = groups.find((g) => g.id === activeGroupId);
    if (!group) {
      base = getUngroupedSymbols(watchlist, groups);
    } else {
      const watchlistSet = new Set(watchlist);
      base = group.symbols.filter((sym) => watchlistSet.has(sym));
    }
  }

  if (sortMode === 'custom') {
    return base;
  }

  return [...base].sort((a, b) => {
    const qa = quotes[a];
    const qb = quotes[b];
    if (!qa && !qb) return 0;
    if (!qa) return 1;
    if (!qb) return -1;

    if (sortMode === 'change_desc') {
      return qb.changePct - qa.changePct;
    }
    if (sortMode === 'change_asc') {
      return qa.changePct - qb.changePct;
    }
    // amount_desc
    return qb.amount - qa.amount;
  });
}
