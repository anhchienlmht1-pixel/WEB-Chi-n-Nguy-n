import { Link } from "react-router-dom";
import Flash from "./Flash";
import { OrderBookTab, PriceLevelsTab, inSession } from "./StockTapeTabs";
import AnimatedNumber from "./AnimatedNumber";
import { usePolling } from "../hooks/usePolling";
import { useMemo, useState, type ReactNode } from "react";
import { fetchCompanyProfile, fetchFinancials, fetchFlows, fetchHistory } from "../api/client";
import { computeTradingSignals, latestConditions, type TradingSignal } from "../utils/signals";
import { dropUnclosedBars } from "../utils/sessionClose";
import type { Quote } from "../types";
import { formatMarketCap, formatPrice, trendClass } from "../utils/format";
import { BVPS_MATCH, EPS_MATCH, findLatest, PB_MATCH, PE_MATCH } from "../utils/ratios";
import CompanyLogo from "./CompanyLogo";
import WatchButton from "./WatchButton";
import KLinePanel from "./KLinePanel";

// Every number here is read straight from the quote, the company profile or the
// company's own CSTC (financial ratios) report. A row whose figure the data
// sources don't have is left out rather than filled with a placeholder — there
// is no scoring or ranking of our own on this card.

const SOURCE_LABEL: Record<string, string> = {
  kbs: "KBS",
  vndirect: "VNDirect",
  vci: "VCI",
  vnstock: "vnstock",
  cafef: "CafeF",
  tradingview: "TradingView",
};

function sourceLabel(s: string | undefined): string | null {
  if (!s) return null;
  return SOURCE_LABEL[s.toLowerCase()] ?? s;
}

function count(n: number | null | undefined, unit: string): string | null {
  if (n == null || !Number.isFinite(n) || n <= 0) return null;
  return `${Math.round(n).toLocaleString("vi-VN")} ${unit}`;
}

function ratio(n: number | null | undefined, unit: string): string | null {
  if (n == null || !Number.isFinite(n)) return null;
  return `${n.toLocaleString("vi-VN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${unit}`;
}

function perShare(n: number | null | undefined): string | null {
  if (n == null || !Number.isFinite(n)) return null;
  return `${Math.round(n).toLocaleString("vi-VN")} Đồng/CP`;
}



// Giá trần/sàn theo biên độ của sàn (HOSE ±7%, HNX ±10%, UPCoM ±15%), làm tròn
// theo bước giá: trần làm tròn xuống, sàn làm tròn lên. Chỉ tính khi giá tính
// bằng đồng (VND) và có giá tham chiếu.
function limits(ref: number, exchange: string): { ceil: number; floor: number } | null {
  const ex = exchange.toUpperCase();
  const band = ex.includes("HOSE") || ex.includes("HSX") ? 0.07 : ex.includes("HNX") ? 0.1 : ex.includes("UPCOM") ? 0.15 : null;
  if (band == null || !(ref > 0)) return null;
  const tick = (v: number) => (ex.includes("HOSE") || ex.includes("HSX") ? (v < 10000 ? 10 : v < 50000 ? 50 : 100) : 100);
  const c = ref * (1 + band);
  const f = ref * (1 - band);
  return { ceil: Math.floor(c / tick(c)) * tick(c), floor: Math.ceil(f / tick(f)) * tick(f) };
}

// Ô giá kiểu bảng điện: nhãn nhỏ, số màu theo quy ước (tham chiếu vàng, trần tím,
// sàn xanh lơ, cao hơn tham chiếu xanh lá, thấp hơn đỏ).
function BoardCell({ label, value, color }: { label: string; value: string | null; color: string }) {
  return (
    <div className="flex min-w-0 flex-col items-center px-1 py-2.5">
      <span className="text-[0.78rem] text-[var(--sm-mut)]">{label}</span>
      <b className="mt-0.5 text-[0.98rem] tabular-nums" style={{ color }}>
        {value ?? "—"}
      </b>
    </div>
  );
}

