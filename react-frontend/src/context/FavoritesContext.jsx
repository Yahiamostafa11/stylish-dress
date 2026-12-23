import { createContext, useContext, useEffect, useRef, useState } from "react";
import { fbTrack } from "../lib/pixel";

const FavoritesContext = createContext(null);
const STORAGE_KEY = "styliiiish_favorites";

function loadFavorites() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.map(Number) : [];
  } catch {
    return [];
  }
}

export function FavoritesProvider({ children }) {
  const [favorites, setFavorites] = useState(loadFavorites);

  const latest = useRef(favorites);
  const storageOk = useRef(true);

  // Same as the cart: start from the saved list, so a tab opened earlier can't bring removed dresses back.
  useEffect(() => {
    const onStorage = (e) => {
      if (e.key !== STORAGE_KEY && e.key !== null) return;
      latest.current = loadFavorites();
      setFavorites(latest.current);
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  const toggleFavorite = (id) => {
    const numId = Number(id);
    if (!favorites.includes(numId)) fbTrack("AddToWishlist", { content_ids: [String(numId)], content_type: "product" });
    const saved = storageOk.current ? loadFavorites() : latest.current;
    const next = saved.includes(numId) ? saved.filter((f) => f !== numId) : [...saved, numId];
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      storageOk.current = false; // private mode / storage disabled: keep the list in memory only
    }
    latest.current = next;
    setFavorites(next);
  };

  const isFavorite = (id) => favorites.includes(Number(id));

  return (
    <FavoritesContext.Provider value={{ favorites, toggleFavorite, isFavorite }}>
      {children}
    </FavoritesContext.Provider>
  );
}

export function useFavorites() {
  const ctx = useContext(FavoritesContext);
  if (!ctx) throw new Error("useFavorites must be used within FavoritesProvider");
  return ctx;
}
