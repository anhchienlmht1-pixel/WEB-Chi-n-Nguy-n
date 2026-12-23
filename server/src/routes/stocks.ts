import type { ForeignFlows } from "../signals/foreignFlows.js";
import { refreshForeignMarket } from "../signals/foreignFlows.js";
import { Router, Request, Response, NextFunction } from "express";
import { isSsiIndex, ssiConfigured, ssiIndexQuote, ssiStatus } from "../providers/ssiFastConnect.js";
import NodeCache from "node-cache";
import { getProvider } from "../providers/index.js";
import { HistoryRange, Quote } from "../providers/types.js";
import { KbsPeriodType, KbsReportType } from "../providers/kbsFinancials.js";
import { fetchFinancialReport } from "../providers/financials.js";
import { getQuoteWithFallback, getHistoryWithFallback, getMarketOverviewWithFallback } from "../providers/fallback.js";
import { getVpsOrderBook, getVpsTape } from "../providers/vpsProvider.js";
import { fetchInvestmentOutlook } from "../providers/googleSheet.js";
import { fetchNewsForSymbol } from "../news/cafefNews.js";
import { getCompanyProfileWithFallback } from "../providers/companyProfileFallback.js";
import { getCompanyDossier } from "../providers/companyDossier.js";
import { searchListed, listedName } from "../providers/listedStocks.js";
import { getIndexValuation } from "../providers/indexValuation.js";
import { getValuationBalance } from "../providers/valuationBalance.js";
import { scanBuySignalsWithSession, type TrendScanResult } from "../signals/trendScanner.js";
import { getMarketBacktest, getMarketOOS, getSectorWaves, getSectorWavesLive, isComplete, type SectorWavesResult } from "../signals/sectorWaves.js";
import { isSettlingWindow, lastClosedSessionDate } from "../signals/sessionClose.js";
import { getTradeJournal } from "../signals/tradeJournal.js";
import { scanMovingAverages } from "../signals/maScanner.js";
import type { TightBaseScan } from "../signals/baseScanner.js";
import { fetchVndirectLogos, fetchVndirectCompanyProfilesRaw } from "../providers/vndirectLogos.js";
import { fetchDomainFavicons, debugFaviconForDomain } from "../providers/domainFavicons.js";
import { getCafefLogo, debugCafefLogo, isValidLogoSymbol } from "../providers/cafefLogos.js";
import { COMPANY_DOMAINS } from "../data/companyDomains.js";
import { SECTOR_MAP } from "../data/sectorMap.js";
import { getSessionStats } from "../signals/sessionStats.js";
import { loadPrecomputed, readPrecomputed } from "../signals/precomputed.js";
import { getForeignHistory, getPropHistory } from "../providers/cafefFlows.js";
import type { HoseBreadth } from "../signals/hoseBreadth.js";
import { buildFundInsight } from "../signals/fundInsight.js";
import inspectFmarketApi from "../providers/fmarketInspect.js";
import { SHARE_INFLIGHT } from "../utils/runtime.js";

import { fetchVciNoteReport } from "../providers/vciFinancials.js";

const router = Router();
// checkperiod 0: Cloudflare Workers cấm hẹn giờ ở phạm vi toàn cục
const cache = new NodeCache({ stdTTL: 20, checkperiod: 0 });

const VALID_RANGES: HistoryRange[] = ["1D", "1W", "1M", "3M", "6M", "1Y", "5Y", "MAX"];
const VALID_REPORT_TYPES: KbsReportType[] = ["KQKD", "CDKT", "LCTT", "CSTC"];
const VALID_PERIOD_TYPES: KbsPeriodType[] = ["year", "quarter"];

// Serves the last successfully fetched value instead of throwing when the
// live fetch fails — separate from the TTL cache above (which never keeps
// stale entries around). Only opted into by routes backed by Google
// Sheets' "Publish to web" CSV export, which isn't an SLA'd API and can
// have transient hiccups; for those (slow-changing, non-time-critical
// data), serving what we last read successfully beats surfacing a hard
// error on every request during a blip. Never used for price quotes/
// history, where silently serving a stale number would be misleading.
const lastGood = new Map<string, unknown>();

