import { useEffect, useMemo, useState, type ReactNode } from "react";
import { LineChart as LineChartIcon } from "lucide-react";
import { usePolling } from "../hooks/usePolling";
import { fetchFinancials } from "../api/client";
import { buildQuarterlySeries, last, type QuarterRow } from "../utils/financialSeries";
import { formatPercent } from "../utils/format";
import { ChartCard, type Spec, type Win } from "./BankDetailSection";
import { buildCompanyCharts, type Mode, type OwnChart } from "../utils/companyCharts";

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
// biểu đồ có trục thời gian riêng (theo năm), tự giữ khoảng xem
function OwnChartCard({ c }: { c: OwnChart }) {
  const n = c.labels.length;
  const [win, setWin] = useState<Win | null>(null);
  const w: Win = useMemo(() => (win && win[1] < n ? win : [0, n - 1]), [win, n]);
  return <ChartCard spec={c.spec} quarters={c.labels} win={w} setWin={setWin} />;
}

// cơ cấu tài sản & nguồn vốn của kỳ mới nhất: tỷ trọng và giá trị
function StructureTables({ st }: { st: NonNullable<ReturnType<typeof buildCompanyCharts>>["structure"] & object }) {
  const ta = st.totalAssets ?? 0;
  const tbl = (title: string, sub: string, rows: { name: string; v: number | null; level: 0 | 1 }[], base: number) => (
    <div className="overflow-hidden rounded-[14px] border border-[var(--sm-line)] bg-[var(--sm-chart)]">
      <div className="px-4 pt-3 pb-2">
        <h5 className="text-[0.95rem] font-semibold text-[var(--sm-egg)]">{title}</h5>
        <p className="text-[0.76rem] text-[var(--sm-mut)]">{sub}</p>
      </div>
      <table className="w-full text-[0.84rem]">
        <thead>
          <tr className="bg-[#1e3a5f] text-left text-[0.76rem] text-white">
            <th className="px-4 py-1.5 font-semibold">Chỉ tiêu</th>
            <th className="px-3 py-1.5 text-right font-semibold">Tỷ trọng</th>
            <th className="px-4 py-1.5 text-right font-semibold">Giá trị (tỷ)</th>
          </tr>
        </thead>
        <tbody>
          {rows
            .filter((r) => r.level === 0 || (r.v != null && Math.abs(r.v) >= 0.5))
            .map((r) => (
              <tr key={r.name} className={`border-b border-[var(--sm-line)] last:border-0 ${r.level === 0 ? "bg-[color-mix(in_srgb,#1e3a5f_8%,transparent)] font-semibold text-[var(--sm-egg)]" : "text-[var(--sm-egg2)]"}`}>
                <td className={`py-1.5 ${r.level ? "pl-8" : "pl-4"}`}>{r.name}</td>
                <td className="px-3 py-1.5 text-right tabular-nums">{r.v != null && base ? `${(r.v / base * 100).toLocaleString("vi-VN", { maximumFractionDigits: 1 })}%` : "—"}</td>
                <td className="px-4 py-1.5 text-right tabular-nums">{fmtBn(r.v)}</td>
              </tr>
            ))}
        </tbody>
      </table>
    </div>
  );
  return (
    <div className="mt-5">
      <h4 className="mb-3 flex items-center gap-2 text-[0.95rem] font-semibold text-[var(--sm-egg)]">
        <span className="h-4 w-1 rounded-full bg-[var(--sm-gold2)]" aria-hidden="true" />
        Cơ cấu tài sản & nguồn vốn
      </h4>
      <div className="grid gap-4 lg:grid-cols-2">
        {tbl("Cơ cấu tài sản", `${st.period} · tỷ trọng trên tổng tài sản ${fmtBn(st.totalAssets)} tỷ`, st.assets, ta)}
        {tbl("Cơ cấu nguồn vốn", `${st.period} · tỷ trọng trên tổng nguồn vốn ${fmtBn(st.totalAssets)} tỷ (nợ phải trả ${fmtBn(st.totalLiab)} tỷ)`, st.sources, ta)}
      </div>
    </div>
  );
}

