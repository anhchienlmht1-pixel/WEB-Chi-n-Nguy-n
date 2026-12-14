import type { FinancialLineItem, FinancialReport } from "../types";
import { sortPeriodIndices } from "./period";
import { PE_MATCH, PB_MATCH, ROE_MATCH } from "./ratios";

function findItem(report: FinancialReport, test: (name: string) => boolean): FinancialLineItem | null {
  return report.items.find((it) => test((it.name || "").toLowerCase()) || test((it.nameEn || "").toLowerCase())) ?? null;
}

// KQKD's exact revenue row name varies by source (vndirect/kbs/vci/cafef),
// so this is a best-effort name match rather than a fixed row id — same
// approach server/src/signals/trendScanner.ts's checkCanSlimFundamentals
// already uses for the same report type.
function pickRevenueItem(report: FinancialReport): FinancialLineItem | null {
  return (
    findItem(report, (n) => /doanh thu thuần/.test(n)) ??
    findItem(report, (n) => /doanh thu/.test(n) && !/tài chính|khác/.test(n)) ??
    findItem(report, (n) => /doanh thu|revenue/.test(n))
  );
}

function pickNetProfitItem(report: FinancialReport): FinancialLineItem | null {
  // Tên dòng LNST khác nhau theo nguồn: KBS "Lợi nhuận sau thuế…", VCI "Lãi/(lỗ) thuần sau thuế" và
  // "Lợi nhuận của Cổ đông của Công ty mẹ". Không lấy dòng "Lợi nhuận gộp" / "trước thuế".
  return (
    findItem(report, (n) => /(cổ đông (của )?công ty mẹ|attributable to parent)/.test(n) && !/thiểu số|minority|lợi ích/.test(n)) ??
    findItem(report, (n) => /lợi nhuận sau thuế/.test(n) && /cổ đông|công ty mẹ/.test(n)) ??
    findItem(report, (n) => /lợi nhuận sau thuế|thuần sau thuế|net profit\/\(loss\) after tax|net profit after tax/.test(n))
  );
}

// Report values sometimes come back as raw VND, sometimes already in tỷ
// đồng, depending on source — normalize by magnitude/unit rather than
// trusting one convention, since guessing wrong silently inflates the
// chart by 1,000x.
function toBillions(value: number, unit: string): number {
  // nhãn "tỷ" nhưng số thực ra là đồng (VCI): không chỉ tiêu quý nào vượt 10 triệu tỷ
  if (/tỷ/i.test(unit)) return Math.abs(value) > 1e7 ? value / 1_000_000_000 : value;
  if (/triệu/i.test(unit)) return value / 1_000;
  return value / 1_000_000_000;
}

export interface QuarterRow {
  label: string;
  revenueBn: number | null;
  netProfitBn: number | null;
  roe: number | null;
  pe: number | null;
  pb: number | null;
  yoyRevenuePct: number | null;
  yoyProfitPct: number | null;
}

// Aligns KQKD (revenue/profit) and CSTC (ROE/P/E/P/B) quarterly reports —
// which race independently server-side and can come back with different
// period coverage — onto one chronological timeline by period LABEL
// ("Q2 2026"), not by array index, then computes YoY (same quarter, 4
// quarters back) over the FULL history before trimming to the requested
// window, so the earliest displayed quarters still get a real YoY figure
// instead of an artificial gap.
export function buildQuarterlySeries(kqkd: FinancialReport, cstc: FinancialReport, windowSize = 12): QuarterRow[] {
  const revenueItem = pickRevenueItem(kqkd);
  const profitItem = pickNetProfitItem(kqkd);
  const roeItem = findItem(cstc, ROE_MATCH);
  const peItem = findItem(cstc, PE_MATCH);
  const pbItem = findItem(cstc, PB_MATCH);

  const allLabels = Array.from(new Set([...kqkd.periods, ...cstc.periods]));
  const order = sortPeriodIndices(allLabels, "asc");
  const timeline = order.map((i) => allLabels[i]);

  const kqkdIndex = new Map(kqkd.periods.map((p, i) => [p, i]));
  const cstcIndex = new Map(cstc.periods.map((p, i) => [p, i]));

  function kqkdValue(item: FinancialLineItem | null, label: string): number | null {
    const idx = kqkdIndex.get(label);
    if (!item || idx === undefined) return null;
    const v = item.values[idx];
    return v == null || !Number.isFinite(v) ? null : toBillions(v, item.unit ?? "");
  }

  function cstcValue(item: FinancialLineItem | null, label: string): number | null {
    const idx = cstcIndex.get(label);
    if (!item || idx === undefined) return null;
    const v = item.values[idx];
    return v == null || !Number.isFinite(v) ? null : v;
  }

  const revenue = timeline.map((l) => kqkdValue(revenueItem, l));
  const profit = timeline.map((l) => kqkdValue(profitItem, l));

  function yoy(series: (number | null)[], i: number): number | null {
    const prev = series[i - 4];
    const cur = series[i];
    if (prev == null || cur == null || prev === 0) return null;
    return ((cur - prev) / Math.abs(prev)) * 100;
  }

  // ROE dạng thập phân (0,18) -> % (18) khi cả chuỗi đều trong ±1,5
  const roeRaw = timeline.map((l) => cstcValue(roeItem, l));
  const roeNums = roeRaw.filter((v): v is number => v != null).map(Math.abs);
  const roeK = roeNums.length && Math.max(...roeNums) <= 1.5 ? 100 : 1;

  const rows: QuarterRow[] = timeline.map((label, i) => ({
    label,
    revenueBn: revenue[i],
    netProfitBn: profit[i],
    roe: roeRaw[i] == null ? null : roeRaw[i]! * roeK,
    pe: cstcValue(peItem, label),
    pb: cstcValue(pbItem, label),
    yoyRevenuePct: yoy(revenue, i),
    yoyProfitPct: yoy(profit, i),
  }));

  return Number.isFinite(windowSize) ? rows.slice(-windowSize) : rows;
}

export function average(values: (number | null)[]): number | null {
  const nums = values.filter((v): v is number => v != null);
  if (nums.length === 0) return null;
  return nums.reduce((a, b) => a + b, 0) / nums.length;
}

export function last<T>(values: T[]): T | undefined {
  return values[values.length - 1];
}
