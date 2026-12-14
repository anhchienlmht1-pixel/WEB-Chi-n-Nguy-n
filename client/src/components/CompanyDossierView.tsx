import { useMemo, useState, type ReactNode } from "react";
import { BookOpen, Building2, CalendarClock, Coins, Globe2, History, Layers, Network, PieChart, Sparkles, Users, ArrowLeftRight, UserRound, IdCard } from "lucide-react";
import { fetchCompanyDossier, type CompanyDossier, type DossierDividend, type DossierHolder, type DossierLeader } from "../api/client";
import { usePolling } from "../hooks/usePolling";
import { ChartCard, type Spec, type Win } from "./BankDetailSection";
import type { Quote } from "../types";

// Tab "Hồ sơ" của trang mã, chia 3 mục: Hồ sơ · Cổ đông · Cổ tức.
// Số liệu: KBS (hồ sơ, lãnh đạo, công ty con, cơ cấu sở hữu), Vietcap (cổ đông, giao dịch nội bộ,
// % nước ngoài / nhà nước / free float, lịch sử cổ tức & phát hành, vốn góp theo quý), VNDirect (cổ tức, dự phòng). "Điểm nhấn" là câu tự ghép
// từ chính các số liệu đó, không có nhận định hay khuyến nghị.

const CARD = "rounded-[18px] border border-[var(--sm-line)] bg-[var(--sm-chart)] shadow-[0_1px_2px_rgba(31,43,29,0.04),0_8px_24px_-12px_rgba(31,43,29,0.12)]";
const SUBTLE = "bg-[color-mix(in_srgb,var(--sm-line)_26%,transparent)]";
const UP = "var(--heat-up)";
const DN = "var(--heat-down)";

const vn = (n: number, d = 0) => n.toLocaleString("vi-VN", { minimumFractionDigits: d, maximumFractionDigits: d });
const pct = (v: number | null | undefined, d = 1) => (v == null ? "—" : `${vn(v, d)}%`);
const dmy = (iso: string | null | undefined) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : "—");
const tyFromDong = (v: number | null | undefined) => (v == null ? "—" : vn(v / 1e9));
const shares = (v: number | null | undefined) => (v == null ? "—" : vn(v));
const yearsSince = (iso: string | null) => (iso ? Math.max(0, Math.floor((Date.now() - Date.parse(iso)) / (365.25 * 86400_000))) : null);

const SUBTABS = [
  { id: "ho-so", label: "Hồ sơ" },
  { id: "co-dong", label: "Cổ đông" },
  { id: "co-tuc", label: "Cổ tức & tăng vốn" },
] as const;
type Sub = (typeof SUBTABS)[number]["id"];

// ---------- khối dùng chung ----------
function Figure({ label, value, unit, sub, foot }: { label: string; value: string; unit?: string; sub?: string; foot?: ReactNode }) {
  return (
    <div className={`${CARD} flex flex-col p-4`}>
      <p className="text-[0.85rem] font-medium text-[var(--sm-egg2)]">{label}</p>
      <p className="mt-1 text-[1.5rem] leading-tight font-semibold text-[var(--sm-egg)] tabular-nums">
        {value}
        {unit && <span className="ml-1 text-[0.85rem] font-normal text-[var(--sm-mut)]">{unit}</span>}
      </p>
      {sub && <p className="mt-0.5 text-[0.8rem] text-[var(--sm-mut)]">{sub}</p>}
      {foot && <div className="mt-auto border-t border-dashed border-[var(--sm-line)] pt-2 text-[0.8rem] text-[var(--sm-egg2)]">{foot}</div>}
    </div>
  );
}

function Panel({ icon, title, sub, right, children, className = "" }: { icon: ReactNode; title: string; sub?: string; right?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`${CARD} p-5 ${className}`}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="grid size-9 place-items-center rounded-lg bg-[color-mix(in_srgb,var(--chart-1)_14%,transparent)] text-[var(--chart-2)]">{icon}</span>
          <div>
            <h3 className="text-[1.05rem] font-semibold text-[var(--sm-egg)]">{title}</h3>
            {sub && <p className="text-[0.8rem] text-[var(--sm-mut)]">{sub}</p>}
          </div>
        </div>
        {right}
      </div>
      <div className="mt-4">{children}</div>
    </section>
  );
}

function Chips<T extends string>({ items, value, onChange }: { items: { id: T; label: string; n?: number }[]; value: T; onChange: (v: T) => void }) {
  return (
    <div className="flex flex-wrap gap-2">
      {items.map((x) => (
        <button
          key={x.id}
          type="button"
          onClick={() => onChange(x.id)}
          aria-pressed={x.id === value}
          className={`rounded-full border px-3 py-1 text-[0.82rem] transition-colors ${x.id === value ? "border-[var(--chart-1)] bg-[color-mix(in_srgb,var(--chart-1)_12%,transparent)] font-semibold text-[var(--sm-egg)]" : "border-[var(--sm-line)] text-[var(--sm-egg2)] hover:text-[var(--sm-egg)]"}`}
        >
          {x.label}
          {x.n != null && <span className="ml-1.5 text-[var(--sm-mut)]">{x.n}</span>}
        </button>
      ))}
    </div>
  );
}

function Seg<T extends string>({ items, value, onChange }: { items: { id: T; label: string }[]; value: T; onChange: (v: T) => void }) {
  return (
    <div className="flex rounded-lg bg-[color-mix(in_srgb,var(--sm-line)_35%,transparent)] p-0.5 text-[0.82rem]">
      {items.map((x) => (
        <button
          key={x.id}
          type="button"
          onClick={() => onChange(x.id)}
          aria-pressed={x.id === value}
          className={`rounded-md px-3 py-1 ${x.id === value ? "bg-[var(--sm-panel)] font-semibold text-[var(--sm-egg)] shadow-[0_1px_2px_rgba(15,26,23,0.08)]" : "text-[var(--sm-mut)] hover:text-[var(--sm-egg)]"}`}
        >
          {x.label}
        </button>
      ))}
    </div>
  );
}

