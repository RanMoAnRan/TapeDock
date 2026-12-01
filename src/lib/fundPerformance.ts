import type {
  FundCode,
  FundNavHistoryItem,
  FundPerfPoint,
  FundPerfRange,
  FundPerfSeries,
  ResolvedFundChartTarget,
} from '../types/market';
import { HOT_FUND_SECTORS } from '../providers/sector';
import { isNoiseBoardName } from '../providers/stockBoards';

export interface BenchmarkClosePoint {
  date: string;
  close: number;
}

export interface HoldingBoardSample {
  weightPct: number;
  boards: ReadonlyArray<{ code: string; name: string }>;
}

export interface InferredFundTheme extends ResolvedFundChartTarget {
  matchedCount: number;
  matchedWeightPct: number;
}

function normalizeSectorLabel(raw: string): string {
  return raw
    .trim()
    .replace(/(概念|主题|行业|板块|指数|Ⅰ|Ⅱ|Ⅲ)+$/g, '')
    .trim();
}

const SHENWAN_CSI_ALIASES: Record<string, { code: string; name: string; quoteSecid: string }> = {
  医药生物: { code: 'BK0465', name: '医药生物', quoteSecid: '1.000808' },
  创新药: { code: 'BK0465', name: '医药生物', quoteSecid: '1.000808' },
  生物医药: { code: 'BK0465', name: '医药生物', quoteSecid: '1.000808' },
  医疗服务: { code: 'BK0727', name: '中证医疗', quoteSecid: '0.399989' },
  医疗: { code: 'BK0727', name: '中证医疗', quoteSecid: '0.399989' },
  电子: { code: 'BK0917', name: '电子', quoteSecid: '2.930652' },
  芯片: { code: 'BK0917', name: '半导体', quoteSecid: '2.H30184' },
  存储芯片: { code: 'BK0917', name: '半导体', quoteSecid: '2.H30184' },
  国产芯片: { code: 'BK0917', name: '半导体', quoteSecid: '2.H30184' },
  人形机器人: { code: 'BK0900', name: '机器人', quoteSecid: '2.H30590' },
  工业机器人: { code: 'BK0900', name: '机器人', quoteSecid: '2.H30590' },
  减速器: { code: 'BK0900', name: '机器人', quoteSecid: '2.H30590' },
  计算机: { code: 'BK0579', name: '计算机', quoteSecid: '2.H30182' },
  算力: { code: 'BK0800', name: '人工智能', quoteSecid: '2.930713' },
  AIGC: { code: 'BK0800', name: '人工智能', quoteSecid: '2.930713' },
  ChatGPT: { code: 'BK0800', name: '人工智能', quoteSecid: '2.930713' },
  电力设备: { code: 'BK0493', name: '电力设备', quoteSecid: '0.980148' },
  新能源车: { code: 'BK0493', name: '新能源', quoteSecid: '0.399808' },
  锂电池: { code: 'BK0493', name: '新能源', quoteSecid: '0.399808' },
  国防军工: { code: 'BK0490', name: '国防军工', quoteSecid: '0.399967' },
  非银金融: { code: 'BK0473', name: '非银金融', quoteSecid: '0.399975' },
  通信: { code: 'BK0448', name: '通信', quoteSecid: '2.931160' },
  汽车: { code: 'BK0481', name: '汽车', quoteSecid: '2.931008' },
  酿酒: { code: 'BK0896', name: '白酒', quoteSecid: '0.399997' },
};

const THEME_NOISE_EXTRA = new Set([
  '专精特新',
  '一带一路',
  '央企改革',
  '国企改革',
  '行业龙头',
  '核心资产',
  '独角兽',
  '长三角',
  '粤港澳',
  '京津冀',
  '雄安新区',
  '长江三角',
  '珠三角',
  '西部大开发',
  '东北振兴',
  '高股息',
  '低估值',
  '养老金',
  '茅指数',
  '宁组合',
  '创业板',
  '科创板',
  '北交所',
]);

export function isThemeNoiseBoardName(name: string): boolean {
  const trimmed = name.trim();
  if (!trimmed) return true;
  if (isNoiseBoardName(trimmed)) return true;
  if (THEME_NOISE_EXTRA.has(trimmed)) return true;
  if (trimmed.endsWith('特区') || trimmed.endsWith('风格') || trimmed.endsWith('计划')) return true;
  if (/^(国证\d+|科创\d+|标普|富时)/i.test(trimmed)) return true;
  if (
    /(重仓|减仓|加仓|持股|预增|预减|预亏|涨停|连板|触板|盘股|成长|价值|股通|改革|次新|破净|百元|高价|低价|回购|暴增|扭亏)/.test(
      trimmed
    )
  ) {
    return true;
  }
  return false;
}