export default function FinancialSnapshot({ symbol }: { symbol: string }) {
  const [mode, setMode] = useState<Mode>("q");
  const { data: rep, loading } = usePolling(
    async () => {
      const pt = mode === "q" ? "quarter" : "year";
      const opt = (t: "CDKT" | "LCTT") => fetchFinancials(symbol, t, pt).catch(() => null);
      const tmOf = (p: "quarter" | "year") => fetchFinancials(symbol, "TM", p).catch(() => null);
      const [kqkd, cstc, cdkt, lctt, tm, tmYear] = await Promise.all([
        fetchFinancials(symbol, "KQKD", pt),
        fetchFinancials(symbol, "CSTC", pt).catch(() => null),
        opt("CDKT"),
        opt("LCTT"),
        tmOf(pt),
        pt === "year" ? Promise.resolve(null) : tmOf("year"),
      ]);
      return { kqkd, cstc, cdkt, lctt, tm, tmYear: tmYear ?? (pt === "year" ? tm : null), mode };
    },
    [symbol, mode],
    6 * 60 * 60 * 1000
  );
  const data = useMemo(() => (rep && rep.cstc ? buildQuarterlySeries(rep.kqkd, rep.cstc, Infinity) : null), [rep]);
  const charts = useMemo(() => (rep ? buildCompanyCharts({ kqkd: rep.kqkd, cdkt: rep.cdkt, lctt: rep.lctt, cstc: rep.cstc, tm: rep.tm, tmYear: rep.tmYear }, rep.mode) : null), [rep]);
  const [range, setRange] = useState<number>(12); // số quý mặc định đang xem; 0 = tất cả

  // bỏ các quý đầu chưa có số nào
  const rows = useMemo(() => {
    const r = data ?? [];
    const first = r.findIndex((x) => x.revenueBn != null || x.netProfitBn != null || x.roe != null || x.pe != null);
    return first < 0 ? [] : r.slice(first);
  }, [data]);
  const quarters = useMemo(() => rows.map((r) => r.label), [rows]);
  const specs = useMemo(() => buildSpecs(rows), [rows]);
  const cq = charts?.periods ?? [];
  const n = charts ? cq.length : rows.length;
  const [win, setWin] = useState<Win | null>(null);
  useEffect(() => setWin(null), [n, symbol, mode, range]);
  const span = mode === "y" || !charts ? (charts ? n : WINDOW) : range || n;
  const defA = Math.max(0, n - span);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const w: Win = useMemo(() => win ?? [defA, n - 1], [win?.[0], win?.[1], defA, n]);

  if (loading && !rep) {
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

  if (!n || (!charts && !rows.length)) return null;

  const latest = last(rows) ?? null;
  const shown = rows.slice(w[0], w[1] + 1);
  const off = w[0];

  const labels = charts ? cq : quarters;
  const seg = (items: [string, string][], val: string, set: (v: string) => void, label: string) => (
    <div role="group" aria-label={label} className="flex overflow-hidden rounded-md border border-[var(--sm-line)] bg-[var(--sm-panel)] text-[0.8rem]">
      {items.map(([k, t]) => (
        <button
          key={k}
          type="button"
          aria-pressed={val === k}
          onClick={() => set(k)}
          className={`px-3 py-1.5 ${val === k ? "bg-[var(--sm-gold2)] font-semibold text-white" : "text-[var(--sm-mut)] hover:text-[var(--sm-egg)]"}`}
        >
          {t}
        </button>
      ))}
    </div>
  );

  return (
    <section className="mt-2">
      <div className="flex flex-wrap items-end justify-between gap-3 border-b border-[rgba(16,185,129,0.35)] pb-3">
        <div className="min-w-0">
          <h3 className="flex items-center gap-2 font-display text-[1.2rem] leading-tight text-[var(--sm-egg)]">
            <LineChartIcon className="h-5 w-5 text-[var(--sm-gold2)]" strokeWidth={1.75} aria-hidden="true" />
            Tài chính doanh nghiệp
          </h3>
          <p className="mt-1 text-[0.82rem] text-[var(--sm-mut)]">
            Đang xem {labels[w[0]]} – {labels[w[1]]} · có số từ {labels[0]} · kéo ngang / lăn chuột trên biểu đồ để xem thêm · đơn vị tỷ đồng
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {latest &&
            (
              [
                ["P/E", latest.pe != null ? `${fmtRatio(latest.pe)}` : null],
                ["P/B", latest.pb != null ? `${fmtRatio(latest.pb)}` : null],
                ["ROE", latest.roe != null ? `${fmtRatio(latest.roe)}%` : null],
              ] as [string, string | null][]
            )
              .filter(([, v]) => v)
              .map(([k, v]) => (
                <span key={k} className="rounded-md border border-[var(--sm-line)] bg-[var(--sm-panel)] px-2.5 py-1.5 text-[0.8rem]">
                  <span className="text-[var(--sm-mut)]">{k}</span> <b className="tabular-nums text-[var(--sm-egg)]">{v}</b>
                </span>
              ))}
          {charts !== null &&
            seg(
              [
                ["q", "Quý"],
                ["y", "Năm"],
              ],
              mode,
              (v) => setMode(v as Mode),
              "Xem theo"
            )}
          {charts !== null &&
            mode === "q" &&
            seg(
              [
                ["8", "2 năm"],
                ["12", "3 năm"],
                ["20", "5 năm"],
                ["0", "Tất cả"],
              ],
              String(range),
              (v) => setRange(Number(v)),
              "Khoảng thời gian"
            )}
        </div>
      </div>

      {charts ? (
        <>
          {charts.sections.map((sec, si) => (
            <div key={sec.title} className="mt-5">
              <h4 className="mb-3 flex items-center gap-2 text-[0.95rem] font-semibold text-[var(--sm-egg)]">
                <span className="h-4 w-1 rounded-full bg-[var(--sm-gold2)]" aria-hidden="true" />
                {sec.title}
              </h4>
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
                {(() => {
                  const items: { key: string; node: ReactNode }[] = sec.specs.map((c) => ({ key: c.title, node: <ChartCard spec={c} quarters={cq} win={w} setWin={setWin} /> }));
                  // biểu đồ chỉ có số cả năm (chi phí theo yếu tố) đứng cuối nhóm kết quả kinh doanh, có khoảng xem riêng
                  if (si === 0 && charts.costByElement) items.push({ key: "cost", node: <OwnChartCard c={charts.costByElement} /> });
                  const n2 = items.length % 2,
                    n3 = items.length % 3;
                  return items.map((it, i) => {
                    // ô cuối hàng lẻ trải rộng cho kín hàng (2 cột / 3 cột)
                    const last = i === items.length - 1;
                    const cls = last ? `${n2 ? "md:col-span-2" : ""} ${n3 === 1 ? "xl:col-span-3" : n3 === 2 ? "xl:col-span-2" : "xl:col-span-1"}` : "";
                    return (
                      <div key={it.key} className={`flex min-w-0 [&>*]:min-w-0 [&>*]:flex-1 ${cls}`}>
                        {it.node}
                      </div>
                    );
                  });
                })()}
              </div>
            </div>
          ))}
          {charts.structure && <StructureTables st={charts.structure} />}
        </>
      ) : (
        <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
          {specs.map((c) => (
            <ChartCard key={c.title} spec={c} quarters={quarters} win={w} setWin={setWin} />
          ))}
        </div>
      )}

      {!charts && (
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
  
        )}

      <p className="mt-3 text-[0.78rem] leading-relaxed text-[var(--sm-mut)]">
        Số liệu tổng hợp từ báo cáo tài chính hợp nhất theo quý — %YoY so với cùng kỳ năm trước. Chỉ mang
        tính tham khảo, không phải khuyến nghị đầu tư.
      </p>
    </section>
  );
}
