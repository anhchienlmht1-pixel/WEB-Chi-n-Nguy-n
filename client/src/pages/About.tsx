import { Link } from "react-router-dom";
import PriceBoard from "../components/PriceBoardBg";
import MarketIndexCards from "../components/MarketIndexCards";
import { AdvisorAndAccount, HomePillarsCompact, SectionHead } from "../components/HomeSections";

// Trang Giới thiệu (trang chủ) — bố cục trang giới thiệu sản phẩm:
//  1. Mở đầu: thông điệp + 2 nút hành động, bên phải là chỉ số hôm nay + 3 bước Dữ liệu → Sóng ngành → Tín hiệu (rút gọn)
//  2. Người phụ trách + mở tài khoản
export default function About() {

  return (
    <div className="text-[var(--sm-egg)]">
      {/* 1. Mở đầu trên nền bảng điện */}
      <section className="relative overflow-hidden">
        <PriceBoard />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              "linear-gradient(90deg, rgba(var(--ab-bg-rgb),0.97) 0%, rgba(var(--ab-bg-rgb),0.9) 45%, rgba(var(--ab-bg-rgb),0.7) 100%)",
          }}
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 bottom-0 h-40"
          style={{ background: "linear-gradient(180deg, rgba(var(--ab-bg-rgb),0) 0%, var(--ab-bg) 100%)" }}
        />
        <div className="gutter-x relative z-[1] mx-auto grid max-w-[1920px] items-center gap-x-12 gap-y-10 pt-12 pb-16 lg:grid-cols-12 lg:pt-20 lg:pb-20">
          <div className="lg:col-span-7">
            <h1 className="text-[clamp(2.05rem,3.3vw,3.05rem)] leading-[1.14] tracking-[-0.03em] text-[var(--sm-egg)]">
              <span className="block">
                Bám sát <em className="hl-key not-italic">xu hướng</em> <span className="whitespace-nowrap">thị trường</span>
              </span>
              <span className="block">
                <em className="hl-key not-italic">Dữ liệu</em> <span className="whitespace-nowrap">tối giản, hiệu quả</span>
              </span>
            </h1>
            <p className="mt-6 max-w-[32rem] text-[1.12rem] leading-relaxed text-[var(--sm-egg2)]">
              Bull Stock cung cấp dữ liệu ngành, tín hiệu thị trường và góc nhìn khách quan dựa trên số liệu thu thập được.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link to="/tin-hieu" className="sm-btn sm-btn-p">
                Xem tín hiệu hôm nay
              </Link>
              <Link to="/huong-dan-mo-tai-khoan" className="sm-btn">
                Mở tài khoản KAFI
              </Link>
            </div>
            <p className="mt-7 text-[0.92rem] text-[var(--sm-egg2)]">
              <b className="text-[var(--sm-egg)]">Nguyễn Anh Chiến</b> · Chuyên viên tư vấn đầu tư, Chứng khoán KAFI
            </p>
          </div>
          <div className="min-w-0 lg:col-span-5">
            <p className="mb-3 text-[0.95rem] font-bold uppercase tracking-[0.06em] text-[var(--ab-accent)]">Thị trường hôm nay</p>
            <MarketIndexCards />
            <div className="mt-5">
              <HomePillarsCompact />
            </div>
          </div>
        </div>
      </section>

      <div className="gutter-x mx-auto max-w-[1920px] pb-20">
        {/* 2. Người phụ trách + mở tài khoản */}
        <section aria-label="Liên hệ" className="pt-6">
          <SectionHead title="Người phụ trách và mở tài khoản" />
          <AdvisorAndAccount />
        </section>
      </div>
    </div>
  );
}
