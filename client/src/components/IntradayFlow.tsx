import { Area, AreaChart, Bar, BarChart, CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { usePolling } from "../hooks/usePolling";
import { useLivePoll } from "../hooks/useMarketClock";

// Diễn biến trong phiên trên trang Toàn cảnh:
//  1. Thanh khoản lũy kế HOSE: phiên này so với phiên trước, cùng giờ (nến 1 phút VN-Index của KBS, quy ra tiền theo giá bình quân phiên của VNDirect).
//  2. Mua / bán chủ động nhóm VN30 theo từng 5 phút (lệnh khớp của VPS), có đường VN-Index phía trên.
// Trình duyệt gọi thẳng nguồn (KBS, VPS cho phép), không qua máy chủ web nên không tốn lượt Workers.
// Chỉ là số liệu khớp lệnh, không kèm nhận định mua bán.

const CARD = "rounded-[18px] border border-[var(--sm-line)] bg-[var(--sm-chart)] shadow-[0_1px_2px_rgba(31,43,29,0.04),0_8px_24px_-12px_rgba(31,43,29,0.12)]";
const KBS = "https://kbbuddywts.kbsec.com.vn/iis-server/investment";
const VPS = "https://bgapidatafeed.vps.com.vn";
const VND = "https://api-finfo.vndirect.com.vn/v4";
const UP = "var(--heat-up)";
const DN = "var(--heat-down)";

const vn = (n: number, d = 0) => n.toLocaleString("vi-VN", { minimumFractionDigits: d, maximumFractionDigits: d });

// trục thời gian bỏ giờ nghỉ trưa: 09:00 → 0, 11:30 → 150, 13:00 → 150, 14:45 (hết ATC) → 255.
// Sau 14:45 chỉ còn giao dịch thỏa thuận nên không vẽ.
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
const XMAX = 255;
const TICKS = [0, 60, 120, 150, 210, XMAX];
const tickFmt = (x: number) => (x === 150 ? "11:30 | 13:00" : x === XMAX ? "14:45 (ATC)" : fromX(x));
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
  // KBS có lúc trả trùng nến (cùng phút xuất hiện 2 lần) → cộng dồn bị gấp đôi; giữ một nến mỗi phút
  const byMin = new Map<string, Bar>();
  for (const b of (j?.data_1P ?? []) as Bar[]) if (b && b.t?.startsWith(iso) && b.v >= 0) byMin.set(b.t, b);
  return [...byMin.values()].sort((a, b) => a.t.localeCompare(b.t));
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
  const pick = (x?: { bars: Bar[] }) => (x ? x.bars.map((b) => ({ x: toX(b.t.slice(11, 16)), c: b.c, v: b.v })).filter((b) => b.x <= XMAX) : []);
  // tổng khối lượng & giá trị cả phiên (gồm thỏa thuận) của VNDirect để quy khối lượng từng phút ra tiền
  const px = new Map<string, number>();
  const split = new Map<string, { nm: number; pt: number }>();
  try {
    const j = await fetch(`${VND}/vnmarket_prices?sort=date:desc&size=6&q=code:VNINDEX`).then((r) => r.json());
    for (const r of (j?.data ?? []) as { date?: string; accumulatedVol?: number; accumulatedVal?: number; nmValue?: number; ptValue?: number }[]) {
      if (r.date && r.accumulatedVol && r.accumulatedVal && r.accumulatedVol > 0) px.set(r.date, r.accumulatedVal / r.accumulatedVol);
      if (r.date && r.nmValue != null && r.ptValue != null) split.set(r.date, { nm: r.nmValue, pt: r.ptValue });
    }
  } catch {
    /* không có thì biểu đồ quay về khối lượng */
  }
  const today = found[0]?.date;
  const prev = found[1]?.date;
  return { today, prev, cur: pick(found[0]), old: pick(found[1]), pxCur: today ? px.get(today) ?? null : null, pxOld: prev ? px.get(prev) ?? null : null, splitCur: today ? split.get(today) ?? null : null, splitOld: prev ? split.get(prev) ?? null : null };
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

// Khung chung cho hai thẻ: tiêu đề + mô tả bên trái, 1–2 chỉ số bên phải (nhãn nhỏ, số đậm),
// biểu đồ cao 280px, chú thích dưới cùng. Cùng cỡ chữ trục 11px, cùng lề trục y 44px.
const CH = 280;
const YW = 44;
const TICK = { fontSize: 11, fill: "var(--sm-mut)" } as const;
const AXIS = { tickLine: false, axisLine: false, tick: TICK } as const;

function Kpi({ label, value, color, sub }: { label: string; value: string; color?: string; sub?: string }) {
  return (
    <div className="min-w-0 text-right">
      <p className="text-[0.75rem] text-[var(--sm-mut)]">{label}</p>
      <p className="text-[1.05rem] leading-tight font-semibold whitespace-nowrap tabular-nums" style={{ color }}>
        {value}
      </p>
      {sub && <p className="text-[0.75rem] whitespace-nowrap text-[var(--sm-mut)] tabular-nums">{sub}</p>}
    </div>
  );
}

function Shell({ title, sub, kpis, legend, label, children }: { title: string; sub: string; kpis?: React.ReactNode; legend: React.ReactNode; label: string; children: React.ReactNode }) {
  return (
    <section className={`${CARD} flex h-full min-w-0 flex-col p-5`} aria-label={label}>
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
        <div className="min-w-0 flex-1 basis-64">
          <h2 className="text-[1.2rem] text-[var(--sm-egg)]">{title}</h2>
          <p className="mt-0.5 text-[0.8rem] leading-snug text-[var(--sm-mut)]">{sub}</p>
        </div>
        {kpis && <div className="flex shrink-0 gap-6">{kpis}</div>}
      </div>
      <div className="mt-4 flex-1">{children}</div>
      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-[0.78rem] text-[var(--sm-egg2)]">{legend}</div>
    </section>
  );
}

const Key = ({ color, line, dashed, children }: { color: string; line?: boolean; dashed?: boolean; children: React.ReactNode }) => (
  <span className="flex items-center gap-1.5">
    {line ? (
      <i className="w-4" style={{ borderTop: `2px ${dashed ? "dashed" : "solid"} ${color}` }} />
    ) : (
      <i className="h-2.5 w-2.5 rounded-[3px]" style={{ background: color }} />
    )}
    {children}
  </span>
);

const Empty = ({ text }: { text: string }) => <p className="grid place-items-center text-[0.9rem] text-[var(--sm-mut)]" style={{ height: CH }}>{text}</p>;
const Skel = () => <div className="animate-pulse rounded-xl bg-[var(--ab-skel)]" style={{ height: CH }} />;
// bước tròn số 1–2–2,5–5 × 10ⁿ gần nhất ≥ x
function niceStep(x: number) {
  const e = Math.pow(10, Math.floor(Math.log10(x)));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * e >= x) return m * e;
  return 10 * e;
}
const pctTxt = (p: number) => `${p >= 0 ? "+" : "−"}${vn(Math.abs(p), 1)}%`;
const tyTxt = (v: number) => `${v >= 0 ? "+" : "−"}${vn(Math.abs(v))} tỷ`;

