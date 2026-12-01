import { describe, it, expect, vi } from 'vitest';
import {
  canonicalBoardBaseName,
  fetchBoardConstituents,
  fetchStockBoards,
  isNoiseBoardName,
  parseBoardConstituents,
  parseStockBoardInfo,
  parseStockBoardsList,
  parseStockIndustryFromSlist,
  rankStockBoards,
  selectInlinePreviewBoards,
  toBoardSecid,
} from '../src/providers/stockBoards';
import {
  appendConstituentsNextPage,
  computeHasMoreConstituents,
  mergeConstituentsPage1Refresh,
  resolveBoardChartReset,
  shouldAutoObserveLoadMore,
} from '../src/lib/boardConstituents';
import { hasOpenInlinePopover } from '../src/hooks/useAppShortcuts';
import type { BoardConstituentStock, StockBoardItem } from '../src/types/market';

describe('stock board noise filtering and parsing', () => {
  it('filters region boards, style/index/margin noise, and keeps real themes', () => {
    expect(isNoiseBoardName('福建板块', '福建板块')).toBe(true);
    expect(isNoiseBoardName('贵州板块', null)).toBe(true);
    expect(isNoiseBoardName('融资融券')).toBe(true);
    expect(isNoiseBoardName('机构重仓')).toBe(true);
    expect(isNoiseBoardName('富时罗素')).toBe(true);
    expect(isNoiseBoardName('HS300_')).toBe(true);
    expect(isNoiseBoardName('央视50_')).toBe(true);
    expect(isNoiseBoardName('深股通')).toBe(true);

    expect(isNoiseBoardName('电池')).toBe(false);
    expect(isNoiseBoardName('固态电池')).toBe(false);
    expect(isNoiseBoardName('锂电池')).toBe(false);
    expect(isNoiseBoardName('新能源车')).toBe(false);
  });

  it('parses stock/get industry/region and filters/deduplicates slist boards', () => {
    const meta = parseStockBoardInfo({
      data: { f57: '600519', f58: '贵州茅台', f127: '酿酒行业', f128: '贵州板块' },
    });
    expect(meta).toEqual({ industryName: '酿酒行业', regionName: '贵州板块' });

    const boards = parseStockBoardsList(
      {
        data: {
          diff: [
            { f12: 'BK0438', f14: '食品饮料', f3: 2.95 },
            { f12: 'BK1277', f14: '白酒Ⅱ', f3: 2.38 },
            { f12: 'BK1575', f14: '白酒Ⅲ', f3: 2.38 },
            { f12: 'BK0173', f14: '贵州板块', f3: 5.42 },
            { f12: 'BK0552', f14: '机构重仓', f3: 5.62 },
            { f12: 'BK0596', f14: '融资融券', f3: 7.77 },
            { f12: 'BK0610', f14: '央视50_', f3: 2.46 },
            { f12: 'BK0477', f14: '酿酒行业', f3: 2.65 },
            { f12: 'BK0000', f14: '异常板块', f3: '-' },
          ],
        },
      },
      meta
    );

    expect(boards).toEqual([
      { code: 'BK0438', name: '食品饮料', changePct: 2.95, isIndustry: false },
      { code: 'BK1277', name: '白酒Ⅱ', changePct: 2.38, isIndustry: false },
      { code: 'BK0477', name: '酿酒行业', changePct: 2.65, isIndustry: true },
    ]);
  });

  it('fetches boards and tolerates stock/get failure gracefully', async () => {
    const mockFetch = vi
      .fn()
      .mockRejectedValueOnce(new Error('stock/get timeout'))
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          data: {
            diff: [
              { f12: 'BK1033', f14: '电池', f3: 8.74 },
              { f12: 'BK0968', f14: '固态电池', f3: 8.73 },
              { f12: 'BK0596', f14: '融资融券', f3: 7.77 },
            ],
          },
        }),
      });

    const boards = await fetchStockBoards('sz300750', mockFetch as unknown as typeof fetch);
    expect(boards).toEqual([
      { code: 'BK1033', name: '电池', changePct: 8.74, isIndustry: false },
      { code: 'BK0968', name: '固态电池', changePct: 8.73, isIndustry: false },
    ]);
  });

  it('identifies primary industry board from slist spt=1 response', async () => {
    expect(
      parseStockIndustryFromSlist({
        data: {
          diff: [
            { f12: '300959', f14: '线上线下', f3: 6.24 },
            { f12: 'BK0736', f14: '通信服务', f3: 3.34 },
          ],
        },
      })
    ).toEqual({ industryCode: 'BK0736', industryName: '通信服务' });

    const mockFetch = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          data: {
            diff: [
              { f12: '300959', f14: '线上线下', f3: 6.24 },
              { f12: 'BK0736', f14: '通信服务', f3: 3.34 },
            ],
          },
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          data: {
            diff: [
              { f12: 'BK1215', f14: '通信', f3: 1.52 },
              { f12: 'BK0736', f14: '通信服务', f3: 3.34 },
            ],
          },
        }),
      });

    const boards = await fetchStockBoards('sz300959', mockFetch as unknown as typeof fetch);
    expect(boards).toEqual([
      { code: 'BK1215', name: '通信', changePct: 1.52, isIndustry: false },
      { code: 'BK0736', name: '通信服务', changePct: 3.34, isIndustry: true },
    ]);
  });
});

