import axios from "axios";
import type {
  FinancialPeriodType,
  FinancialReport,
  FinancialReportType,
  HistoryPoint,
  HistoryRange,
  NewsItem,
  Quote,
  SearchResult,
} from "../types";

const api = axios.create({ baseURL: "/api", timeout: 30000 });

// Prefer the server's JSON error message ({"error": "..."}) over axios's
// generic "Request failed with status code 500" so users see what's wrong.
// Normally axios auto-parses a JSON response into `.data` as an object,
// but if the response's Content-Type ever isn't exactly application/json
// (seen on Vercel's serverless runtime for reasons not reproducible in
// local dev), `.data` arrives as a raw string instead — handle that case
// too instead of silently falling back to the generic message.
//
// Also handle rate limiting (429, 503) with user-friendly messages
api.interceptors.response.use(undefined, (error) => {
  let serverMessage: unknown = error?.response?.data?.error;
  if (serverMessage === undefined && typeof error?.response?.data === "string") {
    try {
      serverMessage = JSON.parse(error.response.data)?.error;
    } catch {
      // Not JSON after all — fall through and keep axios's default message.
    }
  }
  if (typeof serverMessage === "string" && serverMessage) {
    error.message = serverMessage;
  }

  // Handle rate limit errors with friendly messages
  if (error?.response?.status === 429 || error?.response?.status === 503) {
    error.message =
      error.message ||
      "⏸️ Đã đạt giới hạn truy cập API. Vui lòng tải lại sau 1-2 phút hoặc kiểm tra hạng thành viên tài khoản";
  }

  return Promise.reject(error);
});

// Several components on one page ask for the same thing at the same moment
// (a stock page mounts the chart, seasonality, position tracker… which each
// want the same 30-year history; the header and the home page both poll the
// market board). Share one request between them: a pending request is always
// reused, and a finished one for `ttlMs` more. Failures are never kept, so a
// retry really retries. Callers only read the result, so sharing it is safe.
interface Shared {
  promise: Promise<unknown>;
  settledAt?: number;
}
const sharedRequests = new Map<string, Shared>();

function shared<T>(key: string, ttlMs: number, load: () => Promise<T>): Promise<T> {
  const hit = sharedRequests.get(key);
  if (hit && (hit.settledAt === undefined || Date.now() - hit.settledAt < ttlMs)) {
    return hit.promise as Promise<T>;
  }
  const entry: Shared = { promise: load() };
  sharedRequests.set(key, entry);
  const forget = () => {
    if (sharedRequests.get(key) === entry) sharedRequests.delete(key);
  };
  entry.promise.then(
    () => {
      entry.settledAt = Date.now();
      setTimeout(forget, ttlMs);
    },
    forget
  );
  return entry.promise as Promise<T>;
}

export function fetchMarketOverview(): Promise<{ provider: string; quotes: Quote[] }> {
  return shared("overview", 5000, async () => {
    const { data } = await api.get("/market/overview");
    return data;
  });
}

export function fetchQuote(symbol: string, preferSource?: string): Promise<Quote> {
  return shared(`quote:${symbol}:${preferSource ?? ""}`, 3000, async () => {
    const { data } = await api.get(`/quote/${encodeURIComponent(symbol)}`, {
      params: preferSource ? { preferSource } : undefined,
    });
    return data;
  });
}

export function fetchHistory(
  symbol: string,
  range: HistoryRange,
  preferSource?: string
): Promise<{ symbol: string; range: HistoryRange; points: HistoryPoint[]; source?: string }> {
  return shared(`history:${symbol}:${range}:${preferSource ?? ""}`, 10000, async () => {
    const { data } = await api.get(`/history/${encodeURIComponent(symbol)}`, {
      params: preferSource ? { range, preferSource } : { range },
    });
    return data;
  });
}

