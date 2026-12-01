import { afterEach, describe, expect, it, vi } from 'vitest';
import { STORAGE_KEYS } from '../src/lib/storage';

describe('MV3 service-worker bootstrap & stealth floating ball quote sync', () => {
  const originalChrome = globalThis.chrome;
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    vi.resetModules();
    vi.restoreAllMocks();
    if (originalChrome === undefined) {
      delete (globalThis as { chrome?: typeof chrome }).chrome;
    } else {
      globalThis.chrome = originalChrome;
    }
    globalThis.fetch = originalFetch;
  });

  function setupChromeMock(storageData: Record<string, unknown> = {}) {
    let onStartupCb: (() => void) | undefined;
    let onChangedCb:
      | ((changes: Record<string, { oldValue?: unknown; newValue?: unknown }>, areaName: string) => void)
      | undefined;
    let onMessageCb:
      | ((msg: unknown, sender: unknown, sendResponse: (res?: unknown) => void) => boolean | void)
      | undefined;

    const onInstalled = vi.fn();
    const onStartup = vi.fn((cb: () => void) => {
      onStartupCb = cb;
    });
    const onAlarm = vi.fn();
    const onCommand = vi.fn();
    const onChanged = vi.fn(
      (cb: (changes: Record<string, { oldValue?: unknown; newValue?: unknown }>, areaName: string) => void) => {
        onChangedCb = cb;
      }
    );
    const onMessage = vi.fn(
      (
        cb: (msg: unknown, sender: unknown, sendResponse: (res?: unknown) => void) => boolean | void
      ) => {
        onMessageCb = cb;
      }
    );
    const setTitle = vi.fn(async () => {});
    const storageSet = vi.fn(async (obj: Record<string, unknown>) => {
      Object.assign(storageData, obj);
    });

    (globalThis as unknown as { chrome: unknown }).chrome = {
      runtime: {
        onInstalled: { addListener: onInstalled },
        onStartup: { addListener: onStartup },
        onMessage: { addListener: onMessage },
        sendMessage: vi.fn(async () => {}),
      },
      alarms: {
        get: vi.fn(async () => undefined),
        create: vi.fn(),
        onAlarm: { addListener: onAlarm },
      },
      commands: {
        onCommand: { addListener: onCommand },
      },
      storage: {
        local: {
          get: vi.fn(async (key: string) => ({ [key]: storageData[key] })),
          set: storageSet,
        },
        onChanged: { addListener: onChanged },
      },
      sidePanel: {
        setPanelBehavior: vi.fn(async () => {}),
      },
      action: {
        setBadgeText: vi.fn(async () => {}),
        setBadgeBackgroundColor: vi.fn(async () => {}),
        setTitle,
      },
      notifications: {
        create: vi.fn(),
      },
    };

    return {
      onInstalled,
      onStartup,
      onAlarm,
      onCommand,
      onChanged,
      onMessage,
      setTitle,
      storageSet,
      triggerStartup: () => onStartupCb?.(),
      triggerStorageChange: (
        changes: Record<string, { oldValue?: unknown; newValue?: unknown }>
      ) => onChangedCb?.(changes, 'local'),
      triggerMessage: (msg: unknown) => {
        const sendResponse = vi.fn();
        onMessageCb?.(msg, {}, sendResponse);
        return sendResponse;
      },
    };
  }

  it('registers MV3 listeners cleanly in a worker environment without DOM globals', async () => {
    const mock = setupChromeMock();

    expect(typeof (globalThis as { window?: unknown }).window).toBe('undefined');
    expect(typeof (globalThis as { document?: unknown }).document).toBe('undefined');

    await import('../src/background/service-worker');

    expect(mock.onInstalled).toHaveBeenCalledTimes(1);
    expect(mock.onStartup).toHaveBeenCalledTimes(1);
    expect(mock.onAlarm).toHaveBeenCalledTimes(1);
    expect(mock.onCommand).toHaveBeenCalledTimes(1);
    expect(mock.onChanged).toHaveBeenCalledTimes(1);
    expect(mock.onMessage).toHaveBeenCalledTimes(1);
  });

  it('keeps toolbar title disguised as DevKit in stealth mode and persists fetched quotes to quoteCache for floating ball', async () => {
    const storageData: Record<string, unknown> = {
      [STORAGE_KEYS.settings]: {
        stealthMode: true,
        hoverWatchlistInStealth: true,
        activeGroupId: 'all',
        sortMode: 'custom',
      },
      [STORAGE_KEYS.bossMode]: false,
      [STORAGE_KEYS.watchlist]: ['sh600519'],
    };
    const mock = setupChromeMock(storageData);

    const payload =
      'v_sh600519="1~贵州茅台~600519~1500.00~1480.00~1485.00~10000~5000~5000~1500.00~10~1499.90~20~1499.80~30~1499.70~40~1499.60~50~1500.10~10~1500.20~20~1500.30~30~1500.40~40~1500.50~50~~20261128143000~20.00~1.35~1510.00~1480.00~1500.00/10000/150000000~10000~15000~0.08~25.0~~1510.00~1480.00~2.03~18800~18800~8.5~1628.00~1332.00~1.1~~~1500.00~~~~~~~~~GP-A";';

    globalThis.fetch = vi.fn(async () => {
      const buf = new TextEncoder().encode(payload).buffer;
      return {
        ok: true,
        status: 200,
        arrayBuffer: async () => buf,
      } as Response;
    }) as unknown as typeof fetch;

    await import('../src/background/service-worker');
    mock.triggerStartup();
    await new Promise((r) => setTimeout(r, 40));

    // Toolbar icon tooltip stays clean DevKit (no watchlist lines)
    expect(mock.setTitle).toHaveBeenCalledWith({ title: 'DevKit' });
    // Fetched quotes are saved to quoteCache so open tabs' floating balls update via storage.onChanged
    expect(mock.storageSet).toHaveBeenCalledWith(
      expect.objectContaining({
        [STORAGE_KEYS.quoteCache]: expect.objectContaining({
          quotes: expect.objectContaining({
            sh600519: expect.objectContaining({
              code: '600519',
              changePct: 1.35,
            }),
          }),
        }),
      })
    );
  });

  it('throttles TAPEDOCK_SYNC_QUOTES message when quoteCache was updated within 5 seconds', async () => {
    const storageData: Record<string, unknown> = {
      [STORAGE_KEYS.settings]: {
        stealthMode: true,
        hoverWatchlistInStealth: true,
      },
      [STORAGE_KEYS.bossMode]: false,
      [STORAGE_KEYS.watchlist]: ['sh600519'],
      [STORAGE_KEYS.quoteCache]: {
        fetchedAt: Date.now(),
        quotes: {},
      },
    };
    const mock = setupChromeMock(storageData);
    const fetchSpy = vi.fn();
    globalThis.fetch = fetchSpy as unknown as typeof fetch;

    await import('../src/background/service-worker');
    mock.triggerMessage({ type: 'TAPEDOCK_SYNC_QUOTES' });
    await new Promise((r) => setTimeout(r, 30));

    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('refreshes quotes on TAPEDOCK_SYNC_QUOTES when quoteCache is older than 5 seconds', async () => {
    const storageData: Record<string, unknown> = {
      [STORAGE_KEYS.settings]: {
        stealthMode: true,
        hoverWatchlistInStealth: true,
      },
      [STORAGE_KEYS.bossMode]: false,
      [STORAGE_KEYS.watchlist]: ['sh600519'],
      [STORAGE_KEYS.quoteCache]: {
        fetchedAt: Date.now() - 10_000,
        quotes: {},
      },
    };
    const mock = setupChromeMock(storageData);
    const payload =
      'v_sh600519="1~贵州茅台~600519~1500.00~1480.00~1485.00~10000~5000~5000~1500.00~10~1499.90~20~1499.80~30~1499.70~40~1499.60~50~1500.10~10~1500.20~20~1500.30~30~1500.40~40~1500.50~50~~20261128143000~20.00~1.35~1510.00~1480.00~1500.00/10000/150000000~10000~15000~0.08~25.0~~1510.00~1480.00~2.03~18800~18800~8.5~1628.00~1332.00~1.1~~~1500.00~~~~~~~~~GP-A";';

    const fetchSpy = vi.fn(async () => {
      const buf = new TextEncoder().encode(payload).buffer;
      return {
        ok: true,
        status: 200,
        arrayBuffer: async () => buf,
      } as Response;
    });
    globalThis.fetch = fetchSpy as unknown as typeof fetch;

    await import('../src/background/service-worker');
    const sendResponse = mock.triggerMessage({ type: 'TAPEDOCK_SYNC_QUOTES' });
    await new Promise((r) => setTimeout(r, 40));

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(sendResponse).toHaveBeenCalledWith({ ok: true });
  });

  it('syncs floating ball quotes even when stealthMode is false and ignores unrelated UI setting changes', async () => {
    const storageData: Record<string, unknown> = {
      [STORAGE_KEYS.settings]: {
        stealthMode: false,
        hoverWatchlistInStealth: true,
        fontSize: 'md',
      },
      [STORAGE_KEYS.bossMode]: false,
      [STORAGE_KEYS.watchlist]: ['sh600519'],
    };
    const mock = setupChromeMock(storageData);
    const payload =
      'v_sh600519="1~贵州茅台~600519~1500.00~1480.00~1485.00~10000~5000~5000~1500.00~10~1499.90~20~1499.80~30~1499.70~40~1499.60~50~1500.10~10~1500.20~20~1500.30~30~1500.40~40~1500.50~50~~20261128143000~20.00~1.35~1510.00~1480.00~1500.00/10000/150000000~10000~15000~0.08~25.0~~1510.00~1480.00~2.03~18800~18800~8.5~1628.00~1332.00~1.1~~~1500.00~~~~~~~~~GP-A";';

    const fetchSpy = vi.fn(async () => {
      const buf = new TextEncoder().encode(payload).buffer;
      return {
        ok: true,
        status: 200,
        arrayBuffer: async () => buf,
      } as Response;
    });
    globalThis.fetch = fetchSpy as unknown as typeof fetch;

    await import('../src/background/service-worker');
    mock.triggerStartup();
    await new Promise((r) => setTimeout(r, 40));

    expect(mock.setTitle).toHaveBeenCalledWith({ title: '打开 TapeDock' });
    expect(fetchSpy).toHaveBeenCalledTimes(1);

    // Unrelated UI setting change (fontSize) should NOT trigger another background fetch
    fetchSpy.mockClear();
    mock.triggerStorageChange({
      [STORAGE_KEYS.settings]: {
        oldValue: { stealthMode: false, hoverWatchlistInStealth: true, fontSize: 'md' },
        newValue: { stealthMode: false, hoverWatchlistInStealth: true, fontSize: 'lg' },
      },
    });
    await new Promise((r) => setTimeout(r, 40));
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('continues syncing floating ball quoteCache even when bossMode is enabled', async () => {
    const storageData: Record<string, unknown> = {
      [STORAGE_KEYS.settings]: {
        stealthMode: false,
        hoverWatchlistInStealth: true,
      },
      [STORAGE_KEYS.bossMode]: true,
      [STORAGE_KEYS.watchlist]: ['sh600519'],
    };
    const mock = setupChromeMock(storageData);
    const payload =
      'v_sh600519="1~贵州茅台~600519~1500.00~1480.00~1485.00~10000~5000~5000~1500.00~10~1499.90~20~1499.80~30~1499.70~40~1499.60~50~1500.10~10~1500.20~20~1500.30~30~1500.40~40~1500.50~50~~20261128143000~20.00~1.35~1510.00~1480.00~1500.00/10000/150000000~10000~15000~0.08~25.0~~1510.00~1480.00~2.03~18800~18800~8.5~1628.00~1332.00~1.1~~~1500.00~~~~~~~~~GP-A";';

    globalThis.fetch = vi.fn(async () => {
      const buf = new TextEncoder().encode(payload).buffer;
      return { ok: true, status: 200, arrayBuffer: async () => buf } as Response;
    }) as unknown as typeof fetch;

    await import('../src/background/service-worker');
    mock.triggerStartup();
    await new Promise((r) => setTimeout(r, 40));

    expect(mock.setTitle).toHaveBeenCalledWith({ title: 'DevKit' });
    expect(mock.storageSet).toHaveBeenCalledWith(
      expect.objectContaining({
        [STORAGE_KEYS.quoteCache]: expect.objectContaining({
          quotes: expect.objectContaining({ sh600519: expect.objectContaining({ code: '600519' }) }),
        }),
      })
    );
  });

  it('re-reads existing daily trigger state after fetching quotes', async () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date('2026-11-27T10:30:00+08:00'));

      const storageData: Record<string, unknown> = {
        [STORAGE_KEYS.settings]: {
          stealthMode: false,
          hoverWatchlistInStealth: false,
          stealthNotificationMode: 'normal',
        },
        [STORAGE_KEYS.bossMode]: false,
        [STORAGE_KEYS.watchlist]: ['sh600519'],
        [STORAGE_KEYS.alerts]: [
          {
            id: 'r1',
            symbol: 'sh600519',
            condition: 'price_above',
            threshold: 1490,
            enabled: true,
          },
        ],
      };
      const mock = setupChromeMock(storageData);

      const payload =
        'v_sh600519="1~贵州茅台~600519~1500.00~1480.00~1485.00~10000~5000~5000~1500.00~10~1499.90~20~1499.80~30~1499.70~40~1499.60~50~1500.10~10~1500.20~20~1500.30~30~1500.40~40~1500.50~50~~20261127103000~20.00~1.35~1510.00~1480.00~1500.00/10000/150000000~10000~15000~0.08~25.0~~1510.00~1480.00~2.03~18800~18800~8.5~1628.00~1332.00~1.1~~~1500.00~~~~~~~~~GP-A";';

      globalThis.fetch = vi.fn(async () => {
        // Simulate a stored backup or rule update arriving during the quote request.
        storageData[STORAGE_KEYS.alerts] = [
          {
            id: 'r1',
            symbol: 'sh600519',
            condition: 'price_above',
            threshold: 1490,
            enabled: true,
            lastTriggeredDate: '2026-11-27',
          },
        ];
        const buf = new TextEncoder().encode(payload).buffer;
        return { ok: true, status: 200, arrayBuffer: async () => buf } as Response;
      }) as unknown as typeof fetch;

      await import('../src/background/service-worker');
      mock.triggerStartup();
      await vi.advanceTimersByTimeAsync(50);

      expect(chrome.notifications.create).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('ignores cached and previous-session quotes, then triggers once when a current quote arrives', async () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date('2026-11-30T10:00:00+08:00'));
      const rule = { id: 'daily', symbol: 'sh600519', condition: 'price_above', threshold: 100, enabled: true };
      const storageData: Record<string, unknown> = {
        [STORAGE_KEYS.settings]: { hoverWatchlistInStealth: true, stealthMode: false },
        [STORAGE_KEYS.watchlist]: ['sz000001'],
        [STORAGE_KEYS.alerts]: [rule],
        [STORAGE_KEYS.quoteCache]: {
          fetchedAt: Date.parse('2026-11-27T15:00:00+08:00'),
          quotes: { sh600519: { symbol: 'sh600519', price: 120, code: '600519', name: 'A',
            changePct: 3, quoteTimestampMs: Date.parse('2026-11-27T15:00:00+08:00') } },
        },
      };
      const mock = setupChromeMock(storageData);
      const row = (symbol: string, stamp: string) => {
        const fields = Array<string>(38).fill('0');
        Object.assign(fields, { 1: 'A', 2: symbol.slice(2), 3: '120', 30: stamp, 32: '3' });
        return `v_${symbol}="${fields.join('~')}";`;
      };
      globalThis.fetch = vi.fn()
        .mockResolvedValueOnce(new Response(row('sz000001', '20261130100000')))
        .mockResolvedValueOnce(new Response(row('sh600519', '20261127150000')))
        .mockResolvedValueOnce(new Response(row('sh600519', '20261130100000')))
        .mockResolvedValueOnce(new Response(row('sh600519', '20261130100000')));

      await import('../src/background/service-worker');
      const alarm = () => mock.onAlarm.mock.calls[0][0]({ name: 'tapedock-bg-poll' });
      alarm();
      await vi.advanceTimersByTimeAsync(50);
      alarm();
      await vi.advanceTimersByTimeAsync(50);
      expect(chrome.notifications.create).not.toHaveBeenCalled();
      expect(storageData[STORAGE_KEYS.alerts]).toEqual([rule]);

      alarm();
      await vi.advanceTimersByTimeAsync(50);
      expect(storageData[STORAGE_KEYS.alerts]).toEqual([{ ...rule, lastTriggeredDate: '2026-11-30' }]);
      expect(chrome.notifications.create).toHaveBeenCalledWith('tapedock-daily-2026-11-30', expect.any(Object));
      expect(chrome.runtime.sendMessage).toHaveBeenCalledWith({
        type: 'TAPEDOCK_ALERT_BANNERS',
        banners: [expect.objectContaining({ id: 'tapedock-daily-2026-11-30' })],
      });
      alarm();
      await vi.advanceTimersByTimeAsync(50);
      expect(chrome.notifications.create).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('mobile (no sidePanel) action click opens TapeDock tab', () => {
  const originalChrome = globalThis.chrome;
  const PAGE_URL = 'chrome-extension://abc/sidepanel.html';

  afterEach(() => {
    vi.resetModules();
    vi.restoreAllMocks();
    if (originalChrome === undefined) {
      delete (globalThis as { chrome?: typeof chrome }).chrome;
    } else {
      globalThis.chrome = originalChrome;
    }
  });

  function setupMinimalChrome(opts: {
    withSidePanel: boolean;
    query?: () => Promise<unknown[]>;
    getContexts?: () => Promise<unknown[]>;
  }) {
    let clickCb: (() => void) | undefined;
    const onClicked = vi.fn((cb: () => void) => {
      clickCb = cb;
    });
    const tabs = {
      query: vi.fn(opts.query ?? (async () => [])),
      create: vi.fn(async () => ({})),
      update: vi.fn(async () => ({})),
    };
    const windowsUpdate = vi.fn(async () => ({}));
    const setPanelBehavior = vi.fn(async () => {});
    const getContexts = opts.getContexts ? vi.fn(opts.getContexts) : undefined;
    const noopEvent = { addListener: vi.fn() };
    (globalThis as unknown as { chrome: unknown }).chrome = {
      runtime: {
        onInstalled: noopEvent,
        onStartup: noopEvent,
        onMessage: noopEvent,
        getURL: (p: string) => `chrome-extension://abc/${p}`,
        ...(getContexts ? { getContexts } : {}),
      },
      storage: {
        local: { get: vi.fn(async () => ({})), set: vi.fn(async () => {}) },
        onChanged: noopEvent,
      },
      action: { onClicked: { addListener: onClicked }, setBadgeText: vi.fn(async () => {}), setTitle: vi.fn(async () => {}) },
      tabs,
      windows: { update: windowsUpdate },
      ...(opts.withSidePanel ? { sidePanel: { setPanelBehavior } } : {}),
    };
    return { onClicked, tabs, windowsUpdate, setPanelBehavior, getContexts, click: () => clickCb?.() };
  }

  it('registers onClicked when sidePanel missing', async () => {
    const mock = setupMinimalChrome({ withSidePanel: false });
    await import('../src/background/service-worker');
    expect(mock.onClicked).toHaveBeenCalledTimes(1);
  });

  it('does not register onClicked when sidePanel present', async () => {
    const mock = setupMinimalChrome({ withSidePanel: true });
    await import('../src/background/service-worker');
    expect(mock.onClicked).not.toHaveBeenCalled();
  });

  it('focuses existing tab', async () => {
    const mock = setupMinimalChrome({
      withSidePanel: false,
      query: async () => [{ id: 7, windowId: 3, url: PAGE_URL }],
    });
    const sw = await import('../src/background/service-worker');
    await sw.openTapeDockTab();
    expect(mock.tabs.query).toHaveBeenCalledWith({ url: PAGE_URL });
    expect(mock.tabs.update).toHaveBeenCalledWith(7, { active: true });
    expect(mock.windowsUpdate).toHaveBeenCalledWith(3, { focused: true });
    expect(mock.tabs.create).not.toHaveBeenCalled();
  });

  it('creates tab when none open (via icon click)', async () => {
    const mock = setupMinimalChrome({ withSidePanel: false });
    await import('../src/background/service-worker');
    mock.click();
    await new Promise((r) => setTimeout(r, 10));
    expect(mock.tabs.create).toHaveBeenCalledWith({ url: PAGE_URL });
    expect(mock.tabs.update).not.toHaveBeenCalled();
  });

  it('falls back to create when query fails', async () => {
    const mock = setupMinimalChrome({
      withSidePanel: false,
      query: async () => {
        throw new Error('no permission');
      },
    });
    const sw = await import('../src/background/service-worker');
    await sw.openTapeDockTab();
    expect(mock.tabs.create).toHaveBeenCalledWith({ url: PAGE_URL });
  });

  it('ignores tabs.query results whose url is hidden (no tabs permission)', async () => {
    const mock = setupMinimalChrome({
      withSidePanel: false,
      query: async () => [{ id: 9, windowId: 1 }],
    });
    const sw = await import('../src/background/service-worker');
    await sw.openTapeDockTab();
    expect(mock.tabs.update).not.toHaveBeenCalled();
    expect(mock.tabs.create).toHaveBeenCalledWith({ url: PAGE_URL });
  });

  it('prefers runtime.getContexts to find the open tab', async () => {
    const mock = setupMinimalChrome({
      withSidePanel: false,
      getContexts: async () => [{ tabId: 12, windowId: 4 }],
    });
    const sw = await import('../src/background/service-worker');
    await sw.openTapeDockTab();
    expect(mock.getContexts).toHaveBeenCalledWith({ contextTypes: ['TAB'], documentUrls: [PAGE_URL] });
    expect(mock.tabs.query).not.toHaveBeenCalled();
    expect(mock.tabs.update).toHaveBeenCalledWith(12, { active: true });
    expect(mock.tabs.create).not.toHaveBeenCalled();
  });

  it('creates tab when tabs.update fails (tab closed concurrently)', async () => {
    const mock = setupMinimalChrome({
      withSidePanel: false,
      getContexts: async () => [{ tabId: 12, windowId: 4 }],
    });
    mock.tabs.update.mockRejectedValueOnce(new Error('No tab with id'));
    const sw = await import('../src/background/service-worker');
    await sw.openTapeDockTab();
    expect(mock.tabs.create).toHaveBeenCalledWith({ url: PAGE_URL });
  });

  it('treats Android with a sidePanel stub as mobile: registers onClicked and disables panel-on-click', async () => {
    vi.spyOn(globalThis.navigator, 'userAgent', 'get').mockReturnValue(
      'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 Chrome/130 Mobile Safari/537.36 EdgA/130'
    );
    const mock = setupMinimalChrome({ withSidePanel: true });
    const onInstalledCbs: Array<() => void> = [];
    (chrome.runtime.onInstalled as unknown as { addListener: (cb: () => void) => void }).addListener = (cb) => {
      onInstalledCbs.push(cb);
    };
    await import('../src/background/service-worker');
    expect(mock.onClicked).toHaveBeenCalledTimes(1);
    onInstalledCbs.forEach((cb) => cb());
    await new Promise((r) => setTimeout(r, 10));
    expect(mock.setPanelBehavior).toHaveBeenCalledWith({ openPanelOnActionClick: false });
    expect(mock.setPanelBehavior).not.toHaveBeenCalledWith({ openPanelOnActionClick: true });
  });
});
