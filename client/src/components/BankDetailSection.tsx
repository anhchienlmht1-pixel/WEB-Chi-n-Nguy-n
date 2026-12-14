import { memo, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Area, Bar, CartesianGrid, Cell, ComposedChart, Line, Pie, PieChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis , type LabelProps } from "recharts";
import ChartDownload from "./ChartDownload";

// Trang "Chi tiết ngân hàng" — dựng lại đúng 50 biểu đồ của sheet "Chi tiết" trong file Excel ngân hàng
// của anh Chiến, theo đúng 4 nhóm, tên biểu đồ, chuỗi số và công thức của sheet "Dữ liệu Biểu đồ Ngân hàng".
// Số gốc: client/public/data/banks/detail2/<MÃ>.json, xuất bằng scripts/export_bank_detail_v2.py:
//   chung  = khối chỉ số trong "Dữ liệu Chung" (ngân hàng), tb = dòng "TB Nganh"
//   raw[n] = dòng n của sheet riêng ngân hàng (đúng số dòng mà công thức Excel tham chiếu)
// Không gọi API; chỉ là số liệu báo cáo tài chính, không phải khuyến nghị.

export const DETAIL_BANKS = new Set(["VCB", "BID", "CTG", "TCB", "VPB", "MBB", "ACB", "HDB", "STB", "SHB", "LPB", "VIB", "TPB", "EIB", "MSB", "OCB"]);

interface Doc {
  symbol: string;
  quarters: string[];
  ext: string[];
  chung: Record<string, (number | null)[]>;
  tb: Record<string, (number | null)[]>;
  raw: Record<string, { label: string; v: (number | null)[] }>;
  pie: { main: { name: string; pct: number | null }[]; detail: { name: string; pct: number | null }[] };
}

type Num = number | null;
type Getter = (i: number) => Num;
export type Unit = "amt" | "pct" | "x" | "dps";
export interface S {
  name: string;
  get: Getter;
  dashed?: boolean;
  color?: string;
  /** đường vẽ theo trục phải (khi biểu đồ chỉ có đường, hai thang khác nhau) */
  right?: boolean;
  /** chỉ vẽ chấm kèm nhãn số, không nối đường */
  dots?: boolean;
}
export interface Spec {
  title: string;
  note?: string;
  bars?: S[];
  barMode?: "stacked" | "clustered" | "percent";
  barUnit?: Unit;
  lines?: S[];
  lineUnit?: Unit;
  /** đường vẽ cùng trục với cột (không có trục phải) */
  lineSameAxis?: boolean;
  areas?: S[];
  areaMode?: "percent" | "value";
  /** giới hạn trục % (tăng trưởng trên nền gần 0 cho số rất lớn) */
  clip?: [number, number];
  /** đường gãy khúc có điểm, không nối qua quý trống (dùng cho tăng trưởng dao động mạnh) */
  jagged?: boolean;
  /** mỗi chuỗi một ô nhỏ riêng (cột xanh/đỏ theo dấu) thay vì chồng nhiều đường lên một biểu đồ */
  multiples?: boolean;
  /** ghi chú chân thẻ thay cho dòng "Trục cắt ở…" mặc định */
  footNote?: string;
  /** hiện % thay đổi QoQ / YoY trong ô rê chuột cho cột & vùng (q: theo quý, y: theo năm) */
  growth?: "q" | "y";
  /** trục quý dạng Q1…Q4, năm ghi bên dưới */
  yearAxis?: boolean;
  /** chiều cao tối thiểu vùng vẽ (px), mặc định 320 */
  height?: number;
  /** thay dòng "rê chuột để xem số từng quý" ở chân thẻ */
  hoverHint?: string;
  /** đơn vị trục phải khi hai đường tách trục */
  rightUnit?: Unit;
  pie?: { name: string; pct: number | null }[];
}

const UNIT_TXT: Record<Unit, string> = { amt: "tỷ đồng", pct: "%", x: "lần", dps: "đồng/CP" };
const vn = (n: number, d = 0) => n.toLocaleString("vi-VN", { minimumFractionDigits: d, maximumFractionDigits: d });
const qShort = (q: string) => q.replace(/^Q(\d) 20(\d\d)$/, "Q$1/$2");
const BAR_COLORS = ["#10b981", "#1e3a5f", "#f5a300", "#38bdf8", "#a78bfa", "#94a3b8"];
const LINE_COLORS = ["#e11d48", "#f5a300", "#38bdf8"];
const MULTI_LINE = ["#10b981", "#1e3a5f", "#f5a300", "#38bdf8"];
const IND = "#e11d48"; // trung bình ngành: đường đỏ nét đứt
const AXIS = "#82958c";
const GRID = "var(--sm-chart-grid)";
const tick = { fontSize: 10, fill: AXIS };

const fmt = (u: Unit, d = 1) => (v: number) => (u === "pct" ? `${vn(v * 100, d)}%` : u === "x" ? `${vn(v, 2)} lần` : u === "dps" ? `${vn(v, 0)} đ` : vn(v, 0));
const axisFmt = (u: Unit) => (v: number) =>
  u === "pct" ? `${vn(v * 100, Math.abs(v) < 0.1 && v !== 0 ? 1 : 0).replace(/,0$/, "")}%` : u === "x" ? vn(v, Number.isInteger(v) ? 0 : 1) : u === "dps" ? vn(v, 0) : Math.abs(v) >= 1000 ? `${vn(v / 1000, Math.abs(v) % 1000 ? 1 : 0)}K` : vn(v, 0);

// vạch trục tròn số (bước 1–2–2,5–5 × 10ⁿ), luôn có vạch 0 khi khoảng chứa 0
function niceStep(x: number) {
  if (!(x > 0)) return 1;
  const e = Math.pow(10, Math.floor(Math.log10(x)));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * e >= x - 1e-12) return m * e;
  return 10 * e;
}
function niceAxis(lo: number, hi: number, withZero: boolean): { domain: [number, number]; ticks: number[] } | null {
  if (!Number.isFinite(lo) || !Number.isFinite(hi)) return null;
  if (withZero) {
    lo = Math.min(0, lo);
    hi = Math.max(0, hi);
  }
  if (hi - lo < 1e-12) return null;
  const st = niceStep((hi - lo) / 4);
  const a = Math.floor(lo / st + 1e-9) * st,
    b = Math.ceil(hi / st - 1e-9) * st;
  const ticks: number[] = [];
  for (let v = a; v <= b + st / 2; v += st) ticks.push(Math.round(v / st) * st);
  return { domain: [a, b], ticks };
}

// nhãn trục quý "Q1" và năm ghi dòng dưới
function YearTick({ x, y, payload, ticks }: { x?: number | string; y?: number | string; payload?: { value?: string }; ticks: string[] }) {
  const v = payload?.value ?? "";
  const m = v.match(/^Q(\d)\/(\d\d)$/);
  if (!m) return <text x={Number(x)} y={Number(y) + 12} textAnchor="middle" fontSize={10.5} fill={AXIS}>{v}</text>;
  // năm ghi ở nhãn giữa của nhóm quý cùng năm đang hiện
  const same = ticks.filter((t) => t.slice(-2) === m[2]);
  const mid = same[Math.floor((same.length - 1) / 2)];
  return (
    <g>
      <text x={Number(x)} y={Number(y) + 11} textAnchor="middle" fontSize={10.5} fill={AXIS}>{`Q${m[1]}`}</text>
      {mid === v && (
        <text x={Number(x)} y={Number(y) + 25} textAnchor="middle" fontSize={10.5} fontWeight={600} fill={AXIS}>{`20${m[2]}`}</text>
      )}
    </g>
  );
}

