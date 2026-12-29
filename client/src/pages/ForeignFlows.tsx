import { useMemo, useState } from "react";
import { fetchForeignFlows, fetchSessionStats, type ForeignMarketDay, type ForeignSectorAgg, type ForeignStockAgg } from "../api/client";
import { usePolling } from "../hooks/usePolling";
import { useLivePoll } from "../hooks/useMarketClock";
import PageHeader from "../components/PageHeader";
import CompanyLogo from "../components/CompanyLogo";
import { Link } from "react-router-dom";

// Trang Khối ngoại: mua bán ròng của nhà đầu tư nước ngoài theo phiên, theo mã và theo ngành.
// Lịch sử: CafeF (tính sẵn mỗi chiều). Trong phiên: bảng giá KBS (khối lượng × giá khớp gần nhất, ước tính).
// Chỉ là số liệu giao dịch, không kèm nhận định mua bán.

const CARD = "rounded-[14px] border border-[var(--sm-line)] bg-[var(--sm-chart)] shadow-[0_1px_2px_rgba(15,23,38,0.04),0_2px_6px_-3px_rgba(15,23,38,0.07)]";
const UP = "var(--heat-up)";
const DN = "var(--heat-down)";
const EXS = [
  { id: "ALL", label: "Cả 3 sàn", idx: "VN-Index" },
  { id: "HOSE", label: "HOSE", idx: "VN-Index" },
  { id: "HNX", label: "HNX", idx: "HNX-Index" },
  { id: "UPCOM", label: "UPCoM", idx: "UPCoM-Index" },
] as const;
type Ex = (typeof EXS)[number]["id"];
const RANGES = [
  { id: "1", label: "Phiên gần nhất" },
  { id: "5", label: "1 tuần" },
  { id: "20", label: "1 tháng" },
  { id: "60", label: "3 tháng" },
] as const;
type Range = (typeof RANGES)[number]["id"];

const vn = (n: number, d = 0) => n.toLocaleString("vi-VN", { minimumFractionDigits: d, maximumFractionDigits: d });
const sg = (n: number) => (n > 0 ? "+" : n < 0 ? "−" : "");
/** đồng → "+1.234 tỷ" (dưới 10 tỷ giữ 1 số lẻ) */
const ty = (v: number, signed = true) => {
  const b = Math.abs(v) / 1e9;
  return `${signed ? sg(v) : ""}${vn(b, b < 10 ? 1 : 0)} tỷ`;
};
const col = (v: number) => (v > 0 ? UP : v < 0 ? DN : undefined);
const dmy = (iso: string) => iso.split("-").reverse().join("/");
const dm = (iso: string) => iso.slice(8, 10) + "/" + iso.slice(5, 7);
const todayIct = () => new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);

function Seg<T extends string>({ items, value, onChange, label }: { items: readonly { id: T; label: string }[]; value: T; onChange: (v: T) => void; label: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="flex rounded-full border border-[var(--sm-line)] bg-[var(--sm-panel)] p-0.5 text-[0.85rem]">
      {items.map((x) => (
        <button
          key={x.id}
          type="button"
          role="radio"
          aria-checked={x.id === value}
          onClick={() => onChange(x.id)}
          className={`rounded-full px-3 py-1 whitespace-nowrap transition-colors ${x.id === value ? "bg-[var(--sm-egg)] font-semibold text-[var(--sm-panel)]" : "text-[var(--sm-mut)] hover:text-[var(--sm-egg)]"}`}
        >
          {x.label}
        </button>
      ))}
    </div>
  );
}

