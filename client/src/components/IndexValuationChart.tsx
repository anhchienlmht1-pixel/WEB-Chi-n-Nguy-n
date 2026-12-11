import { useEffect, useMemo, useRef, useState } from "react";
import { Brush, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { fetchHistory, fetchIndexValuation } from "../api/client";
import { usePolling } from "../hooks/usePolling";

// Định giá VN-Index: một biểu đồ, VN-Index ở nửa trên (trục trái), P/E và P/B ở nửa dưới
// (2 trục phải), cùng một chú thích khi rê chuột — theo mẫu người dùng gửi.
// P/E, P/B toàn chỉ số theo ngày: Vietcap; điểm VN-Index: KBS. Chỉ mô tả số liệu lịch sử.

const CARD = "rounded-[18px] border border-[var(--sm-line)] bg-[var(--sm-chart)] shadow-[0_1px_2px_rgba(31,43,29,0.04),0_8px_24px_-12px_rgba(31,43,29,0.12)]";
const C_IDX = "#5b4fd6";
const C_PE = "#16a34a";
const C_PB = "#f26b2a";
const TICK = { fontSize: 12, fill: "var(--sm-egg2)" } as const;

// khung mặc định khi mở: 3 năm gần nhất; kéo thanh trượt bên dưới (hoặc kéo ngang trên biểu đồ) để xem giai đoạn khác
const DEFAULT_DAYS = 3 * 250;
const MIN_DAYS = 40;

const vn = (n: number, d = 1) => n.toLocaleString("vi-VN", { minimumFractionDigits: d, maximumFractionDigits: d });
const mY = (iso: string) => `${iso.slice(5, 7)}/${iso.slice(2, 4)}`;
const dmy = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
const ictDay = (t: string) => new Date(Date.parse(t) + 7 * 3600_000).toISOString().slice(0, 10);
const fetchValuation = () => fetchIndexValuation("VNINDEX");

// bước chia trục "đẹp" (1, 2, 2.5, 5 × 10^n)
function niceStep(span: number, n: number) {
  const raw = span / Math.max(1, n);
  const p = 10 ** Math.floor(Math.log10(raw || 1));
  const m = raw / p;
  return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 2.5 ? 2.5 : m <= 5 ? 5 : 10) * p;
}
function niceTicks(lo: number, hi: number, n: number) {
  const step = niceStep(hi - lo, n);
  const a = Math.floor(lo / step) * step;
  const b = Math.ceil(hi / step) * step;
  const out: number[] = [];
  for (let v = a; v <= b + step / 2; v += step) out.push(Math.round(v * 1e6) / 1e6);
  return out;
}

interface Row {
  d: string;
  idx: number | null;
  pe: number | null;
  pb: number | null;
}

function Tip({ active, payload, label }: { active?: boolean; payload?: { payload: Row }[]; label?: string }) {
  if (!active || !payload?.length) return null;
  const r = payload[0].payload;
  const line = (color: string, name: string, v: string) => (
    <div className="flex items-center justify-between gap-6">
      <span className="flex items-center gap-2">
        <i className="size-2.5 rounded-full" style={{ background: color }} />
        {name}
      </span>
      <b className="tabular-nums">{v}</b>
    </div>
  );
  return (
    <div className="min-w-[13rem] rounded-xl border border-[var(--sm-line)] bg-[var(--sm-panel)] px-4 py-3 text-[0.85rem] text-[var(--sm-egg)] shadow-[0_12px_30px_-12px_rgba(15,26,23,0.35)]">
      <p className="mb-2 font-semibold">{dmy(String(label ?? r.d))}</p>
      <div className="space-y-1">
        {r.pe != null && line(C_PE, "P/E", `${vn(r.pe, 1)} lần`)}
        {r.pb != null && line(C_PB, "P/B", `${vn(r.pb, 2)} lần`)}
        {r.idx != null && line(C_IDX, "VN-Index", `${vn(r.idx, 2)} điểm`)}
      </div>
    </div>
  );
}

