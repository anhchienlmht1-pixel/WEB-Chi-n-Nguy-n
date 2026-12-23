import { CAFEF_INDEX, getForeignDay, getMarketForeign, type ForeignStockRow, type MarketForeignDay } from "../providers/cafefFlows.js";
import { SECTOR_MAP } from "../data/sectorMap.js";
import { readPrecomputed, writePrecomputed } from "./precomputed.js";

// Trang Khối ngoại: số liệu tính sẵn mỗi chiều (GitHub Actions), máy chủ web chỉ đọc.
//  - market: mua/bán ròng toàn sàn từng phiên ~1 năm (HOSE, HNX, UPCoM) + điểm chỉ số;
//  - windows: theo 1 / 5 / 20 / 60 phiên gần nhất — top mã mua ròng, bán ròng và tổng theo ngành (HOSE).
// Nguồn: CafeF (cafef.vn/du-lieu) — không phải API có cấp phép.

export const FOREIGN_WINDOWS = [1, 5, 20, 60] as const;
export type ForeignWindow = (typeof FOREIGN_WINDOWS)[number];

export interface ForeignStockAgg {
  s: string;
  buy: number;
  sell: number;
  net: number;
}
export interface ForeignWindowAgg {
  from: string;
  to: string;
  sessions: number;
  topBuy: ForeignStockAgg[];
  topSell: ForeignStockAgg[];
  sectors: { name: string; net: number; n: number }[];
}
export interface ForeignFlows {
  sessionDate: string;
  asOf: string;
  market: Record<keyof typeof CAFEF_INDEX, MarketForeignDay[]>;
  windows: Record<string, ForeignWindowAgg>;
}
/** Dữ liệu thô từng phiên, giữ lại để lần sau chỉ tải phiên mới. */
interface ForeignDays {
  days: { date: string; rows: ForeignStockRow[] }[];
}

const KEEP = 60;

export function aggregate(days: ForeignDays["days"], n: number): ForeignWindowAgg | null {
  const use = days.slice(-n);
  if (use.length === 0) return null;
  const by = new Map<string, ForeignStockAgg>();
  for (const d of use)
    for (const [s, b, sl] of d.rows) {
      const a = by.get(s) ?? { s, buy: 0, sell: 0, net: 0 };
      a.buy += b;
      a.sell += sl;
      a.net += b - sl;
      by.set(s, a);
    }
  const all = [...by.values()].filter((a) => a.net !== 0);
  const sec = new Map<string, { name: string; net: number; n: number }>();
  for (const a of all) {
    const g = SECTOR_MAP[a.s];
    if (!g) continue;
    const x = sec.get(g) ?? { name: g, net: 0, n: 0 };
    x.net += a.net;
    x.n++;
    sec.set(g, x);
  }
  return {
    from: use[0].date,
    to: use[use.length - 1].date,
    sessions: use.length,
    topBuy: all.filter((a) => a.net > 0).sort((a, b) => b.net - a.net).slice(0, 10),
    topSell: all.filter((a) => a.net < 0).sort((a, b) => a.net - b.net).slice(0, 10),
    sectors: [...sec.values()].sort((a, b) => b.net - a.net),
  };
}

// Làm mới NHANH số liệu khối ngoại TOÀN SÀN từ CafeF ngay trên máy chủ (dùng khi
// bản tính sẵn bị cũ). Chỉ lấy phần thị trường (getMarketForeign — vài trang mỗi
// sàn, nhẹ); phần theo mã (windows) giữ lại từ bản tính sẵn cũ để không phải quét
// từng mã (rất tốn). Đủ để headline, luỹ kế và biểu đồ 60 phiên luôn cập nhật.
export async function refreshForeignMarket(prev: ForeignFlows | null): Promise<ForeignFlows> {
  const [hose, hnx, upcom] = await Promise.all([
    getMarketForeign(CAFEF_INDEX.HOSE),
    getMarketForeign(CAFEF_INDEX.HNX).catch(() => prev?.market.HNX ?? []),
    getMarketForeign(CAFEF_INDEX.UPCOM).catch(() => prev?.market.UPCOM ?? []),
  ]);
  if (hose.length === 0) {
    if (prev) return prev;
    throw new Error("CafeF không trả lịch sử khối ngoại HOSE");
  }
  return {
    sessionDate: hose[hose.length - 1].date,
    asOf: new Date().toISOString(),
    market: { HOSE: hose, HNX: hnx, UPCOM: upcom },
    windows: prev?.windows ?? {},
  };
}

export async function buildForeignFlows(): Promise<ForeignFlows> {
  const [hose, hnx, upcom] = await Promise.all([
    getMarketForeign(CAFEF_INDEX.HOSE),
    getMarketForeign(CAFEF_INDEX.HNX).catch(() => []),
    getMarketForeign(CAFEF_INDEX.UPCOM).catch(() => []),
  ]);
  if (hose.length === 0) throw new Error("CafeF không trả lịch sử khối ngoại HOSE");

  // từng mã: dùng lại phiên đã có, chỉ tải phiên còn thiếu trong 60 phiên gần nhất
  const want = hose.slice(-KEEP).map((d) => d.date);
  const prev = await readPrecomputed<ForeignDays>("foreign-days").catch(() => null);
  const have = new Map((prev?.days ?? []).map((d) => [d.date, d] as const));
  const days: ForeignDays["days"] = [];
  for (const date of want) {
    const old = have.get(date);
    if (old && old.rows.length > 0) {
      days.push(old);
      continue;
    }
    const rows = await getForeignDay(date).catch(() => [] as ForeignStockRow[]);
    if (rows.length > 0) days.push({ date, rows });
  }
  // giá trị làm tròn tới triệu đồng cho gọn file
  const compact = days.map((d) => ({ date: d.date, rows: d.rows.map(([s, b, sl]) => [s, Math.round(b / 1e6) * 1e6, Math.round(sl / 1e6) * 1e6] as ForeignStockRow) }));
  if (process.env.PRECOMPUTE_OUT_DIR || process.env.BLOB_READ_WRITE_TOKEN) await writePrecomputed("foreign-days", { days: compact });

  const windows: Record<string, ForeignWindowAgg> = {};
  for (const n of FOREIGN_WINDOWS) {
    const a = aggregate(compact, n);
    if (a) windows[String(n)] = a;
  }
  return {
    sessionDate: hose[hose.length - 1].date,
    asOf: new Date().toISOString(),
    market: { HOSE: hose, HNX: hnx, UPCOM: upcom },
    windows,
  };
}
