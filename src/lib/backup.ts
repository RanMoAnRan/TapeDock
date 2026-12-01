import type {
  AlertCondition,
  AlertRule,
  AppSettings,
  BackupData,
  BossTodoItem,
  FundCode,
  PositionEntry,
  StockSymbol,
  WatchlistGroup,
} from '../types/market';
import { normalizeSettings } from './storage';
import { normalizeStockSymbol, normalizeStockSymbols } from './marketSymbols';
import { dedupeExclusiveGroups } from './watchlist';

const VALID_CONDITIONS = new Set<AlertCondition>([
  'price_above',
  'price_below',
  'pct_above',
  'pct_below',
]);

const FUND_CODE_RE = /^\d{6}$/;

function parsePositiveNumber(value: unknown): number | null {
  if (typeof value !== 'number' && typeof value !== 'string') return null;
  const num = Number(value);
  return Number.isFinite(num) && num > 0 ? num : null;
}

function isValidFundCode(val: unknown): val is FundCode {
  return typeof val === 'string' && FUND_CODE_RE.test(val.trim());
}

export function createBackupPayload(data: {
  watchlist: StockSymbol[];
  fundWatchlist?: FundCode[];
  groups: WatchlistGroup[];
  positions: Record<StockSymbol, PositionEntry>;
  alerts: AlertRule[];
  notes?: Record<StockSymbol, string>;
  bossTodos?: BossTodoItem[];
  settings: AppSettings;
}): string {
  const payload: BackupData = {
    version: 1,
    exportedAt: new Date().toISOString(),
    watchlist: data.watchlist,
    ...(data.fundWatchlist !== undefined
      ? {
          fundWatchlist: Array.from(
            new Set(data.fundWatchlist.filter(isValidFundCode).map((c) => c.trim()))
          ),
        }
      : {}),
    groups: data.groups,
    positions: data.positions,
    alerts: data.alerts,
    notes: data.notes ?? {},
    bossTodos: data.bossTodos,
    settings: data.settings,
  };
  return JSON.stringify(payload, null, 2);
}

export function parseBackupPayload(rawText: string): BackupData {
  let raw: unknown;
  try {
    raw = JSON.parse(rawText);
  } catch {
    throw new Error('JSON 格式错误，请检查备份内容');
  }

  if (!raw || typeof raw !== 'object') {
    throw new Error('备份文件内容无效');
  }

  const obj = raw as Record<string, unknown>;
  if (obj.version !== undefined && obj.version !== 1) {
    throw new Error('此版本的 TapeDock 不支持该备份格式');
  }
  if (!Array.isArray(obj.watchlist)) {
    throw new Error('备份缺少有效的自选股列表（watchlist）');
  }

  const watchlist = normalizeStockSymbols(obj.watchlist);
  if (obj.watchlist.length > 0 && watchlist.length === 0) {
    throw new Error('备份中的自选股代码均无效');
  }

  const fundWatchlist: FundCode[] | undefined = Array.isArray(obj.fundWatchlist)
    ? Array.from(
        new Set(obj.fundWatchlist.filter(isValidFundCode).map((c) => c.trim()))
      )
    : undefined;

  const groups: WatchlistGroup[] = Array.isArray(obj.groups)
    ? dedupeExclusiveGroups(
        obj.groups
          .filter(
            (g): g is WatchlistGroup =>
              Boolean(
                g &&
                  typeof g === 'object' &&
                  typeof (g as WatchlistGroup).id === 'string' &&
                  typeof (g as WatchlistGroup).name === 'string' &&
                  Array.isArray((g as WatchlistGroup).symbols)
              )
          )
          .map((g) => ({
            id: g.id,
            name: g.name.trim().slice(0, 12) || '未命名',
            symbols: normalizeStockSymbols(g.symbols),
          }))
      )
    : [];

  const positions: Record<StockSymbol, PositionEntry> = {};
  if (obj.positions && typeof obj.positions === 'object') {
    for (const [sym, entry] of Object.entries(obj.positions as Record<string, unknown>)) {
      const symbol = normalizeStockSymbol(sym);
      if (!symbol || !entry || typeof entry !== 'object') continue;
      const e = entry as Record<string, unknown>;
      const shares = parsePositiveNumber(e.shares);
      const costPrice = parsePositiveNumber(e.costPrice);
      if (shares !== null && costPrice !== null) {
        positions[symbol] = { shares, costPrice };
      }
    }
  }

  const alerts: AlertRule[] = Array.isArray(obj.alerts)
    ? obj.alerts.flatMap((entry: unknown) => {
        if (!entry || typeof entry !== 'object') return [];
        const rule = entry as Record<string, unknown>;
        const symbol = normalizeStockSymbol(rule.symbol);
        const threshold = parsePositiveNumber(rule.threshold);
        const condition = rule.condition as AlertCondition;
        if (typeof rule.id !== 'string' || !rule.id || !symbol || !VALID_CONDITIONS.has(condition) || threshold === null) {
          return [];
        }
        const date = typeof rule.lastTriggeredDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(rule.lastTriggeredDate)
          ? rule.lastTriggeredDate
          : undefined;
        return [{ id: rule.id, symbol, condition, threshold, enabled: rule.enabled === true,
          ...(date ? { lastTriggeredDate: date } : {}) }];
      })
    : [];

  const notes: Record<StockSymbol, string> = {};
  if (obj.notes && typeof obj.notes === 'object') {
    for (const [sym, text] of Object.entries(obj.notes as Record<string, unknown>)) {
      const symbol = normalizeStockSymbol(sym);
      if (!symbol || typeof text !== 'string') continue;
      const trimmed = text.trim().slice(0, 120);
      if (trimmed) {
        notes[symbol] = trimmed;
      }
    }
  }

  const bossTodos: BossTodoItem[] | undefined = Array.isArray(obj.bossTodos)
    ? obj.bossTodos
        .filter(
          (t): t is BossTodoItem =>
            Boolean(
              t &&
                typeof t === 'object' &&
                typeof (t as BossTodoItem).id === 'string' &&
                typeof (t as BossTodoItem).text === 'string'
            )
        )
        .map((t) => ({
          id: t.id,
          text: t.text.trim().slice(0, 80),
          done: Boolean(t.done),
        }))
        .filter((t) => Boolean(t.text))
    : undefined;

  const settings = normalizeSettings(
    obj.settings && typeof obj.settings === 'object'
      ? (obj.settings as Partial<AppSettings>)
      : undefined
  );

  return {
    version: 1,
    exportedAt: typeof obj.exportedAt === 'string' ? obj.exportedAt : new Date().toISOString(),
    watchlist,
    ...(fundWatchlist !== undefined ? { fundWatchlist } : {}),
    groups,
    positions,
    alerts,
    notes,
    bossTodos,
    settings,
  };
}
