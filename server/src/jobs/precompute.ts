// Job tính sẵn chạy trên GitHub Actions (.github/workflows/precompute.yml) mỗi
// ngày giao dịch sau 15:00, ghi kết quả ra PRECOMPUTE_OUT_DIR (workflow đẩy lên nhánh
// precomputed-data) hoặc Vercel Blob (signals/precomputed.ts).
// Máy chủ web chỉ đọc kết quả, không tự quét toàn bộ mã nữa.
//
// Chạy tay: cd server && VERCEL_ENV=production PRECOMPUTE_OUT_DIR=/tmp/pre npx tsx src/jobs/precompute.ts
import { scanBuySignalsWithSession } from "../signals/trendScanner.js";
import { getTradeJournal } from "../signals/tradeJournal.js";
import { getSectorWaves, getWaveTails, isComplete } from "../signals/sectorWaves.js";
import { scanMovingAverages } from "../signals/maScanner.js";
import { scanTightBases } from "../signals/baseScanner.js";
import { buildFundInsight } from "../signals/fundInsight.js";
import { buildHoseBreadth } from "../signals/hoseBreadth.js";
import { buildForeignFlows } from "../signals/foreignFlows.js";
import { getIndexValuation } from "../providers/indexValuation.js";
import { getHistoryWithFallback } from "../providers/fallback.js";
import { lastClosedSessionDate } from "../signals/sessionClose.js";
import { readPrecomputed, writePrecomputed as writeBlob, type PrecomputeMeta, type PrecomputedName } from "../signals/precomputed.js";

// Không có nơi ghi: chạy thử, chỉ in kết quả (kiểm tra nguồn dữ liệu).
const DRY = !process.env.PRECOMPUTE_OUT_DIR && !process.env.BLOB_READ_WRITE_TOKEN;
const writePrecomputed = (name: PrecomputedName, data: unknown) =>
  DRY ? Promise.resolve(console.log(`  (chạy thử) ${name}: ${JSON.stringify(data).length.toLocaleString()} ký tự`)) : writeBlob(name, data);

const durations: Record<string, number> = {};
const errors: Record<string, string> = {};

async function run(name: PrecomputedName, fn: () => Promise<unknown>): Promise<void> {
  const t = Date.now();
  try {
    const data = await fn();
    // không ghi đè bản của phiên mới hơn bằng bản cũ hơn (nguồn lịch sử đôi khi trễ khi job chạy muộn)
    const newDate = (data as { sessionDate?: string } | null)?.sessionDate;
    const oldDate = newDate ? (await readPrecomputed<{ sessionDate?: string }>(name).catch(() => null))?.sessionDate : undefined;
    if (newDate && oldDate && oldDate > newDate) {
      console.log(`= ${name}: giữ bản phiên ${oldDate} (lần này chỉ có ${newDate})`);
      return;
    }
    await writePrecomputed(name, data);
    console.log(`✓ ${name} (${((Date.now() - t) / 1000).toFixed(1)}s)`);
  } catch (e) {
    errors[name] = e instanceof Error ? e.message : String(e);
    console.error(`✗ ${name}: ${errors[name]}`);
  }
  durations[name] = Date.now() - t;
}

const closed = lastClosedSessionDate();
console.log(`Tính sẵn cho phiên ${closed} (${process.env.VERCEL_ENV ?? "preview"})`);

await run("trend-signals", async () => {
  const r = await scanBuySignalsWithSession();
  if (r.items.length === 0) throw new Error("danh sách rỗng");
  return r;
});
await run("trade-journal", () => getTradeJournal());
await run("sector-waves", async () => {
  // lịch sử dựng dần theo từng lượt; lặp tới khi đủ hoặc quá 40 lượt
  let r = await getSectorWaves(closed);
  for (let i = 0; i < 40 && !(isComplete(r) && r.sessionDate >= closed); i++) r = await getSectorWaves(closed);
  if (!isComplete(r)) throw new Error(`chưa dựng xong ${r.progress.done}/${r.progress.total}`);
  return r;
});
// giá 250 phiên từng mã cho sóng ngành trong phiên (máy chủ đọc thay cho Vercel Blob)
await run("wave-tails", async () => {
  const t = getWaveTails();
  if (!t) throw new Error("chưa có trạng thái sóng ngành");
  return t;
});
await run("ma-scan", () => scanMovingAverages());
// cổ phiếu siết nền (nền giá co hẹp) cho trang Tín hiệu
await run("tight-bases", () => scanTightBases());
await run("fund-insight", () => buildFundInsight());
await run("hose-breadth", () => buildHoseBreadth());
await run("foreign-flows", () => buildForeignFlows());
// P/E, P/B VN-Index: Vietcap trả rỗng khi gọi từ Cloudflare nên tính sẵn ở đây, máy chủ web chỉ đọc
await run("index-valuation", async () => {
  const points = await getIndexValuation("VNINDEX");
  // kèm điểm đóng cửa VN-Index theo ngày (KBS/VPS) để đối chiếu định giá với điểm số
  try {
    const { points: h } = await getHistoryWithFallback("VNINDEX", "MAX");
    const close = new Map(h.map((p) => [new Date(Date.parse(p.time) + 7 * 3600_000).toISOString().slice(0, 10), p.close]));
    for (const p of points) (p as { close?: number | null }).close = close.get(p.d) ?? null;
    console.log(`  index-valuation: điểm VN-Index ${close.size} phiên`);
  } catch (e) {
    console.log(`  index-valuation: không lấy được điểm VN-Index (${e instanceof Error ? e.message : e})`);
  }
  return { sessionDate: points[points.length - 1].d, group: "VNINDEX", points };
});

const meta: PrecomputeMeta = { generatedAt: new Date().toISOString(), sessionDate: closed, durations, errors };
await writePrecomputed("meta", meta);
console.log(JSON.stringify(meta, null, 2));
if (errors["trend-signals"]) process.exit(1);
