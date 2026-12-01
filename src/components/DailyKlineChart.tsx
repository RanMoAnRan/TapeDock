import {
  useEffect,
  useRef,
  useState,
  type PointerEvent,
} from 'react';
import type { DailyCandle, DailyKlineSeries } from '../types/market';
import { formatPrice, formatSigned, formatVolume } from '../lib/format';
import {
  DEFAULT_VISIBLE_BARS,
  KLINE_RANGE_PRESETS,
  createInitialViewport,
  panKlineViewport,
  stepKlineCursor,
  syncKlineViewportTotal,
  zoomKlineViewport,
  type KlineViewportState,
} from '../lib/klineViewport';

interface DailyKlineChartProps {
  series: DailyKlineSeries;
  priceDecimals?: number;
  captureWheel?: boolean;
  captureGlobalKeys?: boolean;
}

const W = 320;
const PRICE_TOP = 8;
const PRICE_H = 108;
const VOL_TOP = 124;
const VOL_H = 34;
const H = 164;

function isTypingElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
}

function buildMaPolyline(
  candles: DailyCandle[],
  key: 'ma5' | 'ma10' | 'ma20',
  toX: (i: number) => number,
  toY: (p: number) => number
): string {
  const pts: string[] = [];
  for (let i = 0; i < candles.length; i++) {
    const val = candles[i][key];
    if (val !== null) {
      pts.push(`${toX(i).toFixed(1)},${toY(val).toFixed(1)}`);
    }
  }
  return pts.join(' ');
}

