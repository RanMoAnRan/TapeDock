import type {
  AlertCondition,
  AlertRule,
  QuoteItem,
  StealthNotificationMode,
  StockSymbol,
} from '../types/market';
import { formatPrice, formatSigned } from './format';
import { getShanghaiDateStr } from './marketHours';

export interface TriggeredAlert {
  rule: AlertRule;
  quote: QuoteItem;
  title: string;
  message: string;
}

export function formatAlertCondition(
  condition: AlertCondition,
  threshold: number,
  decimals = 2
): string {
  switch (condition) {
    case 'price_above':
      return `价格 ≥ ${threshold.toFixed(decimals)}`;
    case 'price_below':
      return `价格 ≤ ${threshold.toFixed(decimals)}`;
    case 'pct_above':
      return `涨幅 ≥ +${Math.abs(threshold).toFixed(2)}%`;
    case 'pct_below':
      return `跌幅 ≤ -${Math.abs(threshold).toFixed(2)}%`;
  }
}

export function evaluateAlerts(
  rules: AlertRule[],
  quotes: Record<StockSymbol, QuoteItem>,
  todayDateStr: string
): { triggered: TriggeredAlert[]; nextRules: AlertRule[] } {
  const triggered: TriggeredAlert[] = [];
  let changed = false;

  const nextRules = rules.map((rule) => {
    if (!rule.enabled || rule.lastTriggeredDate === todayDateStr) {
      return rule;
    }

    const quote = quotes[rule.symbol];
    if (
      !quote ||
      !Number.isFinite(quote.price) ||
      quote.price <= 0 ||
      quote.quoteTimestampMs === null ||
      !Number.isFinite(quote.quoteTimestampMs)
    ) {
      return rule;
    }
    const quoteDate = new Date(quote.quoteTimestampMs);
    if (!Number.isFinite(quoteDate.getTime()) || getShanghaiDateStr(quoteDate) !== todayDateStr) {
      return rule;
    }

    let hit = false;
    if (rule.condition === 'price_above') {
      hit = quote.price >= rule.threshold;
    } else if (rule.condition === 'price_below') {
      hit = quote.price <= rule.threshold;
    } else if (rule.condition === 'pct_above') {
      hit = quote.changePct >= Math.abs(rule.threshold);
    } else if (rule.condition === 'pct_below') {
      hit = quote.changePct <= -Math.abs(rule.threshold);
    }

    if (!hit) return rule;

    changed = true;
    const updated: AlertRule = { ...rule, lastTriggeredDate: todayDateStr };
    const decimals = quote.priceDecimals ?? 2;
    const condText = formatAlertCondition(rule.condition, rule.threshold, decimals);
    triggered.push({
      rule: updated,
      quote,
      title: `TapeDock 预警 · ${quote.name}`,
      message: `${quote.name}(${quote.code}) 现价 ${formatPrice(quote.price, decimals)} (${formatSigned(quote.changePct, '%')})，已触发「${condText}」`,
    });
    return updated;
  });

  return {
    triggered,
    nextRules: changed ? nextRules : rules,
  };
}

export function resolveAlertNotification(
  item: TriggeredAlert,
  options: {
    bossMode: boolean;
    stealthMode: boolean;
    stealthNotificationMode: StealthNotificationMode;
  }
): { title: string; message: string } | null {
  if (options.bossMode) return null;

  if (options.stealthMode) {
    if (options.stealthNotificationMode === 'silent') {
      return null;
    }
    if (options.stealthNotificationMode === 'disguised') {
      return {
        title: `Task Monitor · ${item.quote.code}`,
        message: `指标 ${item.quote.code} 达到阈值 (${formatSigned(item.quote.changePct, '%')})`,
      };
    }
  }

  return {
    title: item.title,
    message: item.message,
  };
}
