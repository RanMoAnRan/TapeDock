import type { AppSettings, QuoteItem, StockSymbol } from '../types/market';
import { fetchTencentBatchQuotes } from '../providers/tencent';
import { evaluateAlerts, resolveAlertNotification } from '../lib/alerts';
import {
  broadcastAlertBanners,
  sendDesktopNotification,
  updateActionBadge,
  updateActionTitle,
  type AlertBanner,
} from '../lib/extensionApi';
import { getMarketStatus, getShanghaiDateStr } from '../lib/marketHours';
import { hasSidePanel } from '../lib/platform';
import {
  loadAlerts,
  loadBossMode,
  loadQuoteCache,
  loadSettings,
  loadWatchlist,
  updateAlertRules,
  saveBossMode,
  persistQuoteUpdates,
  STORAGE_KEYS,
} from '../lib/storage';

const BG_POLL_ALARM = 'tapedock-bg-poll';
const BOSS_COMMAND = 'toggle-boss-mode';
const SYNC_QUOTES_MESSAGE = 'TAPEDOCK_SYNC_QUOTES';
const SYNC_QUOTES_THROTTLE_MS = 5_000;

let inFlightTick: Promise<void> | null = null;
let forceTickPending = false;

function didBackgroundSettingsChange(
  oldVal?: Partial<AppSettings>,
  newVal?: Partial<AppSettings>
): boolean {
  if (!oldVal || !newVal) return true;
  return (
    oldVal.stealthMode !== newVal.stealthMode ||
    oldVal.hoverWatchlistInStealth !== newVal.hoverWatchlistInStealth ||
    oldVal.badgeSymbol !== newVal.badgeSymbol ||
    oldVal.badgeAlertThresholdPct !== newVal.badgeAlertThresholdPct ||
    oldVal.colorScheme !== newVal.colorScheme
  );
}

async function configureSidePanel() {
  if (!chrome?.sidePanel?.setPanelBehavior) return;
  if (hasSidePanel()) {
    await chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });
    return;
  }
  // Mobile stub: make sure the icon click reaches action.onClicked instead
  try {
    await chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: false });
  } catch {
    // ignore on unsupported mobile builds
  }
}

/**
 * Mobile fallback (e.g. Android Edge has no side panel): open the TapeDock page
 * in a tab, or focus the already-open one.
 */
async function findTapeDockTab(url: string): Promise<{ tabId: number; windowId?: number } | null> {
  // Preferred: runtime.getContexts needs no permissions (Chromium 116+)
  if (typeof chrome.runtime?.getContexts === 'function') {
    try {
      const contexts = await chrome.runtime.getContexts({
        contextTypes: ['TAB' as chrome.runtime.ContextType],
        documentUrls: [url],
      });
      const match = contexts.find((c) => typeof c.tabId === 'number' && c.tabId >= 0);
      if (match) {
        return { tabId: match.tabId, windowId: match.windowId >= 0 ? match.windowId : undefined };
      }
      return null;
    } catch {
      // fall through to tabs.query
    }
  }
  if (chrome.tabs?.query) {
    try {
      const tabs = (await chrome.tabs.query({ url })) ?? [];
      // Without the "tabs" permission url may be hidden; only trust an explicit match
      const match = tabs.find((t) => typeof t.id === 'number' && t.id >= 0 && t.url?.startsWith(url));
      if (match?.id !== undefined) {
        return {
          tabId: match.id,
          windowId: typeof match.windowId === 'number' && match.windowId >= 0 ? match.windowId : undefined,
        };
      }
    } catch {
      // ignore
    }
  }
  return null;
}

export async function openTapeDockTab(): Promise<void> {
  const url = chrome.runtime.getURL('sidepanel.html');
  const existing = await findTapeDockTab(url);
  if (existing) {
    try {
      await chrome.tabs.update(existing.tabId, { active: true });
      if (existing.windowId !== undefined && chrome.windows?.update) {
        try {
          await chrome.windows.update(existing.windowId, { focused: true });
        } catch {
          // windows API may be unavailable on mobile
        }
      }
      return;
    } catch {
      // tab may have closed concurrently; fall back to create
    }
  }
  await chrome.tabs.create({ url });
}

if (!hasSidePanel() && chrome?.action?.onClicked) {
  chrome.action.onClicked.addListener(() => {
    void openTapeDockTab();
  });
}

async function ensureAlarmScheduled() {
  if (!chrome?.alarms?.create) return;
  const existing = await chrome.alarms.get(BG_POLL_ALARM);
  if (!existing) {
    chrome.alarms.create(BG_POLL_ALARM, { periodInMinutes: 0.5 });
  }
}

