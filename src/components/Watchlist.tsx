import { useEffect, useMemo, useRef, useState, type MouseEvent } from 'react';
import { isMobileRuntime } from '../lib/platform';
import type {
  AlertRule,
  IntradaySeries,
  PositionEntry,
  QuoteItem,
  RowMetricMode,
  SortMode,
  StockSymbol,
  WatchlistGroup,
  WatchlistTab,
} from '../types/market';
import {
  formatPrice,
  formatSigned,
  getPriceLimitState,
  getTrendClass,
} from '../lib/format';
import { getVisibleWatchlistSymbols, POSITIONS_GROUP_ID } from '../lib/watchlist';
import { computePositionPnl, formatMoneySigned } from '../lib/portfolio';
import { IntradaySparkline } from './IntradaySparkline';

interface WatchlistProps {
  watchlist: StockSymbol[];
  fundCount: number;
  visibleSymbols?: StockSymbol[];
  groups: WatchlistGroup[];
  positions: Record<StockSymbol, PositionEntry>;
  alerts: AlertRule[];
  notes: Record<StockSymbol, string>;
  badgeSymbol: StockSymbol | null;
  showSparkline: boolean;
  stealthMode: boolean;
  hideNames: boolean;
  maskAmounts: boolean;
  activeGroupId: string;
  sortMode: SortMode;
  metricMode: RowMetricMode;
  quotes: Record<StockSymbol, QuoteItem>;
  intradayMap: Record<StockSymbol, IntradaySeries>;
  onSwitchTab: (tab: WatchlistTab) => void;
  onSelectGroup: (groupId: string) => void;
  onChangeSort: (mode: SortMode) => void;
  onChangeMetricMode: (mode: RowMetricMode) => void;
  onCreateGroup: (name: string) => string | null;
  onRenameGroup: (groupId: string, name: string) => void;
  onDeleteGroup: (groupId: string) => void;
  onMoveGroup: (fromGroupId: string, toGroupId: string) => void;
  onAssignSymbolToGroup: (symbol: StockSymbol, targetGroupId: string) => void;
  onMoveInGroup: (groupId: string, fromSymbol: StockSymbol, toSymbol: StockSymbol) => void;
  onPinToTop: (symbol: StockSymbol) => void;
  onToggleBadgePin: (symbol: StockSymbol) => void;
  onSelect: (symbol: StockSymbol) => void;
  onRemove: (symbol: StockSymbol) => void;
  onMove: (fromSymbol: StockSymbol, toSymbol: StockSymbol) => void;
  onOpenSearch: () => void;
}

const SORT_CYCLE: SortMode[] = ['custom', 'change_desc', 'change_asc', 'amount_desc'];
const SORT_LABELS: Record<SortMode, string> = {
  custom: '自选序',
  change_desc: '涨幅↓',
  change_asc: '跌幅↓',
  amount_desc: '成交额↓',
};

const METRIC_CYCLE: RowMetricMode[] = ['changePct', 'change', 'turnoverRate', 'todayPnl'];
const METRIC_LABELS: Record<RowMetricMode, string> = {
  changePct: '涨跌幅',
  change: '涨跌额',
  turnoverRate: '换手率',
  todayPnl: '日盈亏',
};