export default function IndexValuationChart() {
  const val = usePolling(fetchValuation, [], 6 * 3600_000);
  const idx = usePolling(() => fetchHistory("VNINDEX", "MAX"), [], 3600_000);

  // toàn bộ lịch sử từ 12/2017 (ngày có P/E hoặc điểm chỉ số)
  const all = useMemo<Row[]>(() => {
    const im = new Map<string, number>();
    for (const p of idx.data?.points ?? []) if (p.close > 0) im.set(ictDay(p.time), p.close);
    const vm = new Map((val.data ?? []).map((p) => [p.d, p] as const));
    const first = val.data?.[0]?.d ?? "2017-12-01";
    const days = [...new Set([...im.keys(), ...vm.keys()])].filter((d) => d >= first).sort();
    return days.map((d) => ({ d, idx: im.get(d) ?? null, pe: vm.get(d)?.pe ?? null, pb: vm.get(d)?.pb ?? null }));
  }, [val.data, idx.data]);

  // khung đang xem [a, b] theo chỉ số ngày trong `all`
  const [win, setWin] = useState<[number, number] | null>(null);
  useEffect(() => {
    if (all.length && !win) setWin([Math.max(0, all.length - DEFAULT_DAYS), all.length - 1]);
  }, [all.length, win]);
  const [a, b] = win ?? [0, Math.max(0, all.length - 1)];
  const rows = useMemo(() => all.slice(a, b + 1), [all, a, b]);

  // kéo ngang trên biểu đồ để dời khung
  const box = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; a: number; b: number } | null>(null);
  const onDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    drag.current = { x: e.clientX, a, b };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };
  const onMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d || !box.current) return;
    const w = box.current.clientWidth - 130;
    const len = d.b - d.a;
    let shift = Math.round(((d.x - e.clientX) / Math.max(1, w)) * len);
    shift = Math.max(-d.a, Math.min(all.length - 1 - d.b, shift));
    if (shift !== 0 || a !== d.a) setWin([d.a + shift, d.b + shift]);
  };
  const onUp = () => (drag.current = null);

  // VN-Index chiếm khoảng 60% phía trên, P/E và P/B khoảng 38% phía dưới của cùng một khung
  const axes = useMemo(() => {
    const ext = (k: "idx" | "pe" | "pb") => {
      const v = rows.map((r) => r[k]).filter((x): x is number => x != null);
      return v.length ? [Math.min(...v), Math.max(...v)] : [0, 1];
    };
    const [il, ih] = ext("idx");
    const iT = niceTicks(il, ih, 5);
    const iLo = iT[0],
      iHi = iT[iT.length - 1];
    const idxDomain: [number, number] = [iHi - (iHi - iLo) / 0.6, iHi];
    const lower = (k: "pe" | "pb") => {
      const [l, h] = ext(k);
      const t = niceTicks(l, h, 2);
      const lo = t[0],
        hi = t[t.length - 1];
      return { domain: [lo, lo + (hi - lo) / 0.38] as [number, number], ticks: t };
    };
    return { idxDomain, idxTicks: iT, pe: lower("pe"), pb: lower("pb") };
  }, [rows]);

  const xTicks = rows.length ? Array.from({ length: 10 }, (_, i) => rows[Math.round(((i + 0.5) / 10) * (rows.length - 1))].d) : [];
  const span = rows.length ? `${dmy(rows[0].d)} – ${dmy(rows[rows.length - 1].d)}` : "";
  const last = [...all].reverse().find((r) => r.pe != null);
  const loading = (val.loading && !val.data) || (idx.loading && !idx.data);

  return (
    <section className={`${CARD} p-5`} aria-label="Định giá VN-Index">
      <div className="grid grid-cols-1 items-center gap-3 md:grid-cols-[1fr_auto_1fr]">
        <p className="text-[0.8rem] text-[var(--sm-mut)]">
          Đang xem <b className="font-semibold text-[var(--sm-egg)]">{span}</b>
        </p>
        <h2 className="text-center text-[1.25rem] font-semibold text-[var(--sm-egg)]">Định giá VN-Index</h2>
        <p className="text-[0.8rem] text-[var(--sm-mut)] md:text-right">{last ? `Đến ${dmy(last.d)} · P/E ${vn(last.pe!, 1)} · P/B ${vn(last.pb ?? 0, 2)}` : ""}</p>
      </div>

      <div
        ref={box}
        className="relative mt-3 h-[480px] cursor-grab touch-pan-y select-none outline-none [&_*]:outline-none active:cursor-grabbing"
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
      >
        {val.error && !val.data ? (
          <p className="grid h-full place-items-center text-[0.9rem] text-[var(--sm-mut)]">Chưa tải được số liệu định giá</p>
        ) : loading ? (
          <div className="h-full animate-pulse rounded-xl bg-[var(--ab-skel)]" />
        ) : (
          <>
            <img src="/logo-cn-bull.png" alt="" aria-hidden="true" className="pointer-events-none absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 object-contain opacity-[0.07] select-none" style={{ width: 110, height: 110 }} />
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={rows} margin={{ top: 8, right: 4, bottom: 0, left: 0 }}>
                <CartesianGrid vertical={false} stroke="var(--sm-line)" strokeOpacity={0.7} />
                <XAxis dataKey="d" ticks={xTicks} tickFormatter={mY} tickLine={false} axisLine={false} tick={TICK} dy={6} />
                <YAxis yAxisId="idx" domain={axes.idxDomain} ticks={axes.idxTicks} tickFormatter={(v) => vn(Number(v), 0)} width={56} tickLine={false} axisLine={false} tick={TICK} allowDataOverflow />
                <YAxis yAxisId="r2pb" orientation="right" domain={axes.pb.domain} ticks={axes.pb.ticks} tickFormatter={(v) => vn(Number(v), 1)} width={38} tickLine={false} axisLine={false} tick={TICK} allowDataOverflow />
                <YAxis yAxisId="r1pe" orientation="right" domain={axes.pe.domain} ticks={axes.pe.ticks} tickFormatter={(v) => vn(Number(v), 0)} width={34} tickLine={false} axisLine={false} tick={TICK} allowDataOverflow />
                <Tooltip content={<Tip />} cursor={{ stroke: "var(--sm-mut)", strokeDasharray: "3 3" }} />
                <Line yAxisId="idx" type="linear" dataKey="idx" stroke={C_IDX} strokeWidth={2} dot={false} activeDot={{ r: 5, strokeWidth: 3, stroke: "rgba(91,79,214,.25)" }} connectNulls isAnimationActive={false} />
                <Line yAxisId="r2pb" type="linear" dataKey="pb" stroke={C_PB} strokeWidth={2} dot={false} activeDot={{ r: 5, strokeWidth: 3, stroke: "rgba(242,107,42,.25)" }} connectNulls isAnimationActive={false} />
                <Line yAxisId="r1pe" type="linear" dataKey="pe" stroke={C_PE} strokeWidth={2} dot={false} activeDot={{ r: 5, strokeWidth: 3, stroke: "rgba(22,163,74,.25)" }} connectNulls isAnimationActive={false} />
              </LineChart>
            </ResponsiveContainer>
          </>
        )}
      </div>

      {/* thanh trượt chọn giai đoạn: kéo cả khung để dời, kéo 2 mép để thu hẹp / mở rộng */}
      {all.length > 1 && (
        <div className="mt-2 h-[64px] pr-[72px] pl-[56px]">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={all} margin={{ top: 0, right: 0, bottom: 0, left: 0 }}>
              <Brush
                dataKey="d"
                height={56}
                startIndex={a}
                endIndex={b}
                travellerWidth={10}
                stroke={C_IDX}
                fill="var(--sm-chart)"
                tickFormatter={(d: string) => mY(d)}
                onChange={(r: { startIndex?: number; endIndex?: number }) => {
                  if (r.startIndex == null || r.endIndex == null) return;
                  const s0 = r.startIndex,
                    e0 = r.endIndex;
                  if (e0 - s0 < MIN_DAYS) return;
                  if (s0 !== a || e0 !== b) setWin([s0, e0]);
                }}
              >
                <LineChart data={all}>
                  <YAxis hide domain={["dataMin", "dataMax"]} />
                  <Line type="linear" dataKey="idx" stroke={C_IDX} strokeOpacity={0.55} strokeWidth={1} dot={false} connectNulls isAnimationActive={false} />
                </LineChart>
              </Brush>
            </LineChart>
          </ResponsiveContainer>
        </div>
      )}
      <p className="mt-1 text-center text-[0.75rem] text-[var(--sm-mut)]">Kéo ngang trên biểu đồ hoặc kéo khung ở thanh trượt để xem giai đoạn khác; kéo 2 mép khung để thu hẹp hay mở rộng.</p>

      <div className="mt-3 flex justify-center gap-6 text-[0.9rem] text-[var(--sm-egg)]">
        {[
          [C_PE, "P/E"],
          [C_PB, "P/B"],
          [C_IDX, "VN-Index"],
        ].map(([c, n]) => (
          <span key={n} className="flex items-center gap-2">
            <i className="w-5 border-t-2" style={{ borderColor: c }} />
            {n}
          </span>
        ))}
      </div>
      <p className="mt-3 text-[0.75rem] text-[var(--sm-mut)]">Nguồn: VNDirect (P/E, P/B toàn chỉ số, từ 12/2017), KBS (điểm VN-Index). Chỉ mô tả số liệu lịch sử, không phải khuyến nghị mua bán.</p>
    </section>
  );
}
