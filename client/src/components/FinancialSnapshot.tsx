import { useEffect, useMemo, useState } from "react";
import { LineChart as LineChartIcon } from "lucide-react";
import { usePolling } from "../hooks/usePolling";
import { fetchFinancials } from "../api/client";
import { buildQuarterlySeries, last, type QuarterRow } from "../utils/financialSeries";
import { formatPercent } from "../utils/format";
import { ChartCard, type Spec, type Win } from "./BankDetailSection";

const WINDOW = 12; // mặc định xem 12 quý gần nhất, kéo ngang để xem các quý cũ hơn

function fmtBn(v: number | null): string {
  return v == null ? "—" : v.toLocaleString("vi-VN", { maximumFractionDigits: Math.abs(v) >= 100 ? 0 : 1 });
}

function fmtPct(v: number | null): string {
  return v == null ? "—" : formatPercent(v);
}

function fmtRatio(v: number | null): string {
  return v == null ? "—" : v.toLocaleString("vi-VN", { maximumFractionDigits: 2 });
}

// Tăng tốc / giảm tốc: so tăng trưởng LNST YoY quý này với quý trước (không phải so lợi nhuận tuyệt đối).
function profitTrend(rows: QuarterRow[], i: number): { label: string; className: string } | null {
  if (i === 0) return null;
  const cur = rows[i].yoyProfitPct;
  const prev = rows[i - 1].yoyProfitPct;
  if (cur == null || prev == null) return null;
  if (cur > prev) return { label: "Tăng tốc ▲", className: "up" };
  if (cur < prev) return { label: "Giảm tốc ▼", className: "down" };
  return { label: "Đi ngang", className: "text-slate-500 dark:text-slate-400" };
}

const div100 = (v: number | null) => (v == null ? null : v / 100);

function buildSpecs(rows: QuarterRow[]): Spec[] {
  return [
    {
      title: "Tăng trưởng so với cùng kỳ",
      note: "Doanh thu và LNST so với cùng quý năm trước",
      clip: [-1, 2],
      lines: [
        { name: "%YoY Doanh thu", get: (i) => div100(rows[i].yoyRevenuePct) },
        { name: "%YoY Lợi nhuận", get: (i) => div100(rows[i].yoyProfitPct) },
      ],
    },
    {
      title: "Doanh thu và lợi nhuận sau thuế",
      note: "Tỷ đồng",
      barMode: "clustered",
      bars: [
        { name: "Doanh thu", get: (i) => rows[i].revenueBn },
        { name: "LNST", get: (i) => rows[i].netProfitBn },
      ],
    },
    {
      title: "ROE theo quý",
      note: "Lợi nhuận trên vốn chủ, tính trên 4 quý gần nhất (TTM)",
      lines: [{ name: "ROE", get: (i) => div100(rows[i].roe) }],
    },
    {
      title: "Định giá P/E và P/B",
      note: "Lần · P/E trục trái, P/B trục phải",
      lineUnit: "x",
      rightUnit: "x",
      lines: [
        { name: "P/E", get: (i) => rows[i].pe },
        { name: "P/B", get: (i) => rows[i].pb, right: true },
      ],
    },
  ];
}

