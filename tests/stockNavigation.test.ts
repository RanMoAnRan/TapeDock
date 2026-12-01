import { describe, expect, it } from 'vitest';
import {
  buildSubpageBreadcrumbs,
  jumpToStockStackIndexState,
  openStockDirectState,
  openStockFromFundState,
  popStockBackState,
  pushConstituentStockState,
} from '../src/lib/stockNavigation';

describe('stockNavigation back-stack state machine', () => {
  it('pushes constituent jumps onto backStack, ignores self-clicks, and pops back step-by-step', () => {
    let nav = openStockDirectState('sh600519');
    expect(nav).toEqual({
      selectedSymbol: 'sh600519',
      backStack: [],
      returnToFundCode: null,
    });

    // Clicking the same current stock in constituent list is a no-op
    nav = pushConstituentStockState(nav, 'SH600519');
    expect(nav.backStack).toEqual([]);
    expect(nav.selectedSymbol).toBe('sh600519');

    // Jump to constituent stock B, then stock C
    nav = pushConstituentStockState(nav, 'sz000858');
    expect(nav.selectedSymbol).toBe('sz000858');
    expect(nav.backStack).toEqual(['sh600519']);

    nav = pushConstituentStockState(nav, 'sh600809');
    expect(nav.selectedSymbol).toBe('sh600809');
    expect(nav.backStack).toEqual(['sh600519', 'sz000858']);

    // Pop 1 -> back to sz000858
    const pop1 = popStockBackState(nav);
    expect(pop1.restoreFundCode).toBeNull();
    expect(pop1.next).toEqual({
      selectedSymbol: 'sz000858',
      backStack: ['sh600519'],
      returnToFundCode: null,
    });

    // Pop 2 -> back to sh600519
    const pop2 = popStockBackState(pop1.next);
    expect(pop2.restoreFundCode).toBeNull();
    expect(pop2.next).toEqual({
      selectedSymbol: 'sh600519',
      backStack: [],
      returnToFundCode: null,
    });

    // Pop 3 -> exits stock detail back to watchlist
    const pop3 = popStockBackState(pop2.next);
    expect(pop3.restoreFundCode).toBeNull();
    expect(pop3.next).toEqual({
      selectedSymbol: null,
      backStack: [],
      returnToFundCode: null,
    });
  });

  it('preserves origin fund return target across constituent jumps and restores fund when stack empties', () => {
    let nav = openStockFromFundState('sh600519', '161725');
    nav = pushConstituentStockState(nav, 'sz000858');

    const pop1 = popStockBackState(nav);
    expect(pop1.restoreFundCode).toBeNull();
    expect(pop1.next.selectedSymbol).toBe('sh600519');
    expect(pop1.next.returnToFundCode).toBe('161725');

    const pop2 = popStockBackState(pop1.next);
    expect(pop2.restoreFundCode).toBe('161725');
    expect(pop2.next).toEqual({
      selectedSymbol: null,
      backStack: [],
      returnToFundCode: null,
    });
  });

  it('jumps directly to an arbitrary ancestor stock in backStack while preserving returnToFundCode', () => {
    let nav = openStockFromFundState('sz002371', '320007');
    nav = pushConstituentStockState(nav, 'sh688012');
    nav = pushConstituentStockState(nav, 'sh688981');
    nav = pushConstituentStockState(nav, 'sz300782');

    const jumped = jumpToStockStackIndexState(nav, 1);
    expect(jumped).toEqual({
      selectedSymbol: 'sh688012',
      backStack: ['sz002371'],
      returnToFundCode: '320007',
    });
  });
});

describe('buildSubpageBreadcrumbs', () => {
  it('returns empty trail on root stock/fund watchlists', () => {
    expect(
      buildSubpageBreadcrumbs({
        activeTab: 'stocks',
        fundSubView: 'watchlist',
        selectedSectorCode: null,
        sectorName: null,
        selectedFundCode: null,
        fundOpenedFromSector: false,
        stockNav: { selectedSymbol: null, backStack: [], returnToFundCode: null },
        activeStockBoard: null,
        hideNames: false,
        stockNames: {},
        fundNames: {},
      })
    ).toEqual([]);
  });

  it('builds full 6-level cross-module trail from fund sector -> fund -> stock stack -> active board', () => {
    const trail = buildSubpageBreadcrumbs({
      activeTab: 'funds',
      fundSubView: 'sectors',
      selectedSectorCode: 'BK1036',
      sectorName: '半导体',
      selectedFundCode: null,
      fundOpenedFromSector: true,
      stockNav: {
        selectedSymbol: 'sh688012',
        backStack: ['sz002371'],
        returnToFundCode: '320007',
      },
      activeStockBoard: { code: 'BK0896', name: '芯片', changePct: 4.5, isIndustry: false },
      hideNames: false,
      stockNames: {
        sz002371: '北方华创',
        sh688012: '中微公司',
      },
      fundNames: {
        '320007': '诺安成长混合',
      },
    });

    expect(trail.map((t) => ({ label: t.label, isCurrent: t.isCurrent, kind: t.target.kind }))).toEqual([
      { label: '板块总览', isCurrent: false, kind: 'funds_sectors_root' },
      { label: '半导体', isCurrent: false, kind: 'sector' },
      { label: '诺安成长混合', isCurrent: false, kind: 'fund' },
      { label: '北方华创', isCurrent: false, kind: 'stock_stack' },
      { label: '中微公司', isCurrent: false, kind: 'current_stock' },
      { label: '板块·芯片', isCurrent: true, kind: 'current_board' },
    ]);
  });

  it('builds fund watchlist -> fund -> holding stock trail and masks names when hideNames is true', () => {
    const trail = buildSubpageBreadcrumbs({
      activeTab: 'funds',
      fundSubView: 'watchlist',
      selectedSectorCode: null,
      sectorName: null,
      selectedFundCode: null,
      fundOpenedFromSector: false,
      stockNav: {
        selectedSymbol: 'sh600519',
        backStack: [],
        returnToFundCode: '005827',
      },
      activeStockBoard: null,
      hideNames: true,
      stockNames: { sh600519: '贵州茅台' },
      fundNames: { '005827': '易方达蓝筹精选' },
    });

    expect(trail.map((t) => ({ label: t.label, isCurrent: t.isCurrent }))).toEqual([
      { label: '自选基金', isCurrent: false },
      { label: '005827', isCurrent: false },
      { label: 'SH600519', isCurrent: true },
    ]);
  });
});
