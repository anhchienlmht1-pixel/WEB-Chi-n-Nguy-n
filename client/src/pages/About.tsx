import { Link } from "react-router-dom";
import SearchBox from "../components/SearchBox";
import MarketIndexCards from "../components/MarketIndexCards";
import { AdvisorAndAccount, HomePillarsCompact, SectionHead } from "../components/HomeSections";

// Trang Giới thiệu (trang chủ) — bố cục trang giới thiệu sản phẩm:
//  1. Mở đầu: thông điệp + 2 nút hành động, bên phải là chỉ số hôm nay + 3 bước Dữ liệu → Sóng ngành → Tín hiệu (rút gọn)
//  2. Người phụ trách + mở tài khoản
export default function About() {

  return (
    <div className="text-[var(--sm-egg)]">
      {/* 1. Mở đầu */}
      <section className="relative overflow-hidden border-b border-[var(--sm-line)]">
        {/* nền: lưới mảnh + quầng lục bảo rất nhẹ, thay cho bảng giá chạy phía sau (rối mắt) */}
        <div aria-hidden="true" className="hero-bg pointer-events-none absolute inset-0" />
        <div className="gutter-x relative z-[1] mx-auto grid max-w-[1920px] items-center gap-x-12 gap-y-10 pt-12 pb-16 lg:grid-cols-12 lg:pt-16 lg:pb-20">
          <div className="lg:col-span-7">
            <h1 className="text-[clamp(2.1rem,3.4vw,3.15rem)] font-bold leading-[1.08] tracking-[-0.03em] text-[var(--sm-egg)]">
              Bám sát xu hướng thị trường,
              <br className="hidden sm:block" /> dữ liệu tối giản — hiệu quả.
            </h1>
            <div className="mt-5 h-[3px] w-12 rounded-full bg-[var(--heat-up)]" aria-hidden="true" />
            <p className="mt-5 max-w-[33rem] text-[1.12rem] leading-relaxed text-[var(--sm-egg2)]">
              Bull Stock cung cấp dữ liệu ngành, tín hiệu thị trường và góc nhìn khách quan dựa trên số liệu thu thập được.
            </p>
            <div className="mt-7 flex flex-wrap gap-3">
              <Link to="/tin-hieu" className="sm-btn sm-btn-p">
                Xem tín hiệu hôm nay
              </Link>
              <Link to="/huong-dan-mo-tai-khoan" className="sm-btn">
                Mở tài khoản KAFI
              </Link>
            </div>
            <div className="mt-7 flex flex-wrap gap-2 text-[0.84rem] text-[var(--sm-egg2)]">
              <span className="rounded-full border border-[var(--sm-line)] px-3 py-1">Dữ liệu 18 công ty chứng khoán</span>
              <span className="rounded-full border border-[var(--sm-line)] px-3 py-1">Khối ngoại 60 phiên</span>
              <span className="rounded-full border border-[var(--sm-line)] px-3 py-1">Cập nhật mỗi phiên</span>
            </div>
            <p className="mt-7 text-[0.92rem] text-[var(--sm-egg2)]">
              <b className="text-[var(--sm-egg)]">Nguyễn Anh Chiến</b> · Chuyên viên tư vấn đầu tư, Chứng khoán KAFI
            </p>
          </div>
          <div className="min-w-0 lg:col-span-5">
            <h2 className="mb-3 flex items-center gap-2.5 text-[1.05rem] font-semibold text-[var(--sm-egg)]">
              <span className="inline-block h-4 w-[3px] rounded-full bg-[var(--heat-up)]" aria-hidden="true" />
              Thị trường hôm nay
            </h2>
            <MarketIndexCards />
            <div className="mt-5">
              <HomePillarsCompact />
            </div>
            <div className="mt-5">
              <SearchBox variant="hero" />
            </div>
          </div>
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
