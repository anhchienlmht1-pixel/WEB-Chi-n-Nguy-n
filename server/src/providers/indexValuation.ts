import { fetchWithTimeout } from "./http.js";

// P/E và P/B của cả chỉ số (VN-Index, VN30, HNX…) theo ngày: VNDirect (chính), Vietcap (dự phòng) (cùng nguồn biểu đồ "Định giá" trên các web chứng khoán).
// Công khai, không có cấp phép; có thể đổi bất cứ lúc nào.
const HOSTS = ["https://trading.vietcap.com.vn", "https://iq.vietcap.com.vn"];
const PATH = "/api/iq-insight-service/v1/market-watch/index-valuation";

export interface IndexValuationPoint {
  d: string; // YYYY-MM-DD
  pe: number | null;
  pb: number | null;
}

async function series(type: "pe" | "pb", group: string): Promise<Map<string, number>> {
  let last: unknown = null;
  for (const host of HOSTS) {
    try {
      const m = await seriesFrom(host, type, group);
      if (m.size > 0) return m;
    } catch (e) {
      last = e;
    }
  }
  throw last ?? new Error(`Vietcap ${type}: không có số liệu`);
}

async function seriesFrom(host: string, type: "pe" | "pb", group: string): Promise<Map<string, number>> {
  const r = await fetchWithTimeout(
    `${host}${PATH}?type=${type}&comGroupCode=${encodeURIComponent(group)}&timeFrame=ALL`,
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

// VNDirect finfo: P/E, P/B của chỉ số theo ngày từ 12/2017 — gọi được từ Cloudflare (Vietcap trả rỗng ngoài Việt Nam)
async function vndSeries(ratio: "PRICE_TO_EARNINGS" | "PRICE_TO_BOOK", group: string): Promise<Map<string, number>> {
  const r = await fetchWithTimeout(
    `https://api-finfo.vndirect.com.vn/v4/ratios?q=code:${encodeURIComponent(group)}~ratioCode:${ratio}&size=5000&sort=reportDate:desc`,
    { headers: { Accept: "application/json", Referer: "https://www.vndirect.com.vn/", Origin: "https://www.vndirect.com.vn", "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/130.0 Safari/537.36" } },
    12000,
  );
  if (!r.ok) throw new Error(`VNDirect ${ratio} ${r.status}`);
  const j: any = await r.json();
  const m = new Map<string, number>();
  for (const x of Array.isArray(j?.data) ? j.data : []) {
    const v = Number(x?.value);
    if (typeof x?.reportDate === "string" && Number.isFinite(v) && v > 0) m.set(x.reportDate.slice(0, 10), Math.round(v * 1000) / 1000);
  }
  if (m.size === 0) throw new Error(`VNDirect ${ratio}: không có số liệu`);
  return m;
}

export async function getIndexValuation(group = "VNINDEX"): Promise<IndexValuationPoint[]> {
  const vndCode = group === "HNXINDEX" ? "HNX" : group === "UPCOMINDEX" ? "UPCOM" : group;
  const [pe, pb] = await Promise.all([
    vndSeries("PRICE_TO_EARNINGS", vndCode).catch(() => series("pe", group)),
    vndSeries("PRICE_TO_BOOK", vndCode).catch(() => series("pb", group)),
  ]);
  const dates = [...new Set([...pe.keys(), ...pb.keys()])].sort();
  if (dates.length === 0) throw new Error("Không có số liệu định giá");
  return dates.map((d) => ({ d, pe: pe.get(d) ?? null, pb: pb.get(d) ?? null }));
}
