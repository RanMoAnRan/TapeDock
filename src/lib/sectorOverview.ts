import type {
  MarketStatus,
  SectorDayChange,
  SectorOverviewItem,
  SectorPreset,
  SectorQuoteItem,
  SectorSortMode,
} from '../types/market';

export function computeSectorStreakDays(
  history: readonly SectorDayChange[],
  liveChangePct: number | null,
  options: {
    todayDate: string;
    marketStatus: MarketStatus;
    liveQuoteDate?: string | null;
  }
): number | null {
  if (history.length === 0) return null;

  const effective: SectorDayChange[] = history.slice();
  const hasLive = liveChangePct !== null && Number.isFinite(liveChangePct);
  const isActiveDay =
    options.marketStatus === 'trading' || options.marketStatus === 'lunch_break';
  const liveMatchesToday =
    options.liveQuoteDate === undefined || options.liveQuoteDate === null
      ? true
      : options.liveQuoteDate === options.todayDate;

  if (hasLive && liveMatchesToday) {
    const last = effective[effective.length - 1];
    if (last.date === options.todayDate) {
      effective[effective.length - 1] = { date: options.todayDate, changePct: liveChangePct };
    } else if (isActiveDay && last.date < options.todayDate) {
      effective.push({ date: options.todayDate, changePct: liveChangePct });
    }
  }

  const latestChange = effective[effective.length - 1].changePct;
  if (!Number.isFinite(latestChange)) return null;
  if (latestChange === 0) return 0;

  const sign = latestChange > 0 ? 1 : -1;
  let count = 0;
  for (let i = effective.length - 1; i >= 0; i--) {
    const pct = effective[i].changePct;
    if ((sign > 0 && pct > 0) || (sign < 0 && pct < 0)) {
      count += 1;
    } else {
      break;
    }
  }
  return count * sign;
}

export function formatStreakLabel(streakDays: number | null): string {
  if (streakDays === null || !Number.isFinite(streakDays)) return '--';
  if (streakDays > 0) return `连涨${streakDays}天`;
  if (streakDays < 0) return `连跌${Math.abs(streakDays)}天`;
  return '平';
}

function compareNullable(a: number | null, b: number | null, desc: boolean): number {
  const aValid = a !== null && Number.isFinite(a);
  const bValid = b !== null && Number.isFinite(b);
  if (!aValid && !bValid) return 0;
  if (!aValid) return 1;
  if (!bValid) return -1;
  return desc ? b! - a! : a! - b!;
}

export function buildSectorOverviewItems(
  presets: readonly SectorPreset[],
  quotesMap: Record<string, SectorQuoteItem>,
  historyMap: Record<string, SectorDayChange[]>,
  options: {
    todayDate: string;
    marketStatus: MarketStatus;
    sortMode: SectorSortMode;
  }
): SectorOverviewItem[] {
  const items: SectorOverviewItem[] = presets.map((preset) => {
    const q = quotesMap[preset.code];
    const history = historyMap[preset.code] ?? [];
    const changePct = q?.changePct ?? null;
    const streakDays = computeSectorStreakDays(history, changePct, {
      todayDate: options.todayDate,
      marketStatus: options.marketStatus,
      liveQuoteDate: q?.quoteDate ?? null,
    });
    return {
      code: preset.code,
      name: preset.name,
      category: preset.category,
      quoteSecid: preset.quoteSecid,
      changePct,
      streakDays,
      amountYuan: q?.amountYuan ?? null,
      upCount: q?.upCount ?? null,
      downCount: q?.downCount ?? null,
    };
  });

  return items.sort((a, b) => {
    let cmp = 0;
    if (options.sortMode === 'change_desc') {
      cmp = compareNullable(a.changePct, b.changePct, true);
    } else if (options.sortMode === 'change_asc') {
      cmp = compareNullable(a.changePct, b.changePct, false);
    } else if (options.sortMode === 'streak_desc') {
      cmp = compareNullable(a.streakDays, b.streakDays, true);
      if (cmp === 0) cmp = compareNullable(a.changePct, b.changePct, true);
    } else if (options.sortMode === 'streak_asc') {
      cmp = compareNullable(a.streakDays, b.streakDays, false);
      if (cmp === 0) cmp = compareNullable(a.changePct, b.changePct, false);
    }
    return cmp;
  });
}
