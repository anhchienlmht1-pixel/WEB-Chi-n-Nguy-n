import { useEffect, useMemo, useState } from "react";
import { fetchTightBases, type TightBase, type TightBaseScan } from "../api/client";
import { useWatchlist } from "../hooks/useWatchlist";
import WatchButton from "./WatchButton";
import { dmy } from "./SonMaiHome";

// Cổ phiếu siết nền — bộ lọc kỹ thuật trên giá/khối lượng ngày, tính sẵn sau 15:00.
// Bấm ngôi sao để đưa mã vào danh sách theo dõi (lưu trên trình duyệt), bấm dòng để mở biểu đồ phía trên.
// Không phải khuyến nghị mua bán.

type Tab = "scan" | "watch";
type Sort = "range" | "pivot" | "vol" | "value";
const RANGES = [8, 10, 12, 15] as const;
const VALUES = [3, 5, 10, 20] as const;
const vn = (n: number, d = 1) => n.toLocaleString("vi-VN", { minimumFractionDigits: d, maximumFractionDigits: d });
const TH = "py-2 text-[0.75rem] font-normal text-[var(--sm-mut)] whitespace-nowrap";

function Spark({ xs, pivot }: { xs: number[]; pivot: number }) {
  if (xs.length < 2) return null;
  const w = 96,
    h = 28;
  const lo = Math.min(...xs),
    hi = Math.max(...xs, pivot);
  const y = (v: number) => (hi === lo ? h / 2 : h - 2 - ((v - lo) / (hi - lo)) * (h - 4));
  const d = xs.map((v, i) => `${i ? "L" : "M"}${((i / (xs.length - 1)) * w).toFixed(1)},${y(v).toFixed(1)}`).join("");
  // 20 phiên cuối (vùng nền) tô nền nhạt
  const x20 = ((xs.length - 20) / (xs.length - 1)) * w;
  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-hidden="true" className="block">
      <rect x={x20} y={0} width={w - x20} height={h} fill="rgba(16,185,129,0.10)" />
      <line x1={x20} x2={w} y1={y(pivot)} y2={y(pivot)} stroke="#f5a300" strokeWidth={1} strokeDasharray="3 2" />
      <path d={d} fill="none" stroke="var(--sm-egg2)" strokeWidth={1.3} />
    </svg>
  );
}

function Chip({ on, onClick, children, title }: { on: boolean; onClick: () => void; children: React.ReactNode; title?: string }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      title={title}
      onClick={onClick}
      className={`rounded-full border px-3 py-1 text-[0.8rem] font-semibold !shadow-none ${on ? "border-[rgba(16,185,129,0.6)] bg-[rgba(16,185,129,0.12)] text-[var(--sm-egg)]" : "border-[var(--sm-line)] text-[var(--sm-mut)] hover:text-[var(--sm-egg)]"}`}
    >
      {children}
    </button>
  );
}

function Seg<T extends number>({ label, value, options, onChange, fmt }: { label: string; value: T; options: readonly T[]; onChange: (v: T) => void; fmt: (v: T) => string }) {
  return (
    <div className="flex items-center gap-2 text-[0.8rem]">
      <span className="text-[var(--sm-mut)]">{label}</span>
      <div role="group" aria-label={label} className="inline-flex rounded-full bg-[rgba(127,120,90,0.12)] p-0.5">
        {options.map((o) => (
          <button
            key={o}
            type="button"
            aria-pressed={value === o}
            onClick={() => onChange(o)}
            className={`rounded-full px-2.5 py-0.5 font-semibold tabular-nums !shadow-none ${value === o ? "bg-[var(--sm-pop)] text-[var(--sm-egg)]" : "text-[var(--sm-mut)] hover:text-[var(--sm-egg)]"}`}
          >
            {fmt(o)}
          </button>
        ))}
      </div>
    </div>
  );
}

