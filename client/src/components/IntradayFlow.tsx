import { Area, AreaChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { usePolling } from "../hooks/usePolling";
import { useLivePoll } from "../hooks/useMarketClock";

// Diễn biến trong phiên trên trang Toàn cảnh:
//  1. Khối lượng khớp lũy kế HOSE: phiên này so với phiên trước, cùng giờ (nến 1 phút VN-Index của KBS).
//  2. Mua / bán chủ động nhóm VN30 theo từng 5 phút (lệnh khớp của VPS), có đường VN-Index phía trên.
// Trình duyệt gọi thẳng nguồn (KBS, VPS cho phép), không qua máy chủ web nên không tốn lượt Workers.
// Chỉ là số liệu khớp lệnh, không kèm nhận định mua bán.

const CARD = "rounded-[18px] border border-[var(--sm-line)] bg-[var(--sm-chart)] shadow-[0_1px_2px_rgba(31,43,29,0.04),0_8px_24px_-12px_rgba(31,43,29,0.12)]";
const KBS = "https://kbbuddywts.kbsec.com.vn/iis-server/investment";
const VPS = "https://bgapidatafeed.vps.com.vn";
const UP = "var(--heat-up)";
const DN = "var(--heat-down)";

const vn = (n: number, d = 0) => n.toLocaleString("vi-VN", { minimumFractionDigits: d, maximumFractionDigits: d });

// trục thời gian bỏ giờ nghỉ trưa: 09:00 → 0, 11:30 → 150, 13:00 → 150, 15:00 → 270
const toX = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  const t = h * 60 + m;
  if (t <= 11 * 60 + 30) return Math.max(0, t - 9 * 60);
  return 150 + Math.max(0, t - 13 * 60);
};
const fromX = (x: number) => {
  const t = x <= 150 ? 9 * 60 + x : 13 * 60 + (x - 150);
  return `${String(Math.floor(t / 60)).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}`;
};
const TICKS = [0, 60, 120, 150, 210, 270];
const tickFmt = (x: number) => (x === 150 ? "11:30 | 13:00" : fromX(x));
const dmy = (d: string) => d.split("-").reverse().join("/");

interface Bar {
  t: string; // "YYYY-MM-DD HH:MM"
  c: number;
  v: number;
}
const kbsDate = (d: Date) => `${String(d.getUTCDate()).padStart(2, "0")}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${d.getUTCFullYear()}`;

// KBS trả tối đa ~560 nến mỗi lần (cắt bớt ngày cũ), nên hỏi TỪNG NGÀY một, lùi dần tới khi có đủ 2 phiên
async function dayBars(d: Date): Promise<Bar[]> {
  const k = kbsDate(d);
  const r = await fetch(`${KBS}/index/VNINDEX/data_1P?sdate=${k}&edate=${k}`);
  if (!r.ok) throw new Error(`KBS ${r.status}`);
  const j = await r.json();
  const iso = `${k.slice(6)}-${k.slice(3, 5)}-${k.slice(0, 2)}`;
  return ((j?.data_1P ?? []) as Bar[]).filter((b) => b && b.t?.startsWith(iso) && b.v >= 0).sort((a, b) => a.t.localeCompare(b.t));
}
async function fetchIndexSessions() {
  const found: { date: string; bars: Bar[] }[] = [];
  const now = Date.now() + 7 * 3600_000;
  for (let i = 0; i < 10 && found.length < 2; i++) {
    const d = new Date(now - i * 86400_000);
    if (d.getUTCDay() === 0 || d.getUTCDay() === 6) continue;
    const bars = await dayBars(d);
    if (bars.length > 0) found.push({ date: bars[0].t.slice(0, 10), bars });
  }
  const pick = (x?: { bars: Bar[] }) => (x ? x.bars.map((b) => ({ x: toX(b.t.slice(11, 16)), c: b.c, v: b.v })) : []);
  return { today: found[0]?.date, prev: found[1]?.date, cur: pick(found[0]), old: pick(found[1]) };
}

interface VpsTrade {
  time?: string;
  lastPrice?: number;
  lastVol?: number;
  side?: string;
}
async function fetchVn30Flow() {
  const list: string[] = await fetch(`${VPS}/getlistckindex/VN30`).then((r) => r.json());
  if (!Array.isArray(list) || list.length === 0) throw new Error("Không lấy được danh sách VN30");
  const buckets = new Map<number, { bu: number; sd: number }>();
  let ok = 0;
  await Promise.all(
    list.map(async (s) => {
      try {
        const arr: VpsTrade[] = await fetch(`${VPS}/getliststocktrade/${encodeURIComponent(s)}`).then((r) => r.json());
        if (!Array.isArray(arr)) return;
        ok++;
        for (const t of arr) {
          if ((t.side !== "B" && t.side !== "S") || !t.time || !t.lastPrice || !t.lastVol) continue;
          const x = Math.floor(toX(t.time.slice(0, 5)) / 5) * 5; // nhóm 5 phút
          const val = t.lastPrice * 1000 * t.lastVol * 10; // giá nghìn đồng, khối lượng đơn vị 10 cp
          const b = buckets.get(x) ?? { bu: 0, sd: 0 };
          if (t.side === "B") b.bu += val;
          else b.sd += val;
          buckets.set(x, b);
        }
      } catch {
        /* một mã lỗi thì bỏ qua mã đó */
      }
    }),
  );
  const rows = [...buckets.entries()].sort((a, b) => a[0] - b[0]).map(([x, b]) => ({ x, bu: b.bu / 1e9, sd: b.sd / 1e9 }));
  const bu = rows.reduce((a, r) => a + r.bu, 0), sd = rows.reduce((a, r) => a + r.sd, 0);
  return { rows, bu, sd, ok, total: list.length };
}

