import { ExperienceProvider, ExperienceSettings } from "@/components/experience-settings";
import { evidenceDecision } from "@/lib/verify/policy";
import type { Findings } from "@/lib/verify/model";
import { authorities } from "@/lib/routing/catalogue";
import { categories, languages } from "@/lib/domain";
import { categoriesFor, messagesFor } from "@/lib/intake/locales";
import { Building2, ClipboardList } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { trackingCopy } from "@/lib/track/copy";
import { intelligence } from "@/lib/ai/sarvam";
import { officerMessages } from "@/lib/db/messaging";
import { officerResolution } from "@/lib/db/tracking";
import { stages } from "@/lib/track/policy";
import { IncidentReview } from "@/components/incident-review";
import { officerDetails } from "@/lib/db/incidents";
import { Shell } from "@/components/shell";
import { Notice } from "@/components/ui";
import { canShareDemoAudio } from "@/lib/db/intake";
import { listReports } from "@/lib/db/repository";
import { isStatus } from "@/lib/domain";
import { currentActor, experienceFor } from "@/lib/session";

export const metadata: Metadata = { title: "Officer portal" };

const reviewErrors: Record<string, string> = {
  missing: "This report could not be found.",
  invalid: "Check the selected action and its details before saving.",
  reason: "Record a reason and confirm that you reviewed the case.",
  alreadyLinked: "This citizen already has a report on that ticket.",
  closed: "This incident is resolved. Keep the new report separate or send a reply.",
  storage: "Could not save the update. Please try again.",
  transition: "This transition is unavailable. Check the current status, evidence review and authority, team assignment and completion record.",
  changed: "The ticket changed. Review the current information and try again.",
  routingSource: "For researched routing, enter the owner, a public HTTPS source and a reason. For simulation, enter a reason of at least 12 characters.",
  routingLocked: "Return the incident to evidence review before changing jurisdiction for active work.",
};

