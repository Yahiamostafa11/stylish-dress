import { useEffect } from "react";
import { useLocation } from "react-router-dom";
import { useLanguage } from "../context/LanguageContext";

const HOME = ["Styliiiish | شراء وإيجار فساتين سواريه في مصر", "Styliiiish | Buy & Rent Evening Dresses in Egypt"];
// First path segment → [Arabic, English]. The product page sets its own title once the dress is loaded.
const TITLES = {
  product: ["تفاصيل الفستان", "Dress Details"],
  order: ["المقاسات", "Measurements"],
  shop: ["كل الفساتين", "All Dresses"],
  rent: ["إيجار فساتين", "Rent a Dress"],
  marketplace: ["فساتين للبيع من العميلات", "Pre-loved Dresses"],
  amnahi: ["فستان للبيع", "Dress for Sale"],
  sell: ["بيعي فستانك", "Sell Your Dress"],
  about: ["من نحن", "About Us"],
  contact: ["تواصلي معنا", "Contact Us"],
  reviews: ["آراء العميلات", "Customer Reviews"],
  wishlist: ["المفضلة", "Wishlist"],
  login: ["تسجيل الدخول", "Sign In"],
  register: ["إنشاء حساب", "Create Account"],
  "forgot-password": ["استعادة كلمة السر", "Reset Password"],
  "confirm-email": ["تأكيد البريد الإلكتروني", "Confirm Email"],
  account: ["حسابي", "My Account"],
  messages: ["الرسائل", "Messages"],
  cart: ["سلة المشتريات", "Shopping Cart"],
  checkout: ["إتمام الطلب", "Checkout"],
  "privacy-policy": ["سياسة الخصوصية", "Privacy Policy"],
  "terms-conditions": ["الشروط والأحكام", "Terms & Conditions"],
  "refund-policy": ["سياسة الاسترجاع والاستبدال", "Refund & Return Policy"],
  "shipping-policy": ["سياسة الشحن والتوصيل", "Shipping & Delivery Policy"],
  "cookie-policy": ["سياسة ملفات الارتباط", "Cookie Policy"],
  "marketplace-policy": ["سياسة الماركت بليس", "Marketplace Policy"],
  faq: ["الأسئلة الشائعة", "FAQ"],
  play: ["العبي واكسبي", "Play & Win"],
};

export default function PageTitle() {
  const { pathname } = useLocation();
  const { lang } = useLanguage();

  useEffect(() => {
    const i = lang === "ar" ? 0 : 1;
    const title = TITLES[pathname.split("/")[1]];
    document.title = title ? `${title[i]} | Styliiiish` : HOME[i];
  }, [pathname, lang]);

  return null;
}
