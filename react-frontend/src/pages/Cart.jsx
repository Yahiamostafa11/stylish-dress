import { useEffect } from "react";
import { Link } from "react-router-dom";
import { useCart } from "../context/CartContext";
import { useLanguage } from "../context/LanguageContext";
import { useCurrency } from "../context/CurrencyContext";

export default function Cart() {
  const { t } = useLanguage();
  const cur = useCurrency();
  const { items, removeItem, updateQuantity, refreshCart, blocked, subtotal } = useCart();

  useEffect(() => {
    refreshCart();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per visit
  }, []);

  return (
    <div className="wrap page">
      <div className="page-head">
        <span className="story-eyebrow">{t("cart.eyebrow")}</span>
        <h1>{t("cart.title")}</h1>
        <p className="page-sub">{t("cart.subtitle")}</p>
      </div>

      {items.length === 0 ? (
        <div className="cart-empty">
          <p className="page-sub">{t("cart.empty")}</p>
          <Link className="btn btn-rose" to="/shop">{t("cart.browseCta")}</Link>
        </div>
      ) : (
        <div className="order-card">
          {items.map((item) => (
            <div className="cart-item" key={item.cartItemId}>
              <div className="item-thumb">
                {item.image && <img src={item.image} alt={item.name} style={{ width: "100%", height: "100%", objectFit: "cover" }} />}
              </div>
              <div className="item-info cart-item-info">
                <h4>{item.name}</h4>
                {item.measurements && (
                  <p className="cart-item-meta">
                    {Object.entries(item.measurements).map(([label, value]) => `${label}: ${value}`).join(" · ")}
                  </p>
                )}
                {item.notes && <p className="cart-item-meta">{t("cart.notes")}: {item.notes}</p>}
                {item.price != null && (
                  <strong className="cart-item-price">{cur.show(item.price)}</strong>
                )}
                {item.priceWas != null && (
                  <p className="field-error">{t("cart.priceChanged").replace("{old}", cur.show(item.priceWas))}</p>
                )}
                {item.gone ? (
                  <p className="field-error" role="alert">{t("cart.gone")}</p>
                ) : item.max != null && item.quantity > item.max ? (
                  <p className="field-error" role="alert">{t("cart.onlyLeft").replace("{n}", item.max)}</p>
                ) : null}
              </div>
              <div className="cart-qty">
                <button type="button" onClick={() => updateQuantity(item.cartItemId, item.quantity - 1)} aria-label="-">−</button>
                <span>{item.quantity}</span>
                <button type="button" onClick={() => updateQuantity(item.cartItemId, item.quantity + 1)} disabled={item.quantity >= Math.min(item.max ?? 20, 20)} aria-label="+">+</button>
              </div>
              <button type="button" className="cart-remove" onClick={() => removeItem(item.cartItemId)}>
                {t("cart.remove")}
              </button>
            </div>
          ))}

          <div className="cart-summary">
            <span>{t("cart.subtotal")}</span>
            <strong>{cur.show(subtotal)}</strong>
          </div>
          <p className="cart-ship-note">{t("cart.shippingNote")}</p>

          {blocked ? (
            <button type="button" className="btn btn-rose" style={{ width: "100%" }} disabled>{t("cart.checkoutCta")}</button>
          ) : (
            <Link className="btn btn-rose" style={{ width: "100%" }} to="/checkout">
              {t("cart.checkoutCta")}
            </Link>
          )}
        </div>
      )}
    </div>
  );
}
