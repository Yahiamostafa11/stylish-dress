// Meta Pixel for the media buyer (base code is in index.html). Every call is fire-and-forget:
// tracking must never break the page. content_ids = WooCommerce product id, same as the Facebook catalog.
export const META_PIXEL_ID = "1174407955432554";

// Meta's standard loader, run from the bundle (the site CSP blocks inline scripts).
(function loadPixel(w, d) {
  if (typeof w === "undefined" || w.fbq) return;
  if (!/(^|\.)styliiiish\.com$/.test(w.location.hostname)) return; // local previews must not reach the real pixel
  const n = (w.fbq = function () {
    n.callMethod ? n.callMethod.apply(n, arguments) : n.queue.push(arguments);
  });
  if (!w._fbq) w._fbq = n;
  n.push = n;
  n.loaded = true;
  n.version = "2.0";
  n.queue = [];
  const t = d.createElement("script");
  t.async = true;
  t.src = "https://connect.facebook.net/en_US/fbevents.js";
  d.head.appendChild(t);
  w.fbq("init", META_PIXEL_ID);
})(typeof window !== "undefined" ? window : undefined, typeof document !== "undefined" ? document : undefined);

export function fbTrack(event, params) {
  try {
    if (typeof window !== "undefined" && typeof window.fbq === "function") {
      window.fbq("trackSingle", META_PIXEL_ID, event, params || {});
    }
  } catch {
    // ignore
  }
}

export const productParams = (id, price, name, extra = {}) => ({
  content_ids: [String(id)],
  content_type: "product",
  content_name: name || undefined,
  value: Number(price) || 0,
  currency: "EGP",
  ...extra,
});
