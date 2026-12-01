import type { SectorOverviewItem } from '../types/market';
import { formatSigned, getTrendClass } from '../lib/format';
import { formatStreakLabel } from '../lib/sectorOverview';

interface SectorOverviewPanelProps {
  items: SectorOverviewItem[];
  loading: boolean;
  errorMsg: string | null;
  onSelectSector: (code: string) => void;
}

export function SectorOverviewPanel({
  items,
  loading,
  errorMsg,
  onSelectSector,
}: SectorOverviewPanelProps) {
  const hasAnyQuote = items.some((i) => i.changePct !== null);

  return (
    <div className="watchlist-body">
      {errorMsg && !hasAnyQuote && (
        <div className="fund-inline-error">
          板块行情拉取异常（{errorMsg}），可点击右上角刷新重试
        </div>
      )}

      {loading && !hasAnyQuote ? (
        <div className="watchlist-empty">板块数据加载中…</div>
      ) : items.length === 0 ? (
        <div className="watchlist-empty">暂无板块数据</div>
      ) : (
        items.map((item) => {
          const pctTrend = item.changePct !== null ? getTrendClass(item.changePct) : 'flat';
          const streakTrend =
            item.streakDays !== null && item.streakDays !== 0
              ? item.streakDays > 0
                ? 'up'
                : 'down'
              : 'flat';
          const breadthTitle =
            item.upCount !== null && item.downCount !== null
              ? `${item.name} · 板块内涨 ${item.upCount} / 跌 ${item.downCount}，点击查看归属基金`
              : `点击查看 ${item.name} 板块基金`;

          return (
            <button
              key={item.code}
              type="button"
              className="sector-row"
              title={breadthTitle}
              onClick={() => onSelectSector(item.code)}
            >
              <span className="sector-name">{item.name}</span>

              <span className={`sector-streak-badge num ${streakTrend}`}>
                {formatStreakLabel(item.streakDays)}
              </span>

              <span className={`pct-pill num ${pctTrend}`}>
                {item.changePct !== null ? formatSigned(item.changePct, '%') : '--'}
              </span>

              <span className="sector-row-arrow" aria-hidden="true">
                ›
              </span>
            </button>
          );
        })
      )}
    </div>
  );
}