// tách khớp lệnh liên tục / thỏa thuận theo tổng phiên (VNDirect); nguồn phút không tách được nên chỉ so theo phiên
function SplitBars({ today, prev, cur, old }: { today: string; prev: string | null; cur: { nm: number; pt: number }; old: { nm: number; pt: number } | null }) {
  const rows = [
    { label: `Phiên ${dmy(today)}`, note: today === new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10) ? "đến hiện tại" : "cả phiên", ...cur },
    ...(old && prev ? [{ label: `Phiên ${dmy(prev)}`, note: "cả phiên", ...old }] : []),
  ];
  const max = Math.max(...rows.map((r) => r.nm + r.pt));
  return (
    <div className="mt-4 space-y-2 border-t border-[var(--sm-line)] pt-3">
      <div className="flex items-center justify-between text-[0.78rem]">
        <span className="font-semibold text-[var(--sm-egg)]">Khớp lệnh liên tục và thỏa thuận</span>
        <span className="flex gap-3 text-[var(--sm-egg2)]">
          <Key color="var(--chart-1)">Khớp lệnh</Key>
          <Key color="var(--chart-3)">Thỏa thuận</Key>
        </span>
      </div>
      {rows.map((r) => {
        const tot = r.nm + r.pt;
        return (
          <div key={r.label} className="grid grid-cols-[7.5rem_1fr] items-center gap-3 text-[0.78rem]">
            <div className="leading-tight">
              <p className="text-[var(--sm-egg)]">{r.label}</p>
              <p className="text-[var(--sm-mut)]">{r.note}</p>
            </div>
            <div>
              <div className="flex h-3.5 overflow-hidden rounded-[3px]" style={{ width: `${(tot / max) * 100}%` }}>
                <span style={{ width: `${(r.nm / tot) * 100}%`, background: "var(--chart-1)" }} />
                <span style={{ width: `${(r.pt / tot) * 100}%`, background: "var(--chart-3)" }} />
              </div>
              <p className="mt-0.5 tabular-nums text-[var(--sm-egg2)]">
                Khớp lệnh <b className="text-[var(--sm-egg)]">{vn(r.nm / 1e9)} tỷ</b> ({vn((r.nm / tot) * 100, 0)}%) · thỏa thuận <b className="text-[var(--sm-egg)]">{vn(r.pt / 1e9)} tỷ</b> · tổng {vn(tot / 1e9)} tỷ
              </p>
            </div>
          </div>
        );
      })}
    </div>
  );
}

