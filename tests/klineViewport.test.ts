import { describe, it, expect } from 'vitest';
import {
  createInitialViewport,
  panKlineViewport,
  stepKlineCursor,
  syncKlineViewportTotal,
  zoomKlineViewport,
} from '../src/lib/klineViewport';

describe('klineViewport', () => {
  it('initializes aligned to the latest candles on the right edge', () => {
    const state = createInitialViewport(500, 60);
    expect(state).toEqual({
      startIndex: 440,
      visibleCount: 60,
      activeIndex: null,
    });

    const shortState = createInitialViewport(15, 60);
    expect(shortState).toEqual({
      startIndex: 0,
      visibleCount: 15,
      activeIndex: null,
    });
  });

  it('steps left/right with keyboard and auto-pans when crossing viewport edges', () => {
    let state = createInitialViewport(100, 30); // startIndex=70, visible=70..99

    // First left arrow selects latest visible bar (99)
    state = stepKlineCursor(state, 100, -1);
    expect(state.activeIndex).toBe(99);
    expect(state.startIndex).toBe(70);

    // Move left to 70 (still inside viewport)
    for (let i = 0; i < 29; i++) {
      state = stepKlineCursor(state, 100, -1);
    }
    expect(state.activeIndex).toBe(70);
    expect(state.startIndex).toBe(70);

    // One more left arrow crosses left edge -> pans viewport left to 69
    state = stepKlineCursor(state, 100, -1);
    expect(state.activeIndex).toBe(69);
    expect(state.startIndex).toBe(69);

    // Stepping right back past right edge (69 + 29 = 98) pans viewport right
    state = { startIndex: 60, visibleCount: 30, activeIndex: 89 };
    state = stepKlineCursor(state, 100, 1);
    expect(state.activeIndex).toBe(90);
    expect(state.startIndex).toBe(61);
  });

  it('pans viewport within bounds and zooms around active candle or right edge', () => {
    const base = createInitialViewport(200, 60); // 140..199
    const panned = panKlineViewport(base, 200, -30);
    expect(panned.startIndex).toBe(110);

    const clampedLeft = panKlineViewport(panned, 200, -500);
    expect(clampedLeft.startIndex).toBe(0);

    // Zoom out from right edge keeps right edge pinned at 200
    const zoomedOut = zoomKlineViewport(base, 200, 120);
    expect(zoomedOut.visibleCount).toBe(120);
    expect(zoomedOut.startIndex).toBe(80);

    // Zoom in around an active candle keeps that candle in view
    const inspecting = { startIndex: 80, visibleCount: 60, activeIndex: 100 };
    const zoomedIn = zoomKlineViewport(inspecting, 200, 30);
    expect(zoomedIn.visibleCount).toBe(30);
    expect(zoomedIn.activeIndex).toBe(100);
    expect(zoomedIn.startIndex).toBeLessThanOrEqual(100);
    expect(zoomedIn.startIndex + zoomedIn.visibleCount).toBeGreaterThan(100);
  });

  it('preserves history pan and clamps bounds cleanly when total candle count changes', () => {
    // Inspecting historical window [50..79] out of 100, then 1 new candle arrives (101)
    const inspecting = { startIndex: 50, visibleCount: 30, activeIndex: 60 };
    expect(syncKlineViewportTotal(inspecting, 100, 101)).toEqual({
      startIndex: 50,
      visibleCount: 30,
      activeIndex: 60,
    });

    // At latest edge without active cursor -> stays pinned to new latest candle
    const atLatest = createInitialViewport(100, 30);
    expect(syncKlineViewportTotal(atLatest, 100, 101)).toEqual({
      startIndex: 71,
      visibleCount: 30,
      activeIndex: null,
    });

    // Shrinking total clamps startIndex, visibleCount, and activeIndex safely within [0..nextTotal-1]
    const outOfRange = { startIndex: 80, visibleCount: 30, activeIndex: 95 };
    expect(syncKlineViewportTotal(outOfRange, 100, 15)).toEqual({
      startIndex: 0,
      visibleCount: 15,
      activeIndex: 14,
    });
  });
});
