import {
  DEFAULT_BOSS_TODOS,
  DEFAULT_INDICES,
  DEFAULT_SETTINGS,
  DEFAULT_WATCHLIST,
  type AlertRule,
  type AppSettings,
  type BackupData,
  type BossTodoItem,
  type FundCacheSnapshot,
  type FundCode,
  type PositionEntry,
  type QuoteCacheSnapshot,
  type QuoteItem,
  type StockSymbol,
  type WatchlistGroup,
} from '../types/market';
import { normalizeStockSymbol, normalizeStockSymbols } from './marketSymbols';
import { mergeQuoteItems } from './quoteCache';
import { dedupeExclusiveGroups } from './watchlist';

export const STORAGE_KEYS = {
  watchlist: 'tapedock_watchlist',
  fundWatchlist: 'tapedock_fund_watchlist',
  groups: 'tapedock_groups',
  positions: 'tapedock_positions',
  alerts: 'tapedock_alerts',
  notes: 'tapedock_notes',
  bossTodos: 'tapedock_boss_todos',
  bossMode: 'tapedock_boss_mode',
  settings: 'tapedock_settings',
  quoteCache: 'tapedock_quote_cache',
  fundCache: 'tapedock_fund_cache',
} as const;

const FUND_CODE_RE = /^\d{6}$/;

function sanitizeFundCodes(raw: unknown): FundCode[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const result: FundCode[] = [];
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const trimmed = item.trim();
    if (!FUND_CODE_RE.test(trimmed) || seen.has(trimmed)) continue;
    seen.add(trimmed);
    result.push(trimmed);
  }
  return result;
}

function hasChromeStorage(): boolean {
  return typeof chrome !== 'undefined' && Boolean(chrome.storage?.local);
}

const localStorageQueues = new Map<string, Promise<unknown>>();

async function withStorageLock<T>(key: string, operation: () => Promise<T>): Promise<T> {
  const locks = globalThis.navigator?.locks;
  if (locks) return locks.request(key, operation);

  // Serialize calls at least within this context on platforms without Web Locks.
  const previous = localStorageQueues.get(key);
  const result = (previous ?? Promise.resolve()).catch(() => {}).then(operation);
  localStorageQueues.set(key, result);
  return result.finally(() => {
    if (localStorageQueues.get(key) === result) localStorageQueues.delete(key);
  });
}

async function storageGet<T>(key: string): Promise<T | undefined> {
  if (hasChromeStorage()) {
    const res = await chrome.storage.local.get(key);
    return res[key] as T | undefined;
  }
  try {
    const raw = globalThis.localStorage?.getItem(key);
    return raw ? (JSON.parse(raw) as T) : undefined;
  } catch {
    return undefined;
  }
}

async function storageSet<T>(key: string, value: T): Promise<void> {
  if (hasChromeStorage()) {
    await chrome.storage.local.set({ [key]: value });
    return;
  }
  try {
    globalThis.localStorage?.setItem(key, JSON.stringify(value));
  } catch {
    // ignore storage quota errors in dev fallback
  }
}