export async function fetchFinancials(
  symbol: string,
  type: FinancialReportType,
  periodType: FinancialPeriodType
): Promise<FinancialReport> {
  const { data } = await api.get(`/financials/${encodeURIComponent(symbol)}`, {
    params: { type, periodType },
  });
  return data;
}

export async function searchSymbols(query: string): Promise<SearchResult[]> {
  if (!query.trim()) return [];
  const { data } = await api.get("/search", { params: { q: query } });
  return data.results;
}

export async function fetchNewsForSymbol(
  symbol: string,
  limit = 10
): Promise<{ symbol: string; items: NewsItem[]; poolSize: number; usedFeed: string }> {
  const { data } = await api.get(`/news/${encodeURIComponent(symbol)}`, { params: { limit } });
  return data;
}

export interface StockOutlookRecord {
  symbol: string;
  updatedAt: string;
  outlookText: string;
  recommendations: { broker: string; price: string }[];
}

export async function fetchInvestmentOutlook(gid?: string): Promise<StockOutlookRecord> {
  const { data } = await api.get("/investment-outlook", { params: gid ? { gid } : undefined });
  return data;
}

export interface CompanyOfficer {
  fromDate: string | null;
  position: string | null;
  name: string | null;
}

export interface CompanyShareholder {
  name: string | null;
  updateDate: string | null;
  sharesOwned: number | null;
  ownershipPercent: number | null;
}

export interface CompanyProfile {
  symbol: string;
  businessModel: string | null;
  foundedDate: string | null;
  charterCapital: number | null;
  numberOfEmployees: number | null;
  listingDate: string | null;
  parValue: number | null;
  exchange: string | null;
  ceoName: string | null;
  ceoPosition: string | null;
  address: string | null;
  phone: string | null;
  email: string | null;
  website: string | null;
  history: string | null;
  outstandingShares: number | null;
  officers: CompanyOfficer[];
  shareholders: CompanyShareholder[];
  // Which live provider this profile actually came from (KBS tried first,
  // VCI as fallback) — surfaced in the UI so the source is always disclosed.
  source: "KBS" | "VCI";
}

export async function fetchCompanyProfile(symbol: string): Promise<CompanyProfile> {
  const { data } = await api.get(`/company-profile/${encodeURIComponent(symbol)}`);
  return data;
}

export interface TrendBuySignal {
  symbol: string;
  name: string;
  exchange: string;
  currency: string;
  price: number;
  changePercent: number;
  // ISO date the current uninterrupted buy streak started.
  signalSince: string;
  // Open/buy date
  buyDate: string;
  // Close price on buyDate — basis for signalReturnPercent
  buyPrice: number;
  // % change from buyPrice to current price — cumulative return since the
  // signal started, not to be confused with changePercent (today's move).
  signalReturnPercent: number;
  // Close/sell date (null if still holding)
  sellDate: string | null;
  // Ngành (server SECTOR_MAP), null khi mã chưa được phân ngành.
  sector?: string | null;
}

export interface TrendBuyResult {
  items: TrendBuySignal[];
  // Vietnam date (YYYY-MM-DD) of the closed session this conclusion was
  // drawn from — the list only changes after a session closes (15:00), so
  // during the day it still reads "Chốt phiên <the previous session>".
  sessionDate: string;
}

// Same trend-following combo as a chart's own Mua/Bán markers (SMA20 >
// SMA50, ADX(14) > 25, Supertrend(10,3) uptrend), scanned across the whole
// stock universe server-side from CLOSED daily bars only ("chỉ kết luận khi
// đóng phiên") — see server/src/signals/trendScanner.ts.
export async function fetchTrendBuyResult(): Promise<TrendBuyResult> {
  const { data } = await api.get("/trend-signals");
  return { items: data.items, sessionDate: data.sessionDate };
}

export async function fetchTrendBuySignals(): Promise<TrendBuySignal[]> {
  return (await fetchTrendBuyResult()).items;
}

export interface JournalPosition {
  symbol: string;
  name: string;
  exchange: string;
  currency: string;
  buyDate: string;
  buyPrice: number;
}