export function DailyKlineChart({
  series,
  priceDecimals,
  captureWheel = true,
  captureGlobalKeys = true,
}: DailyKlineChartProps) {
  const { candles } = series;
  const total = candles.length;

  const [viewport, setViewport] = useState<KlineViewportState>(() =>
    createInitialViewport(total, DEFAULT_VISIBLE_BARS)
  );
  const svgRef = useRef<SVGSVGElement | null>(null);
  const prevSymbolRef = useRef(series.symbol);
  const prevTotalRef = useRef(total);
  const dragRef = useRef<{
    startX: number;
    startViewport: KlineViewportState;
    dragging: boolean;
  } | null>(null);

  // Reset viewport on symbol change; when candle count updates in place, preserve pan position safely
  useEffect(() => {
    const symbolChanged = prevSymbolRef.current !== series.symbol;
    const prevTotal = prevTotalRef.current;
    prevSymbolRef.current = series.symbol;
    prevTotalRef.current = total;

    if (symbolChanged) {
      setViewport((prev) => createInitialViewport(total, prev.visibleCount || DEFAULT_VISIBLE_BARS));
    } else if (prevTotal !== total) {
      setViewport((prev) => syncKlineViewportTotal(prev, prevTotal, total));
    }
  }, [series.symbol, total]);

  // Attach native non-passive wheel listener so preventDefault() works without passive-listener warning
  useEffect(() => {
    if (!captureWheel) return;
    const svg = svgRef.current;
    if (!svg || total === 0) return;

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const factor = e.deltaY > 0 ? 1.2 : 0.82;
      setViewport((prev) => zoomKlineViewport(prev, total, Math.round(prev.visibleCount * factor)));
    };

    svg.addEventListener('wheel', onWheel, { passive: false });
    return () => svg.removeEventListener('wheel', onWheel);
  }, [total, captureWheel]);

  // Keyboard navigation: Left/Right to inspect & auto-pan, Shift+Left/Right fast pan, Up/Down zoom, End/0 reset
  useEffect(() => {
    if (!captureGlobalKeys || total === 0) return;

    const onKeyDown = (e: KeyboardEvent) => {
      if (isTypingElement(e.target) || e.metaKey || e.ctrlKey || e.altKey) return;

      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        setViewport((prev) =>
          e.shiftKey ? panKlineViewport(prev, total, -10) : stepKlineCursor(prev, total, -1)
        );
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        setViewport((prev) =>
          e.shiftKey ? panKlineViewport(prev, total, 10) : stepKlineCursor(prev, total, 1)
        );
      } else if (e.key === 'ArrowUp' || e.key === '+' || e.key === '=') {
        e.preventDefault();
        setViewport((prev) =>
          zoomKlineViewport(prev, total, Math.round(prev.visibleCount * 0.78))
        );
      } else if (e.key === 'ArrowDown' || e.key === '-') {
        e.preventDefault();
        setViewport((prev) =>
          zoomKlineViewport(prev, total, Math.round(prev.visibleCount * 1.28))
        );
      } else if (e.key === 'End' || e.key === '0') {
        e.preventDefault();
        setViewport((prev) => createInitialViewport(total, prev.visibleCount));
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [total, captureGlobalKeys]);

  if (total === 0) {
    return <div className="watchlist-empty">暂无日K数据</div>;
  }

  const decimals = priceDecimals ?? series.priceDecimals ?? 2;
  const effectiveVisibleCount = Math.min(total, Math.max(1, viewport.visibleCount || DEFAULT_VISIBLE_BARS));
  const maxStart = Math.max(0, total - effectiveVisibleCount);
  const effectiveStartIndex = Math.min(Math.max(0, viewport.startIndex), maxStart);
  const visibleCandles = candles.slice(
    effectiveStartIndex,
    effectiveStartIndex + effectiveVisibleCount
  );
  const count = visibleCandles.length;
  const isAtLatest = effectiveStartIndex + effectiveVisibleCount >= total;

  let minP = Infinity;
  let maxP = -Infinity;
  let maxVol = 1;

  for (const c of visibleCandles) {
    minP = Math.min(minP, c.low);
    maxP = Math.max(maxP, c.high);
    if (c.ma5 !== null) {
      minP = Math.min(minP, c.ma5);
      maxP = Math.max(maxP, c.ma5);
    }
    if (c.ma10 !== null) {
      minP = Math.min(minP, c.ma10);
      maxP = Math.max(maxP, c.ma10);
    }
    if (c.ma20 !== null) {
      minP = Math.min(minP, c.ma20);
      maxP = Math.max(maxP, c.ma20);
    }
    if (c.volume > maxVol) maxVol = c.volume;
  }

  const span = Math.max(maxP - minP, maxP * 0.01, 0.01);
  const paddedMin = minP - span * 0.06;
  const paddedMax = maxP + span * 0.06;

  const step = W / Math.max(count, 1);
  const toX = (localIdx: number) => (localIdx + 0.5) * step;
  const toY = (p: number) => PRICE_TOP + ((paddedMax - p) / (paddedMax - paddedMin)) * PRICE_H;
  const bodyW = Math.max(1.2, Math.min(step * 0.68, 7));

  const ma5Points = buildMaPolyline(visibleCandles, 'ma5', toX, toY);
  const ma10Points = buildMaPolyline(visibleCandles, 'ma10', toX, toY);
  const ma20Points = buildMaPolyline(visibleCandles, 'ma20', toX, toY);

  const activeGlobalIdx =
    viewport.activeIndex !== null
      ? Math.min(Math.max(viewport.activeIndex, 0), total - 1)
      : null;
  const displayGlobalIdx = activeGlobalIdx ?? Math.min(effectiveStartIndex + count - 1, total - 1);
  const displayCandle = candles[displayGlobalIdx];
  const prevClose = displayGlobalIdx > 0 ? candles[displayGlobalIdx - 1].close : displayCandle.open;
  const dayPct = prevClose > 0 ? ((displayCandle.close - prevClose) / prevClose) * 100 : 0;

  const activeLocalIdx =
    activeGlobalIdx !== null &&
    activeGlobalIdx >= effectiveStartIndex &&
    activeGlobalIdx < effectiveStartIndex + count
      ? activeGlobalIdx - effectiveStartIndex
      : null;

  const handlePointerDown = (e: PointerEvent<SVGSVGElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      startX: e.clientX,
      startViewport: viewport,
      dragging: false,
    };
  };

  const handlePointerMove = (e: PointerEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0) return;

    const drag = dragRef.current;
    if (drag) {
      const dx = e.clientX - drag.startX;
      if (Math.abs(dx) > 4) {
        drag.dragging = true;
      }
      if (drag.dragging) {
        const barsDelta = Math.round((-dx / rect.width) * drag.startViewport.visibleCount);
        setViewport(panKlineViewport(drag.startViewport, total, barsDelta));
        return;
      }
    }

    const ratio = Math.min(Math.max((e.clientX - rect.left) / rect.width, 0), 1);
    const localIdx = Math.min(Math.floor(ratio * count), count - 1);
    setViewport((prev) => {
      const clampedStart = Math.min(Math.max(0, prev.startIndex), Math.max(0, total - Math.max(1, prev.visibleCount)));
      return { ...prev, activeIndex: Math.min(clampedStart + localIdx, total - 1) };
    });
  };

  const handlePointerUp = (e: PointerEvent<SVGSVGElement>) => {
    if (dragRef.current) {
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // ignore if not captured
      }
      dragRef.current = null;
    }
  };

  return (
    <div className="chart-wrapper">
      <div className="kline-toolbar">
        <div className="kline-presets">
          {KLINE_RANGE_PRESETS.map((preset) => {
            const targetCount = Math.min(preset.count, total);
            const isSelected = effectiveVisibleCount === targetCount;
            return (
              <button
                key={preset.label}
                type="button"
                className={`kline-range-btn ${isSelected ? 'active' : ''}`}
                onClick={() => setViewport((prev) => zoomKlineViewport(prev, total, preset.count))}
              >
                {preset.label}
              </button>
            );
          })}
        </div>

        <div className="kline-nav-btns">
          <button
            type="button"
            className="kline-nav-btn"
            title="向左翻页 (Shift+←)"
            disabled={effectiveStartIndex === 0}
            onClick={() =>
              setViewport((prev) =>
                panKlineViewport(prev, total, -Math.max(5, Math.floor(prev.visibleCount / 3)))
              )
            }
          >
            ◀
          </button>
          <button
            type="button"
            className="kline-nav-btn"
            title="向右翻页 (Shift+→)"
            disabled={isAtLatest}
            onClick={() =>
              setViewport((prev) =>
                panKlineViewport(prev, total, Math.max(5, Math.floor(prev.visibleCount / 3)))
              )
            }
          >
            ▶
          </button>
          {!isAtLatest && (
            <button
              type="button"
              className="kline-range-btn active"
              title="回到最新 (0 / End)"
              onClick={() => setViewport((prev) => createInitialViewport(total, prev.visibleCount))}
            >
              最新
            </button>
          )}
        </div>
      </div>

      <div className="chart-tooltip num">
        <span>
          {displayCandle.date} · 收 <strong>{formatPrice(displayCandle.close, decimals)}</strong>{' '}
          <span className={dayPct > 0 ? 'up' : dayPct < 0 ? 'down' : 'flat'}>
            ({formatSigned(dayPct, '%')})
          </span>
        </span>
        <span>{formatVolume(displayCandle.volume)}</span>
      </div>

      <div className="kline-ohlc num">
        <span>开 {formatPrice(displayCandle.open, decimals)}</span>
        <span>高 {formatPrice(displayCandle.high, decimals)}</span>
        <span>低 {formatPrice(displayCandle.low, decimals)}</span>
        <span className="ma-tag ma5">
          M5 {displayCandle.ma5 ? formatPrice(displayCandle.ma5, decimals) : '--'}
        </span>
        <span className="ma-tag ma10">
          M10 {displayCandle.ma10 ? formatPrice(displayCandle.ma10, decimals) : '--'}
        </span>
      </div>

      <svg
        ref={svgRef}
        className="chart-svg kline-svg"
        viewBox={`0 0 ${W} ${H}`}
        preserveAspectRatio="none"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
      >
        {/* Midpoint guide */}
        <line
          x1={0}
          y1={PRICE_TOP + PRICE_H / 2}
          x2={W}
          y2={PRICE_TOP + PRICE_H / 2}
          stroke="var(--border)"
          strokeDasharray="2,3"
          strokeWidth="1"
        />

        {/* Candlesticks + Volume bars */}
        {visibleCandles.map((c, i) => {
          const x = toX(i);
          const isRise = c.close >= c.open;
          const color = isRise ? 'var(--up)' : 'var(--down)';
          const yOpen = toY(c.open);
          const yClose = toY(c.close);
          const yTop = Math.min(yOpen, yClose);
          const rectH = Math.max(1, Math.abs(yClose - yOpen));

          const volH = Math.max(1, (c.volume / maxVol) * VOL_H);
          const volY = VOL_TOP + (VOL_H - volH);

          return (
            <g key={c.date}>
              <line
                x1={x}
                y1={toY(c.high)}
                x2={x}
                y2={toY(c.low)}
                stroke={color}
                strokeWidth="1"
              />
              <rect
                x={x - bodyW / 2}
                y={yTop}
                width={bodyW}
                height={rectH}
                className={isRise ? 'candle-up' : 'candle-down'}
                fill={color}
                stroke={color}
                strokeWidth="0.75"
              />
              <rect
                x={x - bodyW / 2}
                y={volY}
                width={bodyW}
                height={volH}
                fill={color}
                fillOpacity="0.45"
              />
            </g>
          );
        })}

        {/* MA lines */}
        {ma20Points && (
          <polyline fill="none" stroke="var(--ma20)" strokeWidth="1.1" points={ma20Points} />
        )}
        {ma10Points && (
          <polyline fill="none" stroke="var(--ma10)" strokeWidth="1.1" points={ma10Points} />
        )}
        {ma5Points && (
          <polyline fill="none" stroke="var(--ma5)" strokeWidth="1.1" points={ma5Points} />
        )}

        {/* Crosshair */}
        {activeLocalIdx !== null && (
          <g>
            <line
              x1={toX(activeLocalIdx)}
              y1={PRICE_TOP}
              x2={toX(activeLocalIdx)}
              y2={VOL_TOP + VOL_H}
              stroke="var(--muted)"
              strokeDasharray="2,2"
              strokeWidth="1"
            />
            <line
              x1={0}
              y1={toY(displayCandle.close)}
              x2={W}
              y2={toY(displayCandle.close)}
              stroke="var(--muted)"
              strokeOpacity="0.45"
              strokeDasharray="2,2"
              strokeWidth="1"
            />
          </g>
        )}
      </svg>

      <div className="chart-axis-labels num">
        <span>{visibleCandles[0]?.date}</span>
        <span>{visibleCandles[Math.floor(count / 2)]?.date}</span>
        <span>{visibleCandles[count - 1]?.date}</span>
      </div>

      <div className="kline-hint">
        ← → 逐日查看/翻页 · ↑ ↓ 或滚轮缩放 · 拖拽平移（共 {total} 日）
      </div>
    </div>
  );
}
