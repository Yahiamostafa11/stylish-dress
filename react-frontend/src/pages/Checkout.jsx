import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { fetchShippingFees, submitCheckout } from "../api/client";
import { GOVERNORATES } from "../config/governorates";
import { useCart } from "../context/CartContext";
import { useLanguage } from "../context/LanguageContext";
import { useAuth } from "../context/AuthContext";
import { useCurrency, CurrencyButton } from "../context/CurrencyContext";
import { fbTrack } from "../lib/pixel";
import { validPhone } from "../lib/phone";
import { canReuse, fingerprint, savePendingOrder } from "../lib/pendingOrder";

export default function Checkout() {
  const { t, lang } = useLanguage();
  const cur = useCurrency();
  const navigate = useNavigate();
  const { items, subtotal, settlePendingOrder, refreshCart, blocked } = useCart();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const { user } = useAuth();

  const [form, setForm] = useState({
    name: user?.name ?? "",
    email: user?.email ?? "",
    phone: "",
    address_1: "",
    state: "",
    city: "",
    country: "EG",
  });
  const [status, setStatus] = useState("idle"); // idle | placing | redirecting | paid | error
  const [error, setError] = useState("");
  const [paidId, setPaidId] = useState(null);
  const busy = useRef(false);
  const [phoneBad, setPhoneBad] = useState(false);

  useEffect(() => {
    refreshCart();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per visit
  }, []);

  // Back button from the payment page can restore this page as it was left: let her use the form again.
  useEffect(() => {
    const onShow = (e) => e.persisted && setStatus("idle");
    window.addEventListener("pageshow", onShow);
    return () => window.removeEventListener("pageshow", onShow);
  }, []);

  // Meta Pixel: once per visit to the checkout page, with what is in the cart.
  const initSent = useRef(false);
  useEffect(() => {
    if (initSent.current || items.length === 0) return;
    initSent.current = true;
    fbTrack("InitiateCheckout", {
      content_ids: items.map((i) => String(i.productId)),
      content_type: "product",
      num_items: items.reduce((n, i) => n + i.quantity, 0),
      value: subtotal,
      currency: "EGP",
    });
  }, [items, subtotal]);

  // null = not loaded (or failed): the fee is then shown on the payment page. The server always works out the real one.
  const [fees, setFees] = useState(null);
  useEffect(() => {
    fetchShippingFees().then(setFees).catch(() => {});
  }, []);
  const shipping = form.state && typeof fees?.[form.state] === "number" ? fees[form.state] : null;
  const total = subtotal + (shipping ?? 0);
  const shippingText = !form.state ? t("checkout.shippingPick") : shipping === null ? t("checkout.shippingLater") : shipping === 0 ? t("checkout.shippingFree") : cur.egp(shipping);

  const setField = (key, value) => setForm((f) => ({ ...f, [key]: value }));

  if (status === "paid") {
    return (
      <div className="wrap page">
        <div className="page-head">
          <h1>{t("checkout.title")}</h1>
          <p className="page-sub" role="status">{t("checkout.alreadyPaid").replace("{id}", paidId)}</p>
        </div>
        <div style={{ textAlign: "center" }}>
          <Link className="btn btn-rose" to="/shop">{t("cart.browseCta")}</Link>
        </div>
      </div>
    );
  }

  if (items.length === 0 && status === "idle") {
    return (
      <div className="wrap page">
        <div className="page-head">
          <h1>{t("checkout.title")}</h1>
          <p className="page-sub">{t("checkout.emptyCart")}</p>
        </div>
        <div style={{ textAlign: "center" }}>
          <Link className="btn btn-rose" to="/shop">{t("cart.browseCta")}</Link>
        </div>
      </div>
    );
  }

  // Prices shown in another currency: she confirms the card is charged in EGP before anything is created.
  const handleSubmit = (e) => {
    e.preventDefault();
    if (!validPhone(form.phone)) {
      setPhoneBad(true);
      document.getElementById("co-phone")?.focus();
      return;
    }
    if (cur.isForeign) {
      setConfirmOpen(true);
      return;
    }
    placeOrder();
  };

  const placeOrder = async () => {
    if (busy.current) return; // two clicks before the button is disabled
    busy.current = true;
    setConfirmOpen(false);
    setStatus("placing");
    setError("");
    try {
      const payload = {
        customer: form,
        items: items.map((item) => ({
          product_id: item.productId,
          variation_id: item.variationId ?? undefined,
          quantity: item.quantity,
          price: item.price ?? undefined,
          measurements: item.measurements ?? undefined,
          custom_size: item.sizeType === "custom" ? true : undefined,
          notes: item.notes ?? undefined,
        })),
        display_currency: cur.isForeign ? cur.currency : undefined,
      };
      const sig = fingerprint([payload, total]);
      const { state, order: last } = await settlePendingOrder();
      if (state === "paid") {
        setPaidId(last.id);
        setStatus("paid");
        return;
      }
      // Same cart and address, order still unpaid: back to that order's payment page.
      if (state === "open" && canReuse(last, sig)) {
        setStatus("redirecting");
        window.location.href = last.payUrl;
        return;
      }
      const result = await submitCheckout(payload);
      if (!result.pay_url) {
        throw new Error("no pay_url");
      }
      fbTrack("AddPaymentInfo", { value: subtotal, currency: "EGP", content_ids: items.map((i) => String(i.productId)), content_type: "product" });
      setStatus("redirecting");
      savePendingOrder({ id: result.order_id, key: result.order_key, payUrl: result.pay_url, sig, cartItemIds: items.map((i) => i.cartItemId) });
      window.location.href = result.pay_url;
    } catch (err) {
      setStatus("error");
      setError(err.message || t("checkout.error"));
      if (err.status === 409) refreshCart(); // sold out or a new price: show it
    } finally {
      busy.current = false;
    }
  };

  if (status === "redirecting") {
    return (
      <div className="wrap page">
        <p style={{ textAlign: "center", color: "var(--muted-500)" }}>{t("checkout.redirecting")}</p>
      </div>
    );
  }

  return (
    <div className="wrap page">
      <div className="page-head">
        <span className="story-eyebrow">{t("checkout.eyebrow")}</span>
        <h1>{t("checkout.title")}</h1>
        <p className="page-sub">{t("checkout.subtitle")}</p>
      </div>

      <div className="order-card checkout-layout">
        <form className="checkout-form" onSubmit={handleSubmit}>
          <div className="field-grid">
            <div className="field">
              <label><i>*</i>{t("checkout.nameLabel")}</label>
              <div className="input-wrap">
                <input required value={form.name} onChange={(e) => setField("name", e.target.value)} />
              </div>
            </div>
            <div className="field">
              <label><i>*</i>{t("checkout.emailLabel")}</label>
              <div className="input-wrap">
                <input required type="email" value={form.email} onChange={(e) => setField("email", e.target.value)} />
              </div>
            </div>
            <div className={`field${phoneBad ? " has-error" : ""}`}>
              <label htmlFor="co-phone"><i>*</i>{t("checkout.phoneLabel")}</label>
              <div className="input-wrap">
                <input
                  id="co-phone"
                  required
                  type="tel"
                  autoComplete="tel"
                  value={form.phone}
                  onChange={(e) => {
                    setField("phone", e.target.value);
                    if (phoneBad) setPhoneBad(!validPhone(e.target.value));
                  }}
                  onBlur={() => setPhoneBad(form.phone !== "" && !validPhone(form.phone))}
                  aria-invalid={phoneBad || undefined}
                  aria-describedby={phoneBad ? "co-phone-err" : undefined}
                />
              </div>
              {phoneBad && <p className="field-error" id="co-phone-err" role="alert">{t("checkout.phoneError")}</p>}
            </div>
            <div className="field">
              <label htmlFor="co-state"><i>*</i>{t("checkout.stateLabel")}</label>
              <div className="input-wrap">
                <select id="co-state" required value={form.state} onChange={(e) => setField("state", e.target.value)}>
                  <option value="">{t("checkout.statePlaceholder")}</option>
                  {GOVERNORATES.map(([code, ar, en]) => <option key={code} value={code}>{lang === "ar" ? ar : en}</option>)}
                </select>
              </div>
            </div>
            <div className="field">
              <label><i>*</i>{t("checkout.cityLabel")}</label>
              <div className="input-wrap">
                <input required value={form.city} onChange={(e) => setField("city", e.target.value)} />
              </div>
            </div>
            <div className="field" style={{ gridColumn: "1 / -1" }}>
              <label><i>*</i>{t("checkout.addressLabel")}</label>
              <div className="input-wrap">
                <input required value={form.address_1} onChange={(e) => setField("address_1", e.target.value)} />
              </div>
            </div>
          </div>

          {status === "error" && (
            <p style={{ color: "var(--rose-600)", fontSize: 13, marginBottom: 14 }}>{error}</p>
          )}

          {blocked && (
            <p className="field-error" role="alert" style={{ marginBottom: 14 }}>
              {t("checkout.blocked")} <Link to="/cart">{t("cart.title")}</Link>
            </p>
          )}

          <button className="btn btn-rose" style={{ width: "100%" }} disabled={status === "placing" || blocked}>
            {status === "placing" ? t("checkout.placing") : t("checkout.placeOrder")}
          </button>
        </form>

        <aside className="checkout-summary">
          <h3>{t("checkout.orderSummary")}</h3>
          {items.map((item) => (
            <div className="checkout-summary-row" key={item.cartItemId}>
              <span>
                {item.name} × {item.quantity}
                {item.priceWas != null && <small className="field-error" style={{ display: "block" }}>{t("cart.priceChanged").replace("{old}", cur.egp(item.priceWas))}</small>}
              </span>
              <strong>
                {cur.egp((item.price || 0) * item.quantity)}
                {cur.isForeign && <small className="cur-approx">{cur.show((item.price || 0) * item.quantity)}</small>}
              </strong>
            </div>
          ))}
          <div className="checkout-summary-row">
            <span>{t("checkout.subtotal")}</span>
            <strong>{cur.egp(subtotal)}</strong>
          </div>
          <div className="checkout-summary-row">
            <span>{t("checkout.shipping")}</span>
            <strong>{shippingText}</strong>
          </div>
          <div className="checkout-summary-row checkout-summary-total">
            <span>{t("currency.totalCharged")}</span>
            <strong>
              {cur.egp(total)}
              {cur.isForeign && <small className="cur-approx">{cur.show(total)}</small>}
            </strong>
          </div>
          <div className="cur-line">
            <CurrencyButton />
            <span>{t("currency.chargedIn")}</span>
          </div>
          {cur.isForeign && cur.updated && (
            <p className="cur-rate">
              {t("currency.rateLine")
                .replace("{cur}", cur.currency)
                .replace("{rate}", (1 / cur.rate).toLocaleString("en-US", { maximumFractionDigits: 4 }))
                .replace("{date}", new Date(cur.updated * 1000).toLocaleDateString(lang === "ar" ? "ar-EG-u-nu-latn" : "en-GB", { day: "numeric", month: "short", year: "numeric" }))}
            </p>
          )}
        </aside>
      </div>

      {confirmOpen && (
        <div className="cur-overlay" onMouseDown={(e) => e.target === e.currentTarget && setConfirmOpen(false)}>
          <div className="cur-dialog cur-confirm" role="alertdialog" aria-modal="true" aria-labelledby="cur-confirm-title">
            <h3 id="cur-confirm-title">{t("currency.confirmTitle")}</h3>
            <p className="cur-confirm-body">
              {t("currency.confirmBody").replace("{approx}", cur.show(total).replace("≈ ", "")).replace("{egp}", cur.egp(total))}
            </p>
            <div className="cur-confirm-sum">
              <div><span>{t("currency.totalCharged")}</span><strong>{cur.egp(total)}</strong></div>
              <div><span>{cur.currency}</span><strong>{cur.show(total)}</strong></div>
            </div>
            <p className="cur-confirm-bank">{t("currency.confirmBank")}</p>
            <p className="cur-confirm-q">{t("currency.confirmQuestion")}</p>
            <div className="cur-confirm-actions">
              <button type="button" className="btn btn-rose" onClick={placeOrder} autoFocus>{t("currency.confirmContinue")}</button>
              <button type="button" className="btn btn-outline" onClick={() => { setConfirmOpen(false); navigate(-1); }}>{t("currency.confirmBack")}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
