import { useEffect, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { fetchProduct } from "../api/client";
import { useLanguage } from "../context/LanguageContext";
import { useCart } from "../context/CartContext";
import { useCurrency } from "../context/CurrencyContext";
import { FIELDS, convert, isValid, shown } from "../lib/measurements";

const STEP_KEYS = ["measurements.step1", "measurements.step2", "measurements.step3"];

export default function Measurements() {
  const { t } = useLanguage();
  const cur = useCurrency();
  const navigate = useNavigate();
  const { addItem } = useCart();
  const { productId } = useParams();
  const [params] = useSearchParams();
  const [product, setProduct] = useState(null);
  const [status, setStatus] = useState("loading");

  useEffect(() => {
    let cancelled = false;
    setStatus("loading");
    fetchProduct(productId)
      .then((data) => {
        if (!cancelled) {
          setProduct(data);
          setStatus("ready");
        }
      })
      .catch(() => {
        if (!cancelled) setStatus("error");
      });
    return () => {
      cancelled = true;
    };
  }, [productId]);

  // Products sold in several "offers" (e.g. Rent / New) carry the chosen offer from the product page.
  const offers = product?.offers ?? [];
  const offer = offers.length ? offers.find((o) => o.slug === params.get("offer")) ?? offers[0] : null;
  // Ready sizes: the offer's own size variations when there are offers, else the product's flat list.
  const sizeOptions = offer ? offer.variations.filter((v) => v.label) : product?.sizes ?? [];
  const hasReadySizes = sizeOptions.length > 0;
  // A custom-measurements line is still booked on a variation of the chosen offer so it is charged the right price.
  const offerVariation = offer ? offer.variations.find((v) => v.in_stock && v.price === offer.price) ?? offer.variations[0] : null;
  const choices = offer ? offer.variations : sizeOptions;
  const soldOut = choices.length > 0 && !choices.some((v) => v.in_stock);
  const [sizeType, setSizeType] = useState("custom");
  const [selectedVariationId, setSelectedVariationId] = useState(null);
  const [unit, setUnit] = useState("cm");
  const [values, setValues] = useState(
    Object.fromEntries(FIELDS.map((f) => [f.key, { raw: "", unit: "cm" }]))
  );
  const [touched, setTouched] = useState({}); // fields she has left: only those show an error
  const [guideOpen, setGuideOpen] = useState(false);
  const [notes, setNotes] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [askConfirm, setAskConfirm] = useState(false); // she pressed "add" without ticking the review box

  useEffect(() => {
    if (sizeOptions.length) {
      setSizeType("ready");
      setSelectedVariationId(sizeOptions.find((s) => s.in_stock)?.variation_id ?? null);
    } else {
      setSizeType("custom");
      setSelectedVariationId(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [product, offer?.slug]);

  const setField = (key, val) => setValues((v) => ({ ...v, [key]: { raw: val, unit } }));
  const selectedSize = sizeOptions.find((s) => s.variation_id === selectedVariationId);

  const unitLabel = unit === "cm" ? t("measurements.unitCm") : t("measurements.unitIn");
  const hasErrors = sizeType === "custom" && FIELDS.some((f) => touched[f.key] && !isValid(f, values[f.key]));

  const handleAddToCart = () => {
    if (soldOut || (sizeType === "ready" && !selectedSize?.in_stock)) return;
    if (sizeType === "custom") {
      const firstBad = FIELDS.find((f) => !isValid(f, values[f.key]));
      if (firstBad) {
        setTouched(Object.fromEntries(FIELDS.map((f) => [f.key, true])));
        document.getElementById(`m-${firstBad.key}`)?.focus();
        return;
      }
    }
    if (!confirmed) {
      setAskConfirm(true);
      document.getElementById("m-confirm")?.focus();
      return;
    }
    const measurements =
      sizeType === "custom"
        ? Object.fromEntries(FIELDS.map((f) => [t(`measurements.field.${f.key}`), `${shown(values[f.key], unit)} ${unitLabel}`]))
        : { [t("measurements.sizeLabel")]: selectedSize?.label };

    const customOnOffer = sizeType === "custom" && offerVariation;
    addItem({
      productId: product.id,
      variationId: sizeType === "ready" ? selectedVariationId : customOnOffer ? offerVariation.variation_id : null,
      name: offer ? `${product.name} (${offer.label})` : product.name,
      image: product.image,
      price:
        sizeType === "ready" && selectedSize?.price != null
          ? selectedSize.price
          : offer?.price ?? product.price,
      measurements,
      sizeType,
      unit,
      notes,
    });
    navigate("/cart");
  };

  if (status === "loading") {
    return <div className="wrap"><p style={{ textAlign: "center", color: "var(--muted-500)" }}>{t("measurements.loading")}</p></div>;
  }

  if (status === "error" || !product) {
    return <div className="wrap"><p style={{ textAlign: "center", color: "var(--rose-600)" }}>{t("measurements.error")}</p></div>;
  }

  return (
    <div className="wrap">
      <div className="wiz-head">
        {STEP_KEYS.map((key, i) => (
          <div key={key} style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <div className={`wiz-step ${i === 1 ? "active" : i === 0 ? "done" : ""}`}>
              <b>{i + 1}</b>
              {t(key)}
            </div>
            {i < STEP_KEYS.length - 1 && <span className="wiz-line" />}
          </div>
        ))}
      </div>

      <div className="order-card">
        <div className="item-card">
          <div className="item-thumb">
            {product.image && (
              <img src={product.image} alt={product.name} style={{ width: "100%", height: "100%", objectFit: "cover" }} />
            )}
          </div>
          <div className="item-info">
            <h4>{product.name}</h4>
            <p>{product.short_description || product.description?.slice(0, 80)}</p>
            {offer && (
              <p className="offer-picked">
                <b>{cur.show(offer.price)}</b> ({offer.label})
              </p>
            )}
            {product.on_sale && <span className="tag" style={{ position: "static", display: "inline-block" }}>{t("measurements.onSale")}</span>}
          </div>
        </div>

        <div className="seg">
          {hasReadySizes && (
            <button className={sizeType === "ready" ? "on" : ""} onClick={() => setSizeType("ready")}>{t("measurements.readySize")}</button>
          )}
          <button className={sizeType === "custom" ? "on" : ""} onClick={() => setSizeType("custom")}>{t("measurements.customSize")}</button>
        </div>

        {sizeType === "ready" ? (
          <div className="size-picker">
            {sizeOptions.map((s) => (
              <button
                key={s.variation_id}
                type="button"
                className={`size-chip${selectedVariationId === s.variation_id ? " on" : ""}`}
                disabled={!s.in_stock}
                onClick={() => setSelectedVariationId(s.variation_id)}
              >
                {s.label}
                {!s.in_stock && <i>{t("measurements.outOfStock")}</i>}
              </button>
            ))}
          </div>
        ) : (
          <>
            <div className="unit-row">
              <span>{t("measurements.unitLabel")}</span>
              <div className="unit-toggle">
                <button className={unit === "cm" ? "on" : ""} onClick={() => setUnit("cm")}>{t("measurements.unitCm")}</button>
                <button className={unit === "in" ? "on" : ""} onClick={() => setUnit("in")}>{t("measurements.unitIn")}</button>
              </div>
            </div>

            <div className="guide-box">
              <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="#3F7160" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="8" width="18" height="8" rx="2" /><path d="M7 8v3M11 8v3M15 8v3" /></svg>
              <p>{t("measurements.guideText")}</p>
              <button type="button" aria-expanded={guideOpen} aria-controls="measure-guide" onClick={() => setGuideOpen((o) => !o)}>
                {t("measurements.guideLink")}
              </button>
            </div>
            {guideOpen && (
              <div className="measure-guide" id="measure-guide">
                <p>{t("measurements.guideIntro")}</p>
                <dl>
                  {FIELDS.map((f) => (
                    <div key={f.key}>
                      <dt>{t(`measurements.field.${f.key}`)}</dt>
                      <dd>{t(`measurements.guide.${f.key}`)}</dd>
                    </div>
                  ))}
                </dl>
              </div>
            )}

            <div className="field-grid">
              {FIELDS.map((f) => {
                const bad = touched[f.key] && !isValid(f, values[f.key]);
                return (
                  <div className={`field${bad ? " has-error" : ""}`} key={f.key}>
                    <label htmlFor={`m-${f.key}`}><i>*</i>{t(`measurements.field.${f.key}`)}</label>
                    <div className="input-wrap">
                      <input
                        id={`m-${f.key}`}
                        type="number"
                        inputMode="decimal"
                        step="any"
                        min="0"
                        placeholder={t("measurements.example").replace("{n}", convert(f.example, "cm", unit))}
                        value={shown(values[f.key], unit)}
                        onChange={(e) => setField(f.key, e.target.value)}
                        onBlur={() => setTouched((v) => ({ ...v, [f.key]: true }))}
                        aria-invalid={bad || undefined}
                        aria-describedby={bad ? `m-${f.key}-err` : undefined}
                      />
                      <span className="unit">{unitLabel}</span>
                    </div>
                    {bad && (
                      <p className="field-error" id={`m-${f.key}-err`}>
                        {t("measurements.rangeError")
                          .replace("{min}", convert(f.min, "cm", unit))
                          .replace("{max}", convert(f.max, "cm", unit))
                          .replace("{unit}", unitLabel)}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          </>
        )}

        <div className="field">
          <label>{t("measurements.notesLabel")}</label>
          <textarea value={notes} onChange={(e) => setNotes(e.target.value)} placeholder={t("measurements.notesPlaceholder")} />
        </div>

        <label className="check-row">
          <input id="m-confirm" type="checkbox" aria-describedby={askConfirm && !confirmed ? "m-confirm-err" : undefined} checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />
          {t("measurements.confirmCheck")}
        </label>

        {askConfirm && !confirmed && <p className="field-error" id="m-confirm-err" role="alert">{t("measurements.confirmFirst")}</p>}
        {soldOut && <p className="field-error" role="alert">{t("measurements.soldOut")}</p>}
        {hasErrors && <p className="field-error" role="alert">{t("measurements.fixErrors")}</p>}

        <button className="btn btn-rose" style={{ width: "100%" }} disabled={soldOut} onClick={handleAddToCart}>
          {t("measurements.reviewOrder")}
          <svg className="dir-arrow" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round"><path d="M19 12H5M11 18l-6-6 6-6" /></svg>
        </button>

        <div className="note-box">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#3F7160" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="9" /><path d="M12 8h.01M11 12h1v4h1" /></svg>
          {t("measurements.demoNote")}
        </div>
      </div>
    </div>
  );
}
