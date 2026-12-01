import { useEffect, useId, useState, type PointerEvent } from 'react';
import type { FundPerfSeries } from '../types/market';
import { formatPrice, formatSigned, getTrendClass } from '../lib/format';

interface FundPerformanceChartProps {
  series: FundPerfSeries;
  loading: boolean;
  error: string | null;
}

const W = 320;
const PAD_L = 4;
const PAD_R = 4;
const PAD_T = 12;
const PAD_B = 18;
const H = 138;
const PLOT_W = W - PAD_L - PAD_R;
const PLOT_H = H - PAD_T - PAD_B;

function shortDate(dateStr: string): string {
  return dateStr.length >= 10 ? dateStr.slice(5) : dateStr;
}

export function FundPerformanceChart({
  series,
  loading,
  error,
}: FundPerformanceChartProps) {
  const gradId = useId();
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  useEffect(() => {
    setHoverIdx(null);
  }, [series.code, series.range]);

  if (loading && series.points.length === 0) {
    return <div className="fund-chart-empty">业绩走势加载中…</div>;
  }
  if (error && series.points.length === 0) {
    return <div className="fund-chart-empty">{error}</div>;
  }

  const { points } = series;
  if (points.length < 2) {
    return <div className="fund-chart-empty">暂无足够区间业绩数据</div>;
  }

  const allVals: number[] = [0];
  for (const p of points) {
    allVals.push(p.fundReturnPct);
    if (p.benchmarkReturnPct !== null) {
      allVals.push(p.benchmarkReturnPct);
    }
  }

  let minVal = Math.min(...allVals);
  let maxVal = Math.max(...allVals);
  const rawSpan = maxVal - minVal;
  const pad = Math.max(rawSpan * 0.1, 0.5);
  minVal -= pad;
  maxVal += pad;
  const span = maxVal - minVal;

  const toX = (i: number) => PAD_L + (i / (points.length - 1)) * PLOT_W;
  const toY = (v: number) => PAD_T + ((maxVal - v) / span) * PLOT_H;

  const fundPts = points.map((p, i) => `${toX(i).toFixed(1)},${toY(p.fundReturnPct).toFixed(1)}`);
  const fundLine = fundPts.join(' ');
  const areaBottomY = (PAD_T + PLOT_H).toFixed(1);
  const fundArea = `${toX(0).toFixed(1)},${areaBottomY} ${fundLine} ${toX(points.length - 1).toFixed(1)},${areaBottomY}`;

  const benchSegments: string[] = [];
  for (let i = 0; i < points.length; i++) {
    const b = points[i].benchmarkReturnPct;
    if (b !== null) {
      benchSegments.push(`${toX(i).toFixed(1)},${toY(b).toFixed(1)}`);
    }
  }
  const hasBenchmark = benchSegments.length >= 2;

  const lastIdx = points.length - 1;
  const activeIdx =
    hoverIdx !== null && hoverIdx >= 0 && hoverIdx < points.length ? hoverIdx : lastIdx;
  const activePt = points[activeIdx];
  const isHovering = hoverIdx !== null && hoverIdx >= 0 && hoverIdx < points.length;

  const overallTrend = getTrendClass(points[lastIdx].fundReturnPct);
  const strokeColor =
    overallTrend === 'up' ? 'var(--up)' : overallTrend === 'down' ? 'var(--down)' : 'var(--accent)';

  const zeroY = toY(0);
  const activeX = toX(activeIdx);
  const activeFundY = toY(activePt.fundReturnPct);
  const alphaPct =
    activePt.benchmarkReturnPct !== null
      ? activePt.fundReturnPct - activePt.benchmarkReturnPct
      : null;

  const handlePointer = (e: PointerEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0) return;
    const relX = ((e.clientX - rect.left) / rect.width) * W;
    const ratio = Math.max(0, Math.min(1, (relX - PAD_L) / PLOT_W));
    const idx = Math.round(ratio * (points.length - 1));
    setHoverIdx(idx);
  };

  const firstDate = shortDate(points[0].date);
  const midDate = shortDate(points[Math.floor(lastIdx / 2)].date);
  const lastDate = shortDate(points[lastIdx].date);

  return (
    <div className="fund-perf-wrap">
      <div className="fund-perf-legend num">
        <div className="fund-perf-legend-row">
          <span className="fund-perf-stat">
            <span className="fund-perf-dot" style={{ background: strokeColor }} />
            本基金{' '}
            <strong className={getTrendClass(activePt.fundReturnPct)}>
              {formatSigned(activePt.fundReturnPct, '%')}
            </strong>
          </span>
          {activePt.benchmarkReturnPct !== null && (
            <span className="fund-perf-stat muted">
              <span className="fund-perf-dash" />
              沪深300{' '}
              <strong className={getTrendClass(activePt.benchmarkReturnPct)}>
                {formatSigned(activePt.benchmarkReturnPct, '%')}
              </strong>
            </span>
          )}
          {alphaPct !== null && (
            <span className="fund-perf-stat muted">
              超额{' '}
              <strong className={getTrendClass(alphaPct)}>
                {formatSigned(alphaPct, '%')}
              </strong>
            </span>
          )}
        </div>
        <div className="fund-perf-subrow">
          <span>
            {isHovering
              ? `${activePt.date} · 净值 ${formatPrice(activePt.nav, 4)}`
              : `区间 ${firstDate} ~ ${lastDate}`}
          </span>
          {isHovering && activePt.dayChangePct !== null && (
            <span className={getTrendClass(activePt.dayChangePct)}>
              当日 {formatSigned(activePt.dayChangePct, '%')}
            </span>
          )}
        </div>
      </div>

      <svg
        className="fund-perf-svg"
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label="基金区间累计收益率与沪深300对比走势图"
        onPointerMove={handlePointer}
        onPointerDown={(e) => {
          if (e.pointerType !== 'mouse') {
            try {
              e.currentTarget.setPointerCapture(e.pointerId);
            } catch {
              // ignore
            }
          }
          handlePointer(e);
        }}
        onPointerUp={(e) => {
          if (e.pointerType !== 'mouse') setHoverIdx(null);
        }}
        onPointerLeave={() => setHoverIdx(null)}
        onPointerCancel={() => setHoverIdx(null)}
      >
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={strokeColor} stopOpacity="0.22" />
            <stop offset="100%" stopColor={strokeColor} stopOpacity="0.01" />
          </linearGradient>
        </defs>

        {/* Zero reference line */}
        <line
          x1={PAD_L}
          y1={zeroY}
          x2={W - PAD_R}
          y2={zeroY}
          stroke="var(--border)"
          strokeWidth="1"
          strokeDasharray="3 3"
        />

        {/* Fund area fill */}
        <polygon points={fundArea} fill={`url(#${gradId})`} />

        {/* CSI300 benchmark dashed curve */}
        {hasBenchmark && (
          <polyline
            points={benchSegments.join(' ')}
            fill="none"
            stroke="var(--muted)"
            strokeWidth="1.2"
            strokeDasharray="3 2"
            opacity="0.8"
          />
        )}

        {/* Fund cumulative return curve */}
        <polyline
          points={fundLine}
          fill="none"
          stroke={strokeColor}
          strokeWidth="1.75"
          strokeLinejoin="round"
          strokeLinecap="round"
        />

        {/* Y-axis high / low labels (painted after curves with surface halo for legibility) */}
        <text x={PAD_L + 2} y={PAD_T + 8} className="chart-axis-text num">
          {formatSigned(maxVal, '%', 1)}
        </text>
        <text x={PAD_L + 2} y={PAD_T + PLOT_H - 3} className="chart-axis-text num">
          {formatSigned(minVal, '%', 1)}
        </text>

        {/* Crosshair */}
        {isHovering && (
          <>
            <line
              x1={activeX}
              y1={PAD_T}
              x2={activeX}
              y2={PAD_T + PLOT_H}
              stroke="var(--muted)"
              strokeWidth="0.9"
              strokeDasharray="2 2"
            />
            <circle
              cx={activeX}
              cy={activeFundY}
              r="3"
              fill={strokeColor}
              stroke="var(--surface)"
              strokeWidth="1.2"
            />
          </>
        )}

        {/* X-axis dates */}
        <text x={PAD_L} y={H - 3} className="chart-axis-text num">
          {firstDate}
        </text>
        <text x={W / 2} y={H - 3} textAnchor="middle" className="chart-axis-text num">
          {midDate}
        </text>
        <text x={W - PAD_R} y={H - 3} textAnchor="end" className="chart-axis-text num">
          {lastDate}
        </text>
      </svg>
    </div>
  );
}
