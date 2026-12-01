import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  DailyKlineSeries,
  FundCode,
  FundDetailChartTab,
  FundHoldingsMeta,
  FundNavHistoryItem,
  FundPerfRange,
  FundPerfSeries,
  IntradaySeries,
  KlinePeriod,
  MarketStatus,
  ResolvedFundChartTarget,
  SectorChartPeriod,
} from '../types/market';
import { FundChartProvider } from '../providers';
import {
  buildFundPerformanceSeries,
  type BenchmarkClosePoint,
  type InferredFundTheme,
} from '../lib/fundPerformance';
import {
  getMarketStatus,
  getNextTradingWakeDelayMs,
  getShanghaiDateStr,
} from '../lib/marketHours';
import { setBoundedMap } from '../lib/cache';

const SECTOR_CHART_POLL_MS = 15_000;
const PERF_CACHE_TTL_MS = 5 * 60_000;
const INTRADAY_KLINE_TTL_MS = 60_000;
const MAX_SESSION_CACHE_ITEMS = 50;
const MAX_SLEEP_SLICE_MS = 6 * 3600 * 1000;

function isDocumentHidden(): boolean {
  return document.visibilityState === 'hidden';
}

// Session-level caches with date/TTL invalidation
let sessionBenchmarkCloses: BenchmarkClosePoint[] | null = null;
let sessionBenchmarkDate: string | null = null;
let sessionBenchmarkPromise: Promise<BenchmarkClosePoint[]> | null = null;

const sessionSectorTargetCache = new Map<string, ResolvedFundChartTarget>();
const sessionTrackingIndexCache = new Map<FundCode, ResolvedFundChartTarget | null>();
const sessionInferredThemeCache = new Map<FundCode, InferredFundTheme | null>();
const sessionPerfCache = new Map<
  string,
  { items: FundNavHistoryItem[]; fetchedAt: number; date: string }
>();
const sessionKlineCache = new Map<
  string,
  { series: DailyKlineSeries; fetchedAt: number; date: string; marketStatus: MarketStatus }
>();

async function loadSessionBenchmark(force = false): Promise<BenchmarkClosePoint[]> {
  const today = getShanghaiDateStr();
  if (!force && sessionBenchmarkCloses && sessionBenchmarkCloses.length > 0 && sessionBenchmarkDate === today) {
    return sessionBenchmarkCloses;
  }
  if (!sessionBenchmarkPromise) {
    sessionBenchmarkPromise = FundChartProvider.fetchBenchmarkCloses(1000)
      .then((rows) => {
        if (rows.length > 0) {
          sessionBenchmarkCloses = rows;
          sessionBenchmarkDate = today;
        }
        return rows;
      })
      .catch(() => sessionBenchmarkCloses ?? [])
      .finally(() => {
        sessionBenchmarkPromise = null;
      });
  }
  return sessionBenchmarkPromise;
}

function isKlineCacheFresh(
  entry: { fetchedAt: number; date: string; marketStatus: MarketStatus },
  period: SectorChartPeriod
): boolean {
  const today = getShanghaiDateStr();
  if (entry.date !== today) return false;
  const nowStatus = getMarketStatus();
  // If cached during intraday/lunch and market has since closed, invalidate to get final closing bar
  if (
    (entry.marketStatus === 'trading' || entry.marketStatus === 'lunch_break') &&
    (nowStatus === 'closed' || nowStatus === 'holiday')
  ) {
    return false;
  }
  // During active trading, daily K-line expires after 60s
  if (nowStatus === 'trading' && period === 'day') {
    return Date.now() - entry.fetchedAt < INTRADAY_KLINE_TTL_MS;
  }
  return true;
}

interface UseFundDetailChartsOptions {
  code: FundCode;
  meta?: FundHoldingsMeta;
  primarySectorName: string | null;
  sourceSector?: { code: string; name: string; quoteSecid?: string } | null;
  chartTab: FundDetailChartTab;
  perfRange: FundPerfRange;
  sectorPeriod: SectorChartPeriod;
  manualSectorName: string | null;
  refreshToken?: number;
}

