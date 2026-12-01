import type { QuoteItem } from '../types/market';

export function formatPrice(val: number, decimals = 2): string {
  if (!Number.isFinite(val) || val === 0) return '--';
  return val.toFixed(decimals);
}

export function formatSigned(val: number, suffix = '', decimals = 2): string {
  if (!Number.isFinite(val)) return '--';
  const rounded = Number(val.toFixed(decimals));
  if (rounded === 0) return `${(0).toFixed(decimals)}${suffix}`;
  const sign = rounded > 0 ? '+' : '';
  return `${sign}${val.toFixed(decimals)}${suffix}`;
}

export function formatVolume(hands: number): string {
  if (!Number.isFinite(hands) || hands <= 0) return '--';
  if (hands >= 100_000_000) return `${(hands / 100_000_000).toFixed(2)}亿手`;
  if (hands >= 10_000) return `${(hands / 10_000).toFixed(2)}万手`;
  return `${Math.round(hands)}手`;
}

/** Tencent amount field is in 万元 (10,000 RMB) */
export function formatAmountWan(wan: number): string {
  if (!Number.isFinite(wan) || wan <= 0) return '--';
  if (wan >= 10_000) return `${(wan / 10_000).toFixed(2)}亿`;
  return `${wan.toFixed(1)}万`;
}

/** Format combined Shanghai + Shenzhen turnover (input in 万元) */
export function formatMarketTurnoverWan(totalWan: number): string {
  if (!Number.isFinite(totalWan) || totalWan <= 0) return '--';
  const yi = totalWan / 10_000;
  if (yi >= 10_000) return `${(yi / 10_000).toFixed(2)}万亿`;
  return `${Math.round(yi)}亿`;
}

/** Format market turnover amount in RMB yuan (元) */
export function formatTurnoverYuan(yuan: number | null | undefined): string {
  if (yuan === null || yuan === undefined || !Number.isFinite(yuan) || yuan <= 0) return '--';
  const yi = yuan / 1e8;
  if (yi >= 10_000) return `${(yi / 10_000).toFixed(2)}万亿`;
  if (yi >= 100) return `${Math.round(yi)}亿`;
  if (yi >= 1) return `${yi.toFixed(1)}亿`;
  return `${Math.round(yuan / 1e4)}万`;
}

/** Format signed turnover delta in RMB yuan (元), e.g. +1680亿, -920亿, +1.15万亿 */
export function formatSignedTurnoverDeltaYuan(deltaYuan: number | null | undefined): string {
  if (deltaYuan === null || deltaYuan === undefined || !Number.isFinite(deltaYuan)) return '--';
  const abs = Math.abs(deltaYuan);
  if (abs < 1e4) return '0万';
  const sign = deltaYuan > 0 ? '+' : '-';
  const yi = abs / 1e8;
  if (yi >= 10_000) return `${sign}${(yi / 10_000).toFixed(2)}万亿`;
  if (yi >= 100) return `${sign}${Math.round(yi)}亿`;
  if (yi >= 1) return `${sign}${yi.toFixed(1)}亿`;
  return `${sign}${Math.round(abs / 1e4)}万`;
}

export function formatCapYi(yi: number | null | undefined): string {
  if (yi === null || yi === undefined || !Number.isFinite(yi) || yi <= 0) return '--';
  if (yi >= 10_000) return `${(yi / 10_000).toFixed(2)}万亿`;
  return `${yi.toFixed(1)}亿`;
}

export function formatNullableNumber(
  val: number | null | undefined,
  suffix = '',
  decimals = 2
): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return '--';
  return `${val.toFixed(decimals)}${suffix}`;
}

export function formatTimeShort(tsMs: number | null): string {
  if (!tsMs) return '--:--:--';
  const d = new Date(tsMs);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

export function getTrendClass(changePct: number): 'up' | 'down' | 'flat' {
  if (!Number.isFinite(changePct) || changePct === 0) return 'flat';
  return changePct > 0 ? 'up' : 'down';
}

export type PriceLimitState = 'limit_up' | 'limit_down' | null;

export function getPriceLimitState(quote?: QuoteItem): PriceLimitState {
  if (!quote || quote.kind === 'index' || quote.price <= 0) return null;
  if (quote.limitUp && quote.limitUp > 0 && quote.price >= quote.limitUp - 1e-4) {
    return 'limit_up';
  }
  if (quote.limitDown && quote.limitDown > 0 && quote.price <= quote.limitDown + 1e-4) {
    return 'limit_down';
  }
  return null;
}
