import { useEffect, useState } from 'react';
import { normalizeStockSymbols } from '../lib/marketSymbols';
import { getShanghaiDateStr } from '../lib/marketHours';
import {
  STOCK_EVENT_LABELS,
  getStockEventRange,
  getStockNoticeListUrl,
  type StockEvent,
  type StockEventKind,
  type StockEventScope,
} from '../lib/stockEvents';
import { fetchStockEvents, type StockEventsResult } from '../providers/stockEvents';
import type { StockSymbol } from '../types/market';
import './StockEventsPage.css';

const KINDS = Object.keys(STOCK_EVENT_LABELS) as StockEventKind[];
const WEEKDAYS = ['日', '一', '二', '三', '四', '五', '六'];
const SCOPES = { week: '本周', upcoming: '未来 30 天' } as const;

interface StockEventsPageProps {
  watchlist: StockSymbol[];
  hydrated: boolean;
  hideNames: boolean;
  refreshToken: number;
  onBack: () => void;
  onRefresh: () => void;
}

function showDay(date: string): string {
  return date.slice(5).replace('-', '/');
}

function dayGroup(events: StockEvent[]): Map<string, StockEvent[]> {
  const groups = new Map<string, StockEvent[]>();
  for (const event of events) {
    const list = groups.get(event.date);
    if (list) list.push(event);
    else groups.set(event.date, [event]);
  }
  return groups;
}

export function StockEventsPage({
  watchlist, hydrated, hideNames, refreshToken, onBack, onRefresh,
}: StockEventsPageProps) {
  const [scope, setScope] = useState<StockEventScope>('week');
  const [kind, setKind] = useState<StockEventKind | 'all'>('all');
  const [response, setResponse] = useState<{ key: string; result: StockEventsResult } | null>(null);
  const today = getShanghaiDateStr();
  const { start, end } = getStockEventRange(scope, today);
  const symbolsKey = normalizeStockSymbols(watchlist).sort().join(',');
  const symbolsCount = symbolsKey ? symbolsKey.split(',').length : 0;
  const requestKey = `${symbolsKey}|${start}|${end}|${refreshToken}`;

  useEffect(() => {
    if (!hydrated || !symbolsKey) return;
    const controller = new AbortController();
    void fetchStockEvents(symbolsKey.split(','), { start, end }, { signal: controller.signal }).then(
      (result) => {
        if (!controller.signal.aborted) setResponse({ key: requestKey, result });
      },
      () => {
        if (!controller.signal.aborted) {
          setResponse({ key: requestKey, result: { events: [], incompleteKinds: KINDS } });
        }
      }
    );
    return () => controller.abort();
  }, [hydrated, symbolsKey, start, end, requestKey]);

  const result = response?.key === requestKey ? response.result : null;
  const loading = !hydrated || (symbolsCount > 0 && !result);
  const incomplete = result?.incompleteKinds ?? [];
  const events = (result?.events ?? []).filter((event) => kind === 'all' || event.kind === kind);
  const groups = dayGroup(events);
  const filterIncomplete = kind === 'all' ? incomplete.length > 0 : incomplete.includes(kind);

  return (
    <section className="card stock-events" aria-labelledby="stock-events-title">
      <header className="stock-events-head">
        <div className="stock-events-heading">
          <div>
            <div className="stock-events-kicker">我的自选 · 事件日历</div>
            <h1 id="stock-events-title">公告与事件</h1>
          </div>
          <button type="button" className="text-btn" onClick={onBack}>返回看盘</button>
        </div>
        <div className="stock-events-range">
          <div className="stock-events-switch" role="group" aria-label="日期范围">
            {(Object.keys(SCOPES) as StockEventScope[]).map((option) => (
              <button key={option} type="button" aria-pressed={scope === option} onClick={() => setScope(option)}>
                {SCOPES[option]}
              </button>
            ))}
          </div>
          <span className="num" aria-label={`${start} 至 ${end}`}>{showDay(start)}–{showDay(end)}</span>
        </div>
        <div className="stock-events-filters" role="group" aria-label="事件类型">
          {(['all', ...KINDS] as const).map((option) => (
            <button key={option} type="button" className="sort-chip" aria-pressed={kind === option}
              onClick={() => setKind(option)}>
              {option === 'all' ? '全部' : STOCK_EVENT_LABELS[option]}
            </button>
          ))}
        </div>
      </header>

      <div className="stock-events-body" aria-busy={loading}>
        {incomplete.length > 0 && (
          <div className="stock-events-warning" role="status">
            <span>{incomplete.map((item) => STOCK_EVENT_LABELS[item]).join('、')}数据未加载完整</span>
            <button type="button" className="text-btn" onClick={onRefresh}>重试</button>
          </div>
        )}
        {loading ? (
          <div className="watchlist-empty" role="status">正在加载自选股事件…</div>
        ) : symbolsCount === 0 ? (
          <div className="watchlist-empty">还没有自选股，添加后即可查看相关事件。</div>
        ) : events.length === 0 ? (
          <div className="watchlist-empty">
            {filterIncomplete ? '暂无法确认这个时段是否有相关事件。' : '这段时间没有相关的自选股事件。'}
          </div>
        ) : [...groups].map(([date, items]) => {
          const weekday = WEEKDAYS[new Date(`${date}T00:00:00Z`).getUTCDay()];
          return (
            <section key={date} className="stock-events-day" aria-label={date}>
              <h2 className="stock-events-date">
                <time dateTime={date} className="num">{showDay(date)}</time>
                <span>周{weekday}</span>
                {date === today && <span className="stock-events-today">今天</span>}
                <span className="stock-events-tally num">{items.length} 项</span>
              </h2>
              <ul>
                {items.map((event) => {
                  const code = event.symbol.slice(2);
                  return (
                    <li key={event.id} className="stock-events-row">
                      <div className="stock-events-entry">
                        <div className="stock-events-meta">
                          <span className="stock-events-tag" data-kind={event.kind}>
                            {STOCK_EVENT_LABELS[event.kind]}
                          </span>
                          {!hideNames && event.name && <span className="stock-events-name">{event.name}</span>}
                          <span className="num">{code}</span>
                        </div>
                        <strong>{event.title}</strong>
                        {event.detail && <div className="stock-events-detail">{event.detail}</div>}
                      </div>
                      {event.scheduled ? (
                        <span className="stock-events-pending">预约 · 未披露</span>
                      ) : (
                        <a href={event.originalUrl ?? getStockNoticeListUrl(event.symbol)}
                          target="_blank" rel="noopener noreferrer"
                          aria-label={`${code} ${event.title}：${event.originalUrl ? '查看公告原文' : '查询公司公告'}`}>
                          {event.originalUrl ? '原文' : '查公告'} <span aria-hidden="true">↗</span>
                        </a>
                      )}
                    </li>
                  );
                })}
              </ul>
            </section>
          );
        })}
      </div>
      <footer className="stock-events-footer">
        <span className="num">{symbolsCount} 只自选 · {loading ? '更新中' : `${events.length} 项事件`}</span>
        <span>东方财富 · 以公告为准</span>
      </footer>
    </section>
  );
}
