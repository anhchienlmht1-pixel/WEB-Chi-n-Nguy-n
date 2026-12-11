import { useEffect, useMemo, useState } from "react";
import { Area, CartesianGrid, ComposedChart, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { fetchIndexValuation } from "../api/client";
import { usePolling } from "../hooks/usePolling";
import ChartDownload from "./ChartDownload";

// Tỷ suất thu nhập (E/P = 1 / P/E) của VN-Index so với lãi suất huy động.
//  - P/E: P/E trượt 4 quý của VN-Index theo ngày (VNDirect), lấy phiên cuối mỗi tháng.
//    Đây không phải P/E dự phóng như trong báo cáo phân tích.
//  - Lãi suất: /data/deposit-rates.json — trung bình kỳ hạn 6 và 12 tháng của các NHTMCP có trên SSI,
//    chỉ có từ 10/2025 (xuất bằng tay từ SSI, cập nhật khi chạy lại).
// Chỉ mô tả số liệu lịch sử, không phải khuyến nghị.

const CARD = "rounded-[18px] border border-[var(--sm-line)] bg-[var(--sm-chart)] shadow-[0_1px_2px_rgba(31,43,29,0.04),0_8px_24px_-12px_rgba(31,43,29,0.12)]";
const C_EP = "#1e3a5f";
const C_RATE = "#c0262d";
const C_POS = "rgba(56,120,190,0.22)";
const C_NEG = "rgba(192,38,45,0.18)";
const TICK = { fontSize: 12, fill: "var(--sm-egg2)" } as const;
const GRID = "var(--sm-chart-grid)";

interface Deposit {
  source: string;
  method: string;
  banks: string[];
  updated: string;
  months: { m: string; rate: number; n: number }[];
}
interface Row {
  m: string;
  ep: number | null;
  rate: number | null;
  /** dải tô giữa 2 đường: xanh khi E/P > lãi suất, đỏ khi ngược lại */
  pos: [number, number] | null;
  neg: [number, number] | null;
  spread: number | null;
  sPos: number | null;
  sNeg: number | null;
}

const RANGES = [
  { id: "1", label: "1N", months: 12 },
  { id: "3", label: "3N", months: 36 },
  { id: "all", label: "Từ 2018", months: 999 },
] as const;
type R = (typeof RANGES)[number]["id"];

const vn = (n: number, d = 1) => n.toLocaleString("vi-VN", { minimumFractionDigits: d, maximumFractionDigits: d });
const mY = (m: string) => `${m.slice(5, 7)}/${m.slice(2, 4)}`;
const fetchVal = () => fetchIndexValuation("VNINDEX");

function Tip({ active, payload, label }: { active?: boolean; payload?: { payload: Row }[]; label?: string }) {
  if (!active || !payload?.length) return null;
  const r = payload[0].payload;
  return (
    <div className="rounded-md border border-[rgba(16,185,129,0.45)] bg-[var(--sm-pop)] px-3 py-2 text-[0.82rem] shadow-lg tabular-nums">
      <div className="font-semibold text-[var(--sm-egg)]">Tháng {label}</div>
      <div className="mt-0.5 flex justify-between gap-5">
        <span className="text-[var(--sm-mut)]">E/P VN-Index</span>
        <b style={{ color: C_EP }}>{r.ep != null ? `${vn(r.ep, 2)}%` : "—"}</b>
      </div>
      <div className="flex justify-between gap-5">
        <span className="text-[var(--sm-mut)]">Lãi suất huy động</span>
        <b style={{ color: C_RATE }}>{r.rate != null ? `${vn(r.rate, 2)}%` : "chưa có số"}</b>
      </div>
      {r.spread != null && (
        <div className="flex justify-between gap-5">
          <span className="text-[var(--sm-mut)]">Chênh lệch</span>
          <b className={r.spread >= 0 ? "up" : "down"}>
            {r.spread > 0 ? "+" : ""}
            {vn(r.spread, 2)} điểm %
          </b>
        </div>
      )}
    </div>
  );
}

export default function EarningsYieldChart() {
  const val = usePolling(fetchVal, [], 6 * 3600_000);
  const [dep, setDep] = useState<Deposit | null>(null);
  const [range, setRange] = useState<R>("all");
  useEffect(() => {
    fetch("/data/deposit-rates.json")
      .then((r) => (r.ok ? r.json() : null))
      .then(setDep)
      .catch(() => setDep(null));
  }, []);

  const rows = useMemo<Row[]>(() => {
    const pts = val.data ?? [];
    // phiên cuối mỗi tháng
    const byM = new Map<string, number>();
    for (const p of pts) if (p.pe != null && p.pe > 0 && p.d >= "2018-01-01") byM.set(p.d.slice(0, 7), p.pe);
    const rate = new Map((dep?.months ?? []).map((x) => [x.m, x.rate]));
    const all = [...byM.entries()].map(([m, pe]): Row => {
      const ep = 100 / pe;
      const r = rate.get(m) ?? null;
      const spread = r != null ? ep - r : null;
      return {
        m,
        ep,
        rate: r,
        pos: r != null ? [r, Math.max(r, ep)] : null,
        neg: r != null ? [ep, Math.max(r, ep)] : null,
        spread,
        sPos: spread != null ? Math.max(0, spread) : null,
        sNeg: spread != null ? Math.min(0, spread) : null,
      };
    });
    const n = RANGES.find((x) => x.id === range)!.months;
    return all.slice(-n);
  }, [val.data, dep, range]);

  const last = rows[rows.length - 1];
  const lastRate = [...rows].reverse().find((r) => r.rate != null);
  const xTicks = useMemo(() => {
    const step = rows.length > 60 ? 12 : rows.length > 24 ? 6 : 2;
    return rows.filter((_, i) => (rows.length - 1 - i) % step === 0).map((r) => r.m);
  }, [rows]);
  const yMax = Math.ceil(Math.max(8, ...rows.map((r) => Math.max(r.ep ?? 0, r.rate ?? 0))) + 1);
  const yMin = Math.max(0, Math.floor(Math.min(...rows.map((r) => Math.min(r.ep ?? 99, r.rate ?? 99))) - 1));
  const sAbs = Math.max(1, ...rows.map((r) => Math.abs(r.spread ?? 0)));
  const sLim = Math.ceil(sAbs);

  return (
    <section data-chart-card aria-label="E/P VN-Index so với lãi suất huy động" className={`${CARD} p-5 sm:p-6`}>
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
        <div className="min-w-0 max-w-3xl">
          <h3 className="text-[1.15rem] font-semibold text-[var(--sm-egg)]">Tỷ suất thu nhập E/P của VN-Index so với lãi suất huy động</h3>
          <p className="mt-1 text-[0.86rem] text-[var(--sm-mut)]">
            E/P = 1 / P/E, so với lãi suất tiết kiệm kỳ hạn 6–12 tháng. Vùng đỏ là lúc lãi suất cao hơn E/P, vùng xanh là lúc E/P cao hơn lãi suất.
          </p>
        </div>
        <div className="flex items-start gap-5">
          <dl className="grid grid-cols-3 gap-x-6 text-[0.82rem]">
            <div>
              <dt className="text-[var(--sm-mut)]">E/P VN-Index</dt>
              <dd className="text-[1.2rem] font-semibold tabular-nums" style={{ color: C_EP }}>
                {last?.ep != null ? `${vn(last.ep, 2)}%` : "—"}
              </dd>
            </div>
            <div>
              <dt className="text-[var(--sm-mut)]">Lãi suất huy động</dt>
              <dd className="text-[1.2rem] font-semibold tabular-nums" style={{ color: C_RATE }}>
                {lastRate?.rate != null ? `${vn(lastRate.rate, 2)}%` : "—"}
              </dd>
            </div>
            <div>
              <dt className="text-[var(--sm-mut)]">Chênh lệch</dt>
              <dd className={`text-[1.2rem] font-semibold tabular-nums ${(lastRate?.spread ?? 0) >= 0 ? "up" : "down"}`}>
                {lastRate?.spread != null ? `${lastRate.spread > 0 ? "+" : ""}${vn(lastRate.spread, 2)}` : "—"}
              </dd>
            </div>
          </dl>
          <ChartDownload name="ep-vs-lai-suat" />
        </div>
      </div>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-[0.82rem] text-[var(--sm-egg2)]">
          <span className="flex items-center gap-1.5">
            <i className="inline-block h-[3px] w-4 rounded-full" style={{ background: C_EP }} />
            E/P VN-Index (1 / P/E trượt 4 quý)
          </span>
          <span className="flex items-center gap-1.5">
            <i className="inline-block h-[3px] w-4 rounded-full" style={{ background: C_RATE }} />
            Lãi suất huy động 6–12 tháng NHTMCP
          </span>
          <span className="flex items-center gap-1.5">
            <i className="inline-block size-3 rounded-[3px]" style={{ background: C_NEG }} />
            Lãi suất &gt; E/P
          </span>
          <span className="flex items-center gap-1.5">
            <i className="inline-block size-3 rounded-[3px]" style={{ background: C_POS }} />
            E/P &gt; lãi suất
          </span>
        </div>
        <div role="group" aria-label="Khoảng thời gian" className="inline-flex rounded-full bg-[rgba(127,120,90,0.12)] p-0.5 text-[0.8rem]">
          {RANGES.map((x) => (
            <button
              key={x.id}
              type="button"
              aria-pressed={range === x.id}
              onClick={() => setRange(x.id)}
              className={`rounded-full px-3 py-1 font-semibold !shadow-none ${range === x.id ? "bg-[var(--sm-pop)] text-[var(--sm-egg)]" : "text-[var(--sm-mut)] hover:text-[var(--sm-egg)]"}`}
            >
              {x.label}
            </button>
          ))}
        </div>
      </div>

      {val.error && !val.data ? (
        <p className="grid h-[420px] place-items-center text-[0.9rem] text-[var(--sm-mut)]">Chưa tải được P/E VN-Index, thử lại sau.</p>
      ) : !val.data ? (
        <div aria-busy="true" className="mt-4 h-[420px] animate-pulse rounded-md bg-[var(--ab-skel)]" />
      ) : (
        <>
          <div className="mt-3 h-[300px]">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={rows} syncId="ep-rate" margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
                <CartesianGrid vertical={false} stroke={GRID} />
                <XAxis dataKey="m" ticks={xTicks} interval={0} tickFormatter={mY} tick={TICK} tickLine={false} axisLine={{ stroke: GRID }} />
                <YAxis domain={[yMin, yMax]} tick={TICK} tickLine={false} axisLine={false} width={44} tickFormatter={(v: number) => `${v}%`} allowDecimals={false} />
                <Tooltip content={<Tip />} cursor={{ stroke: "rgba(16,185,129,0.4)" }} />
                <Area dataKey="neg" stroke="none" fill={C_NEG} isAnimationActive={false} connectNulls={false} activeDot={false} />
                <Area dataKey="pos" stroke="none" fill={C_POS} isAnimationActive={false} connectNulls={false} activeDot={false} />
                <Line dataKey="ep" stroke={C_EP} strokeWidth={2.25} dot={false} type="monotone" isAnimationActive={false} />
                <Line dataKey="rate" stroke={C_RATE} strokeWidth={2.5} dot={false} type="monotone" isAnimationActive={false} connectNulls={false} />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
          <div className="mt-1 flex items-center justify-between text-[0.78rem] text-[var(--sm-mut)]">
            <span>Chênh lệch E/P − lãi suất (điểm %)</span>
          </div>
          <div className="h-[120px]">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={rows} syncId="ep-rate" margin={{ top: 6, right: 12, bottom: 0, left: 0 }}>
                <CartesianGrid vertical={false} stroke={GRID} />
                <XAxis dataKey="m" ticks={xTicks} interval={0} tickFormatter={mY} tick={TICK} tickLine={false} axisLine={{ stroke: GRID }} />
                <YAxis domain={[-sLim, sLim]} ticks={[-sLim, 0, sLim]} interval={0} tick={TICK} tickLine={false} axisLine={false} width={44} />
                <ReferenceLine y={0} stroke="var(--sm-egg2)" strokeOpacity={0.6} />
                <Tooltip content={<Tip />} cursor={{ stroke: "rgba(16,185,129,0.4)" }} />
                <Area dataKey="sPos" stroke="none" fill="rgba(56,120,190,0.35)" baseValue={0} isAnimationActive={false} activeDot={false} />
                <Area dataKey="sNeg" stroke="none" fill="rgba(192,38,45,0.3)" baseValue={0} isAnimationActive={false} activeDot={false} />
                <Line dataKey="spread" stroke={C_EP} strokeWidth={1.75} dot={false} type="monotone" isAnimationActive={false} />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </>
      )}

      <p className="mt-3 text-[0.75rem] leading-relaxed text-[var(--sm-mut)]">
        P/E: P/E trượt 4 quý của VN-Index theo ngày (VNDirect), lấy phiên cuối tháng, không phải P/E dự phóng. Lãi suất: {dep ? `trung bình kỳ hạn 6 và 12 tháng niêm yết của ${dep.banks.join(", ")} trên SSI, có từ ${mY(dep.months[0]?.m ?? "")}, cập nhật ${dep.updated.split("-").reverse().join("/")}` : "chưa tải được"}
        . Lãi suất niêm yết có thể thấp hơn mức thực trả. Số liệu tham khảo, không phải khuyến nghị.
      </p>
    </section>
  );
}
