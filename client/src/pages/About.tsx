import { Link } from "react-router-dom";
import SearchBox from "../components/SearchBox";
import { AdvisorAndAccount, SectionHead } from "../components/HomeSections";
import { usePolling } from "../hooks/usePolling";
import { fetchQuote } from "../api/client";
import { useLivePoll } from "../hooks/useMarketClock";

const num = (n: number, d = 2) =>
  n.toLocaleString("vi-VN", { minimumFractionDigits: d, maximumFractionDigits: d });

// Chip gọn 1 dòng VN-Index cho hero tối giản (thay 3 thẻ chỉ số).
function MarketChip() {
  const { data: q } = usePolling(() => fetchQuote("VNINDEX"), [], useLivePoll(5 * 1000));
  const ch = q?.change ?? 0;
  const color = ch > 0 ? "var(--ab-up)" : ch < 0 ? "var(--ab-down)" : "#e0b24a";
  const arrow = ch > 0 ? "▲" : ch < 0 ? "▼" : "■";
  return (
    <span className="inline-flex items-center gap-2.5 rounded-full border border-[var(--sm-line)] bg-[var(--ab-card)] px-4 py-2 text-[0.9rem] text-[var(--sm-egg2)]">
      <span className="inline-block h-[7px] w-[7px] rounded-full" style={{ background: color }} aria-hidden="true" />
      <b className="font-semibold text-[var(--sm-egg)]">VN-Index</b>
      {q ? (
        <>
          <span className="tabular-nums text-[var(--sm-egg)]">{num(q.price)}</span>
          <span className="tabular-nums" style={{ color }}>
            {arrow} {num(Math.abs(q.changePercent))}%
          </span>
        </>
      ) : (
        <span className="h-3.5 w-24 animate-pulse rounded bg-[var(--ab-skel)]" />
      )}
    </span>
  );
}

// Trang Giới thiệu (trang chủ) — bản TỐI GIẢN:
//  hero canh giữa, chỉ giữ: 1 dòng VN-Index · tiêu đề · 1 nút chính + mở tài khoản · ô tìm mã · người phụ trách.
//  Phần "Người phụ trách và mở tài khoản" giữ bên dưới.
export default function About() {
  return (
    <div className="text-[var(--sm-egg)]">
      {/* 1. Mở đầu — tối giản, canh giữa */}
      <section className="hero-shell relative overflow-hidden border-b border-[var(--sm-line)]">
        <div aria-hidden="true" className="hero-bg pointer-events-none absolute inset-0" />
        <div className="gutter-x relative z-[1] mx-auto flex max-w-[680px] flex-col items-center pt-20 pb-24 text-center lg:pt-24 lg:pb-28">
          <MarketChip />
          <h1 className="mt-7 text-[clamp(2.2rem,4.2vw,3.4rem)] font-bold leading-[1.08] tracking-[-0.03em] text-[var(--sm-egg)]">
            Bám sát xu hướng thị trường, dữ liệu tối giản.
          </h1>
          <p className="mt-5 max-w-[30rem] text-[1.1rem] leading-relaxed text-[var(--sm-egg2)]">
            Dữ liệu ngành, tín hiệu thị trường và góc nhìn khách quan — gọn, đúng trọng tâm.
          </p>
          <div className="mt-8 flex flex-wrap items-center justify-center gap-3.5">
            <Link to="/tin-hieu" className="sm-btn sm-btn-p">
              Xem tín hiệu hôm nay
            </Link>
            <Link to="/huong-dan-mo-tai-khoan" className="sm-btn">
              Mở tài khoản KAFI
            </Link>
          </div>
          <div className="mt-9 w-full max-w-[30rem]">
            <SearchBox variant="hero" />
          </div>
          <p className="mt-9 text-[0.92rem] text-[var(--sm-egg2)]">
            <b className="text-[var(--sm-egg)]">Nguyễn Anh Chiến</b> · Chuyên viên tư vấn đầu tư, Chứng khoán KAFI
          </p>
        </div>
      </section>

      <div className="gutter-x mx-auto max-w-[1920px] pb-20">
        {/* 2. Người phụ trách + mở tài khoản */}
        <section aria-label="Liên hệ" className="pt-10">
          <SectionHead title="Người phụ trách và mở tài khoản" />
          <AdvisorAndAccount />
        </section>
      </div>
    </div>
  );
}
