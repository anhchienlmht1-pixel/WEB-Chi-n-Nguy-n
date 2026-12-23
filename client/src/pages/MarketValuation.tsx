import PageHeader from "../components/PageHeader";
import IndexValuationChart from "../components/IndexValuationChart";
import EarningsYieldChart from "../components/EarningsYieldChart";

// Trang Định giá thị trường: tỷ suất thu nhập E/P so với lãi suất huy động, và P/E, P/B VN-Index theo thời gian.
// Chỉ mô tả số liệu lịch sử, không phải khuyến nghị mua bán.
export default function MarketValuation() {
  return (
    <div className="text-[var(--sm-egg)]">
      <PageHeader
        section="Dữ liệu thị trường"
        title="Định giá thị trường"
        subtitle="Tỷ suất thu nhập E/P của VN-Index so với lãi suất huy động, cùng P/E, P/B qua các năm. Chỉ là số liệu lịch sử, không phải khuyến nghị mua bán."
      />
      <div className="gutter-x mx-auto max-w-[1920px] space-y-6 py-6 pb-20">
        <EarningsYieldChart />
        <IndexValuationChart />
      </div>
    </div>
  );
}
