import { currentLang } from "../lib/lang";

const API_BASE = import.meta.env.VITE_API_BASE ?? "http://127.0.0.1:8000/api";
const TOKEN_KEY = "styliiiish_token";

function getToken() {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

async function handle(res) {
  if (!res.ok) {
    let message = `Request failed: ${res.status}`;
    try {
      const body = await res.json();
      if (body?.message) message = body.message;
    } catch {
      // ignore non-JSON error bodies
    }
    const error = new Error(message);
    error.status = res.status;
    throw error;
  }
  return res.json();
}

function get(path, { auth = false } = {}) {
  const headers = {};
  if (auth) headers.Authorization = `Bearer ${getToken() ?? ""}`;
  const sep = path.includes("?") ? "&" : "?";
  return fetch(`${API_BASE}${path}${sep}lang=${currentLang()}`, { headers }).then(handle);
}

function postJson(path, data, { auth = false } = {}) {
  const headers = { "Content-Type": "application/json" };
  if (auth) headers.Authorization = `Bearer ${getToken() ?? ""}`;
  const sep = path.includes("?") ? "&" : "?";
  return fetch(`${API_BASE}${path}${sep}lang=${currentLang()}`, {
    method: "POST",
    headers,
    body: JSON.stringify(data),
  }).then(handle);
}

function postForm(path, formData, { auth = false } = {}) {
  const headers = {};
  if (auth) headers.Authorization = `Bearer ${getToken() ?? ""}`;
  return fetch(`${API_BASE}${path}`, {
    method: "POST",
    headers,
    body: formData,
  }).then(handle);
}

// ---- catalog ----

// With `page` it returns { items, meta } (meta.has_more tells whether another page exists); without it, just the list.
export function fetchProducts({ search = "", category = "", size = "", minPrice = "", maxPrice = "", limit = 40, page = 0, offer = "", ids = null } = {}) {
  const params = new URLSearchParams();
  if (ids?.length) params.set("ids", ids.join(","));
  if (offer) params.set("offer", offer);
  if (search) params.set("search", search);
  if (category) params.set("category", category);
  if (size) params.set("size", size);
  if (minPrice) params.set("min_price", String(minPrice));
  if (maxPrice) params.set("max_price", String(maxPrice));
  if (limit) params.set("limit", String(limit));
  if (page) params.set("page", String(page));
  return get(`/products?${params.toString()}`).then((r) => (page ? { items: r.data, meta: r.meta } : r.data));
}

export function fetchSizes() {
  return get("/sizes").then((r) => r.data);
}

export function fetchPriceRange() {
  return get("/price-range").then((r) => r.data);
}

export function fetchProduct(id) {
  return get(`/products/${id}`).then((r) => r.data);
}

export function fetchCurrencyRates() {
  return get("/currency-rates");
}

export function fetchCategories() {
  return get("/categories").then((r) => r.data.filter((c) => c.count > 0)); // an empty category is a dead end
}

// ---- visit tracking (fire-and-forget; never blocks or breaks the page) ----

export function trackPageview(path) {
  try {
    const url = `${API_BASE}/track`;
    const body = JSON.stringify({ path });
    if (navigator.sendBeacon) {
      navigator.sendBeacon(url, new Blob([body], { type: "application/json" }));
    } else {
      fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body, keepalive: true }).catch(() => {});
    }
  } catch {
    // tracking must never affect the shopper
  }
}

// ---- auth ----

export function registerAccount({ name, email, password, phone }) {
  return postJson("/auth/register", { name, email, password, phone });
}

export function loginAccount({ email, password }) {
  return postJson("/auth/login", { email, password });
}

export function forgotPassword(email) {
  return postJson("/auth/forgot-password", { email });
}

export function resetPassword({ email, code, password }) {
  return postJson("/auth/reset-password", { email, code, password });
}

export function changePassword({ currentPassword, newPassword }) {
  return postJson("/account/password", { current_password: currentPassword, new_password: newPassword }, { auth: true });
}

export function requestEmailChange({ newEmail, currentPassword }) {
  return postJson("/account/email", { new_email: newEmail, current_password: currentPassword }, { auth: true });
}

export function confirmEmailChange(token) {
  return postJson("/account/email/confirm", { token });
}

export function fetchNotificationPrefs() {
  return get("/account/notifications", { auth: true }).then((r) => r.data);
}

export function saveNotificationPrefs(prefs) {
  return postJson("/account/notifications", prefs, { auth: true });
}

