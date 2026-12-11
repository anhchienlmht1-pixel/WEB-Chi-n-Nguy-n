import PageHeader from "../components/PageHeader";
import IndexValuationChart from "../components/IndexValuationChart";
import EarningsYieldChart from "../components/EarningsYieldChart";
import ValuationLive from "../components/ValuationLive";

// Trang Định giá thị trường: P/E, P/B VN-Index theo thời gian và tỷ suất thu nhập E/P so với lãi suất huy động.
// Chỉ mô tả số liệu lịch sử, không phải khuyến nghị mua bán.
export default function MarketValuation() {
  return (
    <div className="text-[var(--sm-egg)]">
      <PageHeader
        section="Dữ liệu thị trường"
        title="Định giá thị trường"
        subtitle="P/E, P/B của VN-Index qua các năm và tỷ suất thu nhập E/P so với lãi suất huy động. Chỉ là số liệu lịch sử, không phải khuyến nghị mua bán."
      />
      <div className="gutter-x mx-auto max-w-[1920px] space-y-6 py-6 pb-20">
        <ValuationLive />
        <EarningsYieldChart />
        <IndexValuationChart />
      </div>
    </div>
  );
}
