import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ToggleEvent as ReactToggleEvent,
} from 'react';
import {
  DEFAULT_INDICES,
  INDEX_PRESETS,
  type AlertCondition,
  type AlertRule,
  type DailyKlineSeries,
  type IntradaySeries,
  type KlinePeriod,
  type PositionEntry,
  type QuoteItem,
  type StockBoardItem,
  type StockSymbol,
} from '../types/market';
import { rankStockBoards, selectInlinePreviewBoards } from '../providers/stockBoards';
import { isMobileRuntime } from '../lib/platform';
import {
  formatAmountWan,
  formatCapYi,
  formatNullableNumber,
  formatPrice,
  formatSigned,
  formatVolume,
  getPriceLimitState,
  getTrendClass,
} from '../lib/format';
import { computePositionPnl, formatMoneySigned } from '../lib/portfolio';
import { formatAlertCondition } from '../lib/alerts';
import { computeIntradayDailyMas } from '../lib/intradayMa';
import { useStockBoardDetail } from '../hooks/useStockBoardDetail';
import { IntradayChart } from './IntradayChart';
import { DailyKlineChart } from './DailyKlineChart';
import { OrderBookPanel } from './OrderBookPanel';

const BoardConstituentsPanel = lazy(() => import('./BoardConstituentsPanel')
  .then((m) => ({ default: m.BoardConstituentsPanel })));

interface IntradayDetailProps {
  symbol: StockSymbol;
  quote?: QuoteItem;
  boards?: StockBoardItem[];
  series: IntradaySeries | null;
  loading: boolean;
  error: string | null;
  dailySeries: DailyKlineSeries | null;
  klineByPeriod: Partial<Record<KlinePeriod, DailyKlineSeries>>;
  dailyLoading: boolean;
  dailyError: string | null;
  onRequestKline: (symbol: StockSymbol, period: KlinePeriod) => void;
  navSymbols?: StockSymbol[];
  onNavigate?: (symbol: StockSymbol) => void;
  inWatchlist: boolean;
  watchlist: StockSymbol[];
  hideNames: boolean;
  refreshToken?: number;
  activeBoard: StockBoardItem | null;
  onChangeActiveBoard: (board: StockBoardItem | null) => void;
  onSelectConstituentStock: (symbol: StockSymbol, name?: string) => void;
  position?: PositionEntry;
  alerts: AlertRule[];
  note: string;
  isBadgePinned: boolean;
  maskAmounts: boolean;
  onToggleBadgePin: (symbol: StockSymbol) => void;
  onSavePosition: (symbol: StockSymbol, entry: PositionEntry | null) => void;
  onSaveNote: (symbol: StockSymbol, text: string) => void;
  onAddAlert: (symbol: StockSymbol, condition: AlertCondition, threshold: number) => void;
  onToggleAlert: (id: string) => void;
  onResetAlert: (id: string) => void;
  onRemoveAlert: (id: string) => void;
  onAdd: (symbol: StockSymbol) => void;
  onRemove: (symbol: StockSymbol) => void;
  onBack: () => void;
}

type ChartTab = 'intraday' | KlinePeriod;

function isTypingElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
}

