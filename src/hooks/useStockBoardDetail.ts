import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  BoardConstituentSort,
  BoardConstituentStock,
  DailyKlineSeries,
  IntradaySeries,
  KlinePeriod,
  MarketStatus,
  SectorChartPeriod,
  StockBoardItem,
} from '../types/market';
import { FundChartProvider, QuoteProvider } from '../providers';
import { toBoardSecid } from '../providers/stockBoards';
import {
  fetchTencentBoardIntraday,
  fetchTencentBoardKline,
  fetchTencentBoardQuote,
  resolveTencentBoardCode,
} from '../providers/tencentBoards';
import {
  appendConstituentsNextPage,
  computeHasMoreConstituents,
  mergeConstituentsPage1Refresh,
  resolveBoardChartReset,
} from '../lib/boardConstituents';
import { setBoundedMap } from '../lib/cache';
import {
  getMarketStatus,
  getNextTradingWakeDelayMs,
  getShanghaiDateStr,
} from '../lib/marketHours';

const BOARD_POLL_MS = 30_000;
const INTRADAY_KLINE_TTL_MS = 60_000;
const PAGE_SIZE = 30;
const MAX_BOARD_KLINE_CACHE = 50;
const MAX_SLEEP_SLICE_MS = 6 * 3600 * 1000;

function isDocumentHidden(): boolean {
  return document.visibilityState === 'hidden';
}

const sessionBoardKlineCache = new Map<
  string,
  { series: DailyKlineSeries; fetchedAt: number; date: string; marketStatus: MarketStatus }
>();

function isBoardKlineFresh(
  entry: { fetchedAt: number; date: string; marketStatus: MarketStatus },
  period: SectorChartPeriod
): boolean {
  const today = getShanghaiDateStr();
  if (entry.date !== today) return false;
  const nowStatus = getMarketStatus();
  if (
    (entry.marketStatus === 'trading' || entry.marketStatus === 'lunch_break') &&
    (nowStatus === 'closed' || nowStatus === 'holiday')
  ) {
    return false;
  }
  if (nowStatus === 'trading' && period === 'day') {
    return Date.now() - entry.fetchedAt < INTRADAY_KLINE_TTL_MS;
  }
  return true;
}

interface UseStockBoardDetailOptions {
  board: StockBoardItem | null;
  period: SectorChartPeriod;
  refreshToken?: number;
}