export function normalizeSettings(saved?: Partial<AppSettings> | null): AppSettings {
  const savedIndices = normalizeStockSymbols(saved?.indices);
  const indices = savedIndices.length > 0 ? savedIndices.slice(0, 3) : [...DEFAULT_INDICES];

  const pollIntervalSec =
    typeof saved?.pollIntervalSec === 'number' &&
    Number.isFinite(saved.pollIntervalSec) &&
    saved.pollIntervalSec >= 2 &&
    saved.pollIntervalSec <= 10
      ? saved.pollIntervalSec
      : DEFAULT_SETTINGS.pollIntervalSec;

  const colorScheme = saved?.colorScheme === 'intl' ? 'intl' : 'cn';
  const badgeSymbol = normalizeStockSymbol(saved?.badgeSymbol);

  const badgeAlertThresholdPct =
    typeof saved?.badgeAlertThresholdPct === 'number' &&
    Number.isFinite(saved.badgeAlertThresholdPct) &&
    saved.badgeAlertThresholdPct >= 0
      ? saved.badgeAlertThresholdPct
      : DEFAULT_SETTINGS.badgeAlertThresholdPct;

  const stealthNotificationMode =
    saved?.stealthNotificationMode === 'normal' ||
    saved?.stealthNotificationMode === 'silent' ||
    saved?.stealthNotificationMode === 'disguised'
      ? saved.stealthNotificationMode
      : DEFAULT_SETTINGS.stealthNotificationMode;

  const activeGroupId =
    typeof saved?.activeGroupId === 'string' && saved.activeGroupId.trim()
      ? saved.activeGroupId.trim()
      : DEFAULT_SETTINGS.activeGroupId;

  const sortMode =
    saved?.sortMode === 'change_desc' ||
    saved?.sortMode === 'change_asc' ||
    saved?.sortMode === 'amount_desc'
      ? saved.sortMode
      : DEFAULT_SETTINGS.sortMode;

  const metricMode =
    saved?.metricMode === 'change' ||
    saved?.metricMode === 'turnoverRate' ||
    saved?.metricMode === 'todayPnl'
      ? saved.metricMode
      : DEFAULT_SETTINGS.metricMode;

  const bossJsonPageUrl =
    typeof saved?.bossJsonPageUrl === 'string'
      ? saved.bossJsonPageUrl.trim()
      : DEFAULT_SETTINGS.bossJsonPageUrl;

  const activeTab = saved?.activeTab === 'funds' ? 'funds' : DEFAULT_SETTINGS.activeTab;

  const fundSortMode =
    saved?.fundSortMode === 'change_desc' || saved?.fundSortMode === 'change_asc'
      ? saved.fundSortMode
      : DEFAULT_SETTINGS.fundSortMode;

  const fontSize =
    saved?.fontSize === 'sm' ||
    saved?.fontSize === 'md' ||
    saved?.fontSize === 'lg' ||
    saved?.fontSize === 'xl'
      ? saved.fontSize
      : DEFAULT_SETTINGS.fontSize;

  return {
    stealthMode: Boolean(saved?.stealthMode ?? DEFAULT_SETTINGS.stealthMode),
    pollIntervalSec,
    colorScheme,
    indices,
    maskAmounts: Boolean(saved?.maskAmounts ?? DEFAULT_SETTINGS.maskAmounts),
    hideNamesInStealth: Boolean(saved?.hideNamesInStealth ?? DEFAULT_SETTINGS.hideNamesInStealth),
    lowContrastStealth: Boolean(saved?.lowContrastStealth ?? DEFAULT_SETTINGS.lowContrastStealth),
    minimalStealth: Boolean(saved?.minimalStealth ?? DEFAULT_SETTINGS.minimalStealth),
    hoverWatchlistInStealth: Boolean(
      saved?.hoverWatchlistInStealth ?? DEFAULT_SETTINGS.hoverWatchlistInStealth
    ),
    stealthNotificationMode,
    badgeSymbol,
    badgeAlertThresholdPct,
    showSparkline: Boolean(saved?.showSparkline ?? DEFAULT_SETTINGS.showSparkline),
    activeGroupId,
    sortMode,
    metricMode,
    bossJsonPageUrl,
    activeTab,
    fundSortMode,
    fontSize,
  };
}

export async function loadWatchlist(): Promise<StockSymbol[]> {
  const saved = await storageGet<StockSymbol[]>(STORAGE_KEYS.watchlist);
  if (Array.isArray(saved)) {
    return saved;
  }
  return [...DEFAULT_WATCHLIST];
}

export async function saveWatchlist(list: StockSymbol[]): Promise<void> {
  await storageSet(STORAGE_KEYS.watchlist, list);
}

export async function loadFundWatchlist(): Promise<FundCode[]> {
  const saved = await storageGet<FundCode[]>(STORAGE_KEYS.fundWatchlist);
  return sanitizeFundCodes(saved);
}

export async function saveFundWatchlist(list: FundCode[]): Promise<void> {
  await storageSet(STORAGE_KEYS.fundWatchlist, sanitizeFundCodes(list));
}

export function sanitizeGroups(raw: unknown): WatchlistGroup[] {
  if (!Array.isArray(raw)) return [];
  const valid = raw.filter(
    (g): g is WatchlistGroup =>
      Boolean(
        g &&
          typeof g === 'object' &&
          typeof (g as WatchlistGroup).id === 'string' &&
          typeof (g as WatchlistGroup).name === 'string' &&
          Array.isArray((g as WatchlistGroup).symbols)
      )
  );
  return dedupeExclusiveGroups(valid);
}

export function sanitizeNotes(raw: unknown): Record<StockSymbol, string> {
  if (!raw || typeof raw !== 'object') return {};
  const result: Record<StockSymbol, string> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof v === 'string' && v.trim()) {
      result[k.toLowerCase()] = v.trim();
    }
  }
  return result;
}