function Head({ title, sub, right }: { title: string; sub: string; right?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-2">
      <div>
        <h2 className="text-[1.2rem] text-[var(--sm-egg)]">{title}</h2>
        <p className="mt-0.5 text-[0.8rem] text-[var(--sm-mut)]">{sub}</p>
      </div>
      {right}
    </div>
  );
}

const Empty = ({ text }: { text: string }) => <p className="grid h-[280px] place-items-center text-[0.9rem] text-[var(--sm-mut)]">{text}</p>;

function VolumeVsPrev() {
  const q = usePolling(fetchIndexSessions, [], useLivePoll(60_000));
  const d = q.data;
  // lũy kế theo phút, ghép hai phiên trên cùng trục giờ
  const rows: { x: number; cur?: number; old?: number }[] = [];
  if (d) {
    const m = new Map<number, { x: number; cur?: number; old?: number }>();
    let a = 0;
    for (const b of d.old) (a += b.v), m.set(b.x, { ...(m.get(b.x) ?? { x: b.x }), old: a / 1e6 });
    a = 0;
    for (const b of d.cur) (a += b.v), m.set(b.x, { ...(m.get(b.x) ?? { x: b.x }), cur: a / 1e6 });
    rows.push(...[...m.values()].sort((p, r) => p.x - r.x));
  }
  const lastCur = d?.cur.length ? d.cur[d.cur.length - 1] : null;
  const curTot = d ? d.cur.reduce((a, b) => a + b.v, 0) : 0;
  const prevSame = d && lastCur ? d.old.filter((b) => b.x <= lastCur.x).reduce((a, b) => a + b.v, 0) : 0;
  const pct = prevSame > 0 ? (curTot / prevSame - 1) * 100 : null;
  return (
    <section className={`${CARD} flex h-full flex-col p-5`} aria-label="Khối lượng khớp lũy kế so với phiên trước">
      <Head
        title="Thanh khoản so với phiên trước"
        sub={d?.prev ? `Khối lượng khớp lũy kế HOSE, phiên ${dmy(d.today)} so với ${dmy(d.prev)} cùng giờ` : "Khối lượng khớp lũy kế HOSE"}
        right={
          pct != null && lastCur ? (
            <p className="text-right text-[0.85rem] text-[var(--sm-egg2)]">
              Đến {fromX(lastCur.x)}:{" "}
              <b className="tabular-nums" style={{ color: pct >= 0 ? UP : DN }}>
                {pct >= 0 ? "+" : "−"}
                {vn(Math.abs(pct), 1)}%
              </b>
              <br />
              <span className="text-[0.78rem] text-[var(--sm-mut)] tabular-nums">
                {vn(curTot / 1e6)} / {vn(prevSame / 1e6)} triệu cp
              </span>
            </p>
          ) : null
        }
      />
      {q.error && !d ? (
        <Empty text="Chưa tải được nến phút của VN-Index" />
      ) : !d ? (
        <div className="mt-3 h-[280px] animate-pulse rounded-xl bg-[var(--ab-skel)]" />
      ) : (
        <div className="mt-3 h-[280px] lg:flex-1">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={rows} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
              <CartesianGrid vertical={false} stroke="var(--sm-line)" strokeDasharray="3 3" />
              <XAxis dataKey="x" type="number" domain={[0, 270]} ticks={TICKS} tickFormatter={tickFmt} tickLine={false} axisLine={false} />
              <YAxis width={48} tickLine={false} axisLine={false} tickFormatter={(v) => vn(v)} />
              <Tooltip
                labelFormatter={(x) => fromX(Number(x))}
                formatter={(v, n) => [`${vn(Number(v), 1)} triệu cp`, n === "cur" ? `Phiên ${dmy(d.today)}` : `Phiên ${dmy(d.prev ?? "")}`]}
              />
              <Area type="monotone" dataKey="old" stroke="var(--chart-3)" strokeWidth={2} fill="var(--chart-3)" fillOpacity={0.18} connectNulls dot={false} isAnimationActive={false} />
              <Area type="monotone" dataKey="cur" stroke="var(--chart-1)" strokeWidth={2} fill="var(--chart-1)" fillOpacity={0.28} connectNulls dot={false} isAnimationActive={false} />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      )}
      <div className="mt-2 flex gap-4 text-[0.78rem] text-[var(--sm-egg2)]">
        <span className="flex items-center gap-1.5">
          <i className="h-2 w-4 rounded-sm bg-[var(--chart-1)]" />
          Phiên {d ? dmy(d.today) : "này"}
        </span>
        <span className="flex items-center gap-1.5">
          <i className="h-2 w-4 rounded-sm bg-[var(--chart-3)]" />
          Phiên {d?.prev ? dmy(d.prev) : "trước"}
        </span>
      </div>
    </section>
  );
}