export interface JournalClosedTrade extends JournalPosition {
  sellDate: string;
  sellPrice: number;
  returnPercent: number;
  holdingDays: number;
}

export interface TradeJournal {
  // First date the journal is allowed to record anything — deliberately
  // not backdated, so numbers can't be accused of being a hindsight
  // backtest — see server/src/signals/tradeJournal.ts.
  startDate: string;
  open: JournalPosition[];
  closed: JournalClosedTrade[];
}

// "Lịch sử giao dịch" — a real, forward-only log of the system's own
// Mua/Bán combo (same as TrendBuySignal) rather than a backtest over
// historical prices.
export async function fetchTradeJournal(): Promise<TradeJournal> {
  const { data } = await api.get("/trend-signals/journal");
  return data;
}


// Sóng ngành (Minervini): % mã đạt Trend Template theo ngành và theo tuần,
// kèm giai đoạn VN-Index — server/src/signals/sectorWaves.ts.
export interface SectorWaveRow {
  sector: string;
  n: number;
  pct: (number | null)[];
  highs: number[];
  leaders: string[];
}
export interface SectorWaves {
  sessionDate: string;
  weeks: string[];
  vnindex: { close: number[]; ma50: (number | null)[]; ma150: (number | null)[]; ma200: (number | null)[]; stage: (1 | 2 | 3 | 4 | null)[] };
  breadth: (number | null)[];
  sectors: SectorWaveRow[];
  threshold: number;
  /** tiến độ dựng lịch sử từ năm 2000: số mã đã tính / tổng */
  progress: { done: number; total: number };
  /** trạng thái thị trường trên chỉ số cân bằng (1 Tích cực · 2 Quan sát · 3 Thận trọng); có thể thiếu ở bản cũ */
  market?: {
    index: (number | null)[];
    ma50: (number | null)[];
    state: (1 | 2 | 3 | null)[];
    liq: (number | null)[];
    signals: { date: string; w: number; level: number; after3m: number | null; after6m: number | null }[];
    now: { date: string; state: 1 | 2 | 3; base?: 1 | 2 | 3; since: string; dist: number; liq: number | null; level: number; waves?: number } | null;
    minStocks: number;
  };
}

export async function fetchSectorWaves(): Promise<SectorWaves> {
  const { data } = await api.get("/sector-waves", { timeout: 60_000 });
  return data;
}

export interface SectorWavesLive {
  asOf: string;
  intraday: boolean;
  breadth: number | null;
  sectors: { sector: string; n: number; pct: number | null; leaders: string[] }[];
}
export async function fetchSectorWavesLive(): Promise<SectorWavesLive> {
  const { data } = await api.get("/sector-waves/live");
  return data;
}

/** Bước giá 3 mức (giá nghìn đồng, khối lượng cổ phiếu) — datafeed bảng giá VPS. */
export interface OrderBook {
  symbol: string;
  ceiling: number | null;
  floor: number | null;
  ref: number | null;
  bids: { price: number; volume: number }[];
  asks: { price: number; volume: number }[];
  updatedAt: string;
}
export async function fetchOrderBook(symbol: string): Promise<OrderBook> {
  const { data } = await api.get(`/orderbook/${encodeURIComponent(symbol)}`);
  return data;
}
export interface MatchedTrade {
  time: string;
  price: number;
  volume: number;
  side: "B" | "S" | "";
  change: number;
}
export interface TradeTape {
  symbol: string;
  trades: MatchedTrade[];
  summary: { count: number; total: number; buy: number; sell: number; other: number; avg: number };
  levels: { price: number; buy: number; sell: number; other: number; total: number }[];
}
export async function fetchTrades(symbol: string): Promise<TradeTape> {
  const { data } = await api.get(`/trades/${encodeURIComponent(symbol)}`);
  return data;
}

