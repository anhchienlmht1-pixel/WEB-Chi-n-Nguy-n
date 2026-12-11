import { fetchWithTimeout } from "./http.js";

// P/E và P/B của cả chỉ số (VN-Index, VN30, HNX…) theo ngày: VNDirect (chính), Vietcap (dự phòng) (cùng nguồn biểu đồ "Định giá" trên các web chứng khoán).
// Công khai, không có cấp phép; có thể đổi bất cứ lúc nào.
const HOSTS = ["https://trading.vietcap.com.vn", "https://iq.vietcap.com.vn"];
const PATH = "/api/iq-insight-service/v1/market-watch/index-valuation";

export interface IndexValuationPoint {
  d: string; // YYYY-MM-DD
  pe: number | null;
  pb: number | null;
  /** P/E trượt của VN-Index khi bỏ nhóm Vingroup (tự tính từ vốn hóa và P/E từng mã, VNDirect) */
  peExVin?: number | null;
}

// nhóm Vingroup trên HOSE
const VINGROUP = ["VIC", "VHM", "VRE", "VPL"];

// chuỗi theo ngày của một chỉ tiêu VNDirect bất kỳ (giữ cả giá trị âm, ví dụ P/E khi lỗ)
async function vndRaw(code: string, ratio: string): Promise<Map<string, number>> {
  const r = await fetchWithTimeout(
    `https://api-finfo.vndirect.com.vn/v4/ratios?q=code:${encodeURIComponent(code)}~ratioCode:${ratio}&size=5000&sort=reportDate:desc`,
    { headers: { Accept: "application/json", Referer: "https://www.vndirect.com.vn/", Origin: "https://www.vndirect.com.vn", "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/130.0 Safari/537.36" } },
    15000,
  );
  if (!r.ok) throw new Error(`VNDirect ${code} ${ratio} ${r.status}`);
  const j: any = await r.json();
  const m = new Map<string, number>();
  for (const x of Array.isArray(j?.data) ? j.data : []) {
    const v = Number(x?.value);
    if (typeof x?.reportDate === "string" && Number.isFinite(v) && v !== 0) m.set(x.reportDate.slice(0, 10), v);
  }
  return m;
}

// P/E VN-Index bỏ Vingroup: lợi nhuận toàn chỉ số = vốn hóa / P/E; lợi nhuận Vingroup = Σ vốn hóa mã / P/E mã;
// P/E bỏ Vingroup = (vốn hóa chỉ số − vốn hóa Vingroup) / (lợi nhuận chỉ số − lợi nhuận Vingroup).
// Mã chưa niêm yết ở một ngày thì không tính; số liệu từng mã lấy ngày gần nhất trước đó (tối đa 7 ngày).
export async function getPeExVingroup(pe: Map<string, number>): Promise<Map<string, number>> {
  const cap = await vndRaw("VNINDEX", "MARKETCAP");
  console.log(`  peExVin: vốn hóa VNINDEX ${cap.size} ngày`);
  if (cap.size === 0) throw new Error("VNDirect không có vốn hóa VNINDEX");
  const per = await Promise.all(VINGROUP.map(async (c) => ({ c, cap: await vndRaw(c, "MARKETCAP"), pe: await vndRaw(c, "PRICE_TO_EARNINGS") })));
  for (const x of per) console.log(`  peExVin: ${x.c} vốn hóa ${x.cap.size} ngày, P/E ${x.pe.size} ngày`);
  const near = (m: Map<string, number>, keys: string[], d: string) => {
    // keys đã sắp tăng dần; tìm ngày ≤ d gần nhất trong vòng 7 ngày
    let lo = 0,
      hi = keys.length - 1,
      k = -1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (keys[mid] <= d) {
        k = mid;
        lo = mid + 1;
      } else hi = mid - 1;
    }
    if (k < 0) return null;
    return (Date.parse(d) - Date.parse(keys[k])) / 86400000 <= 7 ? (m.get(keys[k]) ?? null) : null;
  };
  const sorted = per.map((x) => ({ ...x, capK: [...x.cap.keys()].sort(), peK: [...x.pe.keys()].sort() }));
  const out = new Map<string, number>();
  for (const [d, idxPe] of pe) {
    const c = cap.get(d);
    if (!c || idxPe <= 0) continue;
    let vCap = 0,
      vE = 0;
    for (const x of sorted) {
      const mc = near(x.cap, x.capK, d);
      const p = near(x.pe, x.peK, d);
      if (mc == null || p == null) continue;
      vCap += mc;
      vE += mc / p;
    }
    const e = c / idxPe - vE;
    if (vCap > 0 && e > 0) out.set(d, Math.round(((c - vCap) / e) * 1000) / 1000);
  }
  return out;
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
  let ex = new Map<string, number>();
  if (group === "VNINDEX") {
    try {
      ex = await getPeExVingroup(pe);
      console.log(`  peExVin: ${ex.size} ngày, mới nhất ${[...ex.entries()].sort()[ex.size - 1]?.join(" = ")}`);
    } catch (e) {
      console.log(`  peExVin: lỗi ${e instanceof Error ? e.message : e}`);
    }
  }
  return dates.map((d) => ({ d, pe: pe.get(d) ?? null, pb: pb.get(d) ?? null, ...(ex.size ? { peExVin: ex.get(d) ?? null } : {}) }));
}
