import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  DEFAULT_INDICES,
  type DailyKlineSeries,
  type DataFreshness,
  type ExchangeBreadthQuote,
  type ExchangeTurnoverBaseline,
  type IntradaySeries,
  type KlinePeriod,
  type MarketExchangeId,
  type MarketOverviewMetrics,
  type MarketStatus,
  type QuoteCacheSnapshot,
  type QuoteItem,
  type StockBoardItem,
  type StockSymbol,
} from '../types/market';
import { QuoteProvider } from '../providers';
import {
  getMarketStatus,
  getNextPollDelayMs,
  getNextTradingWakeDelayMs,
  getShanghaiDateStr,
} from '../lib/marketHours';
import { computeMarketOverview, shouldRefreshTurnoverBaselines } from '../lib/marketOverview';
import { setBoundedRecord, shareInFlight } from '../lib/cache';
import { isCompleteQuoteBatch, mergeQuoteItems } from '../lib/quoteCache';

interface UseQuotePollerOptions {
  watchlist: StockSymbol[];
  sparklineSymbols?: StockSymbol[];
  indices: StockSymbol[];
  extraSymbols?: StockSymbol[];
  selectedSymbol: StockSymbol | null;
  pollIntervalSec: number;
  hydrated: boolean;
  active: boolean;
  overviewEnabled: boolean;
  initialCache: QuoteCacheSnapshot | null;
  onCachePersist: (items: QuoteItem[], fetchedAt: number, symbols: StockSymbol[]) => void;
}

const INTRADAY_POLL_MS = 15_000;
const MARKET_OVERVIEW_POLL_MS = 15_000;
const STOCK_BOARDS_POLL_MS = 30_000;
const WATCHLIST_INTRADAY_POLL_MS = 60_000;
const WATCHLIST_INTRADAY_THROTTLE_MS = 30_000;
const WATCHLIST_INTRADAY_CONCURRENCY = 4;
const MAX_CACHE_ITEMS = 60;
const MAX_SLEEP_SLICE_MS = 6 * 3600 * 1000;

function isDocumentHidden(): boolean {
  return document.visibilityState === 'hidden';
}

function isNonStockForBoards(symbol: StockSymbol, quote?: QuoteItem): boolean {
  if (quote?.kind === 'index' || quote?.kind === 'etf') return true;
  const code = symbol.toLowerCase();
  return (
    code.startsWith('sh000') ||
    code.startsWith('sz399') ||
    code.startsWith('bj899') ||
    code.startsWith('sh51') ||
    code.startsWith('sh56') ||
    code.startsWith('sh58') ||
    code.startsWith('sz15') ||
    code.startsWith('sz16')
  );
}

