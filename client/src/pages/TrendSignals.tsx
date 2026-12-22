import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useWatchlist } from "../hooks/useWatchlist";
import KLinePanel from "../components/KLinePanel";
import { SonMaiKpis, dmy, useMarketTrend, useSignalData } from "../components/SonMaiHome";
import SignalSidePanel from "../components/SignalSidePanel";
import { MethodSteps, SectionHead } from "../components/HomeSections";
import ValuationBalanceChart from "../components/ValuationBalanceChart";
import PageHeader from "../components/PageHeader";
import TightBaseScanner from "../components/TightBaseScanner";
import { fetchTightBases, type TightBaseScan } from "../api/client";

const DEFAULT_SYMBOL = "VNINDEX";

// Trang Tín hiệu — trang công cụ, đi thẳng vào số liệu:
//  1. Tiêu đề + trạng thái phiên (chốt ngày nào, thị trường đang thế nào)
//  2. Dải hiệu suất
//  3. Danh mục đang giữ | nhật ký đóng lệnh
//  4. Biểu đồ nến của mã đang chọn (bấm mã trong danh mục để đổi)
//  5. Phương pháp + liên hệ ngắn
export default function TrendSignals() {
  const { symbols: watchlist } = useWatchlist();
  const [chartSymbol, setChartSymbol] = useState(watchlist[0] ?? DEFAULT_SYMBOL);
  const { scan, journal } = useSignalData();
  const { trend, trendCls, trendSub } = useMarketTrend();
  const chartRef = useRef<HTMLElement>(null);
  // cổ phiếu siết nền: dùng cho bảng siết nền và tab Theo dõi ở cột phải
  const [bases, setBases] = useState<TightBaseScan | null>(null);
  const [basesErr, setBasesErr] = useState(false);
  useEffect(() => {
    let off = false;
    fetchTightBases()
      .then((d) => !off && setBases(d))
      .catch(() => !off && setBasesErr(true));
    return () => {
      off = true;
    };
  }, []);

  // VNINDEX không có điểm Mua/Bán: khi có danh mục thì mặc định mở mã đầu tiên.
  useEffect(() => {
    if (watchlist.length > 0 || chartSymbol !== DEFAULT_SYMBOL) return;
    // mở mã mua mới nhất
    const first = [...(scan?.items ?? [])].sort((a, b) => (a.buyDate < b.buyDate ? 1 : -1))[0]?.symbol;
    if (first) setChartSymbol(first);
  }, [scan, watchlist, chartSymbol]);

  const pick = (s: string) => {
    setChartSymbol(s);
    // trên điện thoại cột phải nằm dưới biểu đồ: cuộn lên cho thấy biểu đồ vừa đổi
    if (window.innerWidth < 1024) chartRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const held = scan?.items.length ?? null;
  // lệnh mua gần nhất của mã đang xem: đang giữ trong danh mục, nếu không thì lệnh đã đóng gần nhất
  const holding = scan?.items.find((i) => i.symbol === chartSymbol);
  const lastClosed = [...(journal?.closed ?? [])].filter((t) => t.symbol === chartSymbol).sort((a, b) => (a.buyDate < b.buyDate ? 1 : -1))[0];
  const lastBuy = holding
    ? { date: holding.buyDate, price: holding.buyPrice, ret: holding.signalReturnPercent, open: true }
    : lastClosed
      ? { date: lastClosed.buyDate, price: lastClosed.buyPrice, ret: lastClosed.returnPercent, open: false }
      : null;
  const fresh = scan ? scan.items.filter((i) => i.buyDate.slice(0, 10) === scan.sessionDate.slice(0, 10)).length : null;

  return (
    <div id="tin-hieu" className="scroll-mt-20 text-[var(--sm-egg)]">
      {/* 1. Tiêu đề + trạng thái */}
      <PageHeader
        section="Dữ liệu thị trường"
        title="Tín hiệu xu hướng"
        subtitle="Mã đang đi lên theo hệ thống của chuyên viên Nguyễn Anh Chiến, chốt sau 15:00 mỗi ngày giao dịch, kèm nhật ký lệnh công khai."
        right={
    <dl className="grid grid-cols-3 gap-x-8 gap-y-2 text-[0.9rem]">
      <div>
        <dt className="text-[var(--sm-mut)]">Chốt phiên</dt>
        <dd className="mt-0.5 text-[1.25rem] font-semibold tabular-nums leading-tight text-[var(--sm-egg)]">{scan ? dmy(scan.sessionDate) : "—"}</dd>
      </div>
      <div>
        <dt className="text-[var(--sm-mut)]">Đang giữ · mua mới</dt>
        <dd className="mt-0.5 text-[1.25rem] font-semibold tabular-nums leading-tight text-[var(--sm-egg)]">
          {held ?? "—"} · <span className="up">{fresh ?? "—"}</span>
        </dd>
      </div>
      <div title={trendSub}>
        <dt className="text-[var(--sm-mut)]">VN-Index</dt>
        <dd className={`mt-0.5 text-[1.25rem] font-semibold tabular-nums leading-tight ${trendCls || "text-[var(--sm-egg)]"}`}>{trend}</dd>
      </div>
    </dl>
        }
      />

      <div className="gutter-x mx-auto max-w-[1920px] pb-20">
        {/* 2. Hiệu suất */}
        <section aria-label="Hiệu suất hệ thống" className="pt-8">
          <SonMaiKpis journal={journal} />
        </section>

        {/* Bàn cân định giá: E/P vs lãi suất */}
        <section aria-label="Bàn cân định giá" className="mt-14">
          <SectionHead
            title="Bàn cân định giá: E/P so với lãi suất huy động"
            lead="Khi lãi suất huy động vượt tỷ suất thu nhập E/P của VN-Index, kênh gửi tiết kiệm hấp dẫn hơn cổ phiếu (vùng “tiền đắt”). Số liệu tham khảo, không phải khuyến nghị mua bán."
          />
          <ValuationBalanceChart />
        </section>

        {/* 3. Biểu đồ | Danh mục, nhật ký, sổ lệnh */}
        <section ref={chartRef} id="danh-muc" aria-label="Biểu đồ và danh mục" className="mt-10 scroll-mt-28">
          <span id="nhat-ky" className="block scroll-mt-28" aria-hidden="true" />
          <div className="mb-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
              <h2 className="text-[1.5rem] leading-tight text-[var(--sm-egg)]">Biểu đồ {chartSymbol}</h2>
              {lastBuy && (
                <span className="inline-flex flex-wrap items-center gap-x-2 rounded-full border border-[rgba(16,185,129,0.5)] bg-[var(--sm-chart)] px-3 py-1 text-[0.85rem] tabular-nums">
                  <i className="inline-block h-0 w-0 border-x-[5px] border-b-[7px] border-x-transparent border-b-[#12a150]" aria-hidden="true" />
                  <span className="text-[var(--sm-mut)]">Mua gần nhất</span>
                  <b className="text-[var(--sm-egg)]">{dmy(lastBuy.date)}</b>
                  <span className="text-[var(--sm-mut)]">giá</span>
                  <b className="text-[var(--sm-egg)]">{(lastBuy.price < 1000 ? lastBuy.price : lastBuy.price / 1000).toLocaleString("vi-VN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</b>
                  <b className={lastBuy.ret > 0 ? "up" : lastBuy.ret < 0 ? "down" : ""}>
                    {lastBuy.ret > 0 ? "+" : ""}
                    {lastBuy.ret.toLocaleString("vi-VN", { maximumFractionDigits: 2 })}%
                  </b>
                  <span className="text-[var(--sm-mut)]">{lastBuy.open ? "đang giữ" : "đã đóng"}</span>
                </span>
              )}
            </div>
            {chartSymbol !== "VNINDEX" && (
              <Link to={`/stock/${chartSymbol}`} className="text-[0.92rem] font-semibold text-[var(--sm-gold2)] hover:underline">
                Thông tin cơ bản của {chartSymbol}
              </Link>
            )}
          </div>
          {/* biểu đồ và cột phải cùng mép trên, cùng chiều cao */}
          <div className="grid items-stretch gap-4 lg:h-[760px] lg:grid-cols-12">
            <div className="min-h-[480px] min-w-0 lg:col-span-8 lg:min-h-0">
              <KLinePanel symbol={chartSymbol} height={560} fill soft focusBuy={lastBuy?.date} />
            </div>
            <div className="min-w-0 lg:col-span-4 lg:min-h-0">
              <SignalSidePanel scan={scan} journal={journal} bases={bases} symbol={chartSymbol} onPick={pick} />
            </div>
          </div>
          <p className="mt-2 text-[0.8rem] text-[var(--sm-mut)]">Tam giác xanh là điểm mua, đỏ là điểm đóng lệnh của hệ thống; thẻ viền vàng là điểm mua gần nhất. Bấm mã ở cột phải để đổi biểu đồ.</p>
        </section>

        {/* 4. Cổ phiếu siết nền + danh sách theo dõi */}
        <section aria-label="Cổ phiếu siết nền" className="mt-14">
          <SectionHead
            title="Cổ phiếu siết nền"
            id="siet-nen"
            lead="Mã có biên độ dao động 20 phiên gần nhất hẹp, lọc thêm theo thanh khoản, đường trung bình và khối lượng. Bấm ngôi sao để đưa vào danh sách theo dõi."
          />
          <TightBaseScanner symbol={chartSymbol} onPick={pick} data={bases} err={basesErr} />
        </section>

        {/* 5. Phương pháp */}
        <section aria-label="Phương pháp" className="mt-16">
          <SectionHead title="Hệ thống chọn mã thế nào" id="phuong-phap" />
          <MethodSteps />
        </section>

        <div className="mt-10 flex flex-wrap items-center justify-between gap-x-8 gap-y-4 rounded-md border border-[rgba(16,185,129,0.45)] bg-[var(--sm-panel)] px-6 py-6 sm:px-8">
          <div className="min-w-0 flex-[1_1_26rem]">
            <h2 className="text-[1.5rem] leading-tight text-[var(--sm-egg)]">Cần hỏi về một mã trong danh sách?</h2>
            <p className="mt-1 max-w-xl text-[1rem] text-[var(--sm-egg2)]">
              Nhắn Zalo cho anh Chiến (0886.284.212), hoặc mở tài khoản KAFI với mã giới thiệu CHIEN005 để được hỗ trợ trực tiếp.
            </p>
          </div>
          <div className="flex flex-wrap gap-3">
            <a href="https://zalo.me/0886284212" target="_blank" rel="noopener noreferrer" className="sm-btn sm-btn-p">
              Nhắn Zalo
            </a>
            <Link to="/huong-dan-mo-tai-khoan" className="sm-btn">
              Mở tài khoản
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