// Requests for the same key that arrive while the first one is still loading
// share its promise. Without this a cold cache (every new serverless
// instance) meant N identical upstream calls for N concurrent page requests —
// a stock page asks for the same 30-year history from several components at
// once — and the extra load slowed the one call that mattered.
const inflight = new Map<string, Promise<unknown>>();

function cached<T>(
  key: string,
  ttl: number,
  loader: () => Promise<T>,
  opts?: { staleOnError?: boolean }
): Promise<T> {
  const hit = cache.get<T>(key);
  if (hit !== undefined) return Promise.resolve(hit);
  const pending = SHARE_INFLIGHT ? inflight.get(key) : undefined;
  if (pending) return pending as Promise<T>;

  const run = Promise.resolve()
    .then(loader)
    .then((value) => {
      cache.set(key, value, ttl);
      if (opts?.staleOnError) lastGood.set(key, value);
      return value;
    })
    .catch((err) => {
      if (opts?.staleOnError && lastGood.has(key)) {
        console.error(
          `[cached] ${key} lỗi, dùng tạm dữ liệu lần tải thành công gần nhất: ${err instanceof Error ? err.message : String(err)}`
        );
        return lastGood.get(key) as T;
      }
      throw err;
    });
  inflight.set(key, run);
  const done = () => {
    if (inflight.get(key) === run) inflight.delete(key);
  };
  run.then(done, done);
  return run;
}

// Lets Vercel's edge cache answer repeat requests without waking a function
// (each serverless instance has its own cold in-memory cache above). The
// browser still revalidates (max-age=0 + ETag), so polling gets a cheap 304
// when nothing changed. Only set on success — errors are never cached.
function edgeCache(res: Response, sMaxAge: number, staleWhileRevalidate: number): void {
  res.set("Cache-Control", `public, max-age=0, s-maxage=${sMaxAge}, stale-while-revalidate=${staleWhileRevalidate}`);
}

// A fresh market-overview board (the header / home page poll it every few
// seconds) already holds this symbol's price from the same source, so a
// quote request can be answered from memory instead of a new upstream call.
// Only used when the board came from the source this request would try first,
// so the shape/source match what getQuoteWithFallback would have returned.
function quoteFromOverview(symbol: string, preferSource?: string): { quote: Quote; source: string } | undefined {
  const overview = cache.get<{ quotes: Quote[]; source: string }>("overview");
  if (!overview || (overview.source !== (preferSource ?? getProvider().id) && overview.source !== "vps")) return undefined;
  const quote = overview.quotes.find((q) => q.symbol === symbol);
  return quote ? { quote, source: overview.source } : undefined;
}

function asyncHandler(fn: (req: Request, res: Response) => Promise<void>) {
  return (req: Request, res: Response, next: NextFunction) => fn(req, res).catch(next);
}

router.get(
  "/market/overview",
  asyncHandler(async (_req, res) => {
    const { quotes, source } = await cached("overview", 3, () => getMarketOverviewWithFallback());
    edgeCache(res, 10, 30);
    // gắn ngành để trang Toàn cảnh gom thay đổi giá theo ngành
    res.json({ provider: source, quotes: quotes.map((q) => (SECTOR_MAP[q.symbol] ? { ...q, sector: SECTOR_MAP[q.symbol] } : q)) });
  })
);

// Thống kê phiên HOSE: tác động lên VN-Index, độ rộng, thanh khoản, khối ngoại.
router.get(
  "/market/session-stats",
  asyncHandler(async (_req, res) => {
    const data = await cached("session-stats", 30, () => getSessionStats(), { staleOnError: true });
    edgeCache(res, 30, 60);
    res.json(data);
  })
);

// Is SSI FastConnect set up and answering? (No keys are ever returned.)
router.get(
  "/ssi/status",
  asyncHandler(async (_req, res) => {
    const configured = ssiConfigured();
    const probe = configured ? await ssiIndexQuote("VNINDEX") : null;
    res.set("Cache-Control", "no-store");
    res.json({
      configured,
      working: Boolean(probe),
      sample: probe ? { symbol: probe.symbol, price: probe.price, change: probe.change, advances: probe.advances, declines: probe.declines, value: probe.value } : null,
      ...ssiStatus,
    });
  })
);

