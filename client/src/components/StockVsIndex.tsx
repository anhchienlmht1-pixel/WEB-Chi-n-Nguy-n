import { useMemo, useState, type ReactNode } from "react";
import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { ArrowDownRight, ArrowUpRight, Layers, LineChart as LineIcon, Repeat, Sparkles } from "lucide-react";
import { fetchFlows, fetchHistory, type FlowDay } from "../api/client";
import { usePolling } from "../hooks/usePolling";
import type { HistoryRange } from "../types";

// Tab "Dòng tiền": diễn biến giá của mã, hoặc so với VN-Index (% thay đổi từ đầu kỳ, cùng một trục),
// kèm "Điểm nhấn giao dịch" ghép tự động từ số liệu (hiệu suất so với VN-Index, chuỗi mua/bán của
// khối ngoại, khoảng cách tới đỉnh/đáy trong kỳ). Chỉ mô tả diễn biến đã qua, không dự báo.

const CARD = "rounded-[18px] border border-[var(--sm-line)] bg-[var(--sm-chart)] shadow-[0_1px_2px_rgba(31,43,29,0.04),0_8px_24px_-12px_rgba(31,43,29,0.12)]";
const UP = "var(--heat-up)";
const DN = "var(--heat-down)";
const TICK = { fontSize: 11, fill: "var(--sm-mut)" } as const;

const RANGES: { id: HistoryRange; label: string; long: string }[] = [
  { id: "1M", label: "1T", long: "1 tháng" },
  { id: "3M", label: "3T", long: "3 tháng" },
  { id: "6M", label: "6T", long: "6 tháng" },
  { id: "1Y", label: "1N", long: "1 năm" },
];

const vn = (n: number, d = 1) => n.toLocaleString("vi-VN", { minimumFractionDigits: d, maximumFractionDigits: d });
const sp = (n: number, d = 1) => `${n > 0 ? "+" : n < 0 ? "−" : ""}${vn(Math.abs(n), d)}%`;
const col = (n: number) => (n > 0 ? UP : n < 0 ? DN : undefined);
const dm = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
const dmy = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
const day = (t: string) => t.slice(0, 10);

