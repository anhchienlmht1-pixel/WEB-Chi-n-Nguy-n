import { fetchWithTimeout } from "./http.js";

// Lịch sử giao dịch khối ngoại và tự doanh theo từng mã, từ trang dữ liệu công khai
// của CafeF (cafef.vn/du-lieu, cùng nguồn bảng "Giao dịch khối ngoại / tự doanh").
// Không phải API có cấp phép: CafeF có thể đổi hoặc chặn bất cứ lúc nào.
// Giá trị theo đồng; ngày dd/mm/yyyy được đổi về yyyy-mm-dd, xếp cũ → mới.
const BASE = "https://cafef.vn/du-lieu/Ajax/PageNew/DataHistory";
const HEADERS = {
  Accept: "application/json, text/plain, */*",
  Referer: "https://cafef.vn/du-lieu/lich-su-giao-dich-vnindex-1.chn",
  "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36",
};

export interface FlowDay {
  date: string;
  buy: number;
  sell: number;
  net: number;
}
export interface ForeignDay extends FlowDay {
  /** % sở hữu của khối ngoại cuối phiên */
  own?: number;
}

const iso = (d: string) => {
  const [dd, mm, yy] = String(d).split("/");
  return yy && mm && dd ? `${yy}-${mm.padStart(2, "0")}-${dd.padStart(2, "0")}` : "";
};
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : Number(v) || 0);

async function getJson(path: string): Promise<any> {
  const r = await fetchWithTimeout(`${BASE}/${path}`, { headers: HEADERS }, 8000);
  if (!r.ok) throw Object.assign(new Error(`CafeF ${r.status}`), { status: 502 });
  return r.json();
}

export async function getForeignHistory(symbol: string, size = 260): Promise<ForeignDay[]> {
  // CafeF trả tối đa 30 phiên mỗi trang cho khối ngoại: lấy trang 1 để biết tổng số, rồi các trang còn lại song song
  const PAGE = 30;
  const url = (i: number) => `GDKhoiNgoai.ashx?Symbol=${encodeURIComponent(symbol)}&StartDate=&EndDate=&PageIndex=${i}&PageSize=${PAGE}`;
  const first = await getJson(url(1));
  const total = Math.min(size, Number(first?.Data?.TotalCount) || 0);
  const pages = Math.max(1, Math.ceil(total / PAGE));
  const rest = await Promise.all(Array.from({ length: pages - 1 }, (_, k) => getJson(url(k + 2)).catch(() => null)));
  const rows: any[] = [first, ...rest].flatMap((j) => (j?.Data?.Data ?? []) as any[]);
  const seen = new Set<string>();
  return rows
    .map((x) => ({ date: iso(x.Ngay), buy: num(x.GtMua), sell: num(x.GtBan), net: num(x.GtMua) - num(x.GtBan), own: x.DangSoHuu != null ? num(x.DangSoHuu) : undefined }))
    .filter((x) => x.date && !seen.has(x.date) && (seen.add(x.date), true))
    .sort((a, b) => a.date.localeCompare(b.date));
}

export async function getPropHistory(symbol: string, size = 260): Promise<FlowDay[]> {
  const j = await getJson(`GDTuDoanh.ashx?Symbol=${encodeURIComponent(symbol)}&StartDate=&EndDate=&PageIndex=1&PageSize=${size}`);
  const rows: any[] = j?.Data?.Data?.ListDataTudoanh ?? [];
  return rows
    .map((x) => ({ date: iso(x.Date), buy: num(x.GtMua), sell: num(x.GtBan), net: num(x.GtMua) - num(x.GtBan) }))
    .filter((x) => x.date)
    .sort((a, b) => a.date.localeCompare(b.date));
}