export async function loadGroups(): Promise<WatchlistGroup[]> {
  const saved = await storageGet<WatchlistGroup[]>(STORAGE_KEYS.groups);
  return sanitizeGroups(saved);
}

export async function saveGroups(groups: WatchlistGroup[]): Promise<void> {
  await storageSet(STORAGE_KEYS.groups, groups);
}

export async function loadPositions(): Promise<Record<StockSymbol, PositionEntry>> {
  const saved = await storageGet<Record<StockSymbol, PositionEntry>>(STORAGE_KEYS.positions);
  if (!saved || typeof saved !== 'object') return {};
  return saved;
}

export async function savePositions(positions: Record<StockSymbol, PositionEntry>): Promise<void> {
  await storageSet(STORAGE_KEYS.positions, positions);
}

export async function loadAlerts(): Promise<AlertRule[]> {
  const saved = await storageGet<AlertRule[]>(STORAGE_KEYS.alerts);
  if (!Array.isArray(saved)) return [];
  return saved;
}

export async function saveAlerts(alerts: AlertRule[]): Promise<void> {
  await withStorageLock(STORAGE_KEYS.alerts, () => storageSet(STORAGE_KEYS.alerts, alerts));
}

export function updateAlertRules(mutate: (current: AlertRule[]) => AlertRule[]): Promise<AlertRule[]> {
  return withStorageLock(STORAGE_KEYS.alerts, async () => {
    const current = await loadAlerts();
    const next = mutate(current);
    if (next !== current) await storageSet(STORAGE_KEYS.alerts, next);
    return next;
  });
}

export async function loadNotes(): Promise<Record<StockSymbol, string>> {
  const saved = await storageGet<Record<StockSymbol, string>>(STORAGE_KEYS.notes);
  return sanitizeNotes(saved);
}

export async function saveNotes(notes: Record<StockSymbol, string>): Promise<void> {
  await storageSet(STORAGE_KEYS.notes, notes);
}

export async function loadBossTodos(): Promise<BossTodoItem[]> {
  const saved = await storageGet<BossTodoItem[]>(STORAGE_KEYS.bossTodos);
  if (Array.isArray(saved)) return saved;
  return [...DEFAULT_BOSS_TODOS];
}

export async function saveBossTodos(todos: BossTodoItem[]): Promise<void> {
  await storageSet(STORAGE_KEYS.bossTodos, todos);
}

export async function loadBossMode(): Promise<boolean> {
  const saved = await storageGet<boolean>(STORAGE_KEYS.bossMode);
  return Boolean(saved);
}

export async function saveBossMode(enabled: boolean): Promise<void> {
  await storageSet(STORAGE_KEYS.bossMode, Boolean(enabled));
}

export async function loadSettings(): Promise<AppSettings> {
  const saved = await storageGet<Partial<AppSettings>>(STORAGE_KEYS.settings);
  return normalizeSettings(saved);
}

export async function saveSettings(settings: AppSettings): Promise<void> {
  await storageSet(STORAGE_KEYS.settings, settings);
}

export async function saveBackup(backup: BackupData): Promise<void> {
  const values = {
    [STORAGE_KEYS.watchlist]: backup.watchlist,
    [STORAGE_KEYS.groups]: backup.groups,
    [STORAGE_KEYS.positions]: backup.positions,
    [STORAGE_KEYS.alerts]: backup.alerts,
    [STORAGE_KEYS.notes]: backup.notes ?? {},
    [STORAGE_KEYS.settings]: backup.settings,
    ...(backup.fundWatchlist !== undefined ? { [STORAGE_KEYS.fundWatchlist]: backup.fundWatchlist } : {}),
    ...(backup.bossTodos !== undefined ? { [STORAGE_KEYS.bossTodos]: backup.bossTodos } : {}),
  };
  await withStorageLock(STORAGE_KEYS.alerts, () => writeBackupValues(values));
}

async function writeBackupValues(values: Record<string, unknown>): Promise<void> {
  if (hasChromeStorage()) {
    await chrome.storage.local.set(values);
    return;
  }
  // Development fallback: restore keys already written if a later localStorage write fails.
  const storage = globalThis.localStorage;
  if (!storage) throw new Error('本地存储不可用');
  const entries = Object.entries(values).map(([key, value]) => ({
    key,
    serialized: JSON.stringify(value),
    previous: storage.getItem(key),
  }));
  let written = 0;
  try {
    for (const { key, serialized } of entries) {
      storage.setItem(key, serialized);
      written += 1;
    }
  } catch (err) {
    for (const { key, previous } of entries.slice(0, written).reverse()) {
      if (previous === null) storage.removeItem(key);
      else storage.setItem(key, previous);
    }
    throw err;
  }
}

