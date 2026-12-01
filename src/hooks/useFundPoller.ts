import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  FundCacheSnapshot,
  FundCode,
  FundEstimateResult,
  FundHoldingsMeta,
  FundNavHistoryItem,
  FundNavInfo,
  HoldingLiveQuote,
} from '../types/market';
import { FundProvider } from '../providers';
import { FUND_META_SECTOR_VERSION } from '../providers/fund';
import { computeFundEstimate } from '../lib/fundEstimate';
import {
  getMarketStatus,
  getNextFundNavPollDelayMs,
  getNextTradingWakeDelayMs,
  getShanghaiDateStr,
} from '../lib/marketHours';
import { setBoundedRecord } from '../lib/cache';

interface UseFundPollerOptions {
  fundWatchlist: FundCode[];
  selectedFundCode: FundCode | null;
  active: boolean;
  hydrated: boolean;
  initialCache: FundCacheSnapshot | null;
  onCachePersist: (
    navMap: Record<FundCode, FundNavInfo>,
    metaMap: Record<FundCode, FundHoldingsMeta>,
    fetchedAt: number
  ) => void;
}

const META_TTL_MS = 24 * 60 * 60 * 1000;
const META_CONCURRENCY = 4;
const HOLDING_QUOTE_POLL_MS = 15_000;
const MAX_HISTORY_CACHE_ITEMS = 40;
const MAX_SLEEP_SLICE_MS = 6 * 3600 * 1000;

function isDocumentHidden(): boolean {
  return document.visibilityState === 'hidden';
}

