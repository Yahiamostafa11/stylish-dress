import { createContext, useContext, useEffect, useState } from "react";
import { translations } from "../i18n/translations";
import { LANG_KEY, currentLang } from "../lib/lang";

const LanguageContext = createContext(null);

export function LanguageProvider({ children }) {
  // ?lang=ar|en (used by the mobile app's WebViews) wins over everything and is remembered.
  const [lang, setLangState] = useState(() => {
    const fromUrl = new URLSearchParams(window.location.search).get("lang");
    if (fromUrl === "ar" || fromUrl === "en") {
      try {
        localStorage.setItem(LANG_KEY, fromUrl);
      } catch {
        /* storage unavailable */
      }
      return fromUrl;
    }
    return currentLang();
  });

  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === "ar" ? "rtl" : "ltr";
  }, [lang]);

  const setLang = (next) => {
    setLangState(next);
    try {
      localStorage.setItem(LANG_KEY, next);
    } catch {
      // ignore write failures (private mode / storage disabled)
    }
  };

  const toggleLang = () => setLang(lang === "ar" ? "en" : "ar");

  const t = (key) => translations[lang]?.[key] ?? translations.ar[key] ?? key;

  return (
    <LanguageContext.Provider value={{ lang, setLang, toggleLang, t }}>
      {children}
    </LanguageContext.Provider>
  );
}

export function useLanguage() {
  const ctx = useContext(LanguageContext);
  if (!ctx) throw new Error("useLanguage must be used within LanguageProvider");
  return ctx;
}