router.get(
  "/quote/:symbol",
  asyncHandler(async (req, res) => {
    const symbol = String(req.params.symbol).toUpperCase();
    // A caller that already knows which source answered a related request
    // (e.g. the history chart for the same symbol) can pass it back here to
    // stay pinned to that source instead of independently re-resolving the
    // fallback chain, which could otherwise land on a different provider.
    const preferSource = (req.query.preferSource as string) || undefined;
    // Indices come from SSI FastConnect when it's set up (level, value, market
    // breadth, VN100); otherwise — or if SSI fails — the usual chain below.
    if (isSsiIndex(symbol) && ssiConfigured() && !preferSource) {
      const q = await cached(`ssi-index:${symbol}`, 10, async () => {
        const v = await ssiIndexQuote(symbol);
        if (!v) throw new Error("ssi: no data");
        return v;
      }).catch(() => null);
      if (q) {
        edgeCache(res, 10, 10);
        res.json({ ...q, source: "ssi" });
        return;
      }
    }
    const { quote, source } =
      quoteFromOverview(symbol, preferSource) ??
      (await cached(`quote:${symbol}:${preferSource ?? ""}`, 3, () => getQuoteWithFallback(symbol, preferSource)));
    // nguồn giá không có tên công ty (tên = mã): lấy tên từ danh sách mã niêm yết
    const name = !quote.name || quote.name.toUpperCase() === symbol ? ((await listedName(symbol).catch(() => null)) ?? quote.name) : quote.name;
    edgeCache(res, 10, 30);
    res.json({ ...quote, name, source, sector: SECTOR_MAP[symbol] ?? null });
  })
);

// Bước giá 3 mức và lệnh khớp trong phiên (datafeed bảng giá VPS, đệm vài giây)
router.get(
  "/orderbook/:symbol",
  asyncHandler(async (req, res) => {
    const symbol = String(req.params.symbol).toUpperCase();
    const book = await cached(`orderbook:${symbol}`, 3, () => getVpsOrderBook(symbol));
    edgeCache(res, 4, 10);
    res.json(book);
  })
);
router.get(
  "/trades/:symbol",
  asyncHandler(async (req, res) => {
    const symbol = String(req.params.symbol).toUpperCase();
    const tape = await cached(`trades:${symbol}`, 3, () => getVpsTape(symbol, 150));
    edgeCache(res, 4, 10);
    res.json(tape);
  })
);

router.get(
  "/history/:symbol",
  asyncHandler(async (req, res) => {
    const symbol = String(req.params.symbol).toUpperCase();
    const range = (req.query.range as HistoryRange) || "1M";
    if (!VALID_RANGES.includes(range)) {
      res.status(400).json({ error: `Invalid range. Use one of: ${VALID_RANGES.join(", ")}` });
      return;
    }
    const preferSource = (req.query.preferSource as string) || undefined;
    // lịch sử dài (nến ngày) chỉ đổi nến cuối: đệm lâu hơn để nhiều người xem dùng chung
    const long = range === "MAX" || range === "5Y" || range === "1Y";
    const { points, source } = await cached(`history:${symbol}:${range}:${preferSource ?? ""}`, long ? 300 : 120, () =>
      getHistoryWithFallback(symbol, range, preferSource)
    );
    edgeCache(res, long ? 300 : 60, long ? 3600 : 300);
    res.json({ symbol, range, points, source });
  })
);