function Seg<T extends string>({ items, value, onChange }: { items: { id: T; label: string }[]; value: T; onChange: (v: T) => void }) {
  return (
    <div className="flex rounded-lg bg-[color-mix(in_srgb,var(--sm-line)_35%,transparent)] p-0.5 text-[0.82rem]">
      {items.map((x) => (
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

export default function StockVsIndex({ symbol }: { symbol: string }) {
  const [range, setRange] = useState<HistoryRange>("3M");
  const [mode, setMode] = useState<"price" | "rel">("rel");
  const sh = usePolling(() => fetchHistory(symbol, range), [symbol, range], 10 * 60_000);
  const ix = usePolling(() => fetchHistory("VNINDEX", range), [range], 10 * 60_000);
  const flows = usePolling(() => fetchFlows(symbol).catch(() => ({ symbol, foreign: [] as FlowDay[], prop: [] as FlowDay[] })), [symbol], 60 * 60_000);
  const rl = RANGES.find((r) => r.id === range)!;

  const rows = useMemo(() => {
    // gộp về 1 điểm mỗi ngày (nến ngày); giá cổ phiếu có nguồn tính nghìn đồng → quy về đồng
    const byDay = (pts: { time: string; close: number; high: number; low: number }[]) => {
      const m = new Map<string, { close: number; high: number; low: number }>();
      for (const p of pts) if (p.close > 0) m.set(day(p.time), { close: p.close, high: p.high || p.close, low: p.low || p.close });
      return m;
    };
    const s = byDay(sh.data?.points ?? []);
    const i = byDay(ix.data?.points ?? []);
    const dates = [...s.keys()].sort();
    if (dates.length < 2) return [];
    const k = s.get(dates[dates.length - 1])!.close < 1000 ? 1000 : 1;
    const s0 = s.get(dates[0])!.close;
    const i0d = dates.find((d) => i.has(d));
    const i0 = i0d ? i.get(i0d)!.close : null;
    return dates.map((d) => {
      const p = s.get(d)!;
      const q = i.get(d);
      return {
        date: d,
        close: p.close * k,
        high: p.high * k,
        low: p.low * k,
        sRel: (p.close / s0 - 1) * 100,
        iRel: q && i0 ? (q.close / i0 - 1) * 100 : null,
      };
    });
  }, [sh.data, ix.data]);

  const last = rows[rows.length - 1];
  const sChg = last?.sRel ?? 0;
  const iLast = [...rows].reverse().find((r) => r.iRel != null)?.iRel ?? null;
  const hi = rows.reduce((a, r) => (r.close > (a?.close ?? -1) ? r : a), rows[0]);
  const lo = rows.reduce((a, r) => (r.close < (a?.close ?? Infinity) ? r : a), rows[0]);

  // chuỗi mua/bán ròng liên tiếp của khối ngoại
  const f = flows.data?.foreign ?? [];
  let streak = 0,
    streakSum = 0;
  const sg = Math.sign(f[f.length - 1]?.net ?? 0);
  for (let j = f.length - 1; j >= 0 && sg !== 0 && Math.sign(f[j].net) === sg; j--) (streak++, (streakSum += f[j].net));

  const hl: { icon: ReactNode; tone: string; text: ReactNode }[] = [];
  if (last && iLast != null) {
    const diff = sChg - iLast;
    hl.push({
      icon: diff >= 0 ? <ArrowUpRight size={16} /> : <ArrowDownRight size={16} />,
      tone: diff >= 0 ? UP : DN,
      text: (
        <>
          {rl.long} qua {symbol} <b style={{ color: col(sChg) }}>{sp(sChg)}</b>, {diff >= 0 ? "tốt hơn" : "kém hơn"} VN-Index (<b style={{ color: col(iLast) }}>{sp(iLast)}</b>){" "}
          <b className="text-[var(--sm-egg)]">{vn(Math.abs(diff))} điểm %</b>.
        </>
      ),
    });
  }
  if (streak > 0)
    hl.push({
      icon: <Repeat size={16} />,
      tone: sg > 0 ? UP : DN,
      text: (
        <>
          Khối ngoại <b className="text-[var(--sm-egg)]">{sg > 0 ? "mua" : "bán"} ròng {streak} phiên liên tiếp</b>, tổng{" "}
          <b style={{ color: col(streakSum) }}>
            {streakSum > 0 ? "+" : "−"}
            {vn(Math.abs(streakSum) / 1e9, Math.abs(streakSum) < 1e10 ? 1 : 0)} tỷ
          </b>{" "}
          (đến phiên {dmy(f[f.length - 1].date)}).
        </>
      ),
    });
  if (last && hi && lo)
    hl.push({
      icon: <Layers size={16} />,
      tone: "var(--chart-2)",
      text: (
        <>
          Giá cách đỉnh {rl.long} <b className="text-[var(--sm-egg)]">{vn((1 - last.close / hi.close) * 100)}%</b> ({vn(hi.close / 1000, 2)} ngày {dm(hi.date)}), cách đáy{" "}
          <b className="text-[var(--sm-egg)]">{vn((last.close / lo.close - 1) * 100)}%</b> ({vn(lo.close / 1000, 2)} ngày {dm(lo.date)}).
        </>
      ),
    });

  const loading = (sh.loading && !sh.data) || (ix.loading && !ix.data);
  const ticks = rows.length ? [0, 0.2, 0.4, 0.6, 0.8, 1].map((t) => rows[Math.min(rows.length - 1, Math.round(t * (rows.length - 1)))].date) : [];

  return (
    <div className="mb-6 grid items-start gap-4 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
      <section className={`${CARD} p-5`} aria-label={`${symbol} so với VN-Index`}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="grid size-9 place-items-center rounded-lg bg-[color-mix(in_srgb,var(--chart-1)_14%,transparent)] text-[var(--chart-2)]">
              <LineIcon size={18} />
            </span>
            <div>
              <h3 className="text-[1.05rem] font-semibold text-[var(--sm-egg)]">{mode === "rel" ? "So với VN-Index" : "Diễn biến giá"}</h3>
              {last && (
                <p className="text-[0.85rem] text-[var(--sm-mut)]">
                  {symbol} <b style={{ color: col(sChg) }}>{sp(sChg)}</b>
                  {iLast != null && (
                    <>
                      {" "}
                      · VN-Index <b style={{ color: col(iLast) }}>{sp(iLast)}</b>
                    </>
                  )}{" "}
                  · {rl.long}
                </p>
              )}
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Seg items={RANGES.map((r) => ({ id: r.id, label: r.label }))} value={range} onChange={setRange} />
            <Seg
              items={[
                { id: "price" as const, label: "Giá" },
                { id: "rel" as const, label: "So với VN-Index" },
              ]}
              value={mode}
              onChange={setMode}
            />
          </div>
        </div>
        <div className="mt-4 h-[300px]">
          {loading ? (
            <div className="h-full animate-pulse rounded-xl bg-[var(--ab-skel)]" />
          ) : rows.length === 0 ? (
            <p className="grid h-full place-items-center text-[0.9rem] text-[var(--sm-mut)]">Chưa có lịch sử giá</p>
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={rows} margin={{ top: 6, right: 4, bottom: 0, left: 0 }}>
                <CartesianGrid vertical={false} stroke="var(--sm-line)" strokeDasharray="3 3" />
                <XAxis dataKey="date" ticks={ticks} tickFormatter={dm} tickLine={false} axisLine={false} tick={TICK} />
                {mode === "rel" ? (
                  <YAxis orientation="right" width={48} tickLine={false} axisLine={false} tick={TICK} tickFormatter={(v) => sp(Number(v), 0)} />
                ) : (
                  <YAxis orientation="right" width={48} domain={["auto", "auto"]} tickLine={false} axisLine={false} tick={TICK} tickFormatter={(v) => vn(Number(v) / 1000, 1)} />
                )}
                {mode === "rel" && <ReferenceLine y={0} stroke="var(--sm-mut)" strokeOpacity={0.5} />}
                <Tooltip
                  labelFormatter={(l) => dmy(String(l))}
                  formatter={(v, n) =>
                    mode === "rel" ? [sp(Number(v)), n === "sRel" ? symbol : "VN-Index"] : [vn(Number(v) / 1000, 2), symbol]
                  }
                />
                {mode === "rel" && <Line type="monotone" dataKey="iRel" stroke="var(--sm-mut)" strokeWidth={1.5} strokeDasharray="5 4" dot={false} connectNulls isAnimationActive={false} />}
                <Line type="monotone" dataKey={mode === "rel" ? "sRel" : "close"} stroke="var(--chart-1)" strokeWidth={2} dot={false} isAnimationActive={false} />
              </LineChart>
            </ResponsiveContainer>
          )}
        </div>
        {mode === "rel" && (
          <div className="mt-2 flex gap-4 text-[0.78rem] text-[var(--sm-egg2)]">
            <span className="flex items-center gap-1.5">
              <i className="w-4 border-t-2 border-[var(--chart-1)]" />
              {symbol}
            </span>
            <span className="flex items-center gap-1.5">
              <i className="w-4 border-t-2 border-dashed border-[var(--sm-mut)]" />
              VN-Index
            </span>
            <span className="text-[var(--sm-mut)]">% thay đổi so với đầu kỳ</span>
          </div>
        )}
      </section>

      <section className={`${CARD} p-5`}>
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="grid size-9 place-items-center rounded-lg bg-[color-mix(in_srgb,var(--chart-1)_14%,transparent)] text-[var(--chart-2)]">
              <Sparkles size={18} />
            </span>
            <h3 className="text-[1.05rem] font-semibold text-[var(--sm-egg)]">Điểm nhấn giao dịch</h3>
          </div>
          <span className="rounded-full bg-[color-mix(in_srgb,#eab308_18%,transparent)] px-2.5 py-0.5 text-[0.75rem] font-semibold text-[#a16207]">Tự động</span>
        </div>
        {hl.length === 0 ? (
          <p className="mt-4 text-[0.9rem] text-[var(--sm-mut)]">{loading ? "Đang tính…" : "Chưa đủ số liệu"}</p>
        ) : (
          <ul className="mt-4 divide-y divide-[var(--sm-line)]">
            {hl.map((it, i) => (
              <li key={i} className="flex gap-3 py-3 first:pt-0 last:pb-0">
                <span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-lg" style={{ color: it.tone, background: `color-mix(in srgb, ${it.tone} 13%, transparent)` }}>
                  {it.icon}
                </span>
                <p className="text-[0.9rem] leading-relaxed text-[var(--sm-egg2)]">{it.text}</p>
              </li>
            ))}
          </ul>
        )}
        <p className="mt-3 text-[0.75rem] text-[var(--sm-mut)]">Chỉ mô tả diễn biến đã qua, không phải khuyến nghị mua bán.</p>
      </section>
    </div>
  );
}
