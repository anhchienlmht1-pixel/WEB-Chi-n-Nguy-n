import { useEffect, useMemo, useState } from "react";
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { fetchIndexValuation, fetchQuote } from "../api/client";
import { usePolling } from "../hooks/usePolling";
import { inSession } from "./StockTapeTabs";
import ChartDownload from "./ChartDownload";

// Định giá cập nhật theo phiên (P/E trượt 4 quý, không phải P/E dự phóng):
//  - P/E VN-Index: VNDirect theo ngày; trong phiên ước tính lại theo điểm VN-Index đang khớp
//    P/E hiện tại ≈ P/E phiên trước × điểm hiện tại / điểm đóng cửa phiên trước (lợi nhuận 4 quý không đổi trong ngày).
//  - P/E bỏ Vingroup: tự tính từ vốn hóa và P/E của VIC, VHM, VRE, VPL (server/src/providers/indexValuation.ts), theo phiên.
//  - Lãi suất huy động: không có nguồn thời gian thực; dùng số tháng gần nhất của biểu đồ Bàn cân định giá (SSI Research).
// Chỉ mô tả số liệu, không phải khuyến nghị.

const CARD = "rounded-[18px] border border-[var(--sm-line)] bg-[var(--sm-chart)] shadow-[0_1px_2px_rgba(31,43,29,0.04),0_8px_24px_-12px_rgba(31,43,29,0.12)]";
const C_EP = "#1e3a5f";
const C_EXV = "#e07b2e";
const C_RATE = "#c0262d";
const TICK = { fontSize: 12, fill: "var(--sm-egg2)" } as const;
const GRID = "var(--sm-chart-grid)";
const vn = (n: number, d = 1) => n.toLocaleString("vi-VN", { minimumFractionDigits: d, maximumFractionDigits: d });
const dmy = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
const ictDay = (t: string) => new Date(Date.parse(t) + 7 * 3600_000).toISOString().slice(0, 10);
const fetchVal = () => fetchIndexValuation("VNINDEX");
const fetchIdx = () => fetchQuote("VNINDEX");

interface RateDoc {
  rows: { m: string; rate: number }[];
}

