import { useState } from "react";
import { Download, Loader2 } from "lucide-react";

// Nút tải một thẻ biểu đồ về dạng ảnh PNG. Chụp thẻ gần nhất có thuộc tính data-chart-card
// (cả tiêu đề, chú thích, biểu đồ), ảnh nét gấp 2, nền theo màu thẻ, kèm dòng nguồn "Bull Stock"
// ở góc dưới. Các phần có data-no-export (chính nút này) không vào ảnh.

const slug = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .replace(/[^a-zA-Z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .toLowerCase();

export default function ChartDownload({ name, className = "" }: { name: string; className?: string }) {
  const [busy, setBusy] = useState(false);

  async function save(btn: HTMLButtonElement) {
    const card = btn.closest<HTMLElement>("[data-chart-card]");
    if (!card || busy) return;
    setBusy(true);
    // dòng ghi nguồn chỉ hiện trong ảnh
    const stamp = document.createElement("div");
    stamp.textContent = `Bull Stock · ${new Date().toLocaleDateString("vi-VN")}`;
    stamp.style.cssText = "margin-top:6px;text-align:right;font-size:11px;opacity:.55;color:inherit";
    card.appendChild(stamp);
    try {
      const { toPng } = await import("html-to-image");
      const bg = getComputedStyle(card).backgroundColor;
      const url = await toPng(card, {
        pixelRatio: 2,
        cacheBust: true,
        backgroundColor: bg && bg !== "rgba(0, 0, 0, 0)" ? bg : getComputedStyle(document.body).backgroundColor,
        filter: (n) => !(n instanceof HTMLElement && n.dataset.noExport !== undefined),
      });
      const a = document.createElement("a");
      a.href = url;
      // tên file: <mã>-<tên biểu đồ>.png, mã lấy từ đường dẫn /stock/<mã>
      const sym = location.pathname.match(/\/stock\/([A-Za-z0-9]+)/)?.[1]?.toUpperCase();
      a.download = `${[sym, slug(name)].filter(Boolean).join("-") || "bieu-do"}.png`;
      a.click();
    } catch {
      alertless();
    } finally {
      stamp.remove();
      setBusy(false);
    }
  }

  return (
    <button
      type="button"
      data-no-export
      onClick={(e) => save(e.currentTarget)}
      disabled={busy}
      title="Tải ảnh PNG"
      aria-label={`Tải ảnh biểu đồ ${name}`}
      className={`grid size-7 shrink-0 place-items-center rounded-md text-[var(--sm-mut)] transition-colors hover:bg-[color-mix(in_srgb,var(--sm-line)_45%,transparent)] hover:text-[var(--sm-egg)] disabled:opacity-60 ${className}`}
    >
      {busy ? <Loader2 size={15} className="animate-spin" /> : <Download size={15} />}
    </button>
  );
}

// lỗi chụp ảnh (thường do ảnh logo từ nguồn khác chặn) thì báo nhẹ trong console, không bật hộp thoại
function alertless() {
  console.warn("[ChartDownload] Không chụp được ảnh biểu đồ");
}
