import type { ColorScheme, QuoteItem } from '../types/market';
import { normalizeExternalUrl } from './devkit';

export const ALERT_BANNERS_MESSAGE = 'TAPEDOCK_ALERT_BANNERS';

export interface AlertBanner {
  id: string;
  message: string;
}

export function broadcastAlertBanners(banners: AlertBanner[]): void {
  if (!chrome.runtime?.sendMessage) return;
  void chrome.runtime.sendMessage({ type: ALERT_BANNERS_MESSAGE, banners }).catch(() => {
    // No open extension page to receive a banner.
  });
}

export function subscribeAlertBanners(onBanners: (banners: AlertBanner[]) => void): () => void {
  if (typeof chrome === 'undefined' || !chrome.runtime?.onMessage) return () => {};
  const listener = (message: { type?: string; banners?: AlertBanner[] } | null, sender: chrome.runtime.MessageSender) => {
    if (sender.id === chrome.runtime.id && message?.type === ALERT_BANNERS_MESSAGE && Array.isArray(message.banners)) {
      onBanners(message.banners);
    }
  };
  chrome.runtime.onMessage.addListener(listener);
  return () => chrome.runtime.onMessage.removeListener(listener);
}

export function updateActionBadge(
  quote: QuoteItem | undefined,
  options: {
    enabled: boolean;
    hidden: boolean;
    stealthMode: boolean;
    colorScheme: ColorScheme;
    thresholdPct?: number;
  }
): void {
  if (typeof chrome === 'undefined' || !chrome.action?.setBadgeText) return;

  if (!options.enabled || options.hidden || !quote || !Number.isFinite(quote.changePct)) {
    void chrome.action.setBadgeText({ text: '' });
    return;
  }

  const pct = quote.changePct;
  const abs = Math.abs(pct);
  if (options.thresholdPct && options.thresholdPct > 0 && abs < options.thresholdPct) {
    void chrome.action.setBadgeText({ text: '' });
    return;
  }

  const sign = pct > 0 ? '+' : pct < 0 ? '-' : '';
  const text = abs >= 10 ? `${sign}${abs.toFixed(0)}` : `${sign}${abs.toFixed(1)}`;

  let bgColor = '#6b7280';
  if (!options.stealthMode) {
    if (pct > 0) {
      bgColor = options.colorScheme === 'intl' ? '#16a34a' : '#dc2626';
    } else if (pct < 0) {
      bgColor = options.colorScheme === 'intl' ? '#dc2626' : '#16a34a';
    }
  }

  void chrome.action.setBadgeText({ text });
  if (chrome.action.setBadgeBackgroundColor) {
    void chrome.action.setBadgeBackgroundColor({ color: bgColor });
  }
}

export function updateActionTitle(disguised: boolean): void {
  if (typeof chrome === 'undefined' || !chrome.action?.setTitle) return;
  void chrome.action.setTitle({
    title: disguised ? 'DevKit' : '打开 TapeDock',
  });
}

export function openExternalTab(url: string): boolean {
  const normalized = normalizeExternalUrl(url);
  if (!normalized) return false;
  if (typeof chrome !== 'undefined' && chrome.tabs?.create) {
    void chrome.tabs.create({ url: normalized });
    return true;
  }
  if (typeof window !== 'undefined' && typeof window.open === 'function') {
    window.open(normalized, '_blank', 'noopener,noreferrer');
    return true;
  }
  return false;
}

export function sendDesktopNotification(id: string, title: string, message: string): void {
  if (typeof chrome === 'undefined' || !chrome.notifications?.create) return;
  try {
    chrome.notifications.create(id, {
      type: 'basic',
      iconUrl: chrome.runtime?.getURL ? chrome.runtime.getURL('icons/icon-128.png') : 'icons/icon-128.png',
      title,
      message,
    });
  } catch {
    // ignore notification errors in unsupported environments
  }
}
