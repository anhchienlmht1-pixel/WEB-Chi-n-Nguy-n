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

// Ô P/E hoặc P/B: giá trị hiện tại, trung bình kỳ và thanh vị trí trong kỳ (thấp nhất → cao nhất)
function Gauge({ label, color, s, d }: { label: string; color: string; s: ReturnType<typeof stats>; d: number }) {
  if (!s) return null;
  const z = s.sd > 0 ? (s.cur - s.mean) / s.sd : 0;
  const pos = s.max > s.min ? ((s.cur - s.min) / (s.max - s.min)) * 100 : 50;
  const mpos = s.max > s.min ? ((s.mean - s.min) / (s.max - s.min)) * 100 : 50;
  return (
    <div className="rounded-xl border border-[var(--sm-line)] p-4">
      <p className="flex items-center justify-between text-[0.8rem] text-[var(--sm-egg2)]">
        <span className="flex items-center gap-1.5">
          <i className="size-2.5 rounded-full" style={{ background: color }} />
          {label} toàn chỉ số
        </span>
        <span className="text-[var(--sm-mut)] tabular-nums">TB kỳ {vn(s.mean, d)}</span>
      </p>
      <p className="mt-0.5 flex items-baseline gap-2">
        <span className="text-[1.5rem] leading-tight font-semibold text-[var(--sm-egg)] tabular-nums">{vn(s.cur, d)}</span>
        <span className="text-[0.85rem] text-[var(--sm-egg2)] tabular-nums">
          {z >= 0 ? "+" : "−"}
          {vn(Math.abs(z), 1)}σ so với TB
        </span>
      </p>
      <div className="relative mt-3 h-1.5 rounded-full" style={{ background: `color-mix(in srgb, ${color} 18%, transparent)` }}>
        <span className="absolute top-1/2 h-3 w-px -translate-y-1/2 bg-[var(--sm-mut)]" style={{ left: `${mpos}%` }} title="Trung bình kỳ" />
        <span className="absolute top-1/2 size-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-[var(--sm-panel)]" style={{ left: `${pos}%`, background: color }} />
      </div>
      <p className="mt-1.5 flex justify-between text-[0.74rem] text-[var(--sm-mut)] tabular-nums">
        <span>thấp nhất {vn(s.min, d)}</span>
        <span>cao hơn {vn(s.pct, 0)}% số phiên</span>
        <span>cao nhất {vn(s.max, d)}</span>
      </p>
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
  const firstIdx = rows.find((r) => r.c != null);
  const chgPct = firstIdx?.c && lastIdx?.c ? (lastIdx.c / firstIdx.c - 1) * 100 : null;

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
      height: 520,
    });

    const candles = chart.addSeries(
      CandlestickSeries,
      { upColor: UP, downColor: DOWN, borderUpColor: UP, borderDownColor: DOWN, wickUpColor: UP, wickDownColor: DOWN, priceLineVisible: false, priceFormat: { type: "price", precision: 2, minMove: 0.01 } },
      0,
    );
    candles.setData(rows.filter((r) => r.c != null).map((r) => ({ time: ts(r.d), open: r.o!, high: r.h!, low: r.l!, close: r.c! })));

    const band = (s: ReturnType<typeof stats>, series: ReturnType<IChartApi["addSeries"]>, _color: string, d: number) => {
      if (!s) return;
      series.createPriceLine({ price: s.mean, color: dark ? "#8fa89c" : "#94a3b8", lineWidth: 1, lineStyle: LineStyle.Dashed, axisLabelVisible: true, title: "TB kỳ" });
      void d;
    };
    const peS = chart.addSeries(LineSeries, { color: C_PE, lineWidth: 2, priceLineVisible: false, priceFormat: { type: "price", precision: 1, minMove: 0.1 } }, 1);
    peS.setData(rows.filter((r) => r.pe != null).map((r) => ({ time: ts(r.d), value: r.pe! })));
    band(pe, peS, C_PE, 1);
    const pbS = chart.addSeries(LineSeries, { color: C_PB, lineWidth: 2, priceLineVisible: false, priceFormat: { type: "price", precision: 2, minMove: 0.01 } }, 2);
    pbS.setData(rows.filter((r) => r.pb != null).map((r) => ({ time: ts(r.d), value: r.pb! })));
    band(pb, pbS, C_PB, 2);

    const panes = chart.panes();
    panes[0]?.setStretchFactor(0.56);
    panes[1]?.setStretchFactor(0.22);
    panes[2]?.setStretchFactor(0.22);
    chart.timeScale().fitContent();

    // nhãn từng khung (tên + giá trị tại đường dóng) gắn thẳng vào khung của biểu đồ
    const tags: HTMLSpanElement[] = [];
    requestAnimationFrame(() => {
      chart.panes().forEach((pane, i) => {
        const el = pane.getHTMLElement();
        if (!el) return;
        if (getComputedStyle(el).position === "static") el.style.position = "relative";
        const tag = document.createElement("span");
        tag.style.cssText = `position:absolute;left:8px;top:6px;z-index:3;pointer-events:none;font-size:12px;font-weight:600;padding:2px 8px;border-radius:999px;background:${dark ? "rgba(17,24,22,.85)" : "rgba(255,255,255,.9)"};box-shadow:0 0 0 1px ${dark ? "#24332d" : "#e2e8f0"};color:${dark ? "#d7e2dc" : "#334155"}`;
        el.appendChild(tag);
        tags[i] = tag;
      });
      setLegend(rows[rows.length - 1]);
    });

    // chú thích theo đường dóng: ngày, OHLC, P/E, P/B
    const byTime = new Map(rows.map((r) => [ts(r.d), r] as const));
    const setLegend = (r: Row | undefined) => {
      if (!r) return;
      const up = r.c != null && r.o != null && r.c >= r.o;
      if (tags[0]) tags[0].innerHTML = `VN-Index <span style="color:${r.c != null ? (up ? UP : DOWN) : "inherit"}">${r.c != null ? vn(r.c, 2) : "—"}</span> <span style="font-weight:400;opacity:.7">${dmy(r.d)}${r.c != null ? ` · M ${vn(r.o!, 2)} · C ${vn(r.h!, 2)} · T ${vn(r.l!, 2)}` : ""}</span>`;
      if (tags[1]) tags[1].innerHTML = `P/E <span style="color:${C_PE}">${r.pe != null ? vn(r.pe, 2) : "—"}</span>`;
      if (tags[2]) tags[2].innerHTML = `P/B <span style="color:${C_PB}">${r.pb != null ? vn(r.pb, 2) : "—"}</span>`;
    };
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
            Nến ngày VN-Index cùng P/E, P/B toàn chỉ số{lastVal ? ` đến ${dmy(lastVal.d)}` : ""}. Nét đứt là mức trung bình của kỳ đang xem.
          </p>
        </div>
        <Seg value={range} onChange={setRange} />
      </div>

      {val.error && !val.data ? (
        <p className="grid h-[620px] place-items-center text-[0.9rem] text-[var(--sm-mut)]">Chưa tải được số liệu định giá</p>
      ) : loading ? (
        <div className="mt-4 h-[620px] animate-pulse rounded-xl bg-[var(--ab-skel)]" />
      ) : (
        <>
          <div className="mt-4 grid gap-3 md:grid-cols-3">
            <div className="rounded-xl border border-[var(--sm-line)] p-4">
              <p className="text-[0.8rem] text-[var(--sm-egg2)]">VN-Index</p>
              <p className="mt-0.5 flex items-baseline gap-2">
                <span className="text-[1.5rem] leading-tight font-semibold text-[var(--sm-egg)] tabular-nums">{lastIdx?.c != null ? vn(lastIdx.c, 2) : "—"}</span>
                {chgPct != null && (
                  <span className="text-[0.9rem] font-semibold tabular-nums" style={{ color: chgPct >= 0 ? UP : DOWN }}>
                    {chgPct >= 0 ? "+" : "−"}
                    {vn(Math.abs(chgPct), 1)}%
                  </span>
                )}
              </p>
              <p className="mt-1 text-[0.78rem] text-[var(--sm-mut)]">
                {RANGES.find((r) => r.id === range)!.label.replace("N", " năm")} qua{lastIdx ? ` · đến ${dmy(lastIdx.d)}` : ""}
              </p>
            </div>
            <Gauge label="P/E" color={C_PE} s={pe} d={1} />
            <Gauge label="P/B" color={C_PB} s={pb} d={2} />
          </div>
          <div ref={box} className="mt-4 w-full" />
        </>
      )}
      <p className="mt-3 text-[0.75rem] text-[var(--sm-mut)]">Nguồn: Vietcap (P/E, P/B toàn chỉ số), KBS (nến VN-Index). Chỉ mô tả số liệu lịch sử, không phải khuyến nghị mua bán.</p>
    </section>
  );
}