export default function ValuationLive() {
  const val = usePolling(fetchVal, [], 3 * 3600_000);
  const q = usePolling(fetchIdx, [], inSession() ? 15_000 : 300_000);
  const [rates, setRates] = useState<RateDoc | null>(null);
  useEffect(() => {
    fetch("/data/ep-vs-rate.json")
      .then((r) => (r.ok ? r.json() : null))
      .then(setRates)
      .catch(() => setRates(null));
  }, []);

  const pts = useMemo(() => (val.data ?? []).filter((p) => p.pe != null && p.pe > 0), [val.data]);
  const lastV = pts[pts.length - 1];
  const lastEx = [...pts].reverse().find((p) => p.peExVin != null && p.peExVin > 0);
  const rateLast = rates?.rows[rates.rows.length - 1];

  // P/E trong phiên: chỉ ước tính khi bảng giá đã sang phiên mới hơn phiên của số định giá
  const live = useMemo(() => {
    if (!lastV?.pe) return null;
    const qq = q.data;
    if (qq && qq.price > 0 && qq.prevClose > 0 && ictDay(qq.updatedAt) > lastV.d) {
      return { pe: (lastV.pe * qq.price) / qq.prevClose, est: true, day: ictDay(qq.updatedAt) };
    }
    return { pe: lastV.pe, est: false, day: lastV.d };
  }, [lastV, q.data]);

  const ep = live ? 100 / live.pe : null;
  const epEx = lastEx?.peExVin ? 100 / lastEx.peExVin : null;
  const spread = ep != null && rateLast ? ep - rateLast.rate : null;

  // biểu đồ theo tuần (phiên cuối mỗi tuần) cho gọn
  const rows = useMemo(() => {
    const rateBy = new Map((rates?.rows ?? []).map((r) => [r.m, r.rate]));
    const out: { d: string; ep: number; ex: number | null; rate: number | null }[] = [];
    let wk = "";
    for (const p of pts) {
      if (p.d < "2019-07-01") continue;
      const t = new Date(p.d + "T00:00:00Z");
      const k = `${t.getUTCFullYear()}-${Math.floor((t.getTime() / 86400000 + 3) / 7)}`;
      const row = { d: p.d, ep: 100 / p.pe!, ex: p.peExVin && p.peExVin > 0 ? 100 / p.peExVin : null, rate: rateBy.get(p.d.slice(0, 7)) ?? null };
      if (k === wk) out[out.length - 1] = row;
      else out.push(row);
      wk = k;
    }
    return out;
  }, [pts, rates]);
  const xTicks = rows.filter((r, i) => i === 0 || r.d.slice(0, 4) !== rows[i - 1].d.slice(0, 4)).map((r) => r.d).slice(1);

  const kpi = (label: string, value: string, sub: string, color?: string, cls = "") => (
    <div className="min-w-0 rounded-xl border border-[var(--sm-line)] bg-[var(--sm-panel)] px-4 py-3">
      <p className="text-[0.8rem] text-[var(--sm-mut)]">{label}</p>
      <p className={`mt-0.5 text-[1.35rem] font-semibold tabular-nums leading-tight ${cls}`} style={color ? { color } : undefined}>
        {value}
      </p>
      <p className="mt-0.5 text-[0.72rem] text-[var(--sm-mut)]">{sub}</p>
    </div>
  );

  return (
    <section data-chart-card aria-label="Định giá cập nhật theo phiên" className={`${CARD} p-5 sm:p-6`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="flex items-center gap-2 text-[1.2rem] font-semibold text-[var(--sm-egg)]">
            Định giá cập nhật theo phiên
            {live?.est && inSession() && <i className="inline-block h-2 w-2 animate-pulse rounded-full bg-[var(--sm-up)]" aria-label="đang trong phiên" />}
          </h3>
          <p className="mt-1 text-[0.86rem] text-[var(--sm-egg2)]">Theo P/E trượt 4 quý (lợi nhuận đã công bố), tự cập nhật theo bảng giá. Khác với P/E dự phóng ở biểu đồ Bàn cân định giá bên dưới.</p>
        </div>
        <ChartDownload name="dinh-gia-theo-phien" />
      </div>

      <div className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        {kpi("VN-Index", q.data ? vn(q.data.price, 2) : "—", q.data ? `${q.data.change >= 0 ? "+" : ""}${vn(q.data.changePercent, 2)}% hôm nay` : "đang tải", undefined, q.data ? (q.data.change >= 0 ? "up" : "down") : "")}
        {kpi("P/E trượt VN-Index", live ? vn(live.pe, 2) : "—", live ? (live.est ? "ước tính theo điểm đang khớp" : `phiên ${dmy(live.day)}`) : "")}
        {kpi("E/P VN-Index", ep != null ? `${vn(ep, 2)}%` : "—", "= 1 / P/E trượt", C_EP)}
        {kpi("E/P trừ Vingroup", epEx != null ? `${vn(epEx, 2)}%` : "—", lastEx ? `tự tính, phiên ${dmy(lastEx.d)}` : "", C_EXV)}
        {kpi("Lãi suất huy động", rateLast ? `${vn(rateLast.rate, 1)}%` : "—", rateLast ? `T${Number(rateLast.m.slice(5))}/${rateLast.m.slice(0, 4)}, không có số thời gian thực` : "", C_RATE)}
        {kpi("Chênh lệch E/P − lãi suất", spread != null ? `${spread > 0 ? "+" : ""}${vn(spread, 2)}` : "—", "điểm %", undefined, spread != null ? (spread >= 0 ? "up" : "down") : "")}
      </div>

      <div className="mt-5 flex flex-wrap gap-x-6 gap-y-1 text-[0.82rem] text-[var(--sm-egg2)]">
        <span className="flex items-center gap-2">
          <i className="inline-block h-[3px] w-5 rounded-full" style={{ background: C_EP }} />
          E/P VN-Index (P/E trượt)
        </span>
        <span className="flex items-center gap-2">
          <i className="inline-block h-[3px] w-5" style={{ background: `repeating-linear-gradient(90deg, ${C_EXV} 0 5px, transparent 5px 8px)` }} />
          E/P trừ Vingroup (P/E trượt, tự tính)
        </span>
        <span className="flex items-center gap-2">
          <i className="inline-block h-[3px] w-5 rounded-full" style={{ background: C_RATE }} />
          Lãi suất huy động 6–12 tháng (theo tháng, SSI Research)
        </span>
      </div>
      <div className="mt-2 h-[260px]">
        {val.error && !val.data ? (
          <p className="grid h-full place-items-center text-[0.9rem] text-[var(--sm-mut)]">Chưa tải được số liệu định giá.</p>
        ) : !val.data ? (
          <div aria-busy="true" className="h-full animate-pulse rounded-md bg-[var(--ab-skel)]" />
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={rows} margin={{ top: 8, right: 16, bottom: 0, left: 0 }}>
              <CartesianGrid vertical={false} stroke={GRID} strokeDasharray="4 4" />
              <XAxis dataKey="d" ticks={xTicks} interval={0} tickFormatter={(d: string) => d.slice(0, 4)} tick={TICK} tickLine={false} axisLine={{ stroke: GRID }} />
              <YAxis domain={[4, "auto"]} tick={TICK} tickLine={false} axisLine={false} width={44} tickFormatter={(v: number) => `${v}%`} allowDecimals={false} />
              <Tooltip
                formatter={(v, n) => [`${vn(Number(v), 2)}%`, n === "ep" ? "E/P VN-Index" : n === "ex" ? "E/P trừ Vingroup" : "Lãi suất huy động"]}
                labelFormatter={(d) => `Tuần đến ${dmy(String(d))}`}
                contentStyle={{ background: "var(--sm-panel)", border: "1px solid var(--sm-line)", borderRadius: 12, fontSize: 13 }}
              />
              <Line dataKey="rate" stroke={C_RATE} strokeWidth={2.5} dot={false} type="stepAfter" isAnimationActive={false} connectNulls={false} />
              <Line dataKey="ex" stroke={C_EXV} strokeWidth={1.75} strokeDasharray="6 4" dot={false} isAnimationActive={false} connectNulls />
              <Line dataKey="ep" stroke={C_EP} strokeWidth={2} dot={false} isAnimationActive={false} />
            </LineChart>
          </ResponsiveContainer>
        )}
      </div>
      <p className="mt-2 text-[0.75rem] leading-relaxed text-[var(--sm-mut)]">
        P/E trượt: VNDirect, theo ngày; trong phiên ước tính theo điểm VN-Index đang khớp. E/P trừ Vingroup tự tính từ vốn hóa và P/E của VIC, VHM, VRE, VPL (VNDirect), có từ 7/2019. Lãi suất: chưa có nguồn công khai cập nhật hằng ngày, dùng số theo tháng của SSI Research đến{" "}
        {rateLast ? `T${Number(rateLast.m.slice(5))}/${rateLast.m.slice(0, 4)}` : "—"}. Số liệu tham khảo, không phải khuyến nghị mua bán.
      </p>
    </section>
  );
}
