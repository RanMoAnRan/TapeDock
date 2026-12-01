import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  SectorDayChange,
  SectorFundItem,
  SectorFundSortBy,
  SectorOverviewItem,
  SectorPreset,
  SectorQuoteItem,
  SectorScope,
  SectorSortMode,
} from '../types/market';
import { HOT_FUND_SECTORS } from '../providers/sector';
import { SectorProvider } from '../providers';
import { buildSectorOverviewItems } from '../lib/sectorOverview';
import {
  getMarketStatus,
  getNextTradingWakeDelayMs,
  getShanghaiDateStr,
} from '../lib/marketHours';

const SECTOR_POLL_MS = 15_000;
const KLINE_CONCURRENCY = 4;
const SECTOR_FUNDS_TTL_MS = 60_000;
const MAX_SLEEP_SLICE_MS = 6 * 3600 * 1000;

interface UseSectorOverviewOptions {
  active: boolean;
  selectedSectorCode: string | null;
  scope: SectorScope;
  sortMode: SectorSortMode;
  fundSortBy: SectorFundSortBy;
  hydrated: boolean;
}

function isDocumentHidden(): boolean {
  return document.visibilityState === 'hidden';
}

export function useSectorOverview({
  active,
  selectedSectorCode,
  scope,
  sortMode,
  fundSortBy,
  hydrated,
}: UseSectorOverviewOptions) {
  const [allSubjects, setAllSubjects] = useState<SectorPreset[] | null>(null);
  const [quotesMap, setQuotesMap] = useState<Record<string, SectorQuoteItem>>({});
  const [historyMap, setHistoryMap] = useState<Record<string, SectorDayChange[]>>({});
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [sectorFunds, setSectorFunds] = useState<SectorFundItem[]>([]);
  const [sectorFundsLoading, setSectorFundsLoading] = useState(false);
  const [sectorFundsError, setSectorFundsError] = useState<string | null>(null);

  const subjectsInFlightRef = useRef(false);
  const historyDateRef = useRef<string | null>(null);
  const quotesMapRef = useRef<Record<string, SectorQuoteItem>>({});
  const historyMapRef = useRef<Record<string, SectorDayChange[]>>({});
  const klineInFlightRef = useRef<Set<string>>(new Set());
  const quotesInFlightRef = useRef<Promise<void> | null>(null);
  const quotesInFlightKeyRef = useRef<string>('');
  const pendingQuotesPresetsRef = useRef<readonly SectorPreset[] | null>(null);
  const fundCacheRef = useRef<Record<string, { items: SectorFundItem[]; fetchedAt: number }>>({});
  const fundReqIdRef = useRef(0);

  quotesMapRef.current = quotesMap;
  historyMapRef.current = historyMap;

  const activePresets: readonly SectorPreset[] = useMemo(() => {
    if (scope === 'all' && allSubjects && allSubjects.length > 0) {
      return allSubjects;
    }
    return HOT_FUND_SECTORS;
  }, [scope, allSubjects]);

  const activeCodesKey = useMemo(
    () => activePresets.map((p) => p.code).join(','),
    [activePresets]
  );

  // Lazy-load full Eastmoney subject list only when user switches to 'all'
  useEffect(() => {
    if (!hydrated || !active || scope !== 'all' || allSubjects !== null || subjectsInFlightRef.current) {
      return;
    }
    let disposed = false;
    subjectsInFlightRef.current = true;
    SectorProvider.fetchAllSubjects()
      .then((list) => {
        if (!disposed && list.length > 0) {
          setAllSubjects(list);
        }
      })
      .catch(() => {
        // Silent failure: keep curated HOT_FUND_SECTORS
      })
      .finally(() => {
        subjectsInFlightRef.current = false;
      });
    return () => {
      disposed = true;
    };
  }, [hydrated, active, scope, allSubjects]);

  const fetchQuotesBatch = useCallback(async (presets: readonly SectorPreset[]) => {
    if (presets.length === 0) return;
    const key = presets.map((p) => p.code).join(',');
    if (quotesInFlightRef.current) {
      if (quotesInFlightKeyRef.current !== key) {
        pendingQuotesPresetsRef.current = presets;
      }
      return quotesInFlightRef.current;
    }

    const run = (async () => {
      let currentPresets: readonly SectorPreset[] | null = presets;
      while (currentPresets && currentPresets.length > 0) {
        const batchPresets = currentPresets;
        quotesInFlightKeyRef.current = batchPresets.map((p) => p.code).join(',');
        pendingQuotesPresetsRef.current = null;
        if (Object.keys(quotesMapRef.current).length === 0) {
          setLoading(true);
        }
        try {
          const next = await SectorProvider.fetchQuotes(batchPresets);
          setQuotesMap((prev) => ({ ...prev, ...next }));
          setErrorMsg(null);
        } catch (err) {
          setErrorMsg(err instanceof Error ? err.message : '板块行情拉取失败');
        } finally {
          setLoading(false);
        }
        currentPresets = pendingQuotesPresetsRef.current;
      }
    })();

    quotesInFlightRef.current = run;
    try {
      await run;
    } finally {
      if (quotesInFlightRef.current === run) {
        quotesInFlightRef.current = null;
        quotesInFlightKeyRef.current = '';
      }
    }
  }, []);

  const hydrateKlineHistories = useCallback(async (presets: readonly SectorPreset[], force = false) => {
    if (presets.length === 0) return;
    const todayStr = getShanghaiDateStr();
    const dateChanged = historyDateRef.current !== null && historyDateRef.current !== todayStr;
    if (force || dateChanged) {
      historyMapRef.current = {};
      setHistoryMap({});
    }
    historyDateRef.current = todayStr;

    const targets = presets.filter(
      (p) => !historyMapRef.current[p.code] && !klineInFlightRef.current.has(p.code)
    );
    if (targets.length === 0) return;

    for (const p of targets) {
      klineInFlightRef.current.add(p.code);
    }

    let cursor = 0;
    const pending: Record<string, SectorDayChange[]> = {};
    let pendingCount = 0;

    const flush = () => {
      if (pendingCount === 0) return;
      const snapshot = { ...pending };
      for (const k of Object.keys(pending)) delete pending[k];
      pendingCount = 0;
      setHistoryMap((prev) => ({ ...prev, ...snapshot }));
    };

    const worker = async () => {
      while (cursor < targets.length) {
        const idx = cursor++;
        const preset = targets[idx];
        try {
          const hist = await SectorProvider.fetchKlineHistory(
            preset.quoteSecid ?? preset.code,
            15
          );
          if (hist.length > 0) {
            pending[preset.code] = hist;
            pendingCount += 1;
            if (pendingCount >= KLINE_CONCURRENCY) {
              flush();
            }
          }
        } catch {
          // Single-sector K-line failure degrades streak to '--' without blocking others
        } finally {
          klineInFlightRef.current.delete(preset.code);
        }
      }
    };

    const workerCount = Math.min(KLINE_CONCURRENCY, targets.length);
    await Promise.all(Array.from({ length: workerCount }, () => worker()));
    flush();
  }, []);

  // Poll live sector quotes only while sector view is active & visible
  useEffect(() => {
    if (!hydrated || !active || activePresets.length === 0) return;
    let disposed = false;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const clearTimer = () => {
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
    };

    const runLoop = async (fetchEvenIfClosed = false) => {
      if (disposed || isDocumentHidden()) return;
      if (fetchEvenIfClosed || getMarketStatus() === 'trading') {
        await fetchQuotesBatch(activePresets);
        if (disposed || isDocumentHidden()) return;
      }
      const delay =
        getMarketStatus() === 'trading' ? SECTOR_POLL_MS : getNextTradingWakeDelayMs();
      if (delay !== null) {
        clearTimer();
        timer = setTimeout(() => {
          void runLoop(false);
        }, Math.min(delay, MAX_SLEEP_SLICE_MS));
      }
    };

    void runLoop(true);
    void hydrateKlineHistories(activePresets, false);

    const handleVisibility = () => {
      if (document.visibilityState === 'hidden') {
        clearTimer();
      } else {
        clearTimer();
        void runLoop(true);
        void hydrateKlineHistories(activePresets, false);
      }
    };

    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      disposed = true;
      clearTimer();
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [hydrated, active, activeCodesKey, activePresets, fetchQuotesBatch, hydrateKlineHistories]);

  const items: SectorOverviewItem[] = useMemo(() => {
    const todayDate = getShanghaiDateStr();
    const marketStatus = getMarketStatus();
    return buildSectorOverviewItems(activePresets, quotesMap, historyMap, {
      todayDate,
      marketStatus,
      sortMode,
    });
  }, [activePresets, quotesMap, historyMap, sortMode]);

  const selectedSector: SectorOverviewItem | null = useMemo(() => {
    if (!selectedSectorCode) return null;
    return items.find((i) => i.code === selectedSectorCode) ?? null;
  }, [items, selectedSectorCode]);

  const loadSectorFunds = useCallback(
    async (code: string, name: string, sortBy: SectorFundSortBy, force = false) => {
      const reqId = ++fundReqIdRef.current;
      const cacheKey = `${code}:${sortBy}`;
      const cached = fundCacheRef.current[cacheKey];
      if (!force && cached && Date.now() - cached.fetchedAt < SECTOR_FUNDS_TTL_MS) {
        setSectorFunds(cached.items);
        setSectorFundsError(null);
        setSectorFundsLoading(false);
        return;
      }

      setSectorFundsLoading(true);
      setSectorFundsError(null);
      try {
        const list = await SectorProvider.fetchFunds(code, name, sortBy, 30);
        if (fundReqIdRef.current !== reqId) return;
        fundCacheRef.current[cacheKey] = { items: list, fetchedAt: Date.now() };
        setSectorFunds(list);
      } catch (err) {
        if (fundReqIdRef.current !== reqId) return;
        setSectorFundsError(err instanceof Error ? err.message : '板块基金加载失败');
      } finally {
        if (fundReqIdRef.current === reqId) {
          setSectorFundsLoading(false);
        }
      }
    },
    []
  );

  // Fetch funds for the selected sector whenever sector or sort order changes
  const selectedSectorName = selectedSector?.name ?? selectedSectorCode ?? '';
  useEffect(() => {
    if (!hydrated || !selectedSectorCode) {
      fundReqIdRef.current += 1;
      setSectorFunds([]);
      setSectorFundsError(null);
      setSectorFundsLoading(false);
      return;
    }
    void loadSectorFunds(selectedSectorCode, selectedSectorName, fundSortBy, false);
    return () => {
      fundReqIdRef.current += 1;
    };
  }, [hydrated, selectedSectorCode, selectedSectorName, fundSortBy, loadSectorFunds]);

  const refreshSectors = useCallback(async () => {
    if (!active) return;
    await fetchQuotesBatch(activePresets);
    void hydrateKlineHistories(activePresets, true);
    if (selectedSectorCode) {
      await loadSectorFunds(selectedSectorCode, selectedSectorName, fundSortBy, true);
    }
  }, [
    active,
    activePresets,
    fetchQuotesBatch,
    hydrateKlineHistories,
    selectedSectorCode,
    selectedSectorName,
    fundSortBy,
    loadSectorFunds,
  ]);

  return {
    items,
    loading,
    errorMsg,
    selectedSector,
    sectorFunds,
    sectorFundsLoading,
    sectorFundsError,
    refreshSectors,
  };
}