// True when the visitor is signed in to WordPress as the owner / a manager (same-domain cookie; never throws).
export function fetchManagerSession() {
  return fetch("/sty-session.php", { credentials: "same-origin", cache: "no-store" })
    .then((res) => (res.ok ? res.json() : { manager: false }))
    .then((data) => data?.manager === true)
    .catch(() => false);
}

// Ends this session on the server too (the token stops working). Never throws.
export function logoutSession() {
  if (!getToken()) return Promise.resolve();
  return postJson("/auth/logout", {}, { auth: true }).catch(() => {});
}

export function verifyEmail(token) {
  return postJson("/auth/verify-email", { token });
}

export function resendVerification() {
  return postJson("/auth/resend-verification", {}, { auth: true });
}

export function fetchMe() {
  return get("/auth/me", { auth: true }).then((r) => r.user);
}

// ---- amnahi ----

export function fetchAmnahiListings({ limit = 30, page = 0 } = {}) {
  const params = new URLSearchParams();
  if (limit) params.set("limit", String(limit));
  if (page) params.set("page", String(page));
  return get(`/amnahi/listings?${params.toString()}`).then((r) => (page ? { items: r.data, meta: r.meta } : r.data));
}

export function fetchAmnahiListing(id) {
  return get(`/amnahi/listings/${id}`, { auth: !!getToken() }).then((r) => r.data);
}

export function fetchMyAmnahiListings() {
  return get("/amnahi/mine", { auth: true }).then((r) => r.data);
}

export function createAmnahiListing({ title, description, price, dressType, images }) {
  const formData = new FormData();
  formData.append("title", title);
  formData.append("description", description ?? "");
  formData.append("price", price);
  formData.append("dress_type", dressType ?? "");
  images.forEach((file) => formData.append("images[]", file));
  return postForm("/amnahi/listings", formData, { auth: true }).then((r) => r.data);
}

export function expressInterest(listingId) {
  return postJson(`/amnahi/listings/${listingId}/interest`, {}, { auth: true }).then((r) => r.data);
}

// ---- reviews ----

// Contact-us form → emailed to the team (Reply-To = visitor email when given).
export function submitContact({ name, contact, message }) {
  return postJson("/contact", { name, contact, message });
}

export function submitReview({ name, message }) {
  return postJson("/reviews", { name, message });
}

// ---- checkout ----

// Shipping fee per governorate code, e.g. { EGC: 80 } (WooCommerce's shipping zones).
export function fetchShippingFees() {
  return get("/shipping-fees").then((r) => r.data);
}

// "paid" | "open" | "closed" for an order created here (its key proves it is hers).
export function fetchOrderState(orderId, orderKey) {
  return postJson("/order-status", { order_id: orderId, order_key: orderKey }).then((r) => r.state);
}

// Today's price and stock for each cart line, in the same order: [{ price, available, max }].
export function fetchCartCheck(items) {
  return postJson("/cart-check", {
    items: items.map((i) => ({ product_id: i.productId, variation_id: i.variationId ?? undefined })),
  }).then((r) => r.data);
}

export function submitCheckout({ customer, items, display_currency }) {
  return postJson("/checkout", { customer, items, display_currency }, { auth: !!getToken() });
}

// ---- chat ----

export function fetchConversations() {
  return get("/conversations", { auth: true }).then((r) => r.data);
}

export function fetchMessages(conversationId) {
  return get(`/conversations/${conversationId}/messages`, { auth: true });
}

export function sendMessage(conversationId, body) {
  return postJson(`/conversations/${conversationId}/messages`, { body }, { auth: true }).then((r) => r.data);
}

// /play game (signed-in): points, wardrobe and designs live on the account
export function fetchGame() {
  return get("/game", { auth: true });
}

export function startPuzzle(dressId, grid) {
  return postJson("/game/start", { dress_id: dressId, grid }, { auth: true });
}

export function solvePuzzle(dressId, grid) {
  return postJson("/game/solve", { dress_id: dressId, grid }, { auth: true });
}

export function saveGameDesign({ top, mid, skirt }) {
  return postJson("/game/design", { top, mid, skirt }, { auth: true });
}

// "design your dress": the rebuilt dress with a colour per piece ("" = original fabric)
export function saveBuildDesign(dressId, colors) {
  return postJson("/game/design", { kind: "build", dress_id: dressId, colors }, { auth: true });
}

// "design your dress" combos (pieces of different dresses worn together): numbered by parts/manifest.json "mixes"
export function startMix(mix) {
  return postJson("/game/start", { mix }, { auth: true });
}
export function solveMix(mix) {
  return postJson("/game/solve", { mix }, { auth: true });
}
export function saveMixDesign(mix, colors) {
  return postJson("/game/design", { kind: "build", mix, colors }, { auth: true });
}
