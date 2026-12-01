import { useEffect, useMemo, useState } from 'react';
import type {
  FundCode,
  FundDetailChartTab,
  FundEstimateResult,
  FundHoldingsMeta,
  FundNavHistoryItem,
  FundNavInfo,
  FundPerfRange,
  SectorChartPeriod,
  StockSymbol,
} from '../types/market';
import { formatPrice, formatSigned, getTrendClass } from '../lib/format';
import { computeFundSectorDistribution } from '../lib/fundEstimate';
import { getShanghaiDateStr } from '../lib/marketHours';
import { useFundDetailCharts } from '../hooks/useFundDetailCharts';
import { FundPerformanceChart } from './FundPerformanceChart';
import { IntradayChart } from './IntradayChart';
import { DailyKlineChart } from './DailyKlineChart';

interface FundDetailProps {
  code: FundCode;
  navInfo?: FundNavInfo;
  meta?: FundHoldingsMeta;
  estimate: FundEstimateResult;
  history: FundNavHistoryItem[];
  historyLoading: boolean;
  historyError: string | null;
  sourceSector?: { code: string; name: string; quoteSecid?: string } | null;
  refreshToken?: number;
  navCodes: FundCode[];
  inWatchlist: boolean;
  hideNames: boolean;
  onNavigate: (code: FundCode) => void;
  onAdd: (code: FundCode) => void;
  onRemove: (code: FundCode) => void;
  onSelectStock: (symbol: StockSymbol, name?: string) => void;
  onBack: () => void;
}

const PERF_RANGES: Array<{ value: FundPerfRange; label: string }> = [
  { value: 'y', label: '近1月' },
  { value: '3y', label: '近3月' },
  { value: '6y', label: '近6月' },
  { value: 'n', label: '近1年' },
  { value: '3n', label: '近3年' },
];

const SECTOR_PERIODS: Array<{ value: SectorChartPeriod; label: string }> = [
  { value: 'intraday', label: '分时' },
  { value: 'day', label: '日K' },
  { value: 'week', label: '周K' },
  { value: 'month', label: '月K' },
];

function isTypingElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
}

function shortDate(dateStr: string): string {
  return dateStr.length >= 10 ? dateStr.slice(5) : dateStr;
}

function getChangeTypeClass(changeType: string): string {
  if (changeType.includes('增') || changeType.includes('新')) return 'inc';
  if (changeType.includes('减')) return 'dec';
  return 'hold';
}

