import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { changePassword, fetchGame, fetchNotificationPrefs, requestEmailChange, resendVerification, saveNotificationPrefs } from "../api/client";
import { useAuth } from "../context/AuthContext";
import { useLanguage } from "../context/LanguageContext";
import PasswordField from "../components/PasswordField";

const msgStyle = (ok) => ({ color: ok ? "var(--mint-700, #3d6b5c)" : "var(--rose-600)", fontSize: 12.5, margin: "8px 0" });

function GameCard() {
  const { t } = useLanguage();
  const [game, setGame] = useState(null);
  useEffect(() => {
    fetchGame().then(setGame).catch(() => setGame({ points: 0, solved: [], wardrobe: [] }));
  }, []);
  return (
    <div className="order-card game-card">
      <div className="game-card-top">
        <span className="game-card-icon" aria-hidden="true">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M12 3 9.5 8.5 4 9.3l4 3.9-.9 5.5L12 16l4.9 2.7-.9-5.5 4-3.9-5.5-.8z" /></svg>
        </span>
        <div>
          <h2>{t("game.myPoints")}</h2>
          <p>{t("game.soon")}</p>
        </div>
        <b className="game-card-points">{game ? game.points : "…"}</b>
      </div>
      {game && (
        <p className="game-card-stats">
          {t("game.stats").replace("{puzzles}", game.solved.length).replace("{dresses}", game.wardrobe.length)}
        </p>
      )}
      <Link to="/play" className="btn btn-outline" style={{ width: "100%", textAlign: "center" }}>{t("game.play")}</Link>
    </div>
  );
}

function SecureBanner({ next, onSkip }) {
  const { t } = useLanguage();
  return (
    <div className="secure-banner" role="status">
      <span className="secure-icon" aria-hidden="true">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d="M12 3 4.5 6v5.5c0 4.6 3.2 8.4 7.5 9.5 4.3-1.1 7.5-4.9 7.5-9.5V6z" /><path d="m9 12 2 2 4-4" /></svg>
      </span>
      <div>
        <strong>{t("secure.title")}</strong>
        <p>{t("secure.body")}</p>
        <button type="button" className="secure-skip" onClick={onSkip}>{next ? t("secure.later") : t("secure.dismiss")}</button>
      </div>
    </div>
  );
}

function PasswordCard({ onDone, highlight }) {
  const { token, login, user } = useAuth();
  const { t } = useLanguage();
  const [form, setForm] = useState({ current: "", next: "", confirm: "" });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);

  const setField = (k, v) => setForm((f) => ({ ...f, [k]: v }));

  const onSubmit = async (e) => {
    e.preventDefault();
    setMsg(null);
    if (form.next !== form.confirm) {
      setMsg({ ok: false, text: t("reset.mismatch") });
      return;
    }
    setBusy(true);
    try {
      const res = await changePassword({ currentPassword: form.current, newPassword: form.next });
      login(res.token ?? token, res.user ?? user);
      setForm({ current: "", next: "", confirm: "" });
      setMsg({ ok: true, text: t("account.passwordDone") });
      onDone?.();
    } catch (err) {
      setMsg({ ok: false, text: err.message || t("account.error") });
    } finally {
      setBusy(false);
    }
  };

  return (
    <form id="password-card" className={`order-card${highlight ? " card-highlight" : ""}`} onSubmit={onSubmit}>
      <h2 style={{ fontSize: 16, margin: "0 0 16px" }}>{t("account.passwordTitle")}</h2>
      <div className="field" style={{ marginBottom: 14 }}>
        <label><i>*</i>{t("account.currentPassword")}</label>
        <PasswordField required value={form.current} onChange={(e) => setField("current", e.target.value)} />
      </div>
      <div className="field" style={{ marginBottom: 14 }}>
        <label><i>*</i>{t("reset.newPassword")}</label>
        <PasswordField required minLength={8} value={form.next} onChange={(e) => setField("next", e.target.value)} />
      </div>
      <div className="field" style={{ marginBottom: 6 }}>
        <label><i>*</i>{t("reset.confirm")}</label>
        <PasswordField required minLength={8} value={form.confirm} onChange={(e) => setField("confirm", e.target.value)} />
      </div>
      {msg && <p style={msgStyle(msg.ok)}>{msg.text}</p>}
      <button className="btn btn-rose" style={{ width: "100%", marginTop: 8 }} type="submit" disabled={busy}>
        {busy ? t("reset.saving") : t("account.passwordSubmit")}
      </button>
    </form>
  );
}

function EmailCard() {
  const { user } = useAuth();
  const { t } = useLanguage();
  const [form, setForm] = useState({ email: "", password: "" });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);

  const setField = (k, v) => setForm((f) => ({ ...f, [k]: v }));

  const onSubmit = async (e) => {
    e.preventDefault();
    setMsg(null);
    setBusy(true);
    try {
      await requestEmailChange({ newEmail: form.email, currentPassword: form.password });
      setMsg({ ok: true, text: t("account.emailSent") });
      setForm({ email: "", password: "" });
    } catch (err) {
      setMsg({ ok: false, text: err.message || t("account.error") });
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="order-card" onSubmit={onSubmit}>
      <h2 style={{ fontSize: 16, margin: "0 0 6px" }}>{t("account.emailTitle")}</h2>
      <p style={{ fontSize: 12.5, color: "var(--muted-500)", margin: "0 0 16px" }}>
        {t("account.emailCurrent")} <strong dir="ltr">{user?.email}</strong>
      </p>
      <div className="field" style={{ marginBottom: 14 }}>
        <label><i>*</i>{t("account.newEmail")}</label>
        <input required type="email" value={form.email} onChange={(e) => setField("email", e.target.value)} />
      </div>
      <div className="field" style={{ marginBottom: 6 }}>
        <label><i>*</i>{t("account.currentPassword")}</label>
        <PasswordField required value={form.password} onChange={(e) => setField("password", e.target.value)} />
      </div>
      {msg && <p style={msgStyle(msg.ok)}>{msg.text}</p>}
      <button className="btn btn-rose" style={{ width: "100%", marginTop: 8 }} type="submit" disabled={busy}>
        {busy ? t("forgot.sending") : t("account.emailSubmit")}
      </button>
    </form>
  );
}

