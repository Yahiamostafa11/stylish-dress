import { useState } from "react";
import { useLanguage } from "../context/LanguageContext";

const TIP_KEYS = [
  { cats: ["tips.0.cat0", "tips.0.cat1", "tips.0.cat2", "tips.0.cat3"], text: "tips.0.text" },
  { cats: ["tips.1.cat0", "tips.1.cat1"], text: "tips.1.text" },
  { cats: ["tips.2.cat0", "tips.2.cat1"], text: "tips.2.text" },
  { cats: ["tips.3.cat0", "tips.3.cat1"], text: "tips.3.text" },
  { cats: ["tips.4.cat0", "tips.4.cat1"], text: "tips.4.text" },
];

const Bulb = ({ size = 18 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M9 18h6M10 21h4" />
    <path d="M12 3a6 6 0 0 0-3.6 10.8c.7.5 1.1 1.3 1.1 2.2h5c0-.9.4-1.7 1.1-2.2A6 6 0 0 0 12 3z" />
  </svg>
);

export default function TipsWidget() {
  const { t, lang } = useLanguage();
  const [open, setOpen] = useState(true);
  const [index, setIndex] = useState(0);
  const tip = TIP_KEYS[index];
  const n = TIP_KEYS.length;
  const go = (d) => setIndex((i) => (i + d + n) % n);
  // arrows point the way the text reads
  const prevArrow = lang === "ar" ? "M9 6l6 6-6 6" : "M15 6l-6 6 6 6";
  const nextArrow = lang === "ar" ? "M15 6l-6 6 6 6" : "M9 6l6 6-6 6";

  if (!open) {
    return (
      <button className="tips-bubble" onClick={() => setOpen(true)} aria-label={t("tips.open")}>
        <Bulb size={18} />
        <span>{t("tips.short")}</span>
      </button>
    );
  }

  return (
    <aside className="tips" aria-label={t("tips.title")}>
      <div className="tips-top">
        <span className="tips-icon"><Bulb size={17} /></span>
        <div className="tips-heading">
          <strong>{t("tips.title")}</strong>
          <span>{t("tips.count").replace("{n}", index + 1).replace("{total}", n)}</span>
        </div>
        <button className="tips-x" onClick={() => setOpen(false)} aria-label={t("tips.close")}>
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round"><path d="M18 6 6 18M6 6l12 12" /></svg>
        </button>
      </div>

      <p key={index} className="tips-text">{t(tip.text)}</p>

      <div className="tips-tags">
        {tip.cats.map((c) => (
          <span key={c}>{t(c)}</span>
        ))}
      </div>

      <div className="tips-foot">
        <div className="tips-dots" aria-hidden="true">
          {TIP_KEYS.map((_, i) => (
            <i key={i} className={i === index ? "on" : ""} />
          ))}
        </div>
        <div className="tips-nav">
          <button type="button" onClick={() => go(-1)} aria-label={t("tips.prev")}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d={prevArrow} /></svg>
          </button>
          <button type="button" className="tips-next" onClick={() => go(1)}>
            {t("tips.nextShort")}
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d={nextArrow} /></svg>
          </button>
        </div>
      </div>
    </aside>
  );
}
