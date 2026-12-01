import { useCallback, useEffect, useRef, useState } from 'react';
import {
  assignSymbolToGroup as assignSymbolToGroupPure,
  moveWatchlistGroup,
  moveWatchlistSymbol,
  POSITIONS_GROUP_ID,
} from '../lib/watchlist';
import {
  DEFAULT_SETTINGS,
  DEFAULT_WATCHLIST,
  type AlertCondition,
  type AlertRule,
  type AppSettings,
  type BackupData,
  type FundCacheSnapshot,
  type FundCode,
  type FundHoldingsMeta,
  type FundNavInfo,
  type PositionEntry,
  type QuoteCacheSnapshot,
  type QuoteItem,
  type StockSymbol,
  type WatchlistGroup,
} from '../types/market';
import {
  loadAlerts,
  loadBossMode,
  loadFundCache,
  loadFundWatchlist,
  loadGroups,
  loadNotes,
  loadPositions,
  loadQuoteCache,
  loadSettings,
  loadWatchlist,
  updateAlertRules,
  saveBackup,
  saveBossMode,
  saveFundCache,
  saveFundWatchlist,
  saveGroups,
  saveNotes,
  savePositions,
  persistQuoteUpdates,
  saveSettings,
  saveWatchlist,
  subscribeStorageChanges,
} from '../lib/storage';
import { normalizeFundCode } from '../lib/fundEstimate';

