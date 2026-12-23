import { fetchOrderState } from "../api/client";

// The order she was last sent to pay for. The cart stays until that order is really paid; going back and
// trying again with the same cart reopens the same order instead of creating a second one.
const KEY = "styliiiish_pending_order";
const REUSE_MS = 24 * 3600 * 1000;
const FORGET_MS = 14 * REUSE_MS;

export function loadPendingOrder() {
  try {
    const p = JSON.parse(localStorage.getItem(KEY) || "null");
    return p?.id && p.key && Date.now() - p.at < FORGET_MS ? p : null;
  } catch {
    return null;
  }
}

export function savePendingOrder(order) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...order, at: Date.now() }));
  } catch {
    // storage unavailable: the cart is only in memory then, nothing to keep in step
  }
}

export function forgetPendingOrder() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // storage unavailable
  }
}

// "paid" | "open" (can still be paid) | "closed" (cancelled) | "unknown" (couldn't check)
export function pendingOrderState(p) {
  return fetchOrderState(p.id, p.key).catch(() => "unknown");
}

export const canReuse = (p, sig) => p.sig === sig && Date.now() - p.at < REUSE_MS && String(p.payUrl).startsWith("https://");

// Fingerprint of the cart + address, so her details are not stored a second time.
export function fingerprint(value) {
  const s = JSON.stringify(value);
  let a = 5381;
  let b = 52711;
  for (let i = 0; i < s.length; i++) {
    a = (a * 33) ^ s.charCodeAt(i);
    b = (b * 31) ^ s.charCodeAt(i);
  }
  return `${s.length}-${(a >>> 0).toString(36)}${(b >>> 0).toString(36)}`;
}