export function IntradayDetail({
  symbol,
  quote,
  boards = [],
  series,
  loading,
  error,
  dailySeries,
  klineByPeriod,
  dailyLoading,
  dailyError,
  onRequestKline,
  navSymbols = [],
  onNavigate,
  inWatchlist,
  watchlist,
  hideNames,
  refreshToken = 0,
  activeBoard,
  onChangeActiveBoard,
  onSelectConstituentStock,
  position,
  alerts,
  note,
  isBadgePinned,
  maskAmounts,
  onToggleBadgePin,
  onSavePosition,
  onSaveNote,
  onAddAlert,
  onToggleAlert,
  onResetAlert,
  onRemoveAlert,
  onAdd,
  onRemove,
  onBack,
}: IntradayDetailProps) {
  const isMobile = useMemo(() => isMobileRuntime(), []);
  const [chartTab, setChartTab] = useState<ChartTab>('intraday');
  const [toolsOpen, setToolsOpen] = useState(false);
  const [boardsPopoverOpen, setBoardsPopoverOpen] = useState(false);
  const boardsPopoverId = useId();
  const boardsPopoverRef = useRef<HTMLDivElement | null>(null);

  const [sharesInput, setSharesInput] = useState('');
  const [costInput, setCostInput] = useState('');
  const [noteInput, setNoteInput] = useState(note);

  const [alertCond, setAlertCond] = useState<AlertCondition>('price_above');
  const [alertThreshold, setAlertThreshold] = useState('');
  const detailBodyRef = useRef<HTMLDivElement | null>(null);

  const closeBoardsPopover = useCallback(() => {
    const el = boardsPopoverRef.current;
    if (el && typeof el.hidePopover === 'function') {
      try {
        if (el.matches(':popover-open')) {
          el.hidePopover();
        }
      } catch {
        // Ignore if :popover-open is unsupported in fallback environments
      }
    }
    setBoardsPopoverOpen(false);
  }, []);

  const handleBoardsPopoverToggle = (e: ReactToggleEvent<HTMLDivElement>) => {
    const native = e.nativeEvent as unknown as { newState?: string };
    setBoardsPopoverOpen(native.newState === 'open');
  };

  // Preserve chartTab when switching stocks via J/K or ‹/› so users can scan K-lines smoothly
  useEffect(() => {
    setAlertThreshold('');
    closeBoardsPopover();
    onChangeActiveBoard(null);
    if (detailBodyRef.current) {
      detailBodyRef.current.scrollTop = 0;
    }
  }, [symbol, onChangeActiveBoard, closeBoardsPopover]);

  useEffect(() => {
    setSharesInput(position ? String(position.shares) : '');
    setCostInput(position ? String(position.costPrice) : '');
  }, [symbol, position]);

  useEffect(() => {
    setNoteInput(note);
  }, [symbol, note]);

  // Load daily K-line on detail open so intraday chart can display 5/7/10-day MA lines immediately
  useEffect(() => {
    onRequestKline(symbol, 'day');
  }, [symbol, onRequestKline]);

  // Load week/month K-line on demand when tab is selected (in stock view)
  useEffect(() => {
    if (!activeBoard && (chartTab === 'week' || chartTab === 'month')) {
      onRequestKline(symbol, chartTab);
    }
  }, [symbol, chartTab, activeBoard, onRequestKline]);

  const {
    boardQuote,
    intraday: boardIntraday,
    kline: boardKline,
    chartLoading: boardChartLoading,
    chartError: boardChartError,
    stocks: boardStocks,
    total: boardTotal,
    sort: boardSort,
    setSort: setBoardSort,
    stocksLoading: boardStocksLoading,
    loadingMore: boardLoadingMore,
    stocksError: boardStocksError,
    loadMoreError: boardLoadMoreError,
    hasMore: boardHasMore,
    loadMore: loadMoreBoardStocks,
  } = useStockBoardDetail({
    board: activeBoard,
    period: chartTab,
    refreshToken,
  });

  const navIndex = navSymbols.indexOf(symbol);
  const canNavigate = Boolean(onNavigate && navSymbols.length > 1 && navIndex !== -1);

  useEffect(() => {
    if (!boardsPopoverOpen) return;
    const onEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        closeBoardsPopover();
      }
    };
    window.addEventListener('keydown', onEscape);
    return () => window.removeEventListener('keydown', onEscape);
  }, [boardsPopoverOpen, closeBoardsPopover]);

  useEffect(() => {
    if (!canNavigate || !onNavigate || boardsPopoverOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (isTypingElement(e.target) || e.metaKey || e.ctrlKey || e.altKey) return;
      const lower = e.key.toLowerCase();
      if (lower === 'j' || e.key === ']') {
        e.preventDefault();
        const nextIdx = (navIndex + 1) % navSymbols.length;
        onNavigate(navSymbols[nextIdx]);
      } else if (lower === 'k' || e.key === '[') {
        e.preventDefault();
        const prevIdx = (navIndex - 1 + navSymbols.length) % navSymbols.length;
        onNavigate(navSymbols[prevIdx]);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [canNavigate, navIndex, navSymbols, onNavigate, boardsPopoverOpen]);

  const isIndex =
    quote?.kind === 'index' ||
    DEFAULT_INDICES.includes(symbol) ||
    INDEX_PRESETS.some((p) => p.symbol === symbol);
  const isEtf = quote?.kind === 'etf';

  const rankedBoards = useMemo(
    () => (isIndex || isEtf ? [] : rankStockBoards(boards, quote?.changePct ?? null)),
    [isIndex, isEtf, boards, quote?.changePct]
  );
  const industryBoards = useMemo(
    () => rankedBoards.filter((b) => b.isIndustry),
    [rankedBoards]
  );
  const conceptBoards = useMemo(
    () => rankedBoards.filter((b) => !b.isIndustry),
    [rankedBoards]
  );
  const previewBoards = useMemo(
    () => selectInlinePreviewBoards(rankedBoards, activeBoard, 2),
    [rankedBoards, activeBoard]
  );
  const hasMoreBoards = rankedBoards.length > 2;

  useEffect(() => {
    if (!hasMoreBoards && boardsPopoverOpen) {
      setBoardsPopoverOpen(false);
    }
  }, [hasMoreBoards, boardsPopoverOpen]);

  const handleSelectBoard = (board: StockBoardItem) => {
    if (activeBoard?.code === board.code) {
      onChangeActiveBoard(null);
    } else {
      const wasInBoard = activeBoard !== null;
      onChangeActiveBoard(board);
      if (!wasInBoard) {
        setChartTab('intraday');
      }
    }
    closeBoardsPopover();
  };

  const trend = quote ? getTrendClass(quote.changePct) : 'flat';
  const decimals = quote?.priceDecimals ?? dailySeries?.priceDecimals ?? 2;
  const limitState = getPriceLimitState(quote);
  const symbolAlerts = alerts.filter((a) => a.symbol === symbol.toLowerCase());
  const enabledPriceAlerts = symbolAlerts.filter(
    (a): a is AlertRule & { condition: 'price_above' | 'price_below' } =>
      a.enabled && (a.condition === 'price_above' || a.condition === 'price_below')
  );
  const pnl = position && quote ? computePositionPnl(position, quote) : null;
  const dailyMas = computeIntradayDailyMas(
    dailySeries?.candles,
    series?.date ?? '',
    quote?.price ?? series?.points[series.points.length - 1]?.price
  );
  const activeKlineSeries =
    chartTab === 'intraday' ? null : (klineByPeriod[chartTab] ?? null);

  const handleSavePosition = () => {
    const shares = Number(sharesInput);
    const costPrice = Number(costInput);
    if (Number.isFinite(shares) && shares > 0 && Number.isFinite(costPrice) && costPrice > 0) {
      onSavePosition(symbol, { shares, costPrice });
    }
  };

  const handleAddAlert = () => {
    const val = Number(alertThreshold);
    if (!Number.isFinite(val) || val <= 0) return;
    onAddAlert(symbol, alertCond, val);
    setAlertThreshold('');
  };

  return (
    <section className="card detail-card" aria-label="股票详情">
      <div className="detail-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
          <button type="button" className="back-btn" onClick={onBack}>
            ← 返回
          </button>
          {canNavigate && onNavigate && (
            <div className="detail-nav-group">
              <button
                type="button"
                className="detail-nav-btn"
                title={`上一只 (K / [) · ${navIndex + 1}/${navSymbols.length}`}
                onClick={() =>
                  onNavigate(navSymbols[(navIndex - 1 + navSymbols.length) % navSymbols.length])
                }
              >
                ‹
              </button>
              <button
                type="button"
                className="detail-nav-btn"
                title={`下一只 (J / ]) · ${navIndex + 1}/${navSymbols.length}`}
                onClick={() => onNavigate(navSymbols[(navIndex + 1) % navSymbols.length])}
              >
                ›
              </button>
            </div>
          )}
        </div>
        <div className="stock-code num" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {quote?.name || series?.name || symbol} · {symbol.toUpperCase()}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
          {!isMobile && (
            <button
              type="button"
              className={`add-chip ${isBadgePinned ? 'pinned' : ''}`}
              title={isBadgePinned ? '取消扩展图标 Badge 盯盘' : '钉选到扩展图标实时显示涨跌幅'}
              onClick={() => onToggleBadgePin(symbol)}
            >
              {isBadgePinned ? '已钉' : '钉图标'}
            </button>
          )}
          {!isIndex && (
            <button
              type="button"
              className={`add-chip ${inWatchlist ? 'added' : ''}`}
              onClick={() => (inWatchlist ? onRemove(symbol) : onAdd(symbol))}
            >
              {inWatchlist ? '已自选' : '+ 自选'}
            </button>
          )}
        </div>
      </div>

      <div ref={detailBodyRef} className="detail-body">
      <div className="detail-hero">
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 6 }}>
          <div className={`detail-price num ${trend}`}>
            {quote ? formatPrice(quote.price, decimals) : '--'}
          </div>
          {limitState === 'limit_up' && <span className="limit-badge up">涨停</span>}
          {limitState === 'limit_down' && <span className="limit-badge down">跌停</span>}
        </div>
        <div className={`detail-change num ${trend}`}>
          {quote
            ? `${formatSigned(quote.change, '', decimals)} (${formatSigned(quote.changePct, '%')})`
            : '--'}
        </div>
      </div>

      {previewBoards.length > 0 && (
        <div className="stock-boards-bar" aria-label="行业板块与概念板块">
          <span className="stock-boards-label">行业/概念</span>
          <div className="stock-boards-strip num">
            {previewBoards.map((board) => {
              const bTrend = getTrendClass(board.changePct);
              const isBoardActive = activeBoard?.code === board.code;
              return (
                <button
                  key={board.code}
                  type="button"
                  aria-pressed={isBoardActive}
                  className={`stock-board-pill clickable ${board.isIndustry ? 'industry' : ''} ${bTrend} ${isBoardActive ? 'active' : ''}`}
                  title={
                    isBoardActive
                      ? `点击返回个股走势（当前查看：${board.name}）`
                      : board.isIndustry
                        ? `行业板块：${board.name}（今日 ${formatSigned(board.changePct, '%')}），点击查看板块分时与成分股`
                        : `概念板块：${board.name}（今日 ${formatSigned(board.changePct, '%')}），点击查看板块分时与成分股`
                  }
                  onClick={() => handleSelectBoard(board)}
                >
                  <span className="stock-board-pill-name">
                    {board.isIndustry ? '行业·' : '概念·'}
                    {board.name}
                  </span>
                  <span className="stock-board-pill-pct">
                    {formatSigned(board.changePct, '%')}
                  </span>
                </button>
              );
            })}
          </div>
          {hasMoreBoards && (
            <>
              <button
                type="button"
                className={`stock-board-more num ${boardsPopoverOpen ? 'active' : ''}`}
                aria-expanded={boardsPopoverOpen}
                aria-controls={boardsPopoverId}
                popoverTarget={boardsPopoverId}
                popoverTargetAction="toggle"
                title="查看全部行业板块与概念板块"
              >
                全部 {rankedBoards.length} ▾
              </button>
              <div
                ref={boardsPopoverRef}
                id={boardsPopoverId}
                popover="auto"
                className="stock-boards-popover"
                data-stock-boards-popover={boardsPopoverOpen ? 'open' : undefined}
                aria-label="全部行业板块与概念板块"
                onToggle={handleBoardsPopoverToggle}
              >
                <div className="stock-boards-popover-head">
                  <span className="stock-boards-popover-title num">
                    行业板块 + 概念板块 · 共 {rankedBoards.length} 个
                  </span>
                  <button
                    type="button"
                    className="stock-boards-popover-close"
                    aria-label="关闭板块浮层"
                    onClick={closeBoardsPopover}
                  >
                    ×
                  </button>
                </div>
                <div className="stock-boards-popover-body num">
                  {industryBoards.length > 0 && (
                    <div className="stock-boards-section">
                      <div className="stock-boards-section-title">行业板块</div>
                      <div className="stock-boards-popover-grid">
                        {industryBoards.map((board) => {
                          const bTrend = getTrendClass(board.changePct);
                          const isBoardActive = activeBoard?.code === board.code;
                          return (
                            <button
                              key={board.code}
                              type="button"
                              aria-pressed={isBoardActive}
                              className={`stock-board-grid-item industry ${bTrend} ${isBoardActive ? 'active' : ''}`}
                              title={
                                isBoardActive
                                  ? `点击返回个股走势（当前查看：${board.name}）`
                                  : `行业板块：${board.name}（今日 ${formatSigned(board.changePct, '%')}）`
                              }
                              onClick={() => handleSelectBoard(board)}
                            >
                              <span className="stock-board-item-name">
                                <span className="stock-board-industry-tag">行业</span>
                                <span className="stock-board-item-label">{board.name}</span>
                              </span>
                              <span className="stock-board-item-pct">
                                {formatSigned(board.changePct, '%')}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                  {conceptBoards.length > 0 && (
                    <div className="stock-boards-section">
                      <div className="stock-boards-section-title">
                        概念板块 · {conceptBoards.length}
                      </div>
                      <div className="stock-boards-popover-grid">
                        {conceptBoards.map((board) => {
                          const bTrend = getTrendClass(board.changePct);
                          const isBoardActive = activeBoard?.code === board.code;
                          return (
                            <button
                              key={board.code}
                              type="button"
                              aria-pressed={isBoardActive}
                              className={`stock-board-grid-item ${bTrend} ${isBoardActive ? 'active' : ''}`}
                              title={
                                isBoardActive
                                  ? `点击返回个股走势（当前查看：${board.name}）`
                                  : `概念板块：${board.name}（今日 ${formatSigned(board.changePct, '%')}）`
                              }
                              onClick={() => handleSelectBoard(board)}
                            >
                              <span className="stock-board-item-name">
                                <span className="stock-board-item-label">{board.name}</span>
                              </span>
                              <span className="stock-board-item-pct">
                                {formatSigned(board.changePct, '%')}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {activeBoard && (
        <div className="stock-board-chart-bar">
          <span className="stock-board-chart-title num">
            <span>{activeBoard.isIndustry ? '行业板块' : '概念板块'} · {activeBoard.name}</span>
            <span className={getTrendClass(boardQuote?.changePct ?? activeBoard.changePct)}>
              {formatSigned(boardQuote?.changePct ?? activeBoard.changePct, '%')}
            </span>
          </span>
          <button
            type="button"
            className="text-btn"
            style={{ fontSize: 11, flexShrink: 0 }}
            onClick={() => onChangeActiveBoard(null)}
          >
            ← 返回个股走势
          </button>
        </div>
      )}

      <div className="detail-tabs">
        {(
          [
            ['intraday', '分时'],
            ['day', '日K'],
            ['week', '周K'],
            ['month', '月K'],
          ] as const
        ).map(([tab, label]) => (
          <button
            key={tab}
            type="button"
            className={`detail-tab ${chartTab === tab ? 'active' : ''}`}
            onClick={() => setChartTab(tab)}
          >
            {label}
          </button>
        ))}
      </div>

      {activeBoard ? (
        <>
          {chartTab === 'intraday' ? (
            <>
              {boardChartLoading && !boardIntraday && (
                <div className="watchlist-empty">板块分时数据加载中...</div>
              )}
              {boardChartError && !boardIntraday && (
                <div className="watchlist-empty up">板块分时加载失败：{boardChartError}</div>
              )}
              {boardIntraday && <IntradayChart series={boardIntraday} priceDecimals={2} />}
            </>
          ) : (
            <>
              {boardChartLoading && !boardKline && (
                <div className="watchlist-empty">
                  板块{chartTab === 'week' ? '周K' : chartTab === 'month' ? '月K' : '日K'}数据加载中...
                </div>
              )}
              {boardChartError && !boardKline && (
                <div className="watchlist-empty up">板块K线加载失败：{boardChartError}</div>
              )}
              {boardKline && (
                <DailyKlineChart
                  key={`${activeBoard.code}-${chartTab}`}
                  series={boardKline}
                  priceDecimals={2}
                />
              )}
            </>
          )}

          <Suspense fallback={<div className="watchlist-empty" role="status">板块成分加载中…</div>}><BoardConstituentsPanel
            boardName={activeBoard.name}
            currentSymbol={symbol}
            stocks={boardStocks}
            total={boardTotal}
            sort={boardSort}
            loading={boardStocksLoading}
            loadingMore={boardLoadingMore}
            errorMsg={boardStocksError}
            loadMoreError={boardLoadMoreError}
            hasMore={boardHasMore}
            watchlist={watchlist}
            hideNames={hideNames}
            onChangeSort={setBoardSort}
            onLoadMore={loadMoreBoardStocks}
            onSelectStock={onSelectConstituentStock}
            onAddWatchlist={onAdd}
            onRemoveWatchlist={onRemove}
          /></Suspense>
        </>
      ) : (
        <>
      {chartTab === 'intraday' ? (
        <>
          {loading && !series && <div className="watchlist-empty">分时数据加载中...</div>}
          {error && !series && <div className="watchlist-empty up">分时加载失败：{error}</div>}
          {series && (
            <IntradayChart
              series={series}
              priceDecimals={decimals}
              dailyMas={dailyMas}
              costPrice={position?.costPrice}
              priceAlerts={enabledPriceAlerts}
            />
          )}
        </>
      ) : (
        <>
          {dailyLoading && !activeKlineSeries && (
            <div className="watchlist-empty">
              {chartTab === 'week' ? '周K' : chartTab === 'month' ? '月K' : '日K'}数据加载中...
            </div>
          )}
          {dailyError && !activeKlineSeries && (
            <div className="watchlist-empty up">K线加载失败：{dailyError}</div>
          )}
          {activeKlineSeries && (
            <DailyKlineChart
              key={`${symbol}-${chartTab}`}
              series={activeKlineSeries}
              priceDecimals={decimals}
            />
          )}
        </>
      )}

      {quote && !isIndex && (quote.bids?.length || quote.asks?.length) ? (
        <OrderBookPanel
          bids={quote.bids ?? []}
          asks={quote.asks ?? []}
          prevClose={quote.prevClose}
          priceDecimals={decimals}
        />
      ) : null}

      {quote && (
        <div className="metrics-grid">
          <div className="metric-cell">
            <div className="metric-label">今开</div>
            <div className="metric-value num">{formatPrice(quote.open, decimals)}</div>
          </div>
          <div className="metric-cell">
            <div className="metric-label">最高</div>
            <div className="metric-value num">{formatPrice(quote.high, decimals)}</div>
          </div>
          <div className="metric-cell">
            <div className="metric-label">成交量</div>
            <div className="metric-value num">{formatVolume(quote.volume)}</div>
          </div>
          <div className="metric-cell">
            <div className="metric-label">昨收</div>
            <div className="metric-value num">{formatPrice(quote.prevClose, decimals)}</div>
          </div>
          <div className="metric-cell">
            <div className="metric-label">最低</div>
            <div className="metric-value num">{formatPrice(quote.low, decimals)}</div>
          </div>
          <div className="metric-cell">
            <div className="metric-label">成交额</div>
            <div className="metric-value num">{formatAmountWan(quote.amount)}</div>
          </div>
          <div className="metric-cell">
            <div className="metric-label">换手率</div>
            <div className="metric-value num">{formatNullableNumber(quote.turnoverRate, '%')}</div>
          </div>
          <div className="metric-cell">
            <div className="metric-label">市盈率</div>
            <div className="metric-value num">{formatNullableNumber(quote.peRatio)}</div>
          </div>
          <div className="metric-cell">
            <div className="metric-label">总市值</div>
            <div className="metric-value num">{formatCapYi(quote.totalMarketCap)}</div>
          </div>
        </div>
      )}

      {/* Position & Alert Tools */}
      <div className="detail-tools">
        <button
          type="button"
          className="detail-tools-toggle"
          onClick={() => setToolsOpen((v) => !v)}
        >
          <span>
            持仓 / 预警 / 备忘
            {position ? ' · 已持仓' : ''}
            {symbolAlerts.length > 0 ? ` · ${symbolAlerts.length}条预警` : ''}
            {note ? ' · 有备忘' : ''}
          </span>
          <span>{toolsOpen ? '收起 ▲' : '展开 ▼'}</span>
        </button>

        {toolsOpen && (
          <div className="detail-tools-body">
            {!isIndex && (
              <div className="tool-subblock">
                <div className="tool-subtitle">
                  <span>本地持仓</span>
                  {pnl && (
                    <span className={`num ${getTrendClass(pnl.totalPnl)}`}>
                      今日 {formatMoneySigned(pnl.todayPnl, maskAmounts)} · 累计{' '}
                      {formatMoneySigned(pnl.totalPnl, maskAmounts)} ({formatSigned(pnl.totalPnlPct, '%')})
                    </span>
                  )}
                </div>
                <div className="tool-form-row">
                  <input
                    type="number"
                    className="mini-input num"
                    placeholder="持仓股数"
                    min="0"
                    step="100"
                    value={sharesInput}
                    onChange={(e) => setSharesInput(e.target.value)}
                  />
                  <input
                    type="number"
                    className="mini-input num"
                    placeholder="成本价"
                    min="0"
                    step="0.01"
                    value={costInput}
                    onChange={(e) => setCostInput(e.target.value)}
                  />
                  <button type="button" className="add-chip" onClick={handleSavePosition}>
                    保存
                  </button>
                  {position && (
                    <button
                      type="button"
                      className="text-btn"
                      style={{ color: 'var(--muted)', fontSize: 11 }}
                      onClick={() => onSavePosition(symbol, null)}
                    >
                      清空
                    </button>
                  )}
                </div>
              </div>
            )}

            <div className="tool-subblock">
              <div className="tool-subtitle">
                <span>条件预警（桌面通知 + 侧栏提醒）</span>
              </div>
              <div className="tool-form-row">
                <select
                  className="mini-select"
                  value={alertCond}
                  onChange={(e) => setAlertCond(e.target.value as AlertCondition)}
                >
                  <option value="price_above">价格 ≥</option>
                  <option value="price_below">价格 ≤</option>
                  <option value="pct_above">涨幅 ≥ %</option>
                  <option value="pct_below">跌幅 ≤ %</option>
                </select>
                <input
                  type="number"
                  className="mini-input num"
                  placeholder={alertCond.startsWith('price') ? '目标价' : '百分比'}
                  min="0"
                  step="0.01"
                  value={alertThreshold}
                  onChange={(e) => setAlertThreshold(e.target.value)}
                />
                <button type="button" className="add-chip" onClick={handleAddAlert}>
                  + 添加
                </button>
              </div>

              {symbolAlerts.length > 0 && (
                <div className="alert-rule-list">
                  {symbolAlerts.map((rule) => (
                    <div key={rule.id} className="alert-rule-row num">
                      <label className="boss-check-label">
                        <input
                          type="checkbox"
                          checked={rule.enabled}
                          onChange={() => onToggleAlert(rule.id)}
                        />
                        <span className={!rule.enabled ? 'boss-done' : ''}>
                          {formatAlertCondition(rule.condition, rule.threshold, decimals)}
                        </span>
                      </label>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        {rule.lastTriggeredDate && (
                          <>
                            <span className="stock-code">已触发</span>
                            <button
                              type="button"
                              className="text-btn"
                              style={{ fontSize: 10, padding: '0 2px' }}
                              title="重置今日触发状态以便再次提醒"
                              onClick={() => onResetAlert(rule.id)}
                            >
                              重置
                            </button>
                          </>
                        )}
                        <button
                          type="button"
                          className="boss-del-btn"
                          title="删除预警"
                          onClick={() => onRemoveAlert(rule.id)}
                        >
                          ×
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="tool-subblock">
              <div className="tool-subtitle">
                <span>盯盘备忘（买卖计划 / 观察逻辑）</span>
              </div>
              <div className="tool-form-row">
                <input
                  type="text"
                  className="mini-input"
                  placeholder="例：跌破20日线减半仓 / 等中报"
                  maxLength={120}
                  value={noteInput}
                  onChange={(e) => setNoteInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') onSaveNote(symbol, noteInput);
                  }}
                />
                <button
                  type="button"
                  className="add-chip"
                  onClick={() => onSaveNote(symbol, noteInput)}
                >
                  保存
                </button>
                {note && (
                  <button
                    type="button"
                    className="text-btn"
                    style={{ color: 'var(--muted)', fontSize: 11 }}
                    onClick={() => {
                      setNoteInput('');
                      onSaveNote(symbol, '');
                    }}
                  >
                    清空
                  </button>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
        </>
      )}
      </div>
    </section>
  );
}
