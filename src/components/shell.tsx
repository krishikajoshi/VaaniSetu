import { AudioLines, Building2, CircleHelp, HardHat, House, Mic } from "lucide-react";
import Link from "next/link";
import { messagesFor } from "@/lib/intake/locales";
import type { LanguageCode } from "@/lib/domain";
import type { ReactNode } from "react";

export function Brand() {
  return (
    <Link href="/" className="brand" aria-label="VaaniSetu home">
      <span className="brand-symbol"><AudioLines size={22} strokeWidth={2} aria-hidden="true" /></span>
      <span>Vaani<span className="brand-accent">Setu</span></span>
    </Link>
  );
}

type Page = "home" | "demo" | "citizen" | "officer" | "field";

export function Shell({ page, children, language = "en-IN" }: { page: Page; children: ReactNode; language?: LanguageCode }) {
  const copy = messagesFor(language);
  const inPortal = page === "citizen" || page === "officer" || page === "field";
  return (
    <div className="site-shell">
      <a href="#main" className="skip-link">Skip to content</a>
      <header className="site-header">
        <div className="site-width header-inner">
          <Brand />
          <nav aria-label="Main navigation" className="main-nav">
            {page === "home" ? (
              <a className="nav-link nav-how" href="#how-it-works"><CircleHelp size={17} aria-hidden="true" /> How it works</a>
            ) : (
              <Link className="nav-link nav-how" href="/"><House size={17} aria-hidden="true" /> Home</Link>
            )}
            <Link className="nav-link" aria-current={page === "officer" ? "page" : undefined}
              href={inPortal ? "/officer" : "/demo?role=officer"}>
              <Building2 size={17} aria-hidden="true" /> Officer<span className="nav-long"> portal</span>
            </Link>
            {<Link className="nav-link" href="/field" aria-current={page === "field" ? "page" : undefined}>
              <HardHat size={17} aria-hidden="true" /> Field<span className="nav-long"> Operations</span>
            </Link>}
            <Link className="button button-solid header-action" aria-current={page === "citizen" ? "page" : undefined}
              href={inPortal ? "/citizen#new-report" : "/demo?role=citizen"}>
              <Mic size={16} aria-hidden="true" /> {inPortal ? copy.portal : "Report an issue"}
            </Link>
          </nav>
        </div>
      </header>
      <main id="main" className="flex-1">{children}</main>
      <footer className="site-footer">
        <div className="site-width footer-inner">
          <div><Brand /><p>Speak. Verify. Resolve.</p></div>
          <div className="footer-attribution"><strong>Team Breaking Bad</strong><br />Scaler × Wispr Flow · Build for Bharat</div>
        </div>
      </footer>
    </div>
  );
}
