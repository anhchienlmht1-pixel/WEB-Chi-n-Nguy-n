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
  /** room còn lại (số cổ phiếu) cuối phiên */
  room?: number;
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
    .map((x) => ({ date: iso(x.Ngay), buy: num(x.GtMua), sell: num(x.GtBan), net: num(x.GtMua) - num(x.GtBan), own: x.DangSoHuu != null ? num(x.DangSoHuu) : undefined, room: x.RoomConLai != null ? num(x.RoomConLai) : undefined }))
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

// ---- Khối ngoại toàn thị trường (trang Khối ngoại) ----

export interface MarketForeignDay extends FlowDay {
  /** điểm chỉ số cuối phiên (lấy từ cột "Thay đổi" của CafeF), null nếu nguồn ghi 0 */
  close: number | null;
}

/** Mã chỉ số CafeF dùng cho khối ngoại toàn sàn. */
export const CAFEF_INDEX = { HOSE: "VNINDEX", HNX: "HNX-INDEX", UPCOM: "UPCOM-INDEX" } as const;

const viNum = (s: string) => Number(s.replace(/\./g, "").replace(",", "."));

/** Mua/bán của khối ngoại toàn sàn từng phiên (khoảng 1 năm), xếp cũ → mới. */
export async function getMarketForeign(indexSymbol: string, size = 260): Promise<MarketForeignDay[]> {
  const PAGE = 30;
  const url = (i: number) => `GDKhoiNgoai.ashx?Symbol=${encodeURIComponent(indexSymbol)}&StartDate=&EndDate=&PageIndex=${i}&PageSize=${PAGE}`;
  const first = await getJson(url(1));
  const total = Math.min(size, Number(first?.Data?.TotalCount) || 0);
  const pages = Math.max(1, Math.ceil(total / PAGE));
  const rest = await Promise.all(Array.from({ length: pages - 1 }, (_, k) => getJson(url(k + 2)).catch(() => getJson(url(k + 2))).catch(() => null)));
  const rows: any[] = [first, ...rest].flatMap((j) => (j?.Data?.Data ?? []) as any[]);
  const seen = new Set<string>();
  return rows
    .map((x) => {
      const c = viNum(String(x.ThayDoi ?? "").split(" ")[0] ?? "");
      return { date: iso(x.Ngay), buy: num(x.GtMua), sell: num(x.GtBan), net: num(x.GtMua) - num(x.GtBan), close: Number.isFinite(c) && c > 0 ? c : null };
    })
    .filter((x) => x.date && !seen.has(x.date) && (seen.add(x.date), true))
    .sort((a, b) => a.date.localeCompare(b.date));
}

/** [mã, giá trị mua, giá trị bán] (đồng) */
export type ForeignStockRow = [string, number, number];

/** Mua/bán của khối ngoại từng mã HOSE trong MỘT phiên (CafeF nhận ngày dạng MM/DD/YYYY). */
export async function getForeignDay(dateIso: string): Promise<ForeignStockRow[]> {
  const [y, m, d] = dateIso.split("-");
  const PAGE = 30;
  const url = (i: number) => `GDKhoiNgoai.ashx?Symbol=&StartDate=${m}/${d}/${y}&EndDate=${m}/${d}/${y}&PageIndex=${i}&PageSize=${PAGE}`;
  const first = await getJson(url(1));
  const pages = Math.ceil((Number(first?.Data?.TotalCount) || 0) / PAGE);
  const rows: any[] = [...(first?.Data?.Data ?? [])];
  // lần lượt từng nhóm 5 trang để không dồn quá nhiều yêu cầu cùng lúc
  for (let i = 2; i <= pages; i += 5) {
    const batch = await Promise.all(
      Array.from({ length: Math.min(5, pages - i + 1) }, (_, k) => getJson(url(i + k)).catch(() => getJson(url(i + k)))),
    );
    for (const j of batch) rows.push(...((j?.Data?.Data ?? []) as any[]));
  }
  const out = new Map<string, ForeignStockRow>();
  for (const x of rows) if (iso(x.Ngay) === dateIso && x.Symbol) out.set(String(x.Symbol), [String(x.Symbol), num(x.GtMua), num(x.GtBan)]);
  return [...out.values()];
}