export function useStockBoardDetail({
  board,
  period,
  refreshToken = 0,
}: UseStockBoardDetailOptions) {
  const [boardQuote, setBoardQuote] = useState<{
    price: number | null;
    changePct: number | null;
  } | null>(null);
  const [intraday, setIntraday] = useState<IntradaySeries | null>(null);
  const [kline, setKline] = useState<DailyKlineSeries | null>(null);
  const [chartLoading, setChartLoading] = useState(false);
  const [chartError, setChartError] = useState<string | null>(null);

  const [sort, setSort] = useState<BoardConstituentSort>('change_desc');
  const [stocks, setStocks] = useState<BoardConstituentStock[]>([]);
  const [total, setTotal] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [stocksLoading, setStocksLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [stocksError, setStocksError] = useState<string | null>(null);
  const [loadMoreError, setLoadMoreError] = useState<string | null>(null);

  const chartReqIdRef = useRef(0);
  const stocksReqIdRef = useRef(0);
  const chartLoadedRef = useRef(false);
  const prevChartRefreshRef = useRef(refreshToken);
  const prevStocksRefreshRef = useRef(refreshToken);
  const prevChartTargetRef = useRef<{ boardCode: string | null; period: SectorChartPeriod }>({
    boardCode: null,
    period,
  });
  const pageRef = useRef(1);
  const stocksRef = useRef<BoardConstituentStock[]>([]);
  const loadingMoreRef = useRef(false);
  const stocksLoadingRef = useRef(false);
  const hasMoreRef = useRef(false);

  stocksRef.current = stocks;
  loadingMoreRef.current = loadingMore;
  stocksLoadingRef.current = stocksLoading;
  hasMoreRef.current = hasMore;

  const boardCode = board?.code ?? null;
  const boardName = board?.name ?? null;
  const boardIsIndustry = board?.isIndustry ?? false;

  useEffect(() => {
    if (!boardCode) {
      setSort('change_desc');
    }
  }, [boardCode]);

  // 1. Load & poll board intraday / K-line chart
  const fetchBoardChart = useCallback(
    async (
      secid: string,
      targetBoardName: string | null,
      targetIsIndustry: boolean,
      targetPeriod: SectorChartPeriod,
      bypassCache: boolean,
      reqId: number
    ) => {
      const cacheKey = `${secid}:${targetPeriod}`;
      const fetchQuoteWithFallback = async (tencentCode: string | null) => {
        if (tencentCode) {
          try {
            const q = await fetchTencentBoardQuote(tencentCode);
            if (q.price !== null || q.changePct !== null) return q;
          } catch {
            // Fall back to Eastmoney quote
          }
        }
        return FundChartProvider.fetchSecidQuote(secid);
      };

      const tencentCode = targetBoardName
        ? await resolveTencentBoardCode(targetBoardName, targetIsIndustry).catch(() => null)
        : null;
      if (chartReqIdRef.current !== reqId) return;

      if (targetPeriod !== 'intraday' && !bypassCache) {
        const cached = sessionBoardKlineCache.get(cacheKey);
        if (cached && isBoardKlineFresh(cached, targetPeriod)) {
          setKline(cached.series);
          setChartError(null);
          setChartLoading(false);
          chartLoadedRef.current = true;
          void fetchQuoteWithFallback(tencentCode)
            .then((q) => {
              if (chartReqIdRef.current === reqId) {
                setBoardQuote({ price: q.price, changePct: q.changePct });
              }
            })
            .catch(() => {});
          return;
        }
      }

      if (!chartLoadedRef.current) {
        setChartLoading(true);
      }
      setChartError(null);

      const fetchSeriesWithFallback = async () => {
        if (tencentCode) {
          try {
            return targetPeriod === 'intraday'
              ? await fetchTencentBoardIntraday(tencentCode)
              : await fetchTencentBoardKline(tencentCode, targetPeriod as KlinePeriod, 250);
          } catch {
            // Fall back to Eastmoney chart
          }
        }
        return targetPeriod === 'intraday'
          ? FundChartProvider.fetchSecidIntraday(secid)
          : FundChartProvider.fetchSecidKline(secid, targetPeriod as KlinePeriod, 250);
      };

      try {
        const [quoteRes, chartRes] = await Promise.all([
          fetchQuoteWithFallback(tencentCode).catch(() => null),
          fetchSeriesWithFallback(),
        ]);
        if (chartReqIdRef.current !== reqId) return;
        if (quoteRes) {
          setBoardQuote({ price: quoteRes.price, changePct: quoteRes.changePct });
        }
        if (targetPeriod === 'intraday') {
          setIntraday(chartRes as IntradaySeries);
        } else {
          const nextKline = chartRes as DailyKlineSeries;
          setBoundedMap(
            sessionBoardKlineCache,
            cacheKey,
            {
              series: nextKline,
              fetchedAt: Date.now(),
              date: getShanghaiDateStr(),
              marketStatus: getMarketStatus(),
            },
            MAX_BOARD_KLINE_CACHE
          );
          setKline(nextKline);
        }
        chartLoadedRef.current = true;
      } catch (err) {
        if (chartReqIdRef.current !== reqId) return;
        setChartError(
          err instanceof Error
            ? err.message
            : targetPeriod === 'intraday'
              ? '板块分时加载失败'
              : '板块K线加载失败'
        );
      } finally {
        if (chartReqIdRef.current === reqId) {
          setChartLoading(false);
        }
      }
    },
    []
  );

  useEffect(() => {
    const reqId = ++chartReqIdRef.current;
    const isManualRefresh = refreshToken !== prevChartRefreshRef.current;
    prevChartRefreshRef.current = refreshToken;

    const { resetQuote, resetSeries } = resolveBoardChartReset(prevChartTargetRef.current, {
      boardCode,
      period,
    });
    prevChartTargetRef.current = { boardCode, period };

    if (resetQuote) {
      setBoardQuote(null);
    }
    if (resetSeries) {
      chartLoadedRef.current = false;
      setIntraday(null);
      setKline(null);
    }
    setChartError(null);

    if (!boardCode) {
      setChartLoading(false);
      return () => {
        chartReqIdRef.current += 1;
      };
    }

    const secid = toBoardSecid(boardCode);
    let disposed = false;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const clearTimer = () => {
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
    };

    const runLoop = async (bypassCache: boolean, fetchEvenIfClosed = true) => {
      if (disposed || isDocumentHidden()) return;
      if (fetchEvenIfClosed || getMarketStatus() === 'trading') {
        await fetchBoardChart(secid, boardName, boardIsIndustry, period, bypassCache, reqId);
        if (disposed || isDocumentHidden()) return;
      }
      if (period !== 'intraday' && period !== 'day') return;
      const delay =
        getMarketStatus() === 'trading' ? BOARD_POLL_MS : getNextTradingWakeDelayMs();
      if (delay !== null) {
        clearTimer();
        timer = setTimeout(() => {
          void runLoop(true, false);
        }, Math.min(delay, MAX_SLEEP_SLICE_MS));
      }
    };

    void runLoop(isManualRefresh, true);

    const handleVisibility = () => {
      if (isDocumentHidden()) {
        clearTimer();
      } else {
        clearTimer();
        if (!chartLoadedRef.current) {
          void runLoop(false, true);
        } else if (period === 'intraday' || period === 'day') {
          if (getMarketStatus() === 'trading') {
            void runLoop(true, true);
          } else {
            const wakeDelay = getNextTradingWakeDelayMs();
            if (wakeDelay !== null) {
              timer = setTimeout(() => {
                void runLoop(true, false);
              }, Math.min(wakeDelay, MAX_SLEEP_SLICE_MS));
            }
          }
        }
      }
    };

    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      disposed = true;
      chartReqIdRef.current += 1;
      clearTimer();
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [boardCode, boardName, boardIsIndustry, period, refreshToken, fetchBoardChart]);

  const applyPage1Merge = useCallback(
    async (
      targetBoardCode: string,
      targetBoardName: string | null,
      targetIsIndustry: boolean,
      targetSort: BoardConstituentSort,
      reqId: number
    ) => {
      const fresh = await QuoteProvider.fetchBoardConstituents(targetBoardCode, {
        page: 1,
        pageSize: PAGE_SIZE,
        sort: targetSort,
        boardName: targetBoardName ?? undefined,
        isIndustry: targetIsIndustry,
      });
      if (stocksReqIdRef.current !== reqId) return;
      const hasMultiplePages = pageRef.current > 1;
      const merged = mergeConstituentsPage1Refresh(
        stocksRef.current,
        fresh.items,
        hasMultiplePages
      );
      stocksRef.current = merged;
      setStocks(merged);
      setStocksError(null);
      setTotal(Math.max(fresh.total, merged.length));
      if (!hasMultiplePages) {
        setHasMore(
          computeHasMoreConstituents(
            merged.length,
            fresh.total,
            fresh.rawCount ?? fresh.items.length,
            PAGE_SIZE
          )
        );
      }
    },
    []
  );

  // 2. Load page 1 constituent stocks on board/sort change & poll page 1 silently during trading
  useEffect(() => {
    const reqId = ++stocksReqIdRef.current;
    pageRef.current = 1;
    setLoadingMore(false);
    setLoadMoreError(null);

    if (!boardCode) {
      stocksRef.current = [];
      setStocks([]);
      setTotal(0);
      setHasMore(false);
      setStocksLoading(false);
      setStocksError(null);
      return () => {
        stocksReqIdRef.current += 1;
      };
    }

    stocksRef.current = [];
    setStocks([]);
    setTotal(0);
    setHasMore(false);
    setStocksLoading(true);
    setStocksError(null);

    let disposed = false;
    let pollTimer: ReturnType<typeof setTimeout> | null = null;

    const clearPollTimer = () => {
      if (pollTimer !== null) {
        clearTimeout(pollTimer);
        pollTimer = null;
      }
    };

    const scheduleSilentRefresh = () => {
      if (disposed || isDocumentHidden()) return;
      const delay =
        getMarketStatus() === 'trading' ? BOARD_POLL_MS : getNextTradingWakeDelayMs();
      if (delay !== null) {
        clearPollTimer();
        pollTimer = setTimeout(() => {
          void runSilentRefresh();
        }, Math.min(delay, MAX_SLEEP_SLICE_MS));
      }
    };

    const runSilentRefresh = async () => {
      if (disposed || isDocumentHidden()) return;
      if (getMarketStatus() === 'trading' && !loadingMoreRef.current) {
        try {
          await applyPage1Merge(boardCode, boardName, boardIsIndustry, sort, reqId);
        } catch {
          // Keep existing constituent snapshot on silent poll failure
        }
      }
      scheduleSilentRefresh();
    };

    QuoteProvider.fetchBoardConstituents(boardCode, {
      page: 1,
      pageSize: PAGE_SIZE,
      sort,
      boardName: boardName ?? undefined,
      isIndustry: boardIsIndustry,
    })
      .then((res) => {
        if (stocksReqIdRef.current !== reqId || disposed) return;
        pageRef.current = 1;
        stocksRef.current = res.items;
        setStocks(res.items);
        setTotal(res.total);
        setHasMore(
          computeHasMoreConstituents(
            res.items.length,
            res.total,
            res.rawCount ?? res.items.length,
            PAGE_SIZE
          )
        );
      })
      .catch((err) => {
        if (stocksReqIdRef.current !== reqId || disposed) return;
        setStocksError(err instanceof Error ? err.message : '板块成分股加载失败');
      })
      .finally(() => {
        if (stocksReqIdRef.current === reqId && !disposed) {
          setStocksLoading(false);
          scheduleSilentRefresh();
        }
      });

    const handleVisibility = () => {
      if (isDocumentHidden()) {
        clearPollTimer();
      } else {
        clearPollTimer();
        void runSilentRefresh();
      }
    };

    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      disposed = true;
      stocksReqIdRef.current += 1;
      clearPollTimer();
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [boardCode, boardName, boardIsIndustry, sort, applyPage1Merge]);

  // 3. In-place manual refresh (R / TopBar refresh) without wiping scrolled multi-page items
  useEffect(() => {
    if (refreshToken === prevStocksRefreshRef.current) return;
    prevStocksRefreshRef.current = refreshToken;
    if (!boardCode || stocksLoadingRef.current) return;

    const reqId = stocksReqIdRef.current;
    if (stocksRef.current.length === 0) {
      setStocksLoading(true);
    }
    setStocksError(null);

    applyPage1Merge(boardCode, boardName, boardIsIndustry, sort, reqId)
      .catch((err) => {
        if (stocksReqIdRef.current === reqId && stocksRef.current.length === 0) {
          setStocksError(err instanceof Error ? err.message : '板块成分股加载失败');
        }
      })
      .finally(() => {
        if (stocksReqIdRef.current === reqId) {
          setStocksLoading(false);
        }
      });
  }, [refreshToken, boardCode, boardName, boardIsIndustry, sort, applyPage1Merge]);

  const loadMore = useCallback(() => {
    if (
      !boardCode ||
      stocksLoadingRef.current ||
      loadingMoreRef.current ||
      !hasMoreRef.current
    ) {
      return;
    }

    const reqId = stocksReqIdRef.current;
    const nextPage = pageRef.current + 1;
    setLoadMoreError(null);
    setLoadingMore(true);

    QuoteProvider.fetchBoardConstituents(boardCode, {
      page: nextPage,
      pageSize: PAGE_SIZE,
      sort,
      boardName: boardName ?? undefined,
      isIndustry: boardIsIndustry,
    })
      .then((res) => {
        if (stocksReqIdRef.current !== reqId) return;
        pageRef.current = nextPage;
        const nextList = appendConstituentsNextPage(stocksRef.current, res.items);
        const nextTotal = Math.max(res.total, nextList.length);
        stocksRef.current = nextList;
        setStocks(nextList);
        setTotal(nextTotal);
        setHasMore(
          computeHasMoreConstituents(
            nextList.length,
            nextTotal,
            res.rawCount ?? res.items.length,
            PAGE_SIZE
          )
        );
      })
      .catch((err) => {
        if (stocksReqIdRef.current === reqId) {
          setLoadMoreError(err instanceof Error ? err.message : '加载更多失败');
        }
      })
      .finally(() => {
        if (stocksReqIdRef.current === reqId) {
          setLoadingMore(false);
        }
      });
  }, [boardCode, boardName, boardIsIndustry, sort]);

  return {
    boardQuote,
    intraday,
    kline,
    chartLoading,
    chartError,
    stocks,
    total,
    sort,
    setSort,
    stocksLoading,
    loadingMore,
    stocksError,
    loadMoreError,
    hasMore,
    loadMore,
  };
}
