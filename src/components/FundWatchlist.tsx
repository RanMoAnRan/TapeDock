import { useEffect, useState, type MouseEvent } from 'react';
import type {
  FundCode,
  FundEstimateResult,
  FundHoldingsMeta,
  FundNavInfo,
  FundSortMode,
  FundSubView,
  SectorOverviewItem,
  SectorScope,
  SectorSortMode,
  WatchlistTab,
} from '../types/market';
import { formatPrice, formatSigned, getTrendClass } from '../lib/format';
import { getShanghaiDateStr } from '../lib/marketHours';
import { SectorOverviewPanel } from './SectorOverviewPanel';

interface FundWatchlistProps {
  fundWatchlist: FundCode[];
  visibleCodes: FundCode[];
  stockCount: number;
  navMap: Record<FundCode, FundNavInfo>;
  metaMap: Record<FundCode, FundHoldingsMeta>;
  estimates: Record<FundCode, FundEstimateResult>;
  sortMode: FundSortMode;
  subView: FundSubView;
  sectorItems: SectorOverviewItem[];
  sectorLoading: boolean;
  sectorErrorMsg: string | null;
  sectorScope: SectorScope;
  sectorSortMode: SectorSortMode;
  hideNames: boolean;
  errorMsg: string | null;
  onSwitchTab: (tab: WatchlistTab) => void;
  onChangeSubView: (view: FundSubView) => void;
  onChangeSort: (mode: FundSortMode) => void;
  onChangeSectorScope: (scope: SectorScope) => void;
  onChangeSectorSort: (mode: SectorSortMode) => void;
  onSelectSector: (code: string) => void;
  onSelectFund: (code: FundCode) => void;
  onRemoveFund: (code: FundCode) => void;
  onMoveFund: (fromIndex: number, toIndex: number) => void;
  onPinFundToTop: (code: FundCode) => void;
  onOpenFundSearch: () => void;
}

const FUND_SORT_CYCLE: FundSortMode[] = ['custom', 'change_desc', 'change_asc'];
const FUND_SORT_LABELS: Record<FundSortMode, string> = {
  custom: '自选序',
  change_desc: '涨幅↓',
  change_asc: '跌幅↓',
};

const SECTOR_SORT_CYCLE: SectorSortMode[] = [
  'change_desc',
  'change_asc',
  'streak_desc',
  'streak_asc',
];
const SECTOR_SORT_LABELS: Record<SectorSortMode, string> = {
  change_desc: '涨幅↓',
  change_asc: '跌幅↓',
  streak_desc: '连涨↓',
  streak_asc: '连跌↓',
};

function shortDate(dateStr: string): string {
  return dateStr.length >= 10 ? dateStr.slice(5) : dateStr;
}

