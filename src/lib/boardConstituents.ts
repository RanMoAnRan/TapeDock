import type { BoardConstituentStock, SectorChartPeriod } from '../types/market';

/**
 * Append a newly loaded page of board constituents while deduplicating any symbols
 * that shifted across page boundaries during live intraday ranking updates.
 */
export function appendConstituentsNextPage(
  existing: readonly BoardConstituentStock[],
  nextItems: readonly BoardConstituentStock[]
): BoardConstituentStock[] {
  if (nextItems.length === 0) return [...existing];
  const indexBySymbol = new Map<string, number>();
  const result = existing.slice();

  for (let i = 0; i < result.length; i += 1) {
    indexBySymbol.set(result[i].symbol, i);
  }

  for (const item of nextItems) {
    const existingIdx = indexBySymbol.get(item.symbol);
    if (existingIdx !== undefined) {
      result[existingIdx] = item;
    } else {
      indexBySymbol.set(item.symbol, result.length);
      result.push(item);
    }
  }

  return result;
}

/**
 * Merge a background page-1 refresh into the currently displayed constituent list:
 * - When only page 1 is loaded, adopt the fresh page-1 ordering directly.
 * - When the user has scrolled into page 2+, update live quote fields in place without
 *   truncating already-loaded pages or jumping scroll position.
 */
export function mergeConstituentsPage1Refresh(
  existing: readonly BoardConstituentStock[],
  freshPage1: readonly BoardConstituentStock[],
  hasMultiplePages = existing.length > freshPage1.length
): BoardConstituentStock[] {
  if (freshPage1.length === 0) return [...existing];
  if (!hasMultiplePages) {
    return [...freshPage1];
  }

  const freshBySymbol = new Map<string, BoardConstituentStock>();
  for (const item of freshPage1) {
    freshBySymbol.set(item.symbol, item);
  }

  const seen = new Set<string>();
  const merged = existing.map((item) => {
    seen.add(item.symbol);
    return freshBySymbol.get(item.symbol) ?? item;
  });

  for (const item of freshPage1) {
    if (!seen.has(item.symbol)) {
      merged.push(item);
    }
  }

  return merged;
}

/**
 * Determine whether further pages exist for infinite-scroll pagination.
 * Stops cleanly if the last page returned fewer raw rows than requested pageSize,
 * preventing infinite loops when filtered A-share count is slightly below reported total.
 */
export function computeHasMoreConstituents(
  loadedCount: number,
  total: number,
  lastPageRawCount: number,
  pageSize: number
): boolean {
  if (pageSize <= 0 || lastPageRawCount < pageSize) return false;
  return loadedCount < total;
}

export function resolveBoardChartReset(
  prev: { boardCode: string | null; period: SectorChartPeriod },
  next: { boardCode: string | null; period: SectorChartPeriod }
): { resetQuote: boolean; resetSeries: boolean } {
  const boardChanged = prev.boardCode !== next.boardCode;
  const periodChanged = prev.period !== next.period;
  return {
    resetQuote: boardChanged,
    resetSeries: boardChanged || periodChanged,
  };
}

export function shouldAutoObserveLoadMore(params: {
  hasMore: boolean;
  loading: boolean;
  loadingMore: boolean;
  loadMoreError: string | null;
}): boolean {
  return Boolean(
    params.hasMore &&
      !params.loading &&
      !params.loadingMore &&
      !params.loadMoreError
  );
}
