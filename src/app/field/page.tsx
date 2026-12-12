import { randomUUID } from "node:crypto";
import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { ClipboardCheck, HardHat } from "lucide-react";
import { FieldEntry } from "@/components/field-entry";
import { IncidentMap } from "@/components/incident-map";
import { Shell } from "@/components/shell";
import { ExperienceProvider, ExperienceSettings } from "@/components/experience-settings";
import { Notice } from "@/components/ui";
import { intelligence } from "@/lib/ai/sarvam";
import { evaluationUploads } from "@/lib/db/capture";
import { fieldDetails, fieldQueue, fieldUpdates } from "@/lib/db/field";
import { fieldTeam, formatDate } from "@/lib/domain";
import { currentFieldActor, experienceFor } from "@/lib/session";
import { assignmentLabels, outcomeLabels, teamLabel } from "@/lib/track/operations";

export const metadata: Metadata = { title:"Field Operations" };

const errors:Record<string,string> = {
  agree:"Confirm that you will use authorized demonstration information.",
  photo:"Attach a fresh, authorized completion photo or an evaluation photo when enabled.",
  outcome:"Select the inspection outcome before submitting.",
  transition:"The assignment changed. Check its current status and try again.",
  missing:"This assignment is no longer in your queue.",
};

export default async function FieldPortal({searchParams}: {searchParams:Promise<{team?:string;id?:string;saved?:string;error?:string}>}) {
  const {team:value,id,saved,error} = await searchParams;
  const team = fieldTeam(value);
  const actor = team ? await currentFieldActor(team) : undefined;
  const prefs = actor ? await experienceFor(actor) : null;
  const queue = actor ? fieldQueue(actor) : [];
  const selected = id ? queue.find((item)=>item.id === id) : queue[0];
  const details = actor && selected ? fieldDetails(actor,selected.id) : null;

  return <Shell page="field" language={prefs?.interface}>
    <div className="portal-top officer-top"><div className="site-width">
      <p className="eyebrow"><span className="eyebrow-mark" />Simulated operations workspace</p>
      <h1>Field Operations</h1>
      <p>Inspect reported issues, record repairs and send evidence back to the officer desk.</p>
    </div></div>
    <div className="site-width officer-workspace stack">
      {error && <Notice type="error">{errors[error] ?? "The operation could not be saved."}</Notice>}
      {saved && <Notice type="success">Assignment updated.</Notice>}
      <div className="queue-filters" aria-label="Field team">
        <Link href="/field?team=field_verification#queue" aria-current={team === "field_verification" ? "page" : undefined}
          className="button button-outline"><ClipboardCheck size={18} aria-hidden="true"/>Field verification team</Link>
        <Link href="/field?team=resolution#queue" aria-current={team === "resolution" ? "page" : undefined}
          className="button button-outline"><HardHat size={18} aria-hidden="true"/>Resolution team</Link>
      </div>
      {!team ? <Notice>Choose your team to open its assignment queue.</Notice> : !actor || !prefs ?
        <form id="queue" className="triage-panel review-form" action="/api/field/session" method="post">
          <h2>{teamLabel[team]}</h2>
          <input type="hidden" name="team" value={team} />
          <label className="checkbox-label"><input type="checkbox" name="agree" value="yes" required />
            I’ll use synthetic or authorized demo reports and evidence.</label>
          <button className="button button-solid field-progress">Enter team workspace</button>
        </form> :
        <ExperienceProvider key={JSON.stringify(prefs)} role={team} preferences={prefs}>
          <ExperienceSettings key={JSON.stringify(prefs)} role={team} preferences={prefs} />
          <div className="officer-desk" id="queue">
            <nav className="incident-list" aria-label="Assigned work">
              <h2>{teamLabel[team]}</h2>
              {queue.map((item)=><Link key={item.id} aria-current={selected?.id === item.id ? "page" : undefined} className="incident-list-item"
                href={`/field?team=${team}&id=${item.id}#assignment`}>
                <strong>{item.ticket}</strong><span>{item.city} · {item.category ?? "Unclassified"}</span><span>{assignmentLabels[item.status]}</span>
              </Link>)}
              {!queue.length && <p>There are no assignments for this team yet.</p>}
            </nav>
            {selected && <section id="assignment" className="triage-panel stack" aria-label="Selected assignment">
              <header className="report-card-top"><div><h2>{selected.ticket}</h2><p>{selected.city} · {selected.category ?? "Unclassified"}</p></div>
                <strong className="field-assignment-status">{assignmentLabels[selected.status]}</strong></header>
              <div className="field-instructions"><h3>Officer instructions</h3><p dir="auto">{selected.instructions}</p>
                <p className="tracking-meta">Assigned {formatDate(selected.assignedAt)} IST
                  {selected.acceptedAt && ` · Accepted ${formatDate(selected.acceptedAt)} IST`}
                  {selected.startedAt && ` · Started ${formatDate(selected.startedAt)} IST`}</p>
              </div>
              {details?.map((report,index)=><details key={index} className="case-team-report">
                <summary><strong>Complaint{details.length > 1 ? ` ${index + 1}` : ""}</strong> <span>{[report.address,report.city].filter(Boolean).join(" · ")}</span></summary>
                <div className="case-team-body"><p>{[report.address,report.locality,report.city,report.state].filter(Boolean).join(" · ")}</p>
                <p dir="auto">{report.transcript}</p>{report.english && <p lang="en" dir="auto">{report.english}</p>}
                {report.lat !== null && report.lon !== null && <IncidentMap point={{lat:report.lat,lon:report.lon}} label="Reported incident location"
                  unavailable="Map tiles are unavailable. Use the reported address above." auto />}
                {report.photo && <Image unoptimized className="field-evidence" alt="Citizen evidence shared with the team" width={320} height={200}
                  src={`/api/field/${team}/${selected.id}/citizen-photo?photo=${report.photo}`} />}
                </div></details>)}
              {(selected.status === "assigned" || selected.status === "accepted") &&
                <form method="post" action={`/api/field/${team}/${selected.id}/update`}>
                  <input type="hidden" name="confirmed" value="yes" />
                  <button className="button button-solid" type="submit" name="action" value={selected.status === "assigned" ? "accept" : "start"}>
                    {selected.status === "assigned" ? "Accept assignment" : team === "resolution" ? "Start work" : "Start inspection"}
                  </button>
                </form>}
              {fieldUpdates(selected.id).map((item,index)=><article key={index} className="triage-panel">
                <h3>Progress update</h3><p lang={item.language} dir="auto">{item.body}</p><p>{formatDate(item.at)} IST</p>
              </article>)}
              {selected.status === "in_progress" && <FieldEntry key={selected.id} id={selected.id} team={team} configured={Boolean(intelligence())}
                evaluation={evaluationUploads()} nonce={randomUUID()} photoRequired={Boolean(selected.photoRequired)} />}
              {selected.outcome && selected.reportedAt && <article className="triage-panel">
                <h3>{outcomeLabels[selected.outcome]}</h3><p dir="auto" lang={selected.language ?? undefined}>{selected.body}</p>
                <p>Submitted {formatDate(selected.reportedAt)} IST</p>
                {selected.photo && <Image unoptimized className="field-evidence" width={320} height={200} alt="Submitted field evidence"
                  src={`/api/field/${team}/${selected.photo}/photo`} />}
                {selected.source === "evaluation" && <p>Hackathon evaluation photo</p>}
                <p>{selected.reviewedAt ? `Officer reviewed ${formatDate(selected.reviewedAt)} IST` : "Awaiting officer review"}</p>
                <Link className="button button-outline button-small" href={`/officer?incident=${selected.incident}#incident-${selected.incident}`}>Switch to officer demo</Link>
              </article>}
            </section>}
          </div>
        </ExperienceProvider>}
    </div>
  </Shell>;
}