router.get(
  "/financials/:symbol",
  asyncHandler(async (req, res) => {
    const symbol = String(req.params.symbol).toUpperCase();
    const reportType = (req.query.type as KbsReportType) || "CSTC";
    const periodType = (req.query.periodType as KbsPeriodType) || "year";
    // TM = thuyết minh báo cáo tài chính (chỉ Vietcap có)
    if ((req.query.type as string) === "TM" && VALID_PERIOD_TYPES.includes(periodType)) {
      const data = await cached(`financials:${symbol}:TM:${periodType}`, 3600, () => fetchVciNoteReport(symbol, periodType));
      edgeCache(res, 6 * 3600, 86400);
      res.json(data);
      return;
    }
    if (!VALID_REPORT_TYPES.includes(reportType)) {
      res.status(400).json({ error: `Invalid type. Use one of: ${VALID_REPORT_TYPES.join(", ")}` });
      return;
    }
    if (!VALID_PERIOD_TYPES.includes(periodType)) {
      res.status(400).json({ error: `Invalid periodType. Use one of: ${VALID_PERIOD_TYPES.join(", ")}` });
      return;
    }
    const data = await cached(`financials:${symbol}:${reportType}:${periodType}`, 3600, () =>
      fetchFinancialReport(symbol, reportType, periodType)
    );
    edgeCache(res, 6 * 3600, 86400);
    res.json(data);
  })
);

router.get(
  "/search",
  asyncHandler(async (req, res) => {
    const provider = getProvider();
    const q = (req.query.q as string) || "";
    if (!q.trim()) {
      res.json({ results: [] });
      return;
    }
    // chỉ số / phái sinh từ provider (danh sách nhỏ, cục bộ) + toàn bộ mã niêm yết từ danh sách đầy đủ
    const data = await cached(`search:${q.toLowerCase()}`, 3600, async () => {
      const [idx, all] = await Promise.all([provider.search(q).catch(() => []), searchListed(q, 10)]);
      const seen = new Set<string>();
      const isIdx = (r: { exchange: string }) => r.exchange === "Chỉ số" || r.exchange === "Phái sinh";
      const exact = all.filter((r) => r.symbol === q.trim().toUpperCase());
      return [...exact, ...idx.filter(isIdx), ...all, ...idx]
        .filter((r) => !seen.has(r.symbol) && (seen.add(r.symbol), true))
        .slice(0, 10);
    });
    edgeCache(res, 3600, 86400);
    res.json({ results: data });
  })
);

router.get(
  "/index-valuation",
  asyncHandler(async (req, res) => {
    // P/E, P/B của chỉ số theo ngày từ 2009 (Vietcap). Số liệu chốt cuối ngày nên giữ 6 giờ.
    const group = String(req.query.group || "VNINDEX").toUpperCase();
    if (!["VNINDEX", "VN30", "HNXINDEX", "HNX30", "UPCOMINDEX"].includes(group)) {
      res.status(400).json({ error: "Chỉ số không hỗ trợ" });
      return;
    }
    const data = await cached(
      `index-valuation:${group}`,
      6 * 3600,
      async () => {
        // bản tính sẵn mỗi chiều (GitHub Actions) trước; không có thì gọi thẳng Vietcap
        const pre = group === "VNINDEX" ? await readPrecomputed<{ points: Awaited<ReturnType<typeof getIndexValuation>> }>("index-valuation").catch(() => null) : null;
        if (pre?.points?.length) return pre.points;
        return getIndexValuation(group);
      },
      { staleOnError: true }
    );
    edgeCache(res, 3 * 3600, 86400);
    res.json({ group, points: data });
  })
);

// Bàn cân định giá: E/P VN-Index (và trừ Vingroup) vs lãi suất huy động.
// Dùng lại dữ liệu định giá ở trên (indexValuation) + bảng lãi suất theo tháng.
router.get(
  "/valuation-balance",
  asyncHandler(async (_req, res) => {
    const data = await cached("valuation-balance", 2 * 3600, () => getValuationBalance(), {
      staleOnError: true,
    });
    edgeCache(res, 120, 600);
    res.json(data);
  })
);

