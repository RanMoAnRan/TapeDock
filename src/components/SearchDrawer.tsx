import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ToggleEvent as ReactToggleEvent,
} from 'react';
import type { FundCode, FundSearchItem, SearchResultItem, StockSymbol } from '../types/market';
import { FundProvider, QuoteProvider } from '../providers';
import { formatPrice } from '../lib/format';

export type SearchMode = 'stock' | 'fund';

interface SearchDrawerProps {
  popoverId: string;
  open: boolean;
  mode: SearchMode;
  watchlist: StockSymbol[];
  fundWatchlist: FundCode[];
  onModeChange: (mode: SearchMode) => void;
  onOpenChange: (open: boolean) => void;
  onAdd: (symbol: StockSymbol) => void;
  onRemove: (symbol: StockSymbol) => void;
  onSelect: (symbol: StockSymbol) => void;
  onAddFund: (code: FundCode) => void;
  onRemoveFund: (code: FundCode) => void;
  onSelectFund: (code: FundCode) => void;
  onClose: () => void;
}

export function SearchDrawer({
  popoverId,
  open,
  mode,
  watchlist,
  fundWatchlist,
  onModeChange,
  onOpenChange,
  onAdd,
  onRemove,
  onSelect,
  onAddFund,
  onRemoveFund,
  onSelectFund,
  onClose,
}: SearchDrawerProps) {
  const [query, setQuery] = useState('');
  const [stockItems, setStockItems] = useState<SearchResultItem[]>([]);
  const [fundItems, setFundItems] = useState<FundSearchItem[]>([]);
  const [activeIdx, setActiveIdx] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const popoverRef = useRef<HTMLElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const itemRefs = useRef<Array<HTMLDivElement | null>>([]);

  useEffect(() => {
    const el = popoverRef.current;
    if (!el || typeof el.showPopover !== 'function') return;
    const isNativeOpen = el.matches(':popover-open');
    if (open && !isNativeOpen) {
      el.showPopover();
    } else if (!open && isNativeOpen) {
      el.hidePopover();
    }
  }, [open]);

  const handleToggle = (e: ReactToggleEvent<HTMLElement>) => {
    const native = e.nativeEvent as unknown as { newState?: string };
    const nextOpen = native.newState === 'open';
    onOpenChange(nextOpen);
    if (nextOpen) {
      requestAnimationFrame(() => {
        inputRef.current?.focus();
      });
    } else {
      setQuery('');
      setStockItems([]);
      setFundItems([]);
      setError(null);
      setLoading(false);
      setActiveIdx(0);
    }
  };

  const currentCount = mode === 'fund' ? fundItems.length : stockItems.length;

  useEffect(() => {
    setActiveIdx(0);
  }, [mode, stockItems, fundItems]);

  useEffect(() => {
    const el = itemRefs.current[activeIdx];
    if (el && typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({ block: 'nearest' });
    }
  }, [activeIdx]);

  const handleSwitchMode = (nextMode: SearchMode) => {
    if (nextMode === mode) return;
    setStockItems([]);
    setFundItems([]);
    setError(null);
    setActiveIdx(0);
    setLoading(Boolean(query.trim()));
    onModeChange(nextMode);
    requestAnimationFrame(() => {
      inputRef.current?.focus();
    });
  };

  const handleInputKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (currentCount === 0) return;

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIdx((prev) => (prev + 1) % currentCount);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIdx((prev) => (prev - 1 + currentCount) % currentCount);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (mode === 'fund') {
        const target = fundItems[activeIdx];
        if (!target) return;
        if (e.shiftKey) {
          const added = fundWatchlist.includes(target.code);
          if (added) onRemoveFund(target.code);
          else onAddFund(target.code);
        } else {
          onSelectFund(target.code);
          onClose();
        }
      } else {
        const target = stockItems[activeIdx];
        if (!target) return;
        if (e.shiftKey) {
          const added = watchlist.includes(target.symbol);
          if (added) onRemove(target.symbol);
          else onAdd(target.symbol);
        } else {
          onSelect(target.symbol);
          onClose();
        }
      }
    }
  };

  useEffect(() => {
    if (!open) return;
    const trimmed = query.trim();
    if (!trimmed) {
      setStockItems([]);
      setFundItems([]);
      setError(null);
      setLoading(false);
      return;
    }

    let cancelled = false;
    const timer = setTimeout(async () => {
      setLoading(true);
      setError(null);
      try {
        if (mode === 'fund') {
          const res = await FundProvider.searchFunds(trimmed);
          if (!cancelled) {
            setFundItems(res.items);
            setStockItems([]);
          }
        } else {
          const res = await QuoteProvider.searchStocks(trimmed);
          if (!cancelled) {
            setStockItems(res.items);
            setFundItems([]);
          }
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : '搜索失败');
          setStockItems([]);
          setFundItems([]);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, 200);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [open, query, mode]);

  return (
    <search
      ref={popoverRef}
      id={popoverId}
      popover="auto"
      className="card search-box search-popover"
      aria-label={mode === 'fund' ? '搜索场外基金' : '搜索股票'}
      onToggle={handleToggle}
    >
      <div className="search-mode-bar" role="tablist" aria-label="搜索类型">
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'stock'}
          className="search-mode-btn"
          onClick={() => handleSwitchMode('stock')}
        >
          股票 / ETF
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'fund'}
          className="search-mode-btn"
          onClick={() => handleSwitchMode('fund')}
        >
          场外基金
        </button>
      </div>

      <div className="search-input-row">
        <input
          ref={inputRef}
          type="text"
          className="search-input"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={handleInputKeyDown}
          placeholder={
            mode === 'fund'
              ? '输入基金代码 / 名称 / 拼音，如 005827 或 yfd'
              : '输入代码 / 名称 / 拼音，如 600519 或 gzmt'
          }
        />
        <button type="button" className="text-btn" onClick={onClose}>
          关闭
        </button>
      </div>

      {loading && <div className="search-meta">搜索中...</div>}
      {error && <div className="search-meta up">搜索失败：{error}</div>}
      {!loading && !error && query.trim() && currentCount === 0 && (
        <div className="search-meta">
          {mode === 'fund' ? '未找到匹配的场外公募基金' : '未找到匹配的 A 股标的'}
        </div>
      )}

      {mode === 'stock' && stockItems.length > 0 && (
        <>
          <div className="search-meta">
            {stockItems.length > 6 ? `共 ${stockItems.length} 条 · ` : ''}
            ↑↓ 选择 · Enter 看图 · Shift+Enter 加自选
          </div>
          <div className="search-list">
            {stockItems.map((item, idx) => {
              const added = watchlist.includes(item.symbol);
              return (
                <div
                  key={item.symbol}
                  ref={(el) => {
                    itemRefs.current[idx] = el;
                  }}
                  className={`search-item ${idx === activeIdx ? 'active' : ''}`}
                  onMouseEnter={() => setActiveIdx(idx)}
                >
                  <div
                    className="search-item-main"
                    onClick={() => {
                      onSelect(item.symbol);
                      onClose();
                    }}
                  >
                    <div className="stock-name">
                      {item.name}{' '}
                      <span className="stock-code num">
                        {item.market}·{item.code}
                      </span>
                    </div>
                    <div className="stock-code">{item.type}</div>
                  </div>
                  <button
                    type="button"
                    className={`add-chip ${added ? 'added' : ''}`}
                    onClick={() => (added ? onRemove(item.symbol) : onAdd(item.symbol))}
                  >
                    {added ? '已自选' : '+ 自选'}
                  </button>
                </div>
              );
            })}
          </div>
        </>
      )}

      {mode === 'fund' && fundItems.length > 0 && (
        <>
          <div className="search-meta">
            {fundItems.length > 6 ? `共 ${fundItems.length} 条 · ` : ''}
            ↑↓ 选择 · Enter 看重仓 · Shift+Enter 加自选基金
          </div>
          <div className="search-list">
            {fundItems.map((item, idx) => {
              const added = fundWatchlist.includes(item.code);
              return (
                <div
                  key={item.code}
                  ref={(el) => {
                    itemRefs.current[idx] = el;
                  }}
                  className={`search-item ${idx === activeIdx ? 'active' : ''}`}
                  onMouseEnter={() => setActiveIdx(idx)}
                >
                  <div
                    className="search-item-main"
                    onClick={() => {
                      onSelectFund(item.code);
                      onClose();
                    }}
                  >
                    <div className="stock-name">
                      {item.name}{' '}
                      <span className="stock-code num">{item.code}</span>
                    </div>
                    <div className="stock-code num">
                      {[
                        item.type,
                        item.company,
                        item.latestNav !== null ? `净值 ${formatPrice(item.latestNav, 4)}` : '',
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </div>
                  </div>
                  <button
                    type="button"
                    className={`add-chip ${added ? 'added' : ''}`}
                    onClick={() => (added ? onRemoveFund(item.code) : onAddFund(item.code))}
                  >
                    {added ? '已自选' : '+ 自选'}
                  </button>
                </div>
              );
            })}
          </div>
        </>
      )}
    </search>
  );
}