function VolumeVsPrev() {
  const q = usePolling(fetchIndexSessions, [], useLivePoll(60_000));
  const d = q.data;
  // quy ra tiền: khối lượng từng phút × giá bình quân của cả phiên (tổng giá trị / tổng khối lượng, gồm thỏa thuận).
  // Điểm cuối khớp đúng tổng giá trị thật; giữa phiên là ước tính. Thiếu giá bình quân thì giữ khối lượng.
  const money = !!(d?.pxCur && d?.pxOld);
  const kCur = money ? d!.pxCur! / 1e9 : 1 / 1e6;
  const kOld = money ? d!.pxOld! / 1e9 : 1 / 1e6;
  // lũy kế theo phút, ghép hai phiên trên cùng trục giờ
  const rows: { x: number; cur?: number; old?: number }[] = [];
  if (d) {
    const m = new Map<number, { x: number; cur?: number; old?: number }>();
    let a = 0;
    for (const b of d.old) (a += b.v), m.set(b.x, { ...(m.get(b.x) ?? { x: b.x }), old: a * kOld });
    a = 0;
    for (const b of d.cur) (a += b.v), m.set(b.x, { ...(m.get(b.x) ?? { x: b.x }), cur: a * kCur });
    rows.push(...[...m.values()].sort((p, r) => p.x - r.x));
  }
  const lastCur = d?.cur.length ? d.cur[d.cur.length - 1] : null;
  const curTot = d ? d.cur.reduce((a, b) => a + b.v, 0) * kCur : 0;
  const prevSame = d && lastCur ? d.old.filter((b) => b.x <= lastCur.x).reduce((a, b) => a + b.v, 0) * kOld : 0;
  const pct = prevSame > 0 ? (curTot / prevSame - 1) * 100 : null;
  const unit = money ? "tỷ" : "tr cp";
  return (
    <Shell
      label="Thanh khoản lũy kế so với phiên trước"
      title="Thanh khoản so với phiên trước"
      sub={
        money
          ? `Giá trị giao dịch lũy kế HOSE (gồm thỏa thuận), phiên ${dmy(d!.today)} so với ${dmy(d!.prev ?? "")} ở cùng giờ (tỷ đồng) · giữa phiên ước tính theo giá bình quân của phiên`
          : d?.prev
            ? `Khối lượng lũy kế HOSE, phiên ${dmy(d.today)} so với ${dmy(d.prev)} ở cùng giờ (triệu cp)`
            : "Khối lượng lũy kế HOSE (triệu cp)"
      }
      kpis={
        pct != null && lastCur ? (
          <>
            <Kpi label={`Đến ${fromX(lastCur.x)}`} value={`${vn(curTot)} ${unit}`} sub={`phiên trước ${vn(prevSame)}${money ? " (ước tính)" : ""}`} />
            <Kpi label="So với phiên trước" value={pctTxt(pct)} color={pct >= 0 ? UP : DN} />
          </>
        ) : null
      }
      legend={
        <>
          <Key color="var(--chart-1)">Phiên {d ? dmy(d.today) : "này"}</Key>
          <Key color="var(--chart-3)" line dashed>
            Phiên {d?.prev ? dmy(d.prev) : "trước"}
          </Key>
        </>
      }
    >
      {q.error && !d ? (
        <Empty text="Chưa tải được nến phút của VN-Index" />
      ) : !d ? (
        <Skel />
      ) : (
        <div style={{ height: CH }}>
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={rows} margin={{ top: 6, right: 4, bottom: 0, left: 0 }}>
              <CartesianGrid vertical={false} stroke="var(--sm-line)" strokeDasharray="3 3" />
              <XAxis dataKey="x" type="number" domain={[0, XMAX]} ticks={TICKS} tickFormatter={tickFmt} {...AXIS} />
              <YAxis width={YW} tickFormatter={(v) => vn(v)} {...AXIS} />
              <Tooltip
                labelFormatter={(x) => fromX(Number(x))}
                formatter={(v, n) => [money ? `${vn(Number(v))} tỷ` : `${vn(Number(v), 1)} triệu cp`, n === "cur" ? `Phiên ${dmy(d.today)}` : `Phiên ${dmy(d.prev ?? "")}`]}
              />
              <Area type="monotone" dataKey="old" stroke="var(--chart-3)" strokeWidth={1.5} strokeDasharray="5 4" fill="none" connectNulls dot={false} isAnimationActive={false} />
              <Area type="monotone" dataKey="cur" stroke="var(--chart-1)" strokeWidth={2} fill="var(--chart-1)" fillOpacity={0.16} connectNulls dot={false} isAnimationActive={false} />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      )}
      {d?.splitCur && <SplitBars today={d.today!} prev={d.prev ?? null} cur={d.splitCur} old={d.splitOld} />}
    </Shell>
  );
}