function WhatsappCard() {
  const { t, lang } = useLanguage();
  const [form, setForm] = useState({ phone: "", enabled: true });
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);

  useEffect(() => {
    fetchNotificationPrefs()
      .then((p) => setForm({ phone: p.phone || "", enabled: p.whatsapp_enabled }))
      .catch(() => {})
      .finally(() => setLoaded(true));
  }, []);

  const onSubmit = async (e) => {
    e.preventDefault();
    setMsg(null);
    setBusy(true);
    try {
      await saveNotificationPrefs({ phone: form.phone, whatsapp_enabled: form.enabled, language: lang });
      setMsg({ ok: true, text: t("account.waDone") });
    } catch (err) {
      setMsg({ ok: false, text: err.message || t("account.error") });
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="order-card" onSubmit={onSubmit}>
      <h2 style={{ fontSize: 16, margin: "0 0 6px" }}>{t("account.waTitle")}</h2>
      <p style={{ fontSize: 12.5, color: "var(--muted-500)", margin: "0 0 16px" }}>{t("account.waHint")}</p>
      <div className="field" style={{ marginBottom: 14 }}>
        <label>{t("register.phone")}</label>
        <input type="tel" dir="ltr" disabled={!loaded} value={form.phone} onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))} />
      </div>
      <label style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 13.5 }}>
        <input type="checkbox" checked={form.enabled} onChange={(e) => setForm((f) => ({ ...f, enabled: e.target.checked }))} />
        {t("account.waEnable")}
      </label>
      {msg && <p style={msgStyle(msg.ok)}>{msg.text}</p>}
      <button className="btn btn-rose" style={{ width: "100%", marginTop: 8 }} type="submit" disabled={busy || !loaded}>
        {busy ? t("reset.saving") : t("account.waSave")}
      </button>
    </form>
  );
}

// Shown until she clicks the sign-up confirmation link (new accounts only).
function VerifyBanner() {
  const { t } = useLanguage();
  const [state, setState] = useState("idle");
  const resend = async () => {
    setState("busy");
    try {
      await resendVerification();
      setState("sent");
    } catch {
      setState("error");
    }
  };
  return (
    <div className="order-card" style={{ borderColor: "var(--rose-600)" }}>
      <p style={{ margin: "0 0 10px", fontSize: 13.5 }}>{t("verify.banner")}</p>
      {state === "sent" ? (
        <p style={msgStyle(true)}>{t("verify.sent")}</p>
      ) : (
        <button type="button" className="btn btn-outline" onClick={resend} disabled={state === "busy"}>{t("verify.resend")}</button>
      )}
      {state === "error" && <p style={msgStyle(false)}>{t("account.error")}</p>}
    </div>
  );
}

export default function Account() {
  const { user, logout } = useAuth();
  const { t } = useLanguage();
  const navigate = useNavigate();
  // set at sign-in when her password is shorter than 8 characters (value = where she was going)
  const [weakNext, setWeakNext] = useState(() => sessionStorage.getItem("sty_weak_pw"));
  useEffect(() => {
    if (weakNext !== null) document.getElementById("password-card")?.scrollIntoView({ block: "center" });
  }, [weakNext]);
  const clearWeak = () => {
    sessionStorage.removeItem("sty_weak_pw");
    setWeakNext(null);
  };
  const skipWeak = () => {
    const next = weakNext;
    clearWeak();
    if (next && next !== "/account") navigate(next, { replace: true });
  };

  const onLogout = () => {
    logout();
    navigate("/", { replace: true });
  };

  return (
    <div className="wrap page">
      <div className="page-head">
        <span className="story-eyebrow">{t("account.eyebrow")}</span>
        <h1>{user?.name || t("account.title")}</h1>
        <p className="page-sub" dir="ltr">{user?.email}</p>
      </div>

      <div style={{ display: "grid", gap: 20, maxWidth: 440, margin: "0 auto 28px" }}>
        {weakNext !== null && <SecureBanner next={weakNext && weakNext !== "/account" ? weakNext : ""} onSkip={skipWeak} />}
        {user?.email_verified === false && <VerifyBanner />}
        <GameCard />
        <PasswordCard highlight={weakNext !== null} onDone={clearWeak} />
        <EmailCard />
        <WhatsappCard />
        <div style={{ display: "flex", gap: 10 }}>
          <Link to="/messages" className="btn btn-outline" style={{ flex: 1, textAlign: "center" }}>{t("header.messages")}</Link>
          <button type="button" className="btn btn-outline" style={{ flex: 1 }} onClick={onLogout}>{t("header.logout")}</button>
        </div>
      </div>
    </div>
  );
}