function Tip({
  active,
  payload,
  label,
  fmts,
  growth,
}: {
  active?: boolean;
  payload?: { name: string; value: number; color: string; dataKey: string; payload?: Record<string, unknown> }[];
  label?: string;
  fmts: Record<string, (v: number) => string>;
  growth?: { mode: "q" | "y"; keys: Set<string>; rows: Record<string, number | string | null>[] };
}) {
  if (!active || !payload?.length) return null;
  const idx = Number(payload[0]?.payload?.__i);
  const g = (key: string, lag: number) => {
    if (!growth || !Number.isFinite(idx)) return null;
    const cur = growth.rows[idx]?.[key];
    const prev = growth.rows[idx - lag]?.[key];
    if (typeof cur !== "number" || typeof prev !== "number" || prev <= 0) return null;
    return cur / prev - 1;
  };
  const gtxt = (v: number | null) =>
    v == null ? null : <span className={v >= 0 ? "text-[#16a34a]" : "text-[#dc2626]"}>{`${v >= 0 ? "+" : ""}${vn(v * 100, 1)}%`}</span>;
  return (
    <div className="rounded-md border border-[rgba(16,185,129,0.45)] bg-[var(--sm-pop)] px-3 py-2 text-[0.8rem] shadow-lg">
      <div className="font-semibold text-[var(--sm-egg)]">{label}</div>
      {payload
        .filter((p) => p.value != null)
        .map((p) => {
          const showG = growth?.keys.has(p.dataKey);
          const qoq = showG && growth?.mode === "q" ? g(p.dataKey, 1) : null;
          const yoy = showG ? g(p.dataKey, growth?.mode === "q" ? 4 : 1) : null;
          return (
            <div key={p.dataKey} className="mt-0.5 flex items-center justify-between gap-4 tabular-nums">
              <span className="flex items-center gap-1.5 text-[var(--sm-mut)]">
                <i className="inline-block h-2 w-2 rounded-full" style={{ background: p.color }} />
                {p.name}
              </span>
              <span className="flex items-center gap-2">
                <b className="text-[var(--sm-egg)]">{(fmts[p.dataKey] ?? ((v: number) => vn(v, 0)))(p.value)}</b>
                {qoq != null && <span className="text-[0.72rem] text-[var(--sm-mut)]">QoQ {gtxt(qoq)}</span>}
                {yoy != null && <span className="text-[0.72rem] text-[var(--sm-mut)]">YoY {gtxt(yoy)}</span>}
              </span>
            </div>
          );
        })}
    </div>
  );
}

// Một thẻ biểu đồ chuẩn: tiêu đề + nút tải ảnh, hàng số quý mới nhất của từng chuỗi, biểu đồ, chân thẻ.
export type Win = [number, number];
const MIN_Q = 6; // xem hẹp nhất 6 quý

