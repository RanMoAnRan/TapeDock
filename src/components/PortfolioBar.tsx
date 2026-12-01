import type { PortfolioSummary } from '../lib/portfolio';
import { formatMoneySigned } from '../lib/portfolio';
import { formatSigned, getTrendClass } from '../lib/format';

interface PortfolioBarProps {
  summary: PortfolioSummary;
  masked: boolean;
  onToggleMask: () => void;
}

export function PortfolioBar({ summary, masked, onToggleMask }: PortfolioBarProps) {
  if (summary.count === 0) return null;

  const todayTrend = getTrendClass(summary.todayPnl);
  const totalTrend = getTrendClass(summary.totalPnl);

  return (
    <section className="card portfolio-bar" aria-label="持仓盈亏概览">
      <div className="portfolio-cell">
        <span className="portfolio-label">今日盈亏</span>
        <span className={`portfolio-val num ${todayTrend}`}>
          {formatMoneySigned(summary.todayPnl, masked)}
        </span>
      </div>

      <div className="portfolio-cell">
        <span className="portfolio-label">累计盈亏 ({summary.count})</span>
        <span className={`portfolio-val num ${totalTrend}`}>
          {formatMoneySigned(summary.totalPnl, masked)}{' '}
          <span className="portfolio-pct">({formatSigned(summary.totalPnlPct, '%')})</span>
        </span>
      </div>

      <button
        type="button"
        className="mini-btn"
        title={masked ? '显示持仓金额' : '隐藏持仓金额'}
        aria-label={masked ? '显示持仓金额' : '隐藏持仓金额'}
        onClick={onToggleMask}
      >
        {masked ? '∗' : '¥'}
      </button>
    </section>
  );
}