router.get(
  "/foreign",
  asyncHandler(async (_req, res) => {
    // Khối ngoại toàn thị trường. Ưu tiên bản tính sẵn (GitHub Actions, mỗi chiều).
    // Nếu bản tính sẵn CŨ hơn phiên gần nhất (job trễ hoặc CafeF trả bản cache cho
    // runner), máy chủ TỰ lấy lại số toàn sàn từ CafeF để headline/luỹ kế/biểu đồ
    // 60 phiên luôn cập nhật; phần top mã giữ từ bản tính sẵn tới khi job bắt kịp.
    const pre = await readPrecomputed<ForeignFlows>("foreign-flows");
    if (pre && pre.sessionDate >= lastClosedSessionDate()) {
      edgeCache(res, 600, 3600);
      res.json(pre);
      return;
    }
    try {
      const live = await cached("foreign-live", 180, () => refreshForeignMarket(pre), { staleOnError: true });
      edgeCache(res, 120, 600);
      res.json(live);
    } catch {
      if (pre) {
        edgeCache(res, 120, 600);
        res.json(pre);
        return;
      }
      res.status(503).json({ error: "Chưa có số liệu khối ngoại" });
    }
  })
);

router.get(
  "/flows/:symbol",
  asyncHandler(async (req, res) => {
    // Lịch sử khối ngoại + tự doanh ~1 năm (CafeF); mỗi phần lỗi riêng thì trả mảng rỗng.
    const symbol = String(req.params.symbol).toUpperCase();
    if (!/^[A-Z0-9]{3,10}$/.test(symbol)) {
      res.status(400).json({ error: "Mã không hợp lệ" });
      return;
    }
    const data = await cached(`flows:${symbol}`, 3 * 3600, async () => {
      const [foreign, prop] = await Promise.all([getForeignHistory(symbol).catch(() => []), getPropHistory(symbol).catch(() => [])]);
      return { symbol, foreign, prop };
    });
    edgeCache(res, 1800, 3600);
    res.json(data);
  })
);

router.get(
  "/news/:symbol",
  asyncHandler(async (req, res) => {
    const symbol = String(req.params.symbol).toUpperCase();
    const limit = Math.min(30, Math.max(1, Number(req.query.limit) || 10));
    const data = await cached(`news:${symbol}`, 600, () => fetchNewsForSymbol(symbol, limit));
    edgeCache(res, 600, 3600);
    res.json({ symbol, ...data });
  })
);

router.get(
  "/investment-outlook",
  asyncHandler(async (req, res) => {
    const gid = req.query.gid as string | undefined;
    // 5 min TTL — long enough to not hammer Google Sheets on every page
    // view, short enough that an edit to the sheet shows up on the site
    // without a deploy.
    const data = await cached(`investment-outlook:${gid ?? "default"}`, 300, () => fetchInvestmentOutlook(gid), {
      staleOnError: true,
    });
    edgeCache(res, 300, 3600);
    res.json(data);
  })
);

router.get(
  "/company-logos/debug/:symbol",
  asyncHandler(async (req, res) => {
    // Bypasses the 24h cache entirely — a live trace of exactly what
    // happened for one symbol (VNDirect's raw record, then each step of
    // the domain-favicon fallback), for diagnosing a "no logo" report
    // without needing live network access from wherever this is edited.
    // Not linked from the UI anywhere; safe to leave in.
    const symbol = String(req.params.symbol).toUpperCase();

    let vndirectRecord: unknown = null;
    let vndirectError: string | null = null;
    try {
      const rows = await fetchVndirectCompanyProfilesRaw();
      vndirectRecord =
        rows.find((r) => typeof r?.code === "string" && r.code.trim().toUpperCase() === symbol) ?? null;
    } catch (err) {
      vndirectError = err instanceof Error ? err.message : String(err);
    }

    const domain = COMPANY_DOMAINS[symbol] ?? null;
    const faviconTrace = domain ? await debugFaviconForDomain(domain) : null;
    const cafef = await debugCafefLogo(symbol);

    res.json({
      symbol,
      cafef,
      vndirect: { record: vndirectRecord, error: vndirectError },
      domain,
      faviconTrace,
    });
  })
);