export const ChartCard = memo(function ChartCard({ spec, quarters, win, setWin, extra }: { spec: Spec; quarters: string[]; win: Win; setWin: (w: Win) => void; extra?: ReactNode }) {
  const series = useMemo(() => {
    const out: { key: string; s: S; kind: "bar" | "line" | "area"; color: string; f: (v: number) => string }[] = [];
    const bu = spec.barUnit ?? "amt";
    const lu = spec.lineUnit ?? "pct";
    (spec.bars ?? []).forEach((s, i) => out.push({ key: `b${i}`, s, kind: "bar", color: s.color ?? BAR_COLORS[i % BAR_COLORS.length], f: spec.barMode === "percent" ? fmt("pct") : fmt(bu, 2) }));
    const lineCols = spec.bars?.length || spec.areas?.length ? LINE_COLORS : MULTI_LINE;
    (spec.lines ?? []).forEach((s, i) => out.push({ key: `l${i}`, s, kind: "line", color: s.color ?? (s.dashed ? IND : lineCols[i % lineCols.length]), f: fmt(s.right && spec.rightUnit ? spec.rightUnit : lu, 2) }));
    (spec.areas ?? []).forEach((s, i) => out.push({ key: `a${i}`, s, kind: "area", color: s.color ?? BAR_COLORS[i % BAR_COLORS.length], f: spec.areaMode === "percent" ? fmt("pct") : fmt("amt") }));
    return out;
  }, [spec]);

  // cấu phần đang tắt (bấm vào chú thích để bật/tắt)
  const [off, setOff] = useState<Set<string>>(() => new Set());
  const toggle = (k: string) =>
    setOff((o) => {
      const n = new Set(o);
      if (n.has(k)) n.delete(k);
      else n.add(k);
      return n;
    });
  const build = (hidden: Set<string>) =>
      quarters.map((q, i) => {
        const r: Record<string, number | string | null> = { q: qShort(q), __i: i };
        for (const x of series) {
          const v = x.s.get(i);
          r[x.key] = v != null && Number.isFinite(v) ? v : null;
        }
        // % chồng 100: quy về tỷ trọng (Excel vẽ percentStacked từ số tuyệt đối hoặc %)
        if (spec.areaMode === "percent" || spec.barMode === "percent") {
          const ks = series.filter((x) => x.kind === (spec.areaMode === "percent" ? "area" : "bar") && !hidden.has(x.key)).map((x) => x.key);
          const tot = ks.reduce((a, k) => a + Math.max(0, (r[k] as number) ?? 0), 0);
          for (const k of ks) r[k] = tot > 0 && r[k] != null ? Math.max(0, r[k] as number) / tot : null;
        }
        return r;
      });
  // số ở đầu thẻ luôn tính đủ cấu phần; dữ liệu vẽ tính lại tỷ trọng theo các cấu phần đang bật
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const rows = useMemo(() => build(new Set()), [quarters, series, spec.areaMode, spec.barMode]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const shown = useMemo(() => (off.size ? build(off) : rows), [rows, off]);
  const vis = series.filter((x) => !off.has(x.key));
  // nhãn trục quý: cách đều 2 quý, tính lùi từ quý mới nhất (Q3/26, Q1/26, Q3/25, …) để không quý nào bị nhảy cóc
  // khung quý đang xem (dùng chung cho mọi biểu đồ của ngân hàng): kéo ngang để dời, lăn chuột để phóng to / thu nhỏ
  // khi đang kéo / lăn chuột chỉ vẽ lại biểu đồ đang thao tác (mượt), thả tay mới đồng bộ sang các biểu đồ khác
  const [live, setLive] = useState<Win | null>(null);
  const [a, b] = live ?? win;
  const view = useMemo(() => shown.slice(a, b + 1), [shown, a, b]);
  const len = b - a + 1;
  // hiện nhãn mọi quý khi đủ chỗ (~40px mỗi nhãn), hẹp thì cách 2 / 4 / 8 quý
  const [cw, setCw] = useState(0);
  const need = cw > 0 ? (len * (spec.yearAxis ? 24 : 40)) / Math.max(1, cw - 70) : len > 24 ? 4 : 2;
  const step = [1, 2, 4, 8].find((k) => k >= need) ?? 8;
  const xTicks = view.filter((_, i) => (view.length - 1 - i) % step === 0).map((r) => r.q as string);
  // phạm vi trục theo các quý đang xem
  const extent = (keys: string[], stacked: boolean) => {
    let lo = Infinity,
      hi = -Infinity;
    for (const r of view) {
      if (stacked) {
        let p = 0,
          n = 0,
          any = false;
        for (const k of keys) {
          const v = r[k];
          if (typeof v === "number") {
            any = true;
            if (v >= 0) p += v;
            else n += v;
          }
        }
        if (any) {
          hi = Math.max(hi, p);
          lo = Math.min(lo, n);
        }
      } else
        for (const k of keys) {
          const v = r[k];
          if (typeof v === "number") {
            hi = Math.max(hi, v);
            lo = Math.min(lo, v);
          }
        }
    }
    return [lo, hi] as const;
  };
  const visBars = vis.filter((x) => x.kind === "bar").map((x) => x.key);
  const visAreas = vis.filter((x) => x.kind === "area").map((x) => x.key);
  const hasBA = series.some((x) => x.kind === "bar" || x.kind === "area");
  const splitLines = !hasBA && series.some((x) => x.kind === "line" && x.s.right);
  const onRight = (x: { kind: string; s: S }) => x.kind === "line" && (hasBA ? !spec.lineSameAxis : splitLines && !!x.s.right);
  const visLines = vis.filter((x) => x.kind === "line" && !(splitLines && x.s.right)).map((x) => x.key);
  const visRight = vis.filter(onRight).map((x) => x.key);
  const pctStack = spec.barMode === "percent" || spec.areaMode === "percent";
  const clipExt = (e: readonly [number, number]) => (spec.clip ? ([Math.max(e[0], spec.clip[0]), Math.min(e[1], spec.clip[1])] as const) : e);
  const leftAx = pctStack
    ? null
    : spec.clip
      ? niceAxis(...clipExt(extent(visLines, false)), true)
      : visBars.length
        ? niceAxis(...extent(visBars, spec.barMode !== "clustered"), true)
        : visAreas.length
          ? niceAxis(...extent(visAreas, true), true)
          : niceAxis(...extent(visLines, false), false);
  // chấm có nhãn: trục từ 0 và chừa chỗ phía trên cho nhãn
  const dotsRight = vis.some((x) => onRight(x) && x.s.dots);
  const rExt = extent(visRight, false);
  const rightAx = dotsRight ? niceAxis(Math.min(0, rExt[0]), rExt[1] * 1.18, true) : niceAxis(...rExt, false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    setCw(el.clientWidth);
    const ro = new ResizeObserver(() => setCw(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const drag = useRef<{ x: number; a: number; b: number } | null>(null);
  const cur = useRef<Win>(win);
  cur.current = live ?? win;
  const raf = useRef(0);
  const pend = useRef<Win | null>(null);
  const commitT = useRef<number | undefined>(undefined);
  // gom cập nhật theo khung hình (requestAnimationFrame) để không vẽ lại thừa
  const push = (w: Win) => {
    if (w[0] === cur.current[0] && w[1] === cur.current[1] && !pend.current) return;
    pend.current = w;
    cur.current = w;
    if (!raf.current)
      raf.current = requestAnimationFrame(() => {
        raf.current = 0;
        if (pend.current) setLive(pend.current);
        pend.current = null;
      });
  };
  const commit = () => {
    window.clearTimeout(commitT.current);
    if (raf.current) {
      cancelAnimationFrame(raf.current);
      raf.current = 0;
    }
    pend.current = null;
    const w = cur.current;
    setLive(null);
    setWin([w[0], w[1]]);
  };
  useEffect(() => () => {
    cancelAnimationFrame(raf.current);
    window.clearTimeout(commitT.current);
  }, []);
  const onDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    drag.current = { x: e.clientX, a: cur.current[0], b: cur.current[1] };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };
  const onMove = (e: React.PointerEvent) => {
    const d0 = drag.current;
    if (!d0 || !box.current) return;
    const w = Math.max(1, box.current.clientWidth - 60);
    let sh = Math.round(((d0.x - e.clientX) / w) * (d0.b - d0.a + 1));
    sh = Math.max(-d0.a, Math.min(quarters.length - 1 - d0.b, sh));
    push([d0.a + sh, d0.b + sh]);
  };
  const onUp = () => {
    if (!drag.current) return;
    drag.current = null;
    commit();
  };
  const commitRef = useRef(commit);
  commitRef.current = commit;
  const pushRef = useRef(push);
  pushRef.current = push;
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (Math.abs(e.deltaY) < Math.abs(e.deltaX)) return;
      e.preventDefault();
      const [wa, wb] = cur.current;
      const n = wb - wa + 1;
      const next = Math.max(MIN_Q, Math.min(quarters.length, n + (e.deltaY > 0 ? 1 : -1)));
      if (next === n) return;
      const r = el.getBoundingClientRect();
      const f = Math.min(1, Math.max(0, (e.clientX - r.left - 50) / Math.max(1, r.width - 60)));
      let na = Math.round(wa + f * (n - 1) - f * (next - 1));
      na = Math.max(0, Math.min(quarters.length - next, na));
      pushRef.current([na, na + next - 1]);
      window.clearTimeout(commitT.current);
      commitT.current = window.setTimeout(() => commitRef.current(), 220);
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [quarters.length]);

  const fmts = Object.fromEntries(series.map((x) => [x.key, x.f]));
  const growthKeys = useMemo(() => new Set(series.filter((x) => x.kind !== "line").map((x) => x.key)), [series]);
  const hasBars = series.some((x) => x.kind === "bar");
  const hasArea = series.some((x) => x.kind === "area");
  const hasLines = series.some((x) => x.kind === "line");
  const rightAxis = ((hasBars || hasArea) && hasLines && !spec.lineSameAxis) || splitLines;
  const leftUnit: Unit = hasBars ? (spec.barMode === "percent" ? "pct" : spec.barUnit ?? "amt") : hasArea ? (spec.areaMode === "percent" ? "pct" : "amt") : spec.lineUnit ?? "pct";

  return (
    <div data-chart-card className="flex min-w-0 flex-col rounded-[14px] border border-[var(--sm-line)] bg-[var(--sm-chart)] p-4" title={spec.note}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h5 className="text-[0.95rem] font-semibold text-[var(--sm-egg)]">{spec.title}</h5>
          {spec.note && <p className="mt-0.5 truncate text-[0.75rem] text-[var(--sm-mut)]">{spec.note}</p>}
        </div>
        <div className="flex items-start gap-2">
          {extra}
          <ChartDownload name={spec.title} className="-mt-1 -mr-1" />
        </div>
      </div>

      {spec.pie ? (
        <PieBlock items={spec.pie} />
      ) : spec.multiples ? (
        <MultiBlock lines={spec.lines ?? []} quarters={quarters} foot={spec.footNote} />
      ) : (
        <>
          <div
            ref={box}
            style={spec.height ? { minHeight: spec.height } : undefined}
            className={`relative mt-3 ${spec.height ? "" : "min-h-[320px]"} flex-1 cursor-grab touch-pan-y select-none outline-none active:cursor-grabbing [&_*]:outline-none`}
            onPointerDown={onDown}
            onPointerMove={onMove}
            onPointerUp={onUp}
            onPointerCancel={onUp}
          >
            <img src="/logo-cn-bull.png" alt="" aria-hidden="true" className="pointer-events-none absolute top-1/2 left-1/2 z-10 -translate-x-1/2 -translate-y-1/2 object-contain opacity-[0.09] select-none" style={{ width: 84, height: 84 }} />
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={view} margin={{ top: 6, right: rightAxis ? 0 : 16, bottom: 0, left: -4 }} stackOffset={spec.barMode === "percent" || spec.areaMode === "percent" ? "expand" : "sign"} barCategoryGap="16%">
                <CartesianGrid vertical={false} stroke={GRID} />
                <XAxis
                  dataKey="q"
                  tick={spec.yearAxis ? (p: { x?: number | string; y?: number | string; payload?: { value?: string } }) => <YearTick {...p} ticks={xTicks} /> : tick}
                  height={spec.yearAxis ? 34 : undefined}
                  tickLine={false}
                  axisLine={{ stroke: GRID }}
                  ticks={xTicks}
                  interval={0}
                />
                <YAxis yAxisId="a" tick={tick} tickLine={false} axisLine={false} width={50} tickFormatter={axisFmt(leftUnit)} domain={leftUnit === "pct" && pctStack ? [0, 1] : spec.clip && leftAx ? leftAx.domain : spec.clip ? [(m: number) => Math.max(m, spec.clip![0]), (m: number) => Math.min(m, spec.clip![1])] : leftAx && (hasBars || hasArea || !rightAxis) ? leftAx.domain : hasBars || hasArea ? [(m: number) => Math.min(0, m), (m: number) => Math.max(0, m)] : ["auto", "auto"]} ticks={leftUnit === "pct" && pctStack ? [0, 0.25, 0.5, 0.75, 1] : leftAx ? leftAx.ticks : undefined} interval={0} allowDataOverflow={!!spec.clip} />
                {rightAxis && <YAxis yAxisId="p" orientation="right" tick={tick} tickLine={false} axisLine={false} width={42} tickFormatter={axisFmt(splitLines ? spec.rightUnit ?? spec.lineUnit ?? "pct" : spec.lineUnit ?? "pct")} domain={rightAx ? rightAx.domain : ["auto", "auto"]} ticks={rightAx?.ticks} interval={0} />}
                <ReferenceLine yAxisId="a" y={0} stroke={AXIS} strokeOpacity={0.45} />
                <Tooltip cursor={{ fill: "rgba(16,185,129,0.06)", stroke: "rgba(16,185,129,0.35)" }} content={<Tip fmts={fmts} growth={spec.growth ? { mode: spec.growth, keys: growthKeys, rows } : undefined} />} />
                {vis
                  .filter((x) => x.kind === "area")
                  .map((x) => (
                    <Area key={x.key} yAxisId="a" type="monotone" dataKey={x.key} name={x.s.name} stackId="ar" stroke={x.color} fill={x.color} fillOpacity={0.85} connectNulls isAnimationActive={false} />
                  ))}
                {vis
                  .filter((x) => x.kind === "bar")
                  .map((x) => (
                    <Bar key={x.key} yAxisId="a" dataKey={x.key} name={x.s.name} stackId={spec.barMode === "clustered" ? undefined : "st"} fill={x.color} maxBarSize={48} isAnimationActive={false} />
                  ))}
                {vis
                  .filter((x) => x.kind === "line")
                  .map((x) => (
                    <Line
                      key={x.key}
                      yAxisId={rightAxis && onRight(x) ? "p" : "a"}
                      type={spec.jagged ? "linear" : "monotone"}
                      dataKey={x.key}
                      name={x.s.name}
                      stroke={x.s.dots ? "none" : x.color}
                      strokeWidth={x.s.dashed ? 1.5 : spec.jagged ? 1.75 : 2.25}
                      strokeDasharray={x.s.dashed ? "5 4" : undefined}
                      dot={x.s.dots ? { r: 5, strokeWidth: 2, stroke: "var(--sm-chart, #fff)", fill: x.color } : spec.jagged ? { r: 2.5, strokeWidth: 0, fill: x.color } : false}
                      activeDot={{ r: x.s.dots ? 6 : 3.5 }}
                      label={
                        x.s.dots
                          ? (p: LabelProps) =>
                              p.value == null || p.value === "" ? <g /> : (
                                <text x={Number(p.x)} y={Number(p.y) - 11} textAnchor="middle" fontSize={11} fontWeight={700} fill={x.color} stroke="var(--sm-chart, #fff)" strokeWidth={3} paintOrder="stroke">
                                  {spec.lineUnit === "pct" ? `${vn(Number(p.value) * 100, 1).replace(/,0$/, "")}%` : x.f(Number(p.value))}
                                </text>
                              )
                          : undefined
                      }
                      connectNulls={!spec.jagged}
                      isAnimationActive={false}
                    />
                  ))}
              </ComposedChart>
            </ResponsiveContainer>
          </div>
          {/* chú thích cấu phần biểu đồ, đặt dưới trục giờ */}
          <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[0.78rem] text-[var(--sm-egg2)]">
            {series.map((x) => (
              <button
                key={x.key}
                type="button"
                onClick={() => toggle(x.key)}
                aria-pressed={!off.has(x.key)}
                title={off.has(x.key) ? "Bấm để hiện" : "Bấm để ẩn"}
                className={`flex cursor-pointer items-center gap-1.5 rounded px-1 -mx-1 !shadow-none transition-opacity hover:bg-[rgba(16,185,129,0.08)] focus-visible:outline-2 focus-visible:outline-[var(--sm-gold)] ${off.has(x.key) ? "opacity-40 line-through" : ""}`}
              >
                <i
                  className={`inline-block shrink-0 ${x.kind === "line" ? (x.s.dots ? "size-2.5 rounded-full" : "h-[3px] w-3.5 rounded-full") : "size-2.5 rounded-[3px]"}`}
                  style={{ background: x.color, ...(x.s.dashed ? { background: `repeating-linear-gradient(90deg, ${x.color} 0 3px, transparent 3px 5px)` } : {}) }}
                />
                {x.s.name}
              </button>
            ))}
          </div>
          <p className="mt-1 text-right text-[0.7rem] text-[var(--sm-mut)]">
            {spec.footNote ? `${spec.footNote} · ` : spec.clip ? "Trục cắt ở −100% / 200% · " : ""}
            {rightAxis ? `Trục trái: ${UNIT_TXT[leftUnit]} · trục phải: ${UNIT_TXT[splitLines ? spec.rightUnit ?? leftUnit : spec.lineUnit ?? "pct"]}` : hasBars || hasArea ? `Trục trái: ${UNIT_TXT[leftUnit]}` : UNIT_TXT[leftUnit]}{spec.hoverHint ?? " · rê chuột để xem số từng quý"}
          </p>
        </>
      )}
    </div>
  );
});

// Ô nhỏ cho từng chuỗi tăng trưởng: cột xanh khi tăng, đỏ khi giảm, mỗi ô một thang riêng
function niceUp(x: number) {
  if (x <= 0) return 0;
  const e = Math.pow(10, Math.floor(Math.log10(x)));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * e >= x - 1e-12) return m * e;
  return 10 * e;
}

function MultiBlock({ lines, quarters, foot }: { lines: S[]; quarters: string[]; foot?: string }) {
  const f = fmt("pct", 1);
  return (
    <div className="mt-3 flex flex-1 flex-col">
      <div className="grid flex-1 grid-cols-2 gap-x-4 gap-y-3">
        {lines.map((l) => {
          const data = quarters.map((q, i) => {
            const v = l.get(i);
            return { q: qShort(q), v, na: v == null ? 0 : null };
          });
          let last: { v: number; q: string } | null = null;
          for (let i = data.length - 1; i >= 0 && !last; i--) if (data[i].v != null) last = { v: data[i].v as number, q: data[i].q };
          // thang tròn số: đỉnh và đáy làm tròn lên bậc 1–2–5, kèm vạch 0
          const vals = data.map((x) => x.v).filter((v): v is number => v != null);
          const top = niceUp(Math.max(0, ...vals)), bot = -niceUp(-Math.min(0, ...vals));
          const yt = [bot, 0, top].filter((v, i, a) => a.indexOf(v) === i);
          return (
            <div key={l.name} className="flex min-w-0 flex-col">
              <div className="flex items-baseline justify-between gap-2">
                <span className="truncate text-[0.78rem] text-[var(--sm-egg2)]">{l.name}</span>
                <span className="shrink-0 text-[0.85rem] font-semibold tabular-nums" style={{ color: last == null ? "var(--sm-mut)" : last.v >= 0 ? "#10b981" : "#e11d48" }}>
                  {last ? f(last.v) : "—"}
                  {last && last.q !== qShort(quarters[quarters.length - 1]) && <span className="ml-1 text-[0.66rem] font-normal text-[var(--sm-mut)]">({last.q})</span>}
                </span>
              </div>
              <div className="mt-1 min-h-24 flex-1">
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart data={data} margin={{ top: 6, right: 14, bottom: 0, left: 0 }} barCategoryGap="18%">
                    <CartesianGrid vertical={false} stroke={GRID} />
                    <XAxis dataKey="q" tick={tick} tickLine={false} axisLine={false} ticks={data.filter((_, i) => (data.length - 1 - i) % 4 === 0).map((x) => x.q)} interval={0} />
                    <YAxis tick={tick} tickLine={false} axisLine={false} width={42} ticks={yt} interval={0} tickFormatter={(v: number) => `${vn(v * 100, 0)}%`} domain={[bot, top]} />
                    <ReferenceLine y={0} stroke={AXIS} strokeOpacity={0.5} />
                    <Tooltip cursor={{ fill: "rgba(16,185,129,0.06)" }} formatter={(v) => [f(Number(v)), l.name]} />
                    <Line dataKey="na" stroke="none" dot={{ r: 2, fill: AXIS, strokeWidth: 0 }} activeDot={false} isAnimationActive={false} legendType="none" tooltipType="none" />
                    <Bar dataKey="v" name={l.name} maxBarSize={10} isAnimationActive={false}>
                      {data.map((x, i) => (
                        <Cell key={i} fill={(x.v ?? 0) >= 0 ? "#10b981" : "#e11d48"} />
                      ))}
                    </Bar>
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
            </div>
          );
        })}
      </div>
      <p className="mt-2 text-right text-[0.7rem] text-[var(--sm-mut)]">
        <i className="mr-1 inline-block size-1.5 rounded-full align-middle" style={{ background: AXIS }} />
        {foot ?? ""} · mỗi ô một thang riêng
      </p>
    </div>
  );
}

function PieBlock({ items }: { items: { name: string; pct: number | null }[] }) {
  const data = items.filter((x) => x.pct != null && x.pct > 0).map((x) => ({ name: x.name, value: x.pct as number }));
  if (data.length === 0) return <p className="grid h-60 place-items-center text-[0.85rem] text-[var(--sm-mut)]">File gốc chưa có số liệu</p>;
  return (
    <div className="mt-2 flex flex-1 flex-col">
      <div className="relative h-64">
            <img src="/logo-cn-bull.png" alt="" aria-hidden="true" className="pointer-events-none absolute top-1/2 left-1/2 z-10 -translate-x-1/2 -translate-y-1/2 object-contain opacity-[0.09] select-none" style={{ width: 84, height: 84 }} />
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie data={data} dataKey="value" nameKey="name" innerRadius="45%" outerRadius="85%" paddingAngle={1.5} stroke="none" isAnimationActive={false}>
              {data.map((_, i) => (
                <Cell key={i} fill={BAR_COLORS[i % BAR_COLORS.length]} />
              ))}
            </Pie>
            <Tooltip formatter={(v) => `${vn(Number(v) * 100, 1)}%`} />
          </PieChart>
        </ResponsiveContainer>
      </div>
      <ul className="mt-2 space-y-1 text-[0.8rem]">
        {data.map((x, i) => (
          <li key={x.name} className="flex items-center justify-between gap-3">
            <span className="flex min-w-0 items-center gap-1.5 text-[var(--sm-egg2)]">
              <i className="size-2.5 shrink-0 rounded-[3px]" style={{ background: BAR_COLORS[i % BAR_COLORS.length] }} />
              <span className="truncate" title={x.name}>
                {x.name}
              </span>
            </span>
            <b className="tabular-nums text-[var(--sm-egg)]">{vn(x.value * 100, 1)}%</b>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Group({ title, guide, children }: { title: string; guide?: string; children: ReactNode }) {
  return (
    <div className="mt-7">
      <div className="mb-3 flex flex-col gap-1.5 lg:flex-row lg:items-baseline lg:gap-5">
        <h4 className="flex shrink-0 items-center gap-2 text-[1rem] font-semibold text-[var(--sm-gold2)]">
          <span className="h-3.5 w-[3px] rounded-full bg-[var(--sm-gold)]" aria-hidden="true" />
          {title}
        </h4>
        {guide && <p className="text-[0.8rem] leading-relaxed text-[var(--sm-mut)]">{guide}</p>}
      </div>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{children}</div>
    </div>
  );
}

export default function BankDetailSection({ symbol }: { symbol: string }) {
  const [d, setD] = useState<Doc | null>(null);
  const [err, setErr] = useState(false);
  useEffect(() => {
    let off = false;
    setD(null);
    setErr(false);
    fetch(`/data/banks/detail2/${symbol.toUpperCase()}.json`)
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((j: Doc) => !off && setD(j))
      .catch(() => !off && setErr(true));
    return () => {
      off = true;
    };
  }, [symbol]);

  const groups = useMemo(() => (d ? buildGroups(d) : []), [d]);
  // khung quý chung: mặc định 19 quý gần nhất (từ Q1/2022), có số từ Q1/2019
  const [win, setWin] = useState<Win | null>(null);
  const nQ = d?.quarters.length ?? 0;
  useEffect(() => {
    if (nQ) setWin([Math.max(0, nQ - 19), nQ - 1]);
  }, [nQ, symbol]);
  const fallbackA = Math.max(0, nQ - 19);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const w: Win = useMemo(() => win ?? [fallbackA, nQ - 1], [win?.[0], win?.[1], fallbackA, nQ]);
  if (err) return null;
  if (!d) return <div aria-busy="true" className="h-[3400px] animate-pulse rounded-md bg-[var(--ab-skel)] md:h-[2400px] xl:h-[1800px]" />;

  return (
    <section aria-label="Chi tiết ngân hàng" className="mt-2">
      <div className="flex flex-wrap items-end justify-between gap-3 border-b border-[rgba(16,185,129,0.35)] pb-3">
        <div>
          <h3 className="font-display text-[1.2rem] leading-tight text-[var(--sm-egg)]">Chi tiết ngân hàng {symbol}</h3>
          <p className="mt-1 text-[0.85rem] text-[var(--sm-mut)]">
            Đang xem {d.quarters[w[0]]} – {d.quarters[w[1]]} (có số từ {d.quarters[0]}) · kéo ngang trên biểu đồ để dời, lăn chuột để xem dài / ngắn hơn · số liệu theo file phân tích ngành ngân hàng · đường nét đứt là trung bình 16 ngân hàng
          </p>
        </div>
      </div>
      {groups.map((g) => (
        <Group key={g.title} title={g.title} guide={g.guide}>
          {g.charts.map((c) => (
            <ChartCard key={c.title} spec={c} quarters={d.quarters} win={w} setWin={setWin} />
          ))}
        </Group>
      ))}
    </section>
  );
}

// ---------------------------------------------------------------------------------------------
// Danh sách biểu đồ — theo đúng sheet "Chi tiết" (tên, chuỗi, kiểu) và công thức của sheet
// "Dữ liệu Biểu đồ Ngân hàng" (số dòng ghi trong chú thích là dòng của sheet đó).
function buildGroups(d: Doc): { title: string; guide?: string; charts: Spec[] }[] {
  const off = Math.max(0, d.ext.indexOf(d.quarters[0]));
  const R = (n: number): Getter => (i) => d.raw[String(n)]?.v[i + off] ?? null;
  const Rk = (n: number, k: number): Num => d.raw[String(n)]?.v[k] ?? null; // theo chỉ số trong ext
  const NZ = (g: Getter): Getter => (i) => (g(i) === 0 ? null : g(i));
  const C = (name: string): Getter => (i) => d.chung[name]?.[i] ?? null;
  const T = (name: string): Getter => (i) => d.tb[name]?.[i] ?? null;
  const sum = (...gs: Getter[]): Getter => (i) => {
    const v = gs.map((g) => g(i));
    return v.every((x) => x == null) ? null : v.reduce<number>((a, x) => a + (x ?? 0), 0);
  };
  const neg = (g: Getter): Getter => (i) => {
    const v = g(i);
    return v == null ? null : -v;
  };
  const diff = (a: Getter, b: Getter): Getter => (i) => {
    const x = a(i),
      y = b(i);
    return x == null || y == null ? null : x - y;
  };
  // tăng trưởng của dòng gốc: (kỳ này − kỳ so sánh) / kỳ so sánh; k = số quý lùi (1 = QoQ, 4 = YoY), "q4" = cuối năm trước
  const growthRaw = (rows: number[], back: number | "q4"): Getter => (i) => {
    const k = i + off;
    const q = d.ext[k];
    const kb = back === "q4" ? d.ext.indexOf(`Q4 ${Number(q?.slice(3)) - 1}`) : k - back;
    if (kb < 0) return null;
    const now = rows.reduce<number | null>((a, n) => (Rk(n, k) == null ? a : (a ?? 0) + (Rk(n, k) as number)), null);
    const old = rows.reduce<number | null>((a, n) => (Rk(n, kb) == null ? a : (a ?? 0) + (Rk(n, kb) as number)), null);
    return now == null || old == null || old === 0 ? null : (now - old) / old;
  };
  // tăng trưởng chỉ khi có ý nghĩa: quý gốc dương và mức tăng trong ±300% (quý gốc ≤ 0 hoặc quá nhỏ thì bỏ trống)
  const growthOk = (rows: number[], back: number): Getter => {
    const g = growthRaw(rows, back);
    return (i) => {
      const k = i + off;
      const old = rows.reduce<number | null>((a, n) => (Rk(n, k - back) == null ? a : (a ?? 0) + (Rk(n, k - back) as number)), null);
      const v = g(i);
      return v == null || old == null || old <= 0 || Math.abs(v) > 3 ? null : v;
    };
  };
  const vsTb = (title: string, name: string, note?: string): Spec => ({
    title,
    note: note ?? `${title} của ngân hàng so với trung bình ngành`,
    lines: [
      { name: d.symbol, get: C(name), color: "#10b981" },
      { name: "TB ngành", get: T(name), dashed: true },
    ],
  });

  const otherDeposit: Getter = (i) => {
    const t = R(242)(i);
    if (t == null) return null;
    const v = t - ((R(243)(i) ?? 0) + (R(244)(i) ?? 0) + (R(246)(i) ?? 0));
    return Math.abs(v) < 1 ? 0 : v;
  };
  const otherLiab: Getter = (i) => {
    const a = R(3)(i);
    return a == null ? null : a - (R(57)(i) ?? 0) - (R(66)(i) ?? 0);
  };
  const otherSector: Getter = (i) => {
    const xs = ["Cho vay Thương mại (%)", "Cho vay Sản xuất (%)", "Cho vay Xây dựng (%)", "Cho vay Dịch vụ cộng đồng và cá nhân (%)", "Cho vay Bất động sản và tư vấn (%)"].map((n) => C(n)(i));
    const tot = xs.reduce<number>((a, x) => a + (x ?? 0), 0);
    // quý file gốc không có số theo ngành (để 0) thì bỏ trống, không tính thành 100% "ngành khác"
    return tot <= 0 ? null : 1 - tot;
  };

  return [
    {
      title: "Tổng quan tăng trưởng",
      guide: "Huy động, tín dụng, cơ cấu cho vay và các chỉ số chính so với trung bình 16 ngân hàng.",
      charts: [
        { title: "Tăng trưởng huy động", note: "Tiền gửi KH, tiền gửi TCTD, giấy tờ có giá; đường: tăng trưởng tổng huy động so với quý trước", bars: [{ name: "Tiền gửi KH", get: R(57) }, { name: "Tiền gửi TCTD khác", get: R(55) }, { name: "Giấy tờ có giá", get: R(60) }], barMode: "stacked", lines: [{ name: "Tăng trưởng huy động", get: growthRaw([57, 55, 60], 1) }] },
        { title: "Tăng trưởng huy động từng mảng", clip: [-1, 2], note: "So với quý trước", lines: [{ name: "Tiền gửi KH", get: growthRaw([57], 1) }, { name: "Tiền gửi TCTD khác", get: growthRaw([55], 1) }, { name: "Giấy tờ có giá", get: growthRaw([60], 1) }] },
        { title: "Tăng trưởng huy động & tín dụng", note: "Từ đầu năm (YTD)", lines: [{ name: "Tín dụng YTD", get: C("Tăng trưởng tín dụng YTD (%)") }, { name: "Tiền gửi YTD", get: C("Tăng trưởng tiền gửi YTD (%)") }] },
        { title: "Chênh lệch cho vay và tiền gửi KH", note: "Cho vay khách hàng − tiền gửi khách hàng, tỷ đồng", areas: [{ name: "Chênh lệch", get: diff(R(14), R(57)) }], areaMode: "value" },
        { title: "Tăng trưởng tín dụng", note: "Dư nợ cá nhân và doanh nghiệp; đường: tăng trưởng tín dụng YTD", bars: [{ name: "KH cá nhân", get: NZ(R(211)) }, { name: "KH doanh nghiệp", get: NZ(diff(R(206), R(211))) }], barMode: "stacked", lines: [{ name: "Tín dụng YTD", get: C("Tăng trưởng tín dụng YTD (%)") }] },
        { title: "Tỷ trọng cho vay theo nhóm KH", areas: [{ name: "KHCN", get: C("Cho vay KHCN (%)") }, { name: "KHDN", get: C("Cho vay KHDN (%)") }, { name: "KH khác", get: C("Cho vay KH khác (%)") }], areaMode: "percent" },
        { title: "Tỷ trọng cho vay theo thời gian", areas: [{ name: "Ngắn hạn", get: C("Cho vay Ngắn hạn (%)") }, { name: "Trung hạn", get: C("Cho vay Trung hạn (%)") }, { name: "Dài hạn", get: C("Cho vay Dài hạn (%)") }], areaMode: "percent" },
        {
          title: "Tỷ trọng cho vay theo ngành",
          areas: [
            { name: "Ngành khác", get: otherSector },
            { name: "Thương mại", get: C("Cho vay Thương mại (%)") },
            { name: "Sản xuất", get: C("Cho vay Sản xuất (%)") },
            { name: "Xây dựng", get: C("Cho vay Xây dựng (%)") },
            { name: "DV cộng đồng & cá nhân", get: C("Cho vay Dịch vụ cộng đồng và cá nhân (%)") },
            { name: "BĐS & tư vấn", get: C("Cho vay Bất động sản và tư vấn (%)") },
          ],
          areaMode: "percent",
        },
        { title: "Cơ cấu cho vay theo thời hạn", note: "Dư nợ ngắn, trung, dài hạn; đường: LDR", bars: [{ name: "Ngắn hạn", get: R(194) }, { name: "Trung hạn", get: R(195) }, { name: "Dài hạn", get: R(196) }], barMode: "stacked", lines: [{ name: "LDR", get: C("LDR (%)") }] },
        vsTb("LLR", "LLR (%)", "Tỷ lệ bao phủ nợ xấu"),
        vsTb("NPL", "NPL (%)", "Tỷ lệ nợ xấu"),
        vsTb("NIM", "NIM (%)", "Biên lãi thuần"),
        vsTb("CASA", "CASA (%)", "Tỷ lệ tiền gửi không kỳ hạn"),
        vsTb("COF", "COF (%)", "Chi phí vốn"),
        vsTb("CIR", "CIR (%)", "Chi phí hoạt động / tổng thu nhập hoạt động"),
        vsTb("Tăng trưởng tiền gửi", "Tăng trưởng tiền gửi YTD (%)", "Từ đầu năm (YTD)"),
        vsTb("ROA", "ROA (%)"),
        vsTb("ROE", "ROE (%)"),
        vsTb("Tăng trưởng tín dụng", "Tăng trưởng tín dụng YTD (%)", "Từ đầu năm (YTD)"),
        { title: "Biên lãi ròng", note: "NIM, lợi suất tài sản sinh lãi (YOEA), chi phí vốn (COF)", lines: [{ name: "NIM", get: C("NIM (%)") }, { name: "YOEA", get: C("YOEA (%)") }, { name: "COF", get: C("COF (%)") }] },
        { title: "Tăng trưởng thu nhập lãi thuần", clip: [-1, 2], note: "So với cùng quý năm trước", lines: [{ name: "Thu nhập lãi", get: growthRaw([95], 4) }, { name: "Chi phí lãi", get: growthRaw([96], 4) }, { name: "LNST", get: growthRaw([115], 4) }] },
        { title: "Tăng trưởng cho vay theo thời hạn YoY", clip: [-1, 2], note: "So với cùng quý năm trước", lines: [{ name: "Ngắn hạn", get: growthRaw([194], 4) }, { name: "Trung hạn", get: growthRaw([195], 4) }, { name: "Dài hạn", get: growthRaw([196], 4) }] },
        { title: "Tăng trưởng cho vay theo thời hạn YTD", clip: [-1, 2], note: "So với cuối năm trước", lines: [{ name: "Ngắn hạn", get: growthRaw([194], "q4") }, { name: "Trung hạn", get: growthRaw([195], "q4") }, { name: "Dài hạn", get: growthRaw([196], "q4") }] },
      ],
    },
    {
      title: "Nhóm chỉ số hiệu quả so với ngành",
      guide: "Thu nhập, lợi nhuận, chi phí dự phòng và chất lượng nợ.",
      charts: [
        { title: "Thu nhập hoạt động", note: "NII, NonII; đường: tăng trưởng so với cùng kỳ", bars: [{ name: "Lãi thuần (NII)", get: C("Thu nhập lãi thuần (NII)") }, { name: "Ngoài lãi (NonII)", get: C("Thu nhập ngoài lãi (NonII)") }], barMode: "stacked", lines: [{ name: "NII YoY", get: C("Tăng trưởng NII YoY (%)") }, { name: "NonII YoY", get: C("Tăng trưởng NonII YoY (%)") }, { name: "TOI YoY", get: C("Tăng trưởng TOI YoY (%)") }] },
        { title: "Cơ cấu thu nhập hoạt động", note: "Tỷ trọng NII và NonII trong TOI", bars: [{ name: "Lãi thuần (NII)", get: C("Thu nhập lãi thuần (NII)") }, { name: "Ngoài lãi (NonII)", get: C("Thu nhập ngoài lãi (NonII)") }], barMode: "percent" },
        { title: "Thu nhập ngoài lãi", note: "Theo nguồn; đường: tăng trưởng NonII so với cùng kỳ", bars: [{ name: "Dịch vụ", get: R(97) }, { name: "Ngoại hối", get: R(100) }, { name: "Chứng khoán", get: sum(R(101), R(102)) }, { name: "Khác", get: R(103) }], barMode: "stacked", lines: [{ name: "NonII YoY", get: C("Tăng trưởng NonII YoY (%)") }] },
        { title: "Lợi nhuận trước thuế", note: "Chi phí dự phòng, chi phí hoạt động (âm), LNTT, TOI; đường: dự phòng / TOI", bars: [{ name: "Dự phòng", get: R(110) }, { name: "Chi phí HĐ", get: neg(R(325)) }, { name: "LNTT", get: C("Lợi nhuận trước thuế (PBT)") }, { name: "TOI", get: C("Tổng thu nhập hoạt động (TOI)") }], barMode: "clustered", lines: [{ name: "Dự phòng / TOI", get: C("Chi phí dự phòng / TOI (%)") }] },
        {
          title: "Tăng trưởng thu nhập ngoài lãi",
          footNote: "Quý có kỳ gốc ≤ 0 hoặc vượt ±300% được nối thẳng qua",
          note: "Từng nguồn, so với cùng quý năm trước",
          lines: [{ name: "Dịch vụ", get: growthOk([97], 4) }, { name: "Ngoại hối", get: growthOk([100], 4) }, { name: "Chứng khoán", get: growthOk([101, 102], 4) }, { name: "Khác", get: growthOk([103], 4) }],
        },
        { title: "Nợ xấu - NPL", note: "Cột: nợ nhóm 2 và NPL (%); đường: LLR", bars: [{ name: "Nợ nhóm 2", get: C("Nợ nhóm 2 (%)") }, { name: "NPL", get: C("NPL (%)") }], barMode: "stacked", barUnit: "pct", lines: [{ name: "LLR", get: C("LLR (%)") }] },
        { title: "Tỷ lệ nợ xấu hình thành mới", note: "Cột: nợ xấu hình thành mới, trích lập / cho vay; đường: LLR", bars: [{ name: "Nợ xấu mới", get: C("Nợ xấu hình thành mới (%)") }, { name: "Trích lập / cho vay", get: C("Trích lập/Cho vay (%)") }], barMode: "clustered", barUnit: "pct", lines: [{ name: "LLR", get: C("LLR (%)") }] },
        { title: "Cơ cấu nợ", note: "Nợ nhóm 2–5, tỷ đồng", bars: [{ name: "Cần chú ý", get: R(189) }, { name: "Dưới tiêu chuẩn", get: R(190) }, { name: "Nghi ngờ", get: R(191) }, { name: "Có khả năng mất vốn", get: R(192) }], barMode: "stacked" },
        { title: "Tỷ trọng nợ", note: "Nợ nhóm 2–5 trên tổng dư nợ", bars: [{ name: "Nhóm 2", get: C("Nợ nhóm 2 (%)") }, { name: "Dưới tiêu chuẩn", get: C("Nợ dưới tiêu chuẩn (%)") }, { name: "Nghi ngờ", get: C("Nợ nghi ngờ (%)") }, { name: "Có khả năng mất vốn", get: C("Nợ có khả năng mất vốn (%)") }], barMode: "stacked", barUnit: "pct" },
      ],
    },
    {
      title: "Thanh khoản & cân đối bảng cân đối",
      guide: "LDR, cơ cấu tiền gửi, dự phòng, nguồn vốn và tài sản sinh lãi, danh mục đầu tư.",
      charts: [
        vsTb("LDR", "LDR (%)", "Cho vay / tiền gửi"),
        { title: "Tỷ lệ thanh khoản LDR", note: "LDR và SMLR (vốn ngắn hạn cho vay trung dài hạn)", lines: [{ name: "LDR", get: C("LDR (%)") }, { name: "SMLR", get: C("SMLR (%)") }] },
        { title: "Cơ cấu tiền gửi", note: "Theo loại tiền gửi; đường: CASA", bars: [{ name: "Không kỳ hạn", get: R(243) }, { name: "Có kỳ hạn", get: R(244) }, { name: "Ký quỹ", get: R(246) }, { name: "Khác", get: otherDeposit }], barMode: "stacked", lines: [{ name: "CASA", get: C("CASA (%)") }] },
        { title: "Các khoản dự phòng", note: "Số dư dự phòng, tỷ đồng", bars: [{ name: "Cho vay TCTD khác", get: neg(R(9)) }, { name: "CK kinh doanh", get: neg(R(12)) }, { name: "Cho vay KH", get: neg(R(16)) }, { name: "CK đầu tư", get: neg(R(23)) }, { name: "Đầu tư dài hạn", get: neg(R(30)) }], barMode: "stacked" },
        { title: "Cơ cấu nợ phải trả có lãi", note: "Tỷ trọng", areas: [{ name: "Tiền gửi KH", get: R(57) }, { name: "Tiền gửi liên NH", get: R(55) }, { name: "Giấy tờ có giá", get: R(60) }], areaMode: "percent" },
        { title: "Cơ cấu tài sản có lãi", note: "Tỷ trọng", areas: [{ name: "Cho vay KH", get: R(15) }, { name: "Cho vay liên NH", get: R(8) }, { name: "DM đầu tư", get: R(20) }, { name: "TS sinh lãi khác", get: R(7) }], areaMode: "percent" },
        { title: "Cơ cấu danh mục đầu tư", note: "Tỷ trọng trái phiếu", areas: [{ name: "TPCP", get: sum(R(216), R(217)) }, { name: "TCTD", get: R(218) }, { name: "TPDN", get: R(219) }], areaMode: "percent" },
        { title: "Nợ phải trả có lãi", note: "Tỷ đồng", bars: [{ name: "Tiền gửi KH", get: R(57) }, { name: "Tiền gửi liên NH", get: R(55) }, { name: "Giấy tờ có giá", get: R(60) }], barMode: "stacked" },
        { title: "Tài sản có lãi", note: "Tỷ đồng", bars: [{ name: "Cho vay KH", get: R(15) }, { name: "Cho vay liên NH", get: R(8) }, { name: "DM đầu tư", get: R(20) }, { name: "TS sinh lãi khác", get: R(7) }], barMode: "stacked" },
        { title: "Danh mục đầu tư", note: "Tỷ đồng", bars: [{ name: "TPCP", get: sum(R(216), R(217)) }, { name: "TCTD", get: R(218) }, { name: "TPDN", get: R(219) }], barMode: "stacked" },
      ],
    },
    {
      title: "Vốn chủ, nợ phải trả và cơ cấu ngành",
      guide: "Cấu trúc nguồn vốn, cơ cấu cho vay theo ngành (quý gần nhất), trái phiếu đầu tư và vốn cấp 1.",
      charts: [
        { title: "Vốn chủ và nợ phải trả", note: "Tỷ đồng", bars: [{ name: "Tiền gửi KH", get: R(57) }, { name: "Nghĩa vụ phải trả khác", get: otherLiab }, { name: "Vốn chủ sở hữu", get: R(66) }], barMode: "stacked" },
        { title: "Cơ cấu vốn chủ và nợ phải trả", note: "Tỷ trọng", areas: [{ name: "Tiền gửi KH", get: R(57) }, { name: "Nghĩa vụ phải trả khác", get: otherLiab }, { name: "Vốn chủ sở hữu", get: R(66) }], areaMode: "percent" },
        { title: `Cơ cấu ngành chi tiết của ${d.symbol}`, note: "Quý gần nhất, top 3 ngành theo thuyết minh", pie: d.pie.detail },
        { title: `Cơ cấu ngành của ${d.symbol}`, note: "Quý gần nhất, top 3 nhóm ngành", pie: d.pie.main },
        { title: "Dư nợ đầu tư trái phiếu", note: "Tỷ đồng", bars: [{ name: "Trái phiếu", get: C("Dư nợ đầu tư Trái phiếu") }], barMode: "clustered" },
        { title: "Cấu phần vốn cấp 1", note: "Tỷ đồng", bars: [{ name: "Vốn cấp 1", get: C("Cấu phần vốn cấp 1") }], barMode: "clustered" },
        { title: "Tiền gửi của TCTD khác / nợ phải trả", note: "%", bars: [{ name: "TG TCTD / NPT", get: C("Tiền gửi của TCTD khác / Nợ phải trả") }], barMode: "clustered", barUnit: "pct" },
      ],
    },
  ];
}
