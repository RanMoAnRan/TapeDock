import { useId, useMemo } from 'react';
import type { IntradaySeries, QuoteItem } from '../types/market';
import {
  buildSparklineGeometry,
  mergeLiveQuoteIntoSeries,
  type SparklineTrend,
} from '../lib/sparkline';

interface IntradaySparklineProps {
  series?: IntradaySeries;
  quote?: QuoteItem;
}

const W = 64;
const H = 24;
const PAD_Y = 2;

const TREND_COLOR: Record<SparklineTrend, string> = {
  up: 'var(--up)',
  down: 'var(--down)',
  flat: 'var(--flat)',
};

export function IntradaySparkline({ series, quote }: IntradaySparklineProps) {
  const gradId = useId();

  const geom = useMemo(() => {
    if (!series) return null;
    const merged = mergeLiveQuoteIntoSeries(series, quote);
    return buildSparklineGeometry(merged, W, H, PAD_Y);
  }, [series, quote]);

  if (!geom) {
    return (
      <svg
        className="stock-sparkline"
        viewBox={`0 0 ${W} ${H}`}
        preserveAspectRatio="none"
        aria-hidden="true"
      >
        <line
          x1={0}
          y1={H / 2}
          x2={W}
          y2={H / 2}
          stroke="var(--border)"
          strokeDasharray="2,2"
          strokeWidth="1"
        />
      </svg>
    );
  }

  const strokeColor = TREND_COLOR[geom.trend];

  return (
    <svg
      className="stock-sparkline"
      viewBox={`0 0 ${W} ${H}`}
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={strokeColor} stopOpacity="0.18" />
          <stop offset="100%" stopColor={strokeColor} stopOpacity="0" />
        </linearGradient>
      </defs>

      <line
        x1={0}
        y1={geom.prevCloseY}
        x2={W}
        y2={geom.prevCloseY}
        stroke="var(--muted)"
        strokeOpacity="0.45"
        strokeDasharray="2,2"
        strokeWidth="0.8"
      />

      {geom.areaPath && <path d={geom.areaPath} fill={`url(#${gradId})`} />}

      {geom.pointCount > 1 && (
        <polyline
          fill="none"
          stroke={strokeColor}
          strokeWidth="1.35"
          strokeLinejoin="round"
          strokeLinecap="round"
          points={geom.polylinePoints}
        />
      )}

      <circle
        cx={geom.lastX}
        cy={geom.lastY}
        r={geom.pointCount === 1 ? 1.8 : 1.2}
        fill={strokeColor}
      />
    </svg>
  );
}
