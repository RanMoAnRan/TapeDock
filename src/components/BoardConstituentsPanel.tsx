import { useEffect, useMemo, useRef } from 'react';
import type {
  BoardConstituentSort,
  BoardConstituentStock,
  StockSymbol,
} from '../types/market';
import { formatPrice, formatSigned, getTrendClass } from '../lib/format';
import { shouldAutoObserveLoadMore } from '../lib/boardConstituents';

interface BoardConstituentsPanelProps {
  boardName: string;
  currentSymbol: StockSymbol;
  stocks: BoardConstituentStock[];
  total: number;
  sort: BoardConstituentSort;
  loading: boolean;
  loadingMore: boolean;
  errorMsg: string | null;
  loadMoreError?: string | null;
  hasMore: boolean;
  watchlist: StockSymbol[];
  hideNames: boolean;
  onChangeSort: (sort: BoardConstituentSort) => void;
  onLoadMore: () => void;
  onSelectStock: (symbol: StockSymbol, name?: string) => void;
  onAddWatchlist: (symbol: StockSymbol) => void;
  onRemoveWatchlist: (symbol: StockSymbol) => void;
}

const SORT_OPTIONS: Array<{ value: BoardConstituentSort; label: string }> = [
  { value: 'change_desc', label: '涨幅↓' },
  { value: 'change_asc', label: '跌幅↓' },
  { value: 'amount_desc', label: '成交额↓' },
];

export function BoardConstituentsPanel({
  boardName,
  currentSymbol,
  stocks,
  total,
  sort,
  loading,
  loadingMore,
  errorMsg,
  loadMoreError = null,
  hasMore,
  watchlist,
  hideNames,
  onChangeSort,
  onLoadMore,
  onSelectStock,
  onAddWatchlist,
  onRemoveWatchlist,
}: BoardConstituentsPanelProps) {
  const sentinelRef = useRef<HTMLDivElement | null>(null);
  const watchlistSet = useMemo(
    () => new Set(watchlist.map((s) => s.toLowerCase())),
    [watchlist]
  );
  const normalizedCurrent = currentSymbol.toLowerCase();
  const autoObserve = shouldAutoObserveLoadMore({
    hasMore,
    loading,
    loadingMore,
    loadMoreError,
  });

  useEffect(() => {
    if (!autoObserve) return;
    const el = sentinelRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          onLoadMore();
        }
      },
      { rootMargin: '140px' }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [autoObserve, stocks.length, onLoadMore]);

  const countText = total > 0 ? total : stocks.length;

  return (
    <div className="board-constituents-panel" aria-label={`${boardName}板块成分股`}>
      <div className="board-constituents-head">
        <span className="board-constituents-title">
          板块成分股
          {countText > 0 && <span className="card-tab-count num">({countText})</span>}
        </span>

        <div className="board-constituents-sorts" role="tablist" aria-label="成分股排序">
          {SORT_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              type="button"
              role="tab"
              aria-selected={sort === opt.value}
              className={`sort-chip ${sort === opt.value ? 'active' : ''}`}
              onClick={() => onChangeSort(opt.value)}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {loading && stocks.length === 0 ? (
        <div className="watchlist-empty">正在加载板块成分股…</div>
      ) : errorMsg && stocks.length === 0 ? (
        <div className="watchlist-empty up">成分股加载失败：{errorMsg}</div>
      ) : stocks.length === 0 ? (
        <div className="watchlist-empty">暂无板块成分股数据</div>
      ) : (
        <div className="board-constituents-list">
          {stocks.map((item) => {
            const pctTrend =
              item.changePct !== null ? getTrendClass(item.changePct) : 'flat';
            const inList = watchlistSet.has(item.symbol);
            const isCurrent = item.symbol === normalizedCurrent;

            return (
              <div
                key={item.symbol}
                className={`board-stock-row ${isCurrent ? 'is-current' : ''}`}
              >
                <button
                  type="button"
                  className="board-stock-main"
                  onClick={() => onSelectStock(item.symbol, item.name)}
                >
                  <div className="board-stock-info">
                    <div className="stock-name-row">
                      <span className="stock-name">
                        {hideNames ? item.code : item.name}
                      </span>
                      {isCurrent && (
                        <span className="meta-dot-tag" title="当前正在查看的个股">
                          当前
                        </span>
                      )}
                    </div>
                    <div className="stock-code num">{item.symbol.toUpperCase()}</div>
                  </div>

                  <div className={`board-stock-price num ${pctTrend}`}>
                    {item.price !== null ? formatPrice(item.price, 2) : '--'}
                  </div>

                  <span className={`pct-pill num ${pctTrend}`}>
                    {item.changePct !== null ? formatSigned(item.changePct, '%') : '--'}
                  </span>
                </button>

                <button
                  type="button"
                  className={`sector-fund-add-btn ${inList ? 'added' : ''}`}
                  title={inList ? '从自选股移除' : '加入自选股'}
                  aria-label={
                    inList ? `从自选股移除 ${item.name}` : `将 ${item.name} 加入自选股`
                  }
                  onClick={() =>
                    inList ? onRemoveWatchlist(item.symbol) : onAddWatchlist(item.symbol)
                  }
                >
                  {inList ? '✓' : '+'}
                </button>
              </div>
            );
          })}

          {hasMore && (
            <div ref={sentinelRef} className="board-load-more-wrap">
              <button
                type="button"
                className="text-btn num"
                disabled={loadingMore}
                onClick={onLoadMore}
              >
                {loadingMore
                  ? `加载中… (${stocks.length}/${total})`
                  : loadMoreError
                    ? `加载失败，点击重试 (${stocks.length}/${total})`
                    : `加载更多 (${stocks.length}/${total})`}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
