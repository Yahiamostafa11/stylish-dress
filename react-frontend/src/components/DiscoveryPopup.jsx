import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { fetchCategories, fetchSizes, fetchPriceRange } from "../api/client";
import { CATEGORY_LABEL_KEYS } from "./CategoryPills";
import { useLanguage } from "../context/LanguageContext";

// Opens by itself until she closes it or uses it once; after that only from the round button.
const SEEN_KEY = "styliiiish_discovery_seen";
const wasSeen = () => {
  try {
    return localStorage.getItem(SEEN_KEY) === "1";
  } catch {
    return false;
  }
};

export default function DiscoveryPopup() {
  const { t } = useLanguage();
  const navigate = useNavigate();
  const [open, setOpen] = useState(() => !wasSeen());
  const [minimized, setMinimized] = useState(wasSeen);

  const [categories, setCategories] = useState([]);
  const [sizes, setSizes] = useState([]);
  const [priceRange, setPriceRange] = useState(null);

  const [category, setCategory] = useState("");
  const [size, setSize] = useState("");
  const [budget, setBudget] = useState(null);
  const [step, setStep] = useState(0);

  useEffect(() => {
    if (!open || categories.length) return;
    fetchCategories().then(setCategories).catch(() => setCategories([]));
    fetchSizes().then(setSizes).catch(() => setSizes([]));
    fetchPriceRange().then(setPriceRange).catch(() => setPriceRange(null));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- loaded once, when first opened
  }, [open]);

  // Prices are whole pounds; each one belongs to exactly one range.
  const budgetBuckets = (() => {
    if (!priceRange || priceRange.breakpoints.length < 2) return [];
    const [low, high] = priceRange.breakpoints;
    const egp = t("amnahi.currency");
    return [
      { key: "under", min: "", max: low - 1, label: `${t("discovery.under")} ${low.toLocaleString()} ${egp}` },
      { key: "mid", min: low, max: high, label: `${low.toLocaleString()}–${high.toLocaleString()} ${egp}` },
      { key: "over", min: high + 1, max: "", label: `${t("discovery.over")} ${high.toLocaleString()} ${egp}` },
    ];
  })();

  const cancel = () => {
    setOpen(false);
    setMinimized(true);
    try {
      localStorage.setItem(SEEN_KEY, "1");
    } catch {
      // storage unavailable: it will open again next time
    }
  };

  const reopen = () => {
    setMinimized(false);
    setOpen(true);
  };

  const goSell = () => {
    navigate("/sell");
    cancel();
  };

  const showResults = () => {
    const params = new URLSearchParams();
    if (category) params.set("category", category);
    if (size) params.set("size", size);
    if (budget?.min) params.set("min_price", String(budget.min));
    if (budget?.max) params.set("max_price", String(budget.max));
    navigate(`/shop?${params.toString()}`);
    cancel();
  };

  if (minimized) {
    return (
      <button className="discovery-bubble" onClick={reopen} aria-label={t("discovery.open")}>
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
      </button>
    );
  }

  if (!open) return null;

  // one question per step: occasion → budget → size (steps without data are skipped)
  const steps = [
    categories.length > 0 && "category",
    budgetBuckets.length > 0 && "budget",
    sizes.length > 0 && "size",
  ].filter(Boolean);
  const current = steps[Math.min(step, steps.length - 1)];
  const isLast = step >= steps.length - 1;
  const next = () => (isLast ? showResults() : setStep((n) => n + 1));
  // picking an answer moves on by itself (a short pause so the tick is seen); un-picking stays
  const pickThenNext = (picked) => {
    if (picked && !isLast) setTimeout(() => setStep((n) => Math.min(n + 1, steps.length - 1)), 260);
  };
  const Check = () => (
    <svg className="disc-check" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12.5 10 17 19 7" /></svg>
  );

  return (
    <div className="discovery-overlay" onClick={cancel}>
      <div className="discovery-modal" role="dialog" aria-modal="true" aria-labelledby="disc-title" onClick={(e) => e.stopPropagation()}>
        <div className="disc-head">
          <span className="disc-icon" aria-hidden="true">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M12 3 9.5 8.5 4 9.3l4 3.9-.9 5.5L12 16l4.9 2.7-.9-5.5 4-3.9-5.5-.8z" /></svg>
          </span>
          <div className="disc-head-text">
            <strong id="disc-title">{t("discovery.title")}</strong>
            <p>{t("discovery.subtitle")}</p>
          </div>
          <button className="disc-x" onClick={cancel} aria-label={t("discovery.close")}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d="M18 6 6 18M6 6l12 12" /></svg>
          </button>
        </div>

        {steps.length > 0 && (
          <div className="disc-progress" aria-hidden="true">
            {steps.map((k, i) => (
              <span key={k} className={i <= step ? "on" : ""} />
            ))}
          </div>
        )}

        <div className="disc-body">
          {!current && <p className="disc-loading">…</p>}

          {current && (
            <h4 className="disc-q">
              <span>{t("discovery.step").replace("{n}", step + 1).replace("{total}", steps.length)}</span>
              {t(`discovery.q.${current}`)}
            </h4>
          )}

          {current === "category" && (
            <div className="disc-grid">
              {categories.map((c) => (
                <button
                  key={c.slug}
                  type="button"
                  className={`disc-opt${category === c.slug ? " on" : ""}`}
                  aria-pressed={category === c.slug}
                  onClick={() => {
                    setCategory((cur) => (cur === c.slug ? "" : c.slug));
                    pickThenNext(category !== c.slug);
                  }}
                >
                  <span>{CATEGORY_LABEL_KEYS[c.slug] ? t(CATEGORY_LABEL_KEYS[c.slug]) : c.name}</span>
                  <Check />
                </button>
              ))}
            </div>
          )}

          {current === "budget" && (
            <div className="disc-list">
              {budgetBuckets.map((b, i) => (
                <button
                  key={b.key}
                  type="button"
                  className={`disc-opt disc-opt-row${budget?.key === b.key ? " on" : ""}`}
                  aria-pressed={budget?.key === b.key}
                  onClick={() => {
                    setBudget((cur) => (cur?.key === b.key ? null : b));
                    pickThenNext(budget?.key !== b.key);
                  }}
                >
                  <span className="disc-tier" aria-hidden="true">{"$".repeat(i + 1)}</span>
                  <span>{b.label}</span>
                  <Check />
                </button>
              ))}
            </div>
          )}

          {current === "size" && (
            <div className="disc-sizes">
              {sizes.map((s) => (
                <button
                  key={s.slug}
                  type="button"
                  className={`disc-size${size === s.slug ? " on" : ""}`}
                  aria-pressed={size === s.slug}
                  onClick={() => setSize((cur) => (cur === s.slug ? "" : s.slug))}
                >
                  {s.name}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="disc-foot">
          {step > 0 ? (
            <button type="button" className="disc-back" onClick={() => setStep((n) => n - 1)}>{t("discovery.back")}</button>
          ) : (
            <button type="button" className="disc-back" onClick={cancel}>{t("discovery.skip")}</button>
          )}
          <button type="button" className="btn btn-rose disc-next" onClick={next} disabled={!current}>
            {isLast ? t("discovery.submit") : t("discovery.next")}
          </button>
        </div>

        <button type="button" className="disc-sell" onClick={goSell}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20.6 13.4 13.4 20.6a2 2 0 0 1-2.8 0L3 13V3h10l7.6 7.6a2 2 0 0 1 0 2.8z" /><circle cx="7.5" cy="7.5" r="1.5" /></svg>
          {t("discovery.sellPrompt")}
        </button>
      </div>
    </div>
  );
}
