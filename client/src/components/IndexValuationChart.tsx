import { useEffect, useMemo, useRef, useState } from "react";
import { CandlestickSeries, ColorType, CrosshairMode, LineSeries, LineStyle, createChart, type IChartApi, type UTCTimestamp } from "lightweight-charts";
import { fetchHistory, fetchIndexValuation } from "../api/client";
import { usePolling } from "../hooks/usePolling";
import { useTheme } from "../hooks/useTheme";

// Định giá VN-Index: nến Nhật VN-Index (khung trên) và P/E, P/B toàn chỉ số theo ngày (Vietcap) ở
// 2 khung dưới, cùng một trục thời gian và một đường dóng — mỗi đại lượng có trục giá riêng, không
// chồng 2 trục y lên nhau. P/E và P/B có đường trung bình của kỳ và 2 đường ±1 độ lệch chuẩn.
// Chỉ mô tả số liệu lịch sử, không phải khuyến nghị mua bán.

const CARD = "rounded-[18px] border border-[var(--sm-line)] bg-[var(--sm-chart)] shadow-[0_1px_2px_rgba(31,43,29,0.04),0_8px_24px_-12px_rgba(31,43,29,0.12)]";
const UP = "#22c55e";
const DOWN = "#ef4444";
const C_PE = "#10b981";
const C_PB = "#ea7a2e";
const C_IDX = "#0f766e";

const RANGES = [
  { id: "1", label: "1N", years: 1 },
  { id: "3", label: "3N", years: 3 },
  { id: "5", label: "5N", years: 5 },
  { id: "10", label: "10N", years: 10 },
] as const;
type R = (typeof RANGES)[number]["id"];

const vn = (n: number, d = 1) => n.toLocaleString("vi-VN", { minimumFractionDigits: d, maximumFractionDigits: d });
const dmy = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
const ictDay = (t: string) => new Date(Date.parse(t) + 7 * 3600_000).toISOString().slice(0, 10);
const ts = (d: string) => Math.floor(Date.parse(`${d}T00:00:00Z`) / 1000) as UTCTimestamp;

const fetchValuation = () => fetchIndexValuation("VNINDEX");

