import type { MarketOverviewMetrics, StockSymbol, VolumeTrend } from '../types/market';
import {
  formatSigned,
  formatSignedTurnoverDeltaYuan,
  formatTurnoverYuan,
} from '../lib/format';

interface MarketDockProps {
  overview: MarketOverviewMetrics | null;
  loading: boolean;
  onSelectIndex: (symbol: StockSymbol) => void;
}

function getVolumeTrendClass(trend: VolumeTrend): 'up' | 'down' | 'flat' {
  if (trend === 'surge') return 'up';
  if (trend === 'shrink') return 'down';
  return 'flat';
}

function getVolumeTrendLabel(trend: VolumeTrend): string {
  if (trend === 'surge') return '放量';
  if (trend === 'shrink') return '缩量';
  if (trend === 'flat') return '平量';
  return '';
}

export function MarketDock({ overview, loading, onSelectIndex }: MarketDockProps) {
  if (!overview) {
    return (
      <section className="card market-dock market-dock-placeholder" aria-label="大盘分析">
        <span className="market-dock-empty">
          {loading ? '大盘数据加载中…' : '大盘数据暂不可用'}
        </span>
      </section>
    );
  }

  const total = overview.totalCount;
  const upPct = total > 0 ? (overview.up / total) * 100 : 0;
  const flatPct = total > 0 ? (overview.flat / total) * 100 : 0;
  const downPct = total > 0 ? Math.max(0, 100 - upPct - flatPct) : 0;

  const comparePrefix = overview.compareMode === 'full_day' ? '较昨日' : '较昨同期';
  const trendClass = getVolumeTrendClass(overview.trend);
  const trendLabel = getVolumeTrendLabel(overview.trend);
  const hasDelta =
    overview.compareMode !== 'pre_open' &&
    overview.deltaYuan !== null &&
    overview.deltaPct !== null;

  return (
    <details className="card market-dock" aria-label="大盘涨跌与成交额分析">
      <summary className="market-dock-summary">
        <div className="market-dock-top">
          <div className="market-breadth-counts num">
            <span className="market-count-item up">
              <span className="market-count-tag">涨</span>
              {overview.up}
            </span>
            <span className="market-count-sep">·</span>
            <span className="market-count-item flat">
              <span className="market-count-tag">平</span>
              {overview.flat}
            </span>
            <span className="market-count-sep">·</span>
            <span className="market-count-item down">
              <span className="market-count-tag">跌</span>
              {overview.down}
            </span>
          </div>

          <span className="market-dock-chevron" aria-hidden="true">
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
              <path d="M6 15l6-6 6 6" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </span>
        </div>

        <div className="market-breadth-bar" aria-hidden="true">
          {total > 0 ? (
            <>
              {upPct > 0 && <span className="breadth-seg up" style={{ width: `${upPct}%` }} />}
              {flatPct > 0 && <span className="breadth-seg flat" style={{ width: `${flatPct}%` }} />}
              {downPct > 0 && <span className="breadth-seg down" style={{ width: `${downPct}%` }} />}
            </>
          ) : (
            <span className="breadth-seg empty" />
          )}
        </div>

        <div className="market-turnover-line num">
          <span className="market-turnover-total">
            成交 <strong>{formatTurnoverYuan(overview.amountYuan)}</strong>
          </span>
          <span className="market-turnover-sep">·</span>
          {hasDelta ? (
            <span className={`market-turnover-delta ${trendClass}`}>
              {Math.abs(overview.deltaYuan!) < 1e4
                ? `${comparePrefix} ${trendLabel} (${formatSigned(overview.deltaPct!, '%', 1)})`
                : `${comparePrefix} ${trendLabel} ${formatSignedTurnoverDeltaYuan(overview.deltaYuan)} (${formatSigned(overview.deltaPct!, '%', 1)})`}
            </span>
          ) : (
            <span className="market-turnover-delta flat">
              {comparePrefix} --
            </span>
          )}
        </div>
      </summary>

      <div className="market-dock-body">
        <div className="market-exchange-list">
          {overview.exchanges.map((ex) => {
            const exTrend = getVolumeTrendClass(ex.trend);
            return (
              <button
                key={ex.exchange}
                type="button"
                className="market-exchange-row num"
                title={`查看${ex.label}指数分时`}
                onClick={() => onSelectIndex(ex.symbol)}
              >
                <span className="market-ex-name">{ex.label}</span>
                <span className="market-ex-breadth">
                  <span className="up">涨{ex.up}</span>
                  <span className="market-count-sep">/</span>
                  <span className="down">跌{ex.down}</span>
                </span>
                <span className="market-ex-amt">{formatTurnoverYuan(ex.amountYuan)}</span>
                <span className={`market-ex-pct ${exTrend}`}>
                  {ex.deltaPct !== null ? formatSigned(ex.deltaPct, '%', 1) : '--'}
                </span>
              </button>
            );
          })}
        </div>

        <div className="market-dock-meta num">
          {overview.compareMode === 'intraday' ? (
            <>
              <span>
                昨同期({overview.anchorTime ?? '--'}) {formatTurnoverYuan(overview.prevRefYuan)}
              </span>
              <span>预估全天 {formatTurnoverYuan(overview.estimatedFullDayYuan)}</span>
            </>
          ) : overview.compareMode === 'full_day' ? (
            <>
              <span>昨日全天 {formatTurnoverYuan(overview.prevFullDayYuan)}</span>
              <span>今日 {formatTurnoverYuan(overview.amountYuan)}</span>
            </>
          ) : (
            <>
              <span>昨日全天 {formatTurnoverYuan(overview.prevFullDayYuan)}</span>
              <span>盘前竞价</span>
            </>
          )}
        </div>
      </div>
    </details>
  );
}
