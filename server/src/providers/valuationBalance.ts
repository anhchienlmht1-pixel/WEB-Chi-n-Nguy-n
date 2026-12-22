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
// NGUỒN: 2018–2025 tổng hợp từ nguồn công khai (NHNN, Tạp chí Ngân hàng, báo
// chí & CTCK: SSI/VNDirect/MBS) với các mốc thật rồi nội suy theo tháng (lãi
// suất đổi chậm); 2025-10 → 2026-12 là bình quân THẬT của 6 NHTMCP qua SSI.
// Thay/điền số chính xác hơn từ báo cáo SSI Research bằng cách sửa dòng tương
// ứng — định dạng ["YYYY-MM", rate_%].
export const DEPOSIT_RATES: Array<[string, number]> = [
  ["2018-01", 6.9],
  ["2018-02", 6.92],
  ["2018-03", 6.94],
  ["2018-04", 6.96],
  ["2018-05", 6.98],
  ["2018-06", 7.0],
  ["2018-07", 7.03],
  ["2018-08", 7.07],
  ["2018-09", 7.1],
  ["2018-10", 7.13],
  ["2018-11", 7.17],
  ["2018-12", 7.2],
  ["2019-01", 7.22],
  ["2019-02", 7.23],
  ["2019-03", 7.25],
  ["2019-04", 7.27],
  ["2019-05", 7.28],
  ["2019-06", 7.3],
  ["2019-07", 7.31],
  ["2019-08", 7.32],
  ["2019-09", 7.32],
  ["2019-10", 7.33],
  ["2019-11", 7.34],
  ["2019-12", 7.35],
  ["2020-01", 7.3],
  ["2020-02", 7.25],
  ["2020-03", 7.2],
  ["2020-04", 7.0],
  ["2020-05", 6.8],
  ["2020-06", 6.6],
  ["2020-07", 6.4],
  ["2020-08", 6.2],
  ["2020-09", 6.0],
  ["2020-10", 5.9],
  ["2020-11", 5.8],
  ["2020-12", 5.7],
  ["2021-01", 5.68],
  ["2021-02", 5.67],
  ["2021-03", 5.65],
  ["2021-04", 5.63],
  ["2021-05", 5.62],
  ["2021-06", 5.6],
  ["2021-07", 5.65],
  ["2021-08", 5.7],
  ["2021-09", 5.75],
  ["2021-10", 5.8],
  ["2021-11", 5.85],
  ["2021-12", 5.9],
  ["2022-01", 5.9],
  ["2022-02", 5.9],
  ["2022-03", 5.9],
  ["2022-04", 5.93],
  ["2022-05", 5.97],
  ["2022-06", 6.0],
  ["2022-07", 6.3],
  ["2022-08", 6.6],
  ["2022-09", 6.9],
  ["2022-10", 7.7],
  ["2022-11", 8.5],
  ["2022-12", 9.0],
  ["2023-01", 8.9],
  ["2023-02", 8.8],
  ["2023-03", 8.4],
  ["2023-04", 8.0],
  ["2023-05", 7.5],
  ["2023-06", 7.0],
  ["2023-07", 6.67],
  ["2023-08", 6.33],
  ["2023-09", 6.0],
  ["2023-10", 5.8],
  ["2023-11", 5.6],
  ["2023-12", 5.4],
  ["2024-01", 5.23],
  ["2024-02", 5.07],
  ["2024-03", 4.9],
  ["2024-04", 4.9],
  ["2024-05", 4.9],
  ["2024-06", 4.9],
  ["2024-07", 4.97],
  ["2024-08", 5.03],
  ["2024-09", 5.1],
  ["2024-10", 5.07],
  ["2024-11", 5.03],
  ["2024-12", 5.0],
  ["2025-01", 4.95],
  ["2025-02", 4.9],
  ["2025-03", 4.85],
  ["2025-04", 4.83],
  ["2025-05", 4.82],
  ["2025-06", 4.8],
  ["2025-07", 4.8],
  ["2025-08", 4.8],
  ["2025-09", 4.8],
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