function Highlights({ items, title = "Điểm nhấn" }: { items: { icon: ReactNode; text: ReactNode }[]; title?: string }) {
  if (items.length === 0) return null;
  return (
    <Panel icon={<Sparkles size={18} />} title={title} right={<span className="rounded-full bg-[color-mix(in_srgb,#eab308_18%,transparent)] px-2.5 py-0.5 text-[0.75rem] font-semibold text-[#a16207]">Tự động</span>}>
      <ul className="divide-y divide-[var(--sm-line)]">
        {items.map((it, i) => (
          <li key={i} className="flex gap-3 py-3 first:pt-0 last:pb-0">
            <span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-lg bg-[color-mix(in_srgb,var(--chart-1)_12%,transparent)] text-[var(--chart-2)]">{it.icon}</span>
            <p className="text-[0.9rem] leading-relaxed text-[var(--sm-egg2)]">{it.text}</p>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

const B = ({ children }: { children: ReactNode }) => <b className="font-semibold text-[var(--sm-egg)]">{children}</b>;

function Avatar({ name }: { name: string }) {
  const parts = name.trim().split(/\s+/);
  const ini = (parts[parts.length - 1]?.[0] ?? "?").toUpperCase();
  return <span className="grid size-8 shrink-0 place-items-center rounded-full bg-[color-mix(in_srgb,var(--chart-2)_16%,transparent)] text-[0.82rem] font-semibold text-[var(--chart-2)]">{ini}</span>;
}

function Bar100({ parts }: { parts: { pct: number; color: string; label: string }[] }) {
  return (
    <>
      <div className="flex h-3 overflow-hidden rounded-full bg-[color-mix(in_srgb,var(--sm-line)_55%,transparent)]">
        {parts.map((p) => (
          <span key={p.label} style={{ width: `${Math.max(0, p.pct)}%`, background: p.color }} title={`${p.label} ${vn(p.pct, 1)}%`} />
        ))}
      </div>
      <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-[0.8rem] text-[var(--sm-egg2)]">
        {parts.map((p) => (
          <span key={p.label} className="flex items-center gap-1.5">
            <i className="size-2.5 rounded-[3px]" style={{ background: p.color }} />
            {p.label} <b className="tabular-nums text-[var(--sm-egg)]">{vn(p.pct, 1)}%</b>
          </span>
        ))}
      </div>
    </>
  );
}

// ---------- mục Hồ sơ ----------
function ProfileTab({ d, quote }: { d: CompanyDossier; quote: Quote }) {
  const [intro, setIntro] = useState<"business" | "history">(d.business ? "business" : "history");
  const [more, setMore] = useState(false);
  const [subTab, setSubTab] = useState<"sub" | "assoc" | "other">("sub");
  const subs = d.subsidiaries.filter((s) => (s.pct ?? 0) > 50);
  const assoc = d.subsidiaries.filter((s) => (s.pct ?? 0) >= 20 && (s.pct ?? 0) <= 50);
  const other = d.subsidiaries.filter((s) => (s.pct ?? 0) < 20);
  const subList = subTab === "sub" ? subs : subTab === "assoc" ? assoc : other;
  const founded = yearsSince(d.founded);
  const listed = yearsSince(d.listingDate);
  const mcap = quote.marketCap ?? (d.outstandingShares && quote.price ? d.outstandingShares * (quote.price < 1000 ? quote.price * 1000 : quote.price) : null);
  const chair = d.leaders.find((l) => /^chủ tịch h/i.test(l.position));
  const holdersIn = d.leaders.filter((l) => (l.pct ?? 0) > 0);
  const insiderSum = holdersIn.reduce((a, l) => a + (l.pct ?? 0), 0);
  const groups: { id: DossierLeader["group"]; label: string }[] = [
    { id: "board", label: "Hội đồng quản trị" },
    { id: "exec", label: "Ban điều hành" },
    { id: "supervisory", label: "Ban kiểm soát" },
    { id: "other", label: "Quản trị & công bố thông tin" },
  ];
  const leaders = [...d.leaders];
  if (d.disclosure && !leaders.some((l) => l.name === d.disclosure!.name)) leaders.push({ name: d.disclosure.name, position: d.disclosure.position ?? "Người công bố thông tin", group: "other", shares: null, pct: null });
  const text = intro === "business" ? d.business : d.history;
  const lines = (text ?? "").split("\n");

  const hl: { icon: ReactNode; text: ReactNode }[] = [];
  if (d.subsidiaries.length) hl.push({ icon: <Network size={16} />, text: <>Nắm <B>{subs.length} công ty con</B>{assoc.length ? <>, <B>{assoc.length} công ty liên kết</B></> : null}{other.length ? <> và {other.length} khoản đầu tư khác</> : null}.</> });
  if (chair) hl.push({ icon: <UserRound size={16} />, text: <>Chủ tịch HĐQT <B>{chair.name}</B>{chair.pct ? <> nắm <B>{pct(chair.pct, 2)}</B> cổ phần</> : <> chưa công bố sở hữu cổ phần</>}.</> });
  if (holdersIn.length) hl.push({ icon: <PieChart size={16} />, text: <><B>{holdersIn.length}</B> người trong ban lãnh đạo có cổ phần, cùng nắm <B>{pct(insiderSum, 2)}</B>.</> });
  if (d.employees && mcap) hl.push({ icon: <Users size={16} />, text: <><B>{vn(d.employees)}</B> nhân sự; vốn hóa bình quân <B>{vn(mcap / d.employees / 1e9, 2)} tỷ</B> mỗi nhân sự.</> });

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-[1.6rem] leading-tight text-[var(--sm-egg)]">{d.name ?? quote.name}</h2>
        <p className="mt-1 flex flex-wrap gap-x-3 text-[0.85rem] text-[var(--sm-mut)]">
          {d.enName && <span>{d.enName}</span>}
          {d.website && (
            <a href={d.website.startsWith("http") ? d.website : `https://${d.website}`} target="_blank" rel="noopener noreferrer" className="text-[var(--chart-2)] hover:underline">
              {d.website.replace(/^https?:\/\//, "").replace(/\/$/, "")} ↗
            </a>
          )}
        </p>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <Figure label="Vốn điều lệ" value={tyFromDong(d.charterCapital)} unit="tỷ" sub={d.outstandingShares ? `${vn(d.outstandingShares / 1e6, 1)} triệu CP lưu hành` : undefined} />
        <Figure label="Vốn hóa" value={tyFromDong(mcap)} unit="tỷ" sub="theo giá hiện tại" />
        <Figure label="Thành lập" value={d.founded ? d.founded.slice(0, 4) : "—"} sub={founded != null ? `${founded} năm hoạt động` : undefined} />
        <Figure
          label="Niêm yết"
          value={d.exchange ?? "—"}
          sub={d.listingDate ? `từ ${dmy(d.listingDate)}${listed != null ? ` · ${listed} năm` : ""}` : undefined}
          foot={d.listingPrice ? <>Giá chào sàn <b className="tabular-nums">{vn(d.listingPrice)} đ</b></> : undefined}
        />
        <Figure label="Nhân sự" value={d.employees != null ? vn(d.employees) : "—"} sub={d.labor[0]?.name ? `${d.labor[0].name} ${pct(d.labor[0].pct, 0)}` : undefined} />
        <Figure label="Công ty con" value={String(subs.length)} sub={`${assoc.length} liên kết${other.length ? ` · ${other.length} khác` : ""}`} />
      </div>

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
        <Panel
          icon={<BookOpen size={18} />}
          title="Giới thiệu"
          right={
            <Seg
              items={[
                ...(d.business ? [{ id: "business" as const, label: "Lĩnh vực kinh doanh" }] : []),
                ...(d.history ? [{ id: "history" as const, label: "Lịch sử" }] : []),
              ]}
              value={intro}
              onChange={(v) => {
                setIntro(v);
                setMore(false);
              }}
            />
          }
        >
          {text ? (
            <>
              <ul className={`space-y-1.5 text-[0.92rem] leading-relaxed text-[var(--sm-egg2)] ${more ? "" : "max-h-[11.5rem] overflow-hidden [mask-image:linear-gradient(to_bottom,black_70%,transparent)]"}`}>
                {lines.map((l, i) => (
                  <li key={i}>{l.replace(/^[-–•]\s*/, "")}</li>
                ))}
              </ul>
              {lines.length > 5 && (
                <button type="button" onClick={() => setMore((v) => !v)} className="mt-2 text-[0.85rem] font-semibold text-[var(--chart-2)] hover:underline">
                  {more ? "Thu gọn" : "Xem thêm"}
                </button>
              )}
            </>
          ) : (
            <p className="text-[var(--sm-mut)]">Nguồn chưa có phần giới thiệu.</p>
          )}
        </Panel>
        <Highlights items={hl} />
      </div>

      {leaders.length > 0 && (
        <Panel icon={<Users size={18} />} title="Ban lãnh đạo" sub={`${leaders.length} người${holdersIn.length ? ` · ${holdersIn.length} người có cổ phần, cùng nắm ${pct(insiderSum, 2)}` : ""}`}>
          <div className="grid gap-x-8 gap-y-5 lg:grid-cols-2">
            {groups.map((g) => {
              const ls = leaders.filter((l) => l.group === g.id);
              if (ls.length === 0) return null;
              return (
                <div key={g.id}>
                  <p className="border-b border-[var(--sm-line)] pb-1.5 text-[0.8rem] font-semibold text-[var(--sm-egg2)]">
                    {g.label} <span className="font-normal text-[var(--sm-mut)]">{ls.length}</span>
                  </p>
                  <ul className="mt-1.5 space-y-1">
                    {ls.map((l) => (
                      <li key={l.name + l.position} className={`flex items-center gap-3 rounded-lg px-2.5 py-2 ${SUBTLE}`}>
                        <Avatar name={l.name} />
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-[0.9rem] font-semibold text-[var(--sm-egg)]">{l.name}</p>
                          <p className="truncate text-[0.78rem] text-[var(--sm-mut)]">{l.position}</p>
                        </div>
                        <span className="text-[0.9rem] font-semibold text-[var(--sm-egg)] tabular-nums">{l.pct ? pct(l.pct, 2) : <span className="font-normal text-[var(--sm-mut)]">—</span>}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              );
            })}
          </div>
          <p className="mt-3 text-[0.78rem] text-[var(--sm-mut)]">Sở hữu theo danh sách cổ đông đã công bố; “—” khi chưa công bố sở hữu. Chức vụ theo nguồn mới nhất có được, có thể chậm so với nghị quyết mới.</p>
        </Panel>
      )}

      <Panel icon={<IdCard size={18} />} title="Thông tin doanh nghiệp">
        <div className="grid gap-x-6 gap-y-5 lg:grid-cols-3">
          {(
            [
              [
                "Pháp lý",
                [
                  ["Tên đầy đủ", d.name],
                  ["Tên tiếng Anh", d.enName],
                  ["Tên viết tắt", d.shortName],
                  ["Ngành", d.sector],
                  ["Loại hình", d.companyType],
                  ["Mã số thuế / ĐKKD", d.taxCode],
                  ["Ngày thành lập", d.founded ? dmy(d.founded) : null],
                ],
              ],
              [
                "Liên hệ",
                [
                  ["Trụ sở", d.address],
                  ["Điện thoại", d.phone],
                  ["Fax", d.fax],
                  ["Email", d.email],
                  ["Website", d.website?.replace(/^https?:\/\//, "").replace(/\/$/, "") ?? null],
                ],
              ],
              [
                "Niêm yết",
                [
                  ["Sàn niêm yết", d.exchange],
                  ["Ngày niêm yết", d.listingDate ? dmy(d.listingDate) : null],
                  ["Giá chào sàn", d.listingPrice ? `${vn(d.listingPrice)} đ` : null],
                  ["KL đang niêm yết", d.listedShares ? `${vn(d.listedShares)} cp` : null],
                  ["Vốn điều lệ", d.charterCapital ? `${vn(d.charterCapital)} đ` : null],
                  ["Mệnh giá", d.parValue ? `${vn(d.parValue)} đ` : null],
                ],
              ],
            ] as [string, [string, string | null][]][]
          ).map(([head, rows]) => (
            <div key={head}>
              <p className="border-b border-[var(--sm-line)] pb-1.5 text-[0.8rem] font-semibold text-[var(--sm-egg2)]">{head}</p>
              <dl className="mt-1">
                {rows
                  .filter(([, v]) => v)
                  .map(([k, v], i) => (
                    <div key={k} className={`grid grid-cols-[8.5rem_1fr] gap-2 rounded-md px-2.5 py-1.5 text-[0.86rem] ${i % 2 === 0 ? SUBTLE : ""}`}>
                      <dt className="text-[var(--sm-mut)]">{k}</dt>
                      <dd className="break-words text-[var(--sm-egg)]">
                        {k === "Email" ? (
                          <a className="text-[var(--chart-2)] hover:underline" href={`mailto:${v}`}>
                            {v}
                          </a>
                        ) : k === "Website" ? (
                          <a className="text-[var(--chart-2)] hover:underline" href={`https://${v}`} target="_blank" rel="noopener noreferrer">
                            {v} ↗
                          </a>
                        ) : (
                          v
                        )}
                      </dd>
                    </div>
                  ))}
              </dl>
            </div>
          ))}
        </div>
      </Panel>

      {d.subsidiaries.length > 0 && (
        <Panel icon={<Building2 size={18} />} title="Công ty con & liên kết" sub={`${d.subsidiaries.length} công ty`}>
          <Chips
            items={[
              { id: "sub" as const, label: "Công ty con", n: subs.length },
              { id: "assoc" as const, label: "Liên kết", n: assoc.length },
              ...(other.length ? [{ id: "other" as const, label: "Đầu tư khác", n: other.length }] : []),
            ]}
            value={subTab}
            onChange={setSubTab}
          />
          <p className="mt-2 text-[0.8rem] text-[var(--sm-mut)]">
            {subTab === "sub" ? "Nắm quyền kiểm soát (trên 50% vốn)" : subTab === "assoc" ? "Ảnh hưởng đáng kể (20–50% vốn)" : "Dưới 20% vốn"}
          </p>
          {subList.length === 0 ? (
            <p className="py-6 text-center text-[0.9rem] text-[var(--sm-mut)]">Không có công ty trong nhóm này</p>
          ) : (
            <table className="mt-2 w-full text-[0.88rem]">
              <thead>
                <tr className="border-b border-[var(--sm-line)] text-[0.78rem] text-[var(--sm-mut)]">
                  <th className="py-2 text-left font-normal">Công ty</th>
                  <th className="py-2 text-right font-normal">Vốn điều lệ (tỷ)</th>
                  <th className="w-[34%] py-2 pl-6 text-right font-normal">Tỷ lệ sở hữu</th>
                </tr>
              </thead>
              <tbody>
                {subList.map((s, i) => (
                  <tr key={s.name + i} className={i % 2 === 0 ? SUBTLE : ""}>
                    <td className="px-2 py-2 font-semibold text-[var(--sm-egg)]">{s.name}</td>
                    <td className="py-2 text-right text-[var(--sm-mut)] tabular-nums">{s.capital ? vn(s.capital / 1e9, s.capital < 1e10 ? 1 : 0) : "—"}</td>
                    <td className="py-2 pr-2 pl-6">
                      <span className="flex items-center justify-end gap-3">
                        <span className="h-1.5 w-full max-w-28 rounded-full bg-[color-mix(in_srgb,var(--sm-line)_55%,transparent)]">
                          <span className="block h-1.5 rounded-full bg-[var(--chart-2)]" style={{ width: `${Math.min(100, s.pct ?? 0)}%` }} />
                        </span>
                        <b className="w-14 text-right tabular-nums">{pct(s.pct)}</b>
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Panel>
      )}
    </div>
  );
}

// ---------- mục Cổ đông ----------
function HoldersTab({ d, quote }: { d: CompanyDossier; quote: Quote }) {
  const [f, setF] = useState<"all" | "org" | "person" | "leader">("all");
  const [tf, setTf] = useState<"all" | "buy" | "sell">("all");
  const [showAll, setShowAll] = useState(false);
  const H = d.holders;
  const big = H.filter((h) => (h.pct ?? 0) >= 5);
  const bigSum = big.reduce((a, h) => a + (h.pct ?? 0), 0);
  const top10 = H.slice(0, 10).reduce((a, h) => a + (h.pct ?? 0), 0);
  const disclosed = H.reduce((a, h) => a + (h.pct ?? 0), 0);
  const largest = H[0];
  const top25 = H.slice(1, 5).reduce((a, h) => a + (h.pct ?? 0), 0);
  const restDisc = Math.max(0, disclosed - (largest?.pct ?? 0) - top25);
  const leaderNames = new Set(d.leaders.map((l) => l.name.toLowerCase()));
  const isLeader = (h: DossierHolder) => !!h.position || leaderNames.has(h.name.toLowerCase());
  const insiders = H.filter(isLeader);
  const insiderSum = insiders.reduce((a, h) => a + (h.pct ?? 0), 0);
  const foreign = quote.foreignOwnershipPercent ?? d.foreignPct;
  const room = d.foreignMaxPct != null && foreign != null ? Math.max(0, d.foreignMaxPct - foreign) : quote.foreignRoomPercent ?? null;
  const yearAgo = new Date(Date.now() - 365 * 86400_000).toISOString().slice(0, 10);
  const tx12 = d.insiders.filter((t) => (t.date ?? "") >= yearAgo && (t.done ?? 0) !== 0);
  const latestReport = H.map((h) => h.date).filter(Boolean).sort().pop() ?? null;
  const list = H.filter((h) => (f === "all" ? true : f === "org" ? h.type === "org" : f === "person" ? h.type === "person" : isLeader(h)));
  const txs = d.insiders.filter((t) => (tf === "all" ? true : t.action === tf));
  const txShown = showAll ? txs : txs.slice(0, 12);
  const groupColors = ["#2563eb", "#0ea5e9", "#7c3aed", "#f59e0b", "#94a3b8"];

  const hl: { icon: ReactNode; text: ReactNode }[] = [];
  if (largest) hl.push({ icon: <PieChart size={16} />, text: <>Lớn nhất <B>{largest.name}</B> nắm {pct(largest.pct, 2)}; {big.length} cổ đông từ 5% trở lên cùng nắm <B>{pct(bigSum)}</B>.</> });
  hl.push({ icon: <ArrowLeftRight size={16} />, text: tx12.length ? <>12 tháng qua có <B>{tx12.length}</B> giao dịch đã thực hiện của cổ đông lớn và người nội bộ ({tx12.filter((t) => t.action === "buy").length} mua, {tx12.filter((t) => t.action === "sell").length} bán).</> : <>12 tháng qua không có giao dịch đã thực hiện của cổ đông lớn, người nội bộ.</> });
  if (foreign != null) hl.push({ icon: <Globe2 size={16} />, text: <>Khối ngoại nắm <B>{pct(foreign, 2)}</B>{room != null ? <>, room còn <B>{pct(room)}</B></> : null}.</> });
  if (insiders.length) hl.push({ icon: <Users size={16} />, text: <><B>{insiders.length}</B> người nội bộ có tên trong danh sách cổ đông, cùng nắm <B>{pct(insiderSum, 2)}</B>.</> });

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-[1.6rem] leading-tight text-[var(--sm-egg)]">Cổ đông</h2>
        <p className="mt-1 text-[0.85rem] text-[var(--sm-mut)]">
          {d.outstandingShares ? `${vn(d.outstandingShares / 1e6, 1)} triệu CP lưu hành` : ""}
          {latestReport ? ` · cập nhật sở hữu mới nhất ${dmy(latestReport)}` : ""}
        </p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <Figure label="Cổ đông lớn (từ 5%)" value={vn(bigSum, 1)} unit="%" sub={`${big.length} cổ đông · top 10 nắm ${pct(top10)}`} foot={largest ? <>Lớn nhất <b>{largest.name}</b> {pct(largest.pct)}</> : undefined} />
        <Figure label="Nhà nước" value={d.statePct != null ? vn(d.statePct, 1) : "—"} unit="%" sub={d.statePct ? "Có vốn Nhà nước" : "Không có vốn Nhà nước"} />
        <Figure label="Nước ngoài" value={foreign != null ? vn(foreign, 2) : "—"} unit="%" sub={room != null ? `Room còn ${pct(room)}${d.foreignMaxPct != null ? ` · trần ${pct(d.foreignMaxPct, 0)}` : ""}` : undefined} />
        <Figure label="Free float" value={d.freeFloatPct != null ? vn(d.freeFloatPct, 1) : "—"} unit="%" sub="Cổ phiếu tự do chuyển nhượng (theo Vietcap)" />
        <Figure label="Nội bộ" value={vn(insiderSum, 1)} unit="%" sub={`${insiders.length} người có tên trong danh sách cổ đông`} />
        <Figure label="GD nội bộ 12 tháng" value={tx12.length ? String(tx12.length) : "Không có"} unit={tx12.length ? "giao dịch" : undefined} sub={tx12.length ? `${tx12.filter((t) => t.action === "buy").length} mua · ${tx12.filter((t) => t.action === "sell").length} bán, đã thực hiện` : "Chưa có giao dịch đã thực hiện"} />
      </div>

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
        <Panel icon={<PieChart size={18} />} title="Cơ cấu sở hữu">
          <div className="space-y-5">
            {d.ownershipGroups.length > 0 && (
              <div>
                <p className="mb-2 text-[0.8rem] font-semibold text-[var(--sm-egg2)]">Theo nhóm cổ đông{d.ownershipGroups[0]?.date ? ` · ${dmy(d.ownershipGroups[0].date)}` : ""}</p>
                <Bar100 parts={d.ownershipGroups.filter((g) => (g.pct ?? 0) > 0).map((g, i) => ({ pct: g.pct ?? 0, color: groupColors[i % groupColors.length], label: g.name }))} />
              </div>
            )}
            {d.freeFloatPct != null && (
              <div>
                <p className="mb-2 text-[0.8rem] font-semibold text-[var(--sm-egg2)]">Chuyển nhượng</p>
                <Bar100
                  parts={[
                    { pct: d.freeFloatPct, color: "#2563eb", label: "Tự do chuyển nhượng" },
                    { pct: 100 - d.freeFloatPct, color: "#cbd5e1", label: "Nắm giữ chiến lược" },
                  ]}
                />
              </div>
            )}
            {H.length > 0 && (
              <div>
                <p className="mb-2 text-[0.8rem] font-semibold text-[var(--sm-egg2)]">Mức tập trung</p>
                <Bar100
                  parts={[
                    { pct: largest?.pct ?? 0, color: "#6d28d9", label: "Lớn nhất" },
                    { pct: top25, color: "#a78bfa", label: "Top 2–5" },
                    { pct: restDisc, color: "#ddd6fe", label: "Khác đã công bố" },
                    { pct: Math.max(0, 100 - disclosed), color: "#e2e8f0", label: "Còn lại" },
                  ]}
                />
              </div>
            )}
            <p className="text-[0.78rem] text-[var(--sm-mut)]">Theo nhóm: KBS. Free float, nước ngoài, nhà nước: Vietcap. Mức tập trung theo danh sách cổ đông đã công bố.</p>
          </div>
        </Panel>
        <Highlights items={hl} />
      </div>

      <Panel icon={<Users size={18} />} title="Danh sách cổ đông" sub={`${H.length} cổ đông đã công bố sở hữu, cùng nắm ${pct(disclosed)} · ${big.length} cổ đông lớn (từ 5%)`}>
        <Chips
          items={[
            { id: "all" as const, label: "Tất cả", n: H.length },
            { id: "org" as const, label: "Tổ chức", n: H.filter((h) => h.type === "org").length },
            { id: "person" as const, label: "Cá nhân", n: H.filter((h) => h.type === "person").length },
            { id: "leader" as const, label: "Lãnh đạo", n: insiders.length },
          ]}
          value={f}
          onChange={setF}
        />
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[620px] text-[0.88rem]">
            <thead>
              <tr className="border-b border-[var(--sm-line)] text-[0.78rem] text-[var(--sm-mut)]">
                <th className="w-10 py-2 text-left font-normal">#</th>
                <th className="py-2 text-left font-normal">Cổ đông</th>
                <th className="py-2 text-right font-normal">Số cổ phiếu</th>
                <th className="w-[22%] py-2 pl-4 text-right font-normal">Tỷ lệ</th>
                <th className="py-2 pl-4 text-right font-normal">Cập nhật</th>
              </tr>
            </thead>
            <tbody>
              {list.map((h, i) => (
                <tr key={h.name + i} className="border-b border-[var(--sm-line)] last:border-0">
                  <td className="py-2 text-[var(--sm-mut)]">{i + 1}</td>
                  <td className="py-2">
                    <span className="flex items-center gap-2.5">
                      <Avatar name={h.name} />
                      <span>
                        <span className="block font-semibold text-[var(--sm-egg)]">{h.name}</span>
                        {h.position && <span className="block text-[0.78rem] text-[var(--sm-mut)]">{h.position}</span>}
                      </span>
                    </span>
                  </td>
                  <td className="py-2 text-right tabular-nums">{shares(h.shares)}</td>
                  <td className="py-2 pl-4">
                    <span className="flex items-center justify-end gap-3">
                      <span className="h-1.5 w-full max-w-20 rounded-full bg-[color-mix(in_srgb,var(--sm-line)_55%,transparent)]">
                        <span className="block h-1.5 rounded-full bg-[#2563eb]" style={{ width: `${Math.min(100, ((h.pct ?? 0) / Math.max(1, largest?.pct ?? 1)) * 100)}%` }} />
                      </span>
                      <b className="w-14 text-right tabular-nums">{pct(h.pct, 2)}</b>
                    </span>
                  </td>
                  <td className="py-2 pl-4 text-right text-[var(--sm-mut)] tabular-nums">{dmy(h.date)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>

      {d.insiders.length > 0 && (
        <Panel
          icon={<ArrowLeftRight size={18} />}
          title="Giao dịch cổ đông lớn & nội bộ"
          sub={`${d.insiders.length} giao dịch gần nhất theo nguồn`}
          right={
            <Chips
              items={[
                { id: "all" as const, label: "Tất cả", n: d.insiders.length },
                { id: "buy" as const, label: "Mua", n: d.insiders.filter((t) => t.action === "buy").length },
                { id: "sell" as const, label: "Bán", n: d.insiders.filter((t) => t.action === "sell").length },
              ]}
              value={tf}
              onChange={setTf}
            />
          }
        >
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-[0.86rem]">
              <thead>
                <tr className="border-b border-[var(--sm-line)] text-[0.78rem] text-[var(--sm-mut)]">
                  <th className="py-2 text-left font-normal">Ngày</th>
                  <th className="py-2 text-left font-normal">Người giao dịch</th>
                  <th className="py-2 text-left font-normal">Loại</th>
                  <th className="py-2 text-right font-normal">Đăng ký</th>
                  <th className="py-2 text-right font-normal">Thực hiện</th>
                  <th className="py-2 text-right font-normal">Sau GD</th>
                  <th className="py-2 pl-4 text-left font-normal">Trạng thái</th>
                </tr>
              </thead>
              <tbody>
                {txShown.map((t, i) => (
                  <tr key={i} className="border-b border-[var(--sm-line)] last:border-0">
                    <td className="py-2 text-[var(--sm-mut)] tabular-nums">{dmy(t.date)}</td>
                    <td className="py-2">
                      <span className="block font-semibold text-[var(--sm-egg)]">{t.name}</span>
                      {(t.role || t.related) && <span className="block text-[0.76rem] text-[var(--sm-mut)]">{t.role ?? ""}{t.related && t.role && !t.role.includes(t.related) ? ` (${t.related})` : ""}</span>}
                    </td>
                    <td className="py-2">
                      <span className="rounded-full px-2 py-0.5 text-[0.76rem] font-semibold" style={{ color: t.action === "buy" ? UP : t.action === "sell" ? DN : undefined, background: `color-mix(in srgb, ${t.action === "buy" ? UP : t.action === "sell" ? DN : "var(--sm-line)"} 12%, transparent)` }}>
                        {t.action === "buy" ? "Mua" : t.action === "sell" ? "Bán" : "Khác"}
                      </span>
                    </td>
                    <td className="py-2 text-right tabular-nums">{shares(t.registered)}</td>
                    <td className="py-2 text-right font-semibold tabular-nums" style={{ color: (t.done ?? 0) > 0 ? UP : (t.done ?? 0) < 0 ? DN : undefined }}>
                      {t.done ? `${t.done > 0 ? "+" : "−"}${vn(Math.abs(t.done))}` : "0"}
                    </td>
                    <td className="py-2 text-right tabular-nums">
                      {shares(t.after)}
                      {t.afterPct != null && <span className="ml-1 text-[var(--sm-mut)]">({pct(t.afterPct, 2)})</span>}
                    </td>
                    <td className="py-2 pl-4 text-[0.8rem] text-[var(--sm-egg2)]">{t.status ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {txs.length > 12 && (
            <button type="button" onClick={() => setShowAll((v) => !v)} className="mt-3 text-[0.85rem] font-semibold text-[var(--chart-2)] hover:underline">
              {showAll ? "Thu gọn" : `Xem tất cả ${txs.length} giao dịch`}
            </button>
          )}
        </Panel>
      )}
    </div>
  );
}

// ---------- mục Cổ tức & tăng vốn ----------
const TAG: Record<DossierDividend["type"], [string, string]> = {
  cash: ["Tiền mặt", "#16a34a"],
  stock: ["Cổ tức cổ phiếu", "#2563eb"],
  bonus: ["Cổ phiếu thưởng", "#7c3aed"],
  issue: ["Phát hành thêm", "#ca8a04"],
};

// Biểu đồ kéo/zoom dùng chung khung với phần tài chính; mỗi biểu đồ giữ khoảng xem riêng
function DragChart({ spec, labels, initial, extra }: { spec: Spec; labels: string[]; initial: number; extra?: ReactNode }) {
  const n = labels.length;
  const [win, setWin] = useState<Win | null>(null);
  // đổi chuỗi (quý ↔ năm) thì về khung mặc định
  const key = labels.join("|");
  const [seen, setSeen] = useState(key);
  if (seen !== key) {
    setSeen(key);
    setWin(null);
  }
  const w: Win = useMemo(() => (win && win[1] < n ? win : [Math.max(0, n - initial), n - 1]), [win, n, initial]);
  return <ChartCard spec={spec} quarters={labels} win={w} setWin={setWin} extra={extra} />;
}

// vốn góp theo năm = số cuối năm (Q4); năm đang chạy lấy quý mới nhất
function capitalByYear(cap: { period: string; value: number }[]) {
  const m = new Map<string, { period: string; value: number }>();
  for (const c of cap) {
    const y = c.period.match(/(\d{4})/)?.[1];
    if (y) m.set(y, { period: y, value: c.value });
  }
  return [...m.values()];
}

function DividendTab({ d, quote }: { d: CompanyDossier; quote: Quote }) {
  const [f, setF] = useState<"all" | DossierDividend["type"]>("all");
  const px = quote.price > 0 && quote.price < 1000 ? quote.price * 1000 : quote.price;
  const par = d.parValue ?? 10000;
  const ev = d.dividends;
  const cash = ev.filter((e) => e.type === "cash");
  const stock = ev.filter((e) => e.type === "stock");
  const raises = ev.filter((e) => e.type !== "cash");
  const yearAgo = new Date(Date.now() - 365 * 86400_000).toISOString().slice(0, 10);
  const today = new Date().toISOString().slice(0, 10);
  const cash12 = cash.filter((e) => (e.exDate ?? "") >= yearAgo && (e.exDate ?? "") <= today).reduce((a, e) => a + (e.value ?? 0), 0);
  const yld = px > 0 && cash12 > 0 ? (cash12 / px) * 100 : null;
  const lastCash = cash[0];
  const lastStock = stock[0];
  const thisYear = new Date().getFullYear();
  const byYear = useMemo(() => {
    const m = new Map<number, { cash: number; stock: number; bonus: number; issue: number }>();
    for (const e of ev) {
      const y = Number(e.exDate?.slice(0, 4));
      if (!y) continue;
      const a = m.get(y) ?? { cash: 0, stock: 0, bonus: 0, issue: 0 };
      if (e.type === "cash") a.cash += e.value ?? 0;
      else a[e.type] += e.value ?? 0;
      m.set(y, a);
    }
    return m;
  }, [ev]);
  const first = byYear.size ? Math.min(...byYear.keys()) : thisYear;
  const last = byYear.size ? Math.max(thisYear, ...byYear.keys()) : thisYear;
  const years = useMemo(() => Array.from({ length: last - first + 1 }, (_, i) => first + i), [first, last]);
  let streak = 0;
  for (let y = byYear.get(thisYear)?.cash ? thisYear : thisYear - 1; byYear.get(y)?.cash; y--) streak++;

  const divSpec: Spec = useMemo(
    () => ({
      title: "Cổ tức theo năm",
      note: "Theo năm của ngày giao dịch không hưởng quyền",
      bars: [{ name: "Tiền mặt (đ/CP)", get: (i) => byYear.get(years[i])?.cash || null, color: "#16a34a" }],
      barUnit: "dps",
      barMode: "clustered",
      lines: [{ name: "Cổ phiếu + thưởng (%)", get: (i) => { const a = byYear.get(years[i]); const v = (a?.stock ?? 0) + (a?.bonus ?? 0); return v ? v / 100 : null; }, color: "#2563eb", dots: true }],
      lineUnit: "pct",
      jagged: true,
      hoverHint: " · rê chuột để xem số từng năm",
      footNote: "Cổ tức tiền mặt trên mỗi cổ phiếu tại thời điểm chi trả, chưa điều chỉnh theo các lần chia tách",
    }),
    [byYear, years]
  );
  const cap = d.capital ?? [];
  const [capMode, setCapMode] = useState<"q" | "y">("q");
  const capYear = useMemo(() => capitalByYear(cap), [cap]);
  const capShown = capMode === "y" ? capYear : cap;
  const capSpec: Spec = useMemo(
    () => ({
      title: capMode === "y" ? "Vốn điều lệ theo năm" : "Vốn điều lệ theo quý",
      note: capMode === "y" ? "Vốn góp của chủ sở hữu cuối mỗi năm (năm nay: quý mới nhất), tỷ đồng" : "Vốn góp của chủ sở hữu cuối mỗi quý, tỷ đồng",
      bars: [{ name: "Vốn góp (tỷ đồng)", get: (i) => capShown[i]?.value ?? null, color: "#1e3a5f" }],
      barMode: "clustered",
      hoverHint: capMode === "y" ? " · rê chuột để xem số từng năm" : undefined,
      footNote: "Theo bảng cân đối kế toán",
    }),
    [capShown, capMode]
  );
  const capToggle = (
    <div role="group" aria-label="Xem vốn theo" className="flex overflow-hidden rounded-md border border-[var(--sm-line)] text-[0.76rem]">
      {(
        [
          ["q", "Quý"],
          ["y", "Năm"],
        ] as const
      ).map(([k, label]) => (
        <button
          key={k}
          type="button"
          aria-pressed={capMode === k}
          onClick={() => setCapMode(k)}
          className={`px-2.5 py-1 ${capMode === k ? "bg-[var(--sm-gold2)] font-semibold text-white" : "text-[var(--sm-mut)] hover:text-[var(--sm-egg)]"}`}
        >
          {label}
        </button>
      ))}
    </div>
  );
  const capFirst = cap[0];
  const capLast = cap[cap.length - 1];

  const list = ev.filter((e) => f === "all" || e.type === f);
  const grouped = new Map<string, DossierDividend[]>();
  for (const e of list) {
    const y = e.exDate?.slice(0, 4) ?? "—";
    (grouped.get(y) ?? grouped.set(y, []).get(y)!).push(e);
  }

  const hl: { icon: ReactNode; text: ReactNode }[] = [];
  if (lastCash) hl.push({ icon: <Coins size={16} />, text: <>Lần trả tiền mặt gần nhất <B>{vn(lastCash.value ?? 0)} đ/CP</B> ({vn(((lastCash.value ?? 0) / par) * 100, 0)}% mệnh giá), GDKHQ {dmy(lastCash.exDate)}.{streak > 1 ? <> Đã trả tiền <B>{streak} năm liên tiếp</B>.</> : null}</> });
  else hl.push({ icon: <Coins size={16} />, text: <>Nguồn chưa ghi nhận lần trả cổ tức tiền mặt nào từ {first}.</> });
  if (stock.length) hl.push({ icon: <Layers size={16} />, text: <>Chia cổ tức bằng cổ phiếu <B>{new Set(stock.map((s) => s.exDate?.slice(0, 4))).size} năm</B> trong giai đoạn có dữ liệu, gần nhất tỷ lệ <B>{vn(lastStock.value ?? 0, 1)}%</B>, GDKHQ {dmy(lastStock.exDate)}.</> });
  if (raises.length) hl.push({ icon: <Layers size={16} />, text: <><B>{raises.length} lần</B> phát hành tăng số cổ phiếu từ {raises[raises.length - 1].exDate?.slice(0, 4)} (cổ tức cổ phiếu, thưởng, quyền mua, ESOP…).</> });
  if (capFirst && capLast && capLast.value !== capFirst.value)
    hl.push({ icon: <Building2 size={16} />, text: <>Vốn góp từ <B>{vn(capFirst.value)} tỷ</B> ({capFirst.period}) lên <B>{vn(capLast.value)} tỷ</B> ({capLast.period}), gấp <B>{vn(capLast.value / capFirst.value, 1)} lần</B>.</> });
  if (yld != null) hl.push({ icon: <CalendarClock size={16} />, text: <>Tiền mặt nhận trong 12 tháng là <B>{vn(cash12)} đ/CP</B>, tương đương lợi suất <B>{vn(yld, 1)}%</B> theo giá hiện tại.</> });

  if (ev.length === 0 && cap.length === 0)
    return (
      <div className={`${CARD} p-8 text-center text-[var(--sm-mut)]`}>
        Nguồn chưa có dữ liệu cổ tức và tăng vốn cho mã này.
      </div>
    );

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-[1.6rem] leading-tight text-[var(--sm-egg)]">Cổ tức & tăng vốn</h2>
        <p className="mt-1 text-[0.85rem] text-[var(--sm-mut)]">Tiền mặt theo đồng/cổ phiếu (mệnh giá {vn(par)} đ) · lợi suất theo giá hiện tại · biểu đồ kéo ngang / lăn chuột để xem thêm năm</p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Figure label="Lợi suất 12 tháng" value={yld != null ? vn(yld, 1) : "—"} unit={yld != null ? "%" : undefined} sub={yld != null ? `${vn(cash12)} đ/CP trong 12 tháng` : "Không trả tiền trong 12 tháng"} foot={<>Theo giá <b className="tabular-nums">{vn(px / 1000, 2)}</b></>} />
        <Figure
          label="Tiền mặt gần nhất"
          value={lastCash ? vn(lastCash.value ?? 0) : "—"}
          unit={lastCash ? "đ/CP" : undefined}
          sub={lastCash ? `GDKHQ ${dmy(lastCash.exDate)}${lastCash.year ? ` · năm ${lastCash.year}` : ""}` : undefined}
          foot={lastCash?.payDate ? <>Thanh toán <b className="tabular-nums">{dmy(lastCash.payDate)}</b></> : undefined}
        />
        <Figure label="Trả tiền liên tiếp" value={String(streak)} unit="năm" sub={streak ? `đến năm ${byYear.get(thisYear)?.cash ? thisYear : thisYear - 1}` : "Năm gần nhất không trả tiền"} />
        <Figure label="Vốn góp hiện tại" value={capLast ? vn(capLast.value) : d.charterCapital ? vn(d.charterCapital / 1e9) : "—"} unit="tỷ đồng" sub={capLast ? `Cuối ${capLast.period}` : "Theo hồ sơ doanh nghiệp"} foot={raises.length ? <>{raises.length} lần phát hành từ {raises[raises.length - 1].exDate?.slice(0, 4)}</> : undefined} />
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
        {years.length > 0 && ev.length > 0 ? <DragChart spec={divSpec} labels={years.map(String)} initial={12} /> : <div />}
        <Highlights title="Điểm nhấn cổ tức & tăng vốn" items={hl} />
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
        {cap.length > 0 ? <DragChart spec={capSpec} labels={capShown.map((c) => c.period)} initial={capShown.length} extra={capToggle} /> : <div />}
        <Panel icon={<Layers size={18} />} title="Lịch sử tăng vốn" sub={raises.length ? `${raises.length} lần phát hành, mới nhất trước` : "Chưa có dữ liệu phát hành"}>
          <div className="max-h-[420px] overflow-y-auto">
            <table className="w-full text-[0.85rem]">
              <thead className="sticky top-0 bg-[var(--sm-chart)]">
                <tr className="border-b border-[var(--sm-line)] text-[0.76rem] text-[var(--sm-mut)]">
                  <th className="py-2 text-left font-normal">GDKHQ</th>
                  <th className="py-2 text-left font-normal">Hình thức</th>
                  <th className="py-2 text-right font-normal">Tỷ lệ</th>
                </tr>
              </thead>
              <tbody>
                {raises.map((e, i) => (
                  <tr key={i} className="border-b border-[var(--sm-line)] last:border-0">
                    <td className="py-1.5 pr-3 text-[var(--sm-egg)] tabular-nums">{dmy(e.exDate)}</td>
                    <td className="py-1.5 text-[var(--sm-egg)]">
                      <i className="mr-1.5 inline-block size-2 rounded-full align-middle" style={{ background: TAG[e.type][1] }} />
                      {e.kind ?? TAG[e.type][0]}
                    </td>
                    <td className="py-1.5 text-right tabular-nums text-[var(--sm-egg2)]">{e.value ? `${vn(e.value, e.value < 1 ? 2 : 1)}%` : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-2 text-[0.74rem] text-[var(--sm-mut)]">Tỷ lệ = số cổ phiếu mới trên 100 cổ phiếu đang có. Phát hành không theo tỷ lệ (riêng lẻ, chuyển đổi trái phiếu, sáp nhập) để "—".</p>
        </Panel>
      </div>

      <Panel icon={<History size={18} />} title="Lịch sử chi trả & phát hành" sub={`${ev.length} sự kiện từ ${first}`}>
        <Chips
          items={[
            { id: "all" as const, label: "Tất cả", n: ev.length },
            ...(["cash", "stock", "bonus", "issue"] as const)
              .filter((t) => ev.some((e) => e.type === t))
              .map((t) => ({ id: t, label: TAG[t][0], n: ev.filter((e) => e.type === t).length })),
          ]}
          value={f}
          onChange={setF}
        />
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[640px] text-[0.88rem]">
            <thead>
              <tr className="border-b border-[var(--sm-line)] text-[0.78rem] text-[var(--sm-mut)]">
                <th className="py-2 text-left font-normal">GDKHQ</th>
                <th className="py-2 text-left font-normal">Nội dung</th>
                <th className="py-2 text-right font-normal">Thanh toán / niêm yết</th>
              </tr>
            </thead>
            <tbody>
              {[...grouped.entries()].map(([y, rows]) => (
                <FragmentRows key={y} year={y} rows={rows} par={par} />
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-3 text-[0.78rem] text-[var(--sm-mut)]">Nguồn: {d.sources.filter((x) => /Vietcap|VNDirect/.test(x)).join(", ") || "VNDirect"}. Dữ liệu sự kiện có thể chưa đủ các năm trước {first}. Chỉ là số liệu tham khảo, không phải khuyến nghị.</p>
      </Panel>
    </div>
  );
}

// ngày niêm yết bổ sung; nguồn ghi ngày rất xa (hết hạn chế chuyển nhượng ESOP) thì bỏ
function listingShown(e: DossierDividend): string | null {
  if (!e.listingDate || !e.exDate) return null;
  return Date.parse(e.listingDate) - Date.parse(e.exDate) < 400 * 86400_000 ? e.listingDate : null;
}

function FragmentRows({ year, rows, par }: { year: string; rows: DossierDividend[]; par: number }) {
  return (
    <>
      <tr className={SUBTLE}>
        <td colSpan={3} className="px-2 py-1.5 text-[0.78rem] font-semibold text-[var(--sm-egg2)]">
          {year}
        </td>
      </tr>
      {rows.map((e, i) => (
        <tr key={year + i} className="border-b border-[var(--sm-line)] last:border-0">
          <td className="py-2 pr-4 text-[var(--sm-egg)] tabular-nums">{dmy(e.exDate)}</td>
          <td className="py-2">
            <span className="mr-2 rounded-full px-2 py-0.5 text-[0.74rem] font-semibold" style={{ color: TAG[e.type][1], background: `color-mix(in srgb, ${TAG[e.type][1]} 12%, transparent)` }}>
              {TAG[e.type][0]}
            </span>
            <span className="text-[var(--sm-egg)]">{e.note}</span>
            {e.type === "cash" && e.value ? <span className="ml-2 text-[var(--sm-mut)]">≈ {vn((e.value / par) * 100, 0)}% mệnh giá</span> : null}
          </td>
          <td className="py-2 text-right text-[var(--sm-mut)] tabular-nums">{dmy(e.payDate ?? listingShown(e))}</td>
        </tr>
      ))}
    </>
  );
}

export default function CompanyDossierView({ quote }: { quote: Quote }) {
  const [sub, setSub] = useState<Sub>("ho-so");
  const q = usePolling(() => fetchCompanyDossier(quote.symbol), [quote.symbol], 6 * 3600_000);
  const d = q.data;
  return (
    <div>
      <div role="tablist" aria-label="Hồ sơ doanh nghiệp" className="mb-5 flex gap-1 border-b border-[var(--sm-line)]">
        {SUBTABS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={sub === t.id}
            onClick={() => setSub(t.id)}
            className={`-mb-px border-b-2 px-3 pb-2.5 text-[0.93rem] ${sub === t.id ? "border-[var(--sm-gold)] font-semibold text-[var(--sm-egg)]" : "border-transparent text-[var(--sm-mut)] hover:text-[var(--sm-egg)]"}`}
          >
            {t.label}
          </button>
        ))}
      </div>
      {q.error && !d ? (
        <div className={`${CARD} p-8 text-center`}>
          <p className="text-[var(--sm-egg2)]">Chưa tải được hồ sơ doanh nghiệp của {quote.symbol}.</p>
          <button type="button" className="sm-btn mt-4" onClick={q.refetch}>
            Thử lại
          </button>
        </div>
      ) : !d ? (
        <div className="space-y-4">
          <div className="h-10 w-80 animate-pulse rounded-lg bg-[var(--ab-skel)]" />
          <div className="grid gap-3 sm:grid-cols-3">
            {[0, 1, 2, 3, 4, 5].map((i) => (
              <div key={i} className="h-28 animate-pulse rounded-[18px] bg-[var(--ab-skel)]" />
            ))}
          </div>
        </div>
      ) : (
        <>
          {sub === "ho-so" && <ProfileTab d={d} quote={quote} />}
          {sub === "co-dong" && <HoldersTab d={d} quote={quote} />}
          {sub === "co-tuc" && <DividendTab d={d} quote={quote} />}
          <p className="mt-4 text-[0.75rem] text-[var(--sm-mut)]">Nguồn: {d.sources.join(", ") || "—"}. Chỉ là thông tin doanh nghiệp, không phải khuyến nghị mua bán.</p>
        </>
      )}
    </div>
  );
}
