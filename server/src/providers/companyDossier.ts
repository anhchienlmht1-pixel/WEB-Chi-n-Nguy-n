import { fetchWithTimeout } from "./http.js";
import { fetchVciReport } from "./vciFinancials.js";

// Hồ sơ doanh nghiệp đầy đủ cho tab "Hồ sơ" của trang mã (3 mục: Hồ sơ, Cổ đông, Cổ tức).
// Gộp 4 nguồn công khai, mỗi phần lỗi riêng thì để trống phần đó:
//  - KBS stockinfo/profile: vốn điều lệ, nhân sự, niêm yết, liên hệ, mã số thuế, lịch sử,
//    lĩnh vực kinh doanh, ban lãnh đạo, công ty con/liên kết, cơ cấu sở hữu theo nhóm.
//  - Vietcap (VCI) iq-insight: tên, ngành, % nước ngoài/nhà nước/free float, danh sách cổ đông
//    (kèm chức vụ nếu là người nội bộ), giao dịch cổ đông lớn & nội bộ.
//  - VNDirect finfo: sự kiện cổ tức tiền mặt / cổ phiếu (lịch sử VNDirect lưu được).
// Không phải API có cấp phép; các nguồn có thể đổi hoặc chặn bất cứ lúc nào.

const KBS = "https://kbbuddywts.kbsec.com.vn/iis-server/investment/stockinfo";
const VCI = "https://iq.vietcap.com.vn/api/iq-insight-service/v1/company";
const VND = "https://api-finfo.vndirect.com.vn/v4";
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36";

const num = (v: unknown): number | null => {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN;
  return Number.isFinite(n) ? n : null;
};
const str = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);
const html = (v: unknown): string | null => {
  const s = str(v);
  if (!s) return null;
  // giữ xuống dòng giữa các đoạn/gạch đầu dòng để hiển thị thành danh sách
  const t = s
    .replace(/<\s*br\s*\/?>/gi, "\n")
    .replace(/<\/(p|li|div)>/gi, "\n")
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/[ \t]+/g, " ")
    .split("\n")
    .map((x) => x.trim())
    .filter(Boolean)
    .join("\n");
  return t || null;
};
const isoDay = (v: unknown): string | null => {
  const s = str(v);
  if (!s) return null;
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  const d = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  return d ? `${d[3]}-${d[2].padStart(2, "0")}-${d[1].padStart(2, "0")}` : null;
};

async function getJson(url: string, headers: Record<string, string>, ms = 9000): Promise<any> {
  const r = await fetchWithTimeout(url, { headers: { Accept: "application/json, text/plain, */*", "User-Agent": UA, ...headers } }, ms);
  if (!r.ok) throw Object.assign(new Error(`${new URL(url).host} ${r.status}`), { status: 502 });
  return r.json();
}
const kbs = (p: string) => getJson(`${KBS}${p}`, { Referer: "https://kbbuddywts.kbsec.com.vn/", Origin: "https://kbbuddywts.kbsec.com.vn" });
const vci = (p: string) => getJson(`${VCI}${p}`, { Referer: "https://trading.vietcap.com.vn/", Origin: "https://trading.vietcap.com.vn" }).then((j) => j?.data ?? null);
const vnd = (p: string) => getJson(`${VND}${p}`, { Referer: "https://www.vndirect.com.vn/", Origin: "https://www.vndirect.com.vn" }).then((j) => j?.data ?? []);

