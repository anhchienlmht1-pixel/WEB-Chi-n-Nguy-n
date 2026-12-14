import { useMemo, useState, type ReactNode } from "react";
import { Bar, CartesianGrid, Cell, ComposedChart, Area, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { fetchCompanyProfile, fetchFlows, fetchHistory, type FlowDay } from "../api/client";
import { usePolling } from "../hooks/usePolling";

// Tab "Dòng tiền" của trang mã: 5 chỉ báo, mỗi thẻ gồm đường giá phía trên và chỉ báo bên dưới
// (dùng chung trục thời gian, không ghép hai thang đo vào một biểu đồ).
//   1. Dòng tiền          = giá trị khớp phiên × dấu biến động giá (tăng +, giảm −, đứng 0)
//   2. Tăng trưởng KLGD   = KL phiên so với trung bình 20 phiên trước (%)
//   3. Khối ngoại         = mua − bán ròng theo giá trị, cột từng phiên + đường lũy kế
//   4. Tự doanh           = như trên, cho tự doanh công ty chứng khoán
//   5. Giá trị GD/vốn hóa = giá trị khớp ÷ (giá đóng cửa × số CP lưu hành hiện tại)
// Nguồn: lịch sử giá (KBS…), khối ngoại và tự doanh (CafeF). Không phải khuyến nghị mua bán.

const RANGES = [
  { id: 66, label: "3T" },
  { id: 130, label: "6T" },
  { id: 260, label: "1N" },
] as const;

const UP = "var(--sm-up)";
const DN = "var(--sm-dn)";
const PRICE = "var(--chart-2)";
const tyFmt = (v: number) => `${(v / 1e9).toLocaleString("vi-VN", { maximumFractionDigits: Math.abs(v) >= 1e11 ? 0 : 1 })} tỷ`;
const pctFmt = (v: number, d = 1) => `${v.toLocaleString("vi-VN", { maximumFractionDigits: d })}%`;
const dm = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
const dmy = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;

interface Row {
  date: string;
  price: number;
  flow: number;
  volGrowth: number | null;
  fNet: number | null;
  fCum: number | null;
  pNet: number | null;
  pCum: number | null;
  turnover: number | null;
}

export default function StockFlows({ symbol, sharesOutstanding }: { symbol: string; sharesOutstanding?: number | null }) {
  const [range, setRange] = useState<number>(130);
  const hist = usePolling(() => fetchHistory(symbol, "1Y"), [symbol], 30 * 60_000);
  // số CP lưu hành: lấy từ vốn hóa ÷ giá nếu có, không thì từ hồ sơ công ty
  const profile = usePolling(() => (sharesOutstanding ? Promise.resolve(null) : fetchCompanyProfile(symbol).catch(() => null)), [symbol, sharesOutstanding], 24 * 3600_000);
  const shares = sharesOutstanding || profile.data?.outstandingShares || null;
  const flows = usePolling(() => fetchFlows(symbol).catch(() => ({ symbol, foreign: [] as FlowDay[], prop: [] as FlowDay[] })), [symbol], 60 * 60_000);

  const rows = useMemo<Row[]>(() => {
    const pts = (hist.data?.points ?? []).filter((p) => p.close > 0);
    if (pts.length < 25) return [];
    // lịch sử có khung tính nghìn đồng: quy về đồng
    const k = pts[pts.length - 1].close < 1000 ? 1000 : 1;
    const byDay = new Map<string, (typeof pts)[number]>();
    for (const p of pts) byDay.set(p.time.slice(0, 10), p);
    const days = [...byDay.entries()].sort((a, b) => a[0].localeCompare(b[0]));
    const fMap = new Map((flows.data?.foreign ?? []).map((x) => [x.date, x.net]));
    const pMap = new Map((flows.data?.prop ?? []).map((x) => [x.date, x.net]));
    const out: Row[] = [];
    for (let i = 1; i < days.length; i++) {
      const [date, p] = days[i];
      const prev = days[i - 1][1];
      const close = p.close * k;
      const value = close * p.volume;
      const dir = p.close > prev.close ? 1 : p.close < prev.close ? -1 : 0;
      const win = days.slice(Math.max(0, i - 20), i).map((d) => d[1].volume);
      const avg = win.length >= 10 ? win.reduce((a, v) => a + v, 0) / win.length : 0;
      out.push({
        date,
        price: close,
        flow: value * dir,
        volGrowth: avg > 0 ? (p.volume / avg - 1) * 100 : null,
        fNet: fMap.has(date) ? fMap.get(date)! : null,
        fCum: null,
        pNet: pMap.has(date) ? pMap.get(date)! : null,
        pCum: null,
        turnover: shares && shares > 0 ? (p.volume / shares) * 100 : null,
      });
    }
    return out;
  }, [hist.data, flows.data, shares]);

  // cắt theo khung thời gian rồi mới cộng dồn, để đường lũy kế bắt đầu từ 0 ở đầu khung
  const view = useMemo(() => {
    const v = rows.slice(-range).map((r) => ({ ...r }));
    let f = 0, pr = 0;
    for (const r of v) {
      if (r.fNet != null) f += r.fNet;
      if (r.pNet != null) pr += r.pNet;
      r.fCum = r.fNet != null || f !== 0 ? f : null;
      r.pCum = r.pNet != null || pr !== 0 ? pr : null;
    }
    return v;
  }, [rows, range]);

  const sum = (key: "flow" | "fNet" | "pNet") => view.reduce((a, r) => a + (r[key] ?? 0), 0);
  const avgVolG = view.length ? view.slice(-5).reduce((a, r) => a + (r.volGrowth ?? 0), 0) / Math.min(5, view.length) : 0;
  const avgTurn = view.filter((r) => r.turnover != null);
  const turnAvg = avgTurn.length ? avgTurn.reduce((a, r) => a + r.turnover!, 0) / avgTurn.length : null;
  const hasForeign = view.some((r) => r.fNet != null);
  const hasProp = view.some((r) => r.pNet != null);
  const loading = (hist.loading && !hist.data) || (flows.loading && !flows.data);

  return (
    <section aria-label="Dòng tiền">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-[1.5rem] text-[var(--sm-egg)]">Dòng tiền</h2>
          <p className="mt-1 text-[0.92rem] text-[var(--sm-egg2)]">Tiền vào ra theo từng phiên, khối ngoại, tự doanh và thanh khoản so với quy mô cổ phiếu.</p>
        </div>
        <div role="tablist" aria-label="Khung thời gian" className="flex rounded-lg bg-[rgba(127,120,90,0.10)] p-1">
          {RANGES.map((r) => (
            <button
              key={r.id}
              type="button"
              role="tab"
              aria-selected={range === r.id}
              onClick={() => setRange(r.id)}
              className={`rounded-md px-3 py-1 text-[0.85rem] ${range === r.id ? "bg-[var(--sm-panel)] font-semibold text-[var(--sm-egg)] shadow-[0_1px_2px_rgba(15,26,23,0.08)]" : "text-[var(--sm-mut)] hover:text-[var(--sm-egg)]"}`}
            >
              {r.label}
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <div className="mt-5 grid gap-4 lg:grid-cols-2">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="h-[360px] animate-pulse rounded-xl border border-[var(--sm-line)] bg-[var(--sm-panel)]" />
          ))}
        </div>
      ) : view.length === 0 ? (
        <p className="mt-5 rounded-xl border border-[var(--sm-line)] bg-[var(--sm-panel)] p-5 text-[var(--sm-mut)]">Chưa có đủ lịch sử giá để tính dòng tiền cho mã này.</p>
      ) : (
        <div className="mt-5 grid gap-4 lg:grid-cols-2 lg:[&>*:last-child:nth-child(odd)]:col-span-2">
          <FlowCard
            title="Dòng tiền"
            hint="Giá trị khớp mỗi phiên, tính dương khi giá tăng và âm khi giá giảm."
            stat={{ label: "Ròng trong kỳ", value: tyFmt(sum("flow")), tone: sum("flow") }}
            view={view}
            sync={symbol}
          >
            <Bar dataKey="flow" name="Dòng tiền" isAnimationActive={false}>
              {view.map((r) => (
                <Cell key={r.date} fill={r.flow >= 0 ? UP : DN} />
              ))}
            </Bar>
          </FlowCard>

          <FlowCard
            title="Tăng trưởng khối lượng giao dịch"
            hint="Khối lượng phiên so với trung bình 20 phiên trước đó."
            stat={{ label: "TB 5 phiên gần nhất", value: `${avgVolG >= 0 ? "+" : ""}${pctFmt(avgVolG, 0)}`, tone: avgVolG }}
            view={view}
            sync={symbol}
            pct
          >
            <Bar dataKey="volGrowth" name="So với TB20" isAnimationActive={false}>
              {view.map((r) => (
                <Cell key={r.date} fill={(r.volGrowth ?? 0) >= 0 ? "var(--chart-1)" : "var(--chart-3)"} />
              ))}
            </Bar>
          </FlowCard>

          <FlowCard
            title="Dòng tiền khối ngoại"
            hint="Cột: mua − bán ròng từng phiên. Đường: lũy kế từ đầu kỳ."
            stat={{ label: "Lũy kế trong kỳ", value: hasForeign ? tyFmt(sum("fNet")) : "—", tone: sum("fNet") }}
            view={view}
            sync={symbol}
            empty={!hasForeign}
          >
            <Bar dataKey="fNet" name="Ròng phiên" isAnimationActive={false}>
              {view.map((r) => (
                <Cell key={r.date} fill={(r.fNet ?? 0) >= 0 ? UP : DN} fillOpacity={0.55} />
              ))}
            </Bar>
            <Line dataKey="fCum" name="Lũy kế" stroke="var(--chart-2)" strokeWidth={2} dot={false} isAnimationActive={false} connectNulls />
          </FlowCard>

          <FlowCard
            title="Dòng tiền tự doanh"
            hint="Cột: mua − bán ròng của tự doanh công ty chứng khoán. Đường: lũy kế từ đầu kỳ."
            stat={{ label: "Lũy kế trong kỳ", value: hasProp ? tyFmt(sum("pNet")) : "—", tone: sum("pNet") }}
            view={view}
            sync={symbol}
            empty={!hasProp}
          >
            <Bar dataKey="pNet" name="Ròng phiên" isAnimationActive={false}>
              {view.map((r) => (
                <Cell key={r.date} fill={(r.pNet ?? 0) >= 0 ? UP : DN} fillOpacity={0.55} />
              ))}
            </Bar>
            <Line dataKey="pCum" name="Lũy kế" stroke="var(--chart-2)" strokeWidth={2} dot={false} isAnimationActive={false} connectNulls />
          </FlowCard>

          <FlowCard
            title="Giá trị giao dịch trên vốn hóa"
            hint="Tỷ lệ cổ phiếu lưu hành được sang tay mỗi phiên (khối lượng ÷ số CP lưu hành)."
            stat={{ label: "Trung bình kỳ", value: turnAvg != null ? pctFmt(turnAvg, 2) : "—" }}
            view={view}
            sync={symbol}
            pct
            empty={turnAvg == null}
          >
            <Area dataKey="turnover" name="GTGD/vốn hóa" stroke="var(--chart-1)" fill="var(--chart-1)" fillOpacity={0.15} strokeWidth={1.8} isAnimationActive={false} />
          </FlowCard>
        </div>
      )}
      <p className="mt-4 text-[0.78rem] leading-relaxed text-[var(--sm-mut)]">
        Nguồn: lịch sử giá (KBS), giao dịch khối ngoại và tự doanh (CafeF). Dòng tiền là ước tính theo giá đóng cửa × khối lượng khớp. Số liệu chỉ để tham khảo, không
        phải khuyến nghị mua bán.
      </p>
    </section>
  );
}