export function useQuotePoller({
  watchlist,
  sparklineSymbols,
  indices,
  extraSymbols = [],
  selectedSymbol,
  pollIntervalSec,
  hydrated,
  active,
  overviewEnabled,
  initialCache,
  onCachePersist,
}: UseQuotePollerOptions) {
  const [quotes, setQuotes] = useState<Record<StockSymbol, QuoteItem>>({});
  const [freshness, setFreshness] = useState<DataFreshness>('idle');
  const [marketStatus, setMarketStatus] = useState<MarketStatus>(() => getMarketStatus());
  const [lastFetchedAt, setLastFetchedAt] = useState<number | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);

  const [intraday, setIntraday] = useState<IntradaySeries | null>(null);
  const [intradayMap, setIntradayMap] = useState<Record<StockSymbol, IntradaySeries>>({});
  const [intradayLoading, setIntradayLoading] = useState(false);
  const [intradayError, setIntradayError] = useState<string | null>(null);

  const [klineByPeriod, setKlineByPeriod] = useState<Partial<Record<KlinePeriod, DailyKlineSeries>>>({});
  const [dailyLoading, setDailyLoading] = useState(false);
  const [dailyError, setDailyError] = useState<string | null>(null);
  const [stockBoards, setStockBoards] = useState<StockBoardItem[]>([]);

  const [marketBreadth, setMarketBreadth] = useState<
    Partial<Record<MarketExchangeId, ExchangeBreadthQuote>>
  >({});
  const [turnoverBaselines, setTurnoverBaselines] = useState<
    Partial<Record<MarketExchangeId, ExchangeTurnoverBaseline>>
  >({});
  const [marketOverviewUpdatedAt, setMarketOverviewUpdatedAt] = useState<number>(0);
  const [marketOverviewLoading, setMarketOverviewLoading] = useState<boolean>(true);

  const consecutiveErrorsRef = useRef(0);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cacheAppliedRef = useRef(false);
  const quotesRef = useRef<Record<StockSymbol, QuoteItem>>({});
  const intradayMapRef = useRef<Record<StockSymbol, IntradaySeries>>({});
  const klineCacheRef = useRef<Record<string, DailyKlineSeries>>({});
  const boardsCacheRef = useRef<Record<StockSymbol, StockBoardItem[]>>({});
  const selectedSymbolRef = useRef<StockSymbol | null>(selectedSymbol);
  const intradayReqIdRef = useRef(0);
  const klineReqIdRef = useRef<Record<KlinePeriod, number>>({ day: 0, week: 0, month: 0 });
  const boardsReqIdRef = useRef(0);
  const baselineDateRef = useRef<string | null>(null);
  const baselineAttemptAtRef = useRef<number>(0);
  const lastWatchlistIntradayAtRef = useRef<number>(0);
  const overviewInFlightRef = useRef<Promise<void> | null>(null);
  const batchRequestsRef = useRef(new Map<string, Promise<void>>());
  const intradayRequestsRef = useRef(new Map<StockSymbol, Promise<IntradaySeries>>());
  const boardRequestsRef = useRef(new Map<StockSymbol, Promise<StockBoardItem[]>>());
  const klineRequestsRef = useRef(new Map<string, Promise<DailyKlineSeries>>());
  const baselinesRef = useRef<Partial<Record<MarketExchangeId, ExchangeTurnoverBaseline>>>({});
  intradayMapRef.current = intradayMap;
  selectedSymbolRef.current = active ? selectedSymbol : null;
  baselinesRef.current = turnoverBaselines;

  const activeIndices = indices.length > 0 ? indices : DEFAULT_INDICES;
  const effectiveSparklineSource = sparklineSymbols ?? watchlist;

  const watchlistKey = useMemo(
    () => Array.from(new Set(effectiveSparklineSource.map((s) => s.toLowerCase()))).join(','),
    [effectiveSparklineSource]
  );

  const watchlistSymbols = useMemo(
    () => (watchlistKey ? watchlistKey.split(',') : []),
    [watchlistKey]
  );

  const symbolsKey = useMemo(() => {
    const all = Array.from(
      new Set([
        ...activeIndices,
        ...watchlist,
        ...extraSymbols,
        ...(selectedSymbol ? [selectedSymbol] : []),
      ])
    ).map((symbol) => symbol.toLowerCase());
    return [...new Set(all)].sort().join(',');
  }, [activeIndices, watchlist, extraSymbols, selectedSymbol]);

  const symbolsList = useMemo(
    () => (symbolsKey ? symbolsKey.split(',') : []),
    [symbolsKey]
  );
  const batchScopeRef = useRef<string | null>(null);
  batchScopeRef.current = active && hydrated ? symbolsKey : null;

  // Hydrate cache immediately on first load so offline/cold-start shows last known prices
  useEffect(() => {
    if (!hydrated || cacheAppliedRef.current) return;
    cacheAppliedRef.current = true;
    if (initialCache && Object.keys(initialCache.quotes).length > 0) {
      const restored = mergeQuoteItems({}, Object.values(initialCache.quotes), symbolsList.length + MAX_CACHE_ITEMS, symbolsList);
      quotesRef.current = restored;
      setQuotes(restored);
      setLastFetchedAt(initialCache.fetchedAt);
      setFreshness('cached');
    }
  }, [hydrated, initialCache, symbolsList]);

  const clearPollTimer = useCallback(() => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const fetchBatch = useCallback(
    async (resetBackoff = false) => {
      if (batchScopeRef.current !== symbolsKey || symbolsList.length === 0) return;
      if (resetBackoff) {
        consecutiveErrorsRef.current = 0;
      }
      setIsRefreshing(true);
      await shareInFlight(batchRequestsRef.current, symbolsKey, async () => {
        try {
          const items = await QuoteProvider.fetchBatchQuotes(symbolsList);
          if (batchScopeRef.current !== symbolsKey) return;
          const now = new Date();
          const currentMarket = getMarketStatus(now);
          const nextMap = mergeQuoteItems(quotesRef.current, items, symbolsList.length + MAX_CACHE_ITEMS, symbolsList);
          quotesRef.current = nextMap;
          consecutiveErrorsRef.current = 0;
          setQuotes(nextMap);
          setMarketStatus(currentMarket);
          setLastFetchedAt(now.getTime());
          setFreshness(isCompleteQuoteBatch(symbolsList, items, currentMarket === 'trading' ? now : undefined) ? 'live' : 'partial');
          setErrorMsg(null);
          onCachePersist(items, now.getTime(), symbolsList);
        } catch (err) {
          if (batchScopeRef.current !== symbolsKey) return;
          consecutiveErrorsRef.current += 1;
          setErrorMsg(err instanceof Error ? err.message : '网络请求失败');
          setFreshness(Object.keys(quotesRef.current).length > 0 ? 'cached' : 'error');
        } finally {
          if (batchScopeRef.current === symbolsKey) setIsRefreshing(false);
        }
      });
    },
    [symbolsKey, symbolsList, onCachePersist]
  );

  // Schedule batch polling when panel is visible; sleep cleanly across closed/overnight sessions
  useEffect(() => {
    if (!hydrated || !active) {
      setIsRefreshing(false);
      return;
    }
    let disposed = false;

    const runAndSchedule = async (fetchEvenIfClosed = false) => {
      if (disposed || isDocumentHidden()) return;
      const preStatus = getMarketStatus();
      setMarketStatus(preStatus);
      if (fetchEvenIfClosed || preStatus === 'trading') {
        await fetchBatch(false);
        if (disposed || isDocumentHidden()) return;
      }

      const status = getMarketStatus();
      setMarketStatus(status);
      const delay =
        getNextPollDelayMs(status, consecutiveErrorsRef.current, pollIntervalSec) ??
        getNextTradingWakeDelayMs();
      if (delay !== null) {
        clearPollTimer();
        timerRef.current = setTimeout(() => {
          void runAndSchedule(false);
        }, Math.min(delay, MAX_SLEEP_SLICE_MS));
      }
    };

    void runAndSchedule(true);

    const handleVisibility = () => {
      if (document.visibilityState === 'hidden') {
        clearPollTimer();
      } else {
        clearPollTimer();
        void runAndSchedule(true);
      }
    };

    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      disposed = true;
      clearPollTimer();
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [hydrated, active, pollIntervalSec, fetchBatch, clearPollTimer]);

  const fetchIntradaySeries = useCallback((symbol: StockSymbol) => {
    return shareInFlight(intradayRequestsRef.current, symbol, () => QuoteProvider.fetchIntraday(symbol));
  }, []);

  // Fetch intraday series for watchlist sparklines with concurrency throttling
  const fetchWatchlistIntraday = useCallback(
    async (symbols: StockSymbol[], onlyMissing = false, shouldContinue: () => boolean = () => true) => {
      const targets = onlyMissing
        ? symbols.filter((s) => !intradayMapRef.current[s.toLowerCase()])
        : symbols;
      if (targets.length === 0) return;

      let cursor = 0;
      const pendingBatch: Record<StockSymbol, IntradaySeries> = {};
      let pendingCount = 0;

      const flushPending = () => {
        if (pendingCount === 0) return;
        const snapshot = { ...pendingBatch };
        for (const key of Object.keys(pendingBatch)) {
          delete pendingBatch[key];
        }
        pendingCount = 0;
        setIntradayMap((prev) => ({ ...prev, ...snapshot }));
      };

      const worker = async () => {
        while (cursor < targets.length && shouldContinue()) {
          const idx = cursor++;
          const sym = targets[idx].toLowerCase();
          try {
            const series = await fetchIntradaySeries(sym);
            pendingBatch[sym] = series;
            pendingCount += 1;
            if (pendingCount >= WATCHLIST_INTRADAY_CONCURRENCY) {
              flushPending();
            }
          } catch {
            // Single-symbol sparkline failure is non-fatal; keep existing cache or placeholder
          }
        }
      };

      const workerCount = Math.min(WATCHLIST_INTRADAY_CONCURRENCY, targets.length);
      await Promise.all(Array.from({ length: workerCount }, () => worker()));
      flushPending();
      if (!onlyMissing && cursor === targets.length) {
        lastWatchlistIntradayAtRef.current = Date.now();
      }
    },
    [fetchIntradaySeries]
  );

  // Hydrate missing watchlist sparklines immediately and refresh every 60s during trading
  useEffect(() => {
    if (!hydrated || !active || watchlistSymbols.length === 0) return;
    let disposed = false;
    let watchlistIntradayTimer: ReturnType<typeof setTimeout> | null = null;

    const scheduleNext = () => {
      if (disposed || isDocumentHidden()) return;
      const nextDelay =
        getMarketStatus() === 'trading'
          ? WATCHLIST_INTRADAY_POLL_MS
          : getNextTradingWakeDelayMs();
      if (nextDelay !== null) {
        if (watchlistIntradayTimer) clearTimeout(watchlistIntradayTimer);
        watchlistIntradayTimer = setTimeout(() => {
          void runRefresh(false, false);
        }, Math.min(nextDelay, MAX_SLEEP_SLICE_MS));
      }
    };

    const runRefresh = async (onlyMissing: boolean, forceEvenIfClosed = false) => {
      if (disposed || isDocumentHidden()) return;
      if (forceEvenIfClosed || getMarketStatus() === 'trading') {
        await fetchWatchlistIntraday(watchlistSymbols, onlyMissing, () => !disposed && !isDocumentHidden());
      }
      scheduleNext();
    };

    void runRefresh(true, true);

    const handleVisibility = () => {
      if (document.visibilityState === 'hidden') {
        if (watchlistIntradayTimer) {
          clearTimeout(watchlistIntradayTimer);
          watchlistIntradayTimer = null;
        }
      } else {
        if (watchlistIntradayTimer) {
          clearTimeout(watchlistIntradayTimer);
          watchlistIntradayTimer = null;
        }
        const recentlyRefreshed =
          Date.now() - lastWatchlistIntradayAtRef.current < WATCHLIST_INTRADAY_THROTTLE_MS;
        void runRefresh(recentlyRefreshed, !recentlyRefreshed);
      }
    };

    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      disposed = true;
      if (watchlistIntradayTimer) clearTimeout(watchlistIntradayTimer);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [hydrated, active, watchlistSymbols, fetchWatchlistIntraday]);

  // Fetch intraday series when user opens a stock/index detail view (syncs back to sparkline cache)
  const fetchIntraday = useCallback(async (symbol: StockSymbol) => {
    const key = symbol.toLowerCase();
    const reqId = ++intradayReqIdRef.current;
    setIntradayLoading(true);
    setIntradayError(null);
    try {
      const series = await fetchIntradaySeries(key);
      setIntradayMap((prev) => ({ ...prev, [key]: series }));
      if (intradayReqIdRef.current === reqId && selectedSymbolRef.current?.toLowerCase() === key) {
        setIntraday(series);
      }
    } catch (err) {
      if (intradayReqIdRef.current === reqId && selectedSymbolRef.current?.toLowerCase() === key) {
        setIntradayError(err instanceof Error ? err.message : '分时加载失败');
      }
    } finally {
      if (intradayReqIdRef.current === reqId) {
        setIntradayLoading(false);
      }
    }
  }, [fetchIntradaySeries]);

  const loadKline = useCallback(
    async (symbol: StockSymbol, period: KlinePeriod = 'day', force = false) => {
      const key = symbol.toLowerCase();
      const cacheKey = `${key}:${period}`;
      const reqId = ++klineReqIdRef.current[period];
      const cached = klineCacheRef.current[cacheKey];
      if (cached && !force) {
        if (selectedSymbolRef.current?.toLowerCase() === key) {
          setKlineByPeriod((prev) => ({ ...prev, [period]: cached }));
          setDailyError(null);
        }
        return;
      }

      setDailyLoading(true);
      setDailyError(null);
      try {
        const series = await shareInFlight(klineRequestsRef.current, cacheKey, () => QuoteProvider.fetchKline(key, period, 500));
        setBoundedRecord(klineCacheRef.current, cacheKey, series, MAX_CACHE_ITEMS);
        if (
          klineReqIdRef.current[period] === reqId &&
          selectedSymbolRef.current?.toLowerCase() === key
        ) {
          setKlineByPeriod((prev) => ({ ...prev, [period]: series }));
        }
      } catch (err) {
        if (
          klineReqIdRef.current[period] === reqId &&
          selectedSymbolRef.current?.toLowerCase() === key
        ) {
          const label = period === 'week' ? '周K' : period === 'month' ? '月K' : '日K';
          setDailyError(err instanceof Error ? err.message : `${label}加载失败`);
        }
      } finally {
        if (klineReqIdRef.current[period] === reqId) {
          setDailyLoading(false);
        }
      }
    },
    []
  );

  useEffect(() => {
    if (!active || !hydrated) return;
    if (!selectedSymbol) {
      setIntraday(null);
      setIntradayError(null);
      setKlineByPeriod({});
      setDailyError(null);
      return;
    }

    const key = selectedSymbol.toLowerCase();
    const cachedIntraday = intradayMapRef.current[key] ?? null;
    setIntraday(cachedIntraday);
    setIntradayError(null);
    setKlineByPeriod({
      day: klineCacheRef.current[`${key}:day`],
      week: klineCacheRef.current[`${key}:week`],
      month: klineCacheRef.current[`${key}:month`],
    });
    setDailyError(null);

    let disposed = false;
    let intradayTimer: ReturnType<typeof setTimeout> | null = null;

    const runIntradayLoop = async (fetchEvenIfClosed = false) => {
      if (disposed || isDocumentHidden()) return;
      if (fetchEvenIfClosed || getMarketStatus() === 'trading') {
        await fetchIntraday(selectedSymbol);
        if (disposed || isDocumentHidden()) return;
      }
      const nextDelay =
        getMarketStatus() === 'trading'
          ? INTRADAY_POLL_MS
          : getNextTradingWakeDelayMs();
      if (nextDelay !== null) {
        if (intradayTimer) clearTimeout(intradayTimer);
        intradayTimer = setTimeout(() => {
          void runIntradayLoop(false);
        }, Math.min(nextDelay, MAX_SLEEP_SLICE_MS));
      }
    };

    void runIntradayLoop(true);

    const handleVisibility = () => {
      if (document.visibilityState === 'hidden') {
        if (intradayTimer) clearTimeout(intradayTimer);
      } else {
        if (intradayTimer) clearTimeout(intradayTimer);
        void runIntradayLoop(true);
      }
    };

    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      disposed = true;
      if (intradayTimer) clearTimeout(intradayTimer);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [active, hydrated, selectedSymbol, fetchIntraday]);

  const fetchStockBoardsFor = useCallback(async (symbol: StockSymbol) => {
    const key = symbol.toLowerCase();
    if (isNonStockForBoards(key, quotesRef.current[key])) {
      setStockBoards([]);
      return;
    }
    const reqId = ++boardsReqIdRef.current;
    try {
      const items = await shareInFlight(boardRequestsRef.current, key, () => QuoteProvider.fetchStockBoards(key));
      setBoundedRecord(boardsCacheRef.current, key, items, MAX_CACHE_ITEMS);
      if (
        boardsReqIdRef.current === reqId &&
        selectedSymbolRef.current?.toLowerCase() === key
      ) {
        setStockBoards(items);
      }
    } catch {
      // Silent degradation: keep cached boards or hide bar cleanly
    }
  }, []);

  useEffect(() => {
    if (!active || !hydrated) return;
    if (!selectedSymbol) {
      setStockBoards([]);
      return;
    }
    const key = selectedSymbol.toLowerCase();
    if (isNonStockForBoards(key, quotesRef.current[key])) {
      setStockBoards([]);
      return;
    }

    setStockBoards(boardsCacheRef.current[key] ?? []);
    let disposed = false;
    let boardsTimer: ReturnType<typeof setTimeout> | null = null;

    const runBoardsLoop = async (fetchEvenIfClosed = false) => {
      if (disposed || isDocumentHidden()) return;
      if (fetchEvenIfClosed || getMarketStatus() === 'trading') {
        await fetchStockBoardsFor(key);
        if (disposed || isDocumentHidden()) return;
      }
      const nextDelay =
        getMarketStatus() === 'trading'
          ? STOCK_BOARDS_POLL_MS
          : getNextTradingWakeDelayMs();
      if (nextDelay !== null) {
        if (boardsTimer) clearTimeout(boardsTimer);
        boardsTimer = setTimeout(() => {
          void runBoardsLoop(false);
        }, Math.min(nextDelay, MAX_SLEEP_SLICE_MS));
      }
    };

    void runBoardsLoop(true);

    const handleVisibility = () => {
      if (document.visibilityState === 'hidden') {
        if (boardsTimer) clearTimeout(boardsTimer);
      } else {
        if (boardsTimer) clearTimeout(boardsTimer);
        void runBoardsLoop(true);
      }
    };

    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      disposed = true;
      if (boardsTimer) clearTimeout(boardsTimer);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [active, hydrated, selectedSymbol, fetchStockBoardsFor]);

  const fetchMarketOverviewData = useCallback(async (forceBaseline = false) => {
    if (overviewInFlightRef.current) {
      return overviewInFlightRef.current;
    }

    const run = (async () => {
      const now = new Date();
      const todayStr = getShanghaiDateStr(now);
      const currentMarket = getMarketStatus(now);
      const needBaseline = shouldRefreshTurnoverBaselines({
        baselines: baselinesRef.current,
        lastFetchedDate: baselineDateRef.current,
        lastAttemptAt: baselineAttemptAtRef.current,
        todayDate: todayStr,
        marketStatus: currentMarket,
        now,
        force: forceBaseline,
      });

      const breadthTask = QuoteProvider.fetchMarketBreadth()
        .then((nextBreadth) => {
          setMarketBreadth(nextBreadth);
          setMarketOverviewUpdatedAt(Date.now());
        })
        .catch(() => {
          // Silent degradation: keep last good market breadth snapshot
        });

      if (needBaseline) {
        baselineAttemptAtRef.current = now.getTime();
      }

      const baselineTask = needBaseline
        ? QuoteProvider.fetchTurnoverBaselines(todayStr)
            .then((nextBaselines) => {
              if (Object.keys(nextBaselines).length > 0) {
                const sameDay = baselineDateRef.current === todayStr;
                baselineDateRef.current = todayStr;
                setTurnoverBaselines((prev) =>
                  sameDay ? { ...prev, ...nextBaselines } : nextBaselines
                );
              }
            })
            .catch(() => {
              // Silent degradation: keep last good turnover baselines
            })
        : Promise.resolve();

      await Promise.all([breadthTask, baselineTask]);
      setMarketOverviewLoading(false);
    })();

    overviewInFlightRef.current = run;
    try {
      await run;
    } finally {
      if (overviewInFlightRef.current === run) {
        overviewInFlightRef.current = null;
      }
    }
  }, []);

  // Poll market breadth every 15s during trading; refresh yesterday baseline once per trading day
  useEffect(() => {
    if (!hydrated || !active || !overviewEnabled) return;
    let disposed = false;
    let overviewTimer: ReturnType<typeof setTimeout> | null = null;

    const clearOverviewTimer = () => {
      if (overviewTimer !== null) {
        clearTimeout(overviewTimer);
        overviewTimer = null;
      }
    };

    const runLoop = async (fetchEvenIfClosed = false) => {
      if (disposed || isDocumentHidden()) return;
      if (fetchEvenIfClosed || getMarketStatus() === 'trading') {
        await fetchMarketOverviewData(false);
        if (disposed || isDocumentHidden()) return;
      }
      const nextDelay =
        getMarketStatus() === 'trading'
          ? MARKET_OVERVIEW_POLL_MS
          : getNextTradingWakeDelayMs();
      if (nextDelay !== null) {
        clearOverviewTimer();
        overviewTimer = setTimeout(() => {
          void runLoop(false);
        }, Math.min(nextDelay, MAX_SLEEP_SLICE_MS));
      }
    };

    void runLoop(true);

    const handleVisibility = () => {
      if (document.visibilityState === 'hidden') {
        clearOverviewTimer();
      } else {
        clearOverviewTimer();
        void runLoop(true);
      }
    };

    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      disposed = true;
      clearOverviewTimer();
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [hydrated, active, overviewEnabled, fetchMarketOverviewData]);

  const shQuoteTime = quotes['sh000001']?.quoteTimeText ?? null;
  const marketOverview = useMemo<MarketOverviewMetrics | null>(
    () =>
      computeMarketOverview(marketBreadth, turnoverBaselines, {
        marketStatus,
        quoteTimeText: shQuoteTime,
        updatedAt: marketOverviewUpdatedAt || undefined,
      }),
    [marketBreadth, turnoverBaselines, marketStatus, shQuoteTime, marketOverviewUpdatedAt]
  );

  const refreshNow = useCallback(async () => {
    if (!hydrated || !active) return;
    await fetchBatch(true);
    if (batchScopeRef.current !== symbolsKey || selectedSymbolRef.current !== selectedSymbol) return;
    void fetchWatchlistIntraday(
      watchlistSymbols,
      false,
      () => batchScopeRef.current === symbolsKey && selectedSymbolRef.current === selectedSymbol && !isDocumentHidden()
    );
    if (overviewEnabled) void fetchMarketOverviewData(true);
    if (selectedSymbol) {
      void fetchStockBoardsFor(selectedSymbol);
      await fetchIntraday(selectedSymbol);
      const key = selectedSymbol.toLowerCase();
      for (const period of ['day', 'week', 'month'] as const) {
        if (klineCacheRef.current[`${key}:${period}`]) {
          await loadKline(selectedSymbol, period, true);
        }
      }
    }
  }, [
    hydrated,
    active,
    overviewEnabled,
    symbolsKey,
    fetchBatch,
    fetchWatchlistIntraday,
    fetchMarketOverviewData,
    watchlistSymbols,
    fetchStockBoardsFor,
    fetchIntraday,
    loadKline,
    selectedSymbol,
  ]);

  return {
    quotes,
    freshness,
    marketStatus,
    lastFetchedAt,
    errorMsg,
    isRefreshing,
    refreshNow,
    intraday,
    intradayMap,
    intradayLoading,
    intradayError,
    dailyKline: klineByPeriod.day ?? null,
    klineByPeriod,
    dailyLoading,
    dailyError,
    loadKline,
    stockBoards,
    marketOverview,
    marketOverviewLoading,
  };
}