function ActiveFlow() {
  const poll = useLivePoll(120_000);
  const f = usePolling(fetchVn30Flow, [], poll);
  const idx = usePolling(fetchIndexSessions, [], useLivePoll(60_000));
  const d = f.data;
  const line = (idx.data?.cur ?? []).map((b) => ({ x: b.x, c: b.c }));
  const cs = line.map((p) => p.c);
  const lo = cs.length ? Math.min(...cs) : 0, hi = cs.length ? Math.max(...cs) : 1;
  // trục VN-Index: 3 vạch tròn số (bước 1/2/5/10…), không để nhãn sát mép bị cắt
  const iStep = niceStep((hi - lo) / 2 || 1);
  const iLo = Math.floor(lo / iStep) * iStep, iHi = Math.ceil(hi / iStep) * iStep;
  const iTicks: number[] = [];
  for (let v = iLo; v <= iHi + 1e-9; v += iStep) iTicks.push(Math.round(v * 100) / 100);
  const net = d ? d.bu - d.sd : 0;
  // bán chủ động vẽ xuống dưới trục 0 (giá trị âm) để không chồng màu lên mua chủ động
  const bars = (d?.rows ?? []).map((r) => ({ x: r.x + 2.5, bu: r.bu, sd: -r.sd }));
  // trục cột: cùng một bước tròn số cho phần mua (trên) và bán (dưới), vạch 0 nằm đúng trên lưới
  const maxBu = Math.max(0, ...bars.map((b) => b.bu)), maxSd = Math.max(0, ...bars.map((b) => -b.sd));
  const bStep = niceStep(Math.max(maxBu, maxSd, 1) / 3);
  const bTop = Math.max(1, Math.ceil(maxBu / bStep)) * bStep, bBot = Math.max(1, Math.ceil(maxSd / bStep)) * bStep;
  const bTicks: number[] = [];
  for (let v = -bBot; v <= bTop + 1e-9; v += bStep) bTicks.push(v);
  const IH = 92;
  return (
    <Shell
      label="Mua bán chủ động nhóm VN30"
      title="Mua / bán chủ động · VN30"
      sub="Giá trị lệnh khớp theo chiều chủ động của 30 mã VN30, mỗi cột 5 phút, không tính ATO và ATC (tỷ đồng)"
      kpis={
        d ? (
          <>
            <Kpi label="Mua chủ động" value={`${vn(d.bu)} tỷ`} color={UP} />
            <Kpi label="Bán chủ động" value={`${vn(d.sd)} tỷ`} color={DN} />
            <Kpi label="Ròng" value={tyTxt(net)} color={net >= 0 ? UP : DN} />
          </>
        ) : null
      }
      legend={
        <>
          <Key color={UP}>Mua chủ động</Key>
          <Key color={DN}>Bán chủ động</Key>
          <Key color="var(--chart-2)" line>
            VN-Index
          </Key>
          {d && d.ok < d.total && <span className="text-[var(--sm-mut)]">Thiếu {d.total - d.ok}/{d.total} mã do nguồn lỗi</span>}
        </>
      }
    >
      {f.error && !d ? (
        <Empty text="Chưa tải được lệnh khớp VN30" />
      ) : !d ? (
        <Skel />
      ) : d.rows.length === 0 ? (
        <Empty text="Chưa có lệnh khớp trong phiên" />
      ) : (
        <div className="flex flex-col" style={{ height: CH }}>
          {/* VN-Index: biểu đồ riêng phía trên, cùng trục giờ (không dùng hai trục y) */}
          <div style={{ height: IH }}>
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={line} margin={{ top: 10, right: 4, bottom: 10, left: 0 }} syncId="vn30flow" syncMethod="value">
                <CartesianGrid vertical={false} stroke="var(--sm-line)" strokeDasharray="3 3" />
                <XAxis dataKey="x" type="number" domain={[0, XMAX]} ticks={TICKS} hide />
                <YAxis width={YW} domain={[iLo, iHi]} ticks={iTicks} interval={0} tickFormatter={(v) => vn(v)} {...AXIS} />
                <Tooltip labelFormatter={(x) => fromX(Number(x))} formatter={(v) => [vn(Number(v), 2), "VN-Index"]} />
                <Line type="monotone" dataKey="c" stroke="var(--chart-2)" strokeWidth={1.5} dot={false} isAnimationActive={false} />
              </LineChart>
            </ResponsiveContainer>
          </div>
          <div className="border-t border-dashed border-[var(--sm-line)]" style={{ height: CH - IH }}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={bars} margin={{ top: 14, right: 4, bottom: 0, left: 0 }} syncId="vn30flow" syncMethod="value" stackOffset="sign" barCategoryGap={1}>
                <CartesianGrid vertical={false} stroke="var(--sm-line)" strokeDasharray="3 3" />
                <XAxis dataKey="x" type="number" domain={[0, XMAX]} ticks={TICKS} tickFormatter={tickFmt} {...AXIS} />
                <YAxis width={YW} domain={[-bBot, bTop]} ticks={bTicks} interval={0} allowDataOverflow tickFormatter={(v) => vn(Math.abs(v))} {...AXIS} />
                <ReferenceLine y={0} stroke="var(--sm-mut)" strokeOpacity={0.5} />
                <Tooltip
                  labelFormatter={(x) => `${fromX(Number(x) - 2.5)}–${fromX(Number(x) + 2.5)}`}
                  formatter={(v, n) => [`${vn(Math.abs(Number(v)), 1)} tỷ`, n === "bu" ? "Mua chủ động" : "Bán chủ động"]}
                />
                <Bar dataKey="bu" stackId="a" fill={UP} barSize={5} radius={[2, 2, 0, 0]} isAnimationActive={false} />
                <Bar dataKey="sd" stackId="a" fill={DN} barSize={5} radius={[0, 0, 2, 2]} isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}
    </Shell>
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