function FlowCard({
  title,
  hint,
  stat,
  view,
  sync,
  pct,
  empty,
  children,
}: {
  title: string;
  hint: string;
  stat: { label: string; value: string; tone?: number };
  view: Row[];
  sync: string;
  pct?: boolean;
  empty?: boolean;
  children: ReactNode;
}) {
  const tone = stat.tone == null ? "text-[var(--sm-egg)]" : stat.tone > 0 ? "up" : stat.tone < 0 ? "down" : "text-[var(--sm-egg)]";
  const yFmt = (v: number) => (pct ? `${v.toLocaleString("vi-VN", { maximumFractionDigits: Math.abs(v) < 5 ? 1 : 0 })}%` : `${Math.round(v / 1e9)}`);
  return (
    <article className="rounded-xl border border-[var(--sm-line)] bg-[var(--sm-panel)] p-4 sm:p-5">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <h3 className="text-[1.05rem] text-[var(--sm-egg)]">{title}</h3>
          <p className="mt-0.5 text-[0.82rem] leading-snug text-[var(--sm-mut)]">{hint}</p>
        </div>
        <div className="shrink-0 text-right">
          <p className="text-[0.75rem] text-[var(--sm-mut)]">{stat.label}</p>
          <p className={`text-[1.05rem] font-semibold tabular-nums ${tone}`}>{stat.value}</p>
        </div>
      </div>
      {empty ? (
        <p className="mt-4 grid h-[250px] place-items-center rounded-lg bg-[rgba(127,120,90,0.06)] text-[0.88rem] text-[var(--sm-mut)]">Chưa có số liệu cho mã này.</p>
      ) : (
        <div className="mt-3">
          <ResponsiveContainer width="100%" height={64}>
            <ComposedChart data={view} syncId={`flow-${sync}`} margin={{ top: 4, right: 4, bottom: 0, left: 0 }}>
              <XAxis dataKey="date" hide />
              <YAxis domain={["dataMin", "dataMax"]} hide />
              <Tooltip content={() => null} cursor={{ stroke: "var(--sm-line)" }} />
              <Line dataKey="price" stroke={PRICE} strokeWidth={1.5} dot={false} isAnimationActive={false} />
            </ComposedChart>
          </ResponsiveContainer>
          <ResponsiveContainer width="100%" height={190}>
            <ComposedChart data={view} syncId={`flow-${sync}`} margin={{ top: 6, right: 4, bottom: 0, left: 0 }}>
              <CartesianGrid vertical={false} stroke="var(--sm-chart-grid)" />
              <XAxis dataKey="date" tickFormatter={dm} minTickGap={36} tickLine={false} axisLine={{ stroke: "var(--sm-line)" }} />
              <YAxis width={56} tickFormatter={yFmt} tickLine={false} axisLine={false} />
              <ReferenceLine y={0} stroke="var(--sm-line)" />
              <Tooltip
                cursor={{ fill: "rgba(127,120,90,0.08)" }}
                labelFormatter={(l) => dmy(String(l))}
                formatter={(v, n) => [typeof v === "number" ? (pct ? pctFmt(v, 2) : tyFmt(v)) : "—", n]}
              />
              {children}
            </ComposedChart>
          </ResponsiveContainer>
          <p className="mt-1 flex items-center gap-1.5 text-[0.75rem] text-[var(--sm-mut)]">
            <i className="inline-block h-0.5 w-4 rounded-full" style={{ background: PRICE }} aria-hidden="true" />
            Giá (phía trên) · {pct ? "đơn vị %" : "đơn vị tỷ đồng"}
          </p>
        </div>
      )}
    </article>
  );
}
