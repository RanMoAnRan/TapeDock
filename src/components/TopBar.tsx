import { useMemo } from 'react';
import type { DataFreshness, MarketStatus } from '../types/market';
import { getMarketStatusLabel } from '../lib/marketHours';
import { formatTimeShort } from '../lib/format';
import { isMobileRuntime } from '../lib/platform';

interface TopBarProps {
  freshness: DataFreshness;
  marketStatus: MarketStatus;
  lastFetchedAt: number | null;
  stealthMode: boolean;
  searchOpen: boolean;
  searchPopoverId: string;
  isRefreshing: boolean;
  canGoHome?: boolean;
  onGoHome?: () => void;
  calendarOpen: boolean;
  onToggleCalendar?: () => void;
  onToggleStealth: () => void;
  onToggleBoss: () => void;
  onToggleSettings: () => void;
  onRefresh: () => void;
}

export function TopBar({
  freshness,
  marketStatus,
  lastFetchedAt,
  stealthMode,
  searchOpen,
  searchPopoverId,
  isRefreshing,
  canGoHome = false,
  onGoHome,
  calendarOpen,
  onToggleCalendar,
  onToggleStealth,
  onToggleBoss,
  onToggleSettings,
  onRefresh,
}: TopBarProps) {
  const isMobile = useMemo(() => isMobileRuntime(), []);
  const brandLabel = stealthMode ? 'Notes' : 'TD';
  let pillClass: string = 'closed';
  let pillText = getMarketStatusLabel(marketStatus);

  if (marketStatus === 'calendar_unknown') {
    pillClass = 'cached';
  } else if (freshness === 'partial') {
    pillClass = 'cached';
    pillText = `部分更新 · ${formatTimeShort(lastFetchedAt)}`;
  } else if (freshness === 'cached') {
    pillClass = 'cached';
    pillText = `缓存 · ${formatTimeShort(lastFetchedAt)}`;
  } else if (freshness === 'error') {
    pillClass = 'error';
    pillText = '离线';
  } else if (freshness === 'live' && marketStatus === 'trading') {
    pillClass = 'live';
    pillText = `实时 · ${formatTimeShort(lastFetchedAt)}`;
  } else if (freshness === 'live') {
    pillClass = 'closed';
    pillText = `${getMarketStatusLabel(marketStatus)} · ${formatTimeShort(lastFetchedAt)}`;
  }

  return (
    <header className="topbar">
      <div className="brand-group">
        {canGoHome && onGoHome ? (
          <button
            type="button"
            className="brand-title brand-home-btn"
            title="返回自选首页"
            onClick={onGoHome}
          >
            {brandLabel}
          </button>
        ) : (
          <span className="brand-title">{brandLabel}</span>
        )}
        <span className={`status-pill ${pillClass} num`}>
          <span className="status-dot" />
          <span className="status-pill-label" title={pillText}>{pillText}</span>
        </span>
      </div>

      <div className="icon-actions">
        <button
          type="button"
          className={`icon-btn ${searchOpen ? 'active' : ''}`}
          title="搜索添加股票或基金 (/ 或 ⌘K)"
          aria-label="搜索添加股票或基金"
          aria-expanded={searchOpen}
          aria-controls={searchPopoverId}
          popoverTarget={searchPopoverId}
          popoverTargetAction="toggle"
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <circle cx="11" cy="11" r="7" />
            <path d="M20 20l-3.5-3.5" strokeLinecap="round" />
          </svg>
        </button>

        {onToggleCalendar && (
          <button
            type="button"
            className={`icon-btn ${calendarOpen ? 'active' : ''}`}
            title="公告与事件日历"
            aria-label="公告与事件日历"
            aria-pressed={calendarOpen}
            onClick={onToggleCalendar}
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <rect x="4" y="5" width="16" height="15" rx="2" />
              <path d="M8 3v4m8-4v4M4 10h16m-12 4h2m4 0h2" strokeLinecap="round" />
            </svg>
          </button>
        )}

        <button
          type="button"
          className={`icon-btn ${stealthMode ? 'active' : ''}`}
          title={stealthMode ? '退出极简摸鱼模式 (S)' : '开启极简摸鱼模式 (S)'}
          aria-label="切换极简摸鱼模式"
          onClick={onToggleStealth}
        >
          {stealthMode ? (
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M3 3l18 18" strokeLinecap="round" />
              <path d="M10.6 10.6a2 2 0 002.8 2.8" />
              <path d="M9.9 5.1A10.9 10.9 0 0112 5c6 0 9.5 7 9.5 7a18 18 0 01-3.3 4.3" strokeLinecap="round" />
              <path d="M6.2 6.2A18.2 18.2 0 002.5 12s3.5 7 9.5 7a10.4 10.4 0 004.2-.9" strokeLinecap="round" />
            </svg>
          ) : (
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M2.5 12S6 5 12 5s9.5 7 9.5 7-3.5 7-9.5 7-9.5-7-9.5-7z" />
              <circle cx="12" cy="12" r="3" />
            </svg>
          )}
        </button>

        <button
          type="button"
          className="icon-btn"
          title={isMobile ? '老板键：一键切伪装工具页' : '老板键：一键切伪装工具页 (B)'}
          aria-label="老板键伪装"
          onClick={onToggleBoss}
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <rect x="4" y="4" width="16" height="16" rx="2" />
            <path d="M8 9h8M8 13h8M8 17h5" strokeLinecap="round" />
          </svg>
        </button>

        <button
          type="button"
          className="icon-btn"
          title="偏好设置"
          aria-label="打开偏好设置"
          onClick={onToggleSettings}
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <circle cx="12" cy="12" r="3" />
            <path
              d="M19.4 15a1.65 1.65 0 00.33 1.82l.06.06a2 2 0 01-2.83 2.83l-.06-.06a1.65 1.65 0 00-1.82-.33 1.65 1.65 0 00-1 1.51V21a2 2 0 01-4 0v-.09A1.65 1.65 0 009 19.4a1.65 1.65 0 00-1.82.33l-.06.06a2 2 0 01-2.83-2.83l.06-.06a1.65 1.65 0 00.33-1.82 1.65 1.65 0 00-1.51-1H3a2 2 0 010-4h.09A1.65 1.65 0 004.6 9a1.65 1.65 0 00-.33-1.82l-.06-.06a2 2 0 012.83-2.83l.06.06a1.65 1.65 0 001.82.33H9a1.65 1.65 0 001-1.51V3a2 2 0 014 0v.09a1.65 1.65 0 001 1.51 1.65 1.65 0 001.82-.33l.06-.06a2 2 0 012.83 2.83l-.06.06a1.65 1.65 0 00-.33 1.82V9c.26.6.77 1 1.51 1H21a2 2 0 010 4h-.09a1.65 1.65 0 00-1.51 1z"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </button>

        <button
          type="button"
          className="icon-btn"
          title="立即刷新 (R)"
          aria-label="立即刷新"
          disabled={isRefreshing}
          onClick={onRefresh}
        >
          <svg
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            className={isRefreshing ? 'spinning' : ''}
          >
            <path d="M21 12a9 9 0 11-2.64-6.36" strokeLinecap="round" />
            <path d="M21 3v6h-6" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
      </div>
    </header>
  );
}