export interface DossierLeader {
  name: string;
  position: string;
  group: "board" | "exec" | "supervisory" | "other";
  shares: number | null;
  pct: number | null;
}
export interface DossierHolder {
  name: string;
  type: "org" | "person";
  position: string | null;
  shares: number | null;
  pct: number | null;
  date: string | null;
}
export interface DossierInsider {
  date: string | null; // ngày kết thúc / ngày công bố
  name: string;
  role: string | null;
  related: string | null;
  action: "buy" | "sell" | "other";
  registered: number | null;
  done: number | null;
  after: number | null;
  afterPct: number | null;
  status: string | null;
}
export interface DossierDividend {
  /** cash: tiền mặt; stock: cổ tức bằng cổ phiếu; bonus: cổ phiếu thưởng; issue: phát hành khác (quyền mua, ESOP, riêng lẻ…) */
  type: "cash" | "stock" | "bonus" | "issue";
  /** hình thức cụ thể theo nguồn, VD "Quyền mua CP cho cổ đông hiện hữu", "Phát hành cho CBCNV" */
  kind?: string | null;
  listingDate?: string | null;
  exDate: string | null;
  recordDate: string | null;
  payDate: string | null;
  year: number | null;
  /** tiền mặt: đồng/CP; cổ phiếu, phát hành: % (tỷ lệ 100:x → x) */
  value: number | null;
  price: number | null;
  note: string;
}
export interface CompanyDossier {
  symbol: string;
  name: string | null;
  shortName: string | null;
  enName: string | null;
  sector: string | null;
  companyType: string | null;
  taxCode: string | null;
  founded: string | null;
  charterCapital: number | null; // đồng
  outstandingShares: number | null;
  listedShares: number | null;
  employees: number | null;
  parValue: number | null;
  exchange: string | null;
  listingDate: string | null;
  listingPrice: number | null;
  address: string | null;
  phone: string | null;
  fax: string | null;
  email: string | null;
  website: string | null;
  business: string | null;
  history: string | null;
  disclosure: { name: string; position: string | null } | null;
  leaders: DossierLeader[];
  subsidiaries: { name: string; capital: number | null; pct: number | null }[];
  ownershipGroups: { name: string; pct: number | null; shares: number | null; date: string | null }[];
  labor: { name: string; count: number | null; pct: number | null }[];
  foreignPct: number | null;
  foreignMaxPct: number | null;
  statePct: number | null;
  freeFloatPct: number | null;
  holders: DossierHolder[];
  insiders: DossierInsider[];
  dividends: DossierDividend[];
  /** vốn góp của chủ sở hữu cuối mỗi quý (tỷ đồng), từ bảng cân đối kế toán */
  capital: { period: string; value: number }[];
  sources: string[];
}

const clean = (n: string) => n.replace(/^(Ông|Bà|Mr\.?|Ms\.?|Mrs\.?)\s+/i, "").replace(/\s+/g, " ").trim();
export const nameKey = (n: string) => clean(n).normalize("NFC").toLowerCase();

function leaderGroup(pos: string): DossierLeader["group"] {
  const p = pos.toLowerCase();
  if (/ki[eể]m so[aá]t|bks|ki[eể]m to[aá]n n[oộ]i b[oộ]|ubkt/.test(p)) return "supervisory";
  if (/h[đd]qt|h[oộ]i [đd][oồ]ng qu[aả]n tr[iị]|chairman|member of bod/.test(p)) return "board";
  if (/gi[aá]m [đd][oố]c|t[gổ][đd]|g[đd]|k[eế] to[aá]n tr[uư][oở]ng|ktt|ceo|cfo|director|accountant/.test(p)) return "exec";
  return "other";
}
// "CTHĐQT (Chairman of BOD)" → "CTHĐQT"; viết tắt quen thuộc → chữ đầy đủ
const ABBR: [RegExp, string][] = [
  [/^CTH[ĐD]QT$/i, "Chủ tịch HĐQT"],
  [/^PCTH[ĐD]QT$/i, "Phó Chủ tịch HĐQT"],
  [/^TVH[ĐD]QT$/i, "Thành viên HĐQT"],
  [/^TG[ĐD]$/i, "Tổng giám đốc"],
  [/^PTG[ĐD]$/i, "Phó tổng giám đốc"],
  [/^KTT$/i, "Kế toán trưởng"],
  [/^Trưởng BKS$/i, "Trưởng ban kiểm soát"],
];
function posVi(po: string | null, pn: string | null): string {
  let p = (po ?? pn ?? "").replace(/\s*\(.*\)\s*$/, "").trim();
  for (const [re, full] of ABBR) if (re.test(p)) p = full;
  return p.replace(/^GĐ(?=\s|$)/, "Giám đốc").replace(/\bBKS\b/, "ban kiểm soát");
}

