import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import countryToCurrency from "country-to-currency";
import { fetchCurrencyRates } from "../api/client";
import { getGeo } from "../lib/geo";
import { useLanguage } from "./LanguageContext";

// Prices are stored and charged in EGP. Everything here is display only: the visitor picks a
// country, prices are shown converted to its currency (marked approximate), and checkout asks her
// to confirm she will be charged in EGP.

const COUNTRY_KEY = "styliiiish_country";
const BASE = "EGP";

// Flag images ship with the site (emoji flags don't render on Windows). URLs only; each file loads when shown.
const FLAG_FILES = import.meta.glob("/node_modules/flag-icons/flags/4x3/*.svg", {
  eager: true,
  query: "?url",
  import: "default",
});
const FLAGS = Object.fromEntries(
  Object.entries(FLAG_FILES).map(([path, url]) => [path.slice(-6, -4).toUpperCase(), url]),
);
export const flagUrl = (country) => FLAGS[country] || null;

// Shown first in the picker (Egypt, the Arab world, then the biggest shopping currencies).
const SUGGESTED = ["EG", "SA", "AE", "KW", "QA", "BH", "OM", "JO", "LB", "IQ", "MA", "US", "GB", "FR", "DE", "CA", "AU", "TR"];

const CurrencyContext = createContext(null);

function readStored() {
  try {
    return localStorage.getItem(COUNTRY_KEY);
  } catch {
    return null;
  }
}