export function inferDominantThemeFromHoldings(
  holdingBoards: readonly HoldingBoardSample[]
): InferredFundTheme | null {
  if (holdingBoards.length < 2) return null;

  const minConsensusCount = holdingBoards.length >= 4 ? 3 : 2;
  const buckets = new Map<
    string,
    {
      secid: string;
      name: string;
      kind: 'index' | 'sector';
      count: number;
      weightPct: number;
    }
  >();

  for (const holding of holdingBoards) {
    const wt = Number.isFinite(holding.weightPct) && holding.weightPct > 0 ? holding.weightPct : 0;
    const seenKeysForHolding = new Set<string>();

    for (const board of holding.boards) {
      const name = board.name.trim();
      const code = board.code.trim().toUpperCase();
      if (!code || !name || isThemeNoiseBoardName(name)) continue;

      const builtin = matchBuiltinSectorCode(name);
      const secid = builtin ? builtin.quoteSecid : `90.${code}`;
      const canonicalName = builtin ? builtin.name : name.replace(/(概念|Ⅱ|Ⅰ|Ⅲ)+$/g, '').trim() || name;
      const kind: 'index' | 'sector' = secid.startsWith('90.') ? 'sector' : 'index';
      const bucketKey = secid;

      if (seenKeysForHolding.has(bucketKey)) continue;
      seenKeysForHolding.add(bucketKey);

      const cur = buckets.get(bucketKey);
      if (cur) {
        cur.count += 1;
        cur.weightPct += wt;
      } else {
        buckets.set(bucketKey, {
          secid,
          name: canonicalName,
          kind,
          count: 1,
          weightPct: wt,
        });
      }
    }
  }

  const candidates = Array.from(buckets.values()).filter((b) => b.count >= minConsensusCount);
  if (candidates.length === 0) return null;

  candidates.sort((a, b) => {
    if (Math.abs(b.weightPct - a.weightPct) > 0.5) return b.weightPct - a.weightPct;
    if (b.count !== a.count) return b.count - a.count;
    if (a.kind !== b.kind) return a.kind === 'index' ? -1 : 1;
    return 0;
  });

  const best = candidates[0];
  return {
    secid: best.secid,
    name: best.name,
    kind: best.kind,
    sourceSectorName: best.name,
    matchedCount: best.count,
    matchedWeightPct: Number(best.weightPct.toFixed(2)),
  };
}

export function matchBuiltinSectorCode(
  sectorName: string
): { code: string; name: string; quoteSecid: string } | null {
  const raw = sectorName.trim();
  const cleaned = normalizeSectorLabel(raw);
  if (!cleaned) return null;

  if (SHENWAN_CSI_ALIASES[raw]) return SHENWAN_CSI_ALIASES[raw];
  if (SHENWAN_CSI_ALIASES[cleaned]) return SHENWAN_CSI_ALIASES[cleaned];

  for (const preset of HOT_FUND_SECTORS) {
    if (preset.name === raw || preset.name === cleaned) {
      return {
        code: preset.code,
        name: preset.name,
        quoteSecid: preset.quoteSecid ?? `90.${preset.code}`,
      };
    }
  }
  return null;
}

function dateDiffDays(a: string, b: string): number {
  const ta = Date.parse(`${a}T00:00:00Z`);
  const tb = Date.parse(`${b}T00:00:00Z`);
  if (!Number.isFinite(ta) || !Number.isFinite(tb)) return Number.POSITIVE_INFINITY;
  return (tb - ta) / 86_400_000;
}

export function buildFundPerformanceSeries(
  code: FundCode,
  range: FundPerfRange,
  navItems: readonly FundNavHistoryItem[],
  benchmarkCloses: readonly BenchmarkClosePoint[]
): FundPerfSeries {
  if (navItems.length === 0) {
    return {
      code,
      range,
      points: [],
      fundTotalReturnPct: null,
      benchmarkTotalReturnPct: null,
    };
  }

  const sortedNav = [...navItems].sort((a, b) => a.date.localeCompare(b.date));
  const sortedBench = [...benchmarkCloses]
    .filter((b) => b.date && Number.isFinite(b.close) && b.close > 0)
    .sort((a, b) => a.date.localeCompare(b.date));

  // Only plot CSI300 benchmark if it covers the fund's starting date (within 7 calendar days for holiday gaps)
  const firstNavDate = sortedNav[0].date;
  const benchmarkCoversStart =
    sortedBench.length > 0 &&
    (sortedBench[0].date <= firstNavDate || dateDiffDays(firstNavDate, sortedBench[0].date) <= 7);

  let benchCursor = 0;
  let lastBenchClose: number | null = null;
  let baseBenchClose: number | null = null;

  const findBenchCloseOnOrBefore = (date: string): number | null => {
    if (!benchmarkCoversStart) return null;
    while (benchCursor < sortedBench.length && sortedBench[benchCursor].date <= date) {
      lastBenchClose = sortedBench[benchCursor].close;
      benchCursor += 1;
    }
    return lastBenchClose;
  };

  let cumFactor = 1;
  const points: FundPerfPoint[] = [];

  for (let i = 0; i < sortedNav.length; i++) {
    const item = sortedNav[i];
    if (i > 0) {
      const prev = sortedNav[i - 1];
      if (item.changePct !== null && Number.isFinite(item.changePct) && item.changePct > -100) {
        cumFactor *= 1 + item.changePct / 100;
      } else if (prev.nav > 0 && item.nav > 0) {
        cumFactor *= item.nav / prev.nav;
      }
    }

    const fundReturnPct = (cumFactor - 1) * 100;
    const benchClose = findBenchCloseOnOrBefore(item.date);
    let benchmarkReturnPct: number | null = null;
    if (benchClose !== null && benchClose > 0) {
      if (baseBenchClose === null) {
        baseBenchClose = benchClose;
      }
      benchmarkReturnPct = ((benchClose / baseBenchClose) - 1) * 100;
    }

    points.push({
      date: item.date,
      nav: item.nav,
      dayChangePct: item.changePct,
      fundReturnPct,
      benchmarkReturnPct,
    });
  }

  const lastPoint = points[points.length - 1];
  return {
    code,
    range,
    points,
    fundTotalReturnPct: lastPoint ? lastPoint.fundReturnPct : null,
    benchmarkTotalReturnPct: lastPoint ? lastPoint.benchmarkReturnPct : null,
  };
}
