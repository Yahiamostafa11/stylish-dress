// Same rule as styCheckoutPhone() on the server: an Egyptian mobile, or an international number with + or 00.
export function validPhone(raw) {
  const phone = String(raw)
    .replace(/[٠-٩]/g, (d) => "٠١٢٣٤٥٦٧٨٩".indexOf(d))
    .replace(/[\s().-]+/g, "")
    .replace(/^00/, "+");
  return /^(?:\+?20|0)?1[0125]\d{8}$/.test(phone) || /^\+(?!20)[1-9]\d{7,14}$/.test(phone);
}
