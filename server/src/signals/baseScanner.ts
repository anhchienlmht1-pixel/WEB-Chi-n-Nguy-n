import { getHistoryWithFallback } from "../providers/fallback.js";
import { getVpsExchangeSymbols } from "../providers/vpsProvider.js";
import { HOSE_SNAPSHOT } from "../providers/hoseList.js";
import { STOCK_UNIVERSE } from "../providers/universe.js";
import { getListedStocks } from "../providers/listedStocks.js";
import { dedupeSameDay, latestSma, mapWithConcurrency } from "./maScanner.js";
import { lastClosedSessionDate } from "./sessionClose.js";
import type { HistoryPoint } from "../providers/types.js";

// Bộ lọc "siết nền" (nền giá co hẹp) chạy trong job tính sẵn sau phiên.
// Chỉ là số đo kỹ thuật trên giá/khối lượng ngày, không phải khuyến nghị mua bán.
//
// Số đo cho từng mã (giá theo nghìn đồng, khối lượng theo cổ phiếu):
//  - range20: biên độ 20 phiên gần nhất = (cao nhất − thấp nhất) / cao nhất
//  - range2, range3: biên độ của 20 phiên trước đó (phiên 21–40) và phiên 41–60
//    → "co dần" khi range20 < range2 < range3 (các nhịp dao động hẹp dần)
//  - volRatio: KL trung bình 10 phiên / KL trung bình 50 phiên (< 0,7 là khối lượng cạn)
//  - value20: giá trị giao dịch trung bình 20 phiên (tỷ đồng)
//  - ma50, ma200, cách đỉnh nền (cao nhất 20 phiên) và cách đỉnh 52 tuần
// Giữ mọi mã có range20 ≤ 15% và value20 ≥ 3 tỷ để trang web tự lọc thêm.

export interface TightBase {
  symbol: string;
  name: string;
  exchange: string;
  price: number;
  changePercent: number;
  range20: number;
  range2: number | null;
  range3: number | null;
  contracting: boolean;
  volRatio: number | null;
  value20: number;
  ma50: number | null;
  ma200: number | null;
  /** % từ giá hiện tại lên đỉnh nền (cao nhất 20 phiên) */
  toPivot: number;
  pivot: number;
  /** % từ giá hiện tại lên đỉnh 52 tuần */
  toHigh52: number | null;
  /** 60 giá đóng cửa gần nhất cho biểu đồ nhỏ */
  spark: number[];
}

export interface TightBaseScan {
  sessionDate: string;
  scanned: number;
  items: TightBase[];
}

const rangeOf = (pts: HistoryPoint[]): number | null => {
  if (pts.length < 10) return null;
  const hi = Math.max(...pts.map((p) => p.high));
  const lo = Math.min(...pts.map((p) => p.low));
  return hi > 0 ? ((hi - lo) / hi) * 100 : null;
};
const avg = (xs: number[]) => (xs.length ? xs.reduce((a, x) => a + x, 0) / xs.length : 0);

export function measureBase(pts: HistoryPoint[]): Omit<TightBase, "symbol" | "name" | "exchange"> | null {
  if (pts.length < 60) return null;
  const last = pts[pts.length - 1];
  const prev = pts[pts.length - 2];
  const w1 = pts.slice(-20);
  const r1 = rangeOf(w1);
  if (r1 == null) return null;
  const r2 = rangeOf(pts.slice(-40, -20));
  const r3 = rangeOf(pts.slice(-60, -40));
  const vol10 = avg(pts.slice(-10).map((p) => p.volume));
  const vol50 = avg(pts.slice(-50).map((p) => p.volume));
  const value20 = avg(w1.map((p) => (p.close * 1000 * p.volume) / 1e9));
  const closes = pts.map((p) => p.close);
  const pivot = Math.max(...w1.map((p) => p.high));
  const y = pts.slice(-250);
  const hi52 = y.length >= 120 ? Math.max(...y.map((p) => p.high)) : null;
  return {
    price: last.close,
    changePercent: prev?.close ? ((last.close - prev.close) / prev.close) * 100 : 0,
    range20: r1,
    range2: r2,
    range3: r3,
    contracting: r2 != null && r3 != null && r1 < r2 && r2 < r3,
    volRatio: vol50 > 0 ? vol10 / vol50 : null,
    value20,
    ma50: latestSma(closes, 50),
    ma200: latestSma(closes, 200),
    toPivot: pivot > 0 ? ((pivot - last.close) / last.close) * 100 : 0,
    pivot,
    toHigh52: hi52 ? ((hi52 - last.close) / last.close) * 100 : null,
    spark: closes.slice(-60),
  };
}

export async function scanTightBases(): Promise<TightBaseScan> {
  const seen = new Map<string, string>(); // mã → sàn
  const add = (syms: string[], ex: string) => syms.forEach((s) => !seen.has(s) && seen.set(s, ex));
  let hose: string[] = [];
  try {
    hose = await getVpsExchangeSymbols("hose");
  } catch {
    hose = [];
  }
  add(hose.length > 250 ? hose : HOSE_SNAPSHOT, "HOSE");
  try {
    add(await getVpsExchangeSymbols("hnx"), "HNX");
  } catch {
    /* thiếu HNX vẫn quét tiếp */
  }
  for (const s of STOCK_UNIVERSE) if (!seen.has(s.symbol)) seen.set(s.symbol, s.exchange);

  const names = new Map<string, { name: string; exchange?: string }>();
  for (const s of STOCK_UNIVERSE) names.set(s.symbol, { name: s.name, exchange: s.exchange });
  try {
    for (const s of await getListedStocks()) if (!names.has(s.symbol)) names.set(s.symbol, { name: s.name, exchange: s.exchange });
  } catch {
    /* không có tên thì để trống */
  }

  const closed = lastClosedSessionDate();
  let sessionDate = "";
  let scanned = 0;
  const items: TightBase[] = [];
  const lastDay = new Map<string, string>();
  await mapWithConcurrency([...seen.entries()], 10, async ([sym, ex]) => {
    try {
      // chỉ dùng phiên đã đóng cửa: chạy giữa phiên thì bỏ cây nến dở dang của hôm nay
      const pts = dedupeSameDay((await getHistoryWithFallback(sym, "1Y")).points).filter((p) => p.time.slice(0, 10) <= closed);
      const m = measureBase(pts);
      if (!m) return;
      scanned++;
      const d = pts[pts.length - 1].time.slice(0, 10);
      if (d > sessionDate) sessionDate = d;
      if (m.range20 > 15 || m.value20 < 3) return;
      const meta = names.get(sym);
      lastDay.set(sym, d);
      items.push({ symbol: sym, name: meta?.name ?? "", exchange: meta?.exchange ?? ex, ...m });
    } catch {
      /* một mã lỗi không làm hỏng cả lượt quét */
    }
  });
  // bỏ mã chưa cập nhật phiên mới nhất (ngừng giao dịch, hủy niêm yết…)
  const fresh = items.filter((x) => lastDay.get(x.symbol) === sessionDate);
  fresh.sort((a, b) => a.range20 - b.range20);
  if (scanned === 0) throw new Error("không lấy được lịch sử giá");
  return { sessionDate, scanned, items: fresh };
}