export async function getCompanyDossier(symbol: string): Promise<CompanyDossier> {
  const S = symbol.toUpperCase();
  const [k, det, sh, ins, ev] = await Promise.all([
    kbs(`/profile/${encodeURIComponent(S)}?l=1`).catch(() => null),
    vci(`/details?ticker=${encodeURIComponent(S)}`).catch(() => null),
    vci(`/${encodeURIComponent(S)}/shareholder`).catch(() => null),
    vci(`/${encodeURIComponent(S)}/insider-transaction?page=0&size=100`).catch(() => null),
    vnd(`/events?q=code:${encodeURIComponent(S)}~locale:VN~type:DIVIDEND,STOCKDIV,KINDDIV,RIGHT,ISSUE&sort=effectiveDate&size=100`).catch(() => []),
  ]);
  // Vietcap: lịch sử cổ tức & phát hành từ ~2007 (VNDirect chỉ lưu từ 2022); vốn góp theo quý từ 2018
  const toDate = `${new Date().getFullYear() + 1}1231`;
  const [vev, bs] = await Promise.all([
    getJson(`https://iq.vietcap.com.vn/api/iq-insight-service/v1/events?ticker=${encodeURIComponent(S)}&fromDate=20000101&toDate=${toDate}&eventCode=DIV,ISS&page=0&size=500`, {
      Referer: "https://trading.vietcap.com.vn/",
      Origin: "https://trading.vietcap.com.vn",
    })
      .then((j) => (Array.isArray(j?.data?.content) ? j.data.content : []))
      .catch(() => []),
    fetchVciReport(S, "CDKT", "quarter").catch(() => null),
  ]);
  if (!k && !det) throw Object.assign(new Error(`Không có hồ sơ doanh nghiệp cho mã ${S}`), { status: 404 });
  const sources: string[] = [];
  if (k) sources.push("KBS");
  if (det || sh || ins) sources.push("Vietcap");
  if (vev.length || bs) sources.push("Vietcap (sự kiện, vốn góp)");
  else if (Array.isArray(ev) && ev.length) sources.push("VNDirect");

  // cổ đông (VCI): tỷ lệ dạng 0,084 → 8,4%
  const holdersRaw: any[] = Array.isArray(sh) ? sh : [];
  const holders: DossierHolder[] = holdersRaw
    .map((x) => ({
      name: clean(str(x.ownerName) ?? ""),
      type: (String(x.ownerType).toUpperCase() === "CORPORATE" || String(x.ownerType).toUpperCase() === "ORGANIZATION" ? "org" : "person") as DossierHolder["type"],
      position: str(x.positionName),
      shares: num(x.quantity),
      pct: num(x.percentage) != null ? num(x.percentage)! * 100 : null,
      date: isoDay(x.updateDate),
    }))
    .filter((x) => x.name)
    .sort((a, b) => (b.pct ?? 0) - (a.pct ?? 0));
  const byName = new Map(holders.map((h) => [nameKey(h.name), h]));

  // ban lãnh đạo: danh sách KBS; người có trong danh sách cổ đông VCI thì lấy chức vụ và sở hữu mới hơn từ VCI.
  // Người VCI ghi có chức vụ mà KBS không có thì thêm vào.
  const leaders: DossierLeader[] = [];
  const seen = new Set<string>();
  // VCI có ghi chức vụ cho người nội bộ: người KBS còn ghi là lãnh đạo mà VCI liệt kê như cổ đông
  // không chức vụ thì coi là đã thôi giữ chức (KBS chậm cập nhật), bỏ khỏi ban lãnh đạo.
  const vciTracksRoles = holders.some((h) => h.position);
  for (const l of Array.isArray(k?.Leaders) ? k.Leaders : []) {
    const name = clean(str(l.NM) ?? "");
    if (!name) continue;
    const key = nameKey(name);
    const h = byName.get(key);
    if (h && !h.position && vciTracksRoles) continue;
    const position = (h?.position ?? posVi(str(l.PO), str(l.PN))) || "Lãnh đạo";
    leaders.push({ name, position, group: leaderGroup(position), shares: h?.shares ?? null, pct: h?.pct ?? null });
    seen.add(key);
  }
  for (const h of holders)
    if (h.position && !seen.has(nameKey(h.name))) {
      leaders.push({ name: h.name, position: h.position, group: leaderGroup(h.position), shares: h.shares, pct: h.pct });
      seen.add(nameKey(h.name));
    }
  // Chủ tịch HĐQT theo VCI khác KBS (KBS chậm cập nhật): bỏ chức Chủ tịch ở người cũ
  const chairs = leaders.filter((l) => /^chủ tịch h/i.test(l.position));
  if (chairs.length > 1) {
    const vciChair = chairs.find((c) => byName.get(nameKey(c.name))?.position?.match(/^chủ tịch/i));
    if (vciChair) for (const c of chairs) if (c !== vciChair) c.position = "Thành viên HĐQT";
  }

  const insiders: DossierInsider[] = (Array.isArray(ins) ? ins : Array.isArray(ins?.content) ? ins.content : [])
    .map((x: any) => {
      const act = String(x.actionTypeVi ?? "").toLowerCase();
      // tổ chức thường không có tên người giao dịch: đoán theo tỷ lệ sở hữu sau giao dịch khớp với danh sách cổ đông
      let name = clean(str(x.traderNameVi) ?? "");
      const afterPct = num(x.ownershipAfterTrade) != null ? num(x.ownershipAfterTrade)! * 100 : null;
      if (!name && afterPct != null) name = holders.find((h) => h.type === "org" && h.pct != null && Math.abs(h.pct - afterPct) < 0.02)?.name ?? "";
      return {
        date: isoDay(x.endDate) ?? isoDay(x.publicDate),
        name: name || "Tổ chức (nguồn không ghi tên)",
        role: str(x.roleNameVi),
        related: str(x.relativeNameVi) && clean(str(x.relativeNameVi)!) !== name ? clean(str(x.relativeNameVi)!) : null,
        action: (act.includes("mua") ? "buy" : act.includes("bán") ? "sell" : "other") as DossierInsider["action"],
        registered: num(x.shareRegister),
        done: num(x.shareAcquire),
        after: num(x.shareAfterTrade),
        afterPct,
        status: str(x.tradeStatusVi),
      };
    })
    .sort((a: DossierInsider, b: DossierInsider) => (b.date ?? "").localeCompare(a.date ?? ""));

  const vciDividends: DossierDividend[] = (vev as any[])
    .map((x: any): DossierDividend => {
      const code = String(x.eventCode).toUpperCase();
      const title = str(x.eventTitleVi) ?? "";
      const kindRaw = title.replace(/^Phát hành cổ phiếu\s*-\s*/i, "").replace(/\s*tỉ lệ.*$/i, "").trim();
      const ratio = num(x.exerciseRatio);
      const type: DossierDividend["type"] =
        code === "DIV" ? "cash" : /cổ tức bằng cổ phiếu/i.test(kindRaw) ? "stock" : /cổ phiếu thưởng/i.test(kindRaw) ? "bonus" : "issue";
      const value = type === "cash" ? num(x.valuePerShare) : ratio != null && ratio > 0 ? ratio * 100 : null;
      const yr = title.match(/(?:năm|đợt \d+)\s+(\d{4})/i) ?? title.match(/\b(20\d{2}|19\d{2})\b/);
      return {
        type,
        kind: code === "DIV" ? null : kindRaw || null,
        exDate: isoDay(x.exrightDate) ?? isoDay(x.recordDate),
        recordDate: isoDay(x.recordDate),
        payDate: type === "cash" ? isoDay(x.payoutDate) : null,
        listingDate: type === "cash" ? null : isoDay(x.listingDate),
        year: type === "cash" && yr ? Number(yr[1]) : null,
        value,
        price: null,
        note: title.replace(/^Trả cổ tức bằng tiền mặt\s*-\s*/i, "").replace(/^Phát hành cổ phiếu\s*-\s*/i, "") || title,
      };
    })
    .filter((d) => d.exDate)
    .sort((a, b) => (b.exDate ?? "").localeCompare(a.exDate ?? ""));

  const vndDividends: DossierDividend[] = (Array.isArray(ev) ? ev : [])
    .filter((x: any) => !/^sched/i.test(String(x.type)))
    .map((x: any) => {
      const t = String(x.type).toUpperCase();
      const type: DossierDividend["type"] = t === "DIVIDEND" || t === "KINDDIV" ? "cash" : t === "STOCKDIV" ? "stock" : "issue";
      const note = str(x.note) ?? str(x.typeDesc) ?? "";
      let value = type === "cash" ? num(x.dividend) : num(x.ratio);
      if (type !== "cash") {
        const m = note.match(/(\d+)\s*:\s*(\d+(?:[.,]\d+)?)/);
        if (m) value = (Number(m[2].replace(",", ".")) / Number(m[1])) * 100;
      }
      return { type, exDate: isoDay(x.effectiveDate), recordDate: isoDay(x.expiredDate) && type !== "cash" ? isoDay(x.expiredDate) : null, payDate: isoDay(x.actualDate), year: num(x.divYear), value, price: num(x.price), note };
    })
    .filter((d: DossierDividend) => d.exDate)
    .sort((a: DossierDividend, b: DossierDividend) => (b.exDate ?? "").localeCompare(a.exDate ?? ""));
  const dividends = vciDividends.length ? vciDividends : vndDividends;

  // vốn góp của chủ sở hữu (dòng "Vốn góp" / Paid-in capital) theo quý
  const capItem = bs?.items.find((it) => /^(vốn góp|vốn điều lệ)/i.test(it.name ?? "") || /^(paid-in capital|charter capital)$/i.test(it.nameEn ?? ""));
  const capital = capItem && bs ? bs.periods.map((p, i) => ({ period: p, value: capItem.values[i] })).filter((x): x is { period: string; value: number } => x.value != null && x.value > 0) : [];

  const hs = html(k?.HS);
  const founded = isoDay(k?.FD) ?? (hs?.match(/(\d{1,2}\/\d{1,2}\/\d{4})/) ? isoDay(hs.match(/(\d{1,2}\/\d{1,2}\/\d{4})/)![1]) : null);
  const pct = (v: unknown) => (num(v) != null ? num(v)! * 100 : null);

  return {
    symbol: S,
    name: str(det?.viOrganName),
    shortName: str(det?.viOrganShortName),
    enName: str(det?.enOrganName),
    sector: str(det?.sectorVn),
    companyType: str(k?.TY),
    taxCode: str(k?.TC) ?? str(k?.BP),
    founded,
    charterCapital: num(k?.KLCPNY) ?? (num(k?.CC) != null ? num(k?.CC)! * 1e9 : null),
    outstandingShares: num(k?.KLCPLH) ?? num(det?.issueShare),
    listedShares: num(det?.issueShare),
    // KBS ghi HM đôi khi chỉ là một nhóm trình độ; tổng cơ cấu lao động đáng tin hơn khi lớn hơn
    employees: Math.max(num(k?.HM) ?? 0, (Array.isArray(k?.LaborStructure) ? k.LaborStructure : []).reduce((a: number, x: any) => a + (num(x.Value) ?? 0), 0)) || null,
    parValue: num(k?.FV),
    exchange: str(k?.EX),
    listingDate: isoDay(det?.listingDate) ?? isoDay(k?.LD),
    listingPrice: num(k?.LP) ?? num(det?.firstPrice),
    address: str(k?.ADD),
    phone: str(k?.PHONE),
    fax: str(k?.FAX),
    email: str(k?.EMAIL),
    website: str(k?.URL),
    business: html(k?.SM),
    history: hs,
    disclosure: str(k?.IS) ? { name: clean(str(k.IS)!), position: str(k?.ISP) } : null,
    leaders,
    subsidiaries: (Array.isArray(k?.Subsidiaries) ? k.Subsidiaries : [])
      .map((x: any) => ({ name: str(x.NM) ?? "", capital: num(x.CC), pct: num(x.OR) }))
      .filter((x: { name: string }) => x.name)
      .sort((a: { pct: number | null }, b: { pct: number | null }) => (b.pct ?? 0) - (a.pct ?? 0)),
    ownershipGroups: (Array.isArray(k?.Ownership) ? k.Ownership : []).map((x: any) => ({ name: str(x.NM) ?? "", pct: num(x.OR), shares: num(x.SH), date: isoDay(x.D) })),
    labor: (Array.isArray(k?.LaborStructure) ? k.LaborStructure : []).map((x: any) => ({ name: str(x.Name) ?? "", count: num(x.Value), pct: num(x.Rate) })),
    foreignPct: pct(det?.foreignerPercentage),
    foreignMaxPct: pct(det?.maximumForeignPercentage),
    statePct: pct(det?.statePercentage),
    freeFloatPct: pct(det?.freeFloatPercentage),
    holders,
    insiders,
    dividends,
    capital,
    sources,
  };
}