export default function TightBaseScanner({ symbol, onPick }: { symbol: string; onPick: (s: string) => void }) {
  const [data, setData] = useState<TightBaseScan | null>(null);
  const [err, setErr] = useState(false);
  const [tab, setTab] = useState<Tab>("scan");
  const [maxRange, setMaxRange] = useState<(typeof RANGES)[number]>(12);
  const [minValue, setMinValue] = useState<(typeof VALUES)[number]>(10);
  const [aboveMa50, setAboveMa50] = useState(true);
  const [aboveMa200, setAboveMa200] = useState(false);
  const [dryVol, setDryVol] = useState(false);
  const [contracting, setContracting] = useState(false);
  const [sort, setSort] = useState<Sort>("range");
  const { symbols: watched } = useWatchlist();

  useEffect(() => {
    let off = false;
    fetchTightBases()
      .then((d) => !off && setData(d))
      .catch(() => !off && setErr(true));
    return () => {
      off = true;
    };
  }, []);

  const bySym = useMemo(() => new Map((data?.items ?? []).map((x) => [x.symbol, x])), [data]);
  const sorter = (a: TightBase, b: TightBase) =>
    sort === "range" ? a.range20 - b.range20 : sort === "pivot" ? a.toPivot - b.toPivot : sort === "vol" ? (a.volRatio ?? 9) - (b.volRatio ?? 9) : b.value20 - a.value20;

  const list = useMemo(
    () =>
      (data?.items ?? [])
        .filter(
          (x) =>
            x.range20 <= maxRange &&
            x.value20 >= minValue &&
            (!aboveMa50 || (x.ma50 != null && x.price >= x.ma50)) &&
            (!aboveMa200 || (x.ma200 != null && x.price >= x.ma200)) &&
            (!dryVol || (x.volRatio != null && x.volRatio < 0.7)) &&
            (!contracting || x.contracting)
        )
        .sort(sorter),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [data, maxRange, minValue, aboveMa50, aboveMa200, dryVol, contracting, sort]
  );
  const watchRows = watched.map((s) => ({ s, x: bySym.get(s) ?? null }));

  const cols: { k: Sort | null; t: string; cls: string; tip?: string }[] = [
    { k: null, t: "Mã", cls: "text-left pl-1" },
    { k: null, t: "Giá", cls: "text-right" },
    { k: "range", t: "Biên độ 20 phiên", cls: "text-right", tip: "(Cao nhất − thấp nhất) / cao nhất của 20 phiên gần nhất; mũi tên là 2 nhịp 20 phiên trước đó" },
    { k: "vol", t: "KL 10 / 50 phiên", cls: "text-right", tip: "Khối lượng trung bình 10 phiên so với 50 phiên; dưới 70% là khối lượng cạn" },
    { k: "value", t: "GTGD TB 20 phiên", cls: "text-right" },
    { k: "pivot", t: "Cách đỉnh nền", cls: "text-right", tip: "% từ giá hiện tại lên giá cao nhất 20 phiên (đường vàng trong biểu đồ nhỏ)" },
    { k: null, t: "Cách đỉnh 52 tuần", cls: "text-right" },
    { k: null, t: "60 phiên", cls: "text-right pr-1" },
  ];

  const row = (x: TightBase) => {
    const on = x.symbol === symbol;
    const up = x.changePercent > 0,
      dn = x.changePercent < 0;
    return (
      <tr key={x.symbol} onClick={() => onPick(x.symbol)} className={`group cursor-pointer border-t border-[var(--sm-line2)] hover:bg-[rgba(16,185,129,0.06)] ${on ? "bg-[rgba(16,185,129,0.12)]" : ""}`}>
        <td className="py-1.5 pl-1">
          <div className="flex items-center gap-1">
            <WatchButton symbol={x.symbol} />
            <div className="min-w-0">
              <div className="font-semibold text-[var(--sm-egg)]">
                {x.symbol} <span className="text-[0.7rem] font-normal text-[var(--sm-mut)]">{x.exchange}</span>
              </div>
              <div className="max-w-[13rem] truncate text-[0.72rem] text-[var(--sm-mut)]" title={x.name}>
                {x.name}
              </div>
            </div>
          </div>
        </td>
        <td className="text-right">
          <div className="font-semibold text-[var(--sm-egg)]">{vn(x.price, 2)}</div>
          <div className={`text-[0.75rem] ${up ? "up" : dn ? "down" : "text-[var(--sm-mut)]"}`}>
            {up ? "+" : ""}
            {vn(x.changePercent, 2)}%
          </div>
        </td>
        <td className="text-right">
          <div className="font-semibold text-[var(--sm-egg)]">{vn(x.range20)}%</div>
          {x.range3 != null && x.range2 != null && (
            <div className={`text-[0.72rem] ${x.contracting ? "text-[#10b981]" : "text-[var(--sm-mut)]"}`} title="Biên độ phiên 41–60 → 21–40 → 20 phiên gần nhất">
              {vn(x.range3, 0)} → {vn(x.range2, 0)} → {vn(x.range20, 0)}
            </div>
          )}
        </td>
        <td className={`text-right ${x.volRatio != null && x.volRatio < 0.7 ? "font-semibold text-[#10b981]" : "text-[var(--sm-egg)]"}`}>{x.volRatio != null ? `${vn(x.volRatio * 100, 0)}%` : "—"}</td>
        <td className="text-right text-[var(--sm-egg)]">{vn(x.value20, 0)} tỷ</td>
        <td className="text-right text-[var(--sm-egg)]">{vn(x.toPivot)}%</td>
        <td className="text-right text-[var(--sm-egg2)]">{x.toHigh52 != null ? `${vn(x.toHigh52)}%` : "—"}</td>
        <td className="pr-1">
          <div className="flex justify-end">
            <Spark xs={x.spark} pivot={x.pivot} />
          </div>
        </td>
      </tr>
    );
  };

  return (
    <div className="rounded-[18px] border border-[var(--sm-line)] bg-[var(--sm-chart)] p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div role="tablist" aria-label="Siết nền" className="flex gap-1">
          {(
            [
              ["scan", "Siết nền", data ? list.length : null],
              ["watch", "Đang theo dõi", watched.length],
            ] as const
          ).map(([v, t, n]) => (
            <button
              key={v}
              type="button"
              role="tab"
              aria-selected={tab === v}
              onClick={() => setTab(v)}
              className={`relative px-3 py-2 text-[0.92rem] font-semibold ${tab === v ? "text-[var(--sm-egg)]" : "text-[var(--sm-mut)] hover:text-[var(--sm-egg)]"}`}
            >
              {t}
              {n != null && <span className="ml-1.5 rounded-full bg-[rgba(127,120,90,0.14)] px-1.5 text-[0.72rem] tabular-nums text-[var(--sm-egg2)]">{n}</span>}
              {tab === v && <i className="absolute inset-x-3 bottom-0 h-[2px] rounded-full bg-[var(--sm-gold)]" aria-hidden="true" />}
            </button>
          ))}
        </div>
        {data && (
          <p className="text-[0.8rem] text-[var(--sm-mut)]">
            Chốt phiên {dmy(data.sessionDate)} · đã quét {data.scanned.toLocaleString("vi-VN")} mã HOSE, HNX
          </p>
        )}
      </div>

      {tab === "scan" && (
        <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-2.5">
          <Seg label="Biên độ 20 phiên ≤" value={maxRange} options={RANGES} onChange={setMaxRange} fmt={(v) => `${v}%`} />
          <Seg label="GTGD TB ≥" value={minValue} options={VALUES} onChange={setMinValue} fmt={(v) => `${v} tỷ`} />
          <div className="flex flex-wrap gap-2">
            <Chip on={aboveMa50} onClick={() => setAboveMa50((v) => !v)}>
              Trên MA50
            </Chip>
            <Chip on={aboveMa200} onClick={() => setAboveMa200((v) => !v)}>
              Trên MA200
            </Chip>
            <Chip on={dryVol} onClick={() => setDryVol((v) => !v)} title="KL TB 10 phiên dưới 70% KL TB 50 phiên">
              KL cạn
            </Chip>
            <Chip on={contracting} onClick={() => setContracting((v) => !v)} title="Biên độ 3 nhịp 20 phiên hẹp dần">
              Co dần 3 nhịp
            </Chip>
          </div>
        </div>
      )}

      <div className="mt-3 max-h-[640px] overflow-auto">
        <table className="w-full min-w-[860px] text-[0.86rem] tabular-nums">
          <thead className="sticky top-0 z-[1] bg-[var(--sm-chart)]">
            <tr>
              {cols.map((c) => (
                <th key={c.t} className={`${TH} ${c.cls}`} title={c.tip}>
                  {c.k ? (
                    <button type="button" onClick={() => setSort(c.k as Sort)} className={`!shadow-none hover:text-[var(--sm-egg)] ${sort === c.k ? "font-semibold text-[var(--sm-egg)]" : ""}`}>
                      {c.t}
                      {sort === c.k ? " ↓" : ""}
                    </button>
                  ) : (
                    c.t
                  )}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {err ? (
              <tr>
                <td colSpan={8} className="py-10 text-center text-[var(--sm-mut)]">
                  Chưa có dữ liệu siết nền. Danh sách được tính sau 15:00 mỗi ngày giao dịch, anh quay lại sau nhé.
                </td>
              </tr>
            ) : !data ? (
              <tr>
                <td colSpan={8} className="py-10 text-center text-[var(--sm-mut)]">
                  Đang tải…
                </td>
              </tr>
            ) : tab === "scan" ? (
              list.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-10 text-center text-[var(--sm-mut)]">
                    Không có mã nào khớp bộ lọc. Thử nới biên độ hoặc tắt bớt điều kiện.
                  </td>
                </tr>
              ) : (
                list.map(row)
              )
            ) : watchRows.length === 0 ? (
              <tr>
                <td colSpan={8} className="py-10 text-center text-[var(--sm-mut)]">
                  Chưa theo dõi mã nào. Bấm ngôi sao ở tab Siết nền để thêm.
                </td>
              </tr>
            ) : (
              watchRows.map(({ s, x }) =>
                x ? (
                  row(x)
                ) : (
                  <tr key={s} onClick={() => onPick(s)} className={`cursor-pointer border-t border-[var(--sm-line2)] hover:bg-[rgba(16,185,129,0.06)] ${s === symbol ? "bg-[rgba(16,185,129,0.12)]" : ""}`}>
                    <td className="py-1.5 pl-1">
                      <div className="flex items-center gap-1">
                        <WatchButton symbol={s} />
                        <span className="font-semibold text-[var(--sm-egg)]">{s}</span>
                      </div>
                    </td>
                    <td colSpan={7} className="pr-1 text-right text-[0.8rem] text-[var(--sm-mut)]">
                      Không còn trong vùng siết nền (biên độ 20 phiên trên 15% hoặc GTGD dưới 3 tỷ)
                    </td>
                  </tr>
                )
              )
            )}
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-[0.75rem] text-[var(--sm-mut)]">
        Bộ lọc kỹ thuật trên giá và khối lượng ngày, không phải khuyến nghị mua bán. Danh sách theo dõi lưu trên trình duyệt này. Bấm dòng để mở biểu đồ phía trên.
      </p>
    </div>
  );
}
