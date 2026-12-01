import type {
  FundCode,
  FundSubView,
  StockBoardItem,
  StockSymbol,
  WatchlistTab,
} from '../types/market';

export interface StockNavState {
  selectedSymbol: StockSymbol | null;
  backStack: StockSymbol[];
  returnToFundCode: FundCode | null;
}

export const INITIAL_STOCK_NAV_STATE: StockNavState = {
  selectedSymbol: null,
  backStack: [],
  returnToFundCode: null,
};

export function openStockDirectState(symbol: StockSymbol): StockNavState {
  return {
    selectedSymbol: symbol.toLowerCase(),
    backStack: [],
    returnToFundCode: null,
  };
}

export function openStockFromFundState(
  symbol: StockSymbol,
  fundCode: FundCode | null
): StockNavState {
  return {
    selectedSymbol: symbol.toLowerCase(),
    backStack: [],
    returnToFundCode: fundCode,
  };
}

export function pushConstituentStockState(
  current: StockNavState,
  nextSymbol: StockSymbol
): StockNavState {
  const normalizedNext = nextSymbol.toLowerCase();
  if (!current.selectedSymbol) {
    return openStockDirectState(normalizedNext);
  }
  if (current.selectedSymbol.toLowerCase() === normalizedNext) {
    return current;
  }
  return {
    selectedSymbol: normalizedNext,
    backStack: [...current.backStack, current.selectedSymbol.toLowerCase()],
    returnToFundCode: current.returnToFundCode,
  };
}

export function popStockBackState(current: StockNavState): {
  next: StockNavState;
  restoreFundCode: FundCode | null;
} {
  if (current.backStack.length > 0) {
    const nextStack = current.backStack.slice(0, -1);
    const prevSymbol = current.backStack[current.backStack.length - 1];
    return {
      next: {
        selectedSymbol: prevSymbol,
        backStack: nextStack,
        returnToFundCode: current.returnToFundCode,
      },
      restoreFundCode: null,
    };
  }

  return {
    next: {
      selectedSymbol: null,
      backStack: [],
      returnToFundCode: null,
    },
    restoreFundCode: current.returnToFundCode,
  };
}

export function jumpToStockStackIndexState(
  current: StockNavState,
  index: number
): StockNavState {
  if (index < 0 || index >= current.backStack.length) {
    return current;
  }
  return {
    selectedSymbol: current.backStack[index],
    backStack: current.backStack.slice(0, index),
    returnToFundCode: current.returnToFundCode,
  };
}

export type BreadcrumbTarget =
  | { kind: 'stocks_root' }
  | { kind: 'funds_watchlist_root' }
  | { kind: 'funds_sectors_root' }
  | { kind: 'sector'; sectorCode: string }
  | { kind: 'fund'; fundCode: FundCode }
  | { kind: 'stock_stack'; stackIndex: number; symbol: StockSymbol }
  | { kind: 'current_stock'; symbol: StockSymbol }
  | { kind: 'current_board'; boardCode: string };

export interface SubpageBreadcrumbItem {
  key: string;
  label: string;
  target: BreadcrumbTarget;
  isCurrent: boolean;
}

export interface BuildBreadcrumbsInput {
  activeTab: WatchlistTab;
  fundSubView: FundSubView;
  selectedSectorCode: string | null;
  sectorName: string | null;
  selectedFundCode: FundCode | null;
  fundOpenedFromSector: boolean;
  stockNav: StockNavState;
  activeStockBoard: StockBoardItem | null;
  hideNames: boolean;
  stockNames: Record<string, string | undefined>;
  fundNames: Record<string, string | undefined>;
}

export function buildSubpageBreadcrumbs(
  input: BuildBreadcrumbsInput
): SubpageBreadcrumbItem[] {
  const {
    activeTab,
    fundSubView,
    selectedSectorCode,
    sectorName,
    selectedFundCode,
    fundOpenedFromSector,
    stockNav,
    activeStockBoard,
    hideNames,
    stockNames,
    fundNames,
  } = input;

  const activeStock = stockNav.selectedSymbol;
  const activeFund = activeStock ? stockNav.returnToFundCode : selectedFundCode;
  const inSectorPage = activeTab === 'funds' && Boolean(selectedSectorCode);

  if (!activeStock && !activeFund && !inSectorPage) {
    return [];
  }

  const formatStockLabel = (sym: StockSymbol): string => {
    const norm = sym.toLowerCase();
    if (hideNames) return norm.toUpperCase();
    return stockNames[norm]?.trim() || norm.toUpperCase();
  };

  const formatFundLabel = (code: FundCode): string => {
    if (hideNames) return code;
    return fundNames[code]?.trim() || code;
  };

  const raw: Array<Omit<SubpageBreadcrumbItem, 'isCurrent'>> = [];

  if (activeFund !== null) {
    if (fundOpenedFromSector && selectedSectorCode) {
      raw.push({
        key: 'root-sectors',
        label: '板块总览',
        target: { kind: 'funds_sectors_root' },
      });
      raw.push({
        key: `sector-${selectedSectorCode}`,
        label: sectorName?.trim() || selectedSectorCode,
        target: { kind: 'sector', sectorCode: selectedSectorCode },
      });
    } else {
      raw.push({
        key: 'root-funds',
        label: '自选基金',
        target: { kind: 'funds_watchlist_root' },
      });
    }
    raw.push({
      key: `fund-${activeFund}`,
      label: formatFundLabel(activeFund),
      target: { kind: 'fund', fundCode: activeFund },
    });
  } else if (activeStock !== null) {
    if (activeTab === 'funds' && selectedSectorCode) {
      raw.push({
        key: 'root-sectors',
        label: '板块总览',
        target: { kind: 'funds_sectors_root' },
      });
      raw.push({
        key: `sector-${selectedSectorCode}`,
        label: sectorName?.trim() || selectedSectorCode,
        target: { kind: 'sector', sectorCode: selectedSectorCode },
      });
    } else if (activeTab === 'funds') {
      raw.push(
        fundSubView === 'sectors'
          ? { key: 'root-sectors', label: '板块总览', target: { kind: 'funds_sectors_root' } }
          : { key: 'root-funds', label: '自选基金', target: { kind: 'funds_watchlist_root' } }
      );
    } else {
      raw.push({
        key: 'root-stocks',
        label: '自选股',
        target: { kind: 'stocks_root' },
      });
    }
  } else if (selectedSectorCode) {
    raw.push({
      key: 'root-sectors',
      label: '板块总览',
      target: { kind: 'funds_sectors_root' },
    });
    raw.push({
      key: `sector-${selectedSectorCode}`,
      label: sectorName?.trim() || selectedSectorCode,
      target: { kind: 'sector', sectorCode: selectedSectorCode },
    });
  }

  if (activeStock !== null) {
    for (let i = 0; i < stockNav.backStack.length; i += 1) {
      const sym = stockNav.backStack[i];
      raw.push({
        key: `stack-${i}-${sym}`,
        label: formatStockLabel(sym),
        target: { kind: 'stock_stack', stackIndex: i, symbol: sym },
      });
    }

    raw.push({
      key: `stock-${activeStock}`,
      label: formatStockLabel(activeStock),
      target: { kind: 'current_stock', symbol: activeStock },
    });

    if (activeStockBoard !== null) {
      raw.push({
        key: `board-${activeStockBoard.code}`,
        label: `板块·${activeStockBoard.name}`,
        target: { kind: 'current_board', boardCode: activeStockBoard.code },
      });
    }
  }

  return raw.map((item, idx) => ({
    ...item,
    isCurrent: idx === raw.length - 1,
  }));
}