describe('rankStockBoards', () => {
  const sample: StockBoardItem[] = [
    { code: 'BK1', name: '储能', changePct: -1.5, isIndustry: false },
    { code: 'BK2', name: '固态电池', changePct: 4.8, isIndustry: false },
    { code: 'BK3', name: '电池', changePct: 1.2, isIndustry: true },
    { code: 'BK4', name: '锂电池', changePct: 3.1, isIndustry: false },
    { code: 'BK5', name: '换电概念', changePct: -3.4, isIndustry: false },
  ];

  it('keeps industry first and ranks strongest positive concepts when stock is up', () => {
    const ranked = rankStockBoards(sample, 5.2);
    expect(ranked.map((b) => b.name)).toEqual(['电池', '固态电池', '锂电池', '储能', '换电概念']);
  });

  it('keeps industry first and ranks strongest negative concepts when stock is down', () => {
    const ranked = rankStockBoards(sample, -3.0);
    expect(ranked.map((b) => b.name)).toEqual(['电池', '换电概念', '储能', '锂电池', '固态电池']);
  });

  it('ranks concepts by absolute move when stock change is flat or null', () => {
    const ranked = rankStockBoards(sample, 0);
    expect(ranked.map((b) => b.name)).toEqual(['电池', '固态电池', '换电概念', '锂电池', '储能']);
  });
});

