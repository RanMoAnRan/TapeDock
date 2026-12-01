import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  loadAlerts,
  loadBossMode,
  loadFundCache,
  loadFundWatchlist,
  loadGroups,
  loadNotes,
  loadPositions,
  loadSettings,
  sanitizeGroups,
  sanitizeNotes,
  saveAlerts,
  saveBackup,
  saveBossMode,
  saveFundCache,
  saveFundWatchlist,
  saveGroups,
  saveNotes,
  savePositions,
  STORAGE_KEYS,
  updateAlertRules,
} from '../src/lib/storage';
import { DEFAULT_BOSS_JSON_PAGE_URL, DEFAULT_INDICES, DEFAULT_SETTINGS, type BackupData } from '../src/types/market';

function createMemoryStorage() {
  const store = new Map<string, string>();
  return {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => {
      store.set(k, v);
    },
    removeItem: (k: string) => store.delete(k),
    clear: () => store.clear(),
  };
}

describe('storage migration, groups, positions, and alerts', () => {
  beforeEach(() => {
    Object.defineProperty(globalThis, 'localStorage', {
      value: createMemoryStorage(),
      configurable: true,
    });
  });

  it('merges v0.1 settings with new v0.2/v0.3 defaults cleanly', async () => {
    globalThis.localStorage.setItem(
      'tapedock_settings',
      JSON.stringify({ stealthMode: true, pollIntervalSec: 5 })
    );

    const cfg = await loadSettings();
    expect(cfg).toEqual({
      stealthMode: true,
      pollIntervalSec: 5,
      colorScheme: 'cn',
      indices: DEFAULT_INDICES,
      maskAmounts: false,
      hideNamesInStealth: false,
      lowContrastStealth: false,
      minimalStealth: true,
      hoverWatchlistInStealth: true,
      stealthNotificationMode: 'disguised',
      badgeSymbol: null,
      badgeAlertThresholdPct: 0,
      showSparkline: true,
      activeGroupId: 'all',
      sortMode: 'custom',
      metricMode: 'changePct',
      bossJsonPageUrl: DEFAULT_BOSS_JSON_PAGE_URL,
      activeTab: 'stocks',
      fundSortMode: 'custom',
      fontSize: 'md',
    });

    globalThis.localStorage.setItem(
      'tapedock_settings',
      JSON.stringify({ fontSize: 'lg' })
    );
    expect((await loadSettings()).fontSize).toBe('lg');

    globalThis.localStorage.setItem(
      'tapedock_settings',
      JSON.stringify({ fontSize: 'huge', hoverWatchlistInStealth: false })
    );
    const customCfg = await loadSettings();
    expect(customCfg.fontSize).toBe('md');
    expect(customCfg.hoverWatchlistInStealth).toBe(false);
  });

  it('loads empty fundWatchlist/fundCache by default and normalizes saved fund codes', async () => {
    expect(await loadFundWatchlist()).toEqual([]);
    expect(await loadFundCache()).toBeNull();

    await saveFundWatchlist(['005827', ' 161725 ', 'sh600519', '005827', '12345']);
    expect(await loadFundWatchlist()).toEqual(['005827', '161725']);

    const cache = {
      fetchedAt: 1700000000000,
      navMap: {
        '005827': {
          code: '005827',
          name: '易方达蓝筹精选混合',
          nav: 1.3711,
          accNav: 1.3711,
          navChangePct: 2.62,
          navDate: '2026-11-27',
        },
      },
      metaMap: {},
    };
    await saveFundCache(cache);
    expect(await loadFundCache()).toEqual(cache);
  });

  it('loads empty groups, positions, alerts, notes, and bossMode by default and persists them', async () => {
    expect(await loadGroups()).toEqual([]);
    expect(await loadPositions()).toEqual({});
    expect(await loadAlerts()).toEqual([]);
    expect(await loadNotes()).toEqual({});
    expect(await loadBossMode()).toBe(false);

    const groups = [{ id: 'core', name: '核心仓', symbols: ['sh600519'] }];
    await saveGroups(groups);
    expect(await loadGroups()).toEqual(groups);

    const positions = { sh600519: { shares: 100, costPrice: 1420 } };
    await savePositions(positions);
    expect(await loadPositions()).toEqual(positions);

    const alerts = [
      { id: 'a1', symbol: 'sh600519', condition: 'price_above' as const, threshold: 1600, enabled: true },
    ];
    await saveAlerts(alerts);
    expect(await loadAlerts()).toEqual(alerts);

    const notes = { sh600519: '跌破20日线减仓' };
    await saveNotes(notes);
    expect(await loadNotes()).toEqual(notes);

    await saveBossMode(true);
    expect(await loadBossMode()).toBe(true);
  });

  it('sanitizes malformed groups and notes consistently', () => {
    expect(
      sanitizeGroups([
        { id: 'g1', name: '核心', symbols: ['SH600519', 'sz000858'] },
        { id: 'g2', name: '消费', symbols: ['sh600519', 'sz300750'] },
        { id: 123, name: 'bad', symbols: [] },
        null,
      ])
    ).toEqual([
      { id: 'g1', name: '核心', symbols: ['sh600519', 'sz000858'] },
      { id: 'g2', name: '消费', symbols: ['sz300750'] },
    ]);

    expect(
      sanitizeNotes({
        SH600519: '  突破加仓  ',
        sz000858: '   ',
        bad: 42,
      })
    ).toEqual({ sh600519: '突破加仓' });
  });
});