export function FundWatchlist({
  fundWatchlist,
  visibleCodes,
  stockCount,
  navMap,
  metaMap,
  estimates,
  sortMode,
  subView,
  sectorItems,
  sectorLoading,
  sectorErrorMsg,
  sectorScope,
  sectorSortMode,
  hideNames,
  errorMsg,
  onSwitchTab,
  onChangeSubView,
  onChangeSort,
  onChangeSectorScope,
  onChangeSectorSort,
  onSelectSector,
  onSelectFund,
  onRemoveFund,
  onMoveFund,
  onPinFundToTop,
  onOpenFundSearch,
}: FundWatchlistProps) {
  const [editing, setEditing] = useState(false);
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);
  const [contextMenu, setContextMenu] = useState<{ code: FundCode; x: number; y: number } | null>(
    null
  );

  useEffect(() => {
    if (fundWatchlist.length === 0 && editing) {
      setEditing(false);
    }
  }, [fundWatchlist.length, editing]);

  useEffect(() => {
    if (!contextMenu) return;
    const close = () => setContextMenu(null);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
    };
    window.addEventListener('click', close);
    window.addEventListener('scroll', close, true);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('click', close);
      window.removeEventListener('scroll', close, true);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [contextMenu]);

  const openContextMenu = (e: MouseEvent<HTMLDivElement>, code: FundCode) => {
    e.preventDefault();
    const menuW = 160;
    const menuH = 114;
    const x = Math.min(e.clientX, Math.max(8, window.innerWidth - menuW - 8));
    const y = Math.min(e.clientY, Math.max(8, window.innerHeight - menuH - 8));
    setContextMenu({ code, x, y });
  };

  const cycleSort = () => {
    const idx = FUND_SORT_CYCLE.indexOf(sortMode);
    onChangeSort(FUND_SORT_CYCLE[(idx + 1) % FUND_SORT_CYCLE.length]);
  };

  const cycleSectorSort = () => {
    const idx = SECTOR_SORT_CYCLE.indexOf(sectorSortMode);
    onChangeSectorSort(SECTOR_SORT_CYCLE[(idx + 1) % SECTOR_SORT_CYCLE.length]);
  };

  const canDragReorder = sortMode === 'custom';
  const canMoveButtons = editing && sortMode === 'custom';
  const todayStr = getShanghaiDateStr();
  const hasAnyCachedNav = visibleCodes.some((c) => Boolean(navMap[c]));

  return (
    <section className="card watchlist-card" aria-label="自选基金列表">
      <div className="section-header">
        <div className="card-tab-group" role="tablist" aria-label="自选视图切换">
          <button
            type="button"
            role="tab"
            aria-selected="false"
            className="card-tab-btn"
            onClick={() => onSwitchTab('stocks')}
          >
            自选股
            <span className="card-tab-count num">({stockCount})</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected="true"
            className="card-tab-btn"
            onClick={() => onSwitchTab('funds')}
          >
            基金
            <span className="card-tab-count num">({visibleCodes.length})</span>
          </button>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          {subView === 'sectors' ? (
            <>
              <button
                type="button"
                className={`sort-chip ${sectorScope === 'all' ? 'active' : ''}`}
                title={sectorScope === 'hot' ? '切换查看全部东方财富主题板块' : '切换回精选热门赛道'}
                onClick={() => onChangeSectorScope(sectorScope === 'hot' ? 'all' : 'hot')}
              >
                {sectorScope === 'hot' ? '热门' : '全部'}
              </button>
              <button
                type="button"
                className="sort-chip active"
                title="切换板块排序方式"
                onClick={cycleSectorSort}
              >
                {SECTOR_SORT_LABELS[sectorSortMode]}
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                className="sort-chip"
                title="搜索添加场外基金"
                onClick={onOpenFundSearch}
              >
                + 基金
              </button>
              {fundWatchlist.length > 0 && (
                <>
                  <button
                    type="button"
                    className={`sort-chip ${sortMode !== 'custom' ? 'active' : ''}`}
                    title="切换排序方式"
                    onClick={cycleSort}
                  >
                    {FUND_SORT_LABELS[sortMode]}
                  </button>
                  <button
                    type="button"
                    className="text-btn"
                    onClick={() => setEditing((v) => !v)}
                  >
                    {editing ? '完成' : '管理'}
                  </button>
                </>
              )}
            </>
          )}
        </div>
      </div>

      <div className="group-bar fund-subview-bar" role="tablist" aria-label="基金子视图">
        <button
          type="button"
          role="tab"
          aria-selected={subView === 'watchlist'}
          className={`group-pill ${subView === 'watchlist' ? 'active' : ''}`}
          onClick={() => onChangeSubView('watchlist')}
        >
          自选
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={subView === 'sectors'}
          className={`group-pill ${subView === 'sectors' ? 'active' : ''}`}
          onClick={() => onChangeSubView('sectors')}
        >
          板块总览
        </button>
      </div>

      {subView === 'sectors' ? (
        <SectorOverviewPanel
          items={sectorItems}
          loading={sectorLoading}
          errorMsg={sectorErrorMsg}
          onSelectSector={onSelectSector}
        />
      ) : (
        <>
          {errorMsg && !hasAnyCachedNav && fundWatchlist.length > 0 && (
            <div className="fund-inline-error">基金数据拉取异常（{errorMsg}），可点击右上角刷新重试</div>
          )}

          {visibleCodes.length === 0 ? (
        <div className="watchlist-body">
          <div className="watchlist-empty">
            还没有自选基金
            <div className="fund-empty-sub">支持 6 位场外公募基金，按重仓股/联接ETF实时估算涨幅</div>
            <div style={{ marginTop: 8 }}>
              <button type="button" className="text-btn" onClick={onOpenFundSearch}>
                + 搜索添加基金
              </button>
            </div>
          </div>
        </div>
      ) : (
        <div className="watchlist-body">
          {visibleCodes.map((code, index) => {
            const nav = navMap[code];
            const meta = metaMap[code];
            const est = estimates[code];
            const isEstimated = est?.status === 'estimated';
            const isConfirmed = est?.status === 'confirmed';
            const isUnavailable = !est || est.status === 'unavailable';
            const isTodayOfficial = Boolean(est?.officialNavDate && est.officialNavDate >= todayStr);

            const displayPct = est?.displayChangePct ?? null;
            const displayNav = est?.displayNav ?? nav?.nav ?? null;
            const trend = displayPct !== null ? getTrendClass(displayPct) : 'flat';

            let subText = '';
            if (isEstimated && est.source === 'etf' && meta?.etfCode) {
              subText = `联接 ${meta.etfCode}`;
            } else if (isEstimated && est.source === 'holdings') {
              const ratio = est.exposurePct ?? meta?.stockRatioPct ?? null;
              subText = ratio !== null ? `仓位 ${Math.round(ratio)}%` : '前十重仓';
            } else if (isConfirmed) {
              const dt = shortDate(est.officialNavDate);
              subText = isTodayOfficial ? `已更新 ${dt}` : `净值 ${dt}`;
            } else if (nav?.navDate) {
              subText = `净值 ${shortDate(nav.navDate)} · 无盘中估值`;
            } else {
              subText = '加载中...';
            }

            const dropClass =
              dragIndex !== null && dragOverIndex === index && dragIndex !== index
                ? dragIndex < index
                  ? 'drop-below'
                  : 'drop-above'
                : '';

            return (
              <div
                key={code}
                className={`stock-row fund-row ${dragIndex === index ? 'dragging' : ''} ${dropClass}`}
                draggable={canDragReorder}
                onDragStart={(e) => {
                  if (!canDragReorder) return;
                  setDragIndex(index);
                  setDragOverIndex(index);
                  e.dataTransfer.effectAllowed = 'move';
                  e.dataTransfer.setData('text/plain', code);
                }}
                onDragOver={(e) => {
                  if (!canDragReorder) return;
                  e.preventDefault();
                  e.dataTransfer.dropEffect = 'move';
                  if (dragOverIndex !== index) {
                    setDragOverIndex(index);
                  }
                }}
                onDrop={(e) => {
                  if (!canDragReorder) return;
                  e.preventDefault();
                  if (dragIndex !== null && dragIndex !== index) {
                    onMoveFund(dragIndex, index);
                  }
                  setDragIndex(null);
                  setDragOverIndex(null);
                }}
                onDragEnd={() => {
                  setDragIndex(null);
                  setDragOverIndex(null);
                }}
                onClick={() => {
                  if (!editing) onSelectFund(code);
                }}
                onContextMenu={(e) => openContextMenu(e, code)}
              >
                <div className="stock-info">
                  <div className="stock-name-row">
                    <span className="stock-name">
                      {hideNames ? code : nav?.name || code}
                    </span>
                    {isEstimated && (
                      <span className="fund-badge est" title="基于最新季报重仓或联接ETF实时估算">
                        估
                      </span>
                    )}
                    {isEstimated && est.source === 'etf' && (
                      <span className="fund-badge etf">联接</span>
                    )}
                    {isConfirmed && isTodayOfficial && (
                      <span className="fund-badge confirmed" title="当日官方净值已更新">
                        已更新
                      </span>
                    )}
                  </div>
                  <div className="stock-sub-row num">
                    <span className="stock-code">{code}</span>
                    {subText && <span className="fund-meta-text">· {subText}</span>}
                  </div>
                </div>

                {editing ? (
                  <div className="edit-controls" onClick={(e) => e.stopPropagation()}>
                    {canMoveButtons && (
                      <>
                        <button
                          type="button"
                          className="mini-btn"
                          title="上移"
                          disabled={index === 0}
                          onClick={() => onMoveFund(index, index - 1)}
                        >
                          ↑
                        </button>
                        <button
                          type="button"
                          className="mini-btn"
                          title="下移"
                          disabled={index === visibleCodes.length - 1}
                          onClick={() => onMoveFund(index, index + 1)}
                        >
                          ↓
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      className="mini-btn danger"
                      title="从自选基金删除"
                      onClick={() => onRemoveFund(code)}
                    >
                      ×
                    </button>
                  </div>
                ) : (
                  <>
                    <div className={`stock-price-col num ${isUnavailable ? 'flat' : trend}`}>
                      {displayNav !== null ? formatPrice(displayNav, 4) : '--'}
                    </div>
                    <span
                      className={`pct-pill num ${isUnavailable ? 'flat stale' : trend}`}
                      title={
                        isUnavailable
                          ? '该基金暂不支持盘中实时估值，展示最近官方净值日涨跌幅'
                          : isEstimated
                            ? '盘中重仓估算涨跌幅（仅供参考）'
                            : '官方单位净值日涨跌幅'
                      }
                    >
                      {displayPct !== null ? formatSigned(displayPct, '%') : '--'}
                    </span>
                  </>
                )}
              </div>
            );
          })}
        </div>
      )}

      {contextMenu && (
        <div
          className="context-menu"
          style={{ left: contextMenu.x, top: contextMenu.y }}
          role="menu"
          onClick={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            className="context-menu-item"
            role="menuitem"
            onClick={() => {
              onSelectFund(contextMenu.code);
              setContextMenu(null);
            }}
          >
            查看重仓持仓
          </button>
          <button
            type="button"
            className="context-menu-item"
            role="menuitem"
            onClick={() => {
              onPinFundToTop(contextMenu.code);
              setContextMenu(null);
            }}
          >
            置顶
          </button>
          <button
            type="button"
            className="context-menu-item danger"
            role="menuitem"
            onClick={() => {
              onRemoveFund(contextMenu.code);
              setContextMenu(null);
            }}
          >
            从自选基金移除
          </button>
        </div>
      )}
        </>
      )}
    </section>
  );
}
