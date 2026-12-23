import { Routes, Route, Navigate } from "react-router-dom";
import Header from "./components/Header";
import PageTracker from "./components/PageTracker";
import PageTitle from "./components/PageTitle";
import Footer from "./components/Footer";
import TipsWidget from "./components/TipsWidget";
import DiscoveryPopup from "./components/DiscoveryPopup";
import Home from "./pages/Home";
import Measurements from "./pages/Measurements";
import Shop from "./pages/Shop";
import Rent from "./pages/Rent";
import Marketplace from "./pages/Marketplace";
import AmnahiListing from "./pages/AmnahiListing";
import Sell from "./pages/Sell";
import About from "./pages/About";
import Contact from "./pages/Contact";
import Wishlist from "./pages/Wishlist";
import Login from "./pages/Login";
import Register from "./pages/Register";
import ForgotPassword from "./pages/ForgotPassword";
import Account from "./pages/Account";
import RequireAuth from "./components/RequireAuth";
import ConfirmEmail from "./pages/ConfirmEmail";
import Conversations from "./pages/Conversations";
import ConversationThread from "./pages/ConversationThread";
import Cart from "./pages/Cart";
import Checkout from "./pages/Checkout";
import ProductDetail from "./pages/ProductDetail";
import PrivacyPolicy from "./pages/PrivacyPolicy";
import TermsConditions from "./pages/TermsConditions";
import RefundPolicy from "./pages/RefundPolicy";
import ShippingPolicy from "./pages/ShippingPolicy";
import CookiePolicy from "./pages/CookiePolicy";
import MarketplacePolicy from "./pages/MarketplacePolicy";
import Faq from "./pages/Faq";
import Reviews from "./pages/Reviews";
import Play from "./pages/Play";
import NotFound from "./pages/NotFound";

export default function App() {
  return (
    <>
      <PageTracker />
      <PageTitle />
      <Header />
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/product/:id" element={<ProductDetail />} />
        <Route path="/order/:productId/measurements" element={<Measurements />} />
        <Route path="/shop" element={<Shop />} />
        <Route path="/rent" element={<Rent />} />
        <Route path="/marketplace" element={<Marketplace />} />
        <Route path="/amnahi" element={<Navigate to="/sell" replace />} />
        <Route path="/amnahi/:id" element={<AmnahiListing />} />
        <Route path="/sell" element={<Sell />} />
        <Route path="/about" element={<About />} />
        <Route path="/contact" element={<Contact />} />
        <Route path="/reviews" element={<Reviews />} />
        <Route path="/wishlist" element={<Wishlist />} />
        <Route path="/login" element={<Login />} />
        <Route path="/register" element={<Register />} />
        <Route path="/forgot-password" element={<ForgotPassword />} />
        <Route path="/confirm-email" element={<ConfirmEmail />} />
        <Route path="/account" element={<RequireAuth><Account /></RequireAuth>} />
        <Route path="/messages" element={<Conversations />} />
        <Route path="/messages/:id" element={<ConversationThread />} />
        <Route path="/cart" element={<Cart />} />
        <Route path="/checkout" element={<Checkout />} />
        <Route path="/privacy-policy" element={<PrivacyPolicy />} />
        <Route path="/terms-conditions" element={<TermsConditions />} />
        <Route path="/refund-policy" element={<RefundPolicy />} />
        <Route path="/shipping-policy" element={<ShippingPolicy />} />
        <Route path="/cookie-policy" element={<CookiePolicy />} />
        <Route path="/marketplace-policy" element={<MarketplacePolicy />} />
        <Route path="/faq" element={<Faq />} />
        {/* prototype: dress puzzle + studio (not linked yet) */}
        <Route path="/play" element={<Play />} />
        {/* new page? add its path to $react_routes in hybrid-router.php too, or it is served with status 404 */}
        <Route path="*" element={<NotFound />} />
      </Routes>
      <Footer />
      <TipsWidget />
      <DiscoveryPopup />
    </>
  );
}
