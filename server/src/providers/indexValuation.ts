import { fetchWithTimeout } from "./http.js";

// P/E và P/B của cả chỉ số (VN-Index, VN30, HNX…) theo ngày, từ Vietcap (cùng nguồn biểu đồ "Định giá" trên các web chứng khoán).
// Công khai, không có cấp phép; có thể đổi bất cứ lúc nào.
const BASE = "https://trading.vietcap.com.vn/api/iq-insight-service/v1/market-watch/index-valuation";

export interface IndexValuationPoint {
  d: string; // YYYY-MM-DD
  pe: number | null;
  pb: number | null;
}

async function series(type: "pe" | "pb", group: string): Promise<Map<string, number>> {
  const r = await fetchWithTimeout(
    `${BASE}?type=${type}&comGroupCode=${encodeURIComponent(group)}&timeFrame=ALL`,
    { headers: { Accept: "application/json", Referer: "https://trading.vietcap.com.vn/", Origin: "https://trading.vietcap.com.vn", "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/130.0 Safari/537.36" } },
    12000,
  );
  if (!r.ok) throw new Error(`Vietcap ${type} ${r.status}`);
  const j: any = await r.json();
  const m = new Map<string, number>();
  for (const x of Array.isArray(j?.data) ? j.data : []) {
    const v = Number(x?.value);
    if (typeof x?.date === "string" && Number.isFinite(v) && v > 0) m.set(x.date.slice(0, 10), Math.round(v * 1000) / 1000);
  }
  return m;
}

export async function getIndexValuation(group = "VNINDEX"): Promise<IndexValuationPoint[]> {
  const [pe, pb] = await Promise.all([series("pe", group), series("pb", group)]);
  const dates = [...new Set([...pe.keys(), ...pb.keys()])].sort();
  if (dates.length === 0) throw new Error("Không có số liệu định giá");
  return dates.map((d) => ({ d, pe: pe.get(d) ?? null, pb: pb.get(d) ?? null }));
}
