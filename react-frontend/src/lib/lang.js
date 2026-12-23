export const LANG_KEY = "styliiiish_lang";

// Time zones of the Arab League countries: these visitors start in Arabic. The device knows its time zone
// instantly, so the page opens in the right language instead of switching after a network lookup.
const ARAB_TIME_ZONES = new Set([
  "Africa/Cairo", "Egypt", "Asia/Riyadh", "Asia/Dubai", "Asia/Kuwait", "Asia/Qatar", "Asia/Bahrain", "Asia/Muscat",
  "Asia/Amman", "Asia/Beirut", "Asia/Damascus", "Asia/Baghdad", "Asia/Aden", "Asia/Gaza", "Asia/Hebron",
  "Africa/Casablanca", "Africa/El_Aaiun", "Africa/Algiers", "Africa/Tunis", "Africa/Tripoli", "Libya",
  "Africa/Khartoum", "Africa/Nouakchott", "Africa/Djibouti", "Africa/Mogadishu", "Indian/Comoro",
]);

function detect() {
  let zone = "";
  try {
    zone = Intl.DateTimeFormat().resolvedOptions().timeZone || "";
  } catch {
    // very old browser: fall through to its language
  }
  if (ARAB_TIME_ZONES.has(zone)) return "ar";
  return (navigator.language || "").toLowerCase().startsWith("ar") ? "ar" : "en";
}

// Her own choice wins; otherwise the detected language. Also used for the API's ?lang=, so texts and data match.
export function currentLang() {
  try {
    const saved = localStorage.getItem(LANG_KEY);
    if (saved === "ar" || saved === "en") return saved;
  } catch {
    // storage unavailable
  }
  return detect();
}
