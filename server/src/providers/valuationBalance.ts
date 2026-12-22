// "Bàn cân định giá" — tỷ suất thu nhập E/P của VN-Index so với lãi suất huy
// động. E/P lấy từ provider indexValuation (đã chạy thật: VNDirect ratios cho
// P/E VN-Index + P/E trừ Vingroup tính từ vốn hóa/P/E VIC,VHM,VRE,VPL). Ở đây
// chỉ đổi P/E -> E/P (= 100 / P/E) và ghép thêm lãi suất huy động theo tháng.
import { getIndexValuation } from "./indexValuation.js";

export interface ValuationPoint {
  date: string; // YYYY-MM-DD
  epIndex: number | null; // E/P VN-Index (%)
  epExVingroup: number | null; // E/P VN-Index trừ Vingroup (%)
  rate: number | null; // lãi suất huy động 6-12th NHTMCP (%)
}

export interface ValuationBalanceResult {
  points: ValuationPoint[];
  latest: {
    epIndex: number | null;
    epExVingroup: number | null;
    rate: number | null;
    spread: number | null; // epIndex - rate (điểm %)
    asOf: string | null;
  };
  rateAsOf: string | null;
  note: string;
}

// ---- Bảng LÃI SUẤT HUY ĐỘNG 6-12 tháng NHTMCP, theo tháng ----
// Số liệu THẬT: bình quân kỳ hạn 6 & 12 tháng của 6 NHTMCP (MB, VPBank, TPBank,
// VIB, MSB, OCB) qua SSI, tính theo tháng. SSI chỉ cho tối đa 730 ngày nên chỉ
// có từ 2025-10. Muốn có 2018–2025 thì bổ sung từ báo cáo SSI Research (thêm
// dòng ["YYYY-MM", rate_%] vào đầu danh sách là xong).
export const DEPOSIT_RATES: Array<[string, number]> = [
  ["2025-10", 4.8],
  ["2025-11", 4.93],
  ["2025-12", 5.23],
  ["2026-01", 5.23],
  ["2026-02", 5.23],
  ["2026-03", 5.46],
  ["2026-04", 5.46],
  ["2026-05", 5.95],
  ["2026-06", 5.95],
  ["2026-07", 5.95],
  ["2026-08", 5.9],
  ["2026-09", 6.05],
  ["2026-10", 5.73],
  ["2026-11", 5.67],
  ["2026-12", 5.59],
];

function monthRate(dateStr: string): number | null {
  const ym = dateStr.slice(0, 7);
  let best: number | null = null;
  let bestKey = "";
  for (const [k, v] of DEPOSIT_RATES) {
    if (k <= ym && k > bestKey) {
      bestKey = k;
      best = v;
    }
  }
  return best;
}

const ep = (pe: number | null | undefined): number | null =>
  pe != null && pe > 0 ? Math.round((100 / pe) * 100) / 100 : null;

export async function getValuationBalance(): Promise<ValuationBalanceResult> {
  const idx = await getIndexValuation("VNINDEX");

  const points: ValuationPoint[] = idx.map((p) => ({
    date: p.d,
    epIndex: ep(p.pe),
    epExVingroup: ep(p.peExVin),
    rate: monthRate(p.d),
  }));

  // Điểm mới nhất có E/P VN-Index.
  let last: ValuationPoint | null = null;
  for (let i = points.length - 1; i >= 0; i--) {
    if (points[i].epIndex != null) {
      last = points[i];
      break;
    }
  }

  const rateAsOf = DEPOSIT_RATES.length
    ? DEPOSIT_RATES.reduce((a, b) => (b[0] > a[0] ? b : a))[0]
    : null;

  return {
    points,
    latest: {
      epIndex: last?.epIndex ?? null,
      epExVingroup: last?.epExVingroup ?? null,
      rate: last?.rate ?? null,
      spread: last && last.epIndex != null && last.rate != null ? Math.round((last.epIndex - last.rate) * 100) / 100 : null,
      asOf: last?.date ?? null,
    },
    rateAsOf,
    note:
      "E/P = 1 / P/E trượt của VN-Index (VNDirect). E/P trừ Vingroup loại VIC/VHM/VRE/VPL theo vốn hóa. " +
      "Lãi suất huy động 6-12th NHTMCP nhập tay theo báo cáo SSI Research. Chỉ mang tính tham khảo, không phải khuyến nghị.",
  };
}
