import { createContext, useContext, useEffect, useRef, useState } from "react";
import { fbTrack, productParams } from "../lib/pixel";
import { forgetPendingOrder, loadPendingOrder, pendingOrderState } from "../lib/pendingOrder";

const CartContext = createContext(null);
const STORAGE_KEY = "styliiiish_cart";

function loadCart() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function CartProvider({ children }) {
  const [items, setItems] = useState(loadCart);

  const latest = useRef(items);
  const storageOk = useRef(true);

  // Every tab shares one saved cart. Changes start from the saved copy, not from this tab's memory: a tab
  // opened earlier would otherwise write its old cart back and bring removed dresses with it.
  const commit = (change) => {
    const next = change(storageOk.current ? loadCart() : latest.current);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      storageOk.current = false; // private mode / storage disabled: keep the cart in memory only
    }
    latest.current = next;
    setItems(next);
  };

  // Another tab changed the cart: show the same thing here.
  useEffect(() => {
    const onStorage = (e) => {
      if (e.key !== STORAGE_KEY && e.key !== null) return;
      latest.current = loadCart();
      setItems(latest.current);
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  const addItem = ({ productId, variationId = null, name, image, price, quantity = 1, measurements = null, sizeType = null, unit = null, notes = "" }) => {
    const cartItemId = `${productId}-${Date.now()}`;
    fbTrack("AddToCart", productParams(productId, (Number(price) || 0) * quantity, name, { num_items: quantity }));
    commit((prev) => [
      ...prev,
      { cartItemId, productId, variationId, name, image, price, quantity, measurements, sizeType, unit, notes },
    ]);
    return cartItemId;
  };

  const removeItem = (cartItemId) => {
    commit((prev) => prev.filter((item) => item.cartItemId !== cartItemId));
  };

  const updateQuantity = (cartItemId, quantity) => {
    const qty = Math.max(1, Number(quantity) || 1);
    commit((prev) => prev.map((item) => (item.cartItemId === cartItemId ? { ...item, quantity: qty } : item)));
  };

  // Looks up the order she was last sent to pay for. Paid: its dresses leave the cart (anything added since stays).
  const settlePendingOrder = async () => {
    const order = loadPendingOrder();
    if (!order) return { state: "none" };
    const state = await pendingOrderState(order);
    if (state === "paid") commit((prev) => prev.filter((item) => !order.cartItemIds.includes(item.cartItemId)));
    if (state === "paid" || state === "closed") forgetPendingOrder();
    return { state, order };
  };

  // Back on the site after the payment page: a fresh load, or the browser's Back button (page restored from memory).
  useEffect(() => {
    settlePendingOrder();
    const onShow = (e) => e.persisted && settlePendingOrder();
    window.addEventListener("pageshow", onShow);
    return () => window.removeEventListener("pageshow", onShow);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once; works on the saved cart, not on this render's
  }, []);

  const count = items.reduce((sum, item) => sum + item.quantity, 0);
  const subtotal = items.reduce((sum, item) => sum + (Number(item.price) || 0) * item.quantity, 0);

  return (
    <CartContext.Provider value={{ items, addItem, removeItem, updateQuantity, settlePendingOrder, count, subtotal }}>
      {children}
    </CartContext.Provider>
  );
}

export function useCart() {
  const ctx = useContext(CartContext);
  if (!ctx) throw new Error("useCart must be used within CartProvider");
  return ctx;
}