function ActiveFlow() {
  const poll = useLivePoll(120_000);
  const f = usePolling(fetchVn30Flow, [], poll);
  const idx = usePolling(fetchIndexSessions, [], useLivePoll(60_000));
  const d = f.data;
  const line = (idx.data?.cur ?? []).map((b) => ({ x: b.x, c: b.c }));
  const net = d ? d.bu - d.sd : 0;
  return (
    <section className={`${CARD} flex h-full flex-col p-5`} aria-label="Mua bán chủ động nhóm VN30">
      <Head
        title="Mua / bán chủ động · VN30"
        sub="Giá trị lệnh khớp theo chiều chủ động của 30 mã VN30, gộp mỗi 5 phút (không tính ATO, ATC)"
        right={
          d ? (
            <p className="text-right text-[0.85rem] text-[var(--sm-egg2)]">
              Ròng chủ động{" "}
              <b className="tabular-nums" style={{ color: net >= 0 ? UP : DN }}>
                {net >= 0 ? "+" : "−"}
                {vn(Math.abs(net) / 1e9)} tỷ
              </b>
              <br />
              <span className="text-[0.78rem] text-[var(--sm-mut)] tabular-nums">
                Mua {vn(d.bu / 1e9)} · Bán {vn(d.sd / 1e9)} tỷ
              </span>
            </p>
          ) : null
        }
      />
      {f.error && !d ? (
        <Empty text="Chưa tải được lệnh khớp VN30" />
      ) : !d ? (
        <div className="mt-3 h-[280px] animate-pulse rounded-xl bg-[var(--ab-skel)]" />
      ) : d.rows.length === 0 ? (
        <Empty text="Chưa có lệnh khớp trong phiên" />
      ) : (
        <div className="mt-3 flex flex-col">
          {/* VN-Index: biểu đồ riêng phía trên, cùng trục giờ (không dùng hai trục y) */}
          <div className="h-[72px]">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={line} margin={{ top: 4, right: 8, bottom: 0, left: 0 }} syncId="vn30flow">
                <XAxis dataKey="x" type="number" domain={[0, 270]} hide />
                <YAxis width={48} domain={["dataMin", "dataMax"]} tickLine={false} axisLine={false} tickCount={2} tickFormatter={(v) => vn(v)} />
                <Tooltip labelFormatter={(x) => fromX(Number(x))} formatter={(v) => [vn(Number(v), 2), "VN-Index"]} />
                <Line type="monotone" dataKey="c" stroke="var(--chart-2)" strokeWidth={1.5} dot={false} isAnimationActive={false} />
              </LineChart>
            </ResponsiveContainer>
          </div>
          <div className="h-[210px]">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={d.rows} margin={{ top: 6, right: 8, bottom: 0, left: 0 }} syncId="vn30flow">
                <CartesianGrid vertical={false} stroke="var(--sm-line)" strokeDasharray="3 3" />
                <XAxis dataKey="x" type="number" domain={[0, 270]} ticks={TICKS} tickFormatter={tickFmt} tickLine={false} axisLine={false} />
                <YAxis width={48} tickLine={false} axisLine={false} tickFormatter={(v) => vn(v)} />
                <Tooltip
                  labelFormatter={(x) => `${fromX(Number(x))}–${fromX(Number(x) + 5)}`}
                  formatter={(v, n) => [`${vn(Number(v), 1)} tỷ`, n === "bu" ? "Mua chủ động" : "Bán chủ động"]}
                />
                <Area type="monotone" dataKey="bu" stroke={UP} strokeWidth={1.5} fill={UP} fillOpacity={0.3} dot={false} isAnimationActive={false} />
                <Area type="monotone" dataKey="sd" stroke={DN} strokeWidth={1.5} fill={DN} fillOpacity={0.3} dot={false} isAnimationActive={false} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}
      <div className="mt-2 flex flex-wrap gap-4 text-[0.78rem] text-[var(--sm-egg2)]">
        <span className="flex items-center gap-1.5">
          <i className="h-2 w-4 rounded-sm" style={{ background: UP }} />
          Mua chủ động
        </span>
        <span className="flex items-center gap-1.5">
          <i className="h-2 w-4 rounded-sm" style={{ background: DN }} />
          Bán chủ động
        </span>
        <span className="flex items-center gap-1.5">
          <i className="h-0.5 w-4 bg-[var(--chart-2)]" />
          VN-Index
        </span>
        {d && d.ok < d.total && <span className="text-[var(--sm-mut)]">Thiếu {d.total - d.ok}/{d.total} mã do nguồn lỗi</span>}
      </div>
    </section>
  );
}

export default function IntradayFlow() {
  return (
    <div className="grid items-stretch gap-6 lg:grid-cols-2">
      <VolumeVsPrev />
      <ActiveFlow />
    </div>
  );
}
