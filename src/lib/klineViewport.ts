export interface KlineViewportState {
  startIndex: number;
  visibleCount: number;
  activeIndex: number | null;
}

export const MIN_VISIBLE_BARS = 20;
export const MAX_VISIBLE_BARS = 240;
export const DEFAULT_VISIBLE_BARS = 60;

export const KLINE_RANGE_PRESETS: Array<{ label: string; count: number }> = [
  { label: '30日', count: 30 },
  { label: '60日', count: 60 },
  { label: '120日', count: 120 },
  { label: '1年', count: 240 },
];

function clampVisibleCount(total: number, desired: number): number {
  if (total <= 0) return 0;
  const minBars = Math.min(MIN_VISIBLE_BARS, total);
  const maxBars = Math.min(MAX_VISIBLE_BARS, total);
  return Math.min(Math.max(Math.round(desired), minBars), maxBars);
}

export function createInitialViewport(
  total: number,
  desiredVisible = DEFAULT_VISIBLE_BARS
): KlineViewportState {
  const visibleCount = clampVisibleCount(total, desiredVisible);
  return {
    startIndex: Math.max(0, total - visibleCount),
    visibleCount,
    activeIndex: null,
  };
}

export function stepKlineCursor(
  state: KlineViewportState,
  total: number,
  delta: number
): KlineViewportState {
  if (total <= 0 || state.visibleCount <= 0) return state;

  const endExclusive = Math.min(total, state.startIndex + state.visibleCount);
  let nextActive: number;
  if (state.activeIndex === null) {
    nextActive = delta < 0 ? Math.max(0, endExclusive - 1) : state.startIndex;
  } else {
    nextActive = Math.min(Math.max(state.activeIndex + delta, 0), total - 1);
  }

  let nextStart = state.startIndex;
  if (nextActive < nextStart) {
    nextStart = nextActive;
  } else if (nextActive >= nextStart + state.visibleCount) {
    nextStart = nextActive - state.visibleCount + 1;
  }

  const maxStart = Math.max(0, total - state.visibleCount);
  nextStart = Math.min(Math.max(nextStart, 0), maxStart);

  return {
    startIndex: nextStart,
    visibleCount: state.visibleCount,
    activeIndex: nextActive,
  };
}

export function panKlineViewport(
  state: KlineViewportState,
  total: number,
  deltaBars: number
): KlineViewportState {
  if (total <= 0 || state.visibleCount <= 0) return state;
  const maxStart = Math.max(0, total - state.visibleCount);
  const nextStart = Math.min(Math.max(state.startIndex + deltaBars, 0), maxStart);

  let nextActive = state.activeIndex;
  if (nextActive !== null) {
    if (nextActive < nextStart) nextActive = nextStart;
    if (nextActive >= nextStart + state.visibleCount) {
      nextActive = nextStart + state.visibleCount - 1;
    }
  }

  return {
    startIndex: nextStart,
    visibleCount: state.visibleCount,
    activeIndex: nextActive,
  };
}

export function zoomKlineViewport(
  state: KlineViewportState,
  total: number,
  desiredVisible: number
): KlineViewportState {
  if (total <= 0) return state;
  const nextVisible = clampVisibleCount(total, desiredVisible);
  const maxStart = Math.max(0, total - nextVisible);

  let nextStart: number;
  if (state.activeIndex !== null) {
    const ratioInView =
      state.visibleCount > 1
        ? (state.activeIndex - state.startIndex) / (state.visibleCount - 1)
        : 0.5;
    const clampedRatio = Math.min(Math.max(ratioInView, 0), 1);
    nextStart = Math.round(state.activeIndex - clampedRatio * (nextVisible - 1));
  } else {
    const prevEnd = state.startIndex + state.visibleCount;
    nextStart = prevEnd - nextVisible;
  }

  nextStart = Math.min(Math.max(nextStart, 0), maxStart);

  return {
    startIndex: nextStart,
    visibleCount: nextVisible,
    activeIndex: state.activeIndex,
  };
}

/**
 * Adjust viewport safely when candle count changes without discarding user's history pan.
 */
export function syncKlineViewportTotal(
  state: KlineViewportState,
  prevTotal: number,
  nextTotal: number
): KlineViewportState {
  if (nextTotal <= 0) {
    return createInitialViewport(0, state.visibleCount || DEFAULT_VISIBLE_BARS);
  }
  if (prevTotal <= 0) {
    return createInitialViewport(nextTotal, state.visibleCount || DEFAULT_VISIBLE_BARS);
  }

  const nextVisible = clampVisibleCount(nextTotal, state.visibleCount || DEFAULT_VISIBLE_BARS);
  const maxStart = Math.max(0, nextTotal - nextVisible);
  const wasAtLatest = state.startIndex + state.visibleCount >= prevTotal;

  const nextStart =
    wasAtLatest && state.activeIndex === null
      ? maxStart
      : Math.min(Math.max(state.startIndex, 0), maxStart);

  let nextActive = state.activeIndex;
  if (nextActive !== null) {
    nextActive = Math.min(Math.max(nextActive, 0), nextTotal - 1);
    if (nextActive < nextStart) nextActive = nextStart;
    if (nextActive >= nextStart + nextVisible) {
      nextActive = nextStart + nextVisible - 1;
    }
  }

  return {
    startIndex: nextStart,
    visibleCount: nextVisible,
    activeIndex: nextActive,
  };
}