/** Thống kê phiên HOSE (server/src/signals/sessionStats.ts). Tiền tính bằng đồng. */
export interface SessionStats {
  asOf: string;
  exchange: "HOSE";
  coverage: { used: number; listed: number; fullList: boolean };
  index: { price: number; prev: number; change: number } | null;
  impact: { symbol: string; points: number; changePercent: number }[];
  impactSum: number | null;
  breadth: { up: number; down: number; flat: number; ceiling: number; floor: number };
  value: number | null;
  matched: number | null;
  vsAvg20: { today: number; avg20: number; pct: number; basis?: "value" | "volume" } | null;
  foreign: { buy: number; sell: number; net: number };
  heat?: { s: string; g: string; p: number; c: number; cap: number }[];
  foreignLive?: { topBuy: ForeignStockAgg[]; topSell: ForeignStockAgg[]; sectors: ForeignSectorAgg[] };
  room?: { s: string; own: number; cap: number }[];
}
export async function fetchSessionStats(): Promise<SessionStats> {
  const { data } = await api.get("/market/session-stats", { timeout: 30_000 });
  return data;
}

export interface HoseBreadth {
  sessionDate: string;
  symbols: number;
  ma: Record<"20" | "50" | "200", { above: number; total: number }>;
  high52: number;
  low52: number;
  days: { date: string; value: number }[];
}

export async function fetchHoseBreadth(): Promise<HoseBreadth | null> {
  const { data } = await api.get("/market/hose-breadth", { timeout: 20_000 });
  return data ?? null;
}

export interface MaScanHit {
  symbol: string;
  price: number;
  ma: Partial<Record<10 | 20 | 50 | 100 | 200, number | null>>;
}
export async function fetchMaScan(): Promise<MaScanHit[]> {
  const { data } = await api.get("/ma-scan", { timeout: 60_000 });
  return data.items;
}

// Cổ phiếu siết nền (tính sẵn sau phiên, xem server/src/signals/baseScanner.ts)
export interface TightBase {
  symbol: string;
  name: string;
  exchange: string;
  price: number;
  changePercent: number;
  range20: number;
  range2: number | null;
  range3: number | null;
  contracting: boolean;
  volRatio: number | null;
  value20: number;
  ma50: number | null;
  ma200: number | null;
  toPivot: number;
  pivot: number;
  toHigh52: number | null;
  spark: number[];
}
export interface TightBaseScan {
  sessionDate: string;
  scanned: number;
  items: TightBase[];
}
export async function fetchTightBases(): Promise<TightBaseScan> {
  const { data } = await api.get("/tight-bases", { timeout: 20_000 });
  return data;
}

export interface FlowDay {
  date: string;
  buy: number;
  sell: number;
  net: number;
  own?: number;
  /** room còn lại (số cổ phiếu) */
  room?: number;
}
/** Lịch sử khối ngoại và tự doanh ~1 năm của một mã (đồng, cũ → mới). */
export async function fetchFlows(symbol: string): Promise<{ symbol: string; foreign: FlowDay[]; prop: FlowDay[] }> {
  const { data } = await api.get(`/flows/${encodeURIComponent(symbol)}`, { timeout: 25_000 });
  return data;
}

/** Khối ngoại toàn thị trường (server/src/signals/foreignFlows.ts). Tiền tính bằng đồng. */
export interface ForeignStockAgg {
  s: string;
  buy: number;
  sell: number;
  net: number;
}
export interface ForeignSectorAgg {
  name: string;
  net: number;
  n: number;
}
export interface ForeignMarketDay {
  date: string;
  buy: number;
  sell: number;
  net: number;
  close: number | null;
}
export interface ForeignWindowAgg {
  from: string;
  to: string;
  sessions: number;
  topBuy: ForeignStockAgg[];
  topSell: ForeignStockAgg[];
  sectors: ForeignSectorAgg[];
}
export interface ForeignFlows {
  sessionDate: string;
  asOf: string;
  market: { HOSE: ForeignMarketDay[]; HNX: ForeignMarketDay[]; UPCOM: ForeignMarketDay[] };
  windows: Record<string, ForeignWindowAgg>;
}
export async function fetchForeignFlows(): Promise<ForeignFlows> {
  const { data } = await api.get("/foreign", { timeout: 20_000 });
  return data;
}

