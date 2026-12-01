import { useEffect } from 'react';
import type { FundCode, StockSymbol, WatchlistTab } from '../types/market';

function isTypingElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
}

export function hasOpenInlinePopover(
  root: Pick<Document, 'querySelector'> | null | undefined
): boolean {
  return Boolean(root?.querySelector('[data-stock-boards-popover="open"]'));
}

interface UseAppShortcutsOptions {
  bossMode: boolean;
  searchOpen: boolean;
  settingsOpen: boolean;
  onCloseCalendar?: () => void;
  selectedSymbol: StockSymbol | null;
  hasActiveStockBoard?: boolean;
  selectedFundCode: FundCode | null;
  activeTab: WatchlistTab;
  selectedSectorCode: string | null;
  setBossMode: (enabled: boolean) => void;
  toggleBossMode: () => void;
  toggleStealthMode: () => void;
  setSearchOpen: (open: boolean) => void;
  setSettingsOpen: (open: boolean) => void;
  onExitStockBoard?: () => void;
  setSelectedFundCode: (code: FundCode | null) => void;
  setFundOpenedFromSector: (fromSector: boolean) => void;
  setSelectedSectorCode: (code: string | null) => void;
  openSearch: () => void;
  handleBackFromStockDetail: () => void;
  handleRefresh: () => Promise<void>;
}

export function useAppShortcuts({
  bossMode,
  searchOpen,
  settingsOpen,
  onCloseCalendar,
  selectedSymbol,
  hasActiveStockBoard = false,
  selectedFundCode,
  activeTab,
  selectedSectorCode,
  setBossMode,
  toggleBossMode,
  toggleStealthMode,
  setSearchOpen,
  setSettingsOpen,
  onExitStockBoard,
  setSelectedFundCode,
  setFundOpenedFromSector,
  setSelectedSectorCode,
  openSearch,
  handleBackFromStockDetail,
  handleRefresh,
}: UseAppShortcutsOptions) {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        if (bossMode) return;
        e.preventDefault();
        if (searchOpen) {
          setSearchOpen(false);
        } else {
          openSearch();
        }
        return;
      }

      if (e.key === 'Escape') {
        if (bossMode) {
          setBossMode(false);
        } else if (searchOpen) {
          e.preventDefault();
          setSearchOpen(false);
        } else if (settingsOpen) {
          setSettingsOpen(false);
        } else if (onCloseCalendar) {
          onCloseCalendar();
        } else if (hasOpenInlinePopover(document)) {
          return;
        } else if (selectedSymbol && hasActiveStockBoard && onExitStockBoard) {
          onExitStockBoard();
        } else if (selectedSymbol) {
          handleBackFromStockDetail();
        } else if (selectedFundCode) {
          setSelectedFundCode(null);
          setFundOpenedFromSector(false);
        } else if (activeTab === 'funds' && selectedSectorCode) {
          setSelectedSectorCode(null);
        }
        return;
      }

      if (isTypingElement(e.target) || e.metaKey || e.ctrlKey || e.altKey) {
        return;
      }

      const lower = e.key.toLowerCase();
      if (lower === 'b') {
        e.preventDefault();
        toggleBossMode();
        return;
      }

      if (bossMode) return;

      if (e.key === '/') {
        e.preventDefault();
        openSearch();
      } else if (lower === 's') {
        e.preventDefault();
        toggleStealthMode();
      } else if (lower === 'r') {
        e.preventDefault();
        void handleRefresh();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    bossMode,
    searchOpen,
    settingsOpen,
    onCloseCalendar,
    selectedSymbol,
    hasActiveStockBoard,
    selectedFundCode,
    activeTab,
    selectedSectorCode,
    setBossMode,
    toggleBossMode,
    toggleStealthMode,
    setSearchOpen,
    setSettingsOpen,
    onExitStockBoard,
    setSelectedFundCode,
    setFundOpenedFromSector,
    setSelectedSectorCode,
    openSearch,
    handleBackFromStockDetail,
    handleRefresh,
  ]);
}
