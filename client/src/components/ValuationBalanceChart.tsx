import { useEffect, useMemo, useState } from "react";
import {
  Area,
  ComposedChart,
  Line,
  ReferenceArea,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { fetchValuationBalance, type ValuationBalanceResult } from "../api/client";

// Màu theo theme Sơn mài (nền lacquer tối, chữ eggshell, nhấn vàng).
const C_EP = "#8fb8d6"; // E/P VN-Index — xanh nhạt
const C_EX = "#e6c878"; // E/P trừ Vingroup — vàng
const C_RATE = "#ff6b5e"; // lãi suất huy động — đỏ
const C_UP = "#4fd18b"; // biên an toàn dương
const C_DN = "#ff6b5e"; // biên an toàn âm

const YEAR_MS = 365 * 24 * 3600 * 1000;

// Làm mượt chuỗi bằng trung bình trượt có tâm (bỏ qua giá trị thiếu).
function smooth(vals: Array<number | null>, half = 4): Array<number | null> {
  return vals.map((_, i) => {
    let sum = 0;
    let n = 0;
    for (let j = Math.max(0, i - half); j <= Math.min(vals.length - 1, i + half); j++) {
      const v = vals[j];
      if (v != null && Number.isFinite(v)) {
        sum += v;
        n++;
      }
    }
    return n ? sum / n : null;
  });
}

const pct = (v: number | null | undefined, d = 1) =>
  v == null || !Number.isFinite(v) ? "—" : `${v.toFixed(d).replace(".", ",")}%`;
const pts = (v: number | null | undefined, d = 1) =>
  v == null || !Number.isFinite(v) ? "—" : `${v >= 0 ? "" : "−"}${Math.abs(v).toFixed(d).replace(".", ",")}`;

type Row = {
  t: number;
  epIndex: number | null;
  epExVingroup: number | null;
  rate: number | null;
  spread: number | null;
};

function Stat({ label, value, color }: { label: string; value: string; color?: string }) {
  return (
    <div className="min-w-[5.5rem]">
      <div className="text-[0.78rem] text-[var(--sm-mut)]">{label}</div>
      <div className="font-display text-[1.45rem] leading-tight" style={{ color: color ?? "var(--sm-egg)" }}>
        {value}
      </div>
    </div>
  );
}

const RANGES: Array<{ key: string; years: number | null }> = [
  { key: "1N", years: 1 },
  { key: "3N", years: 3 },
  { key: "5N", years: 5 },
  { key: "Tất cả", years: null },
];
const DEFAULT_RANGE = "5N";

export default function ValuationBalanceChart() {
  const [data, setData] = useState<ValuationBalanceResult | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [rangeKey, setRangeKey] = useState<string>(DEFAULT_RANGE);

  useEffect(() => {
    let alive = true;
    fetchValuationBalance()
      .then((d) => alive && setData(d))
      .catch((e) => alive && setErr(e?.message ?? "Không tải được dữ liệu"));
    return () => {
      alive = false;
    };
  }, []);

  const rows = useMemo<Row[]>(() => {
    if (!data) return [];
    const ep = smooth(data.points.map((p) => p.epIndex));
    const ex = smooth(data.points.map((p) => p.epExVingroup));
    const spreadRaw = data.points.map((p, i) =>
      ep[i] != null && p.rate != null ? (ep[i] as number) - p.rate : null
    );
    const sp = smooth(spreadRaw);
    return data.points.map((p, i) => ({
      t: new Date(p.date + "T00:00:00+07:00").getTime(),
      epIndex: ep[i],
      epExVingroup: ex[i],
      rate: p.rate,
      spread: sp[i],
    }));
  }, [data]);

  // Cửa sổ thời gian đang xem [t0, t1].
  const [t0All, t1] = useMemo(() => {
    if (!rows.length) return [0, 1];
    return [rows[0].t, rows[rows.length - 1].t];
  }, [rows]);
  const years = RANGES.find((r) => r.key === rangeKey)?.years ?? null;
  const t0 = years == null ? t0All : Math.max(t0All, t1 - years * YEAR_MS);

  // Khoảng "tiền đắt" (lãi suất > E/P), gộp đoạn gần nhau, bỏ đoạn quá ngắn.
  const dangerBands = useMemo(() => {
    const MERGE_GAP = 22;
    const MIN_LEN = 6;
    const runs: Array<[number, number]> = [];
    let s: number | null = null;
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      const danger = r.rate != null && r.epIndex != null && r.rate > r.epIndex;
      if (danger && s == null) s = i;
      if (!danger && s != null) {
        runs.push([s, i - 1]);
        s = null;
      }
    }
    if (s != null) runs.push([s, rows.length - 1]);
    const merged: Array<[number, number]> = [];
    for (const run of runs) {
      const prev = merged[merged.length - 1];
      if (prev && run[0] - prev[1] <= MERGE_GAP) prev[1] = run[1];
      else merged.push([...run] as [number, number]);
    }
    return merged
      .filter(([a, b]) => b - a >= MIN_LEN)
      .map(([a, b]) => [rows[a].t, rows[b].t] as [number, number]);
  }, [rows]);

  const spreadZero = useMemo(() => {
    const vals = rows.filter((r) => r.t >= t0 && r.t <= t1).map((r) => r.spread).filter((v): v is number => v != null);
    if (!vals.length) return 0.5;
    const max = Math.max(...vals, 0.01);
    const min = Math.min(...vals, -0.01);
    return max / (max - min);
  }, [rows, t0, t1]);

  const yearTicks = useMemo(() => {
    const out: number[] = [];
    const y0 = new Date(t0).getFullYear();
    const y1 = new Date(t1).getFullYear();
    for (let y = y0; y <= y1; y++) out.push(new Date(`${y}-01-01T00:00:00+07:00`).getTime());
    return out;
  }, [t0, t1]);
  const yearTick = (t: number) => new Date(t).getFullYear().toString();

  if (err) {
    return (
      <div className="rounded-md border border-[var(--sm-line)] bg-[var(--sm-panel)] p-6 text-[0.95rem] text-[var(--sm-egg2)]">
        Chưa tải được bàn cân định giá: {err}
      </div>
    );
  }
  if (!data) {
    return (
      <div className="rounded-md border border-[var(--sm-line)] bg-[var(--sm-panel)] p-6 text-[0.95rem] text-[var(--sm-mut)]">
        Đang tải dữ liệu định giá…
      </div>
    );
  }

  const L = data.latest;

  return (
    <div className="rounded-md border border-[var(--sm-line)] bg-[var(--sm-panel)] p-5 sm:p-6">
      {/* Hàng chỉ số + nút chọn khoảng */}
      <div className="mb-4 flex flex-wrap items-start justify-between gap-x-8 gap-y-3">
        <div className="flex gap-1.5">
          {RANGES.map((r) => (
            <button
              key={r.key}
              type="button"
              onClick={() => setRangeKey(r.key)}
              className={`rounded-md border px-2.5 py-1 text-[0.82rem] transition ${
                rangeKey === r.key
                  ? "border-[var(--sm-gold)] text-[var(--sm-gold2)]"
                  : "border-[var(--sm-line)] text-[var(--sm-mut)] hover:text-[var(--sm-egg2)]"
              }`}
            >
              {r.key}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-start justify-end gap-x-8 gap-y-3">
          <Stat label="E/P VN-Index" value={pct(L.epIndex)} color={C_EP} />
          <Stat label="E/P trừ Vingroup" value={pct(L.epExVingroup)} color={C_EX} />
          <Stat label="Lãi suất" value={pct(L.rate)} color={C_RATE} />
          <Stat label="Chênh lệch" value={pts(L.spread)} color={(L.spread ?? 0) >= 0 ? C_UP : C_DN} />
        </div>
      </div>

      {/* Chú giải */}
      <div className="mb-2 flex flex-wrap items-center gap-x-5 gap-y-1 text-[0.82rem] text-[var(--sm-egg2)]">
        <Legend color={C_EP} text="Tỷ suất thu nhập E/P VN-Index (1 / P/E trượt 4 quý)" />
        <Legend color={C_EX} text="E/P VN-Index không gồm Vingroup" />
        <Legend color={C_RATE} text="Lãi suất huy động 6–12 tháng NHTMCP" />
        <span className="flex items-center gap-1.5">
          <span className="inline-block h-3 w-4 rounded-sm" style={{ background: "rgba(255,107,94,0.16)" }} />
          Vùng &quot;tiền đắt&quot; (lãi suất &gt; E/P)
        </span>
      </div>

      {/* Panel chính */}
      <ResponsiveContainer width="100%" height={340}>
        <ComposedChart data={rows} margin={{ top: 8, right: 56, bottom: 0, left: 4 }}>
          <XAxis
            dataKey="t"
            type="number"
            domain={[t0, t1]}
            allowDataOverflow
            ticks={yearTicks}
            tickFormatter={yearTick}
            tick={{ fill: "var(--sm-mut)", fontSize: 12 }}
            axisLine={{ stroke: "var(--sm-line)" }}
            tickLine={false}
          />
          <YAxis
            domain={[4, "auto"]}
            tickFormatter={(v) => `${v}%`}
            tick={{ fill: "var(--sm-mut)", fontSize: 12 }}
            axisLine={false}
            tickLine={false}
            width={44}
          />
          {dangerBands.map(([x1, x2], i) => (
            <ReferenceArea key={i} x1={x1} x2={x2} fill="rgba(255,107,94,0.14)" stroke="none" />
          ))}
          <Tooltip content={<MainTip />} />
          <Line type="monotone" dataKey="rate" stroke={C_RATE} strokeWidth={2} dot={false} connectNulls isAnimationActive={false} />
          <Line type="monotone" dataKey="epExVingroup" stroke={C_EX} strokeWidth={1.6} dot={false} connectNulls isAnimationActive={false} />
          <Line type="monotone" dataKey="epIndex" stroke={C_EP} strokeWidth={1.8} dot={false} connectNulls isAnimationActive={false} />
        </ComposedChart>
      </ResponsiveContainer>

      {/* Panel chênh lệch — cùng cửa sổ thời gian */}
      <div className="mt-3 mb-1 flex items-center justify-between text-[0.82rem] text-[var(--sm-egg2)]">
        <span>Chênh lệch E/P − lãi suất (điểm %)</span>
        <span className="flex flex-wrap gap-x-4">
          <Legend color={C_UP} text="Biên an toàn dương (E/P &gt; lãi suất)" />
          <Legend color={C_DN} text="Biên an toàn âm (lãi suất &gt; E/P)" />
        </span>
      </div>
      <ResponsiveContainer width="100%" height={150}>
        <ComposedChart data={rows} margin={{ top: 4, right: 56, bottom: 0, left: 4 }}>
          <defs>
            <linearGradient id="sm-spread" x1="0" y1="0" x2="0" y2="1">
              <stop offset={0} stopColor={C_UP} stopOpacity={0.55} />
              <stop offset={spreadZero} stopColor={C_UP} stopOpacity={0.08} />
              <stop offset={spreadZero} stopColor={C_DN} stopOpacity={0.08} />
              <stop offset={1} stopColor={C_DN} stopOpacity={0.5} />
            </linearGradient>
          </defs>
          <XAxis
            dataKey="t"
            type="number"
            domain={[t0, t1]}
            allowDataOverflow
            ticks={yearTicks}
            tickFormatter={yearTick}
            tick={{ fill: "var(--sm-mut)", fontSize: 12 }}
            axisLine={{ stroke: "var(--sm-line)" }}
            tickLine={false}
          />
          <YAxis tick={{ fill: "var(--sm-mut)", fontSize: 12 }} axisLine={false} tickLine={false} width={44} />
          <ReferenceLine y={0} stroke="var(--sm-line)" />
          <Tooltip content={<SpreadTip />} />
          <Area type="monotone" dataKey="spread" stroke="#c9d6c2" strokeWidth={1} fill="url(#sm-spread)" connectNulls isAnimationActive={false} />
        </ComposedChart>
      </ResponsiveContainer>

      <p className="mt-4 text-[0.76rem] leading-relaxed text-[var(--sm-mut)]">
        Mặc định hiển thị 5 năm gần nhất — bấm 1N/3N/5N/Tất cả để xem khoảng khác. {data.note} E/P cập nhật từ VNDirect
        theo phiên{L.asOf ? ` (mới nhất ${dmy(L.asOf)})` : ""}; lãi suất huy động tổng hợp từ SSI Research
        {data.rateAsOf ? `, đến ${data.rateAsOf}` : ""}.
      </p>
    </div>
  );
}

function Legend({ color, text }: { color: string; text: string }) {
  return (
    <span className="flex items-center gap-1.5">
      <span className="inline-block h-[3px] w-5 rounded-full" style={{ background: color }} />
      {text}
    </span>
  );
}

function dmy(iso: string) {
  const d = new Date(iso);
  return `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}/${d.getFullYear()}`;
}

function MainTip({ active, payload, label }: any) {
  if (!active || !payload?.length) return null;
  const get = (k: string) => payload.find((p: any) => p.dataKey === k)?.value as number | null | undefined;
  return (
    <div className="rounded-md border border-[var(--sm-line)] bg-[var(--sm-lac1)] px-3 py-2 text-[0.82rem] text-[var(--sm-egg)] shadow-lg">
      <div className="mb-1 text-[var(--sm-mut)]">{dmy(new Date(label).toISOString())}</div>
      <Trow c={C_EP} t="E/P VN-Index" v={pct(get("epIndex"))} />
      <Trow c={C_EX} t="E/P trừ Vingroup" v={pct(get("epExVingroup"))} />
      <Trow c={C_RATE} t="Lãi suất" v={pct(get("rate"))} />
    </div>
  );
}
function SpreadTip({ active, payload, label }: any) {
  if (!active || !payload?.length) return null;
  const v = payload[0]?.value as number | null | undefined;
  return (
    <div className="rounded-md border border-[var(--sm-line)] bg-[var(--sm-lac1)] px-3 py-2 text-[0.82rem] text-[var(--sm-egg)] shadow-lg">
      <div className="mb-1 text-[var(--sm-mut)]">{dmy(new Date(label).toISOString())}</div>
      <Trow c={(v ?? 0) >= 0 ? C_UP : C_DN} t="Chênh lệch" v={pts(v)} />
    </div>
  );
}
function Trow({ c, t, v }: { c: string; t: string; v: string }) {
  return (
    <div className="flex items-center justify-between gap-4">
      <span className="flex items-center gap-1.5">
        <span className="inline-block h-[3px] w-4 rounded-full" style={{ background: c }} />
        {t}
      </span>
      <span className="font-display tabular-nums">{v}</span>
    </div>
  );
}
