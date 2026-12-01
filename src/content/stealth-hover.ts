import {
  DEFAULT_SETTINGS,
  DEFAULT_WATCHLIST,
  type AppSettings,
  type PositionEntry,
  type QuoteCacheSnapshot,
  type StockSymbol,
  type WatchlistGroup,
} from '../types/market';
import { getMarketStatus } from '../lib/marketHours';
import { normalizeSettings, STORAGE_KEYS } from '../lib/storage';
import { getVisibleWatchlistSymbols } from '../lib/watchlist';
import {
  buildHoverWatchlistRows,
  clampBallPosition,
  HOVER_BALL_POS_KEY,
  HOVER_BALL_SIZE,
  resolveBallCoords,
  resolvePopoverPlacement,
  toBallPositionRatio,
  type HoverBallPosition,
} from '../lib/stealthHover';
import { isAndroidUserAgent } from '../lib/platform';

const HOST_ID = 'tapedock-stealth-ball-host';
const STALE_HOVER_SYNC_MS = 15_000;
const LEAVE_HIDE_DELAY_MS = 60;
const DRAG_THRESHOLD_PX = 4;

interface ContentState {
  settings: AppSettings;
  watchlist: StockSymbol[];
  groups: WatchlistGroup[];
  positions: Record<StockSymbol, PositionEntry>;
  quoteCache: QuoteCacheSnapshot | null;
  ballPos: HoverBallPosition | null;
}

