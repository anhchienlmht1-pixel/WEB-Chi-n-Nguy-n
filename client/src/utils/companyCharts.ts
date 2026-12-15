import type { FinancialReport } from "../types";
import type { Spec } from "../components/BankDetailSection";

// Bộ biểu đồ tài chính cho doanh nghiệp thường (không phải ngân hàng / chứng khoán / BĐS):
// dựng từ báo cáo KQKD, CDKT, LCTT, CSTC theo quý hoặc năm. Số tiền: tỷ đồng.
// Mã chỉ tiêu theo Vietcap (isa…, bsa…, cfa…), kèm tên để dò khi nguồn khác.

export type Mode = "q" | "y";
type Arr = (number | null)[];

export interface Reports {
  kqkd: FinancialReport;
  cdkt?: FinancialReport | null;
  lctt?: FinancialReport | null;
  cstc?: FinancialReport | null;
  /** thuyết minh BCTC cùng kỳ (quý/năm) */
  tm?: FinancialReport | null;
  /** thuyết minh theo năm: chi phí sản xuất theo yếu tố chỉ công bố cả năm */
  tmYear?: FinancialReport | null;
}

export interface OwnChart {
  spec: Spec;
  labels: string[];
}

const norm = (s: string) => s.toLowerCase().normalize("NFC");

// lấy chuỗi theo mã hoặc theo tên, căn theo danh sách kỳ
function pick(rep: FinancialReport | null | undefined, periods: string[], ids: string[], names: RegExp[] = []): Arr {
  if (!rep) return periods.map(() => null);
  const it =
    rep.items.find((x) => ids.includes(x.id)) ??
    names.map((re) => rep.items.find((x) => re.test(norm(x.name)) || re.test(norm(x.nameEn ?? "")))).find(Boolean);
  if (!it) return periods.map(() => null);
  const at = new Map(rep.periods.map((p, i) => [p, it.values[i]]));
  return periods.map((p) => {
    const v = at.get(p);
    return v == null || !Number.isFinite(v) ? null : v;
  });
}

const add = (...xs: Arr[]): Arr => xs[0].map((_, i) => (xs.every((x) => x[i] == null) ? null : xs.reduce((a, x) => a + (x[i] ?? 0), 0)));
const neg = (x: Arr): Arr => x.map((v) => (v == null ? null : -v));
const abs = (x: Arr): Arr => x.map((v) => (v == null ? null : Math.abs(v)));
const div = (a: Arr, b: Arr): Arr => a.map((v, i) => (v == null || b[i] == null || !b[i] ? null : v / (b[i] as number)));
const nz = (x: Arr): Arr => x.map((v) => (v === 0 ? null : v));
const anyVal = (x: Arr) => x.some((v) => v != null && v !== 0);
// tổng 4 quý gần nhất (theo năm: chính số năm)
const ttm = (x: Arr, mode: Mode): Arr =>
  mode === "y" ? x : x.map((_, i) => (i < 3 || [0, 1, 2, 3].some((k) => x[i - k] == null) ? null : [0, 1, 2, 3].reduce((a, k) => a + (x[i - k] as number), 0)));
// bình quân đầu – cuối kỳ (4 quý trước hoặc năm trước)
const avgLag = (x: Arr, mode: Mode): Arr => {
  const lag = mode === "q" ? 4 : 1;
  return x.map((v, i) => (v == null ? null : x[i - lag] == null ? v : (v + (x[i - lag] as number)) / 2));
};
const yoy = (x: Arr, mode: Mode): Arr => {
  const lag = mode === "q" ? 4 : 1;
  return x.map((v, i) => (v == null || x[i - lag] == null || (x[i - lag] as number) <= 0 ? null : v / (x[i - lag] as number) - 1));
};

export interface Section {
  title: string;
  specs: Spec[];
}

export interface Structure {
  period: string;
  assets: { name: string; v: number | null; level: 0 | 1 }[];
  totalAssets: number | null;
  sources: { name: string; v: number | null; level: 0 | 1; ratio?: boolean }[];
  totalLiab: number | null;
}