// Ô lớn: ròng phiên gần nhất + thanh tỷ lệ mua/bán
function Hero({ day, scope }: { day: ForeignMarketDay & { live?: boolean }; scope: string }) {
  const tot = day.buy + day.sell;
  const bp = tot > 0 ? (day.buy / tot) * 100 : 50;
  return (
    <div className="rounded-[18px] bg-[linear-gradient(135deg,#0f2a22,#13201c)] p-5 text-white shadow-[0_10px_30px_-16px_rgba(15,42,34,0.7)]">
      <p className="text-[0.85rem] font-medium text-white/75">
        {day.live ? `Ròng hôm nay (trong phiên) · ${scope}` : `Ròng phiên ${dm(day.date)} · ${scope}`}
      </p>
      <p className="mt-1 text-[2.1rem] leading-tight font-semibold tabular-nums" style={{ color: day.net > 0 ? "#4ade80" : day.net < 0 ? "#f87171" : undefined }}>
        {ty(day.net)}
      </p>
      <p className="mt-1 text-[0.85rem] text-white/80 tabular-nums">
        Mua {ty(day.buy, false)} · Bán {ty(day.sell, false)}
      </p>
      <div className="mt-3 flex h-1.5 overflow-hidden rounded-full" role="img" aria-label={`Mua ${vn(bp, 0)}%, bán ${vn(100 - bp, 0)}% tổng giá trị giao dịch của khối ngoại`}>
        <span style={{ width: `${bp}%`, background: "#4ade80" }} />
        <span className="flex-1" style={{ background: "#f87171" }} />
      </div>
    </div>
  );
}

function Stat({ label, v, value, note }: { label: string; v: number; value?: string; note: string }) {
  return (
    <div className={`${CARD} p-5`}>
      <p className="text-[0.85rem] font-medium text-[var(--sm-egg2)]">{label}</p>
      <p className="mt-1 text-[1.6rem] leading-tight font-semibold tabular-nums" style={{ color: col(v) }}>
        {value ?? ty(v)}
      </p>
      <p className="mt-1 text-[0.82rem] text-[var(--sm-mut)]">{note}</p>
    </div>
  );
}

