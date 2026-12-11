import { useEffect, useMemo, useState } from "react";
import { Area, CartesianGrid, ComposedChart, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { fetchIndexValuation } from "../api/client";
import { usePolling } from "../hooks/usePolling";
import ChartDownload from "./ChartDownload";

// Bàn cân định giá: tỷ suất thu nhập E/P của VN-Index so với lãi suất huy động 6–12 tháng NHTMCP.
// Hai chế độ, cùng một kiểu biểu đồ:
//  - "Cuối phiên" (mặc định): E/P = 1 / P/E trượt 4 quý của VN-Index (VNDirect, theo phiên, tự cập nhật sau 15:40);
//    E/P bỏ Vingroup tự tính từ vốn hóa và P/E của VIC, VHM, VRE, VPL (server/src/providers/indexValuation.ts, có từ 7/2019).
//  - "P/E dự phóng (SSI)": số đọc lại theo tháng từ biểu đồ của SSI Research (Phác thảo Chiến lược Đầu tư 2027, 10/2026).
// Lãi suất huy động: chuỗi theo tháng của SSI Research trong /data/ep-vs-rate.json — không có nguồn cập nhật tự động.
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

type Mode = "close" | "ssi";
interface Doc {
  source: string;
  note: string;
  rows: { m: string; ep: number; exv: number; rate: number }[];
}
interface Row {
  d: string;
  ep: number | null;
  exv: number | null;
  rate: number | null;
  /** vùng "tiền đắt": từ E/P lên tới lãi suất khi lãi suất cao hơn */
  band: [number, number] | null;
  spread: number | null;
  sPos: number | null;
  sNeg: number | null;
}
interface LabelProps {
  x?: number | string;
  y?: number | string;
  value?: unknown;
  index?: number;
}

const vn = (n: number, d = 1) => n.toLocaleString("vi-VN", { minimumFractionDigits: d, maximumFractionDigits: d });
const dmy = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
const mY = (m: string) => `T${Number(m.slice(5, 7))}/${m.slice(0, 4)}`;
const label = (d: string) => (d.length > 7 ? dmy(d) : mY(d));
const year = (d: string) => d.slice(0, 4);
const fetchVal = () => fetchIndexValuation("VNINDEX");

function mkRow(d: string, ep: number | null, exv: number | null, rate: number | null): Row {
  const spread = ep != null && rate != null ? ep - rate : null;
  return {
    d,
    ep,
    exv,
    rate,
    band: ep != null && rate != null ? [ep, Math.max(ep, rate)] : null,
    spread,
    sPos: spread != null ? Math.max(0, spread) : null,
    sNeg: spread != null ? Math.min(0, spread) : null,
  };
}

function Tip({ active, payload, mode }: { active?: boolean; payload?: { payload: Row }[]; mode: Mode }) {
  if (!active || !payload?.length) return null;
  const r = payload[0].payload;
  const line = (c: string, n: string, v: number | null, dash = false) => (
    <div className="flex items-center justify-between gap-6">
      <span className="flex items-center gap-2 text-[var(--sm-egg2)]">
        <i className="inline-block h-[3px] w-3.5 rounded-full" style={dash ? { background: `repeating-linear-gradient(90deg, ${c} 0 3px, transparent 3px 5px)` } : { background: c }} />
        {n}
      </span>
      <b className="tabular-nums">{v != null ? `${vn(v, mode === "close" ? 2 : 1)}%` : "—"}</b>
    </div>
  );
  return (
    <div className="min-w-[15rem] rounded-xl border border-[var(--sm-line)] bg-[var(--sm-panel)] px-4 py-3 text-[0.85rem] text-[var(--sm-egg)] shadow-[0_12px_30px_-12px_rgba(15,26,23,0.35)]">
      <p className="mb-2 font-semibold">{label(r.d)}</p>
      <div className="space-y-1">
        {line(C_EP, "E/P VN-Index", r.ep)}
        {line(C_EXV, "E/P không gồm Vingroup", r.exv, mode !== "close")}
        {line(C_RATE, "Lãi suất huy động", r.rate)}
        {r.spread != null && (
          <div className="mt-1 flex justify-between gap-6 border-t border-[var(--sm-line)] pt-1">
            <span className="text-[var(--sm-egg2)]">Chênh lệch E/P − lãi suất</span>
            <b className={`tabular-nums ${r.spread >= 0 ? "up" : "down"}`}>
              {r.spread > 0 ? "+" : ""}
              {vn(r.spread, mode === "close" ? 2 : 1)}
            </b>
          </div>
        )}
      </div>
    </div>
  );
}

// nhãn giá trị ở điểm cuối của mỗi đường (giống biểu đồ gốc)
const endLabel = (color: string, text: string, at: number, pct = true, left = false) => (p: LabelProps) => {
  const x = Number(p.x),
    y = Number(p.y),
    v = Number(p.value);
  if (p.index !== at || !Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(v)) return <g />;
  return (
    <g>
      <circle cx={x} cy={y} r={5} fill={color} stroke="var(--sm-chart)" strokeWidth={2} />
      <text x={left ? x - 8 : x + 10} y={left ? y - 10 : y + 4} textAnchor={left ? "end" : "start"} fill={color} fontSize={12.5} fontWeight={700} paintOrder="stroke" stroke="var(--sm-chart)" strokeWidth={3}>
        {text}
        {pct ? `${vn(v, 1)}%` : `${v > 0 ? "+" : ""}${vn(v, 1)}`}
      </text>
    </g>
  );
};
const lastIdx = (rows: Row[], k: keyof Row) => {
  for (let i = rows.length - 1; i >= 0; i--) if (rows[i][k] != null) return i;
  return -1;
};

export default function EarningsYieldChart() {
  const [doc, setDoc] = useState<Doc | null>(null);
  const [err, setErr] = useState(false);
  const [mode, setMode] = useState<Mode>("close");
  const val = usePolling(fetchVal, [], 6 * 3600_000);
  useEffect(() => {
    fetch("/data/ep-vs-rate.json")
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then(setDoc)
      .catch(() => setErr(true));
  }, []);

  const rows = useMemo<Row[]>(() => {
    if (mode === "ssi") return (doc?.rows ?? []).map((r) => mkRow(r.m, r.ep, r.exv, r.rate));
    // cuối phiên: mỗi phiên một điểm; lãi suất theo tháng của phiên đó
    const rate = new Map((doc?.rows ?? []).map((r) => [r.m, r.rate]));
    // mỗi phiên một điểm, đường gấp khúc theo ngày như biểu đồ Định giá VN-Index
    return (val.data ?? [])
      .filter((p) => p.d >= "2018-01-01" && p.pe != null && p.pe > 0)
      .map((p) => mkRow(p.d, 100 / p.pe!, p.peExVin && p.peExVin > 0 ? 100 / p.peExVin : null, rate.get(p.d.slice(0, 7)) ?? null));
  }, [mode, doc, val.data]);

  const iEp = lastIdx(rows, "ep"),
    iEx = lastIdx(rows, "exv"),
    iRate = lastIdx(rows, "rate"),
    iSp = lastIdx(rows, "spread");
  const L = rows[iEp];
  const yearTicks = rows.filter((r, i) => (i === 0 ? r.d.slice(5, 7) === "01" : year(r.d) !== year(rows[i - 1].d))).map((r) => r.d);
  const loading = !doc || (mode === "close" && !val.data);
  const spLast = iSp >= 0 ? rows[iSp].spread : null;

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
                  {L.ep != null ? `${vn(L.ep, 1)}%` : "—"}
                </dd>
              </div>
              <div>
                <dt className="text-[var(--sm-mut)]">E/P trừ Vingroup</dt>
                <dd className="text-[1.15rem] font-semibold tabular-nums" style={{ color: C_EXV }}>
                  {iEx >= 0 ? `${vn(rows[iEx].exv!, 1)}%` : "—"}
                </dd>
              </div>
              <div>
                <dt className="text-[var(--sm-mut)]">Lãi suất</dt>
                <dd className="text-[1.15rem] font-semibold tabular-nums" style={{ color: C_RATE }}>
                  {iRate >= 0 ? `${vn(rows[iRate].rate!, 1)}%` : "—"}
                </dd>
              </div>
              <div>
                <dt className="text-[var(--sm-mut)]">Chênh lệch</dt>
                <dd className={`text-[1.15rem] font-semibold tabular-nums ${(spLast ?? 0) >= 0 ? "up" : "down"}`}>
                  {spLast != null ? `${spLast > 0 ? "+" : ""}${vn(spLast, 1)}` : "—"}
                </dd>
              </div>
            </dl>
          )}
          <ChartDownload name="ban-can-dinh-gia" />
        </div>
      </div>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-x-6 gap-y-1.5 text-[0.84rem] text-[var(--sm-egg2)]">
          <span className="flex items-center gap-2">
            <i className="inline-block h-[3px] w-5 rounded-full" style={{ background: C_EP }} />
            Tỷ suất thu nhập E/P VN-Index (1 / P/E {mode === "close" ? "trượt 4 quý" : "dự phóng"})
          </span>
          <span className="flex items-center gap-2">
            <i className="inline-block h-[3px] w-5 rounded-full" style={{ background: mode === "close" ? C_EXV : `repeating-linear-gradient(90deg, ${C_EXV} 0 5px, transparent 5px 8px)` }} />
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
        <div role="group" aria-label="Nguồn P/E" className="inline-flex rounded-full bg-[rgba(127,120,90,0.12)] p-0.5 text-[0.8rem]">
          {(
            [
              ["close", "Cuối phiên (P/E trượt)"],
              ["ssi", "P/E dự phóng (SSI)"],
            ] as const
          ).map(([v, t]) => (
            <button
              key={v}
              type="button"
              aria-pressed={mode === v}
              onClick={() => setMode(v)}
              className={`rounded-full px-3 py-1 font-semibold !shadow-none ${mode === v ? "bg-[var(--sm-pop)] text-[var(--sm-egg)]" : "text-[var(--sm-mut)] hover:text-[var(--sm-egg)]"}`}
            >
              {t}
            </button>
          ))}
        </div>
      </div>

      {err ? (
        <p className="grid h-[520px] place-items-center text-[0.9rem] text-[var(--sm-mut)]">Chưa tải được số liệu.</p>
      ) : loading ? (
        <div aria-busy="true" className="mt-4 h-[520px] animate-pulse rounded-md bg-[var(--ab-skel)]" />
      ) : (
        <>
          <div className="mt-3 h-[380px]">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={rows} syncId="ban-can" margin={{ top: 12, right: 160, bottom: 0, left: 4 }}>
                <CartesianGrid vertical={false} stroke={GRID} strokeDasharray="4 4" />
                <XAxis dataKey="d" ticks={yearTicks} interval={0} tickFormatter={year} tick={TICK} tickLine={false} axisLine={{ stroke: GRID }} />
                <YAxis domain={[4, 12]} ticks={[4, 6, 8, 10, 12]} interval={0} tick={TICK} tickLine={false} axisLine={false} width={46} tickFormatter={(v: number) => `${v}%`} allowDataOverflow />
                <Tooltip content={<Tip mode={mode} />} cursor={{ stroke: "var(--sm-mut)", strokeDasharray: "3 3" }} />
                <Area dataKey="band" stroke="none" fill={F_NEG} isAnimationActive={false} activeDot={false} connectNulls={false} />
                <Line type="linear" dataKey="exv" stroke={C_EXV} strokeWidth={2} strokeDasharray={mode === "close" ? undefined : "7 4"} dot={false} activeDot={{ r: 5, strokeWidth: 3, stroke: "rgba(224,123,46,.25)" }} isAnimationActive={false} connectNulls={false} label={endLabel(C_EXV, "E/P trừ VIC: ", iEx)} />
                <Line dataKey="rate" stroke={C_RATE} strokeWidth={2} dot={false} activeDot={{ r: 5, strokeWidth: 3, stroke: "rgba(192,38,45,.25)" }} type={mode === "close" ? "stepAfter" : "linear"} isAnimationActive={false} connectNulls={false} label={endLabel(C_RATE, `Lãi suất ${rows[iRate]?.d ? mY(rows[iRate].d.slice(0, 7)) : ""}: `, iRate, true, iRate < iEp - 2)} />
                <Line type="linear" dataKey="ep" stroke={C_EP} strokeWidth={2} dot={false} activeDot={{ r: 5, strokeWidth: 3, stroke: "rgba(30,58,95,.25)" }} isAnimationActive={false} label={endLabel(C_EP, "E/P VN-Index: ", iEp)} />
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
                <XAxis dataKey="d" ticks={yearTicks} interval={0} tickFormatter={year} tick={TICK} tickLine={false} axisLine={{ stroke: GRID }} />
                <YAxis domain={[-4, 6]} ticks={[-4, -2, 0, 2, 4, 6]} interval={0} tick={TICK} tickLine={false} axisLine={false} width={46} allowDataOverflow />
                <ReferenceLine y={0} stroke="var(--sm-egg)" strokeOpacity={0.7} />
                <Tooltip content={<Tip mode={mode} />} cursor={{ stroke: "var(--sm-mut)", strokeDasharray: "3 3" }} />
                <Area dataKey="sPos" stroke="none" fill={F_POS} baseValue={0} isAnimationActive={false} activeDot={false} connectNulls={false} />
                <Area dataKey="sNeg" stroke="none" fill={F_NEG2} baseValue={0} isAnimationActive={false} activeDot={false} connectNulls={false} />
                <Line type="linear" dataKey="spread" stroke={C_EP} strokeWidth={2} dot={false} activeDot={{ r: 5, strokeWidth: 3, stroke: "rgba(30,58,95,.25)" }} isAnimationActive={false} connectNulls={false} label={endLabel((spLast ?? 0) < 0 ? C_RATE : C_EP, "", iSp, false, iSp < iEp - 2)} />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </>
      )}

      <p className="mt-3 text-[0.75rem] leading-relaxed text-[var(--sm-mut)]">
        {mode === "close"
          ? `E/P: 1 / P/E trượt 4 quý của VN-Index theo từng phiên (VNDirect), tự cập nhật sau 15:40${L ? `, mới nhất phiên ${dmy(L.d)}` : ""}. E/P không gồm Vingroup tự tính từ vốn hóa và P/E của VIC, VHM, VRE, VPL (VNDirect), có từ 7/2019. `
          : `E/P: 1 / P/E dự phóng, số đọc lại theo tháng từ biểu đồ gốc, sai số khoảng ±0,1 điểm %. `}
        Lãi suất huy động: chuỗi theo tháng của {doc?.source ?? "SSI Research"}
        {doc?.rows.length ? `, đến ${mY(doc.rows[doc.rows.length - 1].m)}` : ""}; chưa có nguồn công khai cập nhật tự động. Số liệu tham khảo, không phải khuyến nghị mua bán.
      </p>
    </section>
  );
}
