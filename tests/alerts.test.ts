import { describe, it, expect } from 'vitest';
import { evaluateAlerts, resolveAlertNotification } from '../src/lib/alerts';
import type { AlertRule, QuoteItem } from '../src/types/market';

const sampleQuote: QuoteItem = {
  symbol: 'sh600519',
  code: '600519',
  name: '贵州茅台',
  price: 1500,
  prevClose: 1450,
  open: 1460,
  high: 1505,
  low: 1455,
  change: 50,
  changePct: 3.45,
  volume: 1000,
  amount: 10000,
  quoteTimeText: '2026-11-25 14:30:00',
  quoteTimestampMs: Date.parse('2026-11-25T14:30:00+08:00'),
  priceDecimals: 2,
};

describe('evaluateAlerts', () => {
  it('triggers matching rules once per trading day and skips disabled or already triggered rules', () => {
    const rules: AlertRule[] = [
      { id: 'r1', symbol: 'sh600519', condition: 'price_above', threshold: 1490, enabled: true },
      { id: 'r2', symbol: 'sh600519', condition: 'pct_above', threshold: 3, enabled: true, lastTriggeredDate: '2026-11-25' },
      { id: 'r3', symbol: 'sh600519', condition: 'price_below', threshold: 1400, enabled: true },
      { id: 'r4', symbol: 'sh600519', condition: 'price_above', threshold: 1400, enabled: false },
    ];

    const { triggered, nextRules } = evaluateAlerts(rules, { sh600519: sampleQuote }, '2026-11-25');
    expect(triggered).toHaveLength(1);
    expect(triggered[0].rule.id).toBe('r1');
    expect(triggered[0].message).toContain('贵州茅台');
    expect(nextRules[0].lastTriggeredDate).toBe('2026-11-25');

    // Second run same day must not re-trigger
    const second = evaluateAlerts(nextRules, { sh600519: sampleQuote }, '2026-11-25');
    expect(second.triggered).toHaveLength(0);
  });

  it('does not trigger price_below when quote price is 0 (suspended/unopened)', () => {
    const rules: AlertRule[] = [
      { id: 'r1', symbol: 'sh600519', condition: 'price_below', threshold: 1400, enabled: true },
    ];
    const zeroQuote = { ...sampleQuote, price: 0 };
    const { triggered } = evaluateAlerts(rules, { sh600519: zeroQuote }, '2026-11-25');
    expect(triggered).toHaveLength(0);
  });

  it('ignores missing and previous-day quote timestamps without consuming the daily trigger', () => {
    const rules: AlertRule[] = [
      { id: 'r1', symbol: 'sh600519', condition: 'price_above', threshold: 1400, enabled: true },
    ];
    for (const quoteTimestampMs of [null, Date.parse('2026-11-24T15:00:00+08:00')]) {
      const { triggered, nextRules } = evaluateAlerts(rules, {
        sh600519: { ...sampleQuote, quoteTimestampMs },
      }, '2026-11-25');
      expect(triggered).toEqual([]);
      expect(nextRules).toBe(rules);
    }
  });

  it('silences alerts in bossMode and disguises/silences them in stealthMode', () => {
    const rules: AlertRule[] = [
      { id: 'r1', symbol: 'sh600519', condition: 'price_above', threshold: 1490, enabled: true },
    ];
    const { triggered } = evaluateAlerts(rules, { sh600519: sampleQuote }, '2026-11-25');
    const item = triggered[0];

    expect(
      resolveAlertNotification(item, {
        bossMode: true,
        stealthMode: false,
        stealthNotificationMode: 'normal',
      })
    ).toBeNull();

    expect(
      resolveAlertNotification(item, {
        bossMode: false,
        stealthMode: true,
        stealthNotificationMode: 'silent',
      })
    ).toBeNull();

    const disguised = resolveAlertNotification(item, {
      bossMode: false,
      stealthMode: true,
      stealthNotificationMode: 'disguised',
    });
    expect(disguised).not.toBeNull();
    expect(disguised!.title).toBe('Task Monitor · 600519');
    expect(disguised!.message).not.toContain('贵州茅台');
  });
});
