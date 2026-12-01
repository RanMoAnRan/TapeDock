import {
  DEFAULT_INDICES,
  INDEX_PRESETS,
  type QuoteItem,
  type StockSymbol,
} from '../types/market';
import { formatPrice, formatSigned, getTrendClass } from '../lib/format';

const FALLBACK_NAMES: Record<StockSymbol, string> = Object.fromEntries(
  INDEX_PRESETS.map((p) => [p.symbol, p.name])
);

interface IndexStripProps {
  indices: StockSymbol[];
  quotes: Record<StockSymbol, QuoteItem>;
  onSelect: (symbol: StockSymbol) => void;
}

export function IndexStrip({ indices, quotes, onSelect }: IndexStripProps) {
  const list = indices.length > 0 ? indices : DEFAULT_INDICES;
  return (
    <section
      className="index-strip"
      style={{ gridTemplateColumns: `repeat(${list.length}, minmax(0, 1fr))` }}
      aria-label="主要指数"
    >
      {list.map((symbol) => {
        const q = quotes[symbol];
        const trend = q ? getTrendClass(q.changePct) : 'flat';
        const decimals = q?.priceDecimals ?? 2;
        return (
          <button
            key={symbol}
            type="button"
            className="index-card"
            onClick={() => onSelect(symbol)}
          >
            <div className="index-name">{q?.name || FALLBACK_NAMES[symbol] || symbol}</div>
            <div className={`index-price num ${trend}`}>
              {q ? formatPrice(q.price, decimals) : '--'}
            </div>
            <div className={`index-pct num ${trend}`}>
              {q ? formatSigned(q.changePct, '%') : '--'}
            </div>
          </button>
        );
      })}
    </section>
  );
}