describe('backup persistence and alert mutations', () => {
  afterEach(() => vi.unstubAllGlobals());

  const backup: BackupData = {
    version: 1, exportedAt: '2026-11-30T10:00:00+08:00',
    watchlist: ['sh600519'], groups: [], positions: {}, alerts: [], settings: DEFAULT_SETTINGS,
  };

  it('writes a Chrome backup in one awaited call, preserving optional legacy fields', async () => {
    const set = vi.fn<(values: Record<string, unknown>) => Promise<void>>().mockResolvedValue(undefined);
    vi.stubGlobal('chrome', { storage: { local: { set } } });
    await saveBackup(backup);
    expect(set).toHaveBeenCalledOnce();
    expect(Object.keys(set.mock.calls[0][0])).toHaveLength(6);
    expect(set.mock.calls[0][0]).not.toHaveProperty(STORAGE_KEYS.fundWatchlist);
  });

  it('surfaces write failures instead of reporting recovery', async () => {
    const set = vi.fn(async () => { throw new Error('quota exceeded'); });
    vi.stubGlobal('chrome', { storage: { local: { set } } });
    await expect(saveBackup({ ...backup, fundWatchlist: [], bossTodos: [] })).rejects.toThrow('quota exceeded');
    expect(set).toHaveBeenCalledOnce();
  });

  it('rolls back earlier localStorage writes if a later key fails', async () => {
    const memory = createMemoryStorage();
    memory.setItem(STORAGE_KEYS.watchlist, JSON.stringify(['sz000001']));
    vi.stubGlobal('localStorage', { ...memory, setItem(key: string, value: string) {
      if (key === STORAGE_KEYS.positions) throw new Error('quota exceeded');
      memory.setItem(key, value);
    } });
    await expect(saveBackup(backup)).rejects.toThrow('quota exceeded');
    expect(memory.getItem(STORAGE_KEYS.watchlist)).toBe('["sz000001"]');
    expect(memory.getItem(STORAGE_KEYS.groups)).toBeNull();
  });

  it('preserves both concurrent rule changes', async () => {
    const memory = createMemoryStorage();
    vi.stubGlobal('localStorage', memory);
    const base = { symbol: 'sh600519', threshold: 10, enabled: true, condition: 'price_above' as const };
    await Promise.all([
      updateAlertRules((current) => [...current, { ...base, id: 'one' }]),
      updateAlertRules((current) => [...current, { ...base, id: 'two' }]),
    ]);
    expect((await loadAlerts()).map((rule) => rule.id)).toEqual(['one', 'two']);
  });
});