async function executeBackgroundTick(forceBadgeSync = false) {
  try {
    const now = new Date();
    const isTrading = getMarketStatus(now) === 'trading';
    if (!isTrading && !forceBadgeSync) return;

    const [settings, alerts, bossMode] = await Promise.all([
      loadSettings(),
      loadAlerts(),
      loadBossMode(),
    ]);

    updateActionTitle(bossMode || settings.stealthMode);

    if (bossMode) {
      updateActionBadge(undefined, {
        enabled: false,
        hidden: true,
        stealthMode: settings.stealthMode,
        colorScheme: settings.colorScheme,
      });
    }

    const floatingBallEnabled = settings.hoverWatchlistInStealth;
    if (bossMode && !floatingBallEnabled) {
      return;
    }

    const [watchlist, quoteCache] = floatingBallEnabled
      ? await Promise.all([loadWatchlist(), loadQuoteCache()])
      : [[], null];

    const todayStr = getShanghaiDateStr(now);
    const symbols = new Set<StockSymbol>();
    if (!bossMode && settings.badgeSymbol) {
      symbols.add(settings.badgeSymbol.toLowerCase());
    }
    if (floatingBallEnabled) {
      for (const sym of watchlist) {
        symbols.add(sym.toLowerCase());
      }
    }
    if (!bossMode && isTrading) {
      for (const rule of alerts) {
        if (rule.enabled && rule.lastTriggeredDate !== todayStr) {
          symbols.add(rule.symbol.toLowerCase());
        }
      }
    }

    if (symbols.size === 0) {
      if (!bossMode) {
        updateActionBadge(undefined, {
          enabled: false,
          hidden: false,
          stealthMode: settings.stealthMode,
          colorScheme: settings.colorScheme,
        });
      }
      return;
    }

    const items = await fetchTencentBatchQuotes(Array.from(symbols));
    const freshQuotes: Record<StockSymbol, QuoteItem> = {};
    for (const item of items) {
      freshQuotes[item.symbol] = item;
    }

    // A cache write error must not prevent price alerts.
    const cacheWrite = floatingBallEnabled
      ? persistQuoteUpdates(items, Date.now(), watchlist).catch(() => {})
      : Promise.resolve();
    try {
      if (bossMode) return;

      const pinnedQuote = settings.badgeSymbol
        ? freshQuotes[settings.badgeSymbol] ?? quoteCache?.quotes[settings.badgeSymbol]
        : undefined;
      updateActionBadge(pinnedQuote, {
        enabled: Boolean(settings.badgeSymbol),
        hidden: false,
        stealthMode: settings.stealthMode,
        colorScheme: settings.colorScheme,
        thresholdPct: settings.badgeAlertThresholdPct,
      });

      if (isTrading && alerts.length > 0) {
        // Re-read rules and privacy settings after the network request; the panel may have edited them.
        const [latestSettings, latestBossMode] = await Promise.all([
          loadSettings(),
          loadBossMode(),
        ]);
        if (latestBossMode) return;
        let triggered: ReturnType<typeof evaluateAlerts>['triggered'] = [];
        await updateAlertRules((latestAlerts) => {
          const receivedAt = new Date();
          if (getMarketStatus(receivedAt) !== 'trading' || getShanghaiDateStr(receivedAt) !== todayStr) {
            return latestAlerts;
          }
          const evaluated = evaluateAlerts(latestAlerts, freshQuotes, todayStr);
          triggered = evaluated.triggered;
          return evaluated.nextRules;
        });
        if (triggered.length > 0) {
          const banners: AlertBanner[] = [];
          for (const item of triggered) {
            const payload = resolveAlertNotification(item, {
              bossMode: latestBossMode,
              stealthMode: latestSettings.stealthMode,
              stealthNotificationMode: latestSettings.stealthNotificationMode,
            });
            if (payload) {
              const id = `tapedock-${item.rule.id}-${todayStr}`;
              sendDesktopNotification(id, payload.title, payload.message);
              banners.push({ id, message: payload.message });
            }
          }
          if (banners.length > 0) broadcastAlertBanners(banners);
        }
      }
    } finally {
      await cacheWrite;
    }
  } catch {
    // Background polling failures are silent; next alarm tick will retry
  }
}

async function runBackgroundTick(forceBadgeSync = false, rerunIfBusy = false): Promise<void> {
  if (inFlightTick) {
    forceTickPending ||= rerunIfBusy;
    await inFlightTick;
    return;
  }
  const promise = (async () => {
    await executeBackgroundTick(forceBadgeSync);
    while (forceTickPending) {
      forceTickPending = false;
      await executeBackgroundTick(true);
    }
  })().finally(() => {
    if (inFlightTick === promise) {
      inFlightTick = null;
    }
  });
  inFlightTick = promise;
  await promise;
}

chrome.runtime.onInstalled.addListener(() => {
  void configureSidePanel();
  void ensureAlarmScheduled();
  void runBackgroundTick(true);
});

chrome.runtime.onStartup.addListener(() => {
  void configureSidePanel();
  void ensureAlarmScheduled();
  void runBackgroundTick(true);
});

if (chrome?.alarms?.onAlarm) {
  chrome.alarms.onAlarm.addListener((alarm) => {
    if (alarm.name === BG_POLL_ALARM) {
      void runBackgroundTick(false);
    }
  });
}

if (chrome?.commands?.onCommand) {
  chrome.commands.onCommand.addListener((command) => {
    if (command === BOSS_COMMAND) {
      void (async () => {
        const cur = await loadBossMode();
        await saveBossMode(!cur);
      })();
    }
  });
}

if (chrome?.storage?.onChanged) {
  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName !== 'local') return;
    const settingsChange = changes[STORAGE_KEYS.settings];
    const shouldSyncSettings =
      Boolean(settingsChange) &&
      didBackgroundSettingsChange(
        settingsChange?.oldValue as Partial<AppSettings> | undefined,
        settingsChange?.newValue as Partial<AppSettings> | undefined
      );
    if (
      shouldSyncSettings ||
      changes[STORAGE_KEYS.bossMode] ||
      changes[STORAGE_KEYS.watchlist]
    ) {
      void runBackgroundTick(true, true);
    }
  });
}

if (chrome?.runtime?.onMessage) {
  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (
      message &&
      typeof message === 'object' &&
      (message as { type?: unknown }).type === SYNC_QUOTES_MESSAGE
    ) {
      void (async () => {
        try {
          const cache = await loadQuoteCache();
          if (!cache || Date.now() - cache.fetchedAt >= SYNC_QUOTES_THROTTLE_MS) {
            await runBackgroundTick(true);
          }
          sendResponse({ ok: true });
        } catch {
          sendResponse({ ok: false });
        }
      })();
      return true;
    }
    return undefined;
  });
}