describe('board constituent stocks provider & pagination merge', () => {
  it('normalizes board code to 90.BKxxxx secid', () => {
    expect(toBoardSecid('bk0896')).toBe('90.BK0896');
    expect(toBoardSecid(' 90.bk0896 ')).toBe('90.BK0896');
  });

  it('parses SH/SZ/BJ constituents, preserves suspended stocks with null price, and filters non-A-share codes', () => {
    const page = parseBoardConstituents({
      data: {
        total: 4,
        diff: [
          { f12: '600519', f13: 1, f14: '贵州茅台', f2: 1500.5, f3: 2.15, f4: 31.6, f6: 5200000000, f8: 0.28 },
          { f12: '000858', f13: 0, f14: '五 粮 液', f2: 142.3, f3: -0.65, f4: -0.93, f6: 3100000000, f8: 0.56 },
          { f12: '920799', f13: 0, f14: '艾融软件', f2: 29.51, f3: 30.0, f4: 6.81, f6: 233511219.85, f8: 7.35 },
          { f12: '002304', f13: 0, f14: '洋河股份', f2: '-', f3: '-', f4: '-', f6: '-', f8: '-' },
          { f12: '900901', f13: 116, f14: '非A股', f2: 1.2, f3: 0.5 },
          { f12: '600519', f13: 1, f14: '重复茅台', f2: 1500.5, f3: 2.15 },
        ],
      },
    });

    expect(page.total).toBe(4);
    expect(page.items).toEqual([
      {
        symbol: 'sh600519',
        code: '600519',
        name: '贵州茅台',
        price: 1500.5,
        changePct: 2.15,
        change: 31.6,
        amountYuan: 5200000000,
        turnoverRate: 0.28,
      },
      {
        symbol: 'sz000858',
        code: '000858',
        name: '五 粮 液',
        price: 142.3,
        changePct: -0.65,
        change: -0.93,
        amountYuan: 3100000000,
        turnoverRate: 0.56,
      },
      {
        symbol: 'bj920799',
        code: '920799',
        name: '艾融软件',
        price: 29.51,
        changePct: 30.0,
        change: 6.81,
        amountYuan: 233511219.85,
        turnoverRate: 7.35,
      },
      {
        symbol: 'sz002304',
        code: '002304',
        name: '洋河股份',
        price: null,
        changePct: null,
        change: null,
        amountYuan: null,
        turnoverRate: null,
      },
    ]);
  });

  it('builds clist/get request with sort mapping, B-share exclusion, and 1..100 pageSize clamp', async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        data: {
          total: 1,
          diff: [{ f12: '600519', f13: 1, f14: '贵州茅台', f2: 1500, f3: 1.5 }],
        },
      }),
    });

    await fetchBoardConstituents(
      'bk0896',
      { page: 2, pageSize: 500, sort: 'change_asc' },
      mockFetch as unknown as typeof fetch
    );
    const urlAsc = String(mockFetch.mock.calls[0][0]);
    expect(urlAsc).toContain('pn=2');
    expect(urlAsc).toContain('pz=100');
    expect(urlAsc).toContain('fid=f3');
    expect(urlAsc).toContain('po=0');
    expect(decodeURIComponent(urlAsc)).toContain('fs=b:BK0896+f:!50');

    await fetchBoardConstituents(
      'BK0896',
      { page: 1, pageSize: 50, sort: 'amount_desc' },
      mockFetch as unknown as typeof fetch
    );
    const urlAmt = String(mockFetch.mock.calls[1][0]);
    expect(urlAmt).toContain('pushguest.eastmoney.com/api/qt/clist/get?timil=1');
    expect(urlAmt).toContain('pz=50');
    expect(urlAmt).toContain('fid=f6');
    expect(urlAmt).toContain('po=1');
  });

  it('falls back from pushguest to push2 when primary clist host fails', async () => {
    const mockFetch = vi
      .fn()
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          data: {
            total: 1,
            diff: [{ f12: '688205', f13: 1, f14: '德科立', f2: 102.31, f3: 16.79 }],
          },
        }),
      });

    const page = await fetchBoardConstituents(
      'BK1215',
      { page: 1, pageSize: 30, sort: 'change_desc' },
      mockFetch as unknown as typeof fetch
    );
    expect(String(mockFetch.mock.calls[0][0])).toContain('pushguest.eastmoney.com');
    expect(String(mockFetch.mock.calls[1][0])).toContain('push2.eastmoney.com');
    expect(page.items).toHaveLength(1);
    expect(page.items[0].name).toBe('德科立');
  });

  it('deduplicates overlapping symbols on next-page append and preserves multi-page list on page-1 refresh', () => {
    const mk = (symbol: string, price: number, changePct: number): BoardConstituentStock => ({
      symbol,
      code: symbol.slice(2),
      name: symbol,
      price,
      changePct,
      change: null,
      amountYuan: null,
      turnoverRate: null,
    });

    const p1 = [mk('sh600001', 10, 5), mk('sh600002', 20, 4)];
    const p2WithOverlap = [mk('sh600002', 20.5, 4.2), mk('sh600003', 30, 3)];

    const appended = appendConstituentsNextPage(p1, p2WithOverlap);
    expect(appended.map((s) => s.symbol)).toEqual(['sh600001', 'sh600002', 'sh600003']);
    expect(appended[1].price).toBe(20.5);

    // Single-page refresh adopts new order directly
    const reorderedP1 = [mk('sh600002', 21, 6), mk('sh600001', 10.1, 5.1)];
    expect(mergeConstituentsPage1Refresh(p1, reorderedP1)).toEqual(reorderedP1);

    // Multi-page refresh updates live quotes in place without dropping page 2 items
    const mergedMulti = mergeConstituentsPage1Refresh(appended, reorderedP1);
    expect(mergedMulti.map((s) => s.symbol)).toEqual(['sh600001', 'sh600002', 'sh600003']);
    expect(mergedMulti[0].price).toBe(10.1);
    expect(mergedMulti[1].price).toBe(21);
    expect(mergedMulti[2].price).toBe(30);
  });

  it('stops infinite-scroll pagination when last page is short or empty even if filtered count < total', () => {
    expect(computeHasMoreConstituents(100, 250, 100, 100)).toBe(true);
    expect(computeHasMoreConstituents(250, 250, 50, 100)).toBe(false);
    // Filtered non-A-share row left 248 items vs reported total 250, but page 3 returned only 48 (< 100)
    expect(computeHasMoreConstituents(248, 250, 48, 100)).toBe(false);
    expect(computeHasMoreConstituents(100, 250, 0, 100)).toBe(false);
  });

  it('clears boardQuote when switching boards while keeping chart series intact on manual refresh', () => {
    // Switching Board A -> Board B resets both quote and chart series
    expect(
      resolveBoardChartReset(
        { boardCode: 'BK0896', period: 'intraday' },
        { boardCode: 'BK0477', period: 'intraday' }
      )
    ).toEqual({ resetQuote: true, resetSeries: true });

    // Switching period on same board keeps boardQuote, resets chart series
    expect(
      resolveBoardChartReset(
        { boardCode: 'BK0896', period: 'intraday' },
        { boardCode: 'BK0896', period: 'day' }
      )
    ).toEqual({ resetQuote: false, resetSeries: true });

    // Manual refresh on same board & period resets neither (no flash)
    expect(
      resolveBoardChartReset(
        { boardCode: 'BK0896', period: 'intraday' },
        { boardCode: 'BK0896', period: 'intraday' }
      )
    ).toEqual({ resetQuote: false, resetSeries: false });
  });

  it('pauses IntersectionObserver auto-pagination when loadMoreError is present until manual retry', () => {
    expect(
      shouldAutoObserveLoadMore({
        hasMore: true,
        loading: false,
        loadingMore: false,
        loadMoreError: null,
      })
    ).toBe(true);

    expect(
      shouldAutoObserveLoadMore({
        hasMore: true,
        loading: false,
        loadingMore: false,
        loadMoreError: 'HTTP 503',
      })
    ).toBe(false);
  });

  it('honors explicit hasMultiplePages flag in mergeConstituentsPage1Refresh', () => {
    const mk = (symbol: string, price: number): BoardConstituentStock => ({
      symbol,
      code: symbol.slice(2),
      name: symbol,
      price,
      changePct: 1,
      change: null,
      amountYuan: null,
      turnoverRate: null,
    });
    // Even if 2 pages totaled <= freshPage1 length due to heavy filtering, hasMultiplePages=true preserves p2 item
    const twoShortPages = [mk('sh600001', 10), mk('sh600002', 20)];
    const freshP1 = [mk('sh600001', 11), mk('sh600003', 30)];
    const merged = mergeConstituentsPage1Refresh(twoShortPages, freshP1, true);
    expect(merged.map((s) => s.symbol)).toEqual(['sh600001', 'sh600002', 'sh600003']);
    expect(merged[0].price).toBe(11);
  });
});

