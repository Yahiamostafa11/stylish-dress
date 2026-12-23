// Accepted range of each body measurement, in cm. Deliberately wide: they only stop typing mistakes
// (negative numbers, inches typed as cm). TODO: replace with the tailoring team's own limits.
export const FIELDS = [
  { key: "chest", example: 96, min: 60, max: 180 },
  { key: "waist", example: 78, min: 45, max: 170 },
  { key: "hips", example: 104, min: 60, max: 190 },
  { key: "shoulderWidth", example: 39, min: 25, max: 65 },
  { key: "upperArm", example: 31, min: 15, max: 70 },
  { key: "sleeveLength", example: 58, min: 10, max: 85 },
  { key: "wrist", example: 17, min: 10, max: 35 },
  { key: "shoulderToWaist", example: 42, min: 25, max: 65 },
  { key: "dressLength", example: 145, min: 60, max: 190 },
  { key: "bodyLength", example: 168, min: 120, max: 210 },
  { key: "heelHeight", example: 5, min: 0, max: 20 },
];

const round1 = (n) => Math.round(n * 10) / 10;

export function convert(n, from, to) {
  if (from === to) return n;
  return round1(from === "cm" ? n / 2.54 : n * 2.54);
}

// entry = { raw, unit } exactly as she typed it, so switching units back and forth never drifts.
export function shown(entry, unit) {
  if (entry.raw === "" || entry.unit === unit) return entry.raw;
  const n = Number(entry.raw);
  return Number.isFinite(n) ? String(convert(n, entry.unit, unit)) : "";
}

export function isValid(field, entry) {
  if (String(entry.raw).trim() === "") return false;
  const n = Number(entry.raw);
  if (!Number.isFinite(n)) return false;
  const cm = entry.unit === "cm" ? n : n * 2.54;
  return cm >= field.min - 0.05 && cm <= field.max + 0.05;
}
