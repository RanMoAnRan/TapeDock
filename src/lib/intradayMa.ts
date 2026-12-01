import type { DailyCandle } from '../types/market';

export interface IntradayDailyMas {
  ma5: number | null;
  ma7: number | null;
  ma10: number | null;
}

function normalizeDate(raw: string): string {
  const digits = raw.replace(/[^0-9]/g, '');
  if (digits.length === 8) {
    return `${digits.slice(0, 4)}-${digits.slice(4, 6)}-${digits.slice(6, 8)}`;
  }
  return raw;
}

function trailingSma(values: number[], period: number): number | null {
  if (values.length < period) return null;
  let sum = 0;
  for (let i = values.length - period; i < values.length; i++) {
    sum += values[i];
  }
  return sum / period;
}

/**
 * Computes live 5 / 7 / 10-day moving averages for the intraday chart
 * using recent daily closes plus today's latest intraday/live price.
 */
export function computeIntradayDailyMas(
  candles: DailyCandle[] | undefined,
  intradayDate: string,
  livePrice?: number
): IntradayDailyMas {
  if (!candles || candles.length === 0) {
    return { ma5: null, ma7: null, ma10: null };
  }

  const closes = candles.map((c) => c.close);
  const todayIso = normalizeDate(intradayDate);
  const lastDate = candles[candles.length - 1]?.date ?? '';

  if (livePrice && Number.isFinite(livePrice) && livePrice > 0) {
    if (todayIso && lastDate === todayIso) {
      closes[closes.length - 1] = livePrice;
    } else if (todayIso && todayIso > lastDate) {
      closes.push(livePrice);
    }
  }

  return {
    ma5: trailingSma(closes, 5),
    ma7: trailingSma(closes, 7),
    ma10: trailingSma(closes, 10),
  };
}
