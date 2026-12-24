// "Bàn cân định giá" — tỷ suất thu nhập E/P của VN-Index so với lãi suất huy
// động. E/P lấy từ provider indexValuation (VNDirect: P/E VN-Index + P/E trừ
// Vingroup). Lãi suất huy động lấy THẬT từ WiChart (nguồn VietnamBiz) lúc chạy;
// nếu không gọi được thì dùng chuỗi dự phòng tổng hợp bên dưới.
import { getIndexValuation } from "./indexValuation.js";
import { fetchWithTimeout } from "./http.js";

export interface ValuationPoint {
  date: string; // YYYY-MM-DD
  epIndex: number | null; // E/P VN-Index (%)
  epExVingroup: number | null; // E/P VN-Index trừ Vingroup (%)
  rate: number | null; // lãi suất huy động 12-13th NHTM lớn (%)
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

// ---- Chuỗi LÃI SUẤT HUY ĐỘNG DỰ PHÒNG (theo tháng) ----
// Chỉ dùng khi KHÔNG gọi được WiChart. Tổng hợp từ nguồn công khai (NHNN, Tạp
// chí Ngân hàng, báo chí & CTCK) nội suy theo tháng; 2025-10→2026-12 là bình
// quân thật 6 NHTMCP qua SSI. Nguồn chính là WiChart (xem fetchWichartRates).
const FALLBACK_RATES: Array<[string, number]> = [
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
  // 2024: chỉnh lại để nối trơn xuống mốc THẬT của WiChart (2024-12 = 4.86,
  // 13 tháng NHTM lớn), tránh bước nhảy giả ở chỗ ghép nguồn. 2024-12 sẽ bị WiChart
  // đè khi chạy; để sẵn cho trường hợp dự phòng.
  ["2024-01", 5.35],
  ["2024-02", 5.25],
  ["2024-03", 5.1],
  ["2024-04", 5.0],
  ["2024-05", 4.95],
  ["2024-06", 4.9],
  ["2024-07", 4.9],
  ["2024-08", 4.9],
  ["2024-09", 4.9],
  ["2024-10", 4.9],
  ["2024-11", 4.88],
  ["2024-12", 4.86],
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

function monthRateFrom(rates: Array<[string, number]>, dateStr: string): number | null {
  const ym = dateStr.slice(0, 7);
  let best: number | null = null;
  let bestKey = "";
  for (const [k, v] of rates) {
    if (k <= ym && k > bestKey) {
      bestKey = k;
      best = v;
    }
  }
  return best;
}

const ep = (pe: number | null | undefined): number | null =>
  pe != null && pe > 0 ? Math.round((100 / pe) * 100) / 100 : null;

// ---- Lãi suất huy động THẬT từ WiChart (nguồn VietnamBiz) ----
// Endpoint trả { chart: { series: [{ name, unit, data: [[ts_ms, value], ...] }] },
// timeUpdate }. Chỉ gọi được khi chạy trên Cloudflare (sandbox chặn host này).
const WICHART_LSHD = "https://api.wichart.vn/vietnambiz/vi-mo?name=lshd";
const WICHART_HEADERS = {
  Accept: "application/json, text/plain, */*",
  "User-Agent": "Mozilla/5.0 (compatible; ChienNguyenStock/1.0)",
  Referer: "https://wichart.vn/",
};

interface WichartResult {
  rates: Array<[string, number]>;
  seriesName: string;
  seriesNames: string[];
}

async function fetchWichartRates(): Promise<WichartResult | null> {
  try {
    const res = await fetchWithTimeout(WICHART_LSHD, { headers: WICHART_HEADERS }, 9000);
    if (!res.ok) return null;
    const j: any = await res.json();
    const series: any[] = j?.chart?.series;
    if (!Array.isArray(series) || !series.length) return null;
    const seriesNames = series.map((s) => String(s?.name ?? ""));

    // Chọn chuỗi lãi suất huy động KỲ HẠN DÀI 12-13 tháng (lshd của WiChart có 3
    // chuỗi theo kỳ hạn: "1-3 tháng", "6-9 tháng", "13 tháng"). Ưu tiên 12-13
    // tháng (cao hơn, sát mức chứng chỉ tiền gửi hơn), rồi 6-9; tránh 1-3 tháng.
    const score = (s: any): number => {
      const n = String(s?.name ?? "").toLowerCase();
      let sc = 0;
      if (n.includes("huy động") || n.includes("huy dong")) sc += 4;
      if (/\b13\b/.test(n) || /\b12\b/.test(n) || n.includes("12-13") || n.includes("12 tháng") || n.includes("13 tháng")) sc += 6;
      else if (n.includes("6-9") || n.includes("6 - 9") || n.includes("6-12") || n.includes("9 tháng") || n.includes("6 tháng")) sc += 3;
      else if (n.includes("1-3") || n.includes("1 - 3") || n.includes("3 tháng") || n.includes("1 tháng")) sc += 1;
      if (n.includes("nhtmcp") || n.includes("tmcp") || n.includes("bình quân") || n.includes("binh quan"))
        sc += 1;
      return sc;
    };
    const cand = series.filter((s) => Array.isArray(s?.data) && s.data.length);
    if (!cand.length) return null;
    cand.sort((a, b) => score(b) - score(a));
    const chosen = cand[0];

    const raw: Array<[number, number]> = chosen.data
      .map((e: any) => [Number(e?.[0]), Number(e?.[1])] as [number, number])
      .filter((e: [number, number]) => Number.isFinite(e[0]) && Number.isFinite(e[1]));
    if (!raw.length) return null;
    raw.sort((a, b) => a[0] - b[0]);

    // Nếu giá trị dạng phân số (median < 1) thì quy ra %.
    const sorted = raw.map((e) => e[1]).sort((a, b) => a - b);
    const med = sorted[Math.floor(sorted.length / 2)];
    const mul = med > 0 && med < 1 ? 100 : 1;

    // Rút về theo tháng (điểm cuối mỗi tháng).
    const byMonth = new Map<string, number>();
    for (const [t, v] of raw) {
      const d = new Date(t);
      if (Number.isNaN(d.getTime())) continue;
      const ym = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
      byMonth.set(ym, Math.round(v * mul * 100) / 100);
    }
    const rates = [...byMonth.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1)) as Array<[string, number]>;
    if (rates.length < 12) return null;
    return { rates, seriesName: String(chosen?.name ?? "lshd"), seriesNames };
  } catch {
    return null;
  }
}

export async function getValuationBalance(): Promise<ValuationBalanceResult> {
  const [idx, wichart] = await Promise.all([getIndexValuation("VNINDEX"), fetchWichartRates()]);

  // WiChart lshd chỉ có ~2 năm gần nhất (từ 2024-12). Để đường lãi suất liền mạch
  // theo toàn bộ lịch sử E/P, GHÉP: lịch sử dài dùng chuỗi tổng hợp, các tháng
  // WiChart có thì ĐÈ bằng số thật của WiChart.
  const merged = new Map<string, number>(FALLBACK_RATES);
  let wichartFrom: string | null = null;
  if (wichart && wichart.rates.length) {
    wichartFrom = wichart.rates[0][0];
    for (const [ym, v] of wichart.rates) merged.set(ym, v);
  }
  const rates = [...merged.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1)) as Array<[string, number]>;
  const rateSrc = wichart
    ? `WiChart/VietnamBiz (${wichart.seriesName}) từ ${wichartFrom}; trước đó tổng hợp nguồn công khai`
    : "tổng hợp nguồn công khai (dự phòng)";

  const points: ValuationPoint[] = idx.map((p) => ({
    date: p.d,
    epIndex: ep(p.pe),
    epExVingroup: ep(p.peExVin),
    rate: monthRateFrom(rates, p.d),
  }));

  // Điểm mới nhất có E/P VN-Index.
  let last: ValuationPoint | null = null;
  for (let i = points.length - 1; i >= 0; i--) {
    if (points[i].epIndex != null) {
      last = points[i];
      break;
    }
  }

  const rateAsOf = rates.length ? rates.reduce((a, b) => (b[0] > a[0] ? b : a))[0] : null;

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
      `Lãi suất huy động theo tháng — nguồn ${rateSrc}. Chỉ mang tính tham khảo, không phải khuyến nghị.`,
  };
}