export function useFundDetailCharts({
  code,
  meta,
  primarySectorName,
  sourceSector,
  chartTab,
  perfRange,
  sectorPeriod,
  manualSectorName,
  refreshToken = 0,
}: UseFundDetailChartsOptions) {
  const [perfNavItems, setPerfNavItems] = useState<FundNavHistoryItem[]>([]);
  const [benchmarkCloses, setBenchmarkCloses] = useState<BenchmarkClosePoint[]>(
    () => sessionBenchmarkCloses ?? []
  );
  const [perfLoading, setPerfLoading] = useState(false);
  const [perfError, setPerfError] = useState<string | null>(null);

  const [target, setTarget] = useState<ResolvedFundChartTarget | null>(null);
  const [inferredTheme, setInferredTheme] = useState<InferredFundTheme | null>(null);
  const [targetResolving, setTargetResolving] = useState(false);
  const [targetQuote, setTargetQuote] = useState<{
    price: number | null;
    changePct: number | null;
  } | null>(null);

  const [sectorIntraday, setSectorIntraday] = useState<IntradaySeries | null>(null);
  const [sectorKline, setSectorKline] = useState<DailyKlineSeries | null>(null);
  const [sectorChartLoading, setSectorChartLoading] = useState(false);
  const [sectorChartError, setSectorChartError] = useState<string | null>(null);

  const perfReqIdRef = useRef(0);
  const resolveReqIdRef = useRef(0);
  const chartReqIdRef = useRef(0);
  const prevPerfRefreshTokenRef = useRef(refreshToken);
  const prevSectorRefreshTokenRef = useRef(refreshToken);
  const chartLoadedRef = useRef(false);

  // 1. Load performance diagram + CSI300 benchmark
  useEffect(() => {
    const reqId = ++perfReqIdRef.current;
    const isManualRefresh = refreshToken !== prevPerfRefreshTokenRef.current;
    prevPerfRefreshTokenRef.current = refreshToken;
    const today = getShanghaiDateStr();
    const cacheKey = `${code}:${perfRange}`;
    const cached = sessionPerfCache.get(cacheKey);
    const cacheValid =
      !isManualRefresh &&
      cached &&
      cached.date === today &&
      Date.now() - cached.fetchedAt < PERF_CACHE_TTL_MS;

    setPerfError(null);
    if (cacheValid && cached) {
      setPerfNavItems(cached.items);
      setPerfLoading(false);
      if (!sessionBenchmarkCloses || sessionBenchmarkDate !== today) {
        void loadSessionBenchmark(false).then((bench) => {
          if (perfReqIdRef.current === reqId && bench.length > 0) {
            setBenchmarkCloses(bench);
          }
        });
      }
      return () => {
        perfReqIdRef.current += 1;
      };
    }

    if (!cached) {
      setPerfNavItems([]);
      setPerfLoading(true);
    }
    Promise.all([
      FundChartProvider.fetchNetDiagram(code, perfRange),
      loadSessionBenchmark(isManualRefresh),
    ])
      .then(([navRows, benchRows]) => {
        if (perfReqIdRef.current !== reqId) return;
        if (navRows.length > 0) {
          setBoundedMap(
            sessionPerfCache,
            cacheKey,
            { items: navRows, fetchedAt: Date.now(), date: today },
            MAX_SESSION_CACHE_ITEMS
          );
        }
        setPerfNavItems(navRows);
        if (benchRows.length > 0) {
          setBenchmarkCloses(benchRows);
        }
      })
      .catch((err) => {
        if (perfReqIdRef.current !== reqId) return;
        setPerfError(err instanceof Error ? err.message : '业绩走势加载失败');
      })
      .finally(() => {
        if (perfReqIdRef.current === reqId) {
          setPerfLoading(false);
        }
      });

    return () => {
      perfReqIdRef.current += 1;
    };
  }, [code, perfRange, refreshToken]);

  const perfSeries: FundPerfSeries = useMemo(
    () => buildFundPerformanceSeries(code, perfRange, perfNavItems, benchmarkCloses),
    [code, perfRange, perfNavItems, benchmarkCloses]
  );

  // 2. Resolve associated sector / ETF / official tracking index / holding-theme consensus target
  const etfSecid = meta?.etfSecid ?? null;
  const etfName = meta?.etfName ?? meta?.etfCode ?? null;
  const trackingIndexName = meta?.trackingIndexName?.trim() || null;
  const holdings = meta?.holdings;
  const holdingsRef = useRef(holdings);
  holdingsRef.current = holdings;
  const holdingsKey = useMemo(
    () => (holdings ? holdings.map((h) => `${h.secid}:${h.weightPct}`).join(',') : ''),
    [holdings]
  );
  const sourceCode = sourceSector?.code ?? null;
  const sourceName = sourceSector?.name ?? null;
  const sourceQuoteSecid = sourceSector?.quoteSecid ?? null;

  useEffect(() => {
    const reqId = ++resolveReqIdRef.current;

    const resolveNameAsync = async (name: string): Promise<ResolvedFundChartTarget | null> => {
      const cached = sessionSectorTargetCache.get(name);
      if (cached) return cached;
      const resolved = await FundChartProvider.resolveSectorSecid(name).catch(() => null);
      if (resolved) {
        setBoundedMap(sessionSectorTargetCache, name, resolved, MAX_SESSION_CACHE_ITEMS);
      }
      return resolved;
    };

    const runResolve = async () => {
      // Priority 1: Manual click on a sector pill
      if (manualSectorName) {
        const cached = sessionSectorTargetCache.get(manualSectorName);
        if (cached) {
          setTarget(cached);
          setTargetResolving(false);
          return;
        }
        setTarget(null);
        setTargetResolving(true);
        const resolved = await resolveNameAsync(manualSectorName);
        if (resolveReqIdRef.current !== reqId) return;
        setTarget(resolved);
        setTargetResolving(false);
        return;
      }

      // Priority 2: Linked ETF feeder fund (exact ETF secid)
      if (etfSecid) {
        setInferredTheme(null);
        setTarget({
          secid: etfSecid,
          name: etfName || etfSecid,
          kind: 'etf',
        });
        setTargetResolving(false);
        return;
      }

      // Priority 3: Official fund tracking index (e.g. 161725 -> 0.399997 中证白酒)
      let trackingTarget: ResolvedFundChartTarget | null | undefined =
        sessionTrackingIndexCache.get(code);
      if (trackingTarget === undefined) {
        setTarget(null);
        setTargetResolving(true);
        let trackingFailed = false;
        trackingTarget = await FundChartProvider.fetchTrackingIndexTarget(code).catch(() => {
          trackingFailed = true;
          return null;
        });
        if (resolveReqIdRef.current !== reqId) return;
        if (!trackingFailed) {
          setBoundedMap(sessionTrackingIndexCache, code, trackingTarget, MAX_SESSION_CACHE_ITEMS);
        }
      }
      if (trackingTarget) {
        setInferredTheme(null);
        setTarget(trackingTarget);
        setTargetResolving(false);
        return;
      }

      // Priority 4: Entered from SectorFundsView (use official CSI/CNI quoteSecid when available)
      if (sourceCode && sourceName) {
        setInferredTheme(null);
        const secid = sourceQuoteSecid || `90.${sourceCode}`;
        setTarget({
          secid,
          name: sourceName,
          kind: secid.startsWith('90.') ? 'sector' : 'index',
          sourceSectorName: sourceName,
        });
        setTargetResolving(false);
        return;
      }

      // Priority 5: Holding-board consensus theme inference (e.g. 017994 -> 机器人, 320007 -> 半导体)
      const currentHoldings = holdingsRef.current;
      if (currentHoldings && currentHoldings.length >= 2) {
        let inferred: InferredFundTheme | null | undefined =
          sessionInferredThemeCache.get(code);
        if (inferred === undefined) {
          setTarget(null);
          setTargetResolving(true);
          let themeFailed = false;
          inferred = await FundChartProvider.fetchInferredThemeTarget(currentHoldings).catch(() => {
            themeFailed = true;
            return null;
          });
          if (resolveReqIdRef.current !== reqId) return;
          if (!themeFailed) {
            setBoundedMap(sessionInferredThemeCache, code, inferred, MAX_SESSION_CACHE_ITEMS);
          }
        }
        setInferredTheme(inferred);
        if (inferred) {
          setTarget(inferred);
          setTargetResolving(false);
          return;
        }
      } else {
        setInferredTheme(null);
      }

      // Priority 6: Top holding Shenwan industry or tracking index name
      const lookupName = primarySectorName || trackingIndexName;
      if (!lookupName) {
        setTarget(null);
        setTargetResolving(false);
        return;
      }

      const cached = sessionSectorTargetCache.get(lookupName);
      if (cached) {
        setTarget(cached);
        setTargetResolving(false);
        return;
      }
      setTarget(null);
      setTargetResolving(true);
      const resolved = await resolveNameAsync(lookupName);
      if (resolveReqIdRef.current !== reqId) return;
      setTarget(resolved);
      setTargetResolving(false);
    };

    void runResolve();
    return () => {
      resolveReqIdRef.current += 1;
    };
  }, [
    code,
    manualSectorName,
    sourceCode,
    sourceName,
    sourceQuoteSecid,
    etfSecid,
    etfName,
    holdingsKey,
    primarySectorName,
    trackingIndexName,
    refreshToken,
  ]);

  // 3. Fetch target live quote badge (lightweight) when targetSecid changes or manual refresh fires
  const targetSecid = target?.secid ?? null;
  useEffect(() => {
    if (!targetSecid) {
      setTargetQuote(null);
      return;
    }
    let disposed = false;
    setTargetQuote(null);
    FundChartProvider.fetchSecidQuote(targetSecid)
      .then((q) => {
        if (!disposed) {
          setTargetQuote({ price: q.price, changePct: q.changePct });
        }
      })
      .catch(() => {
        // Non-fatal
      });
    return () => {
      disposed = true;
    };
  }, [targetSecid, refreshToken]);

  // 4. Load and poll sector intraday / K-line only when sector tab is active
  const fetchSectorChart = useCallback(
    async (secid: string, period: SectorChartPeriod, isBackgroundPoll: boolean, reqId: number) => {
      const klineKey = `${secid}:${period}`;
      if (period !== 'intraday' && !isBackgroundPoll) {
        const cached = sessionKlineCache.get(klineKey);
        if (cached && isKlineCacheFresh(cached, period)) {
          setSectorKline(cached.series);
          setSectorChartError(null);
          setSectorChartLoading(false);
          chartLoadedRef.current = true;
          return;
        }
      }

      if (!isBackgroundPoll || !chartLoadedRef.current) {
        setSectorChartLoading(true);
      }
      setSectorChartError(null);

      try {
        const [quoteRes, chartRes] = await Promise.all([
          FundChartProvider.fetchSecidQuote(secid).catch(() => null),
          period === 'intraday'
            ? FundChartProvider.fetchSecidIntraday(secid)
            : FundChartProvider.fetchSecidKline(secid, period as KlinePeriod, 250),
        ]);
        if (chartReqIdRef.current !== reqId) return;
        if (quoteRes) {
          setTargetQuote({ price: quoteRes.price, changePct: quoteRes.changePct });
        }
        if (period === 'intraday') {
          setSectorIntraday(chartRes as IntradaySeries);
        } else {
          const kline = chartRes as DailyKlineSeries;
          setBoundedMap(
            sessionKlineCache,
            klineKey,
            {
              series: kline,
              fetchedAt: Date.now(),
              date: getShanghaiDateStr(),
              marketStatus: getMarketStatus(),
            },
            MAX_SESSION_CACHE_ITEMS
          );
          setSectorKline(kline);
        }
        chartLoadedRef.current = true;
      } catch (err) {
        if (chartReqIdRef.current !== reqId) return;
        setSectorChartError(
          err instanceof Error
            ? err.message
            : period === 'intraday'
              ? '板块分时加载失败'
              : '板块K线加载失败'
        );
      } finally {
        if (chartReqIdRef.current === reqId) {
          setSectorChartLoading(false);
        }
      }
    },
    []
  );

  useEffect(() => {
    const reqId = ++chartReqIdRef.current;
    const isManualRefresh = refreshToken !== prevSectorRefreshTokenRef.current;
    prevSectorRefreshTokenRef.current = refreshToken;
    chartLoadedRef.current = false;

    setSectorIntraday(null);
    setSectorKline(null);
    setSectorChartError(null);

    if (chartTab !== 'sector' || !targetSecid) {
      setSectorChartLoading(false);
      return () => {
        chartReqIdRef.current += 1;
      };
    }

    let disposed = false;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const clearTimer = () => {
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
    };

    const runLoop = async (isBackgroundPoll: boolean, fetchEvenIfClosed = true) => {
      if (disposed || isDocumentHidden()) return;
      if (fetchEvenIfClosed || getMarketStatus() === 'trading') {
        await fetchSectorChart(targetSecid, sectorPeriod, isBackgroundPoll, reqId);
        if (disposed || isDocumentHidden()) return;
      }
      if (sectorPeriod !== 'intraday' && sectorPeriod !== 'day') return;
      const delay =
        getMarketStatus() === 'trading' ? SECTOR_CHART_POLL_MS : getNextTradingWakeDelayMs();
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
        } else if (sectorPeriod === 'intraday' || sectorPeriod === 'day') {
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
  }, [chartTab, targetSecid, sectorPeriod, refreshToken, fetchSectorChart]);

  return {
    perfSeries,
    perfLoading,
    perfError,
    target,
    inferredTheme,
    targetResolving,
    targetQuote,
    sectorIntraday,
    sectorKline,
    sectorChartLoading,
    sectorChartError,
  };
}
