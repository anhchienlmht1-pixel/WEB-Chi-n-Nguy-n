import { Link } from "react-router-dom";
import { Phone } from "lucide-react";

const HEAD = "mb-2 font-display text-[1.05rem] font-bold text-[#34d399]";
const LINK =
  "inline-flex min-h-8 items-center text-base text-quiet-on-band transition-colors duration-200 hover:text-[#ecf2ef] hover:underline";

const SOCIAL = [
  { label: "Facebook", href: "https://www.facebook.com/chiennguyen.taichinh/" },
  { label: "YouTube", href: "https://www.youtube.com/@chiennguyen.taichinh" },
  { label: "Zalo", href: "https://zalo.me/0886284212" },
  { label: "Nhóm Zalo", href: "https://zalo.me/g/n1hcdesbqhdutsecnxzg" },
];

// Moss-green band footer; uses the light-on-dark Bull Stock logo.
export default function Footer() {
  return (
    <footer id="footer" className="scroll-mt-20 border-t border-[rgba(16,185,129,0.35)] bg-band text-[#ecf2ef]">
      <div className="gutter-x mx-auto max-w-[1920px] pb-7 pt-14">
        <div className="flex flex-wrap justify-between gap-x-16 gap-y-10">
          <div className="max-w-sm flex-1 basis-72">
            <img src="/logo-bullstock-dark.svg" alt="Bull Stock" className="block h-[52px]! w-auto" />
            <p className="mt-5 text-base leading-relaxed text-quiet-on-band">
              Theo xu hướng. Cắt lỗ có kỷ luật. Không yêu cổ phiếu, chỉ nhìn vào giá và khối lượng.
            </p>
          </div>

          <div className="flex flex-wrap gap-x-16 gap-y-8">
            <div className="flex min-w-36 flex-col gap-1">
              <h4 className={HEAD}>Khám phá</h4>
              <Link to={{ pathname: "/tin-hieu" }} className={LINK}>
                Tín hiệu lệnh
              </Link>
              <Link to="/khoi-ngoai" className={LINK}>
                Khối ngoại
              </Link>
              <Link to="/nganh-ngan-hang" className={LINK}>
                Ngành ngân hàng
              </Link>
              <Link to="/song-nganh" className={LINK}>
                Sóng ngành
              </Link>
              <Link to="/nganh-chung-khoan" className={LINK}>
                Ngành chứng khoán
              </Link>
              <Link to="/nganh-bat-dong-san" className={LINK}>
                Ngành bất động sản
              </Link>
              <Link to="/" className={LINK}>
                Giới thiệu
              </Link>
              <Link to="/huong-dan-mo-tai-khoan" className={LINK}>
                Hướng dẫn mở tài khoản
              </Link>
            </div>

            <div className="flex min-w-48 flex-col gap-1">
              <h4 className={HEAD}>Liên hệ</h4>
              <p className="text-base font-bold leading-snug text-[#ecf2ef]">Nguyễn Anh Chiến</p>
              <p className="text-base leading-snug text-quiet-on-band">Chuyên viên tư vấn đầu tư</p>
              <p className="text-base leading-snug text-quiet-on-band">CTCP Chứng khoán KAFI</p>
              <a
                href="tel:0886284212"
                className="inline-flex min-h-10 items-center gap-2 text-base font-bold text-[#ecf2ef] hover:underline"
              >
                <Phone className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                0886.284.212
              </a>
            </div>

            <div className="flex min-w-36 flex-col gap-1">
              <h4 className={HEAD}>Theo dõi</h4>
              {SOCIAL.map(({ label, href }) => (
                <a key={label} href={href} target="_blank" rel="noopener noreferrer" className={LINK}>
                  {label}
                </a>
              ))}
            </div>
          </div>
        </div>

        <div className="mt-10 flex flex-wrap justify-between gap-x-8 gap-y-3 border-t border-[rgba(16,185,129,0.25)] pt-5 text-sm leading-relaxed text-quiet-on-band">
          <p className="max-w-2xl">
            Các tín hiệu và dữ liệu được cung cấp chỉ mang tính chất minh họa, không phải lời khuyên đầu tư. Quý khách
            vui lòng tham khảo ý kiến chuyên viên trước khi quyết định đầu tư.
          </p>
          <p>© 2024 – 2026 Bull Stock</p>
        </div>
      </div>
    </footer>
  );
}