// The company's own logo as published on CafeF (see providers/cafefLogos.ts) —
// the first choice for every logo on the site; the client only falls back to
// the VNDirect / favicon map below when this 404s. Served from our origin with
// a long cache lifetime because CafeF's CDN marks these files no-store.
router.get(
  "/company-logos/img/:symbol",
  asyncHandler(async (req, res) => {
    const symbol = String(req.params.symbol).toUpperCase();
    const logo = isValidLogoSymbol(symbol) ? await getCafefLogo(symbol) : null;
    if (!logo) {
      // Short-lived so a symbol CafeF later gains a logo for isn't stuck on 404.
      res.set("Cache-Control", "public, max-age=3600, s-maxage=3600").status(404).end();
      return;
    }
    res.set({
      "Content-Type": logo.contentType,
      "Cache-Control": "public, max-age=86400, s-maxage=604800, stale-while-revalidate=604800",
    });
    res.send(logo.buffer);
  })
);

router.get(
  "/company-logos",
  asyncHandler(async (_req, res) => {
    // Logos change essentially never — a long TTL keeps this to one bulk
    // VNDirect fetch (~2800 companies) plus one favicon-verification pass
    // (~91 curated domains) a day, and a transient upstream failure just
    // serves yesterday's map (staleOnError) rather than breaking every
    // logo on the site.
    const data = await cached(
      "company-logos",
      24 * 60 * 60,
      async () => {
        const vndirect: Record<string, { logoUrl: string | null }> = await fetchVndirectLogos().catch((err) => {
          console.error(`[company-logos] VNDirect lỗi: ${err instanceof Error ? err.message : String(err)}`);
          return {};
        });

        // Only chase a favicon for symbols VNDirect gave us nothing for —
        // its bulk logo is preferred when available.
        const missingDomains = Object.fromEntries(
          Object.entries(COMPANY_DOMAINS).filter(([symbol]) => !vndirect[symbol]?.logoUrl)
        );
        const favicons: Record<string, string> = await fetchDomainFavicons(missingDomains).catch((err) => {
          console.error(`[company-logos] favicon fallback lỗi: ${err instanceof Error ? err.message : String(err)}`);
          return {};
        });

        const merged: Record<string, { logoUrl: string | null }> = { ...vndirect };
        for (const [symbol, url] of Object.entries(favicons)) {
          merged[symbol] = { logoUrl: url };
        }
        return merged;
      },
      { staleOnError: true }
    );
    edgeCache(res, 6 * 3600, 86400);
    res.json(data);
  })
);

router.get(
  "/company-dossier/:symbol",
  asyncHandler(async (req, res) => {
    // Hồ sơ đầy đủ (hồ sơ, cổ đông, cổ tức) — ít thay đổi trong ngày nên giữ 6 giờ.
    const symbol = String(req.params.symbol).toUpperCase();
    if (!/^[A-Z0-9]{3,10}$/.test(symbol)) {
      res.status(400).json({ error: "Mã không hợp lệ" });
      return;
    }
    const data = await cached(`company-dossier:${symbol}`, 6 * 60 * 60, () => getCompanyDossier(symbol), { staleOnError: true });
    edgeCache(res, 6 * 3600, 86400);
    res.json(data);
  })
);

router.get(
  "/company-profile/:symbol",
  asyncHandler(async (req, res) => {
    const symbol = String(req.params.symbol).toUpperCase();
    // Company profile info (business model, CEO, address, leadership,
    // shareholders...) barely changes day to day, unlike price/financials
    // — a long 6h TTL avoids hammering KBS/VCI on every page view.
    const data = await cached(`company-profile:${symbol}`, 6 * 60 * 60, () => getCompanyProfileWithFallback(symbol));
    edgeCache(res, 6 * 3600, 86400);
    res.json(data);
  })
);

// "Chỉ kết luận khi đóng phiên": the buy list is computed from CLOSED daily
// bars only (see signals/sessionClose.ts), so it can change at most once per
// session — right after the 15:00 close. It's cached per closed session: the
// key rolls over at 15:00 and, until then, the previous session's conclusion
// keeps being served untouched. Just after the close the provider may still be
// settling the final bar, so that half hour is re-scanned every 5 minutes;
// afterwards a result is good for hours (15 minutes if the provider still has
// no bar for the closed session yet, e.g. a holiday or a lagging feed).
let lastTrendResult: TrendScanResult | null = null;
let trendInFlight: Promise<TrendScanResult> | null = null;

