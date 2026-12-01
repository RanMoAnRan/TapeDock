import { useId, useState, type PointerEvent } from 'react';
import type { IntradaySeries } from '../types/market';
import type { IntradayDailyMas } from '../lib/intradayMa';
import { formatPrice, formatSigned } from '../lib/format';
import {
  TOTAL_INTRADAY_SLOTS,
  findNearestPointIndex,
  timeToIntradaySlot,
} from '../lib/intradayAxis';

interface IntradayPriceAlertLine {
  id: string;
  condition: 'price_above' | 'price_below';
  threshold: number;
}

interface IntradayChartProps {
  series: IntradaySeries;
  priceDecimals?: number;
  dailyMas?: IntradayDailyMas;
  costPrice?: number | null;
  priceAlerts?: IntradayPriceAlertLine[];
}

const W = 320;
const PRICE_TOP = 8;
const PRICE_H = 108;
const VOL_TOP = 124;
const VOL_H = 34;
const H = 164;

export function IntradayChart({
  series,
  priceDecimals = 2,
  dailyMas,
  costPrice,
  priceAlerts = [],
}: IntradayChartProps) {
  const gradId = useId();
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const { points, prevClose } = series;
  if (points.length === 0) {
    return <div className="watchlist-empty">暂无分时数据</div>;
  }

  const allValues: number[] = [];
  for (const p of points) {
    allValues.push(p.price);
    if (p.avgPrice !== null) allValues.push(p.avgPrice);
  }

  const baseMaxDelta = Math.max(
    ...allValues.map((v) => Math.abs(v - prevClose)),
    prevClose * 0.005,
    0.01
  );

  // Include nearby 5/7/10-day MA lines in Y-axis range without squashing the intraday curve
  const maEntries = [
    { key: 'ma5', label: 'M5', value: dailyMas?.ma5 ?? null, color: 'var(--ma5)' },
    { key: 'ma7', label: 'M7', value: dailyMas?.ma7 ?? null, color: 'var(--ma7)' },
    { key: 'ma10', label: 'M10', value: dailyMas?.ma10 ?? null, color: 'var(--ma10)' },
  ] as const;

  const overlayLines: Array<{
    key: string;
    label: string;
    value: number;
    color: string;
    dash: string;
  }> = [];
  if (costPrice && Number.isFinite(costPrice) && costPrice > 0) {
    overlayLines.push({
      key: 'cost',
      label: `成本 ${formatPrice(costPrice, priceDecimals)}`,
      value: costPrice,
      color: 'var(--accent)',
      dash: '2,2',
    });
  }
  for (const al of priceAlerts) {
    if (Number.isFinite(al.threshold) && al.threshold > 0) {
      overlayLines.push({
        key: `al-${al.id}`,
        label: `${al.condition === 'price_above' ? '警↑' : '警↓'} ${formatPrice(al.threshold, priceDecimals)}`,
        value: al.threshold,
        color: 'var(--warn)',
        dash: '3,2',
      });
    }
  }

  let maxDelta = baseMaxDelta;
  const maxAllowedDelta = Math.max(baseMaxDelta * 1.8, prevClose * 0.045);
  for (const entry of maEntries) {
    if (entry.value !== null && Number.isFinite(entry.value)) {
      const dist = Math.abs(entry.value - prevClose);
      if (dist <= maxAllowedDelta && dist > maxDelta) {
        maxDelta = dist * 1.05;
      }
    }
  }
  for (const line of overlayLines) {
    const dist = Math.abs(line.value - prevClose);
    if (dist <= maxAllowedDelta && dist > maxDelta) {
      maxDelta = dist * 1.05;
    }
  }

  const minP = prevClose - maxDelta;
  const maxP = prevClose + maxDelta;

  const maxVol = Math.max(...points.map((p) => p.deltaVol), 1);

  const slotXs = points.map((p) => (timeToIntradaySlot(p.time) / TOTAL_INTRADAY_SLOTS) * W);
  const toY = (p: number) => PRICE_TOP + ((maxP - p) / (maxP - minP)) * PRICE_H;

  const priceCoords = points.map((p, i) => `${slotXs[i].toFixed(1)},${toY(p.price).toFixed(1)}`);
  const pricePolyline = priceCoords.join(' ');
  const firstX = slotXs[0].toFixed(1);
  const lastX = slotXs[slotXs.length - 1].toFixed(1);
  const areaPath = `M ${priceCoords[0]} L ${priceCoords.join(' L ')} L ${lastX},${PRICE_TOP + PRICE_H} L ${firstX},${PRICE_TOP + PRICE_H} Z`;

  const avgCoords = points
    .map((p, i) =>
      p.avgPrice !== null ? `${slotXs[i].toFixed(1)},${toY(p.avgPrice).toFixed(1)}` : null
    )
    .filter((v): v is string => v !== null);

  const prevY = toY(prevClose);
  const lastPoint = points[points.length - 1];
  const isUp = lastPoint.price >= prevClose;
  const strokeColor = isUp ? 'var(--up)' : 'var(--down)';

  const activeIdx = hoverIdx !== null ? Math.min(Math.max(hoverIdx, 0), points.length - 1) : null;
  const activePoint = activeIdx !== null ? points[activeIdx] : null;
  const activePct =
    activePoint && prevClose > 0
      ? ((activePoint.price - prevClose) / prevClose) * 100
      : 0;

  const handlePointerMove = (e: PointerEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0) return;
    const ratio = Math.min(Math.max((e.clientX - rect.left) / rect.width, 0), 1);
    const targetSlot = Math.round(ratio * TOTAL_INTRADAY_SLOTS);
    const idx = findNearestPointIndex(points, targetSlot);
    if (idx >= 0) setHoverIdx(idx);
  };

  const barWidth = Math.max(1, (W / TOTAL_INTRADAY_SLOTS) * 0.72);
  const hasAnyDailyMa = maEntries.some((m) => m.value !== null);

  return (
    <div className="chart-wrapper">
      <div className="chart-tooltip num">
        {activePoint ? (
          <>
            <span>
              {activePoint.time} · 价 <strong>{formatPrice(activePoint.price, priceDecimals)}</strong>{' '}
              <span className={activePct > 0 ? 'up' : activePct < 0 ? 'down' : 'flat'}>
                ({formatSigned(activePct, '%')})
              </span>
            </span>
            {activePoint.avgPrice !== null && (
              <span>均 {formatPrice(activePoint.avgPrice, priceDecimals)}</span>
            )}
          </>
        ) : (
          <>
            <span>昨收 {formatPrice(prevClose, priceDecimals)}</span>
            <span>
              {series.date ? `${series.date.slice(0, 4)}-${series.date.slice(4, 6)}-${series.date.slice(6, 8)}` : ''} · 滑动查看分钟价
            </span>
          </>
        )}
      </div>

      {hasAnyDailyMa && (
        <div className="intraday-ma-bar num">
          {maEntries.map((m) => (
            <span key={m.key} className={`ma-tag ${m.key}`}>
              {m.label} {m.value !== null ? formatPrice(m.value, priceDecimals) : '--'}
            </span>
          ))}
        </div>
      )}

      <svg
        className="chart-svg"
        viewBox={`0 0 ${W} ${H}`}
        preserveAspectRatio="none"
        onPointerDown={(e) => {
          if (e.pointerType !== 'mouse') {
            try {
              e.currentTarget.setPointerCapture(e.pointerId);
            } catch {
              // ignore
            }
          }
          handlePointerMove(e);
        }}
        onPointerMove={handlePointerMove}
        onPointerUp={(e) => {
          if (e.pointerType !== 'mouse') setHoverIdx(null);
        }}
        onPointerCancel={() => setHoverIdx(null)}
        onPointerLeave={() => setHoverIdx(null)}
      >
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={strokeColor} stopOpacity="0.2" />
            <stop offset="100%" stopColor={strokeColor} stopOpacity="0" />
          </linearGradient>
        </defs>

        {/* Lunch break midpoint guide (11:30 / 13:00) */}
        <line
          x1={W / 2}
          y1={PRICE_TOP}
          x2={W / 2}
          y2={VOL_TOP + VOL_H}
          stroke="var(--border)"
          strokeDasharray="2,3"
          strokeWidth="1"
        />

        {/* Previous close reference line */}
        <line
          x1={0}
          y1={prevY}
          x2={W}
          y2={prevY}
          stroke="var(--muted)"
          strokeOpacity="0.55"
          strokeDasharray="3,3"
          strokeWidth="1"
        />

        {/* 5 / 7 / 10-day MA horizontal reference lines (drawn when within visible price range) */}
        {maEntries.map((m) => {
          if (m.value === null || m.value < minP || m.value > maxP) return null;
          const y = toY(m.value);
          return (
            <g key={m.key}>
              <line
                x1={0}
                y1={y}
                x2={W}
                y2={y}
                stroke={m.color}
                strokeOpacity="0.72"
                strokeDasharray="4,3"
                strokeWidth="1"
              />
              <text
                x={W - 2}
                y={Math.max(PRICE_TOP + 8, Math.min(PRICE_TOP + PRICE_H - 2, y - 2))}
                textAnchor="end"
                fontSize="8.5"
                fontWeight="600"
                fill={m.color}
              >
                {m.label}
              </text>
            </g>
          );
        })}

        {/* Position cost & price alert horizontal reference lines */}
        {overlayLines.map((line) => {
          if (line.value < minP || line.value > maxP) return null;
          const y = toY(line.value);
          return (
            <g key={line.key}>
              <line
                x1={0}
                y1={y}
                x2={W}
                y2={y}
                stroke={line.color}
                strokeOpacity="0.82"
                strokeDasharray={line.dash}
                strokeWidth="1"
              />
              <text
                x={2}
                y={Math.max(PRICE_TOP + 8, Math.min(PRICE_TOP + PRICE_H - 2, y - 2))}
                textAnchor="start"
                fontSize="8.5"
                fontWeight="600"
                fill={line.color}
              >
                {line.label}
              </text>
            </g>
          );
        })}

        {/* Area fill under price curve */}
        <path d={areaPath} fill={`url(#${gradId})`} />

        {/* Average price line (stocks only) */}
        {avgCoords.length > 1 && (
          <polyline
            fill="none"
            stroke="var(--avg-line)"
            strokeWidth="1.1"
            strokeOpacity="0.85"
            points={avgCoords.join(' ')}
          />
        )}

        {/* Intraday price curve */}
        <polyline
          fill="none"
          stroke={strokeColor}
          strokeWidth="1.6"
          strokeLinejoin="round"
          points={pricePolyline}
        />

        {/* Volume bars */}
        {points.map((p, i) => {
          const barH = Math.max(1, (p.deltaVol / maxVol) * VOL_H);
          const x = slotXs[i] - barWidth / 2;
          const y = VOL_TOP + (VOL_H - barH);
          return (
            <rect
              key={`${p.time}-${i}`}
              x={x}
              y={y}
              width={barWidth}
              height={barH}
              fill="var(--vol-bar)"
            />
          );
        })}

        {/* Interactive crosshair */}
        {activeIdx !== null && activePoint && (
          <g>
            <line
              x1={slotXs[activeIdx]}
              y1={PRICE_TOP}
              x2={slotXs[activeIdx]}
              y2={VOL_TOP + VOL_H}
              stroke="var(--muted)"
              strokeDasharray="2,2"
              strokeWidth="1"
            />
            <circle
              cx={slotXs[activeIdx]}
              cy={toY(activePoint.price)}
              r="3"
              fill={strokeColor}
              stroke="var(--surface)"
              strokeWidth="1.5"
            />
          </g>
        )}
      </svg>

      <div className="chart-axis-labels num">
        <span>09:30</span>
        <span>11:30 / 13:00</span>
        <span>15:00</span>
      </div>
    </div>
  );
}
