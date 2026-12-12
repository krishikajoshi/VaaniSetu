import { AudioLines, Building2, ClipboardCheck, HardHat, Languages, Mic, MessagesSquare } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { Shell } from "@/components/shell";
import { Waveform } from "@/components/ui";
import { languages } from "@/lib/domain";

const steps = [
  { Icon: Mic, title: "Describe the issue", detail: "Speak or type what happened and where. Add a photo and confirm the location before submitting." },
  { Icon: ClipboardCheck, title: "Review the evidence", detail: "A simulated officer checks the photo and can send a field team to investigate." },
  { Icon: MessagesSquare, title: "Follow the repair", detail: "Get updates as the team works and the officer reviews the completion report." },
];

export default function Home() {
  return (
    <Shell page="home">
      <section className="site-width hero">
        <div className="hero-copy">
          <p className="eyebrow"><span className="eyebrow-mark" /> Built for Bharat</p>
          <h1>Your city.<br /><em>Your voice.</em></h1>
          <p className="hero-lede">Report a civic issue in the language you speak. Follow what happens next from one place.</p>
          <div className="hero-actions">
            <Link href="/demo?role=citizen" className="button button-solid button-large"><Mic size={20} aria-hidden="true" /> Report an issue</Link>
            <a href="#how-it-works" className="button button-outline button-large">See how it works</a>
          </div>
          <p className="hero-footnote">Use fictional details to try the full reporting and repair workflow.</p>
          <p className="hero-footnote">Proudly built by Team Breaking Bad | Scaler School of Technology</p>
        </div>
        <figure className="hero-figure">
          <Image className="hero-photo" src="/neighborhood-voice.jpg" width={1440} height={960}
            alt="Illustration of a woman speaking into her phone on a residential street in India" preload unoptimized />
          <figcaption className="hero-caption">
            <span className="hero-caption-icon"><AudioLines size={24} aria-hidden="true" /></span>
            <span className="hero-caption-text"><strong>Speak. Verify. Resolve.</strong><span>A voice-first civic reporting demo</span></span>
            <Waveform />
          </figcaption>
        </figure>
      </section>

      <section className="language-strip" aria-label="Report languages">
        <div className="site-width language-inner">
          <span className="language-title"><Languages size={18} aria-hidden="true" /> Report in 7 languages</span>
          <ul className="language-list">
            {languages.map(({ code, native, name }) => <li key={code} lang={code} title={name}>{native}</li>)}
          </ul>
        </div>
      </section>

      <section className="site-width how-section" id="how-it-works" aria-labelledby="how-heading">
        <p className="eyebrow">How it works</p>
        <h2 id="how-heading" className="display-heading">From reporting to repair.</h2>
        <div className="how-grid">
          {steps.map(({ Icon, title, detail }) => (
            <article key={title} className="how-step">
              <span className="step-icon"><Icon size={23} aria-hidden="true" /></span>
              <h3>{title}</h3><p>{detail}</p>
            </article>
          ))}
        </div>
      </section>
      <section className="site-width officer-promo" aria-labelledby="officer-heading">
        <div className="promo-panel">
          <div>
            <p className="eyebrow">Officer demo</p>
            <h2 id="officer-heading" className="display-heading">See the other side of a report.</h2>
            <p>Review demo reports, send replies and update a case as a simulated officer.</p>
          </div>
          <div className="hero-actions">
            <Link className="button button-light button-large" href="/demo?role=officer"><Building2 size={18} aria-hidden="true" /> Open officer demo</Link>
            <Link className="button button-voice-outline button-large" href="/field"><HardHat size={18} aria-hidden="true" /> Field operations</Link>
          </div>
        </div>
      </section>
    </Shell>
  );
}