import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  FundCode,
  FundSortMode,
  FundSubView,
  RowMetricMode,
  SectorFundSortBy,
  SectorScope,
  SectorSortMode,
  SortMode,
  StockBoardItem,
  StockSymbol,
  WatchlistTab,
} from './types/market';
import { useWatchlistStore } from './hooks/useWatchlistStore';
import { useQuotePoller } from './hooks/useQuotePoller';
import { useFundPoller } from './hooks/useFundPoller';
import { useSectorOverview } from './hooks/useSectorOverview';
import { useAppShortcuts } from './hooks/useAppShortcuts';
import { computePortfolioSummary } from './lib/portfolio';
import { getShanghaiDateStr } from './lib/marketHours';
import { createBackupPayload, parseBackupPayload } from './lib/backup';
import { computeFundEstimate, getVisibleFundCodes } from './lib/fundEstimate';
import {
  subscribeAlertBanners,
  type AlertBanner,
  updateActionBadge,
  updateActionTitle,
} from './lib/extensionApi';
import { getVisibleWatchlistSymbols, POSITIONS_GROUP_ID } from './lib/watchlist';
import {
  INITIAL_STOCK_NAV_STATE,
  buildSubpageBreadcrumbs,
  jumpToStockStackIndexState,
  openStockDirectState,
  openStockFromFundState,
  popStockBackState,
  pushConstituentStockState,
  type BreadcrumbTarget,
  type StockNavState,
} from './lib/stockNavigation';
import { formatMarketTurnoverWan, formatPrice, formatSigned } from './lib/format';
import { TopBar } from './components/TopBar';
import { IndexStrip } from './components/IndexStrip';
import { PortfolioBar } from './components/PortfolioBar';
import { SubpageNavBar } from './components/SubpageNavBar';
import { MarketDock } from './components/MarketDock';
import { Watchlist } from './components/Watchlist';
import { FundWatchlist } from './components/FundWatchlist';
import { SectorFundsView } from './components/SectorFundsView';
import { SearchDrawer, type SearchMode } from './components/SearchDrawer';
import { SettingsPage } from './components/SettingsPage';

const FundDetail = lazy(() => import('./components/FundDetail').then((m) => ({ default: m.FundDetail })));
const IntradayDetail = lazy(() => import('./components/IntradayDetail').then((m) => ({ default: m.IntradayDetail })));
const BossScreen = lazy(() => import('./components/BossScreen').then((m) => ({ default: m.BossScreen })));
const StockEventsPage = lazy(() => import('./components/StockEventsPage').then((m) => ({ default: m.StockEventsPage })));
const PAGE_LOADING = <div className="watchlist-empty" role="status">加载中…</div>;