export function CurrencyProvider({ children }) {
  const { lang } = useLanguage();
  const [fx, setFx] = useState({ rates: { EGP: 1 }, updated: null });
  const [country, setCountryState] = useState(() => readStored() || "EG");
  const [pickerOpen, setPickerOpen] = useState(false);

  useEffect(() => {
    fetchCurrencyRates()
      .then((d) => d?.rates && setFx({ rates: d.rates, updated: d.updated }))
      .catch(() => {});
  }, []);

  // First visit: start from the visitor's country. A manual choice always wins.
  useEffect(() => {
    if (readStored()) return;
    let cancelled = false;
    getGeo().then((g) => {
      const code = String(g?.country_code || "").toUpperCase();
      if (!cancelled && code && FLAGS[code] && countryToCurrency[code]) setCountryState(code);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const setCountry = useCallback((code) => {
    setCountryState(code);
    try {
      localStorage.setItem(COUNTRY_KEY, code);
    } catch {
      /* storage unavailable */
    }
  }, []);

  const wanted = countryToCurrency[country] || BASE;
  // A currency we have no rate for yet falls back to EGP (never show a made-up number).
  const currency = fx.rates[wanted] ? wanted : BASE;
  const rate = fx.rates[currency] || 1; // 1 EGP = rate × currency
  const isForeign = currency !== BASE;

  const value = useMemo(() => {
    const unit = (code) => (code === BASE ? (lang === "ar" ? "ج.م" : "EGP") : code);
    const number = (v, code) =>
      Number(v).toLocaleString("en-US", {
        maximumFractionDigits: code === BASE ? 2 : v >= 100 ? 0 : 2,
      });
    return {
      country,
      currency,
      rate,
      isForeign,
      updated: fx.updated,
      rates: fx.rates,
      setCountry,
      openPicker: () => setPickerOpen(true),
      convert: (egp) => Number(egp) * rate,
      // exact EGP amount
      egp: (egp) => `${number(egp, BASE)} ${unit(BASE)}`,
      // amount in the chosen currency, marked approximate when it isn't EGP
      // (wrapped in a left-to-right isolate so "≈ 305 AED" keeps its order inside Arabic text)
      show: (egp) => (isForeign ? `\u2066≈ ${number(Number(egp) * rate, currency)} ${unit(currency)}\u2069` : `${number(egp, BASE)} ${unit(BASE)}`),
      number: (egp) => number(isForeign ? Number(egp) * rate : egp, currency),
      unit: unit(currency),
    };
  }, [country, currency, rate, isForeign, fx, lang, setCountry]);

  return (
    <CurrencyContext.Provider value={value}>
      {children}
      {pickerOpen && <CurrencyPicker onClose={() => setPickerOpen(false)} />}
    </CurrencyContext.Provider>
  );
}

export function useCurrency() {
  const ctx = useContext(CurrencyContext);
  if (!ctx) throw new Error("useCurrency must be used inside CurrencyProvider");
  return ctx;
}

// The flag + currency code button shown next to prices.
export function CurrencyButton({ className = "" }) {
  const { country, currency, openPicker } = useCurrency();
  const { t } = useLanguage();
  const flag = flagUrl(country);
  return (
    <button type="button" className={`cur-btn ${className}`} onClick={openPicker} aria-label={t("currency.change")} title={t("currency.change")}>
      {flag && <img src={flag} alt="" width="20" height="15" />}
      <span>{currency}</span>
      <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true"><path d="M2 3.5 5 6.5 8 3.5" fill="none" stroke="currentColor" strokeWidth="1.5" /></svg>
    </button>
  );
}

function CurrencyPicker({ onClose }) {
  const { lang, t } = useLanguage();
  const { country, rates, setCountry } = useCurrency();
  const [q, setQ] = useState("");
  const inputRef = useRef(null);

  useEffect(() => {
    inputRef.current?.focus();
    const onKey = (e) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [onClose]);

  const all = useMemo(() => {
    let ar, en;
    try {
      ar = new Intl.DisplayNames(["ar"], { type: "region" });
      en = new Intl.DisplayNames(["en"], { type: "region" });
    } catch {
      ar = en = { of: (c) => c };
    }
    return Object.keys(FLAGS)
      .filter((c) => countryToCurrency[c] && rates[countryToCurrency[c]])
      .map((c) => {
        const nameAr = ar.of(c) || c;
        const nameEn = en.of(c) || c;
        return { code: c, currency: countryToCurrency[c], name: lang === "ar" ? nameAr : nameEn, search: `${nameAr} ${nameEn} ${c} ${countryToCurrency[c]}`.toLowerCase() };
      })
      .filter((x) => x.name !== x.code) // skip codes the browser has no name for
      .sort((a, b) => a.name.localeCompare(b.name, lang));
  }, [lang, rates]);

  const term = q.trim().toLowerCase();
  const results = term ? all.filter((x) => x.search.includes(term)) : null;
  const suggested = SUGGESTED.map((c) => all.find((x) => x.code === c)).filter(Boolean);

  const pick = (code) => {
    setCountry(code);
    onClose();
  };

  const Row = ({ item }) => (
    <li>
      <button type="button" className={`cur-row${item.code === country ? " on" : ""}`} onClick={() => pick(item.code)}>
        <img src={flagUrl(item.code)} alt="" width="24" height="18" loading="lazy" />
        <span className="cur-name">{item.name}</span>
        <span className="cur-code">{item.currency}</span>
      </button>
    </li>
  );

  return (
    <div className="cur-overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="cur-dialog" role="dialog" aria-modal="true" aria-labelledby="cur-title">
        <div className="cur-head">
          <h3 id="cur-title">{t("currency.title")}</h3>
          <button type="button" className="cur-x" onClick={onClose} aria-label={t("currency.close")}>×</button>
        </div>
        <input
          ref={inputRef}
          className="cur-search"
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder={t("currency.search")}
          aria-label={t("currency.search")}
        />
        <div className="cur-list">
          {results ? (
            results.length ? (
              <ul>{results.map((x) => <Row key={x.code} item={x} />)}</ul>
            ) : (
              <p className="cur-empty">{t("currency.noResults")}</p>
            )
          ) : (
            <>
              <h4>{t("currency.suggested")}</h4>
              <ul>{suggested.map((x) => <Row key={x.code} item={x} />)}</ul>
              <h4>{t("currency.allCountries")}</h4>
              <ul>{all.map((x) => <Row key={x.code} item={x} />)}</ul>
            </>
          )}
        </div>
        <p className="cur-note">{t("currency.note")}</p>
      </div>
    </div>
  );
}
