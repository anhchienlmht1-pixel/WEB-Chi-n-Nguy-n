import { Link } from "react-router-dom";
import SearchBox from "../components/SearchBox";
import MarketIndexCards from "../components/MarketIndexCards";
import { AdvisorAndAccount, HomePillarsCompact, SectionHead } from "../components/HomeSections";
import ValuationBalanceChart from "../components/ValuationBalanceChart";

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
            <h2 className="mb-3 text-[1.05rem] font-semibold text-[var(--sm-egg)]">Thị trường hôm nay</h2>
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
        {/* 2. Bàn cân định giá: E/P vs lãi suất */}
        <section aria-label="Bàn cân định giá" className="pt-8">
          <SectionHead
            title="Bàn cân định giá: E/P so với lãi suất huy động"
            lead="Khi lãi suất huy động vượt tỷ suất thu nhập E/P của VN-Index, kênh gửi tiết kiệm hấp dẫn hơn cổ phiếu (vùng “tiền đắt”). Số liệu tham khảo, không phải khuyến nghị mua bán."
          />
          <ValuationBalanceChart />
        </section>

        {/* 3. Người phụ trách + mở tài khoản */}
        <section aria-label="Liên hệ" className="pt-10">
          <SectionHead title="Người phụ trách và mở tài khoản" />
          <AdvisorAndAccount />
        </section>
      </div>
    </div>
  );
}