export default async function OfficerPortal({ searchParams }: { searchParams: Promise<{ saved?: string; error?: string; status?: string; q?:string; incident?:string; category?:string; priority?:string; section?:string }> }) {
  const actor = await currentActor("officer");
  if (!actor) redirect("/demo?role=officer");
  const { saved, error, status, q, incident, category, priority, section } = await searchParams;
  const selectedStage = stages.find((stage) => stage === status);
  const selectedStatus = selectedStage ?? (isStatus(status ?? null) ? status : undefined);
  const reports = listReports(actor);
  const allowOfficerAudio = canShareDemoAudio();
  const grouped = [...Map.groupBy(reports, (report) => report.incidentId).values()];
  const preferences = await experienceFor(actor);
  const copy = messagesFor(preferences.interface);
  const index = Math.max(0, languages.findIndex(({ code }) => code === preferences.interface));
  const [portal, queue, intro] = [
    ["Officer portal", "Incident queue", "Review citizen evidence and route, verify or close cases."],
    ["अधिकारी पोर्टल", "मामलों की सूची", "नागरिकों के सबूत देखें और मामलों पर निर्णय लें।"],
    ["అధికారి పోర్టల్", "ఘటనల జాబితా", "పౌరుల ఆధారాలు చూడండి. కేసులను పరిశీలించి చర్య తీసుకోండి."],
    ["ಅಧಿಕಾರಿ ಪೋರ್ಟಲ್", "ಪ್ರಕರಣಗಳ ಪಟ್ಟಿ", "ನಾಗರಿಕರ ಸಾಕ್ಷ್ಯ ನೋಡಿ ಮತ್ತು ಪ್ರಕರಣಗಳನ್ನು ಪರಿಶೀಲಿಸಿ."],
    ["அதிகாரி தளம்", "புகார் பட்டியல்", "குடிமக்கள் ஆதாரங்களைப் பார்த்து புகார்களை ஆய்வு செய்யுங்கள்."],
    ["અધિકારી પોર્ટલ", "ઘટનાઓની યાદી", "નાગરિકોના પુરાવા જુઓ અને નોંધોની સમીક્ષા કરો."],
    ["अधिकारी पोर्टल", "प्रकरणांची यादी", "नागरिकांचे पुरावे पाहा आणि प्रकरणांवर निर्णय घ्या."],
  ][index];
  const tracking = trackingCopy(preferences.interface);
  const categoryNames = categoriesFor(preferences.interface);
  const query = q?.trim().toLowerCase().slice(0,130);
  const priorityFlags = new Map(grouped.map((rows)=>[rows[0].incidentId,rows.some((row)=>{
    if (row.verification === "reviewed") return false;
    const decision = evidenceDecision(row.category,row.photoFindings ? JSON.parse(row.photoFindings) as Findings : null,
      `${row.transcript} ${row.englishTranslation ?? ""}`);
    return decision.unsafe || decision.suspicious || decision.reused || decision.location;
  })]));
  const visible = grouped.filter(([row]) => {
    const matchesStage = selectedStage ? row.stage === selectedStage : !selectedStatus || row.status === selectedStatus;
    return matchesStage && (!category || row.incidentCategory === category) && (priority !== "flagged" || priorityFlags.get(row.incidentId)) &&
      (!query || [row.ticket,row.title,row.city,row.location,row.incidentCategory,authorities.find((entry)=>entry.id===row.assignment)?.name]
        .join(" ").toLowerCase().includes(query));
  });
  const selected = visible.find(([row])=>row.incidentId===incident) ?? visible[0];
  const resolution = selected && officerResolution(actor,selected[0].incidentId);
  const sent = selected ? officerMessages(actor,selected[0].incidentId) : [];
  const messages = Map.groupBy(sent.filter((message) => message.reportId), (message) => message.reportId!);
  const shared = Map.groupBy(sent.filter((message) => message.incidentId), (message) => message.incidentId!);
  const configured = Boolean(intelligence());
  const details = selected ? officerDetails(actor,selected[0].incidentId) : null;

  return (
    <Shell page="officer" language={preferences.interface}>
      <ExperienceProvider preferences={preferences} role="officer">
      <div className="portal-top officer-top">
        <div className="site-width portal-intro">
          <p className="eyebrow"><span className="eyebrow-mark" /> Simulated government officer</p>
          <h1 className="display-heading">{portal}</h1>
          <p className="page-intro">{intro}</p>
        </div>
      </div>
      <div className="site-width officer-workspace stack">
        <Notice>Simulated workspace. Reports and updates stay inside this demo.</Notice>
        <ExperienceSettings key={JSON.stringify(preferences)} role="officer" preferences={preferences} />
        <section id="queue" className="queue-panel stack" aria-labelledby="queue-title">
          <div className="section-heading">
            <span className="step-icon"><Building2 size={22} aria-hidden="true" /></span>
            <div><h2 id="queue-title">{queue}</h2></div>
          </div>
          <form className="officer-filter field-row" method="get" action="/officer">
            <label className="field">Search tickets<input type="search" name="q" defaultValue={q} maxLength={130} placeholder="Ticket, category, or location" /></label>
            <label className="field">{tracking.status}<select name="status" defaultValue={selectedStatus ?? ""}>
              <option value="">All stages</option>{stages.map((stage)=><option key={stage} value={stage}>{tracking[stage]}</option>)}
            </select></label>
            <label className="field">{copy.category}<select name="category" defaultValue={category ?? ""}>
              <option value="">All categories</option>{categories.map((value)=><option key={value} value={value}>{categoryNames[value]}</option>)}
            </select></label>
            <label className="field">Priority<select name="priority" defaultValue={priority ?? ""}><option value="">All cases</option><option value="flagged">Flagged</option></select></label>
            <button className="button button-outline" type="submit">Filter queue</button>
          </form>
          {saved === "1" && <Notice type="success">Update saved. The citizen can see it in their portal.</Notice>}
          {error && <Notice type="error">{Object.hasOwn(reviewErrors, error) ? reviewErrors[error] : "Could not save the update."}</Notice>}
          <div className="officer-desk">
            <nav className="incident-list" aria-label={queue}>
              {visible.map(([row])=>{
                const filters = new URLSearchParams({incident:row.incidentId});
                if (q) filters.set("q",q);
                if (selectedStatus) filters.set("status",selectedStatus);
                if (category) filters.set("category",category);
                if (priority) filters.set("priority",priority);
                const authority = authorities.find((entry)=>entry.id===row.assignment);
                return <Link key={row.incidentId} className="incident-list-item" href={`/officer?${filters}#incident-${row.incidentId}`}
                  aria-current={row.incidentId===selected?.[0].incidentId ? "page" : undefined}>
                  <strong>{row.ticket}</strong><span>{row.title && row.language === preferences.interface ? row.title : row.incidentCategory ? categoryNames[row.incidentCategory] : row.title ?? copy.unknown}</span>
                  <span>{row.city} · {row.reportCount} reports</span>
                  <span>{tracking[row.stage]}{priorityFlags.get(row.incidentId) && " · Flagged"}</span>
                  <span>{authority?.name ?? (row.routeKind === "simulation" ? "Simulation only · VaaniSetu demo repair desk" : row.routeOwner ?? (row.jurisdiction ? "Responsible owner recorded" : tracking.routedManual))}</span>
                </Link>;
              })}
              {!visible.length && <div className="empty-state"><ClipboardList size={22} aria-hidden="true" /><h3>No matching incidents</h3>
                <Link href="/officer" className="button button-outline">Clear filters</Link></div>}
            </nav>
            {selected && resolution && details && <IncidentReview key={selected[0].incidentId + section} initialSection={section} reports={selected} messages={messages}
              sharedMessages={shared.get(selected[0].incidentId) ?? []} resolution={resolution} configured={configured}
              events={details.events} links={new Map(details.links.map((link) => [link.reportId, link]))} language={preferences.interface}
              allowOfficerAudio={allowOfficerAudio} requests={details.requests} />}
          </div>
        </section>
      </div>
      </ExperienceProvider>
    </Shell>
  );
}
