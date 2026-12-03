import { fetchWithTimeout } from "./http.js";
import { STOCK_UNIVERSE } from "./universe.js";
import type { SearchResult } from "./types.js";

// Danh sách toàn bộ mã đang niêm yết/đăng ký giao dịch (HOSE, HNX, UPCoM: cổ phiếu, ETF, quỹ đóng)
// để ô tìm kiếm tìm được mọi doanh nghiệp, không chỉ ~200 mã trong universe.ts.
// Nguồn: VNDirect finfo (công khai, không có cấp phép). Giữ trong bộ nhớ 12 giờ; lỗi thì dùng bản cũ
// hoặc rơi về universe.ts.

const URL_ALL =
  "https://api-finfo.vndirect.com.vn/v4/stocks?q=type:STOCK,ETF,IFC~status:LISTED&fields=code,companyName,shortName,floor,type&size=3000";
const TTL = 12 * 3600_000;

export interface ListedStock {
  symbol: string;
  name: string;
  exchange: string;
}

let cache: { at: number; list: ListedStock[] } | null = null;
let inflight: Promise<ListedStock[]> | null = null;

async function load(): Promise<ListedStock[]> {
  const r = await fetchWithTimeout(
    URL_ALL,
    { headers: { Accept: "application/json", Referer: "https://www.vndirect.com.vn/", Origin: "https://www.vndirect.com.vn", "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/130.0 Safari/537.36" } },
    12000,
  );
  if (!r.ok) throw new Error(`VNDirect ${r.status}`);
  const j: any = await r.json();
  const curated = new Map(STOCK_UNIVERSE.map((s) => [s.symbol.toUpperCase(), s]));
  const list: ListedStock[] = (Array.isArray(j?.data) ? j.data : [])
    .filter((x: any) => typeof x?.code === "string" && /^[A-Z0-9]{3,10}$/.test(x.code))
    .map((x: any) => {
      const c = curated.get(x.code);
      // tên trong universe.ts được rà tay nên ưu tiên; VNDirect đôi khi còn giữ tên cũ
      const name = c?.name ?? String(x.companyName ?? x.shortName ?? x.code).trim();
      const exchange = String(x.floor ?? c?.exchange ?? "").toUpperCase() === "UPCOM" ? "UPCOM" : String(x.floor ?? c?.exchange ?? "");
      return { symbol: x.code, name, exchange };
    });
  if (list.length < 500) throw new Error("Danh sách mã quá ngắn");
  return list;
}

export async function getListedStocks(): Promise<ListedStock[]> {
  if (cache && Date.now() - cache.at < TTL) return cache.list;
  try {
    // trên Workers không dùng chung promise giữa các yêu cầu được, nhưng trong một yêu cầu thì vẫn gộp
    inflight ??= load();
    const list = await inflight;
    cache = { at: Date.now(), list };
    return list;
  } catch {
    return cache?.list ?? STOCK_UNIVERSE.map((s) => ({ symbol: s.symbol, name: s.name, exchange: s.exchange }));
  } finally {
    inflight = null;
  }
}

const fold = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .toLowerCase();

/** Tìm theo mã (ưu tiên khớp đúng, rồi bắt đầu bằng) và theo tên (không dấu). */
export async function searchListed(query: string, limit = 10): Promise<SearchResult[]> {
  const q = query.trim();
  if (!q) return [];
  const qu = q.toUpperCase();
  const qf = fold(q);
  const list = await getListedStocks();
  const scored: { s: ListedStock; score: number }[] = [];
  for (const s of list) {
    let score = 0;
    if (s.symbol === qu) score = 100;
    else if (s.symbol.startsWith(qu)) score = 80 - s.symbol.length;
    else if (s.symbol.includes(qu)) score = 50;
    else if (qf.length >= 2 && fold(s.name).includes(qf)) score = 20;
    if (score) scored.push({ s, score });
  }
  scored.sort((a, b) => b.score - a.score || a.s.symbol.localeCompare(b.s.symbol));
  return scored.slice(0, limit).map(({ s }) => ({ symbol: s.symbol, name: s.name, exchange: s.exchange }));
}

export async function listedName(symbol: string): Promise<string | null> {
  const list = await getListedStocks();
  return list.find((s) => s.symbol === symbol.toUpperCase())?.name ?? null;
}