export async function loadQuoteCache(): Promise<QuoteCacheSnapshot | null> {
  const saved = await storageGet<QuoteCacheSnapshot>(STORAGE_KEYS.quoteCache);
  if (saved && saved.quotes && typeof saved.fetchedAt === 'number') {
    return saved;
  }
  return null;
}

const MAX_PERSISTED_QUOTES = 300;

export async function persistQuoteUpdates(
  items: QuoteItem[],
  fetchedAt: number,
  preferredSymbols: StockSymbol[]
): Promise<void> {
  if (items.length === 0) return;
  const update = async () => {
    const current = await loadQuoteCache();
    await storageSet<QuoteCacheSnapshot>(STORAGE_KEYS.quoteCache, {
      fetchedAt: Math.max(fetchedAt, current?.fetchedAt ?? 0),
      quotes: mergeQuoteItems(current?.quotes ?? {}, items, MAX_PERSISTED_QUOTES, preferredSymbols),
    });
  };
  // The panel and worker share this key. Serialize their read/merge/write across extension contexts.
  await withStorageLock(STORAGE_KEYS.quoteCache, update);
}

export async function loadFundCache(): Promise<FundCacheSnapshot | null> {
  const saved = await storageGet<FundCacheSnapshot>(STORAGE_KEYS.fundCache);
  if (
    saved &&
    typeof saved.fetchedAt === 'number' &&
    saved.navMap &&
    typeof saved.navMap === 'object' &&
    saved.metaMap &&
    typeof saved.metaMap === 'object'
  ) {
    return saved;
  }
  return null;
}

export async function saveFundCache(snapshot: FundCacheSnapshot): Promise<void> {
  await storageSet(STORAGE_KEYS.fundCache, snapshot);
}

export function subscribeStorageChanges(handlers: {
  onWatchlist?: (list: StockSymbol[]) => void;
  onFundWatchlist?: (list: FundCode[]) => void;
  onGroups?: (groups: WatchlistGroup[]) => void;
  onPositions?: (positions: Record<StockSymbol, PositionEntry>) => void;
  onAlerts?: (alerts: AlertRule[]) => void;
  onNotes?: (notes: Record<StockSymbol, string>) => void;
  onBossMode?: (bossMode: boolean) => void;
  onSettings?: (settings: AppSettings) => void;
}): () => void {
  if (typeof chrome === 'undefined' || !chrome.storage?.onChanged) {
    return () => {};
  }

  const listener = (
    changes: Record<string, chrome.storage.StorageChange>,
    areaName: string
  ) => {
    if (areaName !== 'local') return;

    const wl = changes[STORAGE_KEYS.watchlist]?.newValue;
    if (Array.isArray(wl) && handlers.onWatchlist) {
      handlers.onWatchlist(wl as StockSymbol[]);
    }

    const fwl = changes[STORAGE_KEYS.fundWatchlist]?.newValue;
    if (Array.isArray(fwl) && handlers.onFundWatchlist) {
      handlers.onFundWatchlist(sanitizeFundCodes(fwl));
    }

    const gr = changes[STORAGE_KEYS.groups]?.newValue;
    if (Array.isArray(gr) && handlers.onGroups) {
      handlers.onGroups(sanitizeGroups(gr));
    }

    const pos = changes[STORAGE_KEYS.positions]?.newValue;
    if (pos && typeof pos === 'object' && handlers.onPositions) {
      handlers.onPositions(pos as Record<StockSymbol, PositionEntry>);
    }

    const al = changes[STORAGE_KEYS.alerts]?.newValue;
    if (Array.isArray(al) && handlers.onAlerts) {
      handlers.onAlerts(al as AlertRule[]);
    }

    const nt = changes[STORAGE_KEYS.notes]?.newValue;
    if (nt && typeof nt === 'object' && handlers.onNotes) {
      handlers.onNotes(sanitizeNotes(nt));
    }

    if (STORAGE_KEYS.bossMode in changes && handlers.onBossMode) {
      handlers.onBossMode(Boolean(changes[STORAGE_KEYS.bossMode]?.newValue));
    }

    const cfg = changes[STORAGE_KEYS.settings]?.newValue;
    if (cfg && handlers.onSettings) {
      handlers.onSettings(normalizeSettings(cfg as Partial<AppSettings>));
    }
  };

  chrome.storage.onChanged.addListener(listener);
  return () => chrome.storage.onChanged.removeListener(listener);
}
