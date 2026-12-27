import { useState } from "react";
import { Link } from "react-router-dom";

// Biểu đồ dải định giá: mỗi mã một cột xám từ mức thấp nhất đến cao nhất trong kỳ,
// ô vuông = trung bình kỳ, hình thoi = hiện tại. Đọc nhanh mã nào đang rẻ/đắt so với
// chính lịch sử của nó (hình thoi nằm dưới/ trên ô vuông).
export interface RangeRow {
  sym: string;
  cur: number;
  avg: number;
  min: number;
  max: number;
}

const fmt = (v: number) => v.toLocaleString("vi-VN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export default function ValuationRangeChart({ rows, title, period, metric = "P/B" }: { rows: RangeRow[]; title: string; period: string; metric?: string }) {
  const [hover, setHover] = useState<string | null>(null);
  if (!rows.length) return null;
  // bước lưới "đẹp" (0,5 / 1 / 2 / 5) sao cho khoảng 5–8 vạch
  const hiV = Math.max(...rows.map((r) => Math.max(r.max, r.cur)));
  const step = [0.5, 1, 2, 5, 10].find((st) => hiV / st <= 8) ?? 10;
  const top = Math.ceil(hiV / step) * step || 1;
  const ticks = Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step);
  const H = 320, PADT = 12, PADB = 34, AXW = 40;
  const y = (v: number) => PADT + (1 - v / top) * (H - PADT - PADB);
  const colW = 100 / rows.length;
  const hv = rows.find((r) => r.sym === hover);

  return (
    <section className="rounded-[10px] border border-[var(--ab-line)] bg-[var(--ab-card)] p-4 sm:p-5" aria-label={title}>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h3 className="text-[1.15rem] text-[var(--sm-egg)]">{title}</h3>
          <p className="mt-0.5 text-[0.82rem] text-[var(--sm-mut)]">
            Dải xám: thấp nhất – cao nhất {period}. Hình thoi nằm dưới ô vuông là {metric} hiện tại thấp hơn trung bình của chính mã đó.
          </p>
        </div>
        <ul className="flex items-center gap-4 text-[0.8rem] text-[var(--sm-egg2)]">
          <li className="flex items-center gap-1.5">
            <i className="inline-block h-2.5 w-2.5 bg-[var(--sm-egg)]" aria-hidden="true" /> Trung bình
          </li>
          <li className="flex items-center gap-1.5">
            <i className="inline-block h-2.5 w-2.5 rotate-45 bg-[var(--chart-1)]" aria-hidden="true" /> Hiện tại
          </li>
          <li className="flex items-center gap-1.5">
            <i className="inline-block h-2.5 w-4 rounded-sm bg-[rgba(127,120,90,0.22)]" aria-hidden="true" /> Thấp – cao
          </li>
        </ul>
      </div>

      <div className="relative mt-4 overflow-x-auto">
        <div className="relative min-w-[640px]" style={{ height: H, paddingLeft: AXW }}>
          {/* watermark logo Bull Stock, rất mờ, nằm dưới các cột */}
          <img
            src="/logo-cn-bull.png"
            alt=""
            aria-hidden="true"
            className="pointer-events-none absolute object-contain opacity-[0.08] select-none"
            style={{ left: AXW, right: 0, top: PADT + 6, height: H - PADT - PADB - 12, width: `calc(100% - ${AXW}px)` }}
          />
          {/* lưới + trục tung */}
          {ticks.map((t) => (
            <div key={t} className="absolute right-0 border-t border-[var(--sm-line2)]" style={{ top: y(t), left: AXW }}>
              <span className="absolute -top-2 -translate-x-full pr-2 text-[11px] tabular-nums text-[var(--sm-mut)]" style={{ left: 0 }}>
                {t.toLocaleString("vi-VN", { minimumFractionDigits: step < 1 ? 1 : 0 })}
              </span>
            </div>
          ))}
          <div className="absolute inset-y-0 right-0" style={{ left: AXW }}>
            {rows.map((r, i) => {
              const on = hover === r.sym;
              const below = r.cur < r.avg;
              return (
                <Link
                  key={r.sym}
                  to={`/stock/${r.sym}`}
                  onMouseEnter={() => setHover(r.sym)}
                  onMouseLeave={() => setHover(null)}
                  onFocus={() => setHover(r.sym)}
                  onBlur={() => setHover(null)}
                  aria-label={`${r.sym}: ${metric} hiện tại ${fmt(r.cur)}, trung bình ${fmt(r.avg)}, thấp nhất ${fmt(r.min)}, cao nhất ${fmt(r.max)}`}
                  className="absolute inset-y-0"
                  style={{ left: `${i * colW}%`, width: `${colW}%` }}
                >
                  {on && <span className="absolute inset-0 rounded-md bg-[rgba(16,185,129,0.06)]" />}
                  <span
                    className="absolute -translate-x-1/2 rounded-[3px]"
                    style={{ left: "50%", top: y(r.max), height: Math.max(2, y(r.min) - y(r.max)), width: "52%", maxWidth: 44, background: "rgba(127,120,90,0.22)" }}
                  />
                  <span className="absolute h-[11px] w-[11px] -translate-x-1/2 -translate-y-1/2 bg-[var(--sm-egg)]" style={{ left: "50%", top: y(r.avg) }} />
                  <span
                    className="absolute h-[12px] w-[12px] -translate-x-1/2 -translate-y-1/2 rotate-45 border-2 border-[var(--ab-card)] bg-[var(--chart-1)]"
                    style={{ left: "50%", top: y(r.cur) }}
                  />
                  <span
                    className={`absolute inset-x-0 text-center text-[12px] font-semibold ${below ? "text-[var(--sm-egg)]" : "text-[var(--sm-egg2)]"}`}
                    style={{ top: H - PADB + 10 }}
                  >
                    {r.sym}
                  </span>
                </Link>
              );
            })}
          </div>
          {hv && (() => {
            // Căn tooltip theo vị trí cột để không tràn mép: cột sát trái căn trái,
            // sát phải căn phải (lật sang trái), còn lại căn giữa.
            const frac = (rows.indexOf(hv) + 0.5) / rows.length;
            const anchor = frac <= 0.15 ? "translate-x-0" : frac >= 0.85 ? "-translate-x-full" : "-translate-x-1/2";
            return (
            <div
              className={`pointer-events-none absolute z-10 w-[11.5rem] ${anchor} rounded-[10px] border border-[var(--sm-line)] bg-[var(--sm-pop)] p-2.5 text-[12.5px] shadow-[0_10px_30px_-14px_rgba(15,26,23,0.35)]`}
              style={{
                left: `calc(${AXW}px + (100% - ${AXW}px) * ${frac})`,
                top: Math.max(0, y(hv.max) - 108),
              }}
            >
              <b className="text-[var(--sm-egg)]">{hv.sym}</b>
              <dl className="mt-1 grid grid-cols-[1fr_auto] gap-x-3 tabular-nums text-[var(--sm-egg2)]">
                <dt>Hiện tại</dt>
                <dd className="text-right font-semibold text-[var(--sm-egg)]">{fmt(hv.cur)}</dd>
                <dt>Trung bình</dt>
                <dd className="text-right">{fmt(hv.avg)}</dd>
                <dt>Thấp nhất</dt>
                <dd className="text-right">{fmt(hv.min)}</dd>
                <dt>Cao nhất</dt>
                <dd className="text-right">{fmt(hv.max)}</dd>
              </dl>
            </div>
            );
          })()}
        </div>
      </div>
    </section>
  );
}