export function Watchlist({
  watchlist,
  fundCount,
  visibleSymbols: providedVisibleSymbols,
  groups,
  positions,
  alerts,
  notes,
  badgeSymbol,
  showSparkline,
  stealthMode,
  hideNames,
  maskAmounts,
  activeGroupId,
  sortMode,
  metricMode,
  quotes,
  intradayMap,
  onSwitchTab,
  onSelectGroup,
  onChangeSort,
  onChangeMetricMode,
  onCreateGroup,
  onRenameGroup,
  onDeleteGroup,
  onMoveGroup,
  onAssignSymbolToGroup,
  onMoveInGroup,
  onPinToTop,
  onToggleBadgePin,
  onSelect,
  onRemove,
  onMove,
  onOpenSearch,
}: WatchlistProps) {
  const isMobile = useMemo(() => isMobileRuntime(), []);
  const [editing, setEditing] = useState(false);
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);
  const [dragGroupIndex, setDragGroupIndex] = useState<number | null>(null);
  const [dragOverGroupIndex, setDragOverGroupIndex] = useState<number | null>(null);
  const [creatingGroup, setCreatingGroup] = useState(false);
  const [newGroupName, setNewGroupName] = useState('');
  const [renamingGroupId, setRenamingGroupId] = useState<string | null>(null);
  const [renameText, setRenameText] = useState('');
  const [flashMap, setFlashMap] = useState<Record<StockSymbol, 'up' | 'down'>>({});
  const prevPricesRef = useRef<Record<StockSymbol, number>>({});
  const flashTimersRef = useRef<Record<StockSymbol, ReturnType<typeof setTimeout>>>({});
  const [contextMenu, setContextMenu] = useState<
    | { kind: 'stock'; symbol: StockSymbol; x: number; y: number }
    | { kind: 'group'; group: WatchlistGroup; x: number; y: number }
    | null
  >(null);

  useEffect(() => {
    const timers = flashTimersRef.current;
    return () => {
      for (const t of Object.values(timers)) {
        clearTimeout(t);
      }
    };
  }, []);

  useEffect(() => {
    const prevPrices = prevPricesRef.current;
    const nextFlashes: Record<StockSymbol, 'up' | 'down'> = {};
    let hasFlash = false;

    for (const [sym, q] of Object.entries(quotes)) {
      const prev = prevPrices[sym];
      if (!stealthMode && prev !== undefined && q.price > 0 && prev > 0 && q.price !== prev) {
        nextFlashes[sym] = q.price > prev ? 'up' : 'down';
        hasFlash = true;
      }
      if (q.price > 0) {
        prevPrices[sym] = q.price;
      }
    }

    if (!hasFlash) return;
    setFlashMap((cur) => ({ ...cur, ...nextFlashes }));
    for (const sym of Object.keys(nextFlashes)) {
      const existing = flashTimersRef.current[sym];
      if (existing) clearTimeout(existing);
      flashTimersRef.current[sym] = setTimeout(() => {
        delete flashTimersRef.current[sym];
        setFlashMap((cur) => {
          if (!(sym in cur)) return cur;
          const next = { ...cur };
          delete next[sym];
          return next;
        });
      }, 460);
    }
  }, [quotes, stealthMode]);

  const cycleMetricMode = () => {
    const idx = METRIC_CYCLE.indexOf(metricMode);
    onChangeMetricMode(METRIC_CYCLE[(idx + 1) % METRIC_CYCLE.length]);
  };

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

  const openContextMenu = (e: MouseEvent<HTMLDivElement>, symbol: StockSymbol) => {
    e.preventDefault();
    const menuW = 166;
    const groupSectionH = groups.length > 0 ? 24 + Math.min(groups.length + 1, 7) * 28 : 0;
    const menuH = Math.min(360, 134 + groupSectionH);
    const x = Math.min(e.clientX, Math.max(8, window.innerWidth - menuW - 8));
    const y = Math.min(e.clientY, Math.max(8, window.innerHeight - menuH - 8));
    setContextMenu({ kind: 'stock', symbol, x, y });
  };

  const openGroupContextMenu = (e: MouseEvent<HTMLButtonElement>, group: WatchlistGroup) => {
    e.preventDefault();
    const menuW = 156;
    const menuH = 74;
    const x = Math.min(e.clientX, Math.max(8, window.innerWidth - menuW - 8));
    const y = Math.min(e.clientY, Math.max(8, window.innerHeight - menuH - 8));
    setContextMenu({ kind: 'group', group, x, y });
  };

  const visibleSymbols = useMemo(
    () =>
      providedVisibleSymbols ??
      getVisibleWatchlistSymbols(watchlist, groups, activeGroupId, quotes, sortMode, positions),
    [providedVisibleSymbols, watchlist, groups, activeGroupId, quotes, sortMode, positions]
  );

  const hasPositions = Object.keys(positions).length > 0;
  const isPositionsGroup = activeGroupId === POSITIONS_GROUP_ID;

  const activeAlertSymbols = useMemo(() => {
    const set = new Set<StockSymbol>();
    for (const r of alerts) {
      if (r.enabled) set.add(r.symbol);
    }
    return set;
  }, [alerts]);

  const activeGroup = groups.find((g) => g.id === activeGroupId) ?? null;
  const canDragReorder = sortMode === 'custom' && !isPositionsGroup;
  const canMoveButtons = editing && activeGroupId === 'all' && sortMode === 'custom';

  const cycleSort = () => {
    const idx = SORT_CYCLE.indexOf(sortMode);
    onChangeSort(SORT_CYCLE[(idx + 1) % SORT_CYCLE.length]);
  };

  const submitNewGroup = () => {
    const createdId = onCreateGroup(newGroupName);
    setNewGroupName('');
    setCreatingGroup(false);
    if (createdId) {
      onSelectGroup(createdId);
    }
  };

  const submitRename = () => {
    if (renamingGroupId && renameText.trim()) {
      onRenameGroup(renamingGroupId, renameText);
    }
    setRenamingGroupId(null);
    setRenameText('');
  };

  return (
    <section className="card watchlist-card" aria-label="自选股列表">
      <div className="section-header">
        <div className="card-tab-group" role="tablist" aria-label="自选视图切换">
          <button
            type="button"
            role="tab"
            aria-selected="true"
            className="card-tab-btn"
            onClick={() => onSwitchTab('stocks')}
          >
            {isPositionsGroup ? '持仓股' : activeGroup ? activeGroup.name : '自选股'}
            <span className="card-tab-count num">({visibleSymbols.length})</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected="false"
            className="card-tab-btn"
            onClick={() => onSwitchTab('funds')}
          >
            基金
            <span className="card-tab-count num">({fundCount})</span>
          </button>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <button
            type="button"
            className="sort-chip"
            title="搜索添加自选股票"
            onClick={onOpenSearch}
          >
            + 股票
          </button>
          <button
            type="button"
            className={`sort-chip ${sortMode !== 'custom' ? 'active' : ''}`}
            title="切换排序方式"
            onClick={cycleSort}
          >
            {SORT_LABELS[sortMode]}
          </button>
          {watchlist.length > 0 && (
            <button
              type="button"
              className="text-btn"
              onClick={() => setEditing((v) => !v)}
            >
              {editing ? '完成' : '管理'}
            </button>
          )}
        </div>
      </div>

      {/* Group Filter Bar */}
      <div className="group-bar">
        <button
          type="button"
          className={`group-pill ${activeGroupId === 'all' ? 'active' : ''}`}
          onClick={() => onSelectGroup('all')}
        >
          全部
        </button>
        {hasPositions && (
          <button
            type="button"
            className={`group-pill ${isPositionsGroup ? 'active' : ''}`}
            onClick={() => onSelectGroup(POSITIONS_GROUP_ID)}
          >
            持仓
          </button>
        )}
        {groups.map((g, gIdx) => {
          const canDragGroup = groups.length > 1;
          const groupDropClass =
            dragGroupIndex !== null && dragOverGroupIndex === gIdx && dragGroupIndex !== gIdx
              ? dragGroupIndex < gIdx
                ? 'drop-right'
                : 'drop-left'
              : '';
          return (
            <button
              key={g.id}
              type="button"
              draggable={canDragGroup}
              className={`group-pill ${activeGroupId === g.id ? 'active' : ''} ${dragGroupIndex === gIdx ? 'dragging' : ''} ${groupDropClass}`}
              title={canDragGroup ? '拖动排序，右键可重命名或删除分组' : '右键可重命名或删除分组'}
              onDragStart={(e) => {
                if (!canDragGroup) return;
                setDragGroupIndex(gIdx);
                setDragOverGroupIndex(gIdx);
                e.dataTransfer.effectAllowed = 'move';
                e.dataTransfer.setData('text/plain', g.id);
              }}
              onDragOver={(e) => {
                if (!canDragGroup || dragGroupIndex === null) return;
                e.preventDefault();
                e.dataTransfer.dropEffect = 'move';
                if (dragOverGroupIndex !== gIdx) {
                  setDragOverGroupIndex(gIdx);
                }
              }}
              onDrop={(e) => {
                if (!canDragGroup || dragGroupIndex === null) return;
                e.preventDefault();
                if (dragGroupIndex !== gIdx && groups[dragGroupIndex]) {
                  onMoveGroup(groups[dragGroupIndex].id, g.id);
                }
                setDragGroupIndex(null);
                setDragOverGroupIndex(null);
              }}
              onDragEnd={() => {
                setDragGroupIndex(null);
                setDragOverGroupIndex(null);
              }}
              onClick={() => onSelectGroup(g.id)}
              onContextMenu={(e) => openGroupContextMenu(e, g)}
            >
              {g.name}
            </button>
          );
        })}

        {creatingGroup ? (
          <form
            className="group-inline-form"
            onSubmit={(e) => {
              e.preventDefault();
              submitNewGroup();
            }}
          >
            <input
              type="text"
              className="group-inline-input"
              value={newGroupName}
              onChange={(e) => setNewGroupName(e.target.value)}
              placeholder="分组名"
              maxLength={12}
              autoFocus
            />
            <button type="submit" className="mini-btn" title="确定">
              ✓
            </button>
            <button
              type="button"
              className="mini-btn"
              title="取消"
              onClick={() => {
                setCreatingGroup(false);
                setNewGroupName('');
              }}
            >
              ×
            </button>
          </form>
        ) : (
          <button
            type="button"
            className="group-pill add"
            title="新建分组"
            onClick={() => setCreatingGroup(true)}
          >
            + 分组
          </button>
        )}
      </div>

      {/* Active group rename / delete bar when editing or renaming via context menu */}
      {activeGroup && (editing || renamingGroupId === activeGroup.id) && (
        <div className="group-manage-bar">
          {renamingGroupId === activeGroup.id ? (
            <form
              className="group-inline-form"
              style={{ flex: 1 }}
              onSubmit={(e) => {
                e.preventDefault();
                submitRename();
              }}
            >
              <input
                type="text"
                className="group-inline-input"
                style={{ flex: 1 }}
                value={renameText}
                onChange={(e) => setRenameText(e.target.value)}
                maxLength={12}
                autoFocus
              />
              <button type="submit" className="text-btn">
                保存
              </button>
              <button
                type="button"
                className="text-btn"
                style={{ color: 'var(--muted)' }}
                onClick={() => setRenamingGroupId(null)}
              >
                取消
              </button>
            </form>
          ) : (
            <>
              <span className="stock-code">分组「{activeGroup.name}」</span>
              <div style={{ display: 'flex', gap: 8 }}>
                <button
                  type="button"
                  className="text-btn"
                  style={{ fontSize: 11 }}
                  onClick={() => {
                    setRenamingGroupId(activeGroup.id);
                    setRenameText(activeGroup.name);
                  }}
                >
                  重命名
                </button>
                <button
                  type="button"
                  className="text-btn"
                  style={{ fontSize: 11, color: 'var(--up)' }}
                  onClick={() => {
                    onDeleteGroup(activeGroup.id);
                    onSelectGroup('all');
                  }}
                >
                  删除分组
                </button>
              </div>
            </>
          )}
        </div>
      )}

      {visibleSymbols.length === 0 ? (
        <div className="watchlist-body">
          <div className="watchlist-empty">
            {isPositionsGroup
              ? '暂无持仓标的'
              : activeGroup
                ? `分组「${activeGroup.name}」暂无标的`
                : watchlist.length > 0
                  ? '股票已全部分组'
                  : '还没有自选股'}
            <div style={{ marginTop: 8 }}>
              <button type="button" className="text-btn" onClick={onOpenSearch}>
                + 搜索添加股票
              </button>
            </div>
          </div>
        </div>
      ) : (
        <div className="watchlist-body">
          {visibleSymbols.map((symbol, index) => {
            const q = quotes[symbol];
            const trend = q ? getTrendClass(q.changePct) : 'flat';
            const decimals = q?.priceDecimals ?? 2;
            const limitState = getPriceLimitState(q);
            const pos = positions[symbol];
            const pnl = pos && q ? computePositionPnl(pos, q) : null;
            const isPinned = badgeSymbol === symbol;
            const hasAlert = activeAlertSymbols.has(symbol);
            const noteText = notes[symbol.toLowerCase()];
            const flashDir = flashMap[symbol];

            let pillText = '--';
            let pillTrend: 'up' | 'down' | 'flat' = trend;
            if (q) {
              if (metricMode === 'changePct') {
                pillText = formatSigned(q.changePct, '%');
                pillTrend = trend;
              } else if (metricMode === 'change') {
                pillText = formatSigned(q.change, '', decimals);
                pillTrend = getTrendClass(q.change);
              } else if (metricMode === 'turnoverRate') {
                pillText =
                  q.turnoverRate !== null && q.turnoverRate !== undefined
                    ? `换${q.turnoverRate.toFixed(1)}%`
                    : '--';
                pillTrend = 'flat';
              } else if (metricMode === 'todayPnl') {
                pillText = pnl ? formatMoneySigned(pnl.todayPnl, maskAmounts) : '--';
                pillTrend = pnl ? getTrendClass(pnl.todayPnl) : 'flat';
              }
            }

            const dropClass =
              dragIndex !== null && dragOverIndex === index && dragIndex !== index
                ? dragIndex < index
                  ? 'drop-below'
                  : 'drop-above'
                : '';

            return (
              <div
                key={symbol}
                className={`stock-row ${dragIndex === index ? 'dragging' : ''} ${dropClass}`}
                draggable={canDragReorder}
                onDragStart={(e) => {
                  if (!canDragReorder) return;
                  setDragIndex(index);
                  setDragOverIndex(index);
                  e.dataTransfer.effectAllowed = 'move';
                  e.dataTransfer.setData('text/plain', symbol);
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
                    if (activeGroup) {
                      onMoveInGroup(activeGroup.id, visibleSymbols[dragIndex], symbol);
                    } else {
                      onMove(visibleSymbols[dragIndex], symbol);
                    }
                  }
                  setDragIndex(null);
                  setDragOverIndex(null);
                }}
                onDragEnd={() => {
                  setDragIndex(null);
                  setDragOverIndex(null);
                }}
                onClick={() => {
                  if (!editing) onSelect(symbol);
                }}
                onContextMenu={(e) => openContextMenu(e, symbol)}
              >
                <div className="stock-info">
                  <div className="stock-name-row">
                    <span className="stock-name">
                      {hideNames ? symbol.slice(2) : q?.name || symbol}
                    </span>
                    {limitState === 'limit_up' && (
                      <span className="limit-badge up">涨停</span>
                    )}
                    {limitState === 'limit_down' && (
                      <span className="limit-badge down">跌停</span>
                    )}
                    {isPinned && (
                      <span className="meta-dot-tag" title="已钉选到扩展图标">
                        钉
                      </span>
                    )}
                    {hasAlert && (
                      <span className="meta-dot-tag" title="已设预警">
                        警
                      </span>
                    )}
                    {noteText && (
                      <span className="meta-dot-tag note" title={noteText}>
                        记
                      </span>
                    )}
                  </div>
                  <div className="stock-sub-row num">
                    <span className="stock-code">{symbol.toUpperCase()}</span>
                    {pnl && (
                      <span className={`pos-chip ${getTrendClass(pnl.totalPnl)}`}>
                        持 {formatMoneySigned(pnl.totalPnl, maskAmounts)} (
                        {formatSigned(pnl.totalPnlPct, '%')})
                      </span>
                    )}
                  </div>
                  {editing && groups.length > 0 && (() => {
                    const symLower = symbol.toLowerCase();
                    const currentGroupId =
                      groups.find((g) => g.symbols.includes(symLower))?.id ?? 'all';
                    return (
                      <div className="row-group-chips" onClick={(e) => e.stopPropagation()}>
                        <button
                          type="button"
                          className={`row-group-chip ${currentGroupId === 'all' ? 'active' : ''}`}
                          onClick={() => onAssignSymbolToGroup(symbol, 'all')}
                        >
                          {currentGroupId === 'all' ? '✓ ' : ''}
                          全部
                        </button>
                        {groups.map((g) => {
                          const inGrp = currentGroupId === g.id;
                          return (
                            <button
                              key={g.id}
                              type="button"
                              className={`row-group-chip ${inGrp ? 'active' : ''}`}
                              onClick={() => onAssignSymbolToGroup(symbol, g.id)}
                            >
                              {inGrp ? '✓ ' : ''}
                              {g.name}
                            </button>
                          );
                        })}
                      </div>
                    );
                  })()}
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
                          onClick={() => onMove(symbol, visibleSymbols[index - 1])}
                        >
                          ↑
                        </button>
                        <button
                          type="button"
                          className="mini-btn"
                          title="下移"
                          disabled={index === visibleSymbols.length - 1}
                          onClick={() => onMove(symbol, visibleSymbols[index + 1])}
                        >
                          ↓
                        </button>
                      </>
                    )}
                    {activeGroup && (
                      <button
                        type="button"
                        className="mini-btn"
                        title="移回「全部」"
                        onClick={() => onAssignSymbolToGroup(symbol, 'all')}
                      >
                        −
                      </button>
                    )}
                    <button
                      type="button"
                      className="mini-btn danger"
                      title="从自选删除"
                      onClick={() => onRemove(symbol)}
                    >
                      ×
                    </button>
                  </div>
                ) : (
                  <>
                    {showSparkline && (
                      <IntradaySparkline
                        series={intradayMap[symbol.toLowerCase()]}
                        quote={q}
                      />
                    )}
                    <div
                      className={`stock-price-col num ${trend} ${flashDir ? `flash-${flashDir}` : ''}`}
                      title={q?.quoteTimeText && q.quoteTimeText !== '--' ? `行情时间：${q.quoteTimeText}` : undefined}
                    >
                      {q ? formatPrice(q.price, decimals) : '--'}
                    </div>
                    <button
                      type="button"
                      className={`pct-pill num ${pillTrend}`}
                      title={`当前：${METRIC_LABELS[metricMode]}（点击切换：涨跌幅 / 涨跌额 / 换手率 / 日盈亏）`}
                      onClick={(e) => {
                        e.stopPropagation();
                        cycleMetricMode();
                      }}
                    >
                      {pillText}
                    </button>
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
          {contextMenu.kind === 'group' ? (
            <>
              <button
                type="button"
                className="context-menu-item"
                role="menuitem"
                onClick={() => {
                  onSelectGroup(contextMenu.group.id);
                  setRenamingGroupId(contextMenu.group.id);
                  setRenameText(contextMenu.group.name);
                  setContextMenu(null);
                }}
              >
                重命名「{contextMenu.group.name}」
              </button>
              <button
                type="button"
                className="context-menu-item danger"
                role="menuitem"
                onClick={() => {
                  onDeleteGroup(contextMenu.group.id);
                  if (activeGroupId === contextMenu.group.id) {
                    onSelectGroup('all');
                  }
                  setContextMenu(null);
                }}
              >
                删除分组「{contextMenu.group.name}」
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                className="context-menu-item"
                role="menuitem"
                onClick={() => {
                  onSelect(contextMenu.symbol);
                  setContextMenu(null);
                }}
              >
                查看分时 / K线
              </button>
              <button
                type="button"
                className="context-menu-item"
                role="menuitem"
                onClick={() => {
                  onPinToTop(contextMenu.symbol);
                  setContextMenu(null);
                }}
              >
                置顶
              </button>
              {!isMobile && (
              <button
                type="button"
                className="context-menu-item"
                role="menuitem"
                onClick={() => {
                  onToggleBadgePin(contextMenu.symbol);
                  setContextMenu(null);
                }}
              >
                {badgeSymbol === contextMenu.symbol.toLowerCase()
                  ? '取消钉选扩展图标'
                  : '钉选到扩展图标'}
              </button>
              )}
              {groups.length > 0 && (() => {
                const symLower = contextMenu.symbol.toLowerCase();
                const currentGroupId =
                  groups.find((g) => g.symbols.includes(symLower))?.id ?? 'all';
                return (
                  <>
                    <div className="context-menu-divider" />
                    <div className="context-menu-label">移动到分组</div>
                    <button
                      type="button"
                      className={`context-menu-item group-toggle ${currentGroupId === 'all' ? 'active' : ''}`}
                      role="menuitemradio"
                      aria-checked={currentGroupId === 'all'}
                      onClick={() => {
                        onAssignSymbolToGroup(contextMenu.symbol, 'all');
                        setContextMenu(null);
                      }}
                    >
                      <span>全部</span>
                      <span className="context-menu-check">
                        {currentGroupId === 'all' ? '✓' : ''}
                      </span>
                    </button>
                    {groups.map((g) => {
                      const inGroup = currentGroupId === g.id;
                      return (
                        <button
                          key={g.id}
                          type="button"
                          className={`context-menu-item group-toggle ${inGroup ? 'active' : ''}`}
                          role="menuitemradio"
                          aria-checked={inGroup}
                          onClick={() => {
                            onAssignSymbolToGroup(contextMenu.symbol, g.id);
                            setContextMenu(null);
                          }}
                        >
                          <span>{g.name}</span>
                          <span className="context-menu-check">{inGroup ? '✓' : ''}</span>
                        </button>
                      );
                    })}
                    <div className="context-menu-divider" />
                  </>
                );
              })()}
              <button
                type="button"
                className="context-menu-item danger"
                role="menuitem"
                onClick={() => {
                  onRemove(contextMenu.symbol);
                  setContextMenu(null);
                }}
              >
                从自选移除
              </button>
            </>
          )}
        </div>
      )}
    </section>
  );
}
