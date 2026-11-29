import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { searchSymbols } from "../api/client";
import type { SearchResult } from "../types";
import CompanyLogo from "./CompanyLogo";

export default function SearchBox({ variant = "header" }: { variant?: "header" | "hero" }) {
  const hero = variant === "hero";
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SearchResult[]>([]);
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const navigate = useNavigate();

  useEffect(() => {
    const handle = setTimeout(async () => {
      if (!query.trim()) {
        setResults([]);
        return;
      }
      try {
        const data = await searchSymbols(query);
        setResults(data);
        // Typing out the exact symbol (case-insensitive) is already
        // unambiguous — jump straight there instead of making the reader
        // press Enter or click the one row that could possibly match.
        const exact = data.find((r) => r.symbol.toUpperCase() === query.trim().toUpperCase());
        if (exact) goTo(exact.symbol);
      } catch {
        setResults([]);
      }
    }, 250);
    return () => clearTimeout(handle);
  }, [query]);

  useEffect(() => {
    function onClickOutside(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener("mousedown", onClickOutside);
    return () => document.removeEventListener("mousedown", onClickOutside);
  }, []);

  function goTo(symbol: string) {
    setOpen(false);
    setQuery("");
    setResults([]);
    navigate(`/stock/${symbol}`);
  }

  if (hero)
    return (
      <div ref={containerRef} className="relative w-full">
        <label className="group flex h-14 w-full items-center gap-3 rounded-2xl border border-[var(--sm-line)] bg-[var(--sm-panel)] px-4 shadow-[0_1px_2px_rgba(15,26,23,0.05),0_10px_30px_-18px_rgba(15,26,23,0.35)] transition-[border-color,box-shadow] focus-within:border-[var(--sm-gold)] focus-within:shadow-[0_0_0_4px_rgba(16,185,129,0.14)]">
          <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="shrink-0 text-[var(--sm-mut)]" aria-hidden="true">
            <circle cx="11" cy="11" r="7" />
            <path d="m20 20-3.5-3.5" />
          </svg>
          <input
            type="text"
            inputMode="search"
            autoComplete="off"
            aria-label="Tìm mã cổ phiếu"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setOpen(true);
            }}
            onFocus={() => setOpen(true)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && results.length > 0) goTo(results[0].symbol);
            }}
            placeholder="Tìm mã cổ phiếu, ví dụ: HPG, CTG, SSI…"
            className="h-full min-w-0 flex-1 bg-transparent text-[1.05rem] text-[var(--sm-egg)] outline-none placeholder:text-[var(--sm-mut)]"
          />
          <kbd className="hidden rounded-md border border-[var(--sm-line)] px-2 py-0.5 text-[0.75rem] text-[var(--sm-mut)] sm:block">Enter</kbd>
        </label>
        {open && results.length > 0 && (
          <div className="absolute inset-x-0 z-30 mt-2 overflow-hidden rounded-xl border border-[var(--sm-line)] bg-[var(--sm-pop)] shadow-[0_18px_40px_-20px_rgba(15,26,23,0.45)]">
            {results.map((r) => (
              <button
                key={r.symbol}
                onClick={() => goTo(r.symbol)}
                className="flex min-h-12 w-full items-center gap-3 px-4 py-2 text-left hover:bg-[rgba(16,185,129,0.07)]"
              >
                <CompanyLogo symbol={r.symbol} size={24} fallback="space" />
                <b className="w-14 shrink-0 text-[var(--sm-egg)]">{r.symbol}</b>
                <span className="min-w-0 flex-1 truncate text-[0.93rem] text-[var(--sm-egg2)]">{r.name}</span>
                <span className="text-[0.78rem] text-[var(--sm-mut)]">{r.exchange}</span>
              </button>
            ))}
          </div>
        )}
        <div className="mt-3 flex flex-wrap items-center gap-2 text-[0.85rem]">
          <span className="text-[var(--sm-mut)]">Hay xem:</span>
          {["HPG", "CTG", "SSI", "FPT", "VCB", "MWG"].map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => goTo(s)}
              className="rounded-full border border-[var(--sm-line)] bg-[var(--sm-panel)] px-3 py-1 font-semibold text-[var(--sm-egg)] transition-colors hover:border-[var(--sm-gold)] hover:text-[var(--sm-gold2)]"
            >
              {s}
            </button>
          ))}
        </div>
      </div>
    );

  return (
    <div ref={containerRef} className="relative w-full max-w-sm">
      <input
        type="text"
        inputMode="search"
        autoComplete="off"
        aria-label="Tìm mã cổ phiếu"
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && results.length > 0) goTo(results[0].symbol);
        }}
        placeholder="Tìm mã cổ phiếu"
        className="h-11 w-full rounded-md border border-slate-300 bg-white px-3 text-base text-slate-900 placeholder:text-slate-500 focus:border-brand-700"
      />
      {open && results.length > 0 && (
        <div className="absolute right-0 z-20 mt-1 w-72 max-w-[calc(100vw-2.5rem)] overflow-hidden rounded-md border border-slate-200 bg-white shadow-lg">
          {results.map((r) => (
            <button
              key={r.symbol}
              onClick={() => goTo(r.symbol)}
              className="flex min-h-11 w-full items-center justify-between px-4 py-2 text-left text-sm hover:bg-slate-50"
            >
              <span className="flex items-center gap-2">
                <CompanyLogo symbol={r.symbol} size={22} fallback="space" />
                <span className="font-bold text-slate-900">{r.symbol}</span>
              </span>
              <span className="truncate pl-3 text-slate-600">{r.name}</span>
              <span className="pl-3 text-xs text-slate-500">{r.exchange}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