const SHADOW_STYLES = `
:host {
  all: initial;
  position: fixed;
  inset: 0;
  width: 0;
  height: 0;
  pointer-events: none;
  z-index: 2147483647;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif;
}

.td-anchor {
  position: fixed;
  left: 0;
  top: 0;
  width: ${HOVER_BALL_SIZE}px;
  height: ${HOVER_BALL_SIZE}px;
  pointer-events: auto;
  user-select: none;
  -webkit-user-select: none;
  touch-action: none;
}

.td-ball {
  width: ${HOVER_BALL_SIZE}px;
  height: ${HOVER_BALL_SIZE}px;
  border-radius: 999px;
  box-sizing: border-box;
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: grab;
  background: linear-gradient(135deg, #3b82f6 0%, #2563eb 100%);
  border: 1.5px solid rgba(255, 255, 255, 0.92);
  box-shadow: 0 4px 14px rgba(37, 99, 235, 0.45), 0 1px 3px rgba(15, 23, 42, 0.2);
  opacity: 0.92;
  transition: opacity 120ms ease, transform 120ms ease, box-shadow 120ms ease;
}

.td-anchor.is-open .td-ball,
.td-ball:hover {
  opacity: 1;
  transform: scale(1.06);
  box-shadow: 0 6px 18px rgba(37, 99, 235, 0.58), 0 2px 6px rgba(15, 23, 42, 0.24);
}

.td-anchor.is-dragging .td-ball {
  cursor: grabbing;
  opacity: 0.96;
  transform: scale(0.96);
}

.td-dot {
  width: 10px;
  height: 10px;
  border-radius: 999px;
  background: #ffffff;
  box-shadow: 0 0 0 3px rgba(255, 255, 255, 0.28);
}

.td-popover-wrap {
  position: absolute;
  display: none;
  pointer-events: auto;
  /* Transparent hover bridge so moving between ball and card never drops hover */
  padding: 8px;
  box-sizing: border-box;
}

.td-anchor.is-open:not(.is-dragging) .td-popover-wrap {
  display: block;
}

.td-popover-wrap.h-left {
  right: 100%;
  left: auto;
  padding-right: 6px;
  padding-left: 0;
}

.td-popover-wrap.h-right {
  left: 100%;
  right: auto;
  padding-left: 6px;
  padding-right: 0;
}

.td-popover-wrap.v-up {
  bottom: -8px;
  top: auto;
}

.td-popover-wrap.v-down {
  top: -8px;
  bottom: auto;
}

.td-card {
  width: 222px;
  max-height: 340px;
  overflow-y: auto;
  overscroll-behavior: contain;
  border-radius: 10px;
  padding: 6px 0;
  box-sizing: border-box;
  background: rgba(255, 255, 255, 0.95);
  color: #1e293b;
  border: 1px solid rgba(15, 23, 42, 0.1);
  box-shadow: 0 8px 24px rgba(15, 23, 42, 0.14);
  backdrop-filter: blur(12px);
  -webkit-backdrop-filter: blur(12px);
  scrollbar-width: thin;
}

.td-row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 62px 58px;
  align-items: center;
  gap: 8px;
  padding: 4px 10px;
  font-size: 12px;
  line-height: 1.45;
}

.td-row:hover {
  background: rgba(15, 23, 42, 0.04);
}

.td-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-weight: 500;
  color: #1e293b;
}

.td-price {
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-variant-numeric: tabular-nums;
  font-size: 12px;
  text-align: right;
  color: #334155;
}

.td-pct {
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-variant-numeric: tabular-nums;
  font-weight: 600;
  text-align: right;
  color: #64748b;
}

.td-card[data-scheme="cn"] .td-pct.up { color: #c83e3e; }
.td-card[data-scheme="cn"] .td-pct.down { color: #2b8a57; }
.td-card[data-scheme="intl"] .td-pct.up { color: #2b8a57; }
.td-card[data-scheme="intl"] .td-pct.down { color: #c83e3e; }

.td-card[data-low-contrast="1"] .td-name { color: #64748b; font-weight: 400; }
.td-card[data-low-contrast="1"] .td-price { color: #94a3b8; }
.td-card[data-low-contrast="1"] .td-pct,
.td-card[data-low-contrast="1"] .td-pct.up,
.td-card[data-low-contrast="1"] .td-pct.down {
  color: #64748b;
  font-weight: 500;
}

.td-empty {
  padding: 10px 12px;
  font-size: 12px;
  color: #94a3b8;
  text-align: center;
}

@media (prefers-color-scheme: dark) {
  .td-ball {
    background: linear-gradient(135deg, #60a5fa 0%, #3b82f6 100%);
    border-color: rgba(255, 255, 255, 0.92);
    box-shadow: 0 4px 16px rgba(59, 130, 246, 0.55), 0 1px 4px rgba(0, 0, 0, 0.4);
  }
  .td-dot {
    background: #ffffff;
    box-shadow: 0 0 0 3px rgba(255, 255, 255, 0.32);
  }
  .td-card {
    background: rgba(24, 30, 41, 0.95);
    color: #e2e8f0;
    border-color: rgba(148, 163, 184, 0.16);
    box-shadow: 0 10px 28px rgba(0, 0, 0, 0.45);
  }
  .td-row:hover {
    background: rgba(255, 255, 255, 0.05);
  }
  .td-name { color: #e2e8f0; }
  .td-price { color: #cbd5e1; }
  .td-pct { color: #94a3b8; }
  .td-card[data-scheme="cn"] .td-pct.up { color: #e06c6c; }
  .td-card[data-scheme="cn"] .td-pct.down { color: #4fb87d; }
  .td-card[data-scheme="intl"] .td-pct.up { color: #4fb87d; }
  .td-card[data-scheme="intl"] .td-pct.down { color: #e06c6c; }
  .td-card[data-low-contrast="1"] .td-name { color: #94a3b8; }
  .td-card[data-low-contrast="1"] .td-price { color: #64748b; }
  .td-card[data-low-contrast="1"] .td-pct,
  .td-card[data-low-contrast="1"] .td-pct.up,
  .td-card[data-low-contrast="1"] .td-pct.down {
    color: #94a3b8;
  }
}
`;