// Cột mua/bán ròng từng phiên, bên dưới là chỉ số cùng trục thời gian (hai biểu đồ riêng, không dùng hai trục y).
function NetChart({ days, idxName }: { days: (ForeignMarketDay & { live?: boolean })[]; idxName: string }) {
  const [hi, setHi] = useState<number | null>(null);
  // một phiên đột biến (bán thỏa thuận lớn…) không được làm các cột còn lại bẹp dí:
  // thang đo theo phiên lớn thứ hai, phiên vượt thang thì cắt và ghi số
  const abs = days.map((d) => Math.abs(d.net)).sort((a, b) => b - a);
  const max = Math.max(1, abs[0] > abs[1] * 1.6 ? abs[1] * 1.1 : abs[0]);
  const H = 260;
  const closes = days.map((d) => d.close).filter((c): c is number => c != null);
  const lo = Math.min(...closes), up = Math.max(...closes);
  const pts = days
    .map((d, i) => (d.close == null ? null : `${((i + 0.5) / days.length) * 1000},${up > lo ? (1 - (d.close - lo) / (up - lo)) * 90 + 5 : 50}`))
    .filter(Boolean)
    .join(" ");
  const h = hi != null ? days[hi] : null;
  const ticks = [0, Math.floor(days.length / 3), Math.floor((2 * days.length) / 3), days.length - 1].filter((v, i, a) => a.indexOf(v) === i);
  return (
    <div className="relative" onMouseLeave={() => setHi(null)}>
      <div className="flex text-[0.75rem] text-[var(--sm-mut)]">
        <span>Mua ròng (tỷ đồng)</span>
        <span className="ml-auto tabular-nums">thang đo ±{ty(max, false)}{abs[0] > max ? " · cột sọc vượt thang" : ""}</span>
      </div>
      <div className="relative mt-1 flex items-stretch" style={{ height: H }}>
        <span className="absolute inset-x-0 top-1/2 border-t border-[var(--sm-line)]" aria-hidden="true" />
        {days.map((d, i) => {
          const clip = Math.abs(d.net) > max;
          const bh = Math.max(1, (Math.min(Math.abs(d.net), max) / max) * (H / 2 - 4));
          return (
            <button
              key={d.date}
              type="button"
              aria-label={`${dmy(d.date)}: ròng ${ty(d.net)}`}
              onMouseEnter={() => setHi(i)}
              onFocus={() => setHi(i)}
              className="relative flex-1 outline-none"
            >
              <span
                className="absolute inset-x-[8%] rounded-[2px]"
                style={{
                  background: d.net >= 0 ? UP : DN,
                  opacity: hi == null || hi === i ? (d.live ? 0.55 : 0.9) : 0.35,
                  height: bh,
                  ...(d.net >= 0 ? { bottom: H / 2 } : { top: H / 2 }),
                  ...(clip ? { backgroundImage: "repeating-linear-gradient(135deg, transparent 0 4px, rgba(255,255,255,0.55) 4px 6px)" } : {}),
                }}
              />
              {clip && (
                <span className="absolute left-1/2 z-[1] -translate-x-1/2 rounded bg-[var(--sm-panel)] px-1 text-[0.7rem] font-semibold whitespace-nowrap tabular-nums" style={{ color: col(d.net), ...(d.net >= 0 ? { top: 0 } : { bottom: 0 }) }}>
                  {ty(d.net)}
                </span>
              )}
            </button>
          );
        })}
      </div>
      <p className="mt-4 text-[0.75rem] text-[var(--sm-mut)]">{idxName} (cùng trục thời gian)</p>
      <svg viewBox="0 0 1000 100" preserveAspectRatio="none" className="mt-1 h-[100px] w-full" aria-hidden="true">
        <polyline fill="none" stroke="var(--chart-2)" strokeWidth="2" vectorEffect="non-scaling-stroke" points={pts} />
        {hi != null && <line x1={((hi + 0.5) / days.length) * 1000} x2={((hi + 0.5) / days.length) * 1000} y1="0" y2="100" stroke="var(--sm-mut)" strokeDasharray="3 3" vectorEffect="non-scaling-stroke" />}
      </svg>
      <div className="relative mt-1 h-4 text-[0.75rem] text-[var(--sm-mut)] tabular-nums">
        {ticks.map((i) => (
          <span key={i} className="absolute -translate-x-1/2" style={{ left: `${((i + 0.5) / days.length) * 100}%` }}>
            {dm(days[i].date)}
          </span>
        ))}
      </div>
      {h && (
        <div
          className="pointer-events-none absolute top-6 z-10 w-52 rounded-xl border border-[var(--sm-line)] bg-[var(--sm-pop,var(--sm-panel))] p-3 text-[0.82rem] shadow-[0_12px_30px_-14px_rgba(15,26,23,0.4)]"
          style={hi! > days.length / 2 ? { right: `${100 - (hi! / days.length) * 100 + 1}%` } : { left: `${((hi! + 1) / days.length) * 100 + 1}%` }}
        >
          <p className="font-semibold text-[var(--sm-egg)]">
            {dmy(h.date)}
            {h.live ? " · trong phiên" : ""}
          </p>
          <dl className="mt-1.5 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 tabular-nums">
            <dt className="text-[var(--sm-mut)]">Mua</dt>
            <dd className="text-right">{ty(h.buy, false)}</dd>
            <dt className="text-[var(--sm-mut)]">Bán</dt>
            <dd className="text-right">{ty(h.sell, false)}</dd>
            <dt className="text-[var(--sm-mut)]">Ròng</dt>
            <dd className="text-right font-semibold" style={{ color: col(h.net) }}>
              {ty(h.net)}
            </dd>
            {h.close != null && (
              <>
                <dt className="text-[var(--sm-mut)]">{idxName}</dt>
                <dd className="text-right">{vn(h.close, 2)}</dd>
              </>
            )}
          </dl>
        </div>
      )}
    </div>
  );
}

