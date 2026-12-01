import { useMemo } from 'react';
import type {
  FundCode,
  SectorFundItem,
  SectorFundSortBy,
  SectorOverviewItem,
} from '../types/market';
import { formatSigned, getTrendClass } from '../lib/format';
import { formatStreakLabel } from '../lib/sectorOverview';

interface SectorFundsViewProps {
  sector: SectorOverviewItem | null;
  sectorCode: string;
  funds: SectorFundItem[];
  loading: boolean;
  errorMsg: string | null;
  sortBy: SectorFundSortBy;
  fundWatchlist: FundCode[];
  hideNames: boolean;
  onChangeSort: (sortBy: SectorFundSortBy) => void;
  onSelectFund: (code: FundCode) => void;
  onAddFund: (code: FundCode) => void;
  onRemoveFund: (code: FundCode) => void;
  onBack: () => void;
}

const SORT_OPTIONS: Array<{ value: SectorFundSortBy; label: string }> = [
  { value: 'RZDF', label: '日涨幅' },
  { value: 'SYL_Y', label: '近1月' },
  { value: 'SYL_1N', label: '近1年' },
];

function shortDate(dateStr: string): string {
  return dateStr.length >= 10 ? dateStr.slice(5) : dateStr;
}

function pickMetricPct(item: SectorFundItem, sortBy: SectorFundSortBy): number | null {
  if (sortBy === 'SYL_Y') return item.monthChangePct;
  if (sortBy === 'SYL_1N') return item.yearChangePct;
  return item.dayChangePct;
}

export function SectorFundsView({
  sector,
  sectorCode,
  funds,
  loading,
  errorMsg,
  sortBy,
  fundWatchlist,
  hideNames,
  onChangeSort,
  onSelectFund,
  onAddFund,
  onRemoveFund,
  onBack,
}: SectorFundsViewProps) {
  const watchlistSet = useMemo(() => new Set(fundWatchlist), [fundWatchlist]);
  const sectorName = sector?.name ?? sectorCode;
  const sectorPct = sector?.changePct ?? null;
  const sectorTrend = sectorPct !== null ? getTrendClass(sectorPct) : 'flat';
  const streakDays = sector?.streakDays ?? null;
  const streakTrend =
    streakDays !== null && streakDays !== 0 ? (streakDays > 0 ? 'up' : 'down') : 'flat';

  return (
    <section className="card watchlist-card sector-funds-card" aria-label={`${sectorName}板块基金`}>
      <div className="section-header sector-funds-header">
        <div className="sector-funds-title-group">
          <button
            type="button"
            className="back-btn"
            aria-label="返回板块总览"
            onClick={onBack}
          >
            ← 返回
          </button>
          <span className="sector-funds-title">{sectorName}</span>
        </div>

        <div className="sector-funds-badges num">
          {streakDays !== null && (
            <span className={`sector-streak-badge ${streakTrend}`}>
              {formatStreakLabel(streakDays)}
            </span>
          )}
          <span className={`sector-header-pct ${sectorTrend}`}>
            {sectorPct !== null ? formatSigned(sectorPct, '%') : '--'}
          </span>
        </div>
      </div>

      <div className="sector-fund-toolbar">
        <div className="sector-fund-sort-group" role="tablist" aria-label="基金排序维度">
          {SORT_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              type="button"
              role="tab"
              aria-selected={sortBy === opt.value}
              className={`group-pill ${sortBy === opt.value ? 'active' : ''}`}
              onClick={() => onChangeSort(opt.value)}
            >
              {opt.label}
            </button>
          ))}
        </div>
        <span className="sector-fund-hint">点基金看盘中估值</span>
      </div>

      <div className="watchlist-body">
        {loading ? (
          <div className="watchlist-empty">正在加载板块基金…</div>
        ) : errorMsg ? (
          <div className="watchlist-empty">板块基金加载失败（{errorMsg}）</div>
        ) : funds.length === 0 ? (
          <div className="watchlist-empty">暂未找到该板块归属基金</div>
        ) : (
          funds.map((fund) => {
            const metricPct = pickMetricPct(fund, sortBy);
            const trend = metricPct !== null ? getTrendClass(metricPct) : 'flat';
            const inList = watchlistSet.has(fund.code);

            return (
              <div key={fund.code} className="sector-fund-row">
                <button
                  type="button"
                  className="sector-fund-main"
                  onClick={() => onSelectFund(fund.code)}
                >
                  <div className="sector-fund-info">
                    <div className="stock-name">
                      {hideNames ? fund.code : fund.name}
                    </div>
                    <div className="stock-code num">
                      {fund.code}
                      {fund.navDate ? ` · ${shortDate(fund.navDate)}` : ''}
                    </div>
                  </div>
                  <span className={`pct-pill num ${trend}`}>
                    {metricPct !== null ? formatSigned(metricPct, '%') : '--'}
                  </span>
                </button>

                <button
                  type="button"
                  className={`sector-fund-add-btn ${inList ? 'added' : ''}`}
                  title={inList ? '从自选基金移除' : '加入自选基金'}
                  aria-label={inList ? `从自选基金移除 ${fund.name}` : `将 ${fund.name} 加入自选基金`}
                  onClick={() => (inList ? onRemoveFund(fund.code) : onAddFund(fund.code))}
                >
                  {inList ? '✓' : '+'}
                </button>
              </div>
            );
          })
        )}
      </div>
    </section>
  );
}