/** Hồ sơ doanh nghiệp đầy đủ (server/src/providers/companyDossier.ts). Tiền tính bằng đồng, tỷ lệ theo %. */
export interface DossierLeader {
  name: string;
  position: string;
  group: "board" | "exec" | "supervisory" | "other";
  shares: number | null;
  pct: number | null;
}
export interface DossierHolder {
  name: string;
  type: "org" | "person";
  position: string | null;
  shares: number | null;
  pct: number | null;
  date: string | null;
}
export interface DossierInsider {
  date: string | null;
  name: string;
  role: string | null;
  related: string | null;
  action: "buy" | "sell" | "other";
  registered: number | null;
  done: number | null;
  after: number | null;
  afterPct: number | null;
  status: string | null;
}
export interface DossierDividend {
  type: "cash" | "stock" | "bonus" | "issue";
  kind?: string | null;
  listingDate?: string | null;
  exDate: string | null;
  recordDate: string | null;
  payDate: string | null;
  year: number | null;
  value: number | null;
  price: number | null;
  note: string;
}
export interface CompanyDossier {
  symbol: string;
  name: string | null;
  shortName: string | null;
  enName: string | null;
  sector: string | null;
  companyType: string | null;
  taxCode: string | null;
  founded: string | null;
  charterCapital: number | null;
  outstandingShares: number | null;
  listedShares: number | null;
  employees: number | null;
  parValue: number | null;
  exchange: string | null;
  listingDate: string | null;
  listingPrice: number | null;
  address: string | null;
  phone: string | null;
  fax: string | null;
  email: string | null;
  website: string | null;
  business: string | null;
  history: string | null;
  disclosure: { name: string; position: string | null } | null;
  leaders: DossierLeader[];
  subsidiaries: { name: string; capital: number | null; pct: number | null }[];
  ownershipGroups: { name: string; pct: number | null; shares: number | null; date: string | null }[];
  labor: { name: string; count: number | null; pct: number | null }[];
  foreignPct: number | null;
  foreignMaxPct: number | null;
  statePct: number | null;
  freeFloatPct: number | null;
  holders: DossierHolder[];
  insiders: DossierInsider[];
  dividends: DossierDividend[];
  /** vốn góp của chủ sở hữu cuối mỗi quý, tỷ đồng */
  capital?: { period: string; value: number }[];
  sources: string[];
}
export async function fetchCompanyDossier(symbol: string): Promise<CompanyDossier> {
  const { data } = await api.get(`/company-dossier/${encodeURIComponent(symbol)}`, { timeout: 30_000 });
  return data;
}

/** P/E, P/B của chỉ số theo ngày (server/src/providers/indexValuation.ts). */
export async function fetchIndexValuation(group = "VNINDEX"): Promise<{ d: string; pe: number | null; pb: number | null; peExVin?: number | null }[]> {
  const { data } = await api.get("/index-valuation", { params: { group }, timeout: 25_000 });
  return data.points;
}

export interface ValuationPoint {
  date: string;
  epIndex: number | null;
  epExVingroup: number | null;
  rate: number | null;
}
export interface ValuationBalanceResult {
  points: ValuationPoint[];
  latest: {
    epIndex: number | null;
    epExVingroup: number | null;
    rate: number | null;
    spread: number | null;
    asOf: string | null;
  };
  rateAsOf: string | null;
  note: string;
}
export async function fetchValuationBalance(): Promise<ValuationBalanceResult> {
  const { data } = await api.get("/valuation-balance", { params: { v: 2 }, timeout: 25_000 });
  return data;
}