export function App() {
  const {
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
  } = useWatchlistStore();

  const [stockNav, setStockNav] = useState<StockNavState>(INITIAL_STOCK_NAV_STATE);
  const [activeStockBoard, setActiveStockBoard] = useState<StockBoardItem | null>(null);
  const [stockDetailRefreshToken, setStockDetailRefreshToken] = useState(0);
  const [selectedFundCode, setSelectedFundCode] = useState<FundCode | null>(null);
  const [fundOpenedFromSector, setFundOpenedFromSector] = useState(false);
  const [fundDetailRefreshToken, setFundDetailRefreshToken] = useState(0);
  const [fundSubView, setFundSubView] = useState<FundSubView>('watchlist');
  const [selectedSectorCode, setSelectedSectorCode] = useState<string | null>(null);
  const [sectorScope, setSectorScope] = useState<SectorScope>('hot');
  const [sectorSortMode, setSectorSortMode] = useState<SectorSortMode>('change_desc');
  const [sectorFundSortBy, setSectorFundSortBy] = useState<SectorFundSortBy>('RZDF');
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchMode, setSearchMode] = useState<SearchMode>('stock');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [calendarOpen, setCalendarOpen] = useState(false);
  const [calendarRefreshToken, setCalendarRefreshToken] = useState(0);
  const [alertBanners, setAlertBanners] = useState<AlertBanner[]>([]);
  const forcedSearchModeRef = useRef<SearchMode | null>(null);
  const stockNavRef = useRef<StockNavState>(stockNav);
  const knownStockNamesRef = useRef<Record<string, string>>({});
  const knownFundNamesRef = useRef<Record<string, string>>({});
  const knownSectorNamesRef = useRef<Record<string, string>>({});
  stockNavRef.current = stockNav;

  const selectedSymbol = stockNav.selectedSymbol;
  const returnToFundCode = stockNav.returnToFundCode;

  const activeTab = settings.activeTab;
  const activeGroupId = settings.activeGroupId;
  const sortMode = settings.sortMode;
  const fundSortMode = settings.fundSortMode;
  const metricMode = settings.metricMode;
  const isMinimalStealth = settings.stealthMode && settings.minimalStealth;
  const calendarVisible = calendarOpen && !isMinimalStealth;
  const quotesActive = !bossMode && !settingsOpen && !calendarVisible;
  const showMarketDock =
    !isMinimalStealth &&
    !selectedSymbol &&
    !selectedFundCode &&
    !(activeTab === 'funds' && selectedSectorCode);

  const setActiveTab = useCallback(
    (tab: WatchlistTab) => {
      if (tab !== 'funds') {
        setSelectedSectorCode(null);
      }
      updateSettings({ activeTab: tab });
    },
    [updateSettings]
  );

  useEffect(() => {
    if (activeTab !== 'funds' && selectedSectorCode !== null) {
      setSelectedSectorCode(null);
    }
  }, [activeTab, selectedSectorCode]);
  const setActiveGroupId = useCallback(
    (groupId: string) => updateSettings({ activeGroupId: groupId }),
    [updateSettings]
  );
  const setSortMode = useCallback(
    (mode: SortMode) => updateSettings({ sortMode: mode }),
    [updateSettings]
  );
  const setFundSortMode = useCallback(
    (mode: FundSortMode) => updateSettings({ fundSortMode: mode }),
    [updateSettings]
  );
  const setMetricMode = useCallback(
    (mode: RowMetricMode) => updateSettings({ metricMode: mode }),
    [updateSettings]
  );

  const openSearch = useCallback(
    (mode?: SearchMode) => {
      const targetMode: SearchMode = mode ?? (activeTab === 'funds' ? 'fund' : 'stock');
      forcedSearchModeRef.current = targetMode;
      setSearchMode(targetMode);
      setSettingsOpen(false);
      setSearchOpen(true);
    },
    [activeTab]
  );

  const handleSearchOpenChange = useCallback(
    (nextOpen: boolean) => {
      if (nextOpen) {
        if (forcedSearchModeRef.current) {
          forcedSearchModeRef.current = null;
        } else {
          setSearchMode(activeTab === 'funds' ? 'fund' : 'stock');
        }
      }
      setSearchOpen(nextOpen);
    },
    [activeTab]
  );

  const handleSelectStockDirect = useCallback((sym: StockSymbol) => {
    setCalendarOpen(false);
    const next = openStockDirectState(sym);
    stockNavRef.current = next;
    setActiveStockBoard(null);
    setSelectedFundCode(null);
    setStockNav(next);
  }, []);

  const handleSelectFundDirect = useCallback((code: FundCode) => {
    setCalendarOpen(false);
    stockNavRef.current = INITIAL_STOCK_NAV_STATE;
    setActiveStockBoard(null);
    setStockNav(INITIAL_STOCK_NAV_STATE);
    setFundOpenedFromSector(false);
    setSelectedFundCode(code);
  }, []);

  const handleSelectFundFromSector = useCallback((code: FundCode) => {
    stockNavRef.current = INITIAL_STOCK_NAV_STATE;
    setActiveStockBoard(null);
    setStockNav(INITIAL_STOCK_NAV_STATE);
    setFundOpenedFromSector(true);
    setSelectedFundCode(code);
  }, []);

  const handleSelectStockFromFund = useCallback(
    (sym: StockSymbol, name?: string) => {
      if (name?.trim()) {
        knownStockNamesRef.current[sym.toLowerCase()] = name.trim();
      }
      const next = openStockFromFundState(sym, selectedFundCode);
      stockNavRef.current = next;
      setActiveStockBoard(null);
      setSelectedFundCode(null);
      setStockNav(next);
    },
    [selectedFundCode]
  );

  const handleSelectConstituentStock = useCallback((sym: StockSymbol, name?: string) => {
    if (name?.trim()) {
      knownStockNamesRef.current[sym.toLowerCase()] = name.trim();
    }
    setActiveStockBoard(null);
    const next = pushConstituentStockState(stockNavRef.current, sym);
    stockNavRef.current = next;
    setStockNav(next);
  }, []);

  const resetAllSubpages = useCallback(() => {
    setCalendarOpen(false);
    stockNavRef.current = INITIAL_STOCK_NAV_STATE;
    setActiveStockBoard(null);
    setStockNav(INITIAL_STOCK_NAV_STATE);
    setSelectedFundCode(null);
    setFundOpenedFromSector(false);
    setSelectedSectorCode(null);
  }, []);

  const handleGoStocksRoot = useCallback(() => {
    resetAllSubpages();
    updateSettings({ activeTab: 'stocks' });
  }, [resetAllSubpages, updateSettings]);

  const handleGoFundsRoot = useCallback(() => {
    resetAllSubpages();
    setFundSubView('watchlist');
    updateSettings({ activeTab: 'funds' });
  }, [resetAllSubpages, updateSettings]);

  const handleSelectBreadcrumbTarget = useCallback(
    (target: BreadcrumbTarget) => {
      switch (target.kind) {
        case 'stocks_root':
          handleGoStocksRoot();
          break;
        case 'funds_watchlist_root':
          handleGoFundsRoot();
          break;
        case 'funds_sectors_root':
          resetAllSubpages();
          setFundSubView('sectors');
          updateSettings({ activeTab: 'funds' });
          break;
        case 'sector':
          stockNavRef.current = INITIAL_STOCK_NAV_STATE;
          setActiveStockBoard(null);
          setStockNav(INITIAL_STOCK_NAV_STATE);
          setSelectedFundCode(null);
          setFundOpenedFromSector(false);
          setFundSubView('sectors');
          setSelectedSectorCode(target.sectorCode);
          updateSettings({ activeTab: 'funds' });
          break;
        case 'fund':
          stockNavRef.current = INITIAL_STOCK_NAV_STATE;
          setActiveStockBoard(null);
          setStockNav(INITIAL_STOCK_NAV_STATE);
          setSelectedFundCode(target.fundCode);
          break;
        case 'stock_stack': {
          setActiveStockBoard(null);
          const next = jumpToStockStackIndexState(stockNavRef.current, target.stackIndex);
          stockNavRef.current = next;
          setStockNav(next);
          break;
        }
        case 'current_stock':
          setActiveStockBoard(null);
          break;
        case 'current_board':
          break;
      }
    },
    [handleGoStocksRoot, handleGoFundsRoot, resetAllSubpages, updateSettings]
  );

  const handleNavigateWatchlistStock = useCallback((sym: StockSymbol) => {
    setActiveStockBoard(null);
    setStockNav((prev) => {
      const next: StockNavState = { ...prev, selectedSymbol: sym.toLowerCase() };
      stockNavRef.current = next;
      return next;
    });
  }, []);

  const handleBackFromStockDetail = useCallback(() => {
    setActiveStockBoard(null);
    const { next, restoreFundCode } = popStockBackState(stockNavRef.current);
    stockNavRef.current = next;
    setStockNav(next);
    if (restoreFundCode) {
      setSelectedFundCode(restoreFundCode);
    }
  }, []);

  const extraSymbols = useMemo(() => {
    const syms: StockSymbol[] = ['sh000001', 'sz399001'];
    if (settings.badgeSymbol) syms.push(settings.badgeSymbol);
    return Array.from(new Set(syms));
  }, [settings.badgeSymbol]);

  const sparklineSymbols = useMemo(() => {
    if (!settings.showSparkline || isMinimalStealth || selectedSymbol || selectedFundCode || activeTab !== 'stocks') {
      return [];
    }
    return getVisibleWatchlistSymbols(watchlist, groups, activeGroupId, {}, 'custom', positions);
  }, [settings.showSparkline, isMinimalStealth, selectedSymbol, selectedFundCode, activeTab, activeGroupId, watchlist, groups, positions]);

  const {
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
    dailyKline,
    klineByPeriod,
    dailyLoading,
    dailyError,
    loadKline,
    stockBoards,
    marketOverview,
    marketOverviewLoading,
  } = useQuotePoller({
    watchlist,
    sparklineSymbols,
    indices: settings.indices,
    extraSymbols,
    selectedSymbol,
    pollIntervalSec: settings.pollIntervalSec,
    hydrated,
    active: quotesActive,
    overviewEnabled: showMarketDock,
    initialCache: quoteCache,
    onCachePersist: persistQuoteCache,
  });

  const requestKline = useCallback(
    (symbol: StockSymbol, period: Parameters<typeof loadKline>[1]) => void loadKline(symbol, period),
    [loadKline]
  );

  const visibleSymbols = useMemo(
    () =>
      getVisibleWatchlistSymbols(watchlist, groups, activeGroupId, quotes, sortMode, positions),
    [watchlist, groups, activeGroupId, quotes, sortMode, positions]
  );

  const fundPollerActive = quotesActive && (activeTab === 'funds' || selectedFundCode !== null);

  const {
    navMap: fundNavMap,
    metaMap: fundMetaMap,
    estimates: fundEstimates,
    navHistory: fundNavHistory,
    historyLoading: fundHistoryLoading,
    historyError: fundHistoryError,
    isRefreshing: isFundsRefreshing,
    errorMsg: fundErrorMsg,
    refreshFundsNow,
  } = useFundPoller({
    fundWatchlist,
    selectedFundCode,
    active: fundPollerActive,
    hydrated,
    initialCache: fundCache,
    onCachePersist: persistFundCache,
  });

  const visibleFundCodes = useMemo(
    () => getVisibleFundCodes(fundWatchlist, fundEstimates, fundSortMode),
    [fundWatchlist, fundEstimates, fundSortMode]
  );

  const sectorOverviewActive =
    quotesActive &&
    activeTab === 'funds' &&
    (fundSubView === 'sectors' || selectedSectorCode !== null);

  const {
    items: sectorItems,
    loading: sectorLoading,
    errorMsg: sectorErrorMsg,
    selectedSector,
    sectorFunds,
    sectorFundsLoading,
    sectorFundsError,
    refreshSectors,
  } = useSectorOverview({
    active: sectorOverviewActive,
    selectedSectorCode,
    scope: sectorScope,
    sortMode: sectorSortMode,
    fundSortBy: sectorFundSortBy,
    hydrated,
  });

  const closeCalendar = useCallback(() => setCalendarOpen(false), []);
  const refreshCalendar = useCallback(() => setCalendarRefreshToken((t) => t + 1), []);

  const handleRefresh = useCallback(async () => {
    if (calendarVisible) {
      refreshCalendar();
      return;
    }
    const tasks: Array<Promise<void>> = [refreshNow()];
    if (selectedSymbol !== null && activeStockBoard !== null) {
      setStockDetailRefreshToken((t) => t + 1);
    }
    if (activeTab === 'funds' || selectedFundCode !== null) {
      tasks.push(refreshFundsNow());
    }
    if (selectedFundCode !== null) {
      setFundDetailRefreshToken((t) => t + 1);
    }
    if (sectorOverviewActive) {
      tasks.push(refreshSectors());
    }
    await Promise.all(tasks);
  }, [
    calendarVisible,
    refreshCalendar,
    refreshNow,
    refreshFundsNow,
    refreshSectors,
    activeTab,
    selectedSymbol,
    activeStockBoard,
    selectedFundCode,
    sectorOverviewActive,
  ]);

  const marketTurnoverText = useMemo(() => {
    const shAmt = quotes['sh000001']?.amount || 0;
    const szAmt = quotes['sz399001']?.amount || 0;
    return formatMarketTurnoverWan(shAmt + szAmt);
  }, [quotes]);

  // Reset activeGroupId if that group was deleted elsewhere or positions emptied
  useEffect(() => {
    if (!hydrated) return;
    if (activeGroupId === 'all') return;
    if (activeGroupId === POSITIONS_GROUP_ID) {
      if (Object.keys(positions).length === 0) {
        setActiveGroupId('all');
      }
      return;
    }
    if (!groups.some((g) => g.id === activeGroupId)) {
      setActiveGroupId('all');
    }
  }, [hydrated, activeGroupId, groups, positions, setActiveGroupId]);

  // The service worker is the sole evaluator; the panel only displays its notifications.
  useEffect(() => subscribeAlertBanners((banners) => {
    setAlertBanners((prev) => [...banners, ...prev.filter((b) => !banners.some((x) => x.id === b.id))].slice(0, 3));
  }), []);

  // Sync Chrome toolbar icon badge & hover title
  useEffect(() => {
    updateActionTitle(bossMode || settings.stealthMode);
    const pinnedQuote = settings.badgeSymbol ? quotes[settings.badgeSymbol] : undefined;
    updateActionBadge(pinnedQuote, {
      enabled: Boolean(settings.badgeSymbol),
      hidden: bossMode,
      stealthMode: settings.stealthMode,
      colorScheme: settings.colorScheme,
      thresholdPct: settings.badgeAlertThresholdPct,
    });
  }, [
    quotes,
    settings.badgeSymbol,
    settings.badgeAlertThresholdPct,
    settings.stealthMode,
    settings.colorScheme,
    bossMode,
  ]);

  const handleExitStockBoard = useCallback(() => {
    setActiveStockBoard(null);
  }, []);

  // Global keyboard shortcuts
  useAppShortcuts({
    bossMode,
    searchOpen,
    settingsOpen,
    onCloseCalendar: calendarVisible ? closeCalendar : undefined,
    selectedSymbol,
    hasActiveStockBoard: activeStockBoard !== null,
    selectedFundCode,
    activeTab,
    selectedSectorCode,
    setBossMode,
    toggleBossMode,
    toggleStealthMode,
    setSearchOpen,
    setSettingsOpen,
    onExitStockBoard: handleExitStockBoard,
    setSelectedFundCode,
    setFundOpenedFromSector,
    setSelectedSectorCode,
    openSearch,
    handleBackFromStockDetail,
    handleRefresh,
  });

  const portfolioSummary = useMemo(
    () => computePortfolioSummary(positions, quotes),
    [positions, quotes]
  );

  const latestQuoteTime = useMemo(() => {
    const firstIndex = settings.indices[0];
    const sample = (firstIndex && quotes[firstIndex]) || quotes['sh000001'] || Object.values(quotes)[0];
    return sample?.quoteTimeText || '--';
  }, [quotes, settings.indices]);

  const effectiveMaskAmounts = settings.stealthMode || settings.maskAmounts;

  const handleToggleBadgePin = useCallback(
    (sym: StockSymbol) => {
      const normalized = sym.toLowerCase();
      updateSettings({
        badgeSymbol: settings.badgeSymbol === normalized ? null : normalized,
      });
    },
    [settings.badgeSymbol, updateSettings]
  );

  const handleExportBackup = useCallback(
    () =>
      createBackupPayload({
        watchlist,
        fundWatchlist,
        groups,
        positions,
        alerts,
        notes,
        settings,
      }),
    [watchlist, fundWatchlist, groups, positions, alerts, notes, settings]
  );

  const handleImportBackup = useCallback(
    (rawText: string) => {
      const parsed = parseBackupPayload(rawText);
      return importBackup(parsed);
    },
    [importBackup]
  );

  const selectedFundEstimate = useMemo(() => {
    if (!selectedFundCode) return null;
    return (
      fundEstimates[selectedFundCode] ??
      computeFundEstimate({
        code: selectedFundCode,
        navInfo: fundNavMap[selectedFundCode],
        meta: fundMetaMap[selectedFundCode],
        holdingQuotes: {},
        todayDateStr: getShanghaiDateStr(),
      })
    );
  }, [selectedFundCode, fundEstimates, fundNavMap, fundMetaMap]);

  const subpageBreadcrumbs = useMemo(() => {
    for (const [sym, q] of Object.entries(quotes)) {
      if (q?.name?.trim()) {
        knownStockNamesRef.current[sym.toLowerCase()] = q.name.trim();
      }
    }
    if (selectedSymbol && intraday?.name?.trim()) {
      knownStockNamesRef.current[selectedSymbol.toLowerCase()] = intraday.name.trim();
    }
    for (const [code, nav] of Object.entries(fundNavMap)) {
      if (nav?.name?.trim()) {
        knownFundNamesRef.current[code] = nav.name.trim();
      }
    }
    for (const sf of sectorFunds) {
      if (sf.name?.trim()) {
        knownFundNamesRef.current[sf.code] = sf.name.trim();
      }
    }
    for (const item of sectorItems) {
      if (item.name?.trim()) {
        knownSectorNamesRef.current[item.code] = item.name.trim();
      }
    }
    if (selectedSector?.name?.trim()) {
      knownSectorNamesRef.current[selectedSector.code] = selectedSector.name.trim();
    }

    const resolvedSectorName = selectedSectorCode
      ? (selectedSector?.name ?? knownSectorNamesRef.current[selectedSectorCode] ?? null)
      : null;

    return buildSubpageBreadcrumbs({
      activeTab,
      fundSubView,
      selectedSectorCode,
      sectorName: resolvedSectorName,
      selectedFundCode,
      fundOpenedFromSector,
      stockNav,
      activeStockBoard,
      hideNames: settings.stealthMode && settings.hideNamesInStealth,
      stockNames: knownStockNamesRef.current,
      fundNames: knownFundNamesRef.current,
    });
  }, [
    quotes,
    selectedSymbol,
    intraday,
    fundNavMap,
    sectorFunds,
    sectorItems,
    selectedSector,
    selectedSectorCode,
    activeTab,
    fundSubView,
    selectedFundCode,
    fundOpenedFromSector,
    stockNav,
    activeStockBoard,
    settings.stealthMode,
    settings.hideNamesInStealth,
  ]);

  // Sync UI font size scale to document root so all views & top-layer popovers inherit it
  useEffect(() => {
    document.documentElement.dataset.fontSize = settings.fontSize;
  }, [settings.fontSize]);

  if (bossMode) {
    return (
      <Suspense fallback={<main className="app-shell boss-shell">{PAGE_LOADING}</main>}>
        <BossScreen
          jsonPageUrl={settings.bossJsonPageUrl}
          onExit={() => setBossMode(false)}
        />
      </Suspense>
    );
  }

  const searchPopoverId = 'tapedock-search-popover';

  const toggleSettings = () => {
    setSearchOpen(false);
    setSettingsOpen((v) => !v);
  };

  return (
    <main
      className="app-shell"
      data-stealth={settings.stealthMode ? 'true' : 'false'}
      data-low-contrast={settings.stealthMode && settings.lowContrastStealth ? 'true' : 'false'}
      data-color-scheme={settings.colorScheme}
    >
      {settingsOpen ? (
        <SettingsPage
          settings={settings}
          onUpdate={updateSettings}
          onExportBackup={handleExportBackup}
          onImportBackup={handleImportBackup}
          onBack={() => setSettingsOpen(false)}
        />
      ) : (
        <>
          <TopBar
            freshness={freshness}
            marketStatus={marketStatus}
            lastFetchedAt={lastFetchedAt}
            stealthMode={settings.stealthMode}
            searchOpen={searchOpen}
            searchPopoverId={searchPopoverId}
            isRefreshing={!calendarVisible && (isRefreshing || (fundPollerActive && isFundsRefreshing))}
            canGoHome={calendarVisible || subpageBreadcrumbs.length > 0}
            onGoHome={resetAllSubpages}
            calendarOpen={calendarVisible}
            onToggleCalendar={isMinimalStealth ? undefined : () => {
              setSearchOpen(false);
              setCalendarOpen((open) => !open);
            }}
            onToggleStealth={toggleStealthMode}
            onToggleBoss={() => setBossMode(true)}
            onToggleSettings={toggleSettings}
            onRefresh={() => void handleRefresh()}
          />

          <SearchDrawer
            popoverId={searchPopoverId}
            open={searchOpen}
            mode={searchMode}
            watchlist={watchlist}
            fundWatchlist={fundWatchlist}
            onModeChange={setSearchMode}
            onOpenChange={handleSearchOpenChange}
            onAdd={(sym) => addSymbol(sym, activeGroupId)}
            onRemove={removeSymbol}
            onSelect={handleSelectStockDirect}
            onAddFund={addFund}
            onRemoveFund={removeFund}
            onSelectFund={handleSelectFundDirect}
            onClose={() => setSearchOpen(false)}
          />

          {calendarVisible ? (
            <Suspense fallback={PAGE_LOADING}>
              <StockEventsPage
                watchlist={watchlist}
                hydrated={hydrated}
                hideNames={settings.stealthMode && settings.hideNamesInStealth}
                refreshToken={calendarRefreshToken}
                onBack={closeCalendar}
                onRefresh={refreshCalendar}
              />
            </Suspense>
          ) : (<>
          {alertBanners.map((b) => (
            <div key={b.id} className="alert-banner">
              <span>🔔 {b.message}</span>
              <button
                type="button"
                className="boss-del-btn"
                aria-label="关闭预警提示"
                onClick={() => setAlertBanners((prev) => prev.filter((x) => x.id !== b.id))}
              >
                ×
              </button>
            </div>
          ))}

          {freshness === 'cached' && errorMsg && (
            <div className="cache-banner">
              网络暂不可用（{errorMsg}），当前显示本地缓存 · 行情时间 {latestQuoteTime}
            </div>
          )}

          {freshness === 'error' && errorMsg && (
            <div className="cache-banner">
              行情拉取失败（{errorMsg}），请检查网络后点击右上角刷新
            </div>
          )}

          {!isMinimalStealth && (
            <>
              <IndexStrip
                indices={settings.indices}
                quotes={quotes}
                onSelect={handleSelectStockDirect}
              />

              <PortfolioBar
                summary={portfolioSummary}
                masked={effectiveMaskAmounts}
                onToggleMask={() => updateSettings({ maskAmounts: !settings.maskAmounts })}
              />
            </>
          )}

          {subpageBreadcrumbs.length > 0 && (
            <SubpageNavBar
              items={subpageBreadcrumbs}
              onGoStocksRoot={handleGoStocksRoot}
              onGoFundsRoot={handleGoFundsRoot}
              onSelectTarget={handleSelectBreadcrumbTarget}
            />
          )}

          <Suspense fallback={PAGE_LOADING}>{selectedSymbol ? (
            <IntradayDetail
              symbol={selectedSymbol}
              quote={quotes[selectedSymbol]}
              boards={stockBoards}
              series={intraday}
              loading={intradayLoading}
              error={intradayError}
              dailySeries={dailyKline}
              klineByPeriod={klineByPeriod}
              dailyLoading={dailyLoading}
              dailyError={dailyError}
              onRequestKline={requestKline}
              navSymbols={
                returnToFundCode || stockNav.backStack.length > 0 ? [] : visibleSymbols
              }
              onNavigate={handleNavigateWatchlistStock}
              inWatchlist={watchlist.includes(selectedSymbol)}
              watchlist={watchlist}
              hideNames={settings.stealthMode && settings.hideNamesInStealth}
              refreshToken={stockDetailRefreshToken}
              activeBoard={activeStockBoard}
              onChangeActiveBoard={setActiveStockBoard}
              onSelectConstituentStock={handleSelectConstituentStock}
              position={positions[selectedSymbol]}
              alerts={alerts}
              note={notes[selectedSymbol.toLowerCase()] ?? ''}
              isBadgePinned={settings.badgeSymbol === selectedSymbol}
              maskAmounts={effectiveMaskAmounts}
              onToggleBadgePin={handleToggleBadgePin}
              onSavePosition={setPosition}
              onSaveNote={setNote}
              onAddAlert={addAlertRule}
              onToggleAlert={toggleAlertRule}
              onResetAlert={resetAlertRule}
              onRemoveAlert={removeAlertRule}
              onAdd={(sym) => addSymbol(sym, activeGroupId)}
              onRemove={removeSymbol}
              onBack={handleBackFromStockDetail}
            />
          ) : selectedFundCode && selectedFundEstimate ? (
            <FundDetail
              code={selectedFundCode}
              navInfo={fundNavMap[selectedFundCode]}
              meta={fundMetaMap[selectedFundCode]}
              estimate={selectedFundEstimate}
              history={fundNavHistory}
              historyLoading={fundHistoryLoading}
              historyError={fundHistoryError}
              sourceSector={
                fundOpenedFromSector && selectedSector
                  ? {
                      code: selectedSector.code,
                      name: selectedSector.name,
                      quoteSecid: selectedSector.quoteSecid,
                    }
                  : null
              }
              refreshToken={fundDetailRefreshToken}
              navCodes={
                fundOpenedFromSector && selectedSectorCode
                  ? sectorFunds.map((f) => f.code)
                  : visibleFundCodes
              }
              inWatchlist={fundWatchlist.includes(selectedFundCode)}
              hideNames={settings.stealthMode && settings.hideNamesInStealth}
              onNavigate={(code) => setSelectedFundCode(code)}
              onAdd={addFund}
              onRemove={removeFund}
              onSelectStock={handleSelectStockFromFund}
              onBack={() => {
                setSelectedFundCode(null);
                setFundOpenedFromSector(false);
              }}
            />
          ) : activeTab === 'funds' && selectedSectorCode ? (
            <SectorFundsView
              sector={selectedSector}
              sectorCode={selectedSectorCode}
              funds={sectorFunds}
              loading={sectorFundsLoading}
              errorMsg={sectorFundsError}
              sortBy={sectorFundSortBy}
              fundWatchlist={fundWatchlist}
              hideNames={settings.stealthMode && settings.hideNamesInStealth}
              onChangeSort={setSectorFundSortBy}
              onSelectFund={handleSelectFundFromSector}
              onAddFund={addFund}
              onRemoveFund={removeFund}
              onBack={() => setSelectedSectorCode(null)}
            />
          ) : activeTab === 'funds' ? (
            <FundWatchlist
              fundWatchlist={fundWatchlist}
              visibleCodes={visibleFundCodes}
              stockCount={watchlist.length}
              navMap={fundNavMap}
              metaMap={fundMetaMap}
              estimates={fundEstimates}
              sortMode={fundSortMode}
              subView={fundSubView}
              sectorItems={sectorItems}
              sectorLoading={sectorLoading}
              sectorErrorMsg={sectorErrorMsg}
              sectorScope={sectorScope}
              sectorSortMode={sectorSortMode}
              hideNames={settings.stealthMode && settings.hideNamesInStealth}
              errorMsg={fundErrorMsg}
              onSwitchTab={setActiveTab}
              onChangeSubView={setFundSubView}
              onChangeSort={setFundSortMode}
              onChangeSectorScope={setSectorScope}
              onChangeSectorSort={setSectorSortMode}
              onSelectSector={(code) => setSelectedSectorCode(code)}
              onSelectFund={handleSelectFundDirect}
              onRemoveFund={removeFund}
              onMoveFund={moveFund}
              onPinFundToTop={pinFundToTop}
              onOpenFundSearch={() => openSearch('fund')}
            />
          ) : (
            <Watchlist
              watchlist={watchlist}
              fundCount={fundWatchlist.length}
              visibleSymbols={visibleSymbols}
              groups={groups}
              positions={positions}
              alerts={alerts}
              notes={notes}
              badgeSymbol={settings.badgeSymbol}
              showSparkline={settings.showSparkline && !isMinimalStealth}
              stealthMode={settings.stealthMode}
              hideNames={settings.stealthMode && settings.hideNamesInStealth}
              maskAmounts={effectiveMaskAmounts}
              activeGroupId={activeGroupId}
              sortMode={sortMode}
              metricMode={metricMode}
              quotes={quotes}
              intradayMap={intradayMap}
              onSwitchTab={setActiveTab}
              onSelectGroup={setActiveGroupId}
              onChangeSort={setSortMode}
              onChangeMetricMode={setMetricMode}
              onCreateGroup={createGroup}
              onRenameGroup={renameGroup}
              onDeleteGroup={deleteGroup}
              onMoveGroup={moveGroup}
              onAssignSymbolToGroup={assignSymbolToGroup}
              onMoveInGroup={moveSymbolInGroup}
              onPinToTop={(sym) => pinSymbolToTop(sym, activeGroupId)}
              onToggleBadgePin={handleToggleBadgePin}
              onSelect={handleSelectStockDirect}
              onRemove={removeSymbol}
              onMove={moveSymbol}
              onOpenSearch={() => openSearch('stock')}
            />
          )}</Suspense>

          {showMarketDock && (
            <MarketDock
              overview={marketOverview}
              loading={marketOverviewLoading}
              onSelectIndex={handleSelectStockDirect}
            />
          )}

          <footer className="footer-bar num">
            {isMinimalStealth ? (
              <>
                <span className="stealth-idx-group">
                  <button
                    type="button"
                    className="stealth-idx-btn num"
                    title="查看上证指数"
                    onClick={() => handleSelectStockDirect('sh000001')}
                  >
                    SH {quotes['sh000001'] ? `${formatPrice(quotes['sh000001'].price, 2)} ${formatSigned(quotes['sh000001'].changePct, '%')}` : '--'}
                  </button>
                  <button
                    type="button"
                    className="stealth-idx-btn num"
                    title="查看深证成指"
                    onClick={() => handleSelectStockDirect('sz399001')}
                  >
                    SZ {quotes['sz399001'] ? `${formatPrice(quotes['sz399001'].price, 2)} ${formatSigned(quotes['sz399001'].changePct, '%')}` : '--'}
                  </button>
                </span>
                <span>
                  {latestQuoteTime.length >= 19 ? latestQuoteTime.slice(11) : latestQuoteTime}
                </span>
              </>
            ) : (
              <>
                <span>
                  行情 {latestQuoteTime.length >= 19 ? latestQuoteTime.slice(11) : latestQuoteTime}
                </span>
                {(!showMarketDock || !marketOverview) && marketTurnoverText !== '--' && (
                  <span>两市 {marketTurnoverText}</span>
                )}
                <span>{freshness === 'cached' ? '缓存' : '腾讯行情'}</span>
              </>
            )}
          </footer>
          </>)}
        </>
      )}
    </main>
  );
}
