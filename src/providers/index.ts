import {
  fetchTencentBatchQuotes,
  fetchTencentIntraday,
  fetchTencentKline,
} from './tencent';
import { searchStocksWithFallback } from './search';
import { fetchMarketBreadth, fetchTurnoverBaselines } from './marketOverview';
import { fetchBoardConstituents, fetchStockBoards } from './stockBoards';
import {
  fetchFundBatchNav,
  fetchFundMeta,
  fetchFundNavHistory,
  fetchHoldingLiveQuotes,
  searchFundsWithFallback,
} from './fund';
import {
  fetchAllFundSubjects,
  fetchSectorFunds,
  fetchSectorKlineHistory,
  fetchSectorQuotes,
} from './sector';
import {
  fetchCsi300BenchmarkCloses,
  fetchFundNetDiagram,
  fetchFundTrackingIndexTarget,
  fetchInferredFundThemeTarget,
  fetchSecidIntraday,
  fetchSecidKline,
  fetchSecidQuote,
  resolveSectorSecidByName,
} from './fundCharts';

export const QuoteProvider = {
  fetchBatchQuotes: fetchTencentBatchQuotes,
  fetchIntraday: fetchTencentIntraday,
  fetchKline: fetchTencentKline,
  searchStocks: searchStocksWithFallback,
  fetchMarketBreadth,
  fetchTurnoverBaselines,
  fetchStockBoards,
  fetchBoardConstituents,
};

export const FundProvider = {
  searchFunds: searchFundsWithFallback,
  fetchBatchNav: fetchFundBatchNav,
  fetchMeta: fetchFundMeta,
  fetchHoldingQuotes: fetchHoldingLiveQuotes,
  fetchNavHistory: fetchFundNavHistory,
};

export const SectorProvider = {
  fetchAllSubjects: fetchAllFundSubjects,
  fetchQuotes: fetchSectorQuotes,
  fetchKlineHistory: fetchSectorKlineHistory,
  fetchFunds: fetchSectorFunds,
};

export const FundChartProvider = {
  fetchNetDiagram: fetchFundNetDiagram,
  fetchBenchmarkCloses: fetchCsi300BenchmarkCloses,
  resolveSectorSecid: resolveSectorSecidByName,
  fetchTrackingIndexTarget: fetchFundTrackingIndexTarget,
  fetchInferredThemeTarget: fetchInferredFundThemeTarget,
  fetchSecidIntraday,
  fetchSecidKline,
  fetchSecidQuote,
};