async function loadTrendSignals(): Promise<TrendScanResult> {
  const closed = lastClosedSessionDate();
  const key = `trend-signals:${closed}`;
  const hit = cache.get<TrendScanResult>(key);
  if (hit) return hit;
  // bản tính sẵn hằng ngày (GitHub Actions) — không phải tự quét toàn bộ mã
  const pre = await loadPrecomputed<TrendScanResult>("trend-signals");
  if (pre) {
    cache.set(key, pre, pre.sessionDate >= closed ? 6 * 60 * 60 : 10 * 60);
    return pre;
  }
  if (SHARE_INFLIGHT && trendInFlight) return trendInFlight;

  trendInFlight = (async () => {
    try {
      const result = await scanBuySignalsWithSession();
      lastTrendResult = result;
      const lagging = result.sessionDate < closed;
      const ttl = isSettlingWindow() ? 5 * 60 : lagging ? 15 * 60 : 6 * 60 * 60;
      cache.set(key, result, ttl);
      return result;
    } catch (err) {
      // Serve the previous conclusion rather than an error; deliberately not
      // cached, so the next request tries the scan again.
      if (lastTrendResult) {
        console.error(
          `[trend-signals] quét lỗi, dùng tạm kết luận phiên ${lastTrendResult.sessionDate}: ${err instanceof Error ? err.message : String(err)}`
        );
        return lastTrendResult;
      }
      throw err;
    } finally {
      trendInFlight = null;
    }
  })();
  return trendInFlight;
}

router.get(
  "/trend-signals",
  asyncHandler(async (_req, res) => {
    const { items, sessionDate } = await loadTrendSignals();
    // danh sách chỉ đổi sau 15:00: CDN trả chung cho mọi người, 5 phút hỏi lại máy chủ một lần
    edgeCache(res, 300, 86400);
    // Ngành (theo SECTOR_MAP) cho cột "Ngành" trong bảng tín hiệu.
    res.json({ items: items.map((h) => ({ ...h, sector: SECTOR_MAP[h.symbol] ?? null })), sessionDate });
  })
);

let sectorWavesInFlight: Promise<SectorWavesResult> | null = null;
router.get(
  "/sector-waves/oos",
  asyncHandler(async (_req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.json(await getMarketOOS());
  })
);
router.get(
  "/sector-waves/backtest",
  asyncHandler(async (_req, res) => {
    // So sánh các cách lọc phiên xác nhận (trạng thái thị trường) trên dữ liệu đã lưu.
    const data = await getMarketBacktest({
      CURRENT: {},
      NOWAVE: { needWave: false },
    });
    res.setHeader("Cache-Control", "no-store");
    res.json(data);
  })
);
router.get(
  "/sector-waves/live",
  asyncHandler(async (_req, res) => {
    // Trạng thái sóng ngành trong phiên: Trend Template tính với giá khớp hiện
    // tại (bảng giá toàn danh sách, cùng nguồn trang chủ), cập nhật ~30 giây.
    const { quotes } = await cached("overview", 30, () => getMarketOverviewWithFallback());
    const data = await cached(`sector-waves-live`, 30, () => getSectorWavesLive(quotes, lastClosedSessionDate()));
    edgeCache(res, 20, 30);
    res.json(data);
  })
);
router.get(
  "/sector-waves",
  asyncHandler(async (_req, res) => {
    // Sóng ngành (Minervini) từ năm 2000: % mã đạt Trend Template theo ngành,
    // theo tuần, kèm giai đoạn VN-Index. Lịch sử dựng dần qua nhiều lượt gọi
    // (progress), sau đó mỗi phiên chỉ cập nhật tuần mới; lưu Vercel Blob.
    const closed = lastClosedSessionDate();
    const key = `sector-waves:${closed}`;
    const pre = cache.get<SectorWavesResult>(key) ?? (await loadPrecomputed<SectorWavesResult>("sector-waves"));
    if (pre && !cache.get(key)) cache.set(key, pre, pre.sessionDate >= closed ? 60 * 60 : 10 * 60);
    const hit = pre;
    if (hit) {
      edgeCache(res, 600, 3600);
      res.json(hit);
      return;
    }
    if (!SHARE_INFLIGHT) sectorWavesInFlight = null;
    sectorWavesInFlight ??= getSectorWaves(closed).finally(() => (sectorWavesInFlight = null));
    const data = await sectorWavesInFlight;
    const done = isComplete(data) && data.sessionDate >= closed;
    if (done) {
      cache.set(key, data, 60 * 60);
      edgeCache(res, 600, 3600);
    } else {
      res.set("Cache-Control", "no-store");
    }
    res.json(data);
  })
);

