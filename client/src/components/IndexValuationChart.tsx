import { useMemo, useState } from "react";
import { CartesianGrid, Line, LineChart, ReferenceArea, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { fetchHistory, fetchIndexValuation } from "../api/client";
import { usePolling } from "../hooks/usePolling";

// Định giá VN-Index: điểm chỉ số, P/E, P/B theo ngày (Vietcap), vẽ thành 3 biểu đồ xếp chồng cùng
// trục thời gian — mỗi đại lượng một trục riêng, không chồng 2 trục y lên nhau. P/E và P/B có
// đường trung bình của kỳ và dải ±1 độ lệch chuẩn để thấy mức hiện tại đang ở đâu so với lịch sử.
// Chỉ mô tả số liệu lịch sử, không phải khuyến nghị mua bán.

const CARD = "rounded-[18px] border border-[var(--sm-line)] bg-[var(--sm-chart)] shadow-[0_1px_2px_rgba(31,43,29,0.04),0_8px_24px_-12px_rgba(31,43,29,0.12)]";
const TICK = { fontSize: 11, fill: "var(--sm-mut)" } as const;
const AX = { tickLine: false, axisLine: false, tick: TICK } as const;
const YW = 48;
const C_IDX = "var(--chart-2)";
const C_PE = "var(--chart-1)";
const C_PB = "#ea7a2e";

const RANGES = [
  { id: "1", label: "1N", years: 1 },
  { id: "3", label: "3N", years: 3 },
  { id: "5", label: "5N", years: 5 },
  { id: "10", label: "10N", years: 10 },
] as const;
type R = (typeof RANGES)[number]["id"];

const vn = (n: number, d = 1) => n.toLocaleString("vi-VN", { minimumFractionDigits: d, maximumFractionDigits: d });
const mY = (iso: string) => `${iso.slice(5, 7)}/${iso.slice(2, 4)}`;
const dmy = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;

const fetchValuation = () => fetchIndexValuation("VNINDEX");

function stats(vals: number[]) {
  if (vals.length === 0) return null;
  const mean = vals.reduce((a, v) => a + v, 0) / vals.length;
  const sd = Math.sqrt(vals.reduce((a, v) => a + (v - mean) ** 2, 0) / vals.length);
  const cur = vals[vals.length - 1];
  const pct = (vals.filter((v) => v <= cur).length / vals.length) * 100;
  return { mean, sd, cur, pct, min: Math.min(...vals), max: Math.max(...vals) };
}

function Seg({ value, onChange }: { value: R; onChange: (v: R) => void }) {
  return (
    <div className="flex rounded-lg bg-[color-mix(in_srgb,var(--sm-line)_35%,transparent)] p-0.5 text-[0.82rem]">
      {RANGES.map((x) => (
        <button
          key={x.id}
          type="button"
          aria-pressed={x.id === value}
          onClick={() => onChange(x.id)}
          className={`rounded-md px-3 py-1 ${x.id === value ? "bg-[var(--sm-panel)] font-semibold text-[var(--sm-egg)] shadow-[0_1px_2px_rgba(15,26,23,0.08)]" : "text-[var(--sm-mut)] hover:text-[var(--sm-egg)]"}`}
        >
          {x.label}
        </button>
      ))}
    </div>
  );
}

function Kpi({ label, color, s, d }: { label: string; color: string; s: ReturnType<typeof stats>; d: number }) {
  if (!s) return null;
  const z = s.sd > 0 ? (s.cur - s.mean) / s.sd : 0;
  return (
    <div className="min-w-[10rem]">
      <p className="flex items-center gap-1.5 text-[0.8rem] text-[var(--sm-egg2)]">
        <i className="w-3 border-t-2" style={{ borderColor: color }} />
        {label} hiện tại
      </p>
      <p className="text-[1.35rem] leading-tight font-semibold text-[var(--sm-egg)] tabular-nums">{vn(s.cur, d)}</p>
      <p className="text-[0.78rem] text-[var(--sm-mut)] tabular-nums">
        TB kỳ {vn(s.mean, d)} · {z >= 0 ? "+" : "−"}
        {vn(Math.abs(z), 1)} độ lệch chuẩn
      </p>
      <p className="text-[0.78rem] text-[var(--sm-mut)] tabular-nums">Cao hơn {vn(s.pct, 0)}% số phiên trong kỳ</p>
    </div>
  );
}

export default function IndexValuationChart() {
  const [range, setRange] = useState<R>("3");
  const val = usePolling(fetchValuation, [], 6 * 3600_000);
  const years = RANGES.find((r) => r.id === range)!.years;
  const idx = usePolling(() => fetchHistory("VNINDEX", years > 5 ? "MAX" : "5Y"), [years > 5], 3600_000);

  const rows = useMemo(() => {
    const from = new Date(Date.now() - years * 365.25 * 86400_000).toISOString().slice(0, 10);
    const im = new Map((idx.data?.points ?? []).map((p) => [new Date(Date.parse(p.time) + 7 * 3600_000).toISOString().slice(0, 10), p.close] as const));
    const all = (val.data ?? []).filter((p) => p.d >= from).map((p) => ({ d: p.d, pe: p.pe, pb: p.pb, idx: im.get(p.d) ?? null }));
    // 10 năm ~2.500 phiên: lấy 1 điểm mỗi tuần cho nhẹ (giữ phiên cuối)
    if (all.length > 1400) return all.filter((_, i) => i % 5 === 0 || i === all.length - 1);
    return all;
  }, [val.data, idx.data, years]);

  const pe = stats(rows.map((r) => r.pe).filter((v): v is number => v != null));
  const pb = stats(rows.map((r) => r.pb).filter((v): v is number => v != null));
  const last = rows[rows.length - 1];
  const ticks = rows.length ? Array.from({ length: 7 }, (_, i) => rows[Math.round((i / 6) * (rows.length - 1))].d) : [];
  const tip = (l: unknown) => dmy(String(l));
  const loading = val.loading && !val.data;

  const panel = (key: "idx" | "pe" | "pb", color: string, h: number, s: ReturnType<typeof stats>, d: number, showX: boolean) => (
    <div style={{ height: h }}>
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={rows} syncId="vnidx-val" margin={{ top: 6, right: 4, bottom: 0, left: 0 }}>
          <CartesianGrid vertical={false} stroke="var(--sm-line)" strokeDasharray="3 3" />
          <XAxis dataKey="d" ticks={ticks} tickFormatter={mY} hide={!showX} {...AX} />
          <YAxis orientation="right" width={YW} domain={["auto", "auto"]} tickCount={4} tickFormatter={(v) => vn(Number(v), key === "idx" ? 0 : d)} {...AX} />
          {s && key !== "idx" && <ReferenceArea y1={s.mean - s.sd} y2={s.mean + s.sd} fill={color} fillOpacity={0.07} stroke="none" ifOverflow="extendDomain" />}
          {s && key !== "idx" && <ReferenceLine y={s.mean} stroke={color} strokeDasharray="5 4" strokeOpacity={0.8} />}
          <Tooltip labelFormatter={tip} formatter={(v) => [vn(Number(v), key === "idx" ? 2 : d), key === "idx" ? "VN-Index" : key === "pe" ? "P/E" : "P/B"]} />
          <Line type="monotone" dataKey={key} stroke={color} strokeWidth={key === "idx" ? 1.8 : 1.6} dot={false} connectNulls isAnimationActive={false} />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );

  return (
    <section className={`${CARD} p-5`} aria-label="Định giá VN-Index">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="text-[1.2rem] text-[var(--sm-egg)]">Định giá VN-Index</h2>
          <p className="mt-0.5 text-[0.8rem] text-[var(--sm-mut)]">
            Điểm chỉ số, P/E và P/B toàn chỉ số theo ngày{last ? `, đến ${dmy(last.d)}` : ""}. Nét đứt là trung bình của kỳ, dải mờ là ±1 độ lệch chuẩn.
          </p>
        </div>
        <Seg value={range} onChange={setRange} />
      </div>

      {val.error && !val.data ? (
        <p className="grid h-[420px] place-items-center text-[0.9rem] text-[var(--sm-mut)]">Chưa tải được số liệu định giá</p>
      ) : loading ? (
        <div className="mt-4 h-[420px] animate-pulse rounded-xl bg-[var(--ab-skel)]" />
      ) : (
        <div className="mt-4 grid gap-6 lg:grid-cols-[minmax(0,1fr)_16rem]">
          <div>
            <p className="text-[0.8rem] font-semibold text-[var(--sm-egg2)]">VN-Index</p>
            {panel("idx", C_IDX, 160, null, 0, false)}
            <p className="mt-3 text-[0.8rem] font-semibold text-[var(--sm-egg2)]">P/E</p>
            {panel("pe", C_PE, 120, pe, 1, false)}
            <p className="mt-3 text-[0.8rem] font-semibold text-[var(--sm-egg2)]">P/B</p>
            {panel("pb", C_PB, 140, pb, 2, true)}
          </div>
          <div className="flex flex-row flex-wrap gap-6 lg:flex-col lg:border-l lg:border-[var(--sm-line)] lg:pl-6">
            {last?.idx != null && (
              <div className="min-w-[10rem]">
                <p className="flex items-center gap-1.5 text-[0.8rem] text-[var(--sm-egg2)]">
                  <i className="w-3 border-t-2" style={{ borderColor: C_IDX }} />
                  VN-Index
                </p>
                <p className="text-[1.35rem] leading-tight font-semibold text-[var(--sm-egg)] tabular-nums">{vn(last.idx, 2)}</p>
                <p className="text-[0.78rem] text-[var(--sm-mut)] tabular-nums">ngày {dmy(last.d)}</p>
              </div>
            )}
            <Kpi label="P/E" color={C_PE} s={pe} d={1} />
            <Kpi label="P/B" color={C_PB} s={pb} d={2} />
          </div>
        </div>
      )}
      <p className="mt-3 text-[0.75rem] text-[var(--sm-mut)]">Nguồn: Vietcap (P/E, P/B toàn chỉ số), KBS (điểm VN-Index). Chỉ mô tả số liệu lịch sử, không phải khuyến nghị mua bán.</p>
    </section>
  );
}
