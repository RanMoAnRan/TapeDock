import { afterEach, describe, expect, it } from 'vitest';
import { applyPlatformDataset, hasSidePanel, isAndroidUserAgent, isMobileRuntime } from '../src/lib/platform';

const DESKTOP_UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/130 Safari/537.36 Edg/130';
const ANDROID_UA = 'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 Chrome/130 Mobile Safari/537.36 EdgA/130';

describe('platform detection', () => {
  const originalChrome = globalThis.chrome;

  afterEach(() => {
    if (originalChrome === undefined) {
      delete (globalThis as { chrome?: typeof chrome }).chrome;
    } else {
      globalThis.chrome = originalChrome;
    }
  });

  it('desktop with side panel and fine pointer → false', () => {
    expect(isMobileRuntime({ hasSidePanel: true, coarsePointer: false, userAgent: DESKTOP_UA })).toBe(false);
  });

  it('no side panel → true', () => {
    expect(isMobileRuntime({ hasSidePanel: false, coarsePointer: false, userAgent: DESKTOP_UA })).toBe(true);
  });

  it('coarse pointer counts as mobile', () => {
    expect(isMobileRuntime({ hasSidePanel: true, coarsePointer: true, userAgent: DESKTOP_UA })).toBe(true);
  });

  it('Android UA → true', () => {
    expect(isMobileRuntime({ hasSidePanel: true, coarsePointer: false, userAgent: ANDROID_UA })).toBe(true);
  });

  it('no chrome global: hasSidePanel is false and nothing throws', () => {
    delete (globalThis as { chrome?: typeof chrome }).chrome;
    expect(hasSidePanel()).toBe(false);
    expect(() => isMobileRuntime()).not.toThrow();
    expect(isMobileRuntime()).toBe(true);
  });

  it('hasSidePanel detects chrome.sidePanel.setPanelBehavior', () => {
    (globalThis as unknown as { chrome: unknown }).chrome = { sidePanel: { setPanelBehavior: () => {} } };
    expect(hasSidePanel()).toBe(true);
    (globalThis as unknown as { chrome: unknown }).chrome = {};
    expect(hasSidePanel()).toBe(false);
  });

  it('hasSidePanel is false on Android even if a sidePanel stub exists', () => {
    (globalThis as unknown as { chrome: unknown }).chrome = { sidePanel: { setPanelBehavior: () => {} } };
    expect(hasSidePanel(ANDROID_UA)).toBe(false);
    expect(hasSidePanel(DESKTOP_UA)).toBe(true);
    expect(isAndroidUserAgent(ANDROID_UA)).toBe(true);
    expect(isAndroidUserAgent(DESKTOP_UA)).toBe(false);
  });

  it('applyPlatformDataset sets and removes data-mobile', () => {
    const root = { dataset: {} as DOMStringMap } as HTMLElement;
    delete (globalThis as { chrome?: typeof chrome }).chrome;
    applyPlatformDataset(root);
    expect(root.dataset.mobile).toBe('1');

    (globalThis as unknown as { chrome: unknown }).chrome = { sidePanel: { setPanelBehavior: () => {} } };
    applyPlatformDataset(root, { coarsePointer: false, userAgent: DESKTOP_UA });
    expect(root.dataset.mobile).toBeUndefined();
  });
});
