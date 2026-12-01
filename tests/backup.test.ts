import { describe, it, expect } from 'vitest';
import { createBackupPayload, parseBackupPayload } from '../src/lib/backup';
import { DEFAULT_SETTINGS } from '../src/types/market';

describe('backup export and import', () => {
  it('round-trips valid backup JSON cleanly', () => {
    const json = createBackupPayload({
      watchlist: ['sh600519', 'sz300750'],
      groups: [{ id: 'g1', name: '核心', symbols: ['sh600519'] }],
      positions: { sh600519: { shares: 100, costPrice: 1400 } },
      alerts: [{ id: 'a1', symbol: 'sh600519', condition: 'price_above', threshold: 1600, enabled: true }],
      notes: { sh600519: '跌破20日线减半仓' },
      bossTodos: [{ id: 't1', text: '跟进发布计划', done: false }],
      settings: { ...DEFAULT_SETTINGS, stealthMode: true, showSparkline: false },
    });

    const parsed = parseBackupPayload(json);
    expect(parsed.watchlist).toEqual(['sh600519', 'sz300750']);
    expect(parsed.groups).toHaveLength(1);
    expect(parsed.positions.sh600519).toEqual({ shares: 100, costPrice: 1400 });
    expect(parsed.alerts).toHaveLength(1);
    expect(parsed.notes?.sh600519).toBe('跌破20日线减半仓');
    expect(parsed.bossTodos).toEqual([{ id: 't1', text: '跟进发布计划', done: false }]);
    expect(parsed.settings.stealthMode).toBe(true);
    expect(parsed.settings.showSparkline).toBe(false);
  });

  it('round-trips optional fundWatchlist and keeps legacy backups compatible', () => {
    const withFunds = createBackupPayload({
      watchlist: ['sh600519'],
      fundWatchlist: ['005827', '161725', 'invalid', '005827'],
      groups: [],
      positions: {},
      alerts: [],
      settings: { ...DEFAULT_SETTINGS, activeTab: 'funds', fundSortMode: 'change_desc', fontSize: 'xl' },
    });

    const parsedWithFunds = parseBackupPayload(withFunds);
    expect(parsedWithFunds.fundWatchlist).toEqual(['005827', '161725']);
    expect(parsedWithFunds.settings.activeTab).toBe('funds');
    expect(parsedWithFunds.settings.fundSortMode).toBe('change_desc');
    expect(parsedWithFunds.settings.fontSize).toBe('xl');

    const legacyJson = JSON.stringify({
      version: 1,
      exportedAt: '2026-11-25T00:00:00.000Z',
      watchlist: ['sh600519'],
      groups: [],
      positions: {},
      alerts: [],
      settings: { stealthMode: false },
    });
    const parsedLegacy = parseBackupPayload(legacyJson);
    expect(parsedLegacy.fundWatchlist).toBeUndefined();
    expect(parsedLegacy.settings.activeTab).toBe('stocks');
  });

  it('rejects malformed JSON or missing watchlist', () => {
    expect(() => parseBackupPayload('{bad json')).toThrow();
    expect(() => parseBackupPayload(JSON.stringify({ version: 1 }))).toThrow();
  });

  it('normalizes the same stock symbol in every section and ignores invalid settings entries', () => {
    const raw = {
      version: 1,
      watchlist: [' SH600519 ', 'sh600519'],
      groups: [
        { id: 'core', name: '核心', symbols: [' SH600519 '] },
        { id: 'other', name: '备选', symbols: ['sh600519', 'sz300750'] },
      ],
      positions: { ' SH600519 ': { shares: 100, costPrice: 20 } },
      alerts: [{ id: 'a', symbol: ' SH600519 ', condition: 'price_above', threshold: 21, enabled: true }],
      notes: { ' SH600519 ': 'sample' },
      settings: { indices: [42, ' SH000001 ', 'sh000001', 'invalid'], badgeSymbol: ' SH600519 ', pollIntervalSec: 1e20 },
    };
    const parsed = parseBackupPayload(JSON.stringify(raw));
    expect(parsed.watchlist).toEqual(['sh600519']);
    expect(parsed.groups).toEqual([
      { id: 'core', name: '核心', symbols: ['sh600519'] },
      { id: 'other', name: '备选', symbols: ['sz300750'] },
    ]);
    expect(parsed.positions.sh600519).toEqual({ shares: 100, costPrice: 20 });
    expect(parsed.alerts[0].symbol).toBe('sh600519');
    expect(parsed.notes?.sh600519).toBe('sample');
    expect(parsed.settings).toMatchObject({ badgeSymbol: 'sh600519', indices: ['sh000001'], pollIntervalSec: DEFAULT_SETTINGS.pollIntervalSec });
  });

  it('refuses unknown versions and a nonempty watchlist with no valid symbol', () => {
    expect(() => parseBackupPayload('{"version":2,"watchlist":[]}')).toThrow('不支持');
    expect(() => parseBackupPayload('{"watchlist":["invalid"]}')).toThrow('代码均无效');
    expect(parseBackupPayload('{"watchlist":[]}').watchlist).toEqual([]);
  });
});