const ddmm = (sec: number) =>
  new Date(sec * 1000).toLocaleDateString("vi-VN", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "Asia/Ho_Chi_Minh" });

// Thẻ "Tín hiệu hiện tại": trạng thái của hệ thống ở phiên đã đóng gần nhất,
// giá/ngày mua và lãi/lỗ nếu đang giữ, và tóm tắt các lệnh đã đóng của mã. Tính từ chính lịch sử giá, chốt sau 15:00 (không thời gian thực).
function SignalCard({
  signals,
  cond,
  price,
  scale,
  fmt,
  closeAt,
}: {
  closeAt: (sec: number) => number | null;
  signals: TradingSignal[];
  cond: ReturnType<typeof latestConditions>;
  price: number;
  scale: number;
  fmt: (n: number) => string;
}) {
  if (!cond) return null;
  // Lệnh đang mở: lần "Mua 1/3" gần nhất không có "Đóng lệnh" sau nó.
  let entry: TradingSignal | null = null;
  for (const sg of signals) {
    if (sg.type === "buy" && sg.note?.startsWith("Mua 1/")) entry = sg;
    if (sg.type === "sell") entry = null;
  }
  const lastBar = cond.time;
  const isNew = entry != null && entry.time === lastBar;
  const state = entry ? (isNew ? "Mua mới" : "Đang giữ") : "Không giữ";
  const stateStyle =
    state === "Mua mới"
      ? { background: "rgba(79,209,139,0.16)", color: "var(--sm-up)" }
      : state === "Đang giữ"
        ? { background: "rgba(16,185,129,0.18)", color: "var(--sm-gold2)" }
        : { background: "rgba(239,231,212,0.08)", color: "var(--sm-mut)" };
  // Giá vào lệnh = giá đóng cửa của phiên có tín hiệu mua (hệ thống mua theo giá đóng cửa).
  const entryClose = entry ? closeAt(entry.time) : null;
  const entryPrice = entryClose != null ? entryClose * scale : null;
  const pnl = entryPrice ? (price / entryPrice - 1) * 100 : null;

  const closes = signals
    .filter((sg) => sg.type === "sell" && sg.note?.includes("Đóng lệnh"))
    .map((sg) => parseFloat((sg.note?.match(/([+-]?\d+[.,]?\d*)%/)?.[1] ?? "").replace(",", ".")))
    .filter((v) => Number.isFinite(v));
  const wins = closes.filter((v) => v > 0).length;
  const avg = closes.length ? closes.reduce((a, v) => a + v, 0) / closes.length : null;
  const pctS = (v: number) => `${v > 0 ? "+" : v < 0 ? "−" : ""}${Math.abs(v).toLocaleString("vi-VN", { maximumFractionDigits: 1 })}%`;

  return (
    <div className="mb-4 border-b border-[var(--sm-line2)] pb-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-[0.85rem] text-[var(--sm-mut)]">Tín hiệu hiện tại</span>
        <span className="text-[0.75rem] text-[var(--sm-mut)]">Chốt sau phiên 15:00 ngày {ddmm(lastBar)}</span>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2">
        <span className="rounded-[3px] px-3 py-1 font-display text-[1.3rem] font-bold" style={stateStyle}>
          {state}
        </span>
        {entry && entryPrice != null && (
          <span className="text-[0.9rem] text-[var(--sm-egg2)]">
            Mua {ddmm(entry.time)} · giá {fmt(entryPrice)}
            {pnl != null && <b className={`ml-2 tabular-nums ${pnl > 0 ? "up" : pnl < 0 ? "down" : ""}`}>{pctS(pnl)}</b>}
          </span>
        )}
      </div>
      {closes.length > 0 && (
        <div className="mt-3 grid grid-cols-3 gap-2 rounded-[3px] border border-[var(--sm-line2)] p-2 text-center">
          <div>
            <span className="block text-[0.72rem] text-[var(--sm-mut)]">Lệnh đã đóng</span>
            <b className="tabular-nums text-[var(--sm-egg)]">{closes.length}</b>
          </div>
          <div>
            <span className="block text-[0.72rem] text-[var(--sm-mut)]">Tỷ lệ thắng</span>
            <b className="tabular-nums text-[var(--sm-egg)]">{Math.round((wins / closes.length) * 100)}%</b>
          </div>
          <div>
            <span className="block text-[0.72rem] text-[var(--sm-mut)]">Lãi/lỗ TB</span>
            <b className={`tabular-nums ${avg! > 0 ? "up" : avg! < 0 ? "down" : ""}`}>{pctS(avg!)}</b>
          </div>
        </div>
      )}
    </div>
  );
}

