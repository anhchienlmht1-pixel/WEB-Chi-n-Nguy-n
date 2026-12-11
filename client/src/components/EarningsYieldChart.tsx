import { useEffect, useMemo, useState } from "react";
import { Area, CartesianGrid, ComposedChart, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import ChartDownload from "./ChartDownload";

// Bàn cân định giá: tỷ suất thu nhập E/P (1 / P/E dự phóng) của VN-Index so với lãi suất huy động 6–12 tháng NHTMCP.
// Số liệu: /data/ep-vs-rate.json — đọc lại theo tháng từ biểu đồ của SSI Research (Phác thảo Chiến lược Đầu tư 2027,
// 10/2026), Ascension Investment tổng hợp. Dựng lại theo giao diện web, giữ nguyên các chuỗi của biểu đồ gốc.
// Chỉ mô tả số liệu lịch sử, không phải khuyến nghị.

const CARD = "rounded-[18px] border border-[var(--sm-line)] bg-[var(--sm-chart)] shadow-[0_1px_2px_rgba(31,43,29,0.04),0_8px_24px_-12px_rgba(31,43,29,0.12)]";
const C_EP = "#1e3a5f";
const C_EXV = "#e07b2e";
const C_RATE = "#c0262d";
const F_NEG = "rgba(192,38,45,0.16)";
const F_NEG2 = "rgba(192,38,45,0.28)";
const F_POS = "rgba(56,120,190,0.22)";
const TICK = { fontSize: 12, fill: "var(--sm-egg2)" } as const;
const GRID = "var(--sm-chart-grid)";

interface Doc {
  source: string;
  note: string;
  rows: { m: string; ep: number; exv: number; rate: number }[];
}
interface Row {
  m: string;
  ep: number;
  exv: number;
  rate: number;
  /** vùng "tiền đắt": từ E/P lên tới lãi suất khi lãi suất cao hơn */
  band: [number, number];
  spread: number;
  sPos: number;
  sNeg: number;
}
interface LabelProps {
  x?: number | string;
  y?: number | string;
  value?: unknown;
  index?: number;
}

const vn = (n: number, d = 1) => n.toLocaleString("vi-VN", { minimumFractionDigits: d, maximumFractionDigits: d });
const mY = (m: string) => `T${Number(m.slice(5, 7))}/${m.slice(0, 4)}`;
const year = (m: string) => m.slice(0, 4);

function Tip({ active, payload }: { active?: boolean; payload?: { payload: Row }[] }) {
  if (!active || !payload?.length) return null;
  const r = payload[0].payload;
  const line = (c: string, n: string, v: string, dash = false) => (
    <div className="flex items-center justify-between gap-6">
      <span className="flex items-center gap-2 text-[var(--sm-egg2)]">
        <i className="inline-block h-[3px] w-3.5 rounded-full" style={dash ? { background: `repeating-linear-gradient(90deg, ${c} 0 3px, transparent 3px 5px)` } : { background: c }} />
        {n}
      </span>
      <b className="tabular-nums">{v}</b>
    </div>
  );
  return (
    <div className="min-w-[15rem] rounded-xl border border-[var(--sm-line)] bg-[var(--sm-panel)] px-4 py-3 text-[0.85rem] text-[var(--sm-egg)] shadow-[0_12px_30px_-12px_rgba(15,26,23,0.35)]">
      <p className="mb-2 font-semibold">{mY(r.m)}</p>
      <div className="space-y-1">
        {line(C_EP, "E/P VN-Index", `${vn(r.ep, 1)}%`)}
        {line(C_EXV, "E/P không gồm Vingroup", `${vn(r.exv, 1)}%`, true)}
        {line(C_RATE, "Lãi suất huy động", `${vn(r.rate, 1)}%`)}
        <div className="mt-1 flex justify-between gap-6 border-t border-[var(--sm-line)] pt-1">
          <span className="text-[var(--sm-egg2)]">Chênh lệch E/P − lãi suất</span>
          <b className={`tabular-nums ${r.spread >= 0 ? "up" : "down"}`}>
            {r.spread > 0 ? "+" : ""}
            {vn(r.spread, 1)}
          </b>
        </div>
      </div>
    </div>
  );
}

// nhãn giá trị ở cuối mỗi đường (giống biểu đồ gốc)
const endLabel = (color: string, text: string, last: number, pct = true) => (p: LabelProps) => {
  const x = Number(p.x),
    y = Number(p.y),
    v = Number(p.value);
  if (p.index !== last || !Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(v)) return <g />;
  return (
    <g>
      <circle cx={x} cy={y} r={5} fill={color} stroke="var(--sm-chart)" strokeWidth={2} />
      <text x={x + 10} y={y + 4} fill={color} fontSize={12.5} fontWeight={700}>
        {text}
        {pct ? `${vn(v, 1)}%` : `${v > 0 ? "+" : ""}${vn(v, 1)}`}
      </text>
    </g>
  );
};

export default function EarningsYieldChart() {
  const [doc, setDoc] = useState<Doc | null>(null);
  const [err, setErr] = useState(false);
  useEffect(() => {
    fetch("/data/ep-vs-rate.json")
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then(setDoc)
      .catch(() => setErr(true));
  }, []);

  const rows = useMemo<Row[]>(
    () =>
      (doc?.rows ?? []).map((r) => {
        const spread = r.ep - r.rate;
        return { ...r, band: [r.ep, Math.max(r.ep, r.rate)], spread, sPos: Math.max(0, spread), sNeg: Math.min(0, spread) };
      }),
    [doc]
  );
  const last = rows.length - 1;
  const L = rows[last];
  const yearTicks = rows.filter((r) => r.m.endsWith("-01")).map((r) => r.m);

  return (
    <section data-chart-card aria-label="Bàn cân định giá E/P so với lãi suất huy động" className={`${CARD} p-5 sm:p-6`}>
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
        <div className="min-w-0 max-w-3xl">
          <h3 className="text-[1.2rem] font-semibold text-[var(--sm-egg)]">Bàn cân định giá: tỷ suất thu nhập E/P so với lãi suất huy động (2018–2026)</h3>
          <p className="mt-1 text-[0.88rem] text-[var(--sm-egg2)]">Khi lãi suất huy động NHTMCP vượt 9%, chênh lệch giữa E/P của VN-Index và lãi suất thu hẹp rõ rệt dù P/E đã ở vùng thấp lịch sử.</p>
        </div>
        <div className="flex items-start gap-5">
          {L && (
            <dl className="grid grid-cols-2 gap-x-6 gap-y-1 text-[0.8rem] sm:grid-cols-4">
              <div>
                <dt className="text-[var(--sm-mut)]">E/P VN-Index</dt>
                <dd className="text-[1.15rem] font-semibold tabular-nums" style={{ color: C_EP }}>
                  {vn(L.ep, 1)}%
                </dd>
              </div>
              <div>
                <dt className="text-[var(--sm-mut)]">E/P trừ Vingroup</dt>
                <dd className="text-[1.15rem] font-semibold tabular-nums" style={{ color: C_EXV }}>
                  {vn(L.exv, 1)}%
                </dd>
              </div>
              <div>
                <dt className="text-[var(--sm-mut)]">Lãi suất</dt>
                <dd className="text-[1.15rem] font-semibold tabular-nums" style={{ color: C_RATE }}>
                  {vn(L.rate, 1)}%
                </dd>
              </div>
              <div>
                <dt className="text-[var(--sm-mut)]">Chênh lệch</dt>
                <dd className={`text-[1.15rem] font-semibold tabular-nums ${L.spread >= 0 ? "up" : "down"}`}>
                  {L.spread > 0 ? "+" : ""}
                  {vn(L.spread, 1)}
                </dd>
              </div>
            </dl>
          )}
          <ChartDownload name="ban-can-dinh-gia" />
        </div>
      </div>

      <div className="mt-4 flex flex-wrap gap-x-6 gap-y-1.5 text-[0.84rem] text-[var(--sm-egg2)]">
        <span className="flex items-center gap-2">
          <i className="inline-block h-[3px] w-5 rounded-full" style={{ background: C_EP }} />
          Tỷ suất thu nhập E/P VN-Index (1 / P/E dự phóng)
        </span>
        <span className="flex items-center gap-2">
          <i className="inline-block h-[3px] w-5" style={{ background: `repeating-linear-gradient(90deg, ${C_EXV} 0 5px, transparent 5px 8px)` }} />
          E/P VN-Index không gồm Vingroup
        </span>
        <span className="flex items-center gap-2">
          <i className="inline-block h-[3px] w-5 rounded-full" style={{ background: C_RATE }} />
          Lãi suất huy động 6–12 tháng NHTMCP
        </span>
        <span className="flex items-center gap-2">
          <i className="inline-block h-3 w-5 rounded-[3px]" style={{ background: F_NEG }} />
          Vùng "tiền đắt" (lãi suất &gt; E/P VN-Index)
        </span>
      </div>

      {err ? (
        <p className="grid h-[520px] place-items-center text-[0.9rem] text-[var(--sm-mut)]">Chưa tải được số liệu.</p>
      ) : !doc ? (
        <div aria-busy="true" className="mt-4 h-[520px] animate-pulse rounded-md bg-[var(--ab-skel)]" />
      ) : (
        <>
          <div className="mt-3 h-[380px]">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={rows} syncId="ban-can" margin={{ top: 12, right: 160, bottom: 0, left: 4 }}>
                <CartesianGrid vertical={false} stroke={GRID} strokeDasharray="4 4" />
                <XAxis dataKey="m" ticks={yearTicks} interval={0} tickFormatter={year} tick={TICK} tickLine={false} axisLine={{ stroke: GRID }} />
                <YAxis domain={[4, 12]} ticks={[4, 6, 8, 10, 12]} interval={0} tick={TICK} tickLine={false} axisLine={false} width={46} tickFormatter={(v: number) => `${v}%`} />
                <Tooltip content={<Tip />} cursor={{ stroke: "var(--sm-mut)", strokeDasharray: "3 3" }} />
                <Area dataKey="band" stroke="none" fill={F_NEG} isAnimationActive={false} activeDot={false} />
                <Line dataKey="exv" stroke={C_EXV} strokeWidth={2} strokeDasharray="7 4" dot={false} isAnimationActive={false} label={endLabel(C_EXV, "E/P trừ VIC: ", last)} />
                <Line dataKey="rate" stroke={C_RATE} strokeWidth={2.75} dot={false} isAnimationActive={false} label={endLabel(C_RATE, "Lãi suất: ", last)} />
                <Line dataKey="ep" stroke={C_EP} strokeWidth={2.5} dot={false} isAnimationActive={false} label={endLabel(C_EP, "E/P VN-Index: ", last)} />
              </ComposedChart>
            </ResponsiveContainer>
          </div>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
            <p className="text-[0.84rem] font-semibold text-[var(--sm-egg)]">Chênh lệch E/P − lãi suất (điểm %)</p>
            <div className="flex flex-wrap gap-x-5 gap-y-1 text-[0.8rem] text-[var(--sm-egg2)]">
              <span className="flex items-center gap-2">
                <i className="inline-block h-3 w-5 rounded-[3px]" style={{ background: F_POS }} />
                Biên an toàn dương (E/P &gt; lãi suất)
              </span>
              <span className="flex items-center gap-2">
                <i className="inline-block h-3 w-5 rounded-[3px]" style={{ background: F_NEG2 }} />
                Biên an toàn âm (lãi suất &gt; E/P)
              </span>
            </div>
          </div>
          <div className="mt-1 h-[170px]">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={rows} syncId="ban-can" margin={{ top: 8, right: 160, bottom: 0, left: 4 }}>
                <CartesianGrid vertical={false} stroke={GRID} strokeDasharray="4 4" />
                <XAxis dataKey="m" ticks={yearTicks} interval={0} tickFormatter={year} tick={TICK} tickLine={false} axisLine={{ stroke: GRID }} />
                <YAxis domain={[-3, 5]} ticks={[-2, 0, 2, 4]} interval={0} tick={TICK} tickLine={false} axisLine={false} width={46} />
                <ReferenceLine y={0} stroke="var(--sm-egg)" strokeOpacity={0.7} />
                <Tooltip content={<Tip />} cursor={{ stroke: "var(--sm-mut)", strokeDasharray: "3 3" }} />
                <Area dataKey="sPos" stroke="none" fill={F_POS} baseValue={0} isAnimationActive={false} activeDot={false} />
                <Area dataKey="sNeg" stroke="none" fill={F_NEG2} baseValue={0} isAnimationActive={false} activeDot={false} />
                <Line dataKey="spread" stroke={C_EP} strokeWidth={2} dot={false} isAnimationActive={false} label={endLabel(L && L.spread < 0 ? C_RATE : C_EP, "", last, false)} />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </>
      )}

      <p className="mt-3 text-[0.75rem] leading-relaxed text-[var(--sm-mut)]">
        Nguồn dữ liệu gốc: {doc?.source ?? "SSI Research"}. {doc?.note} Số liệu tham khảo, không phải khuyến nghị mua bán.
      </p>
    </section>
  );
}