router.get(
  "/trend-signals/journal",
  asyncHandler(async (_req, res) => {
    // Real, forward-only trade log (see signals/tradeJournal.ts) — only
    // ever records what the Mua/Bán combo actually signals from
    // JOURNAL_START_DATE onward, not a backtest over historical prices.
    // A short TTL is fine: the journal itself only re-scans once a day.
    const data = await cached(
      "trend-signals-journal",
      5 * 60,
      async () => (await loadPrecomputed<Awaited<ReturnType<typeof getTradeJournal>>>("trade-journal")) ?? getTradeJournal(),
      { staleOnError: true }
    );
    edgeCache(res, 300, 86400);
    res.json(data);
  })
);

router.get(
  "/ma-scan",
  asyncHandler(async (_req, res) => {
    // Same daily-bar computation across the whole stock universe as
    // trend-signals — every supported MA period (10/20/50/100/200) is
    // computed in one pass per symbol so the client can switch periods
    // without a fresh scan, cached for an hour since this only moves once
    // per trading day.
    const data = await cached(
      "ma-scan",
      60 * 60,
      async () => (await loadPrecomputed<Awaited<ReturnType<typeof scanMovingAverages>>>("ma-scan")) ?? scanMovingAverages(),
      { staleOnError: true }
    );
    edgeCache(res, 3600, 86400);
    res.json({ items: data });
  })
);

// Cổ phiếu siết nền: chỉ đọc bản tính sẵn sau phiên (quét ~700 mã quá nặng cho máy chủ web)
router.get(
  "/tight-bases",
  asyncHandler(async (_req, res) => {
    const data = await cached("tight-bases", 30 * 60, async () => loadPrecomputed<TightBaseScan>("tight-bases"), { staleOnError: true });
    if (!data) {
      res.status(503).json({ error: "Chưa có dữ liệu siết nền, job tính sẵn sẽ tạo sau phiên." });
      return;
    }
    edgeCache(res, 1800, 86400);
    res.json(data);
  })
);

router.get(
  "/market/hose-breadth",
  asyncHandler(async (_req, res) => {
    // MA20/50/200, đỉnh/đáy 52 tuần toàn sàn HOSE — chỉ đọc bản tính sẵn (job hằng ngày)
    const data = await cached("hose-breadth", 30 * 60, async () => (await readPrecomputed<HoseBreadth>("hose-breadth")) ?? null);
    edgeCache(res, 1800, 86400);
    res.json(data);
  })
);

router.get(
  "/fund-insight",
  asyncHandler(async (_req, res) => {
    // Aggregates the open funds' holdings from Fmarket and crosses them with
    // our own price strength. Fund holdings update at most daily and the
    // build fans out over ~40 fund detail calls plus a history scan, so a 1h
    // TTL with staleOnError keeps it cheap and resilient to a Fmarket blip.
    const data = await cached(
      "fund-insight",
      60 * 60,
      async () => (await loadPrecomputed<Awaited<ReturnType<typeof buildFundInsight>>>("fund-insight")) ?? buildFundInsight(),
      { staleOnError: true }
    );
    edgeCache(res, 3600, 86400);
    res.json(data);
  })
);

// Debug endpoint: inspect Fmarket API structure (test prospectus endpoints, holdings, etc.)
router.get(
  "/debug/fmarket-inspect",
  asyncHandler(async (_req, res) => {
    const report = await inspectFmarketApi();
    res.json(report);
  })
);

export default router;
