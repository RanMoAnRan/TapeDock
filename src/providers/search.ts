import type { SearchResult, SearchResultItem } from '../types/market';
import { EASTMONEY_PUBLIC_TOKEN, fetchJsonWithTimeout, fetchTextWithTimeout } from './shared';

interface EastmoneySuggestPayload {
  QuotationCodeTable?: {
    Data?: Array<{
      Code?: string;
      Name?: string;
      PinYin?: string;
      MktNum?: string;
      SecurityTypeName?: string;
      Classify?: string;
    }>;
  };
}

export function parseEastmoneySearch(json: unknown): SearchResultItem[] {
  const payload = json as EastmoneySuggestPayload | null;
  const rows = payload?.QuotationCodeTable?.Data;
  if (!Array.isArray(rows)) return [];

  const items: SearchResultItem[] = [];
  const seen = new Set<string>();
  for (const row of rows) {
    if (!row.Code || !row.Name) continue;
    let prefix: 'sh' | 'sz' | 'bj' | null = null;
    if (row.MktNum === '1') prefix = 'sh';
    else if (row.MktNum === '0') {
      prefix = row.SecurityTypeName?.includes('北') ? 'bj' : 'sz';
    }
    if (!prefix) continue;

    const symbol = `${prefix}${row.Code}`;
    if (seen.has(symbol)) continue;
    seen.add(symbol);

    items.push({
      symbol,
      market: prefix.toUpperCase() as 'SH' | 'SZ' | 'BJ',
      code: row.Code,
      name: row.Name,
      pinyin: row.PinYin || '',
      type: row.SecurityTypeName || row.Classify || 'A股',
    });
  }
  return items;
}

export function parseTencentSearch(rawText: string): SearchResultItem[] {
  const match = rawText.match(/v_hint="([^"]*)"/);
  if (!match || !match[1]) return [];

  const decoded = match[1].replace(/\\u([0-9a-fA-F]{4})/g, (_, hex: string) =>
    String.fromCharCode(parseInt(hex, 16))
  );

  return decoded
    .split('^')
    .map((row) => row.split('~'))
    .filter((cols) => cols.length >= 5 && ['sh', 'sz', 'bj'].includes(cols[0]))
    .map((cols) => ({
      symbol: `${cols[0]}${cols[1]}`,
      market: cols[0].toUpperCase() as 'SH' | 'SZ' | 'BJ',
      code: cols[1],
      name: cols[2],
      pinyin: cols[3],
      type: cols[4],
    }));
}

export async function searchStocksWithFallback(
  query: string,
  fetchImpl: typeof fetch = fetch
): Promise<SearchResult> {
  const trimmed = query.trim();
  if (!trimmed) {
    return { source: 'eastmoney', items: [] };
  }

  try {
    const url = `https://searchapi.eastmoney.com/api/suggest/get?input=${encodeURIComponent(trimmed)}&type=14&token=${EASTMONEY_PUBLIC_TOKEN}&count=50`;
    const json = await fetchJsonWithTimeout(url, 4000, fetchImpl);
    return {
      source: 'eastmoney',
      items: parseEastmoneySearch(json),
    };
  } catch {
    const url = `https://smartbox.gtimg.cn/s3/?v=2&q=${encodeURIComponent(trimmed)}&t=all`;
    const text = await fetchTextWithTimeout(url, 4000, fetchImpl);
    return {
      source: 'tencent',
      items: parseTencentSearch(text),
    };
  }
}
