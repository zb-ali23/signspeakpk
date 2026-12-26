import { useState } from "react";
import { ArrowRight, ArrowRightLeft, BookOpen, Check, ClipboardCheck, History, Keyboard, Layers, Mic, Plus, ScanFace, Settings2, ShieldCheck, Type, Video } from "lucide-react";
import { Link } from "react-router-dom";
import { Segmented } from "./FormControls.jsx";
import camera from "../assets/landing-step-camera.webp";
import hands from "../assets/landing-step-sign.webp";
import speech from "../assets/landing-step-read.webp";
import couple from "../assets/login-signing-couple.webp";

export const landingLinks = [
  ["features", "Features"], ["how-it-works", "How it works"], ["accessibility", "Accessibility"], ["faq", "FAQ"],
];

const features = [
  [ScanFace, "Live Recognition", "Read supported signs as text.", "green"],
  [Type, "Text to Sign", "Watch the avatar play reviewed signs.", "blue"],
  [Mic, "Voice to Sign", "Review your speech transcript before signing.", "purple"],
  [Video, "Video Calling", "Connect with captions where available.", "peach"],
  [BookOpen, "Sign Vocabulary", "Browse Pakistani Sign Language entries.", "amber"],
  [ArrowRightLeft, "Bilingual Support", "Switch between English and Urdu.", "teal"],
];

const directions = [
  { value: "recognize", label: "Sign to Text", steps: [
    [camera, "Enable your camera", "Allow camera access in Live Recognition."],
    [hands, "Sign a phrase", "Make supported PSL signs in front of the camera."],
    [speech, "Read or listen", "Read the translated text or play it aloud when speech is available."],
  ] },
  { value: "sign", label: "Text or Voice to Sign", steps: [
    [Keyboard, "Type or speak", "Enter a message in Urdu or English."],
    [ClipboardCheck, "Review your message", "Check your text or edit the voice transcript."],
    [hands, "Watch the avatar", "Play reviewed signs for supported parts of your message."],
  ] },
];

const questions = [
  ["Which PSL signs are supported?", "Support varies by feature and release. Open the sign vocabulary to see available entries and which have a reviewed avatar animation."],
  ["Can I use SignSpeakPK on my phone?", "Yes. SignSpeakPK adapts to mobile screens. Camera, microphone and avatar features depend on your browser, device and service availability."],
  ["Does it support Urdu?", "Yes. You can switch the interface to Urdu with a right-to-left layout, and use Urdu or English for supported translation features."],
  ["Is my camera footage stored?", "SignSpeakPK does not save camera footage. Live Recognition sends sampled images to its configured service with your consent. Video calls share your stream with the other participant."],
  ["How does the avatar work?", "The avatar plays released, reviewed PSL animations for supported words and phrases. You can pause, replay or change the playback speed when an animation is available."],
  ["Do I need an account?", "You can browse this page and play its greetings without signing in. An account is required for the communication tools and account preferences."],
];

function Checklist({ items, t, reveal = false }) {
  return <ul className="landing-checklist">{items.map(item => (
    <li key={item} data-landing-enter={reveal ? "" : undefined}><Check size={20} aria-hidden="true" />{t(item)}</li>
  ))}</ul>;
}