// Số liệu lấy thẳng từ báo cáo tài chính quý (KQKD) và chỉ số tài chính (CSTC) của doanh nghiệp,
// không phải dự báo hay khuyến nghị. Biểu đồ dùng chung khung với phần chi tiết ngân hàng: kéo ngang / lăn chuột.
export default function FinancialSnapshot({ symbol }: { symbol: string }) {
  const { data, loading } = usePolling(
    async () => {
      const [kqkd, cstc] = await Promise.all([fetchFinancials(symbol, "KQKD", "quarter"), fetchFinancials(symbol, "CSTC", "quarter")]);
      return buildQuarterlySeries(kqkd, cstc, Infinity);
    },
    [symbol],
    6 * 60 * 60 * 1000
  );

  // bỏ các quý đầu chưa có số nào
  const rows = useMemo(() => {
    const r = data ?? [];
    const first = r.findIndex((x) => x.revenueBn != null || x.netProfitBn != null || x.roe != null || x.pe != null);
    return first < 0 ? [] : r.slice(first);
  }, [data]);
  const quarters = useMemo(() => rows.map((r) => r.label), [rows]);
  const specs = useMemo(() => buildSpecs(rows), [rows]);
  const n = rows.length;
  const [win, setWin] = useState<Win | null>(null);
  useEffect(() => setWin(null), [n, symbol]);
  const defA = Math.max(0, n - WINDOW);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const w: Win = useMemo(() => win ?? [defA, n - 1], [win?.[0], win?.[1], defA, n]);

  if (loading && !data) {
    return (
      <div className="mt-2">
        <div className="h-7 w-72 animate-pulse rounded bg-[var(--ab-skel)]" />
        <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="h-[440px] animate-pulse rounded-[14px] bg-[var(--ab-skel)]" />
          ))}
        </div>
      </div>
    );
  }

  if (!n) return null;

  const latest = last(rows)!;
  const shown = rows.slice(w[0], w[1] + 1);
  const off = w[0];

  return (
    <section className="mt-2">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[rgba(16,185,129,0.35)] pb-3">
        <div>
          <h3 className="flex items-center gap-2 font-display text-[1.2rem] leading-tight text-[var(--sm-egg)]">
            <LineChartIcon className="h-5 w-5 text-[var(--sm-gold2)]" strokeWidth={1.75} aria-hidden="true" />
            Tài chính theo quý
          </h3>
          <p className="mt-1 text-[0.85rem] text-[var(--sm-mut)]">
            Đang xem {quarters[w[0]]} – {quarters[w[1]]} (có số từ {quarters[0]}) · kéo ngang trên biểu đồ để dời, lăn chuột để xem dài / ngắn hơn · báo cáo tài chính hợp nhất
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {[
            ["P/E", latest.pe != null ? `${fmtRatio(latest.pe)} lần` : null],
            ["P/B", latest.pb != null ? `${fmtRatio(latest.pb)} lần` : null],
            ["ROE", latest.roe != null ? `${fmtRatio(latest.roe)}%` : null],
          ]
            .filter(([, v]) => v)
            .map(([k, v]) => (
              <span key={k} className="rounded-[2px] border border-[var(--sm-line)] bg-[var(--sm-panel)] px-3 py-1.5 text-[0.85rem]">
                <span className="text-[var(--sm-mut)]">{k}</span> <b className="tabular-nums text-[var(--sm-egg)]">{v}</b>
              </span>
            ))}
        </div>
      </div>

      <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
        {specs.map((c) => (
          <ChartCard key={c.title} spec={c} quarters={quarters} win={w} setWin={setWin} />
        ))}
      </div>

      <div className="mt-5 overflow-x-auto rounded-md border border-[var(--sm-line)] bg-[var(--sm-panel)] p-2">
        <table className="w-full min-w-[720px] border-collapse text-[0.85rem]">
          <thead>
            <tr className="border-b border-[rgba(16,185,129,0.35)] text-left text-[var(--sm-gold2)]">
              <th className="sticky left-0 whitespace-nowrap bg-[var(--sm-pop)] py-2 pr-3 pl-2 font-semibold">Quý</th>
              {shown.map((r) => (
                <th key={r.label} className="whitespace-nowrap px-2 py-2 text-right font-semibold">
                  {r.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="text-[var(--sm-egg2)]">
            {(
              [
                ["Doanh thu (tỷ)", (r: QuarterRow) => fmtBn(r.revenueBn), null],
                ["LNST (tỷ)", (r: QuarterRow) => fmtBn(r.netProfitBn), null],
                ["%YoY DT", (r: QuarterRow) => fmtPct(r.yoyRevenuePct), (r: QuarterRow) => r.yoyRevenuePct],
                ["%YoY LN", (r: QuarterRow) => fmtPct(r.yoyProfitPct), (r: QuarterRow) => r.yoyProfitPct],
                ["ROE (%)", (r: QuarterRow) => fmtRatio(r.roe), null],
              ] as [string, (r: QuarterRow) => string, ((r: QuarterRow) => number | null) | null][]
            ).map(([name, f, sign]) => (
              <tr key={name} className="border-b border-[var(--sm-line2)]">
                <td className="sticky left-0 whitespace-nowrap bg-[var(--sm-pop)] py-2 pr-3 pl-2 font-semibold">{name}</td>
                {shown.map((r) => {
                  const v = sign?.(r);
                  return (
                    <td key={r.label} className={`whitespace-nowrap px-2 py-2 text-right tabular-nums ${v == null ? "" : v >= 0 ? "up" : "down"}`}>
                      {f(r)}
                    </td>
                  );
                })}
              </tr>
            ))}
            <tr className="border-b border-[var(--sm-line2)]">
              <td className="sticky left-0 whitespace-nowrap bg-[var(--sm-pop)] py-2 pr-3 pl-2 font-semibold">Xu hướng LN</td>
              {shown.map((r, j) => {
                const trend = profitTrend(rows, off + j);
                return (
                  <td key={r.label} className={`whitespace-nowrap px-2 py-2 text-right ${trend?.className ?? "text-slate-400"}`}>
                    {trend?.label ?? "—"}
                  </td>
                );
              })}
            </tr>
            {(
              [
                ["P/E", (r: QuarterRow) => fmtRatio(r.pe)],
                ["P/B", (r: QuarterRow) => fmtRatio(r.pb)],
              ] as [string, (r: QuarterRow) => string][]
            ).map(([name, f]) => (
              <tr key={name} className="border-b border-[var(--sm-line2)] last:border-0">
                <td className="sticky left-0 whitespace-nowrap bg-[var(--sm-pop)] py-2 pr-3 pl-2 font-semibold">{name}</td>
                {shown.map((r) => (
                  <td key={r.label} className="whitespace-nowrap px-2 py-2 text-right tabular-nums">
                    {f(r)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <p className="mt-3 text-[0.78rem] leading-relaxed text-[var(--sm-mut)]">
        Số liệu tổng hợp từ báo cáo tài chính hợp nhất theo quý — %YoY so với cùng kỳ năm trước. Bảng theo cùng khoảng quý đang xem trên biểu đồ. Chỉ mang
        tính tham khảo, không phải khuyến nghị đầu tư.
      </p>
    </section>
  );
}
