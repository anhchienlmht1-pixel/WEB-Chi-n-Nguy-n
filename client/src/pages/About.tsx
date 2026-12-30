import type { CSSProperties } from "react";
import { Link } from "react-router-dom";
import { AdvisorAndAccount, SectionHead } from "../components/HomeSections";
import CompanyLogo from "../components/CompanyLogo";

// Trang chủ "vũ trụ": logo Bull Stock ở tâm, các mục quay quanh như hành tinh.
//  - Quỹ đạo trong: 5 mục Dữ liệu thị trường.  - Quỹ đạo ngoài: 3 ngành + Mở tài khoản.
//  - Mobile: quỹ đạo ẩn, thay bằng danh sách dọc (uni-mobile).

type Planet = {
  to: string; label: string; sub?: string; hue: string;
  r: number; dur: number; start: number; cta?: boolean;
  // Hành tinh ngành: hiện logo tổ hợp của các công ty vốn điều lệ lớn nhất (theo SSI).
  logos?: string[];
  // Icon đặc biệt: "candles" = nến (Định giá), "indexline" = đường VN-Index (Toàn cảnh),
  // "buysell" = nhãn BUY/SELL (Tín hiệu), "kafi" = logo app KAFI (Mở tài khoản).
  icon?: "candles" | "indexline" | "buysell" | "kafi";
};

const IN = 80; // chu kỳ quỹ đạo trong (s)
const OUT = 130; // chu kỳ quỹ đạo ngoài (s)

const PLANETS: Planet[] = [
  { to: "/toan-canh-thi-truong", label: "Toàn cảnh thị trường", sub: "Chỉ số · độ rộng · ngành", hue: "#10b981", r: 200, dur: IN, start: 0, icon: "indexline" },
  { to: "/dinh-gia-thi-truong", label: "Định giá thị trường", sub: "P/E · P/B · E/P", hue: "#0f766e", r: 200, dur: IN, start: 72, icon: "candles" },
  { to: "/khoi-ngoai", label: "Khối ngoại", sub: "Mua bán ròng", hue: "#c9a24a", r: 200, dur: IN, start: 144 },
  { to: "/tin-hieu", label: "Tín hiệu", sub: "Danh mục xu hướng", hue: "#16a34a", r: 200, dur: IN, start: 216, icon: "buysell" },
  { to: "/song-nganh", label: "Sóng ngành", sub: "Ngành nào đang lên", hue: "#2fac83", r: 200, dur: IN, start: 288 },
  { to: "/nganh-ngan-hang", label: "Ngành ngân hàng", hue: "#0ea5a0", r: 345, dur: OUT, start: 36, logos: ["TCB", "MBB", "VPB", "BID", "VCB"] },
  { to: "/nganh-chung-khoan", label: "Ngành chứng khoán", hue: "#3b8f5f", r: 345, dur: OUT, start: 126, logos: ["TCX", "SSI", "VPX", "VIX", "VCK"] },
  { to: "/nganh-bat-dong-san", label: "Ngành bất động sản", hue: "#8a6a1e", r: 345, dur: OUT, start: 216, logos: ["VHM", "VIC", "NVL", "VRE", "KDH"] },
  { to: "/huong-dan-mo-tai-khoan", label: "Mở tài khoản KAFI", sub: "Miễn phí · mã CHIEN005", hue: "#0e8f5f", r: 345, dur: OUT, start: 306, cta: true, icon: "kafi" },
];

// Lệch pha để mỗi hành tinh bắt đầu ở đúng góc "start" (delay âm = tua tới).
const delayOf = (start: number, dur: number) => `${(-(start / 360) * dur).toFixed(2)}s`;

