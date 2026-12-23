import { useEffect } from "react";
import { Link } from "react-router-dom";
import { useLanguage } from "../context/LanguageContext";

// kind "page": no such address. kind "product": the dress was removed or the number is wrong.
export default function NotFound({ kind = "page" }) {
  const { t } = useLanguage();
  const title = t(`notFound.${kind}Title`);

  useEffect(() => {
    document.title = `${title} | Styliiiish`;
  }, [title]);

  return (
    <div className="wrap page">
      <div className="page-head">
        <h1>{title}</h1>
        <p className="page-sub">{t(`notFound.${kind}Body`)}</p>
      </div>
      <div style={{ display: "flex", gap: 10, justifyContent: "center", flexWrap: "wrap" }}>
        <Link className="btn btn-rose" to="/shop">{t("cart.browseCta")}</Link>
        <Link className="btn btn-outline" to="/">{t("nav.home")}</Link>
      </div>
    </div>
  );
}