// Đoạn giới thiệu ngắn dưới tên công ty: vạch vàng bên trái, 2 dòng, "Xem thêm".

// Header card of the stock page: identity on the left, company figures in the
// middle, live price and valuation on the right.
type SideTab = "overview" | "book" | "levels";
const SIDE_TABS: { v: SideTab; t: string }[] = [
  { v: "overview", t: "Tổng quan" },
  { v: "book", t: "Sổ lệnh" },
  { v: "levels", t: "Mức giá" },
];

export interface StockTab {
  id: string;
  label: string;
}

export default function StockSummary({
  quote,
  isIndexOrFutures,
  tabs,
  tab,
  onTab,
  children,
}: {
  quote: Quote;
  isIndexOrFutures: boolean;
  tabs: StockTab[];
  tab: string;
  onTab: (id: string) => void;
  children?: ReactNode;
}) {
  const symbol = quote.symbol;

  // Profile + ratios are secondary: a failure just means those rows are absent.
  const { data: profile, loading: profileLoading } = usePolling(
    () => (isIndexOrFutures ? Promise.resolve(null) : fetchCompanyProfile(symbol).catch(() => null)),
    [symbol, isIndexOrFutures]
  );
  const { data: cstc, loading: cstcLoading } = usePolling(
    () => (isIndexOrFutures ? Promise.resolve(null) : fetchFinancials(symbol, "CSTC", "quarter").catch(() => null)),
    [symbol, isIndexOrFutures],
    6 * 60 * 60 * 1000
  );

  // Lịch sử giá ngày đầy đủ: dùng cho biểu đồ tổng quan và tín hiệu của hệ thống.
  const { data: hist } = usePolling(() => fetchHistory(symbol, "MAX"), [symbol], 10 * 60 * 1000);
  const history = useMemo(() => hist?.points ?? [], [hist]);
  const signals = useMemo(
    () => (isIndexOrFutures || history.length === 0 ? [] : computeTradingSignals(dropUnclosedBars(history)).transitions),
    [history, isIndexOrFutures]
  );
  const cond = useMemo(() => (isIndexOrFutures ? null : latestConditions(history)), [history, isIndexOrFutures]);
  const closeByDay = useMemo(() => new Map(history.map((p) => [p.time.slice(0, 10), p.close])), [history]);
  const closeAt = (sec: number) =>
    closeByDay.get(new Date(sec * 1000 + 7 * 3600_000).toISOString().slice(0, 10)) ?? closeByDay.get(new Date(sec * 1000).toISOString().slice(0, 10)) ?? null;
  // Lịch sử có thể tính bằng nghìn đồng trong khi giá khớp tính bằng đồng.
  const histScale = useMemo(() => {
    const lc = history[history.length - 1]?.close;
    if (!lc || !quote.price) return 1;
    const r = quote.price / lc;
    return r > 500 ? 1000 : r < 0.002 ? 0.001 : 1;
  }, [history, quote.price]);

  const pe = cstc ? findLatest(cstc, PE_MATCH) : null;
  const pb = cstc ? findLatest(cstc, PB_MATCH) : null;
  const eps = cstc ? findLatest(cstc, EPS_MATCH) : null;
  const bvps = cstc ? findLatest(cstc, BVPS_MATCH) : null;

  // Index levels (1.650,32) need their decimals; share prices are whole dong.
  const [side, setSide] = useState<SideTab>("overview");
  const fmt = (n: number) =>
    isIndexOrFutures
      ? n.toLocaleString("vi-VN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })
      : formatPrice(n, quote.currency);
  const tone = trendClass(quote.change);
  // One name when every part came from the same provider, otherwise say which
  // part came from where.
  const sourceParts = [
    { what: "Giá", name: sourceLabel(quote.source) },
    { what: "Tài chính", name: sourceLabel(cstc?.source) },
    { what: "Hồ sơ", name: profile ? sourceLabel(profile.source) : null },
  ].filter((p): p is { what: string; name: string } => Boolean(p.name));
  const distinctSources = new Set(sourceParts.map((p) => p.name));
  const dataSources =
    distinctSources.size === 1
      ? [sourceParts[0].name]
      : sourceParts.map((p) => `${p.what}: ${p.name}`);

  const marketCap =
    quote.marketCap && quote.marketCap > 0
      ? quote.currency === "VND"
        ? `${Math.round(quote.marketCap / 1e9).toLocaleString("vi-VN")} Tỷ`
        : formatMarketCap(quote.marketCap, quote.currency)
      : null;
  const room = count(quote.foreignRoom, "CP");
  // Sở hữu NN hiện tại, room còn lại (% số CP niêm yết) và trần sở hữu NN đang mở
  // = đang sở hữu + room còn lại (cùng mẫu số là số CP niêm yết).
  const p2 = (v: number) => `${v.toLocaleString("vi-VN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}%`;
  // KBS: FO/LS là TRẦN sở hữu NN được phép (vd ngân hàng tròn 30,00%), FR/LS là
  // room còn lại -> NN đang sở hữu = trần − room còn lại.
  const capPct = quote.foreignOwnershipPercent ?? null;
  const roomPct = quote.foreignRoomPercent ?? null;
  // % NN đang sở hữu: ưu tiên số CafeF công bố theo phiên (khớp với SSI); thiếu thì tính từ trần − room còn lại
  const { data: flows } = usePolling(
    () => (isIndexOrFutures ? Promise.resolve(null) : fetchFlows(symbol).catch(() => null)),
    [symbol, isIndexOrFutures],
    60 * 60_000
  );
  const ownCafef = flows?.foreign?.length ? flows.foreign[flows.foreign.length - 1].own ?? null : null;
  const ownPct = ownCafef != null ? ownCafef : capPct != null && roomPct != null ? Math.max(0, capPct - roomPct) : null;

  // Bố cục tổng quan: đầu trang (logo, tên, mã, giá, ngành), bên trái biểu đồ
  // giá + % thay đổi theo khung thời gian, bên phải bảng số liệu phiên và định
  // giá. Màu số theo quy ước bảng điện Việt Nam.
  // Trạng thái hệ thống: lần chuyển trạng thái gần nhất là mua (đang giữ) hay đóng lệnh.
  const lastSig = signals.length ? signals[signals.length - 1] : null;
  const sysState = isIndexOrFutures || !cond ? null : lastSig?.type === "buy" ? "Đang nắm giữ" : "Đứng ngoài";
  const ref = quote.prevClose;
  const lim = !isIndexOrFutures && quote.currency === "VND" ? limits(ref, quote.exchange || "") : null;
  const REF = "#e6c34a";
  const CEIL = "#d27bff";
  const FLOOR = "#4fc3f7";
  const vsRef = (v: number) => (!(ref > 0) || v === ref ? REF : v > ref ? "var(--sm-up)" : "var(--sm-dn)");
  const priceColor = lim && quote.price >= lim.ceil ? CEIL : lim && quote.price <= lim.floor ? FLOOR : vsRef(quote.price);
  const pctTxt = `${quote.changePercent > 0 ? "+" : quote.changePercent < 0 ? "−" : ""}${Math.abs(quote.changePercent).toLocaleString("vi-VN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}%`;
  const updated = new Date(quote.updatedAt);
  const stat = (label: string, value: string | null) => (
    <div className="min-w-0">
      <span className="block text-[0.8rem] text-[var(--sm-mut)]">{label}</span>
      <b className="mt-0.5 block truncate font-display text-[1.35rem] leading-tight tabular-nums text-[var(--sm-egg)]">{value ?? "—"}</b>
    </div>
  );
  // Khối ngoại: 4 hàng × 2 cột, đặt riêng một khung để dễ phân biệt.
  const net = quote.foreignBuyVolume != null && quote.foreignSellVolume != null ? quote.foreignBuyVolume - quote.foreignSellVolume : null;
  const foreign: [string, string | null, string?][] = [
    ["Mua", count(quote.foreignBuyVolume, "")],
    ["Bán", count(quote.foreignSellVolume, "")],
    ["Mua − bán ròng", net == null ? null : `${net > 0 ? "+" : net < 0 ? "−" : ""}${Math.abs(Math.round(net)).toLocaleString("vi-VN")}`, net == null ? undefined : net > 0 ? "up" : net < 0 ? "down" : undefined],
    ["Room tối đa", ownCafef != null && roomPct != null ? p2(ownCafef + roomPct) : capPct != null ? p2(capPct) : null],
    ["Đang sở hữu", ownPct != null ? p2(ownPct) : null],
    ["Room còn lại (CP)", room ? room.replace(" CP", "") : null],
    ["Room còn lại (%)", roomPct != null ? p2(roomPct) : null],
  ];
  const kv: [string, string | null, boolean?][] = isIndexOrFutures
    ? [["Nguồn dữ liệu", dataSources.join(" · ") || null]]
    : [
        ["P/E (lần)", ratio(pe?.value, ""), cstcLoading && !cstc],
        ["P/B (lần)", ratio(pb?.value, ""), cstcLoading && !cstc],
        ["EPS (đồng)", perShare(eps?.value)?.replace(" Đồng/CP", "") ?? null, cstcLoading && !cstc],
        ["BVPS (đồng)", perShare(bvps?.value)?.replace(" Đồng/CP", "") ?? null, cstcLoading && !cstc],
        ["KL lưu hành", count(profile?.outstandingShares, ""), profileLoading && !profile],
      ];

  return (
    <div className="mb-8">
      <nav aria-label="Đường dẫn" className="flex items-center gap-1.5 text-[0.82rem] text-[var(--sm-mut)]">
        <Link to="/" className="hover:text-[var(--sm-egg)]">
          Trang chủ
        </Link>
        <span aria-hidden="true">›</span>
        <span>Cổ phiếu</span>
        <span aria-hidden="true">›</span>
        <span className="text-[var(--sm-egg2)]">{symbol}</span>
      </nav>

      {/* Đầu trang mã: nhận diện + giá bên trái, chỉ số chính bên phải */}
      <header className="mt-3 rounded-2xl border border-[var(--sm-line)] bg-[var(--sm-panel)] p-5 sm:p-6">
        <div className="grid gap-x-10 gap-y-6 lg:grid-cols-12">
          <div className="min-w-0 lg:col-span-6">
            <div className="flex flex-wrap items-center gap-2">
              <span className="grid h-8 w-14 place-items-center overflow-hidden rounded-md border border-[var(--sm-line)] bg-white">
                <CompanyLogo symbol={symbol} size={22} width={50} fallback="none" />
              </span>
              <span className="rounded-md bg-[rgba(127,120,90,0.12)] px-2 py-1 text-[0.8rem] font-semibold text-[var(--sm-egg)]">
                {quote.exchange ? `${quote.exchange}:` : ""}
                {symbol}
              </span>
              {quote.sector && <span className="rounded-md bg-[rgba(127,120,90,0.12)] px-2 py-1 text-[0.8rem] text-[var(--sm-egg2)]">{quote.sector}</span>}
              <WatchButton symbol={symbol} />
            </div>
            <h1 className="mt-3 text-[clamp(1.15rem,1.6vw,1.4rem)] font-semibold leading-snug text-[var(--sm-egg)]">
              {quote.name && quote.name !== symbol ? quote.name : symbol}
            </h1>
            <div className="mt-1 flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <span className="text-[clamp(2.2rem,4vw,2.8rem)] font-bold leading-none tracking-[-0.02em] tabular-nums" style={{ color: priceColor }}>
                <Flash value={quote.price}>
                  <AnimatedNumber value={quote.price} format={fmt} />
                </Flash>
              </span>
              <span className={`text-[1.05rem] font-semibold tabular-nums ${tone}`}>
                {quote.change > 0 ? "+" : quote.change < 0 ? "−" : ""}
                {fmt(Math.abs(quote.change))}
              </span>
              <span
                className={`rounded-md px-2 py-0.5 text-[0.95rem] font-semibold tabular-nums ${tone}`}
                style={{ background: quote.change > 0 ? "rgba(16,185,129,0.12)" : quote.change < 0 ? "rgba(217,45,32,0.10)" : "rgba(224,178,74,0.16)" }}
              >
                {pctTxt}
              </span>
              <span className="text-[0.82rem] text-[var(--sm-mut)]">
                {updated.toLocaleDateString("vi-VN")} {updated.toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" })}
              </span>
            </div>
            {quote.low > 0 && quote.high > 0 && (
              <div className="mt-5 max-w-[30rem]">
                <div className="flex justify-between text-[0.78rem] text-[var(--sm-mut)]">
                  <span>Thấp nhất phiên</span>
                  <span>Cao nhất phiên</span>
                </div>
                <div className="mt-1 flex items-center gap-3">
                  <b className="text-[0.95rem] tabular-nums text-[var(--sm-egg)]">{fmt(quote.low)}</b>
                  <div className="relative h-1.5 flex-1 rounded-full bg-[rgba(127,120,90,0.18)]">
                    <i
                      className="absolute inset-y-0 left-0 rounded-full bg-[var(--sm-gold)]"
                      style={{ width: `${quote.high > quote.low ? Math.min(100, Math.max(0, ((quote.price - quote.low) / (quote.high - quote.low)) * 100)) : 50}%` }}
                    />
                    <i
                      className="absolute -top-1 h-3.5 w-3.5 -translate-x-1/2 rounded-full border-2 border-[var(--sm-panel)] bg-[var(--sm-egg)]"
                      style={{ left: `${quote.high > quote.low ? Math.min(100, Math.max(0, ((quote.price - quote.low) / (quote.high - quote.low)) * 100)) : 50}%` }}
                      aria-hidden="true"
                    />
                  </div>
                  <b className="text-[0.95rem] tabular-nums text-[var(--sm-egg)]">{fmt(quote.high)}</b>
                </div>
              </div>
            )}
          </div>

          <dl className="grid content-start grid-cols-2 gap-x-6 gap-y-5 sm:grid-cols-4 lg:col-span-6 lg:border-l lg:border-[var(--sm-line2)] lg:pl-10">
            {(isIndexOrFutures
              ? [
                  ["Khối lượng", count(quote.volume, "")],
                  ["Giá trị", quote.value ? `${Math.round(quote.value / 1e9).toLocaleString("vi-VN")} tỷ` : null],
                  ["Tham chiếu", ref > 0 ? fmt(ref) : null],
                  ["Mở cửa", quote.open > 0 ? fmt(quote.open) : null],
                ]
              : [
                  ["Tín hiệu hệ thống", sysState],
                  ["P/E", ratio(pe?.value, "")],
                  ["P/B", ratio(pb?.value, "")],
                  ["EPS (đồng)", perShare(eps?.value)?.replace(" Đồng/CP", "") ?? null],
                  ["Vốn hóa", marketCap ? marketCap.replace(" Tỷ", " tỷ") : null],
                  ["Khối lượng", count(quote.volume, "")],
                  ["NN sở hữu", ownPct != null ? p2(ownPct) : null],
                  ["BVPS (đồng)", perShare(bvps?.value)?.replace(" Đồng/CP", "") ?? null],
                ]
            ).map(([label, v]) => (
              <div key={label as string} className="min-w-0">
                <dt className="text-[0.8rem] text-[var(--sm-mut)]">{label}</dt>
                <dd
                  className={`mt-1 truncate text-[1.02rem] font-semibold tabular-nums ${
                    label === "Tín hiệu hệ thống" ? (sysState === "Đang nắm giữ" ? "up" : "text-[var(--sm-egg2)]") : "text-[var(--sm-egg)]"
                  }`}
                  title={label === "Tín hiệu hệ thống" ? "Trạng thái theo hệ thống lọc xu hướng của Bull Stock, không phải khuyến nghị mua bán" : undefined}
                >
                  {v ?? <span className="text-[var(--sm-mut)]">—</span>}
                </dd>
              </div>
            ))}
          </dl>
        </div>
      </header>

      {tabs.length > 1 && (
        <div role="tablist" aria-label={`Thông tin ${symbol}`} className="mt-5 flex gap-1 overflow-x-auto rounded-xl bg-[rgba(127,120,90,0.10)] p-1">
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={tab === t.id}
              onClick={() => onTab(t.id)}
              className={`min-w-[7.5rem] flex-1 shrink-0 rounded-lg px-3 py-2 text-[0.92rem] whitespace-nowrap transition-[background-color,color,box-shadow] ${
                tab === t.id
                  ? "bg-[var(--sm-panel)] font-semibold text-[var(--sm-egg)] shadow-[0_1px_2px_rgba(15,26,23,0.08)]"
                  : "text-[var(--sm-mut)] hover:text-[var(--sm-egg)]"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      )}

      {tab !== "tong-quan" ? (
        <div className="mt-6">{children}</div>
      ) : (
      <div className="mt-6 grid items-stretch gap-4 lg:grid-cols-12">
        <div className="min-w-0 lg:col-span-8">
          <KLinePanel symbol={symbol} height={560} fill />
        </div>

        <div className="flex min-w-0 flex-col overflow-hidden rounded-md border border-[var(--sm-line)] bg-[var(--sm-panel)] lg:col-span-4 lg:h-[760px]">
          {!isIndexOrFutures && (
            <div role="tablist" aria-label="Thông tin mã" className="flex shrink-0 border-b border-[var(--sm-line)]">
              {SIDE_TABS.map((t) => (
                <button
                  key={t.v}
                  type="button"
                  role="tab"
                  aria-selected={side === t.v}
                  onClick={() => setSide(t.v)}
                  className={`relative flex-1 px-2 py-3 text-[0.88rem] font-semibold ${side === t.v ? "text-[var(--sm-egg)]" : "text-[var(--sm-mut)] hover:text-[var(--sm-egg)]"}`}
                >
                  <span className="inline-flex items-center gap-1.5">
                    {t.t}
                    {t.v !== "overview" && inSession() && <i className="inline-block h-1.5 w-1.5 animate-pulse rounded-full bg-[var(--sm-up)]" aria-hidden="true" />}
                  </span>
                  {side === t.v && <i className="absolute inset-x-3 bottom-0 h-[2px] rounded-full bg-[var(--sm-gold)]" aria-hidden="true" />}
                </button>
              ))}
            </div>
          )}
          {!isIndexOrFutures && side === "book" && (
            <div className="min-h-0 flex-1 p-4">
              <OrderBookTab symbol={symbol} />
            </div>
          )}
          {!isIndexOrFutures && side === "levels" && (
            <div className="min-h-0 flex-1 p-4">
              <PriceLevelsTab symbol={symbol} />
            </div>
          )}
          <div className={`min-h-0 flex-1 flex-col overflow-y-auto p-4 ${isIndexOrFutures || side === "overview" ? "flex" : "hidden"}`}>
          {!isIndexOrFutures && <SignalCard signals={signals} cond={cond} price={quote.price} scale={histScale} fmt={fmt} closeAt={closeAt} />}
          {isIndexOrFutures && <div className="grid grid-cols-2 gap-4 border-b border-[var(--sm-line2)] pb-4">
            {stat("Khối lượng", count(quote.volume, ""))}
            {isIndexOrFutures
              ? stat("Giá trị", quote.value ? `${Math.round(quote.value / 1e9).toLocaleString("vi-VN")} tỷ` : null)
              : stat("Vốn hóa", marketCap ? marketCap.replace(" Tỷ", " tỷ") : null)}
          </div>}

          <div className={`mt-3 grid rounded-[3px] border border-[var(--sm-line2)] bg-[rgba(127,120,90,0.06)] ${lim ? "grid-cols-3 sm:grid-cols-6" : "grid-cols-4"}`}>
            <BoardCell label="T.chiếu" value={ref > 0 ? fmt(ref) : null} color={REF} />
            <BoardCell label="Mở cửa" value={quote.open > 0 ? fmt(quote.open) : null} color={vsRef(quote.open)} />
            {lim && <BoardCell label="Trần" value={fmt(lim.ceil)} color={CEIL} />}
            {lim && <BoardCell label="Sàn" value={fmt(lim.floor)} color={FLOOR} />}
            <BoardCell label="Cao" value={quote.high > 0 ? fmt(quote.high) : null} color={vsRef(quote.high)} />
            <BoardCell label="Thấp" value={quote.low > 0 ? fmt(quote.low) : null} color={vsRef(quote.low)} />
          </div>

          {!isIndexOrFutures && (
            <div className="mt-3 rounded-[3px] border border-[var(--sm-line2)] bg-[rgba(127,120,90,0.05)] px-3 pt-2 pb-1">
              <p className="flex items-center gap-2 text-[0.8rem] font-semibold text-[var(--sm-egg)]">
                <span className="h-2.5 w-[3px] rounded-full bg-[var(--sm-gold)]" aria-hidden="true" />
                Khối ngoại
              </p>
              <dl className="grid grid-cols-1 gap-x-6 sm:grid-cols-2">
                {foreign.map(([label, v, cls]) => (
                  <div
                    key={label}
                    className={`flex min-h-9 items-center justify-between gap-3 border-b border-[var(--sm-line2)] last:border-b-0 sm:[&:nth-last-child(2)]:border-b-0 ${label === "Mua − bán ròng" ? "sm:col-span-2" : ""}`}
                  >
                    <dt className="text-[0.86rem] text-[var(--sm-mut)]">{label}</dt>
                    <dd className={`text-right text-[0.93rem] font-semibold tabular-nums ${cls ?? "text-[var(--sm-egg)]"}`}>
                      {v ?? <span className="text-[var(--sm-mut)]">—</span>}
                    </dd>
                  </div>
                ))}
              </dl>
            </div>
          )}

          {isIndexOrFutures && <dl className="mt-2 grid grid-cols-1 gap-x-6 sm:grid-cols-2">
            {kv.map(([label, v, l]) => (
              <div
                key={label}
                className={`flex min-h-10 items-center justify-between gap-3 border-b border-[var(--sm-line2)] ${label === "KL lưu hành" ? "sm:col-span-2" : ""}`}
              >
                <dt className="text-[0.88rem] text-[var(--sm-mut)]">{label}</dt>
                <dd className="text-right text-[0.95rem] font-semibold tabular-nums text-[var(--sm-egg)]">
                  {v ?? (l ? <span className="inline-block h-4 w-16 animate-pulse rounded bg-[var(--ab-skel)]" /> : <span className="text-[var(--sm-mut)]">—</span>)}
                </dd>
              </div>
            ))}
          </dl>}

          {!isIndexOrFutures && dataSources.length > 0 && (
            <p className="mt-auto pt-3 text-[0.75rem] text-[var(--sm-mut)]">Nguồn: {dataSources.join(" · ")}. P/E, P/B, EPS, BVPS theo báo cáo quý gần nhất.</p>
          )}
          </div>
        </div>
      </div>
      )}
    </div>
  );
}
