import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { fetchProduct } from "../api/client";
import { useFavorites } from "../context/FavoritesContext";
import { useLanguage } from "../context/LanguageContext";
import NotFound from "./NotFound";
import DressGlyph from "../components/DressGlyph";
import { useCurrency, CurrencyButton } from "../context/CurrencyContext";
import { fbTrack, productParams } from "../lib/pixel";

export default function ProductDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { t, lang } = useLanguage();
  const cur = useCurrency();
  const { isFavorite, toggleFavorite } = useFavorites();

  const [product, setProduct] = useState(null);
  const [status, setStatus] = useState("loading");
  const [activeImage, setActiveImage] = useState(0);
  const [offerSlug, setOfferSlug] = useState(null);

  useEffect(() => {
    let cancelled = false;
    setStatus("loading");
    fetchProduct(id)
      .then((data) => {
        if (!cancelled) {
          setProduct(data);
          if (data) fbTrack("ViewContent", productParams(data.id, data.price, data.name));
          setActiveImage(0);
          setOfferSlug(data?.offers?.[0]?.slug ?? null);
          setStatus("ready");
        }
      })
      .catch((err) => {
        if (!cancelled) setStatus(err.status === 404 ? "missing" : "error");
      });
    return () => {
      cancelled = true;
    };
  }, [id, lang]);

  useEffect(() => {
    if (product?.name) {
      document.title = lang === "ar" ? `${product.name} | فساتين Styliiiish في مصر` : `${product.name} | Styliiiish Dresses in Egypt`;
    }
  }, [product, lang]);

  if (status === "loading") {
    return <div className="wrap page"><p className="state-msg">{t("product.detailLoading")}</p></div>;
  }
  if (status === "missing") return <NotFound kind="product" />;
  if (status === "error" || !product) {
    return <div className="wrap page"><p className="state-msg error">{t("product.detailError")}</p></div>;
  }

  const images = [product.image, ...(product.gallery || [])].filter(Boolean);
  const favored = isFavorite(product.id);
  const offers = product.offers ?? [];
  const hasOffers = offers.length > 0;
  const selectedOffer = offers.find((o) => o.slug === offerSlug) ?? offers[0];

  return (
    <div className="wrap page">
      <div className="contact-grid">
        <div>
          <div className="item-thumb" style={{ width: "100%", height: 460, marginBottom: 10 }}>
            {images[activeImage] ? (
              <img src={images[activeImage]} alt={product.name} style={{ width: "100%", height: "100%", objectFit: "contain" }} />
            ) : (
              <DressGlyph width={140} height={200} />
            )}
          </div>
          {images.length > 1 && (
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              {images.map((img, i) => (
                <button
                  key={img}
                  onClick={() => setActiveImage(i)}
                  style={{
                    width: 64, height: 64, borderRadius: 8, overflow: "hidden", padding: 0,
                    border: i === activeImage ? "2px solid var(--rose-600)" : "1px solid var(--line)",
                    cursor: "pointer", background: "#fff",
                  }}
                >
                  <img src={img} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} />
                </button>
              ))}
            </div>
          )}
        </div>

        <div>
          {product.on_sale && <span className="story-eyebrow">{t("product.onSale")}</span>}
          <h1 style={{ fontSize: 26, color: "var(--ink-900)", margin: "6px 0 10px" }}>{product.name}</h1>

          {hasOffers ? (
            <div className="offer-list" role="radiogroup" aria-label={t("product.chooseOffer")}>
              {offers.map((o) => (
                <button
                  key={o.slug}
                  type="button"
                  role="radio"
                  aria-checked={selectedOffer?.slug === o.slug}
                  className={`offer-opt${selectedOffer?.slug === o.slug ? " on" : ""}${o.in_stock ? "" : " out"}`}
                  onClick={() => setOfferSlug(o.slug)}
                >
                  <span className="offer-price">{cur.show(o.price)}</span>
                  <span className="offer-label">({o.label})</span>
                  {!o.in_stock && <i>{t("measurements.outOfStock")}</i>}
                </button>
              ))}
            </div>
          ) : (
            <p style={{ display: "flex", alignItems: "baseline", gap: 10, margin: "0 0 16px" }}>
              <strong style={{ fontSize: 22, fontWeight: 700, color: "var(--rose-600)" }}>
                {cur.show(product.price)}
              </strong>
              {product.on_sale && product.regular_price != null && (
                <span style={{ fontSize: 14, color: "var(--muted-500)", textDecoration: "line-through" }}>
                  {cur.show(product.regular_price)}
                </span>
              )}
            </p>
          )}
          <div className="cur-line">
            <CurrencyButton />
            <span>{cur.isForeign ? `${t("currency.approx")} · ${cur.egp(selectedOffer?.price ?? product.price)}` : t("currency.chargedIn")}</span>
          </div>

          <p className="page-sub" style={{ textAlign: "start", marginBottom: 24 }}>
            {product.description || product.short_description}
          </p>

          <div style={{ display: "flex", gap: 10 }}>
            <button className="btn btn-rose" style={{ flex: 1 }} onClick={() => navigate(`/order/${product.id}/measurements${selectedOffer ? `?offer=${encodeURIComponent(selectedOffer.slug)}` : ""}`)}>
              {t("product.startOrder")}
            </button>
            <button
              className={`fav${favored ? " fav-on" : ""}`}
              style={{ position: "static", width: 46, height: 46 }}
              aria-label={favored ? t("product.removeFav") : t("product.addFav")}
              onClick={() => toggleFavorite(product.id)}
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill={favored ? "#BA5D70" : "none"} stroke="#BA5D70" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M19 14c1.5-1.5 2.5-3.2 2.5-5A5 5 0 0 0 12 6.5 5 5 0 0 0 2.5 9c0 1.8 1 3.5 2.5 5l7 7z" /></svg>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