function TopList({ title, rows }: { title: string; rows: ForeignStockAgg[] }) {
  const max = Math.max(1, ...rows.map((r) => Math.abs(r.net)));
  return (
    <section className={`${CARD} p-5`}>
      <h2 className="text-[1.15rem] font-semibold text-[var(--sm-egg)]">{title}</h2>
      {rows.length === 0 ? (
        <p className="py-8 text-center text-[0.9rem] text-[var(--sm-mut)]">Chưa có số liệu</p>
      ) : (
        <div className="mt-3 grid grid-cols-[6rem_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2.5 text-[0.9rem] sm:grid-cols-[6rem_minmax(0,1fr)_auto_auto]">
          <span className="text-[0.78rem] text-[var(--sm-mut)]">Mã</span>
          <span />
          <span className="hidden text-right text-[0.78rem] text-[var(--sm-mut)] sm:block">Mua / Bán</span>
          <span className="text-right text-[0.78rem] text-[var(--sm-mut)]">Ròng</span>
          {rows.map((r) => (
            <div key={r.s} className="contents">
              <Link to={`/stock/${r.s}`} className="flex items-center gap-2 font-semibold text-[var(--sm-egg)] hover:underline">
                <CompanyLogo symbol={r.s} size={22} />
                {r.s}
              </Link>
              <span className="h-2 rounded-full bg-[color-mix(in_srgb,var(--sm-line)_45%,transparent)]">
                <span className="block h-2 rounded-full" style={{ width: `${(Math.abs(r.net) / max) * 100}%`, background: r.net > 0 ? UP : DN }} />
              </span>
              <span className="hidden text-right text-[0.82rem] whitespace-nowrap text-[var(--sm-mut)] tabular-nums sm:block">
                {vn(r.buy / 1e9, 1)} / {vn(r.sell / 1e9, 1)}
              </span>
              <span className="text-right font-semibold whitespace-nowrap tabular-nums" style={{ color: col(r.net) }}>
                {ty(r.net)}
              </span>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

// Danh sách gọn cạnh biểu đồ: top mã mua ròng (mạnh) hoặc bán ròng (yếu) của phiên.
function MiniTop({ label, rows, dir }: { label: string; rows: ForeignStockAgg[]; dir: "up" | "dn" }) {
  const color = dir === "up" ? UP : DN;
  return (
    <div className="mt-3.5">
      <div className="mb-1.5 flex items-center gap-2 text-[0.78rem] font-semibold" style={{ color }}>
        <span className="inline-block h-2 w-2 rounded-[2px]" style={{ background: color }} aria-hidden="true" />
        {label}
      </div>
      {rows.length === 0 ? (
        <p className="text-[0.82rem] text-[var(--sm-mut)]">—</p>
      ) : (
        <ul>
          {rows.slice(0, 5).map((r) => (
            <li key={r.s} className="flex items-center justify-between gap-2 border-b border-dashed border-[var(--sm-line2)] py-[0.3rem] text-[0.88rem] last:border-0">
              <Link to={`/stock/${r.s}`} className="flex min-w-0 items-center gap-2 font-semibold text-[var(--sm-egg)] hover:underline">
                <CompanyLogo symbol={r.s} size={18} />
                <span className="truncate">{r.s}</span>
              </Link>
              <span className="font-semibold whitespace-nowrap tabular-nums" style={{ color }}>
                {ty(r.net)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Sectors({ rows }: { rows: ForeignSectorAgg[] }) {
  const pos = rows.filter((r) => r.net > 0).slice(0, 6);
  const neg = rows.filter((r) => r.net < 0).slice(-6);
  const use = [...pos, ...neg];
  const max = Math.max(1, ...use.map((r) => Math.abs(r.net)));
  return (
    <section className={`${CARD} flex h-full flex-col p-5`}>
      <h2 className="text-[1.15rem] font-semibold text-[var(--sm-egg)]">Theo ngành</h2>
      <p className="mt-1 text-[0.85rem] text-[var(--sm-mut)]">Tổng mua ròng của khối ngoại trong từng ngành (HOSE), 6 ngành mua ròng và 6 ngành bán ròng nhiều nhất</p>
      {use.length === 0 ? (
        <p className="py-8 text-center text-[0.9rem] text-[var(--sm-mut)]">Chưa có số liệu</p>
      ) : (
        <div className="mt-4 flex min-h-0 flex-1 flex-col justify-between">
          {use.map((r) => (
            <div key={r.name} className="grid flex-1 grid-cols-[minmax(7rem,13rem)_1fr_1fr_5.5rem] items-center gap-x-2 border-b border-dashed border-[var(--sm-line)] py-1.5 text-[0.92rem] last:border-0">
              <span className="truncate text-[var(--sm-egg2)]" title={`${r.name} · ${r.n} mã`}>
                {r.name}
              </span>
              <span className="flex h-full items-center justify-end">{r.net < 0 && <span className="h-4 rounded-l-[4px]" style={{ width: `${(-r.net / max) * 100}%`, background: DN }} />}</span>
              <span className="flex h-full items-center border-l border-[var(--sm-line)]">{r.net > 0 && <span className="block h-4 rounded-r-[4px]" style={{ width: `${(r.net / max) * 100}%`, background: UP }} />}</span>
              <span className="text-right font-semibold whitespace-nowrap tabular-nums" style={{ color: col(r.net) }}>
                {ty(r.net)}
              </span>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

function Room({ rows }: { rows: { s: string; own: number; cap: number }[] }) {
  return (
    <section className={`${CARD} p-5`}>
      <h2 className="text-[1.15rem] font-semibold text-[var(--sm-egg)]">Room ngoại</h2>
      <p className="mt-1 text-[0.85rem] text-[var(--sm-mut)]">Mã HOSE có tỷ lệ sở hữu nước ngoài từ 90% mức trần trở lên</p>
      {rows.length === 0 ? (
        <p className="py-8 text-center text-[0.9rem] text-[var(--sm-mut)]">Chưa có số liệu</p>
      ) : (
        <table className="mt-3 w-full text-[0.9rem]">
          <thead>
            <tr className="text-[0.78rem] text-[var(--sm-mut)]">
              <th className="pb-2 text-left font-normal">Mã</th>
              <th className="pb-2 text-right font-normal">Sở hữu</th>
              <th className="pb-2 text-right font-normal">Trần</th>
              <th className="w-[36%] pb-2 pl-3 text-left font-normal">Đã dùng</th>
            </tr>
          </thead>
          <tbody>
            {rows.slice(0, 10).map((r) => (
              <tr key={r.s} className="border-t border-[var(--sm-line)]">
                <td className="py-2 font-semibold">
                  <Link to={`/stock/${r.s}`} className="flex items-center gap-2 hover:underline">
                    <CompanyLogo symbol={r.s} size={22} />
                    {r.s}
                  </Link>
                </td>
                <td className="py-2 text-right tabular-nums">{vn(r.own, 1)}%</td>
                <td className="py-2 text-right text-[var(--sm-mut)] tabular-nums">{vn(r.cap, 0)}%</td>
                <td className="py-2 pl-3">
                  <span className="block h-2 rounded-full bg-[color-mix(in_srgb,var(--sm-line)_45%,transparent)]">
                    <span className="block h-2 rounded-full" style={{ width: `${Math.min(100, (r.own / r.cap) * 100)}%`, background: "var(--chart-2)" }} />
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

export default function ForeignFlows() {
  const [ex, setEx] = useState<Ex>("ALL");
  const [range, setRange] = useState<Range>("1");
  const f = usePolling(fetchForeignFlows, [], 10 * 60_000);
  const poll = useLivePoll(15_000);
  const st = usePolling(fetchSessionStats, [], poll);

  const today = todayIct();
  const data = f.data;
  // trong phiên: thống kê bảng giá đã sang ngày mới mà CafeF chưa có phiên hôm nay
  const live = !!st.data?.foreignLive && st.data.asOf && new Date(Date.parse(st.data.asOf) + 7 * 3600_000).toISOString().slice(0, 10) === today && (!data || data.sessionDate < today) && (st.data.foreign.buy > 0 || st.data.foreign.sell > 0);

  const days = useMemo(() => {
    let m: (ForeignMarketDay & { live?: boolean })[];
    if (ex === "ALL") {
      // cộng 3 sàn theo ngày (lấy ngày của HOSE làm gốc, điểm chỉ số là VN-Index)
      const hx = new Map((data?.market.HNX ?? []).map((d) => [d.date, d]));
      const ux = new Map((data?.market.UPCOM ?? []).map((d) => [d.date, d]));
      m = (data?.market.HOSE ?? []).map((d) => {
        const a = hx.get(d.date), b = ux.get(d.date);
        const buy = d.buy + (a?.buy ?? 0) + (b?.buy ?? 0), sell = d.sell + (a?.sell ?? 0) + (b?.sell ?? 0);
        return { date: d.date, buy, sell, net: buy - sell, close: d.close };
      });
    } else m = [...(data?.market[ex] ?? [])];
    if (live && ex === "HOSE" && st.data) m.push({ date: today, buy: st.data.foreign.buy, sell: st.data.foreign.sell, net: st.data.foreign.net, close: st.data.index?.price ?? null, live: true });
    return m;
  }, [data, ex, live, st.data, today]);

  const last = days[days.length - 1];
  const sum = (n: number) => days.slice(-n).reduce((a, d) => a + d.net, 0);
  const year = last?.date.slice(0, 4);
  const ytdDays = days.filter((d) => d.date.startsWith(year ?? "x"));
  const ytd = ytdDays.reduce((a, d) => a + d.net, 0);
  let streak = 0;
  let streakSum = 0;
  for (let i = days.length - 1; i >= 0 && last && Math.sign(days[i].net) === Math.sign(last.net) && days[i].net !== 0; i--) {
    streak++;
    streakSum += days[i].net;
  }
  const last20 = days.slice(-20);
  const sold20 = last20.filter((d) => d.net < 0).length;

  const useLive = range === "1" && live;
  const win = useLive ? st.data!.foreignLive! : data?.windows[range];
  // Panel "mạnh nhất / yếu nhất" cạnh biểu đồ luôn theo PHIÊN GẦN NHẤT, không phụ
  // thuộc bộ chọn khoảng thời gian của mục "Theo mã" bên dưới.
  const latestWin = live ? st.data?.foreignLive : data?.windows["1"];
  const latestDate = data?.windows["1"]?.to;
  const latestNote = live ? `Trong phiên ${dmy(today)}` : latestDate ? `Phiên ${dmy(latestDate)}` : "";
  const winNote = useLive
    ? `Trong phiên ${dmy(today)}, bảng giá KBS`
    : data?.windows[range]
      ? data.windows[range].sessions === 1
        ? `Phiên ${dmy(data.windows[range].to)}`
        : `${data.windows[range].sessions} phiên, ${dmy(data.windows[range].from)} – ${dmy(data.windows[range].to)}`
      : "";
  const exInfo = EXS.find((e) => e.id === ex)!;

  return (
    <div className="text-[var(--sm-egg)]">
      <PageHeader
        section="Dữ liệu thị trường"
        title="Giao dịch khối ngoại"
        subtitle="Nhà đầu tư nước ngoài mua bán ròng bao nhiêu, ở mã nào, ngành nào. Chỉ là số liệu giao dịch, không phải khuyến nghị mua bán."
      />
      <div className="gutter-x mx-auto max-w-[1920px] space-y-4 py-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Seg label="Sàn" items={EXS} value={ex} onChange={setEx} />
          {last && (
            <span className="inline-flex items-center gap-2 rounded-full border border-[var(--sm-line)] bg-[var(--sm-panel)] px-3 py-1 text-[0.82rem] text-[var(--sm-egg2)]">
              <span className={`size-2 rounded-full ${last.live ? "animate-pulse bg-[var(--heat-up)]" : "bg-[var(--sm-mut)]"}`} aria-hidden="true" />
              {last.live ? `Trong phiên ${dmy(last.date)} · HOSE` : `Kết phiên ${dmy(last.date)}`}
            </span>
          )}
        </div>

        {f.error && !data ? (
          <section className={`${CARD} p-8 text-center`}>
            <p className="text-[var(--sm-egg2)]">Chưa tải được số liệu khối ngoại. Số liệu được tính sẵn mỗi ngày sau 15:40.</p>
            <button type="button" className="sm-btn mt-4" onClick={f.refetch}>
              Thử lại
            </button>
          </section>
        ) : !last ? (
          <section className={`${CARD} p-8 text-center text-[var(--sm-mut)]`}>Đang tải…</section>
        ) : (
          <>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,1.35fr)_repeat(4,minmax(0,1fr))]">
              <Hero day={last} scope={exInfo.id === "ALL" ? "HOSE + HNX + UPCoM" : exInfo.label} />
              <Stat label="Luỹ kế 5 phiên" v={sum(5)} note={`TB ${ty(sum(5) / Math.min(5, days.length))}/phiên`} />
              <Stat label="Luỹ kế 20 phiên" v={sum(20)} note={`TB ${ty(sum(20) / Math.min(20, days.length))}/phiên · ${sold20}/${last20.length} phiên bán ròng`} />
              <Stat
                label="Chuỗi hiện tại"
                v={last.net}
                value={streak ? `${streak} phiên` : "—"}
                note={streak ? `${last.net > 0 ? "mua" : "bán"} ròng liên tiếp, tổng ${ty(streakSum)}` : ""}
              />
              <Stat label={`Luỹ kế từ đầu năm ${year}`} v={ytd} note={`TB ${ty(ytd / Math.max(1, ytdDays.length))}/phiên · ${ytdDays.length} phiên`} />
            </div>

            <section className={`${CARD} p-5`}>
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="text-[1.15rem] font-semibold">Mua bán ròng 60 phiên · {exInfo.label}</h2>
                <span className="text-[0.82rem] text-[var(--sm-mut)]">Rê chuột vào cột để xem mua, bán, ròng từng phiên</span>
              </div>
              <div className="mt-3 grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,290px)]">
                <div className="min-w-0 overflow-x-auto overflow-y-hidden pb-1 sm:overflow-visible">
                  <div className="min-w-[500px] sm:min-w-0">
                    <NetChart days={days.slice(-60)} idxName={exInfo.idx} />
                  </div>
                </div>
                <aside className="rounded-[12px] border border-[var(--sm-line)] bg-[color-mix(in_srgb,var(--sm-chart)_55%,transparent)] p-4">
                  <div className="flex items-baseline justify-between gap-2">
                    <h3 className="text-[0.98rem] font-semibold">Mạnh nhất · yếu nhất</h3>
                    <span className="text-[0.73rem] text-[var(--sm-mut)] whitespace-nowrap">{latestNote}</span>
                  </div>
                  <MiniTop label="Mua ròng mạnh nhất" rows={latestWin?.topBuy ?? []} dir="up" />
                  <MiniTop label="Bán ròng mạnh nhất" rows={latestWin?.topSell ?? []} dir="dn" />
                </aside>
              </div>
            </section>
          </>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
          <div>
            <h2 className="text-[1.25rem] font-semibold">Theo mã và ngành · HOSE</h2>
            {winNote && <p className="mt-0.5 text-[0.85rem] text-[var(--sm-mut)]">{winNote}</p>}
          </div>
          <Seg label="Khoảng thời gian" items={RANGES.map((r) => (r.id === "1" && live ? { ...r, label: "Hôm nay" } : r))} value={range} onChange={setRange} />
        </div>
        <div className="grid gap-4 lg:grid-cols-2">
          <TopList title="Mua ròng nhiều nhất" rows={win?.topBuy ?? []} />
          <TopList title="Bán ròng nhiều nhất" rows={win?.topSell ?? []} />
        </div>
        <div className="grid gap-4 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
          <Sectors rows={win?.sectors ?? []} />
          <Room rows={st.data?.room ?? []} />
        </div>
        <p className="text-[0.8rem] leading-relaxed text-[var(--sm-mut)]">
          Nguồn: CafeF (lịch sử mua bán của khối ngoại, gồm khớp lệnh và thỏa thuận; số toàn sàn gồm cả chứng chỉ quỹ ETF, danh sách theo mã chỉ gồm cổ phiếu); bảng giá KBS
          (trong phiên: chỉ cổ phiếu, khối lượng × giá khớp gần nhất, là ước tính; tỷ lệ sở hữu và room). Ngành theo phân loại của Bull Stock, mã chưa phân ngành không tính vào mục Theo ngành. Số liệu chỉ để tham khảo, không phải khuyến nghị mua bán.
        </p>
      </div>
    </div>
  );
}
