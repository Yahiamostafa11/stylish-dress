// Meta Pixel for the media buyer (base code is in index.html). Every call is fire-and-forget:
// tracking must never break the page. content_ids = WooCommerce product id, same as the Facebook catalog.
export const META_PIXEL_ID = "1174407955432554";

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