// Thân hành tinh: logo tổ hợp (hành tinh ngành) hoặc quả cầu màu.
function PlanetNode({ p }: { p: Planet }) {
  if (p.icon === "candles") {
    return (
      <span className="uni-icon">
        <svg width="34" height="28" viewBox="0 0 40 34" aria-hidden="true">
          <g strokeWidth="2.4" strokeLinecap="round">
            <line x1="8" y1="7" x2="8" y2="30" stroke="#16a34a" />
            <rect x="4.5" y="14" width="7" height="12" rx="1.5" fill="#16a34a" />
            <line x1="20" y1="5" x2="20" y2="27" stroke="#e23b3b" />
            <rect x="16.5" y="9" width="7" height="13" rx="1.5" fill="#e23b3b" />
            <line x1="32" y1="3" x2="32" y2="24" stroke="#16a34a" />
            <rect x="28.5" y="7" width="7" height="12" rx="1.5" fill="#16a34a" />
          </g>
        </svg>
      </span>
    );
  }
  if (p.icon === "kafi") {
    return (
      <span className="uni-kafi">
        <img src="/kafi-logo.png" alt="KAFI" />
      </span>
    );
  }
  if (p.icon === "buysell") {
    return (
      <span className="uni-icon">
        <span className="uni-bs">
          <b className="uni-buy">BUY</b>
          <b className="uni-sell">SELL</b>
        </span>
      </span>
    );
  }
  if (p.icon === "indexline") {
    return (
      <span className="uni-icon">
        <svg width="36" height="28" viewBox="0 0 44 34" aria-hidden="true">
          <defs>
            <linearGradient id="uni-idx" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#16a34a" stopOpacity="0.28" />
              <stop offset="1" stopColor="#16a34a" stopOpacity="0" />
            </linearGradient>
          </defs>
          <path d="M3 24 L11 20 L17 23 L24 13 L31 16 L41 6 L41 31 L3 31 Z" fill="url(#uni-idx)" />
          <polyline points="3,24 11,20 17,23 24,13 31,16 41,6" fill="none" stroke="#16a34a" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
          <circle cx="41" cy="6" r="2.4" fill="#16a34a" />
        </svg>
      </span>
    );
  }
  if (p.logos) {
    return (
      <span className="uni-logos">
        {p.logos.map((s) => (
          <CompanyLogo key={s} symbol={s} size={18} fallback="none" />
        ))}
      </span>
    );
  }
  return <span className="uni-ball" style={{ "--hue": p.hue } as CSSProperties} />;
}

export default function About() {
  return (
    <div className="text-[var(--sm-egg)]">
      {/* 1. Vũ trụ Bull Stock */}
      <section className="uni-space border-b border-[var(--sm-line)]" aria-label="Khám phá Bull Stock">
        <div className="uni-nebula" aria-hidden="true" />
        <div className="uni-stars" aria-hidden="true" />
        <div className="uni-system">
          <div className="uni-ringline uni-r1" aria-hidden="true" />
          <div className="uni-ringline uni-r2" aria-hidden="true" />

          {/* Lõi = logo Bull Stock */}
          <div className="uni-core">
            <div className="uni-disc">
              <img src="/logo-bullstock-icon-dark.svg" alt="Bull Stock" />
            </div>
            <div className="uni-word">
              Bull Stock<small>THEO XU HƯỚNG</small>
            </div>
          </div>

          {/* Hành tinh quay quanh (ẩn trên mobile) */}
          {PLANETS.map((p) => {
            const d = delayOf(p.start, p.dur);
            const spin = { "--dur": `${p.dur}s`, "--delay": d, "--start": `${p.start}deg` } as CSSProperties;
            return (
              <div className="uni-orbit" key={p.to}>
                <div className="uni-spin" style={spin}>
                  <div className="uni-arm" style={{ "--r": `${p.r}px` } as CSSProperties}>
                    <div className="uni-counter" style={spin}>
                      <Link to={p.to} className={`uni-planet${p.cta ? " uni-cta" : ""}`}>
                        <PlanetNode p={p} />
                        <span className="uni-tag">
                          {p.label}
                          {p.sub && <small>{p.sub}</small>}
                        </span>
                      </Link>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}

          {/* Mobile: danh sách dọc thay cho quỹ đạo */}
          <nav className="uni-mobile" aria-label="Các mục chính">
            {PLANETS.map((p) => (
              <Link key={p.to} to={p.to} className={`uni-mrow${p.cta ? " uni-mcta" : ""}`}>
                <PlanetNode p={p} />
                <span>{p.label}</span>
              </Link>
            ))}
          </nav>
        </div>
        <p className="uni-hint">Logo Bull Stock ở trung tâm · chạm một mục để vào</p>
      </section>

      {/* 2. Người phụ trách + mở tài khoản */}
      <div className="gutter-x mx-auto max-w-[1920px] pb-20">
        <section aria-label="Liên hệ" className="pt-10">
          <SectionHead title="Người phụ trách và mở tài khoản" />
          <AdvisorAndAccount />
        </section>
      </div>
    </div>
  );
}