export function useWatchlistStore() {
  const [watchlist, setWatchlist] = useState<StockSymbol[]>(DEFAULT_WATCHLIST);
  const [fundWatchlist, setFundWatchlist] = useState<FundCode[]>([]);
  const [groups, setGroups] = useState<WatchlistGroup[]>([]);
  const [positions, setPositions] = useState<Record<StockSymbol, PositionEntry>>({});
  const [alerts, setAlerts] = useState<AlertRule[]>([]);
  const [notes, setNotes] = useState<Record<StockSymbol, string>>({});
  const [bossMode, setBossModeState] = useState<boolean>(false);
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [quoteCache, setQuoteCache] = useState<QuoteCacheSnapshot | null>(null);
  const [fundCache, setFundCache] = useState<FundCacheSnapshot | null>(null);
  const [hydrated, setHydrated] = useState(false);
  const quoteWriteTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const lastQuoteWrite = useRef(0);
  const pendingQuotes = useRef(new Map<StockSymbol, QuoteItem>());
  const pendingQuoteScope = useRef<{ fetchedAt: number; symbols: StockSymbol[] } | null>(null);

  useEffect(() => {
    let active = true;
    (async () => {
      const [list, fList, grps, pos, al, nt, bMode, cfg, cache, fCache] = await Promise.all([
        loadWatchlist(),
        loadFundWatchlist(),
        loadGroups(),
        loadPositions(),
        loadAlerts(),
        loadNotes(),
        loadBossMode(),
        loadSettings(),
        loadQuoteCache(),
        loadFundCache(),
      ]);
      if (!active) return;
      setWatchlist(list);
      setFundWatchlist(fList);
      setGroups(grps);
      setPositions(pos);
      setAlerts(al);
      setNotes(nt);
      setBossModeState(bMode);
      setSettings(cfg);
      setQuoteCache(cache);
      setFundCache(fCache);
      setHydrated(true);
    })();

    const unsubscribe = subscribeStorageChanges({
      onWatchlist: (list) => setWatchlist(list),
      onFundWatchlist: (fList) => setFundWatchlist(fList),
      onGroups: (grps) => setGroups(grps),
      onPositions: (pos) => setPositions(pos),
      onAlerts: (al) => setAlerts(al),
      onNotes: (nt) => setNotes(nt),
      onBossMode: (bMode) => setBossModeState(bMode),
      onSettings: (cfg) => setSettings(cfg),
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  const addSymbol = useCallback((symbol: StockSymbol, groupId?: string) => {
    const normalized = symbol.toLowerCase();
    setWatchlist((prev) => {
      if (prev.includes(normalized)) return prev;
      const next = [normalized, ...prev];
      void saveWatchlist(next);
      return next;
    });

    if (groupId && groupId !== 'all' && groupId !== POSITIONS_GROUP_ID) {
      setGroups((prev) => {
        const next = assignSymbolToGroupPure(prev, normalized, groupId, { prepend: true });
        if (next === prev) return prev;
        void saveGroups(next);
        return next;
      });
    }
  }, []);

  const removeSymbol = useCallback((symbol: StockSymbol) => {
    const normalized = symbol.toLowerCase();
    setWatchlist((prev) => {
      const next = prev.filter((s) => s !== normalized);
      void saveWatchlist(next);
      return next;
    });
    setGroups((prev) => {
      let changed = false;
      const next = prev.map((g) => {
        if (!g.symbols.includes(normalized)) return g;
        changed = true;
        return { ...g, symbols: g.symbols.filter((s) => s !== normalized) };
      });
      if (changed) void saveGroups(next);
      return changed ? next : prev;
    });
  }, []);

  const moveSymbol = useCallback((fromSymbol: StockSymbol, toSymbol: StockSymbol) => {
    setWatchlist((prev) => {
      const next = moveWatchlistSymbol(prev, fromSymbol, toSymbol);
      if (next === prev) return prev;
      void saveWatchlist(next);
      return next;
    });
  }, []);

  const createGroup = useCallback((name: string): string | null => {
    const trimmed = name.trim();
    if (!trimmed) return null;
    const id = `grp_${Date.now().toString(36)}`;
    setGroups((prev) => {
      const next = [...prev, { id, name: trimmed, symbols: [] }];
      void saveGroups(next);
      return next;
    });
    return id;
  }, []);

  const renameGroup = useCallback((groupId: string, name: string) => {
    const trimmed = name.trim();
    if (!trimmed) return;
    setGroups((prev) => {
      const next = prev.map((g) => (g.id === groupId ? { ...g, name: trimmed } : g));
      void saveGroups(next);
      return next;
    });
  }, []);

  const deleteGroup = useCallback((groupId: string) => {
    setGroups((prev) => {
      const next = prev.filter((g) => g.id !== groupId);
      void saveGroups(next);
      return next;
    });
  }, []);

  const moveGroup = useCallback((fromGroupId: string, toGroupId: string) => {
    setGroups((prev) => {
      const next = moveWatchlistGroup(prev, fromGroupId, toGroupId);
      if (next === prev) return prev;
      void saveGroups(next);
      return next;
    });
  }, []);

  const assignSymbolToGroup = useCallback((symbol: StockSymbol, targetGroupId: string) => {
    setGroups((prev) => {
      const next = assignSymbolToGroupPure(prev, symbol, targetGroupId);
      if (next === prev) return prev;
      void saveGroups(next);
      return next;
    });
  }, []);

  const moveSymbolInGroup = useCallback(
    (groupId: string, fromSymbol: StockSymbol, toSymbol: StockSymbol) => {
      if (fromSymbol === toSymbol) return;
      setGroups((prev) => {
        const next = prev.map((g) => {
          if (g.id !== groupId) return g;
          const fromIdx = g.symbols.indexOf(fromSymbol);
          const toIdx = g.symbols.indexOf(toSymbol);
          if (fromIdx === -1 || toIdx === -1 || fromIdx === toIdx) return g;
          const symbols = [...g.symbols];
          const [moved] = symbols.splice(fromIdx, 1);
          symbols.splice(toIdx, 0, moved);
          return { ...g, symbols };
        });
        void saveGroups(next);
        return next;
      });
    },
    []
  );

  const setPosition = useCallback((symbol: StockSymbol, entry: PositionEntry | null) => {
    const normalized = symbol.toLowerCase();
    setPositions((prev) => {
      const next = { ...prev };
      if (!entry || entry.shares <= 0 || entry.costPrice <= 0) {
        delete next[normalized];
      } else {
        next[normalized] = entry;
      }
      void savePositions(next);
      return next;
    });
  }, []);

  const changeAlerts = useCallback((mutate: (rules: AlertRule[]) => AlertRule[]) => {
    void updateAlertRules(mutate)
      .then((next) => {
        if (typeof chrome === 'undefined' || !chrome.storage?.onChanged) setAlerts(next);
      })
      .catch((err: unknown) => console.error('无法保存预警', err));
  }, []);

  const addAlertRule = useCallback(
    (symbol: StockSymbol, condition: AlertCondition, threshold: number) => {
      if (!Number.isFinite(threshold) || threshold <= 0) return;
      const rule: AlertRule = {
        id: `al_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
        symbol: symbol.toLowerCase(),
        condition,
        threshold,
        enabled: true,
      };
      changeAlerts((prev) => [rule, ...prev]);
    },
    [changeAlerts]
  );

  const toggleAlertRule = useCallback((id: string) => {
    changeAlerts((prev) =>
      prev.map((r) =>
        r.id === id ? { ...r, enabled: !r.enabled, lastTriggeredDate: undefined } : r
      )
    );
  }, [changeAlerts]);

  const resetAlertRule = useCallback((id: string) => {
    changeAlerts((prev) =>
      prev.map((r) =>
        r.id === id ? { ...r, enabled: true, lastTriggeredDate: undefined } : r
      )
    );
  }, [changeAlerts]);

  const pinSymbolToTop = useCallback((symbol: StockSymbol, groupId?: string) => {
    const normalized = symbol.toLowerCase();
    if (groupId && groupId !== 'all' && groupId !== POSITIONS_GROUP_ID) {
      setGroups((prev) => {
        const next = prev.map((g) => {
          if (g.id !== groupId) return g;
          if (!g.symbols.includes(normalized)) return g;
          return { ...g, symbols: [normalized, ...g.symbols.filter((s) => s !== normalized)] };
        });
        void saveGroups(next);
        return next;
      });
      return;
    }

    setWatchlist((prev) => {
      if (!prev.includes(normalized) || prev[0] === normalized) return prev;
      const next = [normalized, ...prev.filter((s) => s !== normalized)];
      void saveWatchlist(next);
      return next;
    });
  }, []);

  const removeAlertRule = useCallback((id: string) => {
    changeAlerts((prev) => prev.filter((r) => r.id !== id));
  }, [changeAlerts]);

  const setNote = useCallback((symbol: StockSymbol, text: string) => {
    const normalized = symbol.toLowerCase();
    const trimmed = text.trim().slice(0, 120);
    setNotes((prev) => {
      const next = { ...prev };
      if (!trimmed) {
        delete next[normalized];
      } else {
        next[normalized] = trimmed;
      }
      void saveNotes(next);
      return next;
    });
  }, []);

  const setBossMode = useCallback((enabled: boolean) => {
    setBossModeState(enabled);
    void saveBossMode(enabled);
  }, []);

  const toggleBossMode = useCallback(() => {
    setBossModeState((prev) => {
      const next = !prev;
      void saveBossMode(next);
      return next;
    });
  }, []);

  const toggleStealthMode = useCallback(() => {
    setSettings((prev) => {
      const next = { ...prev, stealthMode: !prev.stealthMode };
      void saveSettings(next);
      return next;
    });
  }, []);

  const updateSettings = useCallback((patch: Partial<AppSettings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch };
      void saveSettings(next);
      return next;
    });
  }, []);

  const addFund = useCallback((code: FundCode) => {
    const normalized = normalizeFundCode(code);
    if (!normalized) return;
    setFundWatchlist((prev) => {
      if (prev.includes(normalized)) return prev;
      const next = [normalized, ...prev];
      void saveFundWatchlist(next);
      return next;
    });
  }, []);

  const removeFund = useCallback((code: FundCode) => {
    const normalized = normalizeFundCode(code) ?? code.trim();
    setFundWatchlist((prev) => {
      const next = prev.filter((c) => c !== normalized);
      void saveFundWatchlist(next);
      return next;
    });
  }, []);

  const moveFund = useCallback((fromIndex: number, toIndex: number) => {
    setFundWatchlist((prev) => {
      if (
        fromIndex < 0 ||
        toIndex < 0 ||
        fromIndex >= prev.length ||
        toIndex >= prev.length ||
        fromIndex === toIndex
      ) {
        return prev;
      }
      const next = [...prev];
      const [moved] = next.splice(fromIndex, 1);
      next.splice(toIndex, 0, moved);
      void saveFundWatchlist(next);
      return next;
    });
  }, []);

  const pinFundToTop = useCallback((code: FundCode) => {
    const normalized = normalizeFundCode(code) ?? code.trim();
    setFundWatchlist((prev) => {
      if (!prev.includes(normalized) || prev[0] === normalized) return prev;
      const next = [normalized, ...prev.filter((c) => c !== normalized)];
      void saveFundWatchlist(next);
      return next;
    });
  }, []);

  const importBackup = useCallback(async (backup: BackupData) => {
    await saveBackup(backup);
    const nextNotes = backup.notes ?? {};
    setWatchlist(backup.watchlist);
    setGroups(backup.groups);
    setPositions(backup.positions);
    setAlerts(backup.alerts);
    setNotes(nextNotes);
    setSettings(backup.settings);
    if (backup.fundWatchlist !== undefined) {
      setFundWatchlist(backup.fundWatchlist);
    }
  }, []);

  const flushQuoteCache = useCallback(() => {
    clearTimeout(quoteWriteTimer.current);
    quoteWriteTimer.current = undefined;
    const scope = pendingQuoteScope.current;
    if (!scope) return;
    const items = [...pendingQuotes.current.values()];
    pendingQuotes.current.clear();
    pendingQuoteScope.current = null;
    lastQuoteWrite.current = Date.now();
    void persistQuoteUpdates(items, scope.fetchedAt, scope.symbols).catch(() => {
      // Non-critical cache; a later polling cycle can write the next snapshot.
    });
  }, []);

  useEffect(() => {
    window.addEventListener('pagehide', flushQuoteCache);
    return () => {
      window.removeEventListener('pagehide', flushQuoteCache);
      flushQuoteCache();
    };
  }, [flushQuoteCache]);

  const persistQuoteCache = useCallback((items: QuoteItem[], fetchedAt: number, symbols: StockSymbol[]) => {
    for (const item of items) {
      const old = pendingQuotes.current.get(item.symbol);
      if (!old || (item.quoteTimestampMs ?? -Infinity) >= (old.quoteTimestampMs ?? -Infinity)) {
        pendingQuotes.current.set(item.symbol, item);
      }
    }
    pendingQuoteScope.current = { fetchedAt, symbols };
    const delay = lastQuoteWrite.current + 15_000 - Date.now();
    if (delay <= 0 || lastQuoteWrite.current === 0) flushQuoteCache();
    else if (quoteWriteTimer.current === undefined) quoteWriteTimer.current = setTimeout(flushQuoteCache, delay);
  }, [flushQuoteCache]);

  const persistFundCache = useCallback(
    (
      navMap: Record<FundCode, FundNavInfo>,
      metaMap: Record<FundCode, FundHoldingsMeta>,
      fetchedAt: number
    ) => {
      const snapshot: FundCacheSnapshot = { fetchedAt, navMap, metaMap };
      setFundCache(snapshot);
      void saveFundCache(snapshot);
    },
    []
  );

  return {
    watchlist,
    fundWatchlist,
    groups,
    positions,
    alerts,
    notes,
    bossMode,
    settings,
    quoteCache,
    fundCache,
    hydrated,
    addSymbol,
    removeSymbol,
    moveSymbol,
    pinSymbolToTop,
    addFund,
    removeFund,
    moveFund,
    pinFundToTop,
    createGroup,
    renameGroup,
    deleteGroup,
    moveGroup,
    assignSymbolToGroup,
    moveSymbolInGroup,
    setPosition,
    addAlertRule,
    toggleAlertRule,
    resetAlertRule,
    removeAlertRule,
    setNote,
    setBossMode,
    toggleBossMode,
    toggleStealthMode,
    updateSettings,
    importBackup,
    persistQuoteCache,
    persistFundCache,
  };
}