function stats(vals: number[]) {
  if (vals.length === 0) return null;
  const mean = vals.reduce((a, v) => a + v, 0) / vals.length;
  const sd = Math.sqrt(vals.reduce((a, v) => a + (v - mean) ** 2, 0) / vals.length);
  const cur = vals[vals.length - 1];
  const pct = (vals.filter((v) => v <= cur).length / vals.length) * 100;
  return { mean, sd, cur, pct };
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

interface Row {
  d: string;
  o: number | null;
  h: number | null;
  l: number | null;
  c: number | null;
  pe: number | null;
  pb: number | null;
}

export default function IndexValuationChart() {
  const [range, setRange] = useState<R>("3");
  const { theme } = useTheme();
  const box = useRef<HTMLDivElement>(null);
  const legend = useRef<HTMLDivElement>(null);
  const val = usePolling(fetchValuation, [], 6 * 3600_000);
  const years = RANGES.find((r) => r.id === range)!.years;
  const idx = usePolling(() => fetchHistory("VNINDEX", years > 5 ? "MAX" : "5Y"), [years > 5], 3600_000);

  const rows = useMemo<Row[]>(() => {
    const from = new Date(Date.now() - years * 365.25 * 86400_000).toISOString().slice(0, 10);
    const im = new Map<string, { o: number; h: number; l: number; c: number }>();
    for (const p of idx.data?.points ?? []) if (p.close > 0) im.set(ictDay(p.time), { o: p.open || p.close, h: p.high || p.close, l: p.low || p.close, c: p.close });
    const vm = new Map((val.data ?? []).map((p) => [p.d, p] as const));
    const days = [...new Set([...im.keys(), ...vm.keys()])].filter((d) => d >= from).sort();
    return days.map((d) => {
      const i = im.get(d);
      const v = vm.get(d);
      return { d, o: i?.o ?? null, h: i?.h ?? null, l: i?.l ?? null, c: i?.c ?? null, pe: v?.pe ?? null, pb: v?.pb ?? null };
    });
  }, [val.data, idx.data, years]);

  const pe = stats(rows.map((r) => r.pe).filter((v): v is number => v != null));
  const pb = stats(rows.map((r) => r.pb).filter((v): v is number => v != null));
  const lastIdx = [...rows].reverse().find((r) => r.c != null);
  const lastVal = [...rows].reverse().find((r) => r.pe != null);

  useEffect(() => {
    if (!box.current || rows.length === 0) return;
    const dark = theme === "dark";
    const grid = dark ? "#1f2b27" : "#eef2f0";
    const chart: IChartApi = createChart(box.current, {
      layout: { attributionLogo: false, background: { type: ColorType.Solid, color: "transparent" }, textColor: dark ? "#8fa89c" : "#64748b", fontSize: 11, panes: { separatorColor: dark ? "#24332d" : "#e2e8f0" } },
      grid: { vertLines: { visible: false }, horzLines: { color: grid } },
      rightPriceScale: { borderVisible: false },
      timeScale: { borderVisible: false, lockVisibleTimeRangeOnResize: true },
      crosshair: { mode: CrosshairMode.Magnet },
      localization: { locale: "vi-VN", priceFormatter: (p: number) => vn(p, Math.abs(p) < 100 ? 2 : 0) },
      width: box.current.clientWidth,
      height: 460,
    });

    const candles = chart.addSeries(
      CandlestickSeries,
      { upColor: UP, downColor: DOWN, borderUpColor: UP, borderDownColor: DOWN, wickUpColor: UP, wickDownColor: DOWN, priceLineVisible: false, priceFormat: { type: "price", precision: 2, minMove: 0.01 } },
      0,
    );
    candles.setData(rows.filter((r) => r.c != null).map((r) => ({ time: ts(r.d), open: r.o!, high: r.h!, low: r.l!, close: r.c! })));

    const band = (s: ReturnType<typeof stats>, series: ReturnType<IChartApi["addSeries"]>, color: string, d: number) => {
      if (!s) return;
      series.createPriceLine({ price: s.mean, color, lineWidth: 1, lineStyle: LineStyle.Dashed, axisLabelVisible: true, title: "TB" });
      series.createPriceLine({ price: s.mean + s.sd, color, lineWidth: 1, lineStyle: LineStyle.Dotted, axisLabelVisible: false, title: "+1σ" });
      series.createPriceLine({ price: s.mean - s.sd, color, lineWidth: 1, lineStyle: LineStyle.Dotted, axisLabelVisible: false, title: "−1σ" });
      void d;
    };
    const peS = chart.addSeries(LineSeries, { color: C_PE, lineWidth: 2, priceLineVisible: false, priceFormat: { type: "price", precision: 1, minMove: 0.1 } }, 1);
    peS.setData(rows.filter((r) => r.pe != null).map((r) => ({ time: ts(r.d), value: r.pe! })));
    band(pe, peS, C_PE, 1);
    const pbS = chart.addSeries(LineSeries, { color: C_PB, lineWidth: 2, priceLineVisible: false, priceFormat: { type: "price", precision: 2, minMove: 0.01 } }, 2);
    pbS.setData(rows.filter((r) => r.pb != null).map((r) => ({ time: ts(r.d), value: r.pb! })));
    band(pb, pbS, C_PB, 2);

    const panes = chart.panes();
    panes[0]?.setStretchFactor(0.5);
    panes[1]?.setStretchFactor(0.25);
    panes[2]?.setStretchFactor(0.25);
    chart.timeScale().fitContent();

    // chú thích theo đường dóng: ngày, OHLC, P/E, P/B
    const byTime = new Map(rows.map((r) => [ts(r.d), r] as const));
    const setLegend = (r: Row | undefined) => {
      if (!legend.current || !r) return;
      const chg = r.c != null && r.o != null ? r.c - r.o : 0;
      legend.current.innerHTML =
        `<b>${dmy(r.d)}</b>` +
        (r.c != null
          ? ` · VN-Index <span style="color:${chg >= 0 ? UP : DOWN}">M ${vn(r.o!, 2)} · C ${vn(r.h!, 2)} · T ${vn(r.l!, 2)} · Đ ${vn(r.c, 2)}</span>`
          : "") +
        (r.pe != null ? ` · <span style="color:${C_PE}">P/E ${vn(r.pe, 2)}</span>` : "") +
        (r.pb != null ? ` · <span style="color:${C_PB}">P/B ${vn(r.pb, 2)}</span>` : "");
    };
    setLegend(rows[rows.length - 1]);
    chart.subscribeCrosshairMove((p) => setLegend(p.time ? byTime.get(p.time as UTCTimestamp) : rows[rows.length - 1]));

    const ro = new ResizeObserver(() => box.current && chart.applyOptions({ width: box.current.clientWidth }));
    ro.observe(box.current);
    return () => {
      ro.disconnect();
      chart.remove();
    };
  }, [rows, theme, pe?.mean, pb?.mean]);

  const loading = (val.loading && !val.data) || (idx.loading && !idx.data);

  return (
    <section className={`${CARD} p-5`} aria-label="Định giá VN-Index">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="text-[1.2rem] text-[var(--sm-egg)]">Định giá VN-Index</h2>
          <p className="mt-0.5 text-[0.8rem] text-[var(--sm-mut)]">
            Nến ngày VN-Index, P/E và P/B toàn chỉ số{lastVal ? ` đến ${dmy(lastVal.d)}` : ""}. Nét đứt là trung bình của kỳ, chấm là ±1 độ lệch chuẩn.
          </p>
        </div>
        <Seg value={range} onChange={setRange} />
      </div>

      {val.error && !val.data ? (
        <p className="grid h-[460px] place-items-center text-[0.9rem] text-[var(--sm-mut)]">Chưa tải được số liệu định giá</p>
      ) : loading ? (
        <div className="mt-4 h-[460px] animate-pulse rounded-xl bg-[var(--ab-skel)]" />
      ) : (
        <div className="mt-4 grid gap-6 lg:grid-cols-[minmax(0,1fr)_16rem]">
          <div className="min-w-0">
            <div ref={legend} className="mb-2 min-h-[1.25rem] text-[0.8rem] text-[var(--sm-egg2)] tabular-nums" />
            <div className="relative">
              <div ref={box} className="w-full" />
              <span className="pointer-events-none absolute top-1 left-1 text-[0.75rem] font-semibold text-[var(--sm-mut)]">VN-Index</span>
              <span className="pointer-events-none absolute left-1 text-[0.75rem] font-semibold" style={{ top: 220, color: C_PE }}>
                P/E
              </span>
              <span className="pointer-events-none absolute left-1 text-[0.75rem] font-semibold" style={{ top: 328, color: C_PB }}>
                P/B
              </span>
            </div>
          </div>
          <div className="flex flex-row flex-wrap gap-6 lg:flex-col lg:border-l lg:border-[var(--sm-line)] lg:pl-6">
            {lastIdx?.c != null && (
              <div className="min-w-[10rem]">
                <p className="flex items-center gap-1.5 text-[0.8rem] text-[var(--sm-egg2)]">
                  <i className="w-3 border-t-2" style={{ borderColor: C_IDX }} />
                  VN-Index
                </p>
                <p className="text-[1.35rem] leading-tight font-semibold text-[var(--sm-egg)] tabular-nums">{vn(lastIdx.c, 2)}</p>
                <p className="text-[0.78rem] text-[var(--sm-mut)] tabular-nums">ngày {dmy(lastIdx.d)}</p>
              </div>
            )}
            <Kpi label="P/E" color={C_PE} s={pe} d={1} />
            <Kpi label="P/B" color={C_PB} s={pb} d={2} />
          </div>
        </div>
      )}
      <p className="mt-3 text-[0.75rem] text-[var(--sm-mut)]">Nguồn: Vietcap (P/E, P/B toàn chỉ số), KBS (nến VN-Index). Chỉ mô tả số liệu lịch sử, không phải khuyến nghị mua bán.</p>
    </section>
  );
}
