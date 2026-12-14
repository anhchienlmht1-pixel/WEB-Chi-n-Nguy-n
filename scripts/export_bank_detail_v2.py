"""Xuất dữ liệu trang "Chi tiết ngân hàng" (bản 2) từ file Excel Ngân hàng (.xlsm) — dựng lại
đúng 50 biểu đồ của sheet "Chi tiết" cho cả 16 ngân hàng.

Sheet "Chi tiết" chỉ vẽ cho MỘT ngân hàng đang chọn, số lấy từ sheet "Dữ liệu Biểu đồ Ngân hàng"
bằng công thức (hàm Indexs của VBA). Script này lấy đúng NGUỒN của các công thức đó cho từng ngân hàng:
  - "Dữ liệu Chung": mọi khối chỉ số (dòng ngân hàng + dòng "TB Nganh")
  - sheet riêng từng ngân hàng: các dòng số gốc mà công thức dùng (ROW_SOURCES)
  - "Cho vay theo ngành": 2 biểu đồ tròn cơ cấu ngành (bảng top 3 ngành + bảng tỷ trọng)
Phần tính (tăng trưởng, tỷ trọng, tổng…) làm ở web theo đúng công thức của file
(client/src/components/BankDetailSection.tsx).

Ghi client/public/data/banks/detail2/<MÃ>.json.
Chạy: python3 scripts/export_bank_detail_v2.py <đường-dẫn-file.xlsm>
"""
import json
import math
import os
import sys

import openpyxl

BANKS = ["VCB", "BID", "CTG", "TCB", "VPB", "MBB", "ACB", "HDB", "STB", "SHB", "LPB", "VIB", "TPB", "EIB", "MSB", "OCB"]
FROM = "Q1 2019"  # các quý 2018 trong file gốc có NIM/ROA/ROE… sai do công thức thiếu số quý trước; web mặc định hiện từ Q1 2022
# số dòng (1-based) trong sheet từng ngân hàng mà "Dữ liệu Biểu đồ Ngân hàng" tham chiếu
ROW_SOURCES = [3, 7, 8, 9, 12, 14, 15, 16, 20, 23, 30, 55, 57, 60, 66, 95, 96, 97, 100, 101, 102, 103, 110, 115,
               189, 190, 191, 192, 194, 195, 196, 206, 211, 216, 217, 218, 219, 242, 243, 244, 246, 325]


def lead_null(xs):
    """File gốc để 0 ở các quý chưa có số (Dữ liệu Chung là tỷ lệ, số 0 đúng nghĩa gần như không có): đổi 0 thành trống."""
    return [None if v == 0 else v for v in xs]


def num(v):
    if isinstance(v, (int, float)) and not isinstance(v, bool) and not (isinstance(v, float) and (math.isnan(v) or math.isinf(v))):
        return v
    return None


def main(path):
    wb = openpyxl.load_workbook(path, data_only=True, read_only=True)
    out_dir = os.path.join(os.path.dirname(__file__), "..", "client", "public", "data", "banks", "detail2")
    os.makedirs(out_dir, exist_ok=True)

    # ---- Dữ liệu Chung: mọi khối "tên chỉ số | quý..." theo sau là các dòng mã NH + TB Nganh
    rows = list(wb["Dữ liệu Chung"].iter_rows(values_only=True))
    chung = {b: {} for b in BANKS}
    tb = {}
    cq = None
    i = 0
    while i < len(rows):
        r = rows[i]
        q = [c for c in r[1:] if isinstance(c, str) and c.startswith("Q") and " " in c]
        if r[0] and q and i + 1 < len(rows) and rows[i + 1][0] in BANKS + ["TB Nganh"]:
            name = str(r[0]).strip()
            if cq is None:
                cq = q
            j = i + 1
            while j < len(rows) and rows[j][0] in BANKS + ["TB Nganh"]:
                vals = {qq: num(c) for qq, c in zip(q, rows[j][1 : 1 + len(q)])}
                if rows[j][0] == "TB Nganh":
                    tb[name] = vals
                else:
                    chung[rows[j][0]][name] = vals
                j += 1
            i = j
        else:
            i += 1

    # ---- Cho vay theo ngành: bảng tỷ trọng (A125:Q136, A164:Q187) và top 3 ngành (A194:Q197, A189:Q192)
    cv = list(wb["Cho vay theo ngành"].iter_rows(values_only=True))

    def table(r0, r1):
        hdr = cv[r0 - 1]
        col = {h: k for k, h in enumerate(hdr) if isinstance(h, str)}
        return {str(cv[k][0]).strip(): {b: num(cv[k][col[b]]) for b in BANKS if b in col} for k in range(r0, r1) if cv[k][0]}, col

    main_t, _ = table(125, 136)
    det_t, _ = table(164, 187)

    def top3(r0):
        hdr = cv[r0 - 1]
        col = {h: k for k, h in enumerate(hdr) if isinstance(h, str)}
        return {b: [str(cv[r0 + k][col[b]]).strip() for k in range(3) if b in col and cv[r0 + k][col[b]]] for b in BANKS}

    main_top = top3(194)
    det_top = top3(189)

    def pie(top, t, b):
        items = [{"name": n, "pct": t.get(n, {}).get(b)} for n in top.get(b, [])]
        s = sum(x["pct"] or 0 for x in items)
        if items:
            items.append({"name": "Khác", "pct": max(0.0, 1 - s)})
        return items

    # ---- sheet từng ngân hàng
    for b in BANKS:
        brows = list(wb[b].iter_rows(values_only=True))
        header = brows[1]
        col = {h: k for k, h in enumerate(header) if isinstance(h, str)}
        allq = [h for h in header if isinstance(h, str) and h.startswith("Q")]
        qs = allq[allq.index(FROM) :]
        ext = allq[max(0, allq.index(FROM) - 4) :]
        raw = {}
        for n in ROW_SOURCES:
            r = brows[n - 1]
            raw[str(n)] = {"label": r[0], "v": [num(r[col[q]]) if q in col else None for q in ext]}
        doc = {
            "symbol": b,
            "quarters": qs,
            "ext": ext,
            "chung": {k: lead_null([v.get(q) for q in qs]) for k, v in chung[b].items()},
            "tb": {k: lead_null([v.get(q) for q in qs]) for k, v in tb.items()},
            "raw": raw,
            "pie": {"main": pie(main_top, main_t, b), "detail": pie(det_top, det_t, b)},
        }
        with open(os.path.join(out_dir, f"{b}.json"), "w", encoding="utf-8") as f:
            json.dump(doc, f, ensure_ascii=False, separators=(",", ":"))
    print("ok", len(BANKS), "ngân hàng |", len(chung[BANKS[0]]), "chỉ số Dữ liệu Chung |", len(ROW_SOURCES), "dòng số gốc")


if __name__ == "__main__":
    main(sys.argv[1])
