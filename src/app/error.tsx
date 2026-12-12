"use client";

import Link from "next/link";
import { Shell } from "@/components/shell";
import { Notice } from "@/components/ui";

export default function ErrorPage({ reset }: { reset: () => void }) {
  return (
    <Shell page="demo">
      <section className="site-width demo-page">
        <h1 className="display-heading">The page didn’t load.</h1>
        <Notice type="error">Please try again. If the problem continues, the demo storage may be unavailable.</Notice>
        <div className="hero-actions">
          <button type="button" className="button button-solid" onClick={reset}>Try again</button>
          <Link className="button button-outline" href="/">Return home</Link>
        </div>
      </section>
    </Shell>
  );
}
