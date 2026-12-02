import { useMemo } from "react";
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { fetchFlows, fetchHistory, type FlowDay } from "../api/client";
import { usePolling } from "../hooks/usePolling";
import type { Quote } from "../types";

// Khối ngoại của một mã (tab Dòng tiền): hàng số liệu tóm tắt + 3 biểu đồ chung trục thời gian
// (giá đóng cửa, mua/bán ròng mỗi phiên, % sở hữu nước ngoài). 60 phiên gần nhất.
// Nguồn: CafeF (lịch sử khối ngoại, % sở hữu, room còn lại), lịch sử giá, bảng giá (trong phiên).
// Chỉ mô tả giao dịch đã xảy ra, không phải khuyến nghị mua bán.

const CARD = "rounded-[18px] border border-[var(--sm-line)] bg-[var(--sm-chart)] shadow-[0_1px_2px_rgba(31,43,29,0.04),0_8px_24px_-12px_rgba(31,43,29,0.12)]";
const UP = "var(--heat-up)";
const DN = "var(--heat-down)";
const N = 60;

const vn = (n: number, d = 0) => n.toLocaleString("vi-VN", { minimumFractionDigits: d, maximumFractionDigits: d });
const sg = (n: number) => (n > 0 ? "+" : n < 0 ? "−" : "");
const ty = (v: number) => {
  const b = Math.abs(v) / 1e9;
  return `${sg(v)}${vn(b, b < 10 ? 1 : 0)} tỷ`;
};
const col = (v: number | null | undefined) => (v == null ? undefined : v > 0 ? UP : v < 0 ? DN : undefined);
const dm = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
const dmy = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;

interface Row {
  date: string;
  close: number | null;
  value: number | null; // GTGD cả phiên (đồng)
  buy: number;
  sell: number;
  net: number;
  own: number | null;
}

function Stat({ label, value, v, sub, title }: { label: string; value: string; v?: number | null; sub?: string; title?: string }) {
  return (
    <div className="rounded-xl bg-[color-mix(in_srgb,var(--sm-line)_28%,transparent)] px-3.5 py-2.5" title={title}>
      <p className="text-[0.78rem] text-[var(--sm-egg2)]">{label}</p>
      <p className="mt-0.5 text-[1.15rem] leading-tight font-semibold tabular-nums" style={{ color: col(v) }}>
        {value}
        {sub && <span className="ml-1 text-[0.85rem] font-normal text-[var(--sm-mut)]">{sub}</span>}
      </p>
    </div>
  );
}

const AX = { tickLine: false, axisLine: false, tick: { fontSize: 11, fill: "var(--sm-mut)" } } as const;

