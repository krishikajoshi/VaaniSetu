import { Building2, HardHat, Mic } from "lucide-react";
import Link from "next/link";
import type { Metadata } from "next";
import { Shell } from "@/components/shell";
import { Notice } from "@/components/ui";

export const metadata: Metadata = { title: "Demo access" };

const roles = [
  { id: "citizen", name: "Citizen portal", Icon: Mic, description: "Record or type a demo report and see its status and replies." },
  { id: "officer", name: "Simulated officer portal", Icon: Building2, description: "Review demo reports and send status updates and replies." },
];

export default async function DemoPage({ searchParams }: { searchParams: Promise<{ role?: string; error?: string }> }) {
  const { role, error } = await searchParams;
  return (
    <Shell page="demo">
      <section className="site-width demo-page">
        <p className="eyebrow"><span className="eyebrow-mark" /> Demo access</p>
        <h1 className="display-heading">Choose a portal.</h1>
        <p className="page-intro">Switch between citizen reporting, officer review and simulated field teams.</p>
        <Notice>Use fictional details. Anyone who enters the simulated officer portal can see saved demo reports.</Notice>
        {error && <Notice type="error">{error === "role" ? "Choose one of the demo roles below." : "Could not open a demo session. Please try again."}</Notice>}
        <div className="demo-roles">
          {roles.map(({ id, name, Icon, description }) => (
            <article key={id} className={role === id ? "demo-role demo-role-selected" : "demo-role"}>
              <span className="step-icon"><Icon size={24} aria-hidden="true" /></span>
              <h2>{name}</h2><p>{description}</p>
              <form action="/api/demo" method="post">
                <input type="hidden" name="role" value={id} />
                <button className={role === id ? "button button-solid" : "button button-outline"} type="submit">
                  Enter {id} demo
                </button>
              </form>
            </article>
          ))}
          <article className="demo-role">
            <span className="step-icon"><HardHat size={24} aria-hidden="true" /></span>
            <h2>Field Operations</h2><p>Inspect reported issues or submit simulated repair work.</p>
            <Link className="button button-outline" href="/field">Choose a field team</Link>
          </article>
        </div>
      </section>
    </Shell>
  );
}
