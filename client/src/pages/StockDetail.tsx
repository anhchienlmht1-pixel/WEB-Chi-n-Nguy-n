import { useParams, useSearchParams } from "react-router-dom";
import { useLivePoll } from "../hooks/useMarketClock";
import { fetchQuote } from "../api/client";
import { usePolling } from "../hooks/usePolling";
import SeasonalityHeatmap from "../components/SeasonalityHeatmap";
import BankFundamentals from "../components/BankFundamentals";
import { isBankSymbol } from "../utils/bankData";
import SecuritiesFundamentals from "../components/SecuritiesFundamentals";
import SecuritiesDetailView from "../components/SecuritiesDetailView";
import { isSecuritiesSymbol } from "../utils/securitiesData";
import AdvisorContactBar from "../components/AdvisorContactBar";
import FinancialSnapshot from "../components/FinancialSnapshot";
import BankDetailSection, { DETAIL_BANKS } from "../components/BankDetailSection";
import SecuritiesDetailSection from "../components/SecuritiesDetailSection";
import { SEC_SYMBOLS } from "../data/securities";
import RealEstateDetailSection from "../components/RealEstateDetailSection";
import { RE_SYMBOLS } from "../data/realestate";
import StockSummary, { type StockTab } from "../components/StockSummary";
import NewsFeed from "../components/NewsFeed";
import StockFlows from "../components/StockFlows";
import StockForeignPanel from "../components/StockForeignPanel";
import StockVsIndex from "../components/StockVsIndex";
import CompanyDossierView from "../components/CompanyDossierView";

// Trang từng mã: đầu trang (giá + chỉ số chính) và các tab
//   Tổng quan (biểu đồ, sổ lệnh) · Dòng tiền · Tài chính · Mùa vụ giá · Tin tức · Hồ sơ doanh nghiệp.
// Chỉ số và phái sinh chỉ có Tổng quan.
const STOCK_TABS: StockTab[] = [
  { id: "tong-quan", label: "Tổng quan" },
  { id: "dong-tien", label: "Dòng tiền" },
  { id: "tai-chinh", label: "Tài chính" },
  { id: "mua-vu", label: "Mùa vụ giá" },
  { id: "tin-tuc", label: "Tin tức" },
  { id: "ho-so", label: "Hồ sơ doanh nghiệp" },
];

export default function StockDetail() {
  const { symbol = "" } = useParams();
  const [params, setParams] = useSearchParams();
  const quoteState = usePolling(() => fetchQuote(symbol), [symbol], useLivePoll(5000));
  const quote = quoteState.data;
  const isIndexOrFutures = quote?.exchange === "Chỉ số" || quote?.exchange === "Phái sinh";
  const tabs = isIndexOrFutures ? STOCK_TABS.slice(0, 1) : STOCK_TABS;
  const tab = tabs.find((t) => t.id === params.get("tab"))?.id ?? "tong-quan";
  const setTab = (id: string) => setParams(id === "tong-quan" ? {} : { tab: id }, { replace: true });

  if (quoteState.error && !quote) {
    return (
      <div className="gutter-x mx-auto max-w-[1920px] py-10 text-center">
        <p className="text-[var(--sm-mut)]">
          Không tải được mã "{symbol}": {quoteState.error}
        </p>
      </div>
    );
  }

  return (
    <div className="gutter-x mx-auto max-w-[1920px] pt-6 pb-10">
      {quote ? (
        <StockSummary quote={quote} isIndexOrFutures={isIndexOrFutures} tabs={tabs} tab={tab} onTab={setTab}>
          {tab === "tai-chinh" && (
            <div className="flex flex-col gap-6">
              {DETAIL_BANKS.has(quote.symbol) ? (
                <BankDetailSection symbol={quote.symbol} />
              ) : SEC_SYMBOLS.has(quote.symbol) ? (
                <SecuritiesDetailSection symbol={quote.symbol} />
              ) : RE_SYMBOLS.has(quote.symbol) ? (
                <RealEstateDetailSection symbol={quote.symbol} />
              ) : (
                <FinancialSnapshot symbol={quote.symbol} />
              )}
              {isBankSymbol(quote.symbol) && <BankFundamentals symbol={quote.symbol} />}
              {isSecuritiesSymbol(quote.symbol) && <SecuritiesFundamentals symbol={quote.symbol} />}
              {isSecuritiesSymbol(quote.symbol) && (
                <div className="overflow-hidden rounded-xl border border-[var(--sm-line)] bg-[var(--sm-panel)]">
                  <SecuritiesDetailView symbol={quote.symbol} />
                </div>
              )}
            </div>
          )}
          {tab === "dong-tien" && (
            <>
              <StockVsIndex symbol={quote.symbol} />
              <StockForeignPanel quote={quote} />
              <StockFlows symbol={quote.symbol} sharesOutstanding={quote.marketCap && quote.price ? quote.marketCap / quote.price : null} />
            </>
          )}
          {tab === "mua-vu" && <SeasonalityHeatmap symbol={quote.symbol} />}
          {tab === "tin-tuc" && <NewsFeed symbol={quote.symbol} />}
          {tab === "ho-so" && <CompanyDossierView quote={quote} />}
        </StockSummary>
      ) : (
        <div aria-hidden className="mb-8 h-[30rem] animate-pulse rounded-2xl border border-[var(--sm-line)] bg-[var(--sm-panel)] lg:h-64" />
      )}

      {quote && <AdvisorContactBar />}
    </div>
  );
}