export default function StockForeignPanel({ quote }: { quote: Quote }) {
  const symbol = quote.symbol;
  const flows = usePolling(() => fetchFlows(symbol).catch(() => ({ symbol, foreign: [] as FlowDay[], prop: [] as FlowDay[] })), [symbol], 60 * 60_000);
  const hist = usePolling(() => fetchHistory(symbol, "6M"), [symbol], 30 * 60_000);

  const shares = quote.marketCap && quote.price ? quote.marketCap / quote.price : null;
  const px = quote.price > 0 && quote.price < 1000 ? quote.price * 1000 : quote.price; // đồng

  const rows = useMemo<Row[]>(() => {
    const f = flows.data?.foreign ?? [];
    if (f.length === 0) return [];
    const pts = (hist.data?.points ?? []).filter((p) => p.close > 0);
    const k = pts.length && pts[pts.length - 1].close < 1000 ? 1000 : 1;
    const pm = new Map(pts.map((p) => [p.time.slice(0, 10), p] as const));
    return f.slice(-N).map((d) => {
      const p = pm.get(d.date);
      return { date: d.date, close: p ? p.close * k : null, value: p ? p.close * k * p.volume : null, buy: d.buy, sell: d.sell, net: d.net, own: d.own ?? null };
    });
  }, [flows.data, hist.data]);

  const f = flows.data?.foreign ?? [];
  const last = f[f.length - 1];
  // trong phiên: bảng giá có KL mua/bán của ngoại hôm nay mà lịch sử CafeF chưa có phiên hôm nay
  const today = new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);
  const liveNet =
    quote.foreignBuyVolume != null && quote.foreignSellVolume != null && px > 0 && (!last || last.date < today) && quote.foreignBuyVolume + quote.foreignSellVolume > 0
      ? (quote.foreignBuyVolume - quote.foreignSellVolume) * px
      : null;

  const r20 = rows.slice(-20);
  const net20 = r20.reduce((a, r) => a + r.net, 0);
  const gross20 = r20.reduce((a, r) => a + r.buy + r.sell, 0);
  const val20 = r20.reduce((a, r) => a + (r.value ?? 0), 0);
  const hasVal = r20.every((r) => r.value != null) && val20 > 0;
  let streak = 0;
  const sgnLast = Math.sign(last?.net ?? 0);
  for (let i = rows.length - 1; i >= 0 && sgnLast !== 0 && Math.sign(rows[i].net) === sgnLast; i--) streak++;
  const ownNow = quote.foreignOwnershipPercent ?? last?.own ?? null;
  const roomPct = quote.foreignRoomPercent ?? (last?.room != null && shares ? (last.room / shares) * 100 : null);
  const cap = ownNow != null && roomPct != null ? ownNow + roomPct : null;
  const own20 = r20.length && r20[0].own != null && last?.own != null ? last.own - r20[0].own : null;

  const loading = flows.loading && !flows.data;
  if (!loading && rows.length === 0) return null;

  const ownVals = rows.map((r) => r.own).filter((v): v is number => v != null);
  const nearCap = cap != null && ownVals.length > 0 && Math.max(...ownVals) >= cap * 0.8;
  const ownDomain: [number, number] = ownVals.length
    ? [Math.max(0, Math.floor((Math.min(...ownVals) - 0.2) * 5) / 5), Math.ceil((Math.max(...ownVals, nearCap && cap ? cap : 0) + 0.2) * 5) / 5]
    : [0, 1];

  const tip = (label: unknown) => dmy(String(label));
  const ticks = rows.length ? [0, Math.floor(rows.length / 4), Math.floor(rows.length / 2), Math.floor((3 * rows.length) / 4), rows.length - 1].map((i) => rows[i].date) : [];

  return (
    <section className={`${CARD} mb-6 p-5`} aria-label={`Khối ngoại ${symbol}`}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h2 className="text-[1.3rem] text-[var(--sm-egg)]">Khối ngoại · {symbol}</h2>
          <p className="mt-0.5 text-[0.85rem] text-[var(--sm-mut)]">{last ? `${rows.length} phiên đến ${dmy(last.date)}` : "Đang tải…"}</p>
        </div>
      </div>

      {loading ? (
        <div className="mt-4 h-[520px] animate-pulse rounded-xl bg-[var(--ab-skel)]" />
      ) : (
        <>
          <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4 xl:grid-cols-8">
            {liveNet != null ? (
              <Stat label="Ròng hôm nay" value={ty(liveNet)} v={liveNet} title="Trong phiên, ước tính = (KL mua − KL bán của ngoại) × giá khớp gần nhất" />
            ) : (
              <Stat label={`Ròng phiên ${last ? dm(last.date) : ""}`} value={last ? ty(last.net) : "—"} v={last?.net} />
            )}
            <Stat label="Ròng 20 phiên" value={ty(net20)} v={net20} />
            <Stat label="Ròng / GTGD 20P" value={hasVal ? `${sg(net20)}${vn(Math.abs(net20 / val20) * 100, 1)}%` : "—"} v={net20} title="Giá trị mua ròng của ngoại ÷ tổng giá trị giao dịch của mã trong 20 phiên" />
            <Stat label="Ngoại chiếm GTGD 20P" value={hasVal ? `${vn((gross20 / 2 / val20) * 100, 0)}%` : "—"} title="(Giá trị mua + bán của ngoại) ÷ 2 ÷ tổng giá trị giao dịch của mã trong 20 phiên" />
            <Stat label="Chuỗi" value={streak ? `${streak} phiên ${sgnLast > 0 ? "mua" : "bán"}` : "—"} v={sgnLast} />
            <Stat label="Sở hữu / trần" value={ownNow != null ? `${vn(ownNow, 1)}%` : "—"} sub={cap != null ? `/ ${vn(cap, 0)}%` : undefined} />
            <Stat label="Sở hữu 20P" value={own20 != null ? `${sg(own20)}${vn(Math.abs(own20), 2)} đ%` : "—"} v={own20} title="Thay đổi tỷ lệ sở hữu nước ngoài sau 20 phiên, tính bằng điểm phần trăm" />
            <Stat label="Room còn" value={roomPct != null ? `${vn(roomPct, 2)}%` : "—"} />
          </div>

          <div className="mt-5 space-y-5">
            <div>
              <p className="text-[0.95rem] font-semibold text-[var(--sm-egg)]">
                Giá <span className="ml-1 text-[0.82rem] font-normal text-[var(--sm-mut)]">đóng cửa, nghìn đồng</span>
              </p>
              <div className="mt-1 h-[150px]">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={rows} syncId={`fx-${symbol}`} margin={{ top: 6, right: 8, bottom: 0, left: 0 }}>
                    <CartesianGrid vertical={false} stroke="var(--sm-line)" strokeDasharray="3 3" />
                    <XAxis dataKey="date" ticks={ticks} tickFormatter={dm} {...AX} />
                    <YAxis width={52} domain={["auto", "auto"]} tickCount={4} tickFormatter={(v) => vn(v / 1000, 1)} {...AX} />
                    <Tooltip labelFormatter={tip} formatter={(v) => [vn(Number(v) / 1000, 2), "Giá"]} />
                    <Line type="monotone" dataKey="close" stroke="var(--chart-2)" strokeWidth={2} dot={false} connectNulls isAnimationActive={false} />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </div>
            <div>
              <p className="text-[0.95rem] font-semibold text-[var(--sm-egg)]">
                Mua/bán ròng mỗi phiên <span className="ml-1 text-[0.82rem] font-normal text-[var(--sm-mut)]">tỷ đồng</span>
              </p>
              <div className="mt-1 h-[160px]">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={rows} syncId={`fx-${symbol}`} margin={{ top: 6, right: 8, bottom: 0, left: 0 }}>
                    <CartesianGrid vertical={false} stroke="var(--sm-line)" strokeDasharray="3 3" />
                    <XAxis dataKey="date" ticks={ticks} tickFormatter={dm} {...AX} />
                    <YAxis width={52} tickFormatter={(v) => vn(v / 1e9)} {...AX} />
                    <ReferenceLine y={0} stroke="var(--sm-mut)" strokeOpacity={0.5} />
                    <Tooltip
                      labelFormatter={tip}
                      formatter={(_v, _n, it) => {
                        const r = (it as { payload?: Row }).payload;
                        return r ? [`${ty(r.net)} (mua ${vn(r.buy / 1e9, 1)} · bán ${vn(r.sell / 1e9, 1)})`, "Ròng"] : ["", ""];
                      }}
                    />
                    <Bar dataKey="net" maxBarSize={10} radius={[2, 2, 2, 2]} isAnimationActive={false}>
                      {rows.map((r) => (
                        <Cell key={r.date} fill={r.net >= 0 ? UP : DN} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
            {ownVals.length > 0 && (
              <div>
                <p className="text-[0.95rem] font-semibold text-[var(--sm-egg)]">
                  % sở hữu nước ngoài
                  {nearCap && <span className="ml-1 text-[0.82rem] font-normal text-[var(--sm-mut)]">nét đứt = trần sở hữu</span>}
                </p>
                <div className="mt-1 h-[140px]">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={rows} syncId={`fx-${symbol}`} margin={{ top: 6, right: 8, bottom: 0, left: 0 }}>
                      <CartesianGrid vertical={false} stroke="var(--sm-line)" strokeDasharray="3 3" />
                      <XAxis dataKey="date" ticks={ticks} tickFormatter={dm} {...AX} />
                      <YAxis width={52} domain={ownDomain} tickCount={3} tickFormatter={(v) => `${vn(v, 1)}%`} {...AX} />
                      <Tooltip labelFormatter={tip} formatter={(v) => [`${vn(Number(v), 2)}%`, "Sở hữu"]} />
                      {nearCap && cap != null && <ReferenceLine y={cap} stroke={DN} strokeDasharray="5 4" />}
                      <Area type="monotone" dataKey="own" stroke="var(--chart-1)" strokeWidth={2} fill="var(--chart-1)" fillOpacity={0.12} dot={false} connectNulls isAnimationActive={false} />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              </div>
            )}
          </div>
          <p className="mt-4 text-[0.78rem] leading-relaxed text-[var(--sm-mut)]">
            Nguồn: CafeF (mua bán của khối ngoại gồm khớp lệnh và thỏa thuận, % sở hữu, room còn lại), lịch sử giá; trong phiên lấy từ bảng giá và là ước tính. Trần sở hữu = sở hữu hiện tại + room còn
            lại. Chỉ mô tả giao dịch đã xảy ra, không phải khuyến nghị mua bán.
          </p>
        </>
      )}
    </section>
  );
}
