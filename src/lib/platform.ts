/**
 * Runtime environment detection for desktop side panel vs. mobile (Android Edge) tab usage.
 */

export interface PlatformEnv {
  hasSidePanel?: boolean;
  coarsePointer?: boolean;
  userAgent?: string;
}

export function isAndroidUserAgent(userAgent = globalThis.navigator?.userAgent ?? ''): boolean {
  return /Android/i.test(userAgent);
}

/**
 * Whether a real side panel is usable. Android Edge may expose a no-op
 * chrome.sidePanel stub, so Android is always treated as "no side panel".
 */
export function hasSidePanel(userAgent = globalThis.navigator?.userAgent ?? ''): boolean {
  if (isAndroidUserAgent(userAgent)) return false;
  return typeof chrome !== 'undefined' && typeof chrome?.sidePanel?.setPanelBehavior === 'function';
}

function detectCoarsePointer(): boolean {
  try {
    return Boolean(globalThis.matchMedia?.('(pointer: coarse)').matches);
  } catch {
    return false;
  }
}

export function isMobileRuntime(env: PlatformEnv = {}): boolean {
  const ua = env.userAgent ?? globalThis.navigator?.userAgent ?? '';
  const sidePanel = env.hasSidePanel ?? hasSidePanel(ua);
  const coarse = env.coarsePointer ?? detectCoarsePointer();
  return !sidePanel || coarse || isAndroidUserAgent(ua);
}

export function applyPlatformDataset(root?: HTMLElement, env?: PlatformEnv): void {
  const target = root ?? (typeof document !== 'undefined' ? document.documentElement : undefined);
  if (!target) return;
  if (isMobileRuntime(env)) {
    target.dataset.mobile = '1';
  } else {
    delete target.dataset.mobile;
  }
}
