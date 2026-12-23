import React, { useState } from "react";
import "./App.css";
import handScanner from "./assets/hand-scanner.png";

function GoogleMark() {
  return <span className="google-mark" aria-hidden="true">G</span>;
}

function HandLogo() {
  return (
    <span className="brand-mark" aria-hidden="true">
      <svg viewBox="0 0 24 24" fill="none">
        <path d="M8.2 11V5.8a1.5 1.5 0 0 1 3 0v4.1-6a1.5 1.5 0 0 1 3 0v6.2-4.4a1.5 1.5 0 0 1 3 0v6-2.1a1.5 1.5 0 0 1 3 0v6.1c0 4.1-2.7 6.8-6.7 6.8h-1.1c-2.5 0-4.4-1.2-5.7-3.2L3.3 14a1.7 1.7 0 0 1 2.7-2.1l2.2 2.2" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"/>
      </svg>
    </span>
  );
}

function App() {
  const [language, setLanguage] = useState("EN");
  const [showPassword, setShowPassword] = useState(false);
  const [remember, setRemember] = useState(true);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");

  const isUrdu = language === "اردو";

  return (
    <main className={`login-page ${isUrdu ? "urdu-mode" : ""}`}>
      <section className="intro-panel">
        <header className="brand">
          <HandLogo />
          <span>SignSpeak<span className="brand-accent">PK</span></span>
        </header>

        <div className="visual-card">
          <div className="scanner-frame">
            <div className="scanner-topline">
              <span className="confidence"><HandLogo /> PSL · 96%</span>
              <span className="live"><i /> LIVE</span>
            </div>
            <img className="hand-scanner" src={handScanner} alt="Realistic hand with sign-language tracking landmarks" />
            <div className="language-flow" aria-label="Supported translation languages">
              <span className="flow-language">Urdu</span>
              <span className="flow-main">✋ &nbsp; PSL</span>
              <span className="flow-language"><b>EN</b> English</span>
            </div>
          </div>

          <div className="visual-bottom">
            <div className="translation-bubble">
              <span className="bubble-tag">PSL</span>
              <p>Hello, how are you?</p>
              <strong lang="ur" dir="rtl">ہیلو، آپ کیسے ہیں؟</strong>
            </div>
            <div className="voice-pill">
              <span className="waveform" aria-hidden="true"><i/><i/><i/><i/><i/></span>
              <span>Speaking in Urdu</span>
              <span className="mic" aria-hidden="true">●</span>
            </div>
          </div>
        </div>

        <div className="intro-copy">
          <h1>Pakistani Sign Language,<br />translated <em>both ways.</em></h1>
          <p>Sign, speak or type in Pakistani Sign Language, Urdu or English and be understood right in your browser.</p>
          <div className="feature-list">
            <span>⇄ &nbsp; PSL ↔ Urdu ↔ English</span>
            <span>♩ &nbsp; Live camera &amp; voice</span>
            <span>♧ &nbsp; Private by default</span>
          </div>
        </div>
      </section>

      <section className="form-panel">
        <div className="language-switch" aria-label="Choose interface language">
          <button className={language === "EN" ? "selected" : ""} onClick={() => setLanguage("EN")}>EN</button>
          <button className={language === "اردو" ? "selected" : ""} onClick={() => setLanguage("اردو")}>اردو</button>
        </div>

        <div className="form-content">
          <h2>{isUrdu ? "خوش آمدید" : "Welcome back"}</h2>
          <p className="subtitle">{isUrdu ? "اپنے ڈیش بورڈ میں جاری رکھنے کے لیے سائن اِن کریں۔" : "Sign in to continue to your dashboard."}</p>

          <div className="notice">
            <span className="info-icon">i</span>
            <span>{isUrdu ? "آپ کا سیشن غیر فعالیت کی وجہ سے ختم ہو گیا۔ دوبارہ سائن اِن کریں۔" : "Your session expired after inactivity. Please sign in again."}</span>
          </div>

          <button className="google-button" type="button">
            <GoogleMark /> Continue with Google
          </button>

          <div className="separator"><span />or use email<span /></div>

          <form onSubmit={(event) => { event.preventDefault(); alert("Connect this form to your authentication API."); }}>
            <label htmlFor="email">Email address</label>
            <input id="email" type="email" placeholder="you@example.com" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" required />

            <div className="password-heading">
              <label htmlFor="password">Password</label>
              <button type="button" className="text-button" onClick={() => alert("Connect this link to your password-reset flow.")}>Forgot password?</button>
            </div>
            <div className="password-wrap">
              <input id="password" type={showPassword ? "text" : "password"} placeholder="Enter your password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required />
              <button type="button" className="eye-button" aria-label={showPassword ? "Hide password" : "Show password"} onClick={() => setShowPassword(!showPassword)}>
                {showPassword ? "◉" : "◎"}
              </button>
            </div>

            <label className="remember-row">
              <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
              <span>Keep me signed in on this device</span>
            </label>

            <button className="sign-in-button" type="submit"><span>↪</span> Sign in</button>
          </form>

          <p className="signup-copy">New to SignSpeakPK? <button type="button" className="text-button" onClick={() => alert("Connect this link to your registration page.")}>Create an account</button></p>
        </div>
      </section>
    </main>
  );
}

export default App;