export default function LandingSections({ t, startPath, startLabel, textToSign, language }) {
  const [direction, setDirection] = useState(directions[0].value);
  const stepNumber = new Intl.NumberFormat(language);
  return (
    <>
      <section className="landing-section landing-features" id="features" tabIndex={-1} aria-labelledby="landing-feature-title">
        <div className="landing-frame">
          <div className="landing-section-heading" data-landing-reveal data-landing-enter>
            <h2 id="landing-feature-title">{t("Explore our features")}</h2>
            <p>{t("Tools for two-way communication with Pakistani Sign Language, text and voice.")}</p>
          </div>
          <div className="landing-feature-grid">
            {features.map(([Icon, title, description, tone]) => (
              <article className="card landing-feature-card" data-tone={tone} key={title} data-landing-reveal data-landing-enter>
                <span className="landing-feature-icon"><Icon size={22} aria-hidden="true" /></span>
                <div><h3>{t(title)}</h3><p>{t(description)}</p></div>
              </article>
            ))}
          </div>
        </div>
      </section>
      <section className="landing-section landing-how" id="how-it-works" tabIndex={-1} aria-labelledby="landing-how-title">
        <div className="landing-frame">
          <div className="landing-section-heading" data-landing-reveal data-landing-enter>
            <h2 id="landing-how-title">{t("How it works")}</h2>
            <p>{t("See how SignSpeakPK helps you communicate in both directions.")}</p>
          </div>
          <div className="landing-direction" data-direction={direction}>
            <Segmented label={t("Translation direction")} value={direction} onChange={setDirection}
              options={directions.map(({ value, label }) => ({ value, label: t(label) }))} />
          </div>
          <div className="landing-step-panels">
            {directions.map(({ value, label, steps }) => (
              <ol className="landing-steps" key={value} aria-label={t(label)} aria-hidden={value !== direction}>
                {steps.map(([Art, title, description], index) => (
                  <li className="landing-step" key={title} data-landing-reveal data-landing-enter="scale">
                    {typeof Art === "string"
                      ? <span className="landing-step-art" aria-hidden="true">
                          <img src={Art} width="480" height="320" alt="" loading="lazy" decoding="async" />
                          {Art === speech && <bdi className="landing-step-sample" lang={language}>{language === "ur" ? "سلام" : "Hello"}</bdi>}
                        </span>
                      : <span className="landing-step-symbol" aria-hidden="true"><Art size={64} strokeWidth={1.55} /></span>}
                    <div className="landing-step-copy">
                      <span className="landing-step-number" aria-hidden="true">{stepNumber.format(index + 1)}</span>
                      <div><h3>{t(title)}</h3><p>{t(description)}</p></div>
                    </div>
                    {index < steps.length - 1 && (
                      <svg className="landing-step-arrow flip-rtl" viewBox="0 0 40 16" width="40" height="16" aria-hidden="true">
                        <path d="M1 8h34" strokeDasharray="4 4" />
                        <path d="m32 3 5 5-5 5" strokeLinecap="round" strokeLinejoin="round" />
                      </svg>
                    )}
                  </li>
                ))}
              </ol>
            ))}
          </div>
        </div>
      </section>
      <section className="landing-section landing-avatar" aria-labelledby="landing-avatar-title">
        <div className="landing-frame landing-split">
          <figure className="landing-avatar-preview" data-landing-reveal data-landing-enter="start">
            <div className="landing-laptop">
              <img src="/landing-avatar-preview.webp" width="1200" height="712" alt={t("Static preview of the SignSpeakPK avatar")} loading="lazy" decoding="async" />
            </div>
          </figure>
          <div data-landing-reveal>
            <h2 id="landing-avatar-title" data-landing-enter="end">{t("Meet our signing avatar")}</h2>
            <p data-landing-enter="end">{t("Watch reviewed Pakistani Sign Language animations as they become available.")}</p>
            <Checklist t={t} reveal items={["Adjust playback speed", "Pause and replay signs", "Type in Urdu or English"]} />
            <Link className="btn btn-primary landing-avatar-link" data-landing-enter {...textToSign}>
              {t("Explore Text to Sign")}<ArrowRight size={18} className="flip-rtl" aria-hidden="true" />
            </Link>
          </div>
        </div>
      </section>
      <section className="landing-section landing-accessibility" id="accessibility" tabIndex={-1} aria-labelledby="landing-access-title">
        <div className="landing-frame">
          <div className="landing-split">
            <div data-landing-reveal>
              <h2 id="landing-access-title" data-landing-enter="start">{t("Built for accessibility")}</h2>
              <p data-landing-enter="start">{t("Choose how you read, watch and navigate the app.")}</p>
              <Checklist t={t} reveal items={["Captions in supported calls", "Adjustable text size", "High contrast and reduced motion", "Urdu right-to-left support"]} />
            </div>
            <img className="landing-access-art" src={couple} width="1400" height="959" loading="lazy" decoding="async" alt="" data-landing-reveal data-landing-enter="end" />
          </div>
          <section className="landing-privacy" id="privacy" tabIndex={-1} aria-labelledby="landing-privacy-title" data-landing-reveal>
            <h3 id="landing-privacy-title" data-landing-enter><ShieldCheck size={27} aria-hidden="true" />{t("Your privacy matters")}</h3>
            <ul>
              <li data-landing-enter><History size={19} aria-hidden="true" />{t("History off by default")}</li>
              <li data-landing-enter><Settings2 size={19} aria-hidden="true" />{t("You control device permissions")}</li>
              <li data-landing-enter><Layers size={19} aria-hidden="true" />{t("Consent for optional cloud AI")}</li>
            </ul>
          </section>
        </div>
      </section>
      <section className="landing-section landing-faq" id="faq" tabIndex={-1} aria-labelledby="landing-faq-title">
        <div className="landing-frame">
          <div className="landing-section-heading" data-landing-reveal data-landing-enter>
            <h2 id="landing-faq-title">{t("Frequently asked questions")}</h2>
            <p>{t("Quick answers about using SignSpeakPK.")}</p>
          </div>
          <div className="landing-faq-list">{questions.map(([question, answer]) => (
            <details key={question} data-landing-reveal data-landing-enter>
              <summary>{t(question)}<Plus size={20} aria-hidden="true" /></summary>
              <p>{t(answer)}</p>
            </details>
          ))}</div>
        </div>
      </section>
      <section className="landing-cta" aria-labelledby="landing-cta-title">
        <div className="landing-frame" data-landing-reveal data-landing-enter>
          <h2 id="landing-cta-title">{t("Ready to start communicating?")}</h2>
          <Link className="btn" to={startPath}>{startLabel}<ArrowRight size={18} className="flip-rtl" aria-hidden="true" /></Link>
        </div>
      </section>
    </>
  );
}