describe('enhanced board noise filtering, synonym deduplication & inline preview', () => {
  it('filters screenshot style/index/holding/financial noise while keeping real industry themes', () => {
    const noiseTags = [
      '创业成份',
      '深证成份',
      '小盘成长',
      '大盘价值',
      '小盘股',
      '中盘股',
      '大盘股',
      '基金减仓',
      '基金增仓',
      '连续亏损',
      '央国企改革',
      '国企改革',
      '央企改革',
      '参股保险',
      '参股银行',
      '参股券商',
      '养老金',
    ];
    for (const tag of noiseTags) {
      expect(isNoiseBoardName(tag), `expected ${tag} to be filtered as noise`).toBe(true);
    }

    const validThemes = [
      '养老概念',
      '医疗器械概念',
      '储能概念',
      '机器人',
      '人形机器人',
      '物理AI',
      '机器视觉',
      '3D打印',
      'UWB概念',
    ];
    for (const theme of validThemes) {
      expect(isNoiseBoardName(theme), `expected ${theme} to be kept`).toBe(false);
    }
  });

  it('normalizes canonical board base names safely', () => {
    expect(canonicalBoardBaseName('机器人概念')).toBe('机器人');
    expect(canonicalBoardBaseName('机器人')).toBe('机器人');
    expect(canonicalBoardBaseName('酿酒行业')).toBe('酿酒');
    expect(canonicalBoardBaseName('UWB概念')).toBe('UWB');
    expect(canonicalBoardBaseName('白酒Ⅱ')).toBe('白酒');
    expect(canonicalBoardBaseName('新概念')).toBe('新概念');
  });

  it('deduplicates XX vs XX概念 regardless of order and prioritizes isIndustry', () => {
    const boards = parseStockBoardsList(
      {
        data: {
          diff: [
            { f12: 'BK0501', f14: '机器人概念', f3: 8.95 },
            { f12: 'BK1090', f14: '机器人', f3: 10.55 },
            { f12: 'BK0600', f14: '创业成份', f3: 11.18 },
            { f12: 'BK0601', f14: '小盘成长', f3: 9.77 },
            { f12: 'BK0801', f14: '自动化设备概念', f3: 11.5 },
            { f12: 'BK0800', f14: '自动化设备', f3: 10.9 },
          ],
        },
      },
      { industryName: '自动化设备', regionName: '广东板块' }
    );

    expect(boards).toEqual([
      { code: 'BK1090', name: '机器人', changePct: 10.55, isIndustry: false },
      { code: 'BK0800', name: '自动化设备', changePct: 10.9, isIndustry: true },
    ]);
  });

  it('selects inline preview boards keeping active board visible when chosen from popover', () => {
    const ranked: StockBoardItem[] = [
      { code: 'BK1', name: '自动化设备', changePct: 10.9, isIndustry: true },
      { code: 'BK2', name: '半导体概念', changePct: 12.03, isIndustry: false },
      { code: 'BK3', name: '物理AI', changePct: 11.24, isIndustry: false },
      { code: 'BK4', name: '机器人', changePct: 10.55, isIndustry: false },
    ];

    expect(selectInlinePreviewBoards(ranked, null, 2).map((b) => b.code)).toEqual(['BK1', 'BK2']);
    expect(selectInlinePreviewBoards(ranked, ranked[1], 2).map((b) => b.code)).toEqual([
      'BK1',
      'BK2',
    ]);
    // Selecting #4 from popover keeps #1 (industry) + #4 (with fresh changePct from ranked)
    expect(
      selectInlinePreviewBoards(
        ranked,
        { code: 'BK4', name: '机器人', changePct: 9.0, isIndustry: false },
        2
      )
    ).toEqual([ranked[0], ranked[3]]);
  });

  it('detects open inline boards popover so global Escape yields to popover dismiss first', () => {
    expect(hasOpenInlinePopover(null)).toBe(false);
    expect(hasOpenInlinePopover({ querySelector: () => null })).toBe(false);
    expect(
      hasOpenInlinePopover({
        querySelector: (selector: string) =>
          selector === '[data-stock-boards-popover="open"]' ? ({} as Element) : null,
      })
    ).toBe(true);
  });
});