export function useFundPoller({
  fundWatchlist,
  selectedFundCode,
  active,
  hydrated,
  initialCache,
  onCachePersist,
}: UseFundPollerOptions) {
  const [navMap, setNavMap] = useState<Record<FundCode, FundNavInfo>>({});
  const [metaMap, setMetaMap] = useState<Record<FundCode, FundHoldingsMeta>>({});
  const [holdingQuotes, setHoldingQuotes] = useState<Record<string, HoldingLiveQuote>>({});
  const [navHistory, setNavHistory] = useState<FundNavHistoryItem[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [todayDateStr, setTodayDateStr] = useState(() => getShanghaiDateStr());

  const cacheAppliedRef = useRef(false);
  const navMapRef = useRef<Record<FundCode, FundNavInfo>>({});
  const metaMapRef = useRef<Record<FundCode, FundHoldingsMeta>>({});
  const historyCacheRef = useRef<Record<FundCode, FundNavHistoryItem[]>>({});
  const selectedFundCodeRef = useRef<FundCode | null>(selectedFundCode);
  const historyReqIdRef = useRef(0);
  const quoteTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const eveningNavTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  navMapRef.current = navMap;
  metaMapRef.current = metaMap;
  selectedFundCodeRef.current = selectedFundCode;

  const activeCodesKey = useMemo(() => {
    const all = Array.from(
      new Set([...fundWatchlist, ...(selectedFundCode ? [selectedFundCode] : [])])
    ).sort();
    return all.join(',');
  }, [fundWatchlist, selectedFundCode]);

  const activeCodes = useMemo(
    () => (activeCodesKey ? activeCodesKey.split(',') : []),
    [activeCodesKey]
  );

  // Hydrate fund cache once on startup for instant offline/cold-start rendering
  useEffect(() => {
    if (!hydrated || cacheAppliedRef.current) return;
    cacheAppliedRef.current = true;
    if (initialCache) {
      if (Object.keys(initialCache.navMap).length > 0) {
        setNavMap(initialCache.navMap);
        navMapRef.current = initialCache.navMap;
      }
      if (Object.keys(initialCache.metaMap).length > 0) {
        setMetaMap(initialCache.metaMap);
        metaMapRef.current = initialCache.metaMap;
      }
    }
  }, [hydrated, initialCache]);

  const persistSnapshot = useCallback(
    (nextNavMap: Record<FundCode, FundNavInfo>, nextMetaMap: Record<FundCode, FundHoldingsMeta>) => {
      onCachePersist(nextNavMap, nextMetaMap, Date.now());
    },
    [onCachePersist]
  );

  const fetchBatchNav = useCallback(
    async (codes: FundCode[]): Promise<Record<FundCode, FundNavInfo>> => {
      if (codes.length === 0) return navMapRef.current;
      const items = await FundProvider.fetchBatchNav(codes);
      if (items.length === 0) return navMapRef.current;
      const nextNavMap: Record<FundCode, FundNavInfo> = { ...navMapRef.current };
      for (const item of items) {
        nextNavMap[item.code] = item;
      }
      navMapRef.current = nextNavMap;
      setNavMap(nextNavMap);
      persistSnapshot(nextNavMap, metaMapRef.current);
      return nextNavMap;
    },
    [persistSnapshot]
  );

  const fetchMetas = useCallback(
    async (codes: FundCode[], forceCodes?: Set<FundCode>): Promise<Record<FundCode, FundHoldingsMeta>> => {
      const now = Date.now();
      const targets = codes.filter((code) => {
        if (forceCodes?.has(code)) return true;
        const existing = metaMapRef.current[code];
        return (
          !existing ||
          existing.sectorVersion !== FUND_META_SECTOR_VERSION ||
          now - existing.fetchedAt > META_TTL_MS
        );
      });
      if (targets.length === 0) return metaMapRef.current;

      let cursor = 0;
      const fetched: Record<FundCode, FundHoldingsMeta> = {};

      const worker = async () => {
        while (cursor < targets.length) {
          const idx = cursor++;
          const code = targets[idx];
          try {
            const meta = await FundProvider.fetchMeta(code);
            fetched[code] = meta;
          } catch {
            // Single fund metadata failure is non-fatal; keep existing cache if any
          }
        }
      };

      const workerCount = Math.min(META_CONCURRENCY, targets.length);
      await Promise.all(Array.from({ length: workerCount }, () => worker()));

      if (Object.keys(fetched).length === 0) return metaMapRef.current;
      const nextMetaMap: Record<FundCode, FundHoldingsMeta> = {
        ...metaMapRef.current,
        ...fetched,
      };
      metaMapRef.current = nextMetaMap;
      setMetaMap(nextMetaMap);
      persistSnapshot(navMapRef.current, nextMetaMap);
      return nextMetaMap;
    },
    [persistSnapshot]
  );

  const fetchHoldingQuotes = useCallback(async (codes: FundCode[], metas: Record<FundCode, FundHoldingsMeta>) => {
    const secids = new Set<string>();
    for (const code of codes) {
      const meta = metas[code];
      if (!meta) continue;
      if (meta.etfSecid) secids.add(meta.etfSecid);
      for (const h of meta.holdings) {
        if (h.secid) secids.add(h.secid);
      }
    }
    const list = Array.from(secids);
    if (list.length === 0) return;

    const freshQuotes = await FundProvider.fetchHoldingQuotes(list);
    if (Object.keys(freshQuotes).length > 0) {
      setHoldingQuotes((prev) => ({ ...prev, ...freshQuotes }));
    }
  }, []);

  const syncCycle = useCallback(
    async (codes: FundCode[], forceMetaCodes?: Set<FundCode>) => {
      if (codes.length === 0) return;
      setIsRefreshing(true);
      let firstError: string | null = null;
      try {
        const [navRes, metaRes] = await Promise.allSettled([
          fetchBatchNav(codes),
          fetchMetas(codes, forceMetaCodes),
        ]);
        if (navRes.status === 'rejected') {
          firstError =
            navRes.reason instanceof Error ? navRes.reason.message : '基金净值拉取失败';
        }
        const nextMetaMap =
          metaRes.status === 'fulfilled' ? metaRes.value : metaMapRef.current;

        try {
          await fetchHoldingQuotes(codes, nextMetaMap);
        } catch (err) {
          if (!firstError) {
            firstError = err instanceof Error ? err.message : '重仓行情拉取失败';
          }
        }
        setErrorMsg(firstError);
      } finally {
        setIsRefreshing(false);
      }
    },
    [fetchBatchNav, fetchMetas, fetchHoldingQuotes]
  );

  const clearTimers = useCallback(() => {
    if (quoteTimerRef.current !== null) {
      clearTimeout(quoteTimerRef.current);
      quoteTimerRef.current = null;
    }
    if (eveningNavTimerRef.current !== null) {
      clearTimeout(eveningNavTimerRef.current);
      eveningNavTimerRef.current = null;
    }
  }, []);

  // Poll holding quotes during trading and official NAVs during evening 18:00-23:30
  useEffect(() => {
    if (!hydrated || !active || activeCodes.length === 0) {
      clearTimers();
      return;
    }
    let disposed = false;

    const scheduleQuotePoll = () => {
      if (disposed || isDocumentHidden()) return;
      const status = getMarketStatus();
      const delay =
        status === 'trading' ? HOLDING_QUOTE_POLL_MS : getNextTradingWakeDelayMs();
      if (delay !== null) {
        if (quoteTimerRef.current) clearTimeout(quoteTimerRef.current);
        quoteTimerRef.current = setTimeout(() => {
          void runQuotePoll();
        }, Math.min(delay, MAX_SLEEP_SLICE_MS));
      } else {
        quoteTimerRef.current = null;
      }
      if (status !== 'trading' && eveningNavTimerRef.current === null) {
        scheduleEveningNavPoll();
      }
    };

    const runQuotePoll = async () => {
      if (disposed || isDocumentHidden()) return;
      setTodayDateStr(getShanghaiDateStr());
      if (getMarketStatus() === 'trading') {
        try {
          await fetchHoldingQuotes(activeCodes, metaMapRef.current);
          setErrorMsg(null);
        } catch {
          // Keep last quotes silently during background poll
        }
      }
      scheduleQuotePoll();
    };

    const scheduleEveningNavPoll = () => {
      if (disposed || isDocumentHidden()) return;
      const currentDate = getShanghaiDateStr();
      setTodayDateStr(currentDate);
      const hasPending = activeCodes.some((code) => {
        const navDate = navMapRef.current[code]?.navDate ?? '';
        return !navDate || navDate < currentDate;
      });
      const delay = getNextFundNavPollDelayMs(hasPending);
      if (delay !== null) {
        if (eveningNavTimerRef.current) clearTimeout(eveningNavTimerRef.current);
        eveningNavTimerRef.current = setTimeout(() => {
          void runEveningNavPoll();
        }, delay);
      } else {
        eveningNavTimerRef.current = null;
      }
    };

    const runEveningNavPoll = async () => {
      if (disposed || isDocumentHidden()) return;
      setTodayDateStr(getShanghaiDateStr());
      try {
        await fetchBatchNav(activeCodes);
      } catch {
        // Non-fatal; retry on next window slot
      }
      scheduleEveningNavPoll();
    };

    const runInitial = async () => {
      if (disposed || isDocumentHidden()) return;
      setTodayDateStr(getShanghaiDateStr());
      await syncCycle(activeCodes);
      if (disposed || isDocumentHidden()) return;
      scheduleQuotePoll();
      scheduleEveningNavPoll();
    };

    void runInitial();

    const handleVisibility = () => {
      if (document.visibilityState === 'hidden') {
        clearTimers();
      } else {
        clearTimers();
        void runInitial();
      }
    };

    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      disposed = true;
      clearTimers();
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [
    hydrated,
    active,
    activeCodesKey,
    activeCodes,
    syncCycle,
    fetchHoldingQuotes,
    fetchBatchNav,
    clearTimers,
  ]);

  // Load recent NAV history on demand when viewing FundDetail
  const loadNavHistory = useCallback(async (code: FundCode, force = false) => {
    const reqId = ++historyReqIdRef.current;
    const cached = historyCacheRef.current[code];
    if (cached && !force) {
      setNavHistory(cached);
      setHistoryError(null);
      setHistoryLoading(false);
      return;
    }

    if (!force) {
      setNavHistory([]);
    }
    setHistoryLoading(true);
    setHistoryError(null);
    try {
      const items = await FundProvider.fetchNavHistory(code, 10);
      setBoundedRecord(historyCacheRef.current, code, items, MAX_HISTORY_CACHE_ITEMS);
      if (historyReqIdRef.current === reqId && selectedFundCodeRef.current === code) {
        setNavHistory(items);
      }
    } catch (err) {
      if (historyReqIdRef.current === reqId && selectedFundCodeRef.current === code) {
        setHistoryError(err instanceof Error ? err.message : '历史净值加载失败');
      }
    } finally {
      if (historyReqIdRef.current === reqId && selectedFundCodeRef.current === code) {
        setHistoryLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    if (!selectedFundCode) {
      setNavHistory([]);
      setHistoryError(null);
      setHistoryLoading(false);
      return;
    }
    void loadNavHistory(selectedFundCode, false);
  }, [selectedFundCode, loadNavHistory]);

  const refreshFundsNow = useCallback(async () => {
    if (activeCodes.length === 0) return;
    const forceSet = selectedFundCode ? new Set([selectedFundCode]) : undefined;
    await syncCycle(activeCodes, forceSet);
    if (selectedFundCode) {
      await loadNavHistory(selectedFundCode, true);
    }
  }, [activeCodes, selectedFundCode, syncCycle, loadNavHistory]);

  const estimates = useMemo(() => {
    const map: Record<FundCode, FundEstimateResult> = {};
    for (const code of activeCodes) {
      map[code] = computeFundEstimate({
        code,
        navInfo: navMap[code],
        meta: metaMap[code],
        holdingQuotes,
        todayDateStr,
      });
    }
    return map;
  }, [activeCodes, navMap, metaMap, holdingQuotes, todayDateStr]);

  return {
    navMap,
    metaMap,
    estimates,
    navHistory,
    historyLoading,
    historyError,
    isRefreshing,
    errorMsg,
    refreshFundsNow,
  };
}