function initStealthFloatingBall() {
  if (typeof chrome === 'undefined' || !chrome.storage?.local) return;
  // Hover-driven floating ball is unusable on touch phones (Android Edge); deferred per mobile spec
  if (isAndroidUserAgent()) return;

  // Clean up any stale instance from a prior extension reload
  document.getElementById(HOST_ID)?.remove();

  const state: ContentState = {
    settings: { ...DEFAULT_SETTINGS },
    watchlist: [...DEFAULT_WATCHLIST],
    groups: [],
    positions: {},
    quoteCache: null,
    ballPos: null,
  };

  let hostEl: HTMLDivElement | null = null;
  let anchorEl: HTMLDivElement | null = null;
  let popoverWrapEl: HTMLDivElement | null = null;
  let cardEl: HTMLDivElement | null = null;

  let currentCoords = resolveBallCoords(null, window.innerWidth, window.innerHeight);
  let isOpen = false;
  let isDragging = false;
  let pointerDown = false;
  let dragStartX = 0;
  let dragStartY = 0;
  let dragOriginLeft = 0;
  let dragOriginTop = 0;
  let hideTimer: number | null = null;

  const isEnabled = () => state.settings.hoverWatchlistInStealth;

  const clearHideTimer = () => {
    if (hideTimer !== null) {
      window.clearTimeout(hideTimer);
      hideTimer = null;
    }
  };

  const applyAnchorPosition = (left: number, top: number) => {
    currentCoords = clampBallPosition(left, top, window.innerWidth, window.innerHeight);
    if (!anchorEl || !popoverWrapEl) return;
    anchorEl.style.left = `${currentCoords.left}px`;
    anchorEl.style.top = `${currentCoords.top}px`;

    const placement = resolvePopoverPlacement(
      currentCoords.left,
      currentCoords.top,
      window.innerWidth,
      window.innerHeight
    );
    popoverWrapEl.classList.toggle('h-left', placement.horizontal === 'left');
    popoverWrapEl.classList.toggle('h-right', placement.horizontal === 'right');
    popoverWrapEl.classList.toggle('v-up', placement.vertical === 'up');
    popoverWrapEl.classList.toggle('v-down', placement.vertical === 'down');
  };

  const requestFreshQuotesIfStale = (symbols: StockSymbol[]) => {
    const cachedQuotes = state.quoteCache?.quotes;
    const hasMissingSymbol =
      !cachedQuotes || symbols.some((sym) => !(cachedQuotes[sym] ?? cachedQuotes[sym.toLowerCase()]));
    const isTrading = getMarketStatus() === 'trading';
    if (!isTrading && !hasMissingSymbol) return;
    const fetchedAt = state.quoteCache?.fetchedAt ?? 0;
    if (!hasMissingSymbol && Date.now() - fetchedAt < STALE_HOVER_SYNC_MS) return;
    try {
      chrome.runtime.sendMessage({ type: 'TAPEDOCK_SYNC_QUOTES' }, () => {
        // Read lastError to avoid unchecked runtime.lastError warnings
        void chrome.runtime?.lastError;
      });
    } catch {
      // Ignore invalidated extension context after reload
    }
  };

  const getDisplaySymbols = (): StockSymbol[] => {
    const quotes = state.quoteCache?.quotes ?? {};
    const visible = getVisibleWatchlistSymbols(
      state.watchlist,
      state.groups,
      state.settings.activeGroupId,
      quotes,
      state.settings.sortMode,
      state.positions
    );
    return visible.length > 0 ? visible : state.watchlist;
  };

  const setOpen = (next: boolean) => {
    clearHideTimer();
    isOpen = next;
    if (!anchorEl) return;
    anchorEl.classList.toggle('is-open', next && !isDragging);
    if (next && !isDragging) {
      const symbols = getDisplaySymbols();
      renderRows(symbols);
      requestFreshQuotesIfStale(symbols);
    }
  };

  const scheduleHide = () => {
    clearHideTimer();
    hideTimer = window.setTimeout(() => {
      hideTimer = null;
      setOpen(false);
    }, LEAVE_HIDE_DELAY_MS);
  };

  const renderRows = (providedSymbols?: StockSymbol[]) => {
    if (!cardEl) return;
    cardEl.dataset.scheme = state.settings.colorScheme;
    cardEl.dataset.lowContrast =
      state.settings.stealthMode && state.settings.lowContrastStealth ? '1' : '0';

    const quotes = state.quoteCache?.quotes ?? {};
    const symbols = providedSymbols ?? getDisplaySymbols();
    const rows = buildHoverWatchlistRows(symbols, quotes);

    cardEl.textContent = '';
    if (rows.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'td-empty';
      empty.textContent = '暂无自选股';
      cardEl.appendChild(empty);
      return;
    }

    const frag = document.createDocumentFragment();
    for (const row of rows) {
      const el = document.createElement('div');
      el.className = 'td-row';

      const nameEl = document.createElement('span');
      nameEl.className = 'td-name';
      nameEl.textContent = row.name;

      const priceEl = document.createElement('span');
      priceEl.className = 'td-price';
      priceEl.textContent = row.priceText;

      const pctEl = document.createElement('span');
      pctEl.className = `td-pct ${row.trend}`;
      pctEl.textContent = row.pctText;

      el.append(nameEl, priceEl, pctEl);
      frag.appendChild(el);
    }
    cardEl.appendChild(frag);
  };

  const mount = () => {
    if (hostEl) return;
    const rootTarget = document.documentElement || document.body;
    if (!rootTarget) return;

    hostEl = document.createElement('div');
    hostEl.id = HOST_ID;
    const shadow = hostEl.attachShadow({ mode: 'closed' });

    const styleEl = document.createElement('style');
    styleEl.textContent = SHADOW_STYLES;

    anchorEl = document.createElement('div');
    anchorEl.className = 'td-anchor';

    const ballEl = document.createElement('div');
    ballEl.className = 'td-ball';
    ballEl.setAttribute('aria-label', '快捷列表');
    const dotEl = document.createElement('span');
    dotEl.className = 'td-dot';
    ballEl.appendChild(dotEl);

    popoverWrapEl = document.createElement('div');
    popoverWrapEl.className = 'td-popover-wrap';
    cardEl = document.createElement('div');
    cardEl.className = 'td-card';
    popoverWrapEl.appendChild(cardEl);

    anchorEl.append(ballEl, popoverWrapEl);
    shadow.append(styleEl, anchorEl);
    rootTarget.appendChild(hostEl);

    // 0ms open on hover, seamless bridge onto card, quick hide on leave
    anchorEl.addEventListener('mouseenter', () => {
      if (isDragging) return;
      setOpen(true);
    });
    anchorEl.addEventListener('mouseleave', () => {
      if (isDragging) return;
      scheduleHide();
    });

    // Smooth pointer drag on the ball
    ballEl.addEventListener('pointerdown', (e: PointerEvent) => {
      if (e.button !== 0) return;
      pointerDown = true;
      isDragging = false;
      dragStartX = e.clientX;
      dragStartY = e.clientY;
      dragOriginLeft = currentCoords.left;
      dragOriginTop = currentCoords.top;
      try {
        ballEl.setPointerCapture(e.pointerId);
      } catch {
        // ignore pointer capture failure
      }
    });

    ballEl.addEventListener('pointermove', (e: PointerEvent) => {
      if (!pointerDown) return;
      const dx = e.clientX - dragStartX;
      const dy = e.clientY - dragStartY;
      if (!isDragging && Math.hypot(dx, dy) >= DRAG_THRESHOLD_PX) {
        isDragging = true;
        setOpen(false);
        anchorEl?.classList.add('is-dragging');
      }
      if (isDragging) {
        applyAnchorPosition(dragOriginLeft + dx, dragOriginTop + dy);
      }
    });

    const finishDrag = (e: PointerEvent) => {
      if (!pointerDown) return;
      pointerDown = false;
      try {
        if (ballEl.hasPointerCapture(e.pointerId)) {
          ballEl.releasePointerCapture(e.pointerId);
        }
      } catch {
        // ignore
      }
      if (isDragging) {
        isDragging = false;
        anchorEl?.classList.remove('is-dragging');
        const nextRatio = toBallPositionRatio(
          currentCoords.left,
          currentCoords.top,
          window.innerWidth,
          window.innerHeight
        );
        state.ballPos = nextRatio;
        try {
          void chrome.storage.local.set({ [HOVER_BALL_POS_KEY]: nextRatio });
        } catch {
          // ignore
        }
      }
    };

    ballEl.addEventListener('pointerup', finishDrag);
    ballEl.addEventListener('pointercancel', finishDrag);

    const coords = resolveBallCoords(state.ballPos, window.innerWidth, window.innerHeight);
    applyAnchorPosition(coords.left, coords.top);
    renderRows();
  };

  const unmount = () => {
    clearHideTimer();
    isOpen = false;
    isDragging = false;
    pointerDown = false;
    hostEl?.remove();
    hostEl = null;
    anchorEl = null;
    popoverWrapEl = null;
    cardEl = null;
  };

  const syncMountAndRender = () => {
    if (!isEnabled()) {
      unmount();
      return;
    }
    if (!hostEl) {
      mount();
    } else if (isOpen) {
      renderRows();
    }
  };

  window.addEventListener('resize', () => {
    if (!hostEl || !hostEl.isConnected || isDragging) return;
    const coords = resolveBallCoords(state.ballPos, window.innerWidth, window.innerHeight);
    applyAnchorPosition(coords.left, coords.top);
  });

  window.addEventListener('blur', () => {
    if (hostEl?.isConnected && isOpen) setOpen(false);
  });

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden' && hostEl?.isConnected && isOpen) {
      setOpen(false);
    }
  });

  const keysToLoad = [
    STORAGE_KEYS.settings,
    STORAGE_KEYS.watchlist,
    STORAGE_KEYS.groups,
    STORAGE_KEYS.positions,
    STORAGE_KEYS.quoteCache,
    HOVER_BALL_POS_KEY,
  ];

  void chrome.storage.local
    .get(keysToLoad)
    .then((res) => {
      state.settings = normalizeSettings(
        res[STORAGE_KEYS.settings] as Partial<AppSettings> | undefined
      );
      if (Array.isArray(res[STORAGE_KEYS.watchlist])) {
        state.watchlist = res[STORAGE_KEYS.watchlist] as StockSymbol[];
      }
      if (Array.isArray(res[STORAGE_KEYS.groups])) {
        state.groups = res[STORAGE_KEYS.groups] as WatchlistGroup[];
      }
      if (res[STORAGE_KEYS.positions] && typeof res[STORAGE_KEYS.positions] === 'object') {
        state.positions = res[STORAGE_KEYS.positions] as Record<StockSymbol, PositionEntry>;
      }
      const cache = res[STORAGE_KEYS.quoteCache] as QuoteCacheSnapshot | undefined;
      if (cache && cache.quotes && typeof cache.fetchedAt === 'number') {
        state.quoteCache = cache;
      }
      const savedPos = res[HOVER_BALL_POS_KEY] as HoverBallPosition | undefined;
      if (savedPos && typeof savedPos.xRatio === 'number' && typeof savedPos.yRatio === 'number') {
        state.ballPos = savedPos;
      }
      syncMountAndRender();
    })
    .catch(() => {
      // Ignore storage read failure if extension context was invalidated
    });

  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName !== 'local') return;
    let shouldSync = false;
    let positionChanged = false;

    if (STORAGE_KEYS.settings in changes) {
      state.settings = normalizeSettings(
        changes[STORAGE_KEYS.settings]?.newValue as Partial<AppSettings> | undefined
      );
      shouldSync = true;
    }
    if (STORAGE_KEYS.watchlist in changes && Array.isArray(changes[STORAGE_KEYS.watchlist]?.newValue)) {
      state.watchlist = changes[STORAGE_KEYS.watchlist].newValue as StockSymbol[];
      shouldSync = true;
    }
    if (STORAGE_KEYS.groups in changes && Array.isArray(changes[STORAGE_KEYS.groups]?.newValue)) {
      state.groups = changes[STORAGE_KEYS.groups].newValue as WatchlistGroup[];
      shouldSync = true;
    }
    if (
      STORAGE_KEYS.positions in changes &&
      changes[STORAGE_KEYS.positions]?.newValue &&
      typeof changes[STORAGE_KEYS.positions].newValue === 'object'
    ) {
      state.positions = changes[STORAGE_KEYS.positions].newValue as Record<
        StockSymbol,
        PositionEntry
      >;
      shouldSync = true;
    }
    if (STORAGE_KEYS.quoteCache in changes) {
      const nextCache = changes[STORAGE_KEYS.quoteCache]?.newValue as QuoteCacheSnapshot | undefined;
      if (nextCache && nextCache.quotes && typeof nextCache.fetchedAt === 'number') {
        state.quoteCache = nextCache;
        shouldSync = true;
      } else if (nextCache === undefined) {
        state.quoteCache = null;
        shouldSync = true;
      }
    }
    if (HOVER_BALL_POS_KEY in changes && !isDragging) {
      const nextPos = changes[HOVER_BALL_POS_KEY]?.newValue as HoverBallPosition | undefined;
      if (nextPos && typeof nextPos.xRatio === 'number' && typeof nextPos.yRatio === 'number') {
        state.ballPos = nextPos;
        positionChanged = true;
      }
    }

    if (shouldSync) {
      if (hostEl && !hostEl.isConnected) {
        hostEl = null;
        anchorEl = null;
        popoverWrapEl = null;
        cardEl = null;
      }
      syncMountAndRender();
    }
    if (positionChanged && hostEl?.isConnected && !isDragging) {
      const coords = resolveBallCoords(state.ballPos, window.innerWidth, window.innerHeight);
      applyAnchorPosition(coords.left, coords.top);
    }
  });
}

initStealthFloatingBall();
