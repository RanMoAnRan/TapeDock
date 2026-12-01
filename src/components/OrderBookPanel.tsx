import type { OrderBookLevel } from '../types/market';
import { formatPrice } from '../lib/format';

interface OrderBookPanelProps {
  bids: OrderBookLevel[];
  asks: OrderBookLevel[];
  prevClose: number;
  priceDecimals: number;
}

const BID_LABELS = ['买1', '买2', '买3', '买4', '买5'];
const ASK_LABELS = ['卖1', '卖2', '卖3', '卖4', '卖5'];

export function OrderBookPanel({
  bids,
  asks,
  prevClose,
  priceDecimals,
}: OrderBookPanelProps) {
  if (bids.length === 0 && asks.length === 0) return null;

  const maxVol = Math.max(
    ...bids.map((b) => b.volume),
    ...asks.map((a) => a.volume),
    1
  );

  const priceTone = (price: number) => {
    if (!prevClose || price === prevClose) return 'flat';
    return price > prevClose ? 'up' : 'down';
  };

  return (
    <div className="orderbook-panel" aria-label="五档盘口">
      <div className="orderbook-col">
        {Array.from({ length: 5 }, (_, i) => {
          const item = bids[i];
          const pct = item ? Math.min(100, (item.volume / maxVol) * 100) : 0;
          return (
            <div key={BID_LABELS[i]} className="ob-row num">
              <div className="ob-bar bid" style={{ width: `${pct}%` }} />
              <span className="ob-label">{BID_LABELS[i]}</span>
              <span className={`ob-price ${item ? priceTone(item.price) : 'flat'}`}>
                {item ? formatPrice(item.price, priceDecimals) : '--'}
              </span>
              <span className="ob-vol">{item ? item.volume : '--'}</span>
            </div>
          );
        })}
      </div>

      <div className="orderbook-col">
        {Array.from({ length: 5 }, (_, i) => {
          const item = asks[i];
          const pct = item ? Math.min(100, (item.volume / maxVol) * 100) : 0;
          return (
            <div key={ASK_LABELS[i]} className="ob-row num">
              <div className="ob-bar ask" style={{ width: `${pct}%` }} />
              <span className="ob-label">{ASK_LABELS[i]}</span>
              <span className={`ob-price ${item ? priceTone(item.price) : 'flat'}`}>
                {item ? formatPrice(item.price, priceDecimals) : '--'}
              </span>
              <span className="ob-vol">{item ? item.volume : '--'}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
