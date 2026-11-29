import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";

// Bản đồ nhiệt HOSE theo ngành: diện tích = vốn hóa, màu = % thay đổi trong phiên.
// Xếp ô bằng thuật toán "squarified" (ô gần vuông, dễ đọc), hai tầng: ngành → mã.
export interface HeatItem {
  s: string;
  g: string;
  p: number;
  c: number;
  cap: number;
}
interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

function squarify<T extends { v: number }>(items: T[], box: Rect): (T & Rect)[] {
  const out: (T & Rect)[] = [];
  const total = items.reduce((a, i) => a + i.v, 0);
  if (!total || box.w <= 0 || box.h <= 0) return out;
  const scale = (box.w * box.h) / total;
  const rest = items.map((i) => ({ ...i, a: i.v * scale }));
  let { x, y, w, h } = box;
  while (rest.length) {
    const side = Math.min(w, h);
    const row: typeof rest = [];
    let worst = Infinity;
    while (rest.length) {
      const cand = [...row, rest[0]];
      const sum = cand.reduce((a, i) => a + i.a, 0);
      const mx = Math.max(...cand.map((i) => i.a));
      const mn = Math.min(...cand.map((i) => i.a));
      const ratio = Math.max((side * side * mx) / (sum * sum), (sum * sum) / (side * side * mn));
      if (ratio > worst) break;
      worst = ratio;
      row.push(rest.shift()!);
    }
    const sum = row.reduce((a, i) => a + i.a, 0);
    const thick = sum / side;
    let off = 0;
    for (const it of row) {
      const len = it.a / thick;
      const { a: _a, ...item } = it;
      void _a;
      out.push(w >= h ? { ...(item as unknown as T), x, y: y + off, w: thick, h: len } : { ...(item as unknown as T), x: x + off, y, w: len, h: thick });
      off += len;
    }
    if (w >= h) {
      x += thick;
      w -= thick;
    } else {
      y += thick;
      h -= thick;
    }
  }
  return out;
}

// màu theo % thay đổi: xanh/đỏ đậm dần theo biên độ, đứng giá vàng tham chiếu
function color(c: number): string {
  if (Math.abs(c) < 0.005) return "#c9a23a";
  const k = Math.min(1, Math.abs(c) / 5);
  return c > 0 ? `color-mix(in srgb, #0f9f5a ${35 + k * 65}%, #9fdcbc)` : `color-mix(in srgb, #d92d20 ${35 + k * 65}%, #f4b4ad)`;
}

function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [w, setW] = useState(0);
  useEffect(() => {
    if (!ref.current) return;
    const ro = new ResizeObserver(([e]) => setW(e.contentRect.width));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}

export default function MarketHeatmap({ items }: { items: HeatItem[] }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const height = width < 640 ? 520 : 600;
  const layout = useMemo(() => {
    if (!width || !items.length) return [];
    const groups = new Map<string, HeatItem[]>();
    for (const it of items) groups.set(it.g, [...(groups.get(it.g) ?? []), it]);
    const sectors = [...groups.entries()]
      .map(([g, xs]) => ({ g, xs: xs.sort((a, b) => b.cap - a.cap), v: xs.reduce((a, i) => a + i.cap, 0) }))
      .sort((a, b) => b.v - a.v);
    return squarify(sectors, { x: 0, y: 0, w: width, h: height }).map((sec) => {
      const PAD = 2, HEAD = sec.h > 60 && sec.w > 70 ? 20 : 0;
      const inner = { x: sec.x + PAD, y: sec.y + HEAD + PAD, w: sec.w - PAD * 2, h: sec.h - HEAD - PAD * 2 };
      const avg = sec.xs.reduce((a, i) => a + i.c * i.cap, 0) / (sec.v || 1);
      return { ...sec, avg, head: HEAD, cells: squarify(sec.xs.map((i) => ({ ...i, v: i.cap })), inner) };
    });
  }, [items, width, height]);

  const up = items.filter((i) => i.c > 0).length;
  const dn = items.filter((i) => i.c < 0).length;
  const cap = items.reduce((a, i) => a + i.cap, 0);

  return (
    <div>
      <div ref={ref} className="relative w-full overflow-hidden rounded-xl bg-[var(--sm-panel)]" style={{ height }}>
        {layout.map((sec) => (
          <div key={sec.g}>
            {sec.head > 0 && (
              <div
                className="absolute flex items-center justify-between gap-2 overflow-hidden px-1.5 text-[0.78rem] font-semibold whitespace-nowrap text-[var(--sm-egg)]"
                style={{ left: sec.x, top: sec.y, width: sec.w, height: sec.head }}
              >
                <span className="truncate">{sec.g}</span>
                <span className={sec.avg > 0 ? "up" : sec.avg < 0 ? "down" : "text-[var(--sm-mut)]"}>
                  {sec.avg > 0 ? "+" : ""}
                  {sec.avg.toLocaleString("vi-VN", { maximumFractionDigits: 2 })}%
                </span>
              </div>
            )}
            {sec.cells.map((c) => {
              const big = c.w > 64 && c.h > 40;
              const mid = c.w > 34 && c.h > 22;
              return (
                <Link
                  key={c.s}
                  to={`/stock/${c.s}`}
                  title={`${c.s} · ${c.c > 0 ? "+" : ""}${c.c.toLocaleString("vi-VN")}% · vốn hóa ${Math.round(c.cap / 1e9).toLocaleString("vi-VN")} tỷ`}
                  className="absolute flex flex-col items-center justify-center overflow-hidden border border-[var(--sm-panel)] text-center leading-tight text-white transition-[filter] hover:brightness-110"
                  style={{ left: c.x, top: c.y, width: c.w, height: c.h, background: color(c.c) }}
                >
                  {mid && <b style={{ fontSize: big ? Math.min(22, Math.max(11, Math.sqrt(c.w * c.h) / 6)) : 10 }}>{c.s}</b>}
                  {big && (
                    <span className="text-[0.72rem] font-medium opacity-95">
                      {c.c > 0 ? "+" : ""}
                      {c.c.toLocaleString("vi-VN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}%
                    </span>
                  )}
                </Link>
              );
            })}
          </div>
        ))}
      </div>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-3 text-[0.8rem] text-[var(--sm-mut)]">
        <span className="flex items-center gap-4">
          <span className="flex items-center gap-1.5">
            <i className="inline-block h-2.5 w-2.5 rounded-full bg-[#0f9f5a]" /> {up} mã tăng
          </span>
          <span className="flex items-center gap-1.5">
            <i className="inline-block h-2.5 w-2.5 rounded-full bg-[#d92d20]" /> {dn} mã giảm
          </span>
          <span>{items.length} mã HOSE · ô to = vốn hóa lớn</span>
        </span>
        <span>Vốn hóa: {Math.round(cap / 1e9).toLocaleString("vi-VN")} tỷ đồng</span>
      </div>
    </div>
  );
}