export function buildCompanyCharts(
  r: Reports,
  mode: Mode
): { periods: string[]; sections: Section[]; structure: Structure | null; costByElement: OwnChart | null } | null {
  const periods = r.kqkd.periods;
  if (!periods.length) return null;
  const K = (ids: string[], names: RegExp[] = []) => pick(r.kqkd, periods, ids, names);
  const B = (ids: string[], names: RegExp[] = []) => pick(r.cdkt, periods, ids, names);
  const C = (ids: string[], names: RegExp[] = []) => pick(r.lctt, periods, ids, names);
  const R = (names: RegExp[]) => pick(r.cstc, periods, [], names);
  const T = (ids: string[]) => pick(r.tm, periods, ids);

  // ---- KQKD ----
  const rev = K(["isa3"], [/^doanh thu thuần/]);
  if (!anyVal(rev)) return null; // không có doanh thu thuần (ngân hàng, bảo hiểm…) thì dùng khung cũ
  const cogs = K(["isa4"], [/^giá vốn/]);
  const gp = K(["isa5"], [/^lợi nhuận gộp/]);
  const finInc = K(["isa6"], [/^doanh thu hoạt động tài chính/]);
  const finExp = K(["isa7"], [/^chi phí tài chính/]);
  const intExp = K(["isa8"], [/^chi phí lãi vay/]);
  const sell = K(["isa9"], [/^chi phí bán hàng/]);
  const ga = K(["isa10"], [/^chi phí quản lý/]);
  const otherNet = K(["isa14"], [/thu nhập khác, ròng/]);
  const assoc = add(K(["isa15"]), K(["isa102"]));
  const pbt = K(["isa16"], [/trước thuế/]);
  const np = K(["isa22"], [/cổ đông (của )?công ty mẹ/]);
  const npAll = K(["isa20"], [/thuần sau thuế|lợi nhuận sau thuế/]);
  const npParent = np.map((v, i) => v ?? npAll[i]);

  // ---- LCTT ----
  const dep = C(["cfa2"], [/^khấu hao/]);
  const cfo = C(["cfa18"], [/từ các hoạt động sản xuất kinh doanh|từ hoạt động kinh doanh/]);
  const capex = C(["cfa19"], [/mua sắm, xây dựng tscđ/]);
  const cfi = C(["cfa26"], [/từ hoạt động đầu tư/]);
  const cff = C(["cfa34"], [/từ hoạt động tài chính/]);
  const intPaid = C(["cfa14"], [/lãi vay đã trả/]);

  // ---- CDKT ----
  const cash = B(["bsa2"], [/^tiền và tương đương tiền/]);
  const stInv = B(["bsa5"], [/^đầu tư ngắn hạn/]);
  const recv = B(["bsa8"], [/^các khoản phải thu/]);
  const custRecv = B(["bsa9"], [/^phải thu khách hàng/]);
  const inv = B(["bsa15"], [/^hàng tồn kho, ròng/]);
  const curOther = B(["bsa18"], [/^tài sản lưu động khác/]);
  const curAssets = B(["bsa1"], [/^tài sản ngắn hạn/]);
  const ltRecv = B(["bsa24"], [/^phải thu dài hạn$/]);
  const fixed = B(["bsa29"], [/^tài sản cố định$/]);
  const tangible = B(["bsa30"], [/gtcl tscđ hữu hình/]);
  const intangible = B(["bsa36"], [/gtcl tài sản cố định vô hình/]);
  const leased = B(["bsa33"], [/gtcl tài sản thuê tài chính/]);
  const invProp = B(["bsa40"], [/giá trị ròng tài sản đầu tư/]);
  const ltWip = B(["bsa163"], [/^tài sản dở dang dài hạn/]);
  const ltInv = B(["bsa43"], [/^đầu tư dài hạn$/]);
  const ltOther = B(["bsa49"], [/^tài sản dài hạn khác/]);
  const ltAssets = B(["bsa23"], [/^tài sản dài hạn$/]);
  const totalAssets = B(["bsa53"], [/^tổng cộng tài sản/]);
  const liab = B(["bsa54"], [/^nợ phải trả$/]);
  const stLiab = B(["bsa55"], [/^nợ ngắn hạn$/]);
  const stDebt = B(["bsa56"], [/^vay ngắn hạn/]);
  const payables = B(["bsa57"], [/^phải trả người bán/]);
  const custAdvSt = B(["bsa58"], [/^người mua trả tiền trước$/]);
  const ltLiab = B(["bsa67"], [/^nợ dài hạn$/]);
  const ltDebt = B(["bsa71"], [/^vay dài hạn/]);
  const custAdvLt = B(["bsa170"], [/người mua trả tiền trước dài hạn/]);
  const equity = B(["bsa78"], [/^vốn chủ sở hữu$/]);
  const paidIn = B(["bsa80"], [/^vốn góp/]);

  // ---- chỉ số ----
  const gm = div(gp, rev);
  const nm = div(npParent, rev);
  const npTtm = ttm(npParent, mode);
  // EPS 4 quý = LNST CĐ mẹ 4 quý / số cổ phiếu (vốn góp / mệnh giá 10.000đ)
  const eps = div(
    npTtm.map((v) => (v == null ? null : v * 1e4)),
    paidIn
  );
  const ebit = add(pbt, abs(intExp));
  const ebitda = add(ebit, abs(dep));
  const debt = add(stDebt, ltDebt);
  const netDebt = add(debt, neg(add(cash, stInv)));
  const finNet = add(finInc, finExp);
  const sga = add(sell, ga);
  const roe = R([/^roe/]);
  const roa = R([/^roa/]);
  const roeK = Math.max(0, ...roe.filter((v): v is number => v != null).map(Math.abs)) > 1.5 ? 100 : 1;
  const roaK = Math.max(0, ...roa.filter((v): v is number => v != null).map(Math.abs)) > 1.5 ? 100 : 1;
  const custAdv = add(custAdvSt, custAdvLt);

  const G = mode; // QoQ/YoY trong ô rê chuột
  const common = { yearAxis: mode === "q", growth: G, hoverHint: mode === "y" ? " · rê chuột để xem số từng năm" : undefined } as const;
  const S = (spec: Spec): Spec => ({ height: 250, ...common, ...spec });

  const kqkd: Spec[] = [
    S({
      title: "Doanh thu, lợi nhuận gộp & biên LN gộp",
      note: "Cột: tỷ đồng · đường: biên LN gộp (trục phải)",
      barMode: "clustered",
      bars: [
        { name: "Doanh thu thuần", get: (i) => rev[i] },
        { name: "Lợi nhuận gộp", get: (i) => gp[i] },
      ],
      lines: [{ name: "Biên LN gộp", get: (i) => gm[i] }],
    }),
    S({
      title: "Doanh thu, LNST công ty mẹ & biên LN ròng",
      note: "Cột: tỷ đồng · đường: LNST / doanh thu (trục phải)",
      barMode: "clustered",
      bars: [
        { name: "Doanh thu thuần", get: (i) => rev[i] },
        { name: "LNST công ty mẹ", get: (i) => npParent[i] },
      ],
      lines: [{ name: "Biên LN ròng", get: (i) => nm[i] }],
    }),
    S({
      title: mode === "q" ? "LNST công ty mẹ & EPS 4 quý" : "LNST công ty mẹ & EPS",
      note: mode === "q" ? "Cột: LNST từng quý và cộng 4 quý · đường: EPS 4 quý (đồng/CP, trục phải)" : "Cột: LNST năm · đường: EPS (đồng/CP, trục phải)",
      barMode: "clustered",
      bars:
        mode === "q"
          ? [
              { name: "LNST công ty mẹ (quý)", get: (i) => npParent[i] },
              { name: "LNST công ty mẹ 4 quý", get: (i) => npTtm[i] },
            ]
          : [{ name: "LNST công ty mẹ", get: (i) => npParent[i] }],
      lines: [{ name: mode === "q" ? "EPS 4 quý" : "EPS", get: (i) => eps[i] }],
      lineUnit: "dps",
    }),
    S({
      title: "EBITDA & biên EBITDA",
      note: "EBITDA = LN trước thuế + chi phí lãi vay + khấu hao · đường: EBITDA / doanh thu",
      barMode: "clustered",
      bars: [
        { name: "EBITDA", get: (i) => ebitda[i] },
        { name: "Khấu hao", get: (i) => abs(dep)[i] },
      ],
      lines: [{ name: "Biên EBITDA", get: (i) => div(ebitda, rev)[i] }],
    }),
    S({
      title: "Cấu trúc lợi nhuận trước thuế",
      note: "Cột âm = khoản làm giảm lợi nhuận · tổng = LN trước thuế",
      bars: [
        { name: "Lợi nhuận gộp", get: (i) => gp[i] },
        { name: "LN tài chính", get: (i) => finNet[i] },
        { name: "LN công ty liên kết", get: (i) => nz(assoc)[i] },
        { name: "CP bán hàng & quản lý", get: (i) => sga[i], color: "#e11d48" },
        { name: "LN khác", get: (i) => nz(otherNet)[i] },
      ],
      growth: undefined,
    }),
    S({
      title: "Cấu trúc chi phí",
      note: "Tỷ đồng · chi phí tài chính, bán hàng, quản lý",
      bars: [
        { name: "Chi phí tài chính", get: (i) => abs(finExp)[i] },
        { name: "Chi phí bán hàng", get: (i) => abs(sell)[i] },
        { name: "Chi phí quản lý DN", get: (i) => abs(ga)[i] },
      ],
    }),
  ];

  const hieuQua: Spec[] = [
    S({
      title: "Doanh thu, chi phí & lợi nhuận tài chính",
      note: "Cột xanh: doanh thu tài chính · cột đỏ: chi phí tài chính · đường: LN tài chính",
      barMode: "clustered",
      bars: [
        { name: "Doanh thu tài chính", get: (i) => finInc[i] },
        { name: "Chi phí tài chính", get: (i) => finExp[i], color: "#e11d48" },
      ],
      lines: [{ name: "LN tài chính", get: (i) => finNet[i] }],
      lineSameAxis: true,
      lineUnit: "amt",
    }),
    S({
      title: "Tỷ suất chi phí trên doanh thu",
      note: "Chi phí bán hàng, quản lý, lãi vay / doanh thu thuần",
      lines: [
        { name: "CP bán hàng / DT", get: (i) => div(abs(sell), rev)[i] },
        { name: "CP quản lý / DT", get: (i) => div(abs(ga), rev)[i] },
        { name: "CP lãi vay / DT", get: (i) => div(abs(intExp), rev)[i] },
      ],
      growth: undefined,
    }),
    ...(anyVal(roe)
      ? [
          S({
            title: "Hiệu quả sử dụng vốn: ROE & ROA",
            note: mode === "q" ? "Tính trên 4 quý gần nhất (TTM)" : "Theo năm",
            lines: [
              { name: "ROE", get: (i) => (roe[i] == null ? null : (roe[i] as number) / roeK) },
              { name: "ROA", get: (i) => (roa[i] == null ? null : (roa[i] as number) / roaK) },
            ],
            growth: undefined,
          }),
        ]
      : []),
    S({
      title: "Nợ phải trả / VCSH (D/E)",
      note: "Cột: nợ phải trả, VCSH (tỷ đồng) · đường: nợ / VCSH (lần, trục phải)",
      barMode: "clustered",
      bars: [
        { name: "Nợ phải trả", get: (i) => liab[i] },
        { name: "Vốn chủ sở hữu", get: (i) => equity[i] },
      ],
      lines: [{ name: "Nợ / VCSH", get: (i) => div(liab, equity)[i] }],
      lineUnit: "x",
    }),
    S({
      title: "Cơ cấu vay",
      note: "Cột chồng: vay ngắn hạn, dài hạn · đường: vay / tổng tài sản (trục phải)",
      bars: [
        { name: "Vay ngắn hạn", get: (i) => stDebt[i] },
        { name: "Vay dài hạn", get: (i) => ltDebt[i] },
      ],
      lines: [{ name: "Vay / TTS", get: (i) => div(debt, totalAssets)[i] }],
    }),
    S({
      title: "Khả năng thanh toán lãi vay",
      note: "Cột: EBIT, chi phí lãi vay · đường: EBIT / lãi vay (lần, trục phải)",
      barMode: "clustered",
      bars: [
        { name: "EBIT", get: (i) => ebit[i] },
        { name: "Chi phí lãi vay", get: (i) => abs(intExp)[i] },
      ],
      lines: [{ name: "EBIT / lãi vay", get: (i) => div(ebit, abs(intExp))[i] }],
      lineUnit: "x",
    }),
    S({
      title: "Dòng tiền kinh doanh & nghĩa vụ lãi vay",
      note: "Dòng tiền thuần từ kinh doanh và tiền lãi vay đã trả",
      barMode: "clustered",
      bars: [
        { name: "Dòng tiền kinh doanh", get: (i) => cfo[i] },
        { name: "Lãi vay đã trả", get: (i) => intPaid[i] },
      ],
      growth: undefined,
    }),
    S({
      title: "Dòng tiền kinh doanh, đầu tư, tài chính",
      note: "Lưu chuyển tiền thuần từng hoạt động",
      barMode: "clustered",
      bars: [
        { name: "Kinh doanh", get: (i) => cfo[i] },
        { name: "Đầu tư", get: (i) => cfi[i] },
        { name: "Tài chính", get: (i) => cff[i] },
      ],
      growth: undefined,
    }),
    S({
      title: "Nợ vay ròng & Nợ vay ròng / EBITDA",
      note: "Nợ vay ròng = vay − tiền − đầu tư ngắn hạn (âm = tiền ròng) · đường: / EBITDA 4 quý (lần)",
      barMode: "clustered",
      bars: [
        { name: "Nợ vay ròng", get: (i) => netDebt[i] },
        { name: "Tiền & ĐTNH", get: (i) => add(cash, stInv)[i] },
      ],
      lines: [{ name: "Nợ vay ròng / EBITDA", get: (i) => div(netDebt, ttm(ebitda, mode))[i] }],
      lineUnit: "x",
      growth: undefined,
    }),
    S({
      title: "Dòng tiền tự do (FCF)",
      note: "FCF = dòng tiền kinh doanh − CAPEX",
      barMode: "clustered",
      bars: [
        { name: "Dòng tiền kinh doanh", get: (i) => cfo[i] },
        { name: "CAPEX", get: (i) => capex[i], color: "#e11d48" },
        { name: "FCF", get: (i) => add(cfo, capex)[i] },
      ],
      growth: undefined,
    }),
    S({
      title: "Cơ cấu nguồn vốn",
      note: "Cột chồng: nợ ngắn hạn, nợ dài hạn, vốn chủ sở hữu",
      bars: [
        { name: "Nợ ngắn hạn", get: (i) => stLiab[i] },
        { name: "Nợ dài hạn", get: (i) => ltLiab[i] },
        { name: "Vốn chủ sở hữu", get: (i) => equity[i] },
      ],
    }),
  ];

  const turnover = div(abs(ttm(cogs, mode)), avgLag(inv, mode));
  const taiSan: Spec[] = [
    S({
      title: "Cơ cấu tài sản ngắn hạn",
      note: "Tỷ đồng · rê chuột xem từng khoản",
      bars: [
        { name: "Tiền & tương đương", get: (i) => cash[i] },
        { name: "Đầu tư ngắn hạn", get: (i) => nz(stInv)[i] },
        { name: "Phải thu ngắn hạn", get: (i) => recv[i] },
        { name: "Hàng tồn kho", get: (i) => inv[i] },
        { name: "TSNH khác", get: (i) => curOther[i] },
      ],
    }),
    S({
      title: "Cơ cấu tài sản dài hạn",
      note: "Tỷ đồng · rê chuột xem từng khoản",
      bars: [
        { name: "Phải thu dài hạn", get: (i) => nz(ltRecv)[i] },
        { name: "Tài sản cố định", get: (i) => fixed[i] },
        { name: "BĐS đầu tư", get: (i) => nz(invProp)[i] },
        { name: "Tài sản dở dang DH", get: (i) => nz(ltWip)[i] },
        { name: "Đầu tư dài hạn", get: (i) => nz(ltInv)[i] },
        { name: "TSDH khác", get: (i) => ltOther[i] },
      ],
    }),
    S({
      title: "Tài sản cố định & CAPEX",
      note: "Cột chồng: TSCĐ hữu hình, vô hình, thuê tài chính · đường: CAPEX (tiền chi mua sắm TSCĐ)",
      bars: [
        { name: "TSCĐ hữu hình", get: (i) => tangible[i] },
        { name: "TSCĐ vô hình", get: (i) => nz(intangible)[i] },
        { name: "TSCĐ thuê tài chính", get: (i) => nz(leased)[i] },
      ],
      lines: [{ name: "CAPEX", get: (i) => neg(capex)[i], color: "#e11d48", dashed: true }],
      lineSameAxis: true,
      lineUnit: "amt",
    }),
    S({
      title: "Phân rã hàng tồn kho",
      note: "Theo thuyết minh BCTC · giá gốc, chưa trừ dự phòng",
      bars: [
        { name: "Nguyên liệu, vật liệu", get: (i) => nz(T(["noc17"]))[i] },
        { name: "Thành phẩm", get: (i) => nz(T(["noc20"]))[i] },
        { name: "Hàng hóa", get: (i) => nz(T(["noc21"]))[i] },
        { name: "Chi phí SXKD dở dang", get: (i) => nz(T(["noc19"]))[i] },
        { name: "Công cụ, dụng cụ", get: (i) => nz(T(["noc18"]))[i] },
        { name: "Hàng đi đường, gửi bán", get: (i) => nz(add(T(["noc16"]), T(["noc22"])))[i] },
      ],
    }),
    S({
      title: "Tăng trưởng hàng tồn kho",
      note: `Cột: hàng tồn kho ròng · đường: so với ${mode === "q" ? "cùng quý năm trước" : "năm trước"} (trục phải)`,
      bars: [{ name: "Hàng tồn kho", get: (i) => inv[i] }],
      lines: [{ name: "Tăng trưởng YoY", get: (i) => yoy(inv, mode)[i] }],
    }),
    S({
      title: "Vòng quay hàng tồn kho",
      note: `Giá vốn ${mode === "q" ? "4 quý" : "năm"} / hàng tồn kho bình quân (lần)`,
      lines: [{ name: "Vòng quay (lần)", get: (i) => turnover[i] }],
      lineUnit: "x",
      growth: undefined,
    }),
    S({
      title: "Tăng trưởng phải thu ngắn hạn",
      note: `Cột: phải thu ngắn hạn · đường: so với ${mode === "q" ? "cùng quý năm trước" : "năm trước"} (trục phải)`,
      bars: [{ name: "Phải thu ngắn hạn", get: (i) => recv[i] }],
      lines: [{ name: "Tăng trưởng YoY", get: (i) => yoy(recv, mode)[i] }],
    }),
    S({
      title: "Tỷ trọng khoản phải thu",
      note: `Phải thu / tổng tài sản · phải thu khách hàng / doanh thu ${mode === "q" ? "4 quý" : "năm"}`,
      lines: [
        { name: "Phải thu / TTS", get: (i) => div(recv, totalAssets)[i] },
        { name: "Phải thu KH / doanh thu", get: (i) => div(custRecv, ttm(rev, mode))[i] },
      ],
      growth: undefined,
    }),
    S({
      title: "Người mua trả tiền trước",
      note: "Cột chồng: ngắn hạn, dài hạn · đường: / nợ phải trả (trục phải)",
      bars: [
        { name: "Ngắn hạn", get: (i) => custAdvSt[i] },
        { name: "Dài hạn", get: (i) => nz(custAdvLt)[i] },
      ],
      lines: [{ name: "/ Nợ phải trả", get: (i) => div(custAdv, liab)[i] }],
    }),
    S({
      title: "Tiền & đầu tư ngắn hạn",
      note: "Cột: tiền, đầu tư ngắn hạn · đường: (tiền + ĐTNH) / tổng tài sản (trục phải)",
      barMode: "clustered",
      bars: [
        { name: "Tiền & tương đương", get: (i) => cash[i] },
        { name: "Đầu tư ngắn hạn", get: (i) => stInv[i] },
      ],
      lines: [{ name: "(Tiền + ĐTNH) / TTS", get: (i) => div(add(cash, stInv), totalAssets)[i] }],
    }),
    S({
      title: "Đầu tư tài chính ngắn hạn & dài hạn",
      note: "Tỷ đồng",
      barMode: "clustered",
      bars: [
        { name: "Đầu tư ngắn hạn", get: (i) => stInv[i] },
        { name: "Đầu tư dài hạn", get: (i) => ltInv[i] },
      ],
    }),
  ];

  // bỏ biểu đồ không có số nào
  const hasData = (s: Spec) => [...(s.bars ?? []), ...(s.lines ?? [])].some((x) => periods.some((_, i) => { const v = x.get(i); return v != null && v !== 0; }));
  const sections: Section[] = [
    { title: "Kết quả kinh doanh", specs: kqkd.filter(hasData) },
    { title: "Hiệu quả, đòn bẩy & dòng tiền", specs: hieuQua.filter(hasData) },
    { title: "Tài sản & vốn lưu động", specs: taiSan.filter(hasData) },
  ].filter((s) => s.specs.length);

  // cơ cấu tài sản & nguồn vốn của kỳ mới nhất có bảng cân đối
  let last = -1;
  for (let i = periods.length - 1; i >= 0; i--) if (totalAssets[i] != null) { last = i; break; }
  const structure: Structure | null =
    last < 0
      ? null
      : {
          period: periods[last],
          totalAssets: totalAssets[last],
          assets: [
            { name: "Tài sản ngắn hạn", v: curAssets[last], level: 0 },
            { name: "Tiền & tương đương", v: cash[last], level: 1 },
            { name: "Đầu tư ngắn hạn", v: stInv[last], level: 1 },
            { name: "Phải thu ngắn hạn", v: recv[last], level: 1 },
            { name: "Hàng tồn kho", v: inv[last], level: 1 },
            { name: "Tài sản ngắn hạn khác", v: curOther[last], level: 1 },
            { name: "Tài sản dài hạn", v: ltAssets[last], level: 0 },
            { name: "Phải thu dài hạn", v: ltRecv[last], level: 1 },
            { name: "Tài sản cố định", v: fixed[last], level: 1 },
            { name: "BĐS đầu tư", v: invProp[last], level: 1 },
            { name: "Tài sản dở dang dài hạn", v: ltWip[last], level: 1 },
            { name: "Đầu tư dài hạn", v: ltInv[last], level: 1 },
            { name: "Tài sản dài hạn khác", v: ltOther[last], level: 1 },
          ],
          totalLiab: liab[last],
          sources: [
            { name: "Nợ ngắn hạn", v: stLiab[last], level: 0 },
            { name: "Vay ngắn hạn", v: stDebt[last], level: 1 },
            { name: "Phải trả người bán", v: payables[last], level: 1 },
            { name: "Người mua trả tiền trước", v: custAdvSt[last], level: 1 },
            { name: "Nợ dài hạn", v: ltLiab[last], level: 0 },
            { name: "Vay dài hạn", v: ltDebt[last], level: 1 },
            { name: "Người mua trả tiền trước dài hạn", v: custAdvLt[last], level: 1 },
            { name: "Vốn chủ sở hữu", v: equity[last], level: 0 },
          ],
        };

  // chi phí sản xuất kinh doanh theo yếu tố: doanh nghiệp chỉ công bố trong BCTC năm
  let costByElement: OwnChart | null = null;
  if (r.tmYear?.periods.length) {
    const yp = r.tmYear.periods;
    const Y = (id: string) => pick(r.tmYear, yp, [id]);
    const parts: [string, Arr][] = [
      ["Nguyên liệu, vật liệu", Y("noc141")],
      ["Nhân công", Y("noc142")],
      ["Khấu hao TSCĐ", Y("noc143")],
      ["Dịch vụ mua ngoài", Y("noc144")],
      ["Chi phí khác bằng tiền", Y("noc145")],
    ];
    const keep = yp.map((_, i) => parts.some(([, a]) => a[i] != null && a[i] !== 0));
    const labels = yp.filter((_, i) => keep[i]);
    const idx = yp.map((_, i) => i).filter((i) => keep[i]);
    if (labels.length) {
      costByElement = {
        labels,
        spec: {
          title: "Chi phí sản xuất kinh doanh theo yếu tố",
          note: "Cả năm, theo thuyết minh BCTC năm · doanh nghiệp không công bố số này hằng quý",
          height: 250,
          growth: "y",
          hoverHint: " · rê chuột để xem số từng năm",
          bars: parts.map(([name, a]) => ({ name, get: (i: number) => nz(a)[idx[i]] ?? null })),
        },
      };
    }
  }

  return { periods, sections, structure, costByElement };
}