export function FundDetail({
  code,
  navInfo,
  meta,
  estimate,
  history,
  historyLoading,
  historyError,
  sourceSector,
  refreshToken = 0,
  navCodes,
  inWatchlist,
  hideNames,
  onNavigate,
  onAdd,
  onRemove,
  onSelectStock,
  onBack,
}: FundDetailProps) {
  const [chartTab, setChartTab] = useState<FundDetailChartTab>('perf');
  const [perfRange, setPerfRange] = useState<FundPerfRange>('3y');
  const [sectorPeriod, setSectorPeriod] = useState<SectorChartPeriod>('intraday');
  const [manualSectorName, setManualSectorName] = useState<string | null>(null);

  // Reset manual sector override when switching to a different fund
  useEffect(() => {
    setManualSectorName(null);
  }, [code]);

  const navIndex = navCodes.indexOf(code);
  const canNavigate = navCodes.length > 1 && navIndex !== -1;

  useEffect(() => {
    if (!canNavigate) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (isTypingElement(e.target) || e.metaKey || e.ctrlKey || e.altKey) return;
      const lower = e.key.toLowerCase();
      if (lower === 'j' || e.key === ']') {
        e.preventDefault();
        onNavigate(navCodes[(navIndex + 1) % navCodes.length]);
      } else if (lower === 'k' || e.key === '[') {
        e.preventDefault();
        onNavigate(navCodes[(navIndex - 1 + navCodes.length) % navCodes.length]);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [canNavigate, navIndex, navCodes, onNavigate]);

  const todayStr = getShanghaiDateStr();
  const isTodayOfficial = Boolean(
    estimate.officialNavDate && estimate.officialNavDate >= todayStr
  );
  const isEstimated = estimate.status === 'estimated';
  const isConfirmed = estimate.status === 'confirmed';

  const primaryPct = estimate.displayChangePct;
  const primaryNav = estimate.displayNav;
  const trend =
    estimate.status === 'unavailable' || primaryPct === null ? 'flat' : getTrendClass(primaryPct);

  const statusBadgeText = isEstimated
    ? estimate.source === 'etf'
      ? 'ETF联接估算'
      : '重仓实时估算'
    : isConfirmed
      ? isTodayOfficial
        ? '今日净值已更新'
        : `官方净值 ${shortDate(estimate.officialNavDate)}`
      : '暂无盘中估值';

  const totalTop10Weight = useMemo(
    () => estimate.holdingRows.reduce((sum, r) => sum + r.weightPct, 0),
    [estimate.holdingRows]
  );
  const sectorDistribution = useMemo(
    () => computeFundSectorDistribution(meta?.holdings ?? []),
    [meta?.holdings]
  );
  const topSectors = useMemo(() => sectorDistribution.slice(0, 4), [sectorDistribution]);
  const trackingIndexName = meta?.trackingIndexName?.trim() || null;

  const {
    perfSeries,
    perfLoading,
    perfError,
    target: chartTarget,
    inferredTheme,
    targetResolving,
    targetQuote,
    sectorIntraday,
    sectorKline,
    sectorChartLoading,
    sectorChartError,
  } = useFundDetailCharts({
    code,
    meta,
    primarySectorName: topSectors[0]?.name ?? null,
    sourceSector,
    chartTab,
    perfRange,
    sectorPeriod,
    manualSectorName,
    refreshToken,
  });

  // Prepend consensus holding theme (e.g. 机器人 for 017994) ahead of legacy Shenwan industry pills
  const displaySectors = (() => {
    if (!inferredTheme) return topSectors;
    const deduped = topSectors.filter((s) => s.name !== inferredTheme.name);
    return [
      {
        name: inferredTheme.name,
        weightPct: inferredTheme.matchedWeightPct,
        holdingCount: inferredTheme.matchedCount,
      },
      ...deduped,
    ].slice(0, 4);
  })();

  const targetPctTrend =
    targetQuote?.changePct !== null && targetQuote?.changePct !== undefined
      ? getTrendClass(targetQuote.changePct)
      : 'flat';
  const targetPriceDecimals = chartTarget?.kind === 'etf' ? 3 : 2;
  const targetDisplayName = chartTarget
    ? hideNames
      ? (chartTarget.kind === 'etf' && meta?.etfCode) ||
        chartTarget.secid.split('.')[1] ||
        chartTarget.secid
      : chartTarget.name
    : '';

  return (
    <section className="card detail-card fund-detail-card" aria-label="基金详情与重仓持仓">
      <div className="detail-header">
        <div className="detail-nav-left">
          <button type="button" className="text-btn" onClick={onBack}>
            ← 返回
          </button>
          {canNavigate && (
            <div className="detail-stepper">
              <button
                type="button"
                className="mini-btn"
                title="上一只自选基金 (K / [)"
                aria-label="上一只自选基金"
                onClick={() => onNavigate(navCodes[(navIndex - 1 + navCodes.length) % navCodes.length])}
              >
                ‹
              </button>
              <span className="stock-code num">
                {navIndex + 1}/{navCodes.length}
              </span>
              <button
                type="button"
                className="mini-btn"
                title="下一只自选基金 (J / ])"
                aria-label="下一只自选基金"
                onClick={() => onNavigate(navCodes[(navIndex + 1) % navCodes.length])}
              >
                ›
              </button>
            </div>
          )}
        </div>

        <button
          type="button"
          className={`add-chip ${inWatchlist ? 'added' : ''}`}
          onClick={() => (inWatchlist ? onRemove(code) : onAdd(code))}
        >
          {inWatchlist ? '已自选' : '+ 自选基金'}
        </button>
      </div>

      <div className="fund-detail-scroll">
        {/* Hero Valuation Summary */}
        <div className="fund-hero">
          <div className="fund-hero-title-row">
            <span className="detail-name">{hideNames ? code : navInfo?.name || code}</span>
            <span className="stock-code num">{code}</span>
          </div>

          <div className="fund-hero-price-row">
            <span className={`detail-price num ${trend}`}>
              {primaryPct !== null ? formatSigned(primaryPct, '%') : '--'}
            </span>
            <span
              className={`fund-badge ${isEstimated ? 'est' : isConfirmed ? 'confirmed' : 'muted'}`}
            >
              {statusBadgeText}
            </span>
          </div>

          <div className="fund-metrics-grid num">
            <div className="fund-metric-cell">
              <span className="fund-metric-label">{isEstimated ? '估算净值' : '单位净值'}</span>
              <span className="fund-metric-val">
                {primaryNav !== null ? formatPrice(primaryNav, 4) : '--'}
              </span>
            </div>
            <div className="fund-metric-cell">
              <span className="fund-metric-label">
                最新官方 ({shortDate(estimate.officialNavDate) || '--'})
              </span>
              <span className="fund-metric-val">
                {estimate.officialNav !== null ? formatPrice(estimate.officialNav, 4) : '--'}
              </span>
            </div>
            <div className="fund-metric-cell">
              <span className="fund-metric-label">
                {meta?.etfCode ? '联接仓位' : '股票仓位'}
              </span>
              <span className="fund-metric-val">
                {estimate.exposurePct !== null
                  ? `${estimate.exposurePct.toFixed(1)}%`
                  : meta?.stockRatioPct !== null && meta?.stockRatioPct !== undefined
                    ? `${meta.stockRatioPct.toFixed(1)}%`
                    : '--'}
              </span>
            </div>
          </div>
        </div>

        {/* Dual-Tab Chart Card: Performance Trend & Associated Sector Live K-line */}
        <div className="fund-chart-card">
          <div className="fund-chart-tabs" role="tablist" aria-label="基金图表切换">
            <button
              type="button"
              role="tab"
              aria-selected={chartTab === 'perf'}
              className={`fund-chart-tab ${chartTab === 'perf' ? 'active' : ''}`}
              onClick={() => setChartTab('perf')}
            >
              业绩走势
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={chartTab === 'sector'}
              className={`fund-chart-tab ${chartTab === 'sector' ? 'active' : ''}`}
              onClick={() => setChartTab('sector')}
            >
              <span className="fund-chart-tab-label">
                板块K线{chartTarget ? ` · ${targetDisplayName}` : ''}
              </span>
              {targetQuote?.changePct !== null && targetQuote?.changePct !== undefined && (
                <span className={`fund-chart-tab-pct num ${targetPctTrend}`}>
                  {formatSigned(targetQuote.changePct, '%')}
                </span>
              )}
            </button>
          </div>

          {chartTab === 'perf' ? (
            <div className="fund-chart-body">
              <FundPerformanceChart
                series={perfSeries}
                loading={perfLoading}
                error={perfError}
              />
              <div className="fund-chart-controls" role="tablist" aria-label="业绩统计周期">
                {PERF_RANGES.map((r) => (
                  <button
                    key={r.value}
                    type="button"
                    role="tab"
                    aria-selected={perfRange === r.value}
                    className={`fund-range-btn ${perfRange === r.value ? 'active' : ''}`}
                    onClick={() => setPerfRange(r.value)}
                  >
                    {r.label}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="fund-chart-body">
              {(targetResolving || !meta) && !chartTarget ? (
                <div className="fund-chart-empty">正在匹配关联板块…</div>
              ) : !chartTarget ? (
                <div className="fund-chart-empty">暂未识别该基金的关联板块或标的</div>
              ) : (
                <>
                  <div className="fund-sector-chart-head">
                    <span className="fund-sector-chart-title">
                      {targetDisplayName}
                      {targetQuote?.changePct !== null && targetQuote?.changePct !== undefined && (
                        <span className={`num ${targetPctTrend}`} style={{ marginLeft: 6 }}>
                          {formatSigned(targetQuote.changePct, '%')}
                        </span>
                      )}
                    </span>
                    <div className="fund-period-pills" role="tablist" aria-label="板块图表周期">
                      {SECTOR_PERIODS.map((p) => (
                        <button
                          key={p.value}
                          type="button"
                          role="tab"
                          aria-selected={sectorPeriod === p.value}
                          className={`fund-range-btn ${sectorPeriod === p.value ? 'active' : ''}`}
                          onClick={() => setSectorPeriod(p.value)}
                        >
                          {p.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {sectorChartLoading && !sectorIntraday && !sectorKline ? (
                    <div className="fund-chart-empty">
                      {sectorPeriod === 'intraday' ? '板块分时加载中…' : '板块K线加载中…'}
                    </div>
                  ) : sectorChartError && !sectorIntraday && !sectorKline ? (
                    <div className="fund-chart-empty">{sectorChartError}</div>
                  ) : sectorPeriod === 'intraday' ? (
                    sectorIntraday ? (
                      <IntradayChart series={sectorIntraday} priceDecimals={targetPriceDecimals} />
                    ) : (
                      <div className="fund-chart-empty">暂无板块分时数据</div>
                    )
                  ) : sectorKline ? (
                    <DailyKlineChart
                      key={`${sectorKline.symbol}:${sectorPeriod}`}
                      series={sectorKline}
                      priceDecimals={targetPriceDecimals}
                      captureWheel={false}
                      captureGlobalKeys={false}
                    />
                  ) : (
                    <div className="fund-chart-empty">暂无板块K线数据</div>
                  )}
                </>
              )}
            </div>
          )}
        </div>

        {/* Sector / Theme Breakdown */}
        {(displaySectors.length > 0 || trackingIndexName) && (
          <div className="fund-sector-bar">
            <span className="fund-sector-label">
              {displaySectors.length > 0 ? '所属板块' : '跟踪标的'}
            </span>
            <div className="fund-sector-pills num">
              {displaySectors.length > 0 ? (
                displaySectors.map((sec, idx) => {
                  const isActiveTarget =
                    chartTab === 'sector' &&
                    (manualSectorName === sec.name ||
                      (!manualSectorName && chartTarget?.sourceSectorName === sec.name));
                  return (
                    <button
                      key={sec.name}
                      type="button"
                      className={`fund-sector-pill clickable ${idx === 0 && !manualSectorName ? 'primary' : ''} ${isActiveTarget ? 'active' : ''}`}
                      title={`前十大重仓中「${sec.name}」合计占比 ${sec.weightPct.toFixed(2)}%，点击查看该板块实时K线`}
                      onClick={() => {
                        setManualSectorName(sec.name);
                        setChartTab('sector');
                      }}
                    >
                      {sec.name} {sec.weightPct.toFixed(1)}%
                    </button>
                  );
                })
              ) : (
                <button
                  type="button"
                  className={`fund-sector-pill clickable primary ${chartTab === 'sector' ? 'active' : ''}`}
                  title={`点击查看「${trackingIndexName}」实时K线`}
                  onClick={() => {
                    // For ETF feeder funds, preserve the precise etfSecid instead of fuzzy index lookup
                    if (meta?.etfSecid) {
                      setManualSectorName(null);
                    } else if (trackingIndexName) {
                      setManualSectorName(trackingIndexName);
                    }
                    setChartTab('sector');
                  }}
                >
                  {trackingIndexName}
                </button>
              )}
            </div>
          </div>
        )}

        {/* Holdings / Linked ETF Section */}
        <div className="fund-section">
          <div className="fund-section-head">
            <span className="fund-section-title">
              {meta?.etfCode ? '联接目标 ETF' : '前十大重仓股'}
            </span>
            {meta?.reportDate && (
              <span className="stock-code num">{meta.reportDate} 季报</span>
            )}
          </div>

          {meta?.etfCode && meta.etfStockSymbol ? (
            <button
              type="button"
              className="fund-etf-card"
              onClick={() => onSelectStock(meta.etfStockSymbol!)}
            >
              <div className="fund-etf-left">
                <div className="stock-name">
                  {hideNames ? meta.etfCode : meta.etfName || meta.etfCode}{' '}
                  {!hideNames && <span className="stock-code num">{meta.etfCode}</span>}
                </div>
                <div className="stock-code">
                  点击查看场内 ETF 分时 / K 线 ›
                </div>
              </div>
              <div className="fund-etf-right num">
                <div
                  className={`fund-etf-pct ${
                    estimate.etfLiveChangePct !== null
                      ? getTrendClass(estimate.etfLiveChangePct)
                      : 'flat'
                  }`}
                >
                  {estimate.etfLiveChangePct !== null
                    ? formatSigned(estimate.etfLiveChangePct, '%')
                    : '--'}
                </div>
                <div className="stock-code">
                  {estimate.etfLivePrice !== null ? formatPrice(estimate.etfLivePrice, 3) : '--'}
                </div>
              </div>
            </button>
          ) : estimate.holdingRows.length > 0 ? (
            <>
              <div className="fund-table-wrap" role="region" aria-label="前十大重仓股持仓" tabIndex={0}>
                <table className="fund-table">
                  <thead>
                    <tr>
                      <th scope="col">股票</th>
                      <th scope="col" className="align-right">占比</th>
                      <th scope="col" className="align-right">实时涨跌</th>
                      <th scope="col" className="align-right">变动</th>
                    </tr>
                  </thead>
                  <tbody>
                    {estimate.holdingRows.map((row) => {
                      const clickable = row.stockSymbol !== null;
                      const pctTrend =
                        row.liveChangePct !== null ? getTrendClass(row.liveChangePct) : 'flat';
                      return (
                        <tr
                          key={row.secid}
                          className={clickable ? 'clickable' : undefined}
                          tabIndex={clickable ? 0 : undefined}
                          title={clickable ? '点击查看该重仓股分时 / K 线' : undefined}
                          onClick={() => {
                            if (row.stockSymbol) onSelectStock(row.stockSymbol, row.name);
                          }}
                          onKeyDown={(e) => {
                            if (clickable && (e.key === 'Enter' || e.key === ' ')) {
                              e.preventDefault();
                              if (row.stockSymbol) onSelectStock(row.stockSymbol, row.name);
                            }
                          }}
                        >
                          <td>
                            <div className="fund-holding-name-row">
                              <span className="fund-holding-name">
                                {hideNames ? row.code : row.name}
                              </span>
                              {row.marketTag && (
                                <span className="fund-badge mkt">{row.marketTag}</span>
                              )}
                              {clickable && <span className="fund-row-chevron">›</span>}
                            </div>
                            <div className="stock-code num">
                              {row.code}
                              {row.industryName ? ` · ${row.industryName}` : ''}
                            </div>
                          </td>
                          <td className="align-right num">{row.weightPct.toFixed(2)}%</td>
                          <td className={`align-right num ${pctTrend}`}>
                            {row.liveChangePct !== null
                              ? formatSigned(row.liveChangePct, '%')
                              : '--'}
                          </td>
                          <td className="align-right">
                            {row.changeType ? (
                              <span
                                className={`fund-delta-tag ${getChangeTypeClass(row.changeType)}`}
                              >
                                {row.changeType}
                              </span>
                            ) : (
                              <span className="stock-code">--</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <div className="fund-holdings-summary num">
                <span>前十重仓合计 {totalTop10Weight.toFixed(2)}%</span>
                {estimate.status === 'estimated' && estimate.matchedWeightPct > 0 && (
                  <span>已匹配行情 {estimate.matchedWeightPct.toFixed(1)}%</span>
                )}
              </div>
            </>
          ) : !meta ? (
            <div className="fund-empty-holdings">重仓持仓加载中...</div>
          ) : (
            <div className="fund-empty-holdings">
              该基金最新季报未披露股票重仓或联接 ETF（可能为债券/货币型基金），暂不提供盘中重仓估算。
            </div>
          )}

          <p className="fund-disclaimer">
            盘中涨跌幅基于最新季报前十大重仓/联接ETF实时行情估算，仅供参考，以晚间官方净值为准。
          </p>
        </div>

        {/* Recent Official NAV History */}
        <div className="fund-section">
          <div className="fund-section-head">
            <span className="fund-section-title">近期官方净值</span>
            <span className="stock-code">近 10 个交易日</span>
          </div>

          {historyLoading && history.length === 0 ? (
            <div className="fund-empty-holdings">历史净值加载中...</div>
          ) : historyError && history.length === 0 ? (
            <div className="fund-empty-holdings">{historyError}</div>
          ) : history.length === 0 ? (
            <div className="fund-empty-holdings">暂无历史净值数据</div>
          ) : (
            <div className="fund-table-wrap" role="region" aria-label="近期官方净值" tabIndex={0}>
              <table className="fund-table num">
                <thead>
                  <tr>
                    <th scope="col">日期</th>
                    <th scope="col" className="align-right">单位净值</th>
                    <th scope="col" className="align-right">日涨跌</th>
                    <th scope="col" className="align-right">累计净值</th>
                  </tr>
                </thead>
                <tbody>
                  {history.map((item) => {
                    const rowTrend =
                      item.changePct !== null ? getTrendClass(item.changePct) : 'flat';
                    return (
                      <tr key={item.date}>
                        <td>{item.date}</td>
                        <td className="align-right">{formatPrice(item.nav, 4)}</td>
                        <td className={`align-right ${rowTrend}`}>
                          {item.changePct !== null ? formatSigned(item.changePct, '%') : '--'}
                        </td>
                        <td className="align-right">
                          {item.accNav !== null ? formatPrice(item.accNav, 4) : '--'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
