import { describe, it, expect, vi } from 'vitest';
import {
  parseEastmoneySearch,
  parseTencentSearch,
  searchStocksWithFallback,
} from '../src/providers/search';

describe('parseEastmoneySearch', () => {
  it('parses Eastmoney suggest JSON and keeps A-share markets', () => {
    const payload = {
      QuotationCodeTable: {
        Data: [
          {
            Code: '600519',
            Name: '贵州茅台',
            PinYin: 'GZMT',
            MktNum: '1',
            SecurityTypeName: '沪A',
          },
          {
            Code: '300750',
            Name: '宁德时代',
            PinYin: 'NDSD',
            MktNum: '0',
            SecurityTypeName: '创业板',
          },
          {
            Code: 'AAPL',
            Name: '苹果',
            PinYin: 'PG',
            MktNum: '105',
            SecurityTypeName: '美股',
          },
        ],
      },
    };

    const items = parseEastmoneySearch(payload);
    expect(items).toEqual([
      { symbol: 'sh600519', market: 'SH', code: '600519', name: '贵州茅台', pinyin: 'GZMT', type: '沪A' },
      { symbol: 'sz300750', market: 'SZ', code: '300750', name: '宁德时代', pinyin: 'NDSD', type: '创业板' },
    ]);
  });
});

describe('parseTencentSearch', () => {
  it('decodes unicode escapes and filters to sh/sz/bj symbols', () => {
    const raw = 'v_hint="sh~600519~\\u8d35\\u5dde\\u8305\\u53f0~gzmt~GP-A^us~AAPL~Apple~apple~US"';
    const items = parseTencentSearch(raw);
    expect(items).toEqual([
      { symbol: 'sh600519', market: 'SH', code: '600519', name: '贵州茅台', pinyin: 'gzmt', type: 'GP-A' },
    ]);
  });
});

describe('searchStocksWithFallback', () => {
  it('falls back to Tencent when Eastmoney fails', async () => {
    const mockFetch = vi.fn()
      .mockRejectedValueOnce(new Error('Eastmoney timeout'))
      .mockResolvedValueOnce({
        ok: true,
        text: async () => 'v_hint="sh~600519~\\u8d35\\u5dde\\u8305\\u53f0~gzmt~GP-A"',
      });

    const result = await searchStocksWithFallback('gzmt', mockFetch as unknown as typeof fetch);
    expect(result.source).toBe('tencent');
    expect(result.items).toHaveLength(1);
    expect(result.items[0].symbol).toBe('sh600519');
  });

  it('requests up to 50 Eastmoney results and preserves >8 matches without truncation', async () => {
    const rows = Array.from({ length: 15 }, (_, i) => ({
      Code: String(600000 + i),
      Name: `中研科技${i}`,
      PinYin: 'ZYKJ',
      MktNum: '1',
      SecurityTypeName: '沪A',
    }));
    const mockFetch = vi.fn().mockResolvedValueOnce({
      ok: true,
      json: async () => ({ QuotationCodeTable: { Data: rows } }),
    });

    const result = await searchStocksWithFallback('zykj', mockFetch as unknown as typeof fetch);
    expect(mockFetch).toHaveBeenCalledWith(
      expect.stringContaining('count=50'),
      expect.any(Object)
    );
    expect(result.source).toBe('eastmoney');
    expect(result.items).toHaveLength(15);
  });
});
