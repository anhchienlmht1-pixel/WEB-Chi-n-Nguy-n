import type { ReactNode } from "react";
import { Link } from "react-router-dom";

// Khung đầu trang dùng chung cho mọi trang nội dung (trừ trang chủ):
//   Đường dẫn (mục cha › trang) → Tiêu đề + mô tả một dòng → [nút/bộ lọc bên phải]
//   → Thanh tab gạch chân (nếu trang có nhiều mục).
// Một kiểu duy nhất để mọi trang trông cùng một bộ: cùng cỡ chữ, khoảng cách, nền, đường kẻ.
export interface PageTab {
  id: string;
  label: string;
}

export default function PageHeader({
  section,
  sectionTo,
  title,
  subtitle,
  right,
  tabs,
  tab,
  onTab,
}: {
  section?: string;
  sectionTo?: string;
  title: ReactNode;
  subtitle?: ReactNode;
  right?: ReactNode;
  tabs?: readonly PageTab[];
  tab?: string;
  onTab?: (id: string) => void;
}) {
  return (
    <header className="border-b border-[var(--sm-line)] bg-[var(--sm-panel)]">
      <div className={`gutter-x mx-auto max-w-[1920px] pt-6 ${tabs ? "pb-0" : "pb-7"}`}>
        {section && (
          <nav aria-label="Đường dẫn" className="flex items-center gap-1.5 text-[0.82rem] text-[var(--sm-mut)]">
            <Link to="/" className="hover:text-[var(--sm-egg)]">
              Trang chủ
            </Link>
            <Chevron />
            {sectionTo ? (
              <Link to={sectionTo} className="hover:text-[var(--sm-egg)]">
                {section}
              </Link>
            ) : (
              <span>{section}</span>
            )}
          </nav>
        )}
        <div className="mt-3 flex flex-wrap items-end justify-between gap-x-8 gap-y-4">
          <div className="min-w-0 max-w-[52rem]">
            <h1 className="text-[clamp(1.7rem,2.6vw,2.25rem)] leading-[1.15] text-[var(--sm-egg)]">{title}</h1>
            {subtitle && <p className="mt-2 text-[0.98rem] leading-relaxed text-[var(--sm-egg2)]">{subtitle}</p>}
          </div>
          {right && <div className="min-w-0">{right}</div>}
        </div>
        {tabs && (
          <div role="tablist" className="-mx-1 mt-5 flex gap-1 overflow-x-auto">
            {tabs.map((t) => {
              const on = t.id === tab;
              return (
                <button
                  key={t.id}
                  type="button"
                  role="tab"
                  aria-selected={on}
                  onClick={() => onTab?.(t.id)}
                  className={`shrink-0 border-b-2 px-3 pt-1 pb-3 text-[0.93rem] whitespace-nowrap transition-colors ${
                    on ? "border-[var(--sm-gold)] font-semibold text-[var(--sm-egg)]" : "border-transparent text-[var(--sm-mut)] hover:text-[var(--sm-egg)]"
                  }`}
                >
                  {t.label}
                </button>
              );
            })}
          </div>
        )}
      </div>
    </header>
  );
}

function Chevron() {
  return (
    <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true">
      <path d="M6 3.5 10.5 8 6 12.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
