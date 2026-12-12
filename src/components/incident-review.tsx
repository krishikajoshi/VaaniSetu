import { AuthorityChoice } from "./authority-choice";
import { displayAddress } from "@/lib/location/names";
import { OfficerNextAction } from "./officer-next-action";
import { transitions } from "@/lib/track/policy";
import type { OfficerIntent } from "@/lib/track/officer-intent";
import { IncidentTabs } from "./incident-tabs";
import { DecisionNote } from "./decision-note";
import { readWork, supplementalEvidence } from "@/lib/db/work";
import Image from "next/image";
import { evidenceDecision } from "@/lib/verify/policy";
import type { Findings } from "@/lib/verify/model";
import { EvidenceSummary } from "./evidence-summary";
import type { LanguageCode } from "@/lib/domain";
import type { ReactNode } from "react";
import { ReportCard } from "@/components/report-card";
import { Status } from "@/components/ui";
import { OfficerCompose } from "@/components/officer-compose";
import { OfficerSentMessages, OfficerTracking, OfficerVerification, stageLabel } from "@/components/officer-tracking";
import type { MessageRecord } from "@/lib/db/messaging";
import type { OfficerResolution } from "@/lib/db/tracking";
import type { Stage } from "@/lib/track/policy";
import { directionForReports, jurisdictionDecision, type AuthorityRequestRecord, type Link as ReportLink, type officerDetails } from "@/lib/db/incidents";
import type { Report } from "@/lib/db/repository";
import { formatDate, statusLabels } from "@/lib/domain";
import { authorities, verifiedOn } from "@/lib/routing/catalogue";
import { routingReasons } from "@/lib/routing/route";
import { fieldUpdates, incidentAssignments } from "@/lib/db/field";
import { assignmentLabels, outcomeLabels, teamLabel } from "@/lib/track/operations";
import Link from "next/link";

type Event = ReturnType<typeof officerDetails>["events"][number];

const eventLabels: Record<string, string> = {
  status: "Shared status", lifecycle: "Lifecycle status", verification: "Evidence review",
  resolution_feedback: "Citizen resolution feedback", reopen_declined: "Officer declined reopening", estimate: "Estimated resolution", citizen_link: "Citizen linked report",
  citizen_link_review: "Citizen requested duplicate review", citizen_distinct: "Citizen chose a separate ticket",
  link_confirmed: "Officer confirmed link", link_rejected: "Officer rejected link", link_separated: "Officer separated reports",
  routing: "Officer routing decision", routing_request: "Citizen routing correction", routing_proposal: "Automatic routing proposal",
  verification_method: "Verification decision", inspection_outcome: "Field inspection outcome", recurrence: "Related previous case", supplemental_evidence: "Citizen submitted additional evidence",
  team_assignment:"Team assigned", team_accept:"Team accepted assignment", team_start:"Team started", team_progress:"Team posted progress",
  team_submit:"Team submitted report", team_cancelled:"Team assignment cancelled", team_report_reviewed:"Officer reviewed team report",
};

function authorityName(id: string) {
  return authorities.find((entry) => entry.id === id)?.name ?? (id === "manual" ? "Manual review" : id);
}

function DecisionFields({ children, label, id, configured, target = "shared" }: { children: ReactNode; label: string; id:string; configured:boolean; target?:"shared"|"private" }) {
  return <>
    <DecisionNote label={label} id={id} configured={configured} target={target} options={["Review complete","Location or scope requires a correction","Evidence needs follow-up"]} />
    <label className="checkbox-label"><input type="checkbox" name="reviewed" value="yes" required />
      I reviewed the location, evidence and relevant scope.
    </label>
    {children}
  </>;
}

function LinkReview({ report, link, configured }: { report: Report; link: ReportLink; configured:boolean }) {
  const pending = link.state === "pending";
  const linked = link.state === "linked";
  return (
    <details className="review-details">
      <summary>Duplicate link · {link.state} · {link.targetTicket}</summary>
      <div className="review-form">
        <p>Candidate incident <a href={`/officer?incident=${link.targetId}#incident-${link.targetId}`}>{link.targetTicket}</a>
          {link.originTicket && <> · Origin {link.originTicket}</>}</p>
        {(pending || linked || link.state === "confirmed") && (
          <form className="review-form" method="post" action={`/api/incidents/${report.id}`}>
            <DecisionFields label="Link review reason" id={report.id} configured={configured} target="private">
              <div className="triage-decisions">
                {(pending || linked) && <button className="button button-solid button-small" type="submit" name="action" value="confirm">Confirm link</button>}
                {(pending || linked) && <button className="button button-outline button-small" type="submit" name="action" value="reject">Reject link</button>}
                {!pending && <button className="button button-outline button-small" type="submit" name="action" value="separate">Separate report</button>}
              </div>
            </DecisionFields>
          </form>
        )}
      </div>
    </details>
  );
}

function TeamReport({item, open}: {item:ReturnType<typeof incidentAssignments>[number]; open?:boolean}) {
  const updates = fieldUpdates(item.id);
  const latest = updates.at(-1);
  return <details id={"team-"+item.id} className="case-team-report" open={open || undefined}>
    <summary><strong>{teamLabel[item.team]}</strong> <span>{item.outcome ? outcomeLabels[item.outcome] : assignmentLabels[item.status]}</span></summary>
    <div className="case-team-body">
      <p className="tracking-meta">Assigned {formatDate(item.assignedAt)} IST{item.acceptedAt && ` · Accepted ${formatDate(item.acceptedAt)} IST`}
        {item.startedAt && ` · Started ${formatDate(item.startedAt)} IST`}</p>
      <p dir="auto">{item.instructions}</p>
      {latest && <div><p className="tracking-meta">Latest progress · {formatDate(latest.at)} IST</p>
        <p dir="auto" lang={latest.language}>{latest.body}</p></div>}
      {updates.length > 1 && <details className="review-details"><summary>Earlier progress · {updates.length - 1}</summary>
        {updates.slice(0,-1).reverse().map((update,index)=><div key={index}><p className="tracking-meta">{formatDate(update.at)} IST</p>
          <p dir="auto" lang={update.language}>{update.body}</p></div>)}</details>}
      {item.outcome && item.reportedAt && <>
        <p className="tracking-meta">Submitted {formatDate(item.reportedAt)} IST</p>
        <p dir="auto" lang={item.language ?? undefined}>{item.body}</p>
        {item.photo && <Image unoptimized className="field-evidence" alt="Submitted field evidence" width={320} height={200} src={`/api/field/officer/${item.photo}/photo`} />}
        {item.source === "evaluation" && <p className="field-help">Hackathon evaluation photo</p>}
        {item.reviewedAt ? <p>Officer reviewed {formatDate(item.reviewedAt)} IST · {item.reviewReason}</p> : <p className="field-help">Awaiting officer review</p>}
      </>}
    </div>
  </details>;
}

export function IncidentReview({ reports, events, links, requests, messages, sharedMessages, resolution, configured, allowOfficerAudio, initialSection, language = "en-IN" }: {
  reports: Report[]; events: Event[]; links: Map<string, ReportLink>; requests: AuthorityRequestRecord[];
  messages: Map<string, MessageRecord[]>; sharedMessages: MessageRecord[]; resolution: OfficerResolution;
  configured: boolean; allowOfficerAudio: boolean; language?:LanguageCode; initialSection?:string;
}) {
  const incident = reports[0];
  const direction = directionForReports(reports, requests.length > 0);
  const proposed = authorities.find((entry) => entry.id === direction.proposed);
  const options = authorities.filter((entry) => direction.options.includes(entry.id));
  const work = readWork(incident.incidentId);
  const assignments = incidentAssignments(incident.incidentId);
  const inspection = assignments.find((item)=>item.team === "field_verification" && item.status !== "cancelled");
  const repair = assignments.find((item)=>item.team === "resolution" && item.status !== "cancelled");
  const jurisdiction = jurisdictionDecision(incident.incidentId);
  const currentTeams = [inspection,repair].filter((item)=>item !== undefined);
  const sectionLink = (name:string) => `/officer?incident=${incident.incidentId}&section=${name}#incident-${incident.incidentId}`;
  const assessments = reports.map((report) => evidenceDecision(report.category,
    report.photoFindings ? JSON.parse(report.photoFindings) as Findings : null, `${report.transcript} ${report.englishTranslation ?? ""}`));

  const actions: OfficerIntent[] = transitions(incident.stage, incident.verification, {
    jurisdiction: Boolean(incident.jurisdiction), team: work.team === "resolution",
  }).filter((action)=>action !== "in_progress" && action !== "work_completed" && (action !== "closed" || repair?.outcome === "completed" && repair.photo && !repair.reviewedAt));
  const awaitingInspection = work.method === "inspection" && inspection && !inspection.reviewedAt;
  if (incident.stage === "under_verification" && incident.verification !== "reviewed") {
    if (awaitingInspection && inspection.outcome) {
      if (inspection.outcome === "confirmed") actions.push("field");
      if (inspection.outcome === "inconclusive") actions.push("field_inconclusive");
      if (inspection.outcome === "not_found") actions.push("field_not_found");
    } else if (awaitingInspection) actions.push("more_evidence");
    else {
      if (assessments.every((item) => item.eligible)) actions.push("remote");
      actions.push("inspection", "more_evidence");
    }
  }
  let pending: ReactNode = null;
  if (incident.stage === "under_verification" && incident.verification === "reviewed" && !incident.jurisdiction)
    pending = <p>Evidence review is complete. Confirm who maintains the reported asset before assigning a repair team. <Link href={sectionLink("Routing")}>Open authority routing</Link></p>;
  else if (awaitingInspection)
    pending = <p>{inspection.outcome ? <>Review the submitted {outcomeLabels[inspection.outcome].toLowerCase()} finding. <a href={"#team-"+inspection.id}>Review inspection report</a></>
      : <>The field verification team must accept, inspect and submit its findings. <Link href={`/field?team=field_verification&id=${inspection.id}#assignment`}>Switch to field verification demo</Link></>}</p>;
  else if (incident.stage === "assigned" || incident.stage === "in_progress" || incident.stage === "work_completed")
    pending = <p>{repair?.outcome === "completed" && incident.stage === "work_completed" ? <>Review the submitted work and photo before closing. <a href={"#team-"+repair.id}>Review completion report</a></>
      : repair && (repair.status !== "submitted") ? <>The resolution team needs to {repair.status === "assigned" ? "accept the assignment" : repair.status === "accepted" ? "start work" : "submit its completion report with a photo"}. <Link href={`/field?team=resolution&id=${repair.id}#assignment`}>Switch to resolution team demo</Link></>
      : <>A current team completion report is required. Return to evidence review and assign a resolution team to collect it.</>}</p>;
  return (
    <section id={`incident-${incident.incidentId}`} className="incident-review stack" aria-labelledby={`ticket-${incident.incidentId}`}>
      <div className="report-card-top">
        <div>
          <h3 id={`ticket-${incident.incidentId}`}>{incident.ticket}</h3>
          <p>{incident.incidentCategory ?? "Unclassified"} · {incident.city} · {reports.length} {reports.length === 1 ? "citizen report" : "citizen reports"}</p>
        </div>
        <Status status={incident.status} label={stageLabel(incident.stage)} />
      </div>

      <div className="case-brief">
        <div>
          <h4>{incident.title ?? incident.incidentCategory ?? "Complaint overview"}</h4>
          <p className="case-address">{displayAddress(incident.address ?? incident.location,incident.city,incident.state)}</p>
          {incident.aiSummary && <p lang="en-IN" dir="auto">{incident.aiSummary}</p>}
          {incident.englishTranslation ? <>
            <p lang="en-IN" dir="auto">{incident.englishTranslation}</p>
            <details><summary>Original report</summary><p lang={incident.language} dir="auto">{incident.transcript}</p></details>
          </> : <>
            <p lang={incident.language} dir="auto">{incident.transcript}</p>
            {incident.language !== "en-IN" && <p className="field-help">English translation unavailable. The citizen can retry from their report.</p>}
          </>}
        </div>
        <div className="case-evidence">
          <h4>Evidence review</h4>
          {incident.verification === "reviewed" ? <>
            <p>Reviewed by an officer{work.method === "field" ? " · Field findings approved" : ""}</p>
            <details className="review-details"><summary>Original AI assessment</summary>
              <EvidenceSummary decision={assessments[0]} language={language} /></details>
          </> : <EvidenceSummary decision={assessments[0]} language={language} />}
          {assessments.length > 1 && !assessments.every((item)=>item.eligible) && <p className="field-help">Check findings for each linked report before approving remote verification.</p>}
          <p className="field-help">{incident.routeKind === "simulation" ? "Simulation only · VaaniSetu demo repair desk" : incident.jurisdiction ? "Responsible owner recorded" : "Jurisdiction under review"}</p>
        </div>
      </div>
      {currentTeams.length > 0 && <div className="case-team-list">
        {currentTeams.map((item)=><TeamReport key={item.id} item={item} open={item.status === "submitted" && !item.reviewedAt} />)}
      </div>}
      {(inspection?.photo || repair?.photo) && <details className="review-details" open={Boolean(repair?.photo && !repair.reviewedAt)}>
        <summary>Compare citizen, inspection and repair evidence</summary>
        <div className="evidence-comparison">
          {incident.photoId && <figure><Image src={`/api/photos/${incident.photoId}?view=officer`} unoptimized width={320} height={220} alt="Citizen report photo" />
            <figcaption>Citizen report · {formatDate(incident.createdAt)} IST</figcaption></figure>}
          {[inspection,repair].map((item)=>item?.photo && item.reportedAt && <figure key={item.id}>
            <Image src={`/api/field/officer/${item.photo}/photo`} unoptimized width={320} height={220} alt={teamLabel[item.team] + " evidence"} />
            <figcaption>{teamLabel[item.team]} · {item.source === "evaluation" ? "Evaluation photo" : "Camera capture"} · {formatDate(item.reportedAt)} IST</figcaption>
          </figure>)}
        </div>
      </details>}
      <OfficerNextAction key={incident.incidentId + incident.stage + actions.join()} id={incident.incidentId}
        stage={incident.stage} available={actions} inspectionOutcome={inspection?.outcome} configured={configured} pending={pending} canPublish={Boolean(repair?.sharePhoto)} />
      <IncidentTabs initial={initialSection} sections={[
        {name:"Evidence and reports",content:<>
          {reports.map((report,index)=><ReportCard key={report.id} report={report} allowOfficerAudio={allowOfficerAudio}>
            <EvidenceSummary decision={assessments[index]} language={language} />
            {links.has(report.id) && <LinkReview report={report} link={links.get(report.id)!} configured={configured} />}
          </ReportCard>)}
          {supplementalEvidence(incident.incidentId).map(({ id, findings }) => {
            const photo = JSON.parse(findings) as Findings;
            return <div key={id} className="triage-panel">
              <h4>Additional citizen evidence</h4>
              <Image src={`/api/photos/${id}?view=officer`} width={photo.width} height={photo.height} unoptimized
                className="report-photo" alt="Supplemental complaint evidence" />
              <EvidenceSummary decision={evidenceDecision(incident.incidentCategory, photo)} language={language} />
            </div>;
          })}
        </>},
        {name:"Verification",content:<OfficerVerification report={incident} work={work} />},
        {name:"Routing",content:<div className="triage-panel">
        <h4>Authority routing</h4>
        <p>{jurisdiction?.owner ? `${jurisdiction.kind === "simulation" ? "Simulation only · " : jurisdiction.kind === "institution" ? "Institutional infrastructure · " : ""}${jurisdiction.owner}`
          : incident.assignment ? `Officer assigned · ${authorityName(incident.assignment)}` : incident.jurisdiction ? "Responsible owner confirmed in a previous demo review" : "Awaiting officer assignment · Jurisdiction under review"}</p>
        {jurisdiction && <p>{jurisdiction.reason} · {formatDate(jurisdiction.at)} IST
          {jurisdiction.source && <> · <a href={jurisdiction.source} target="_blank" rel="noreferrer">Recorded jurisdiction source</a></>}</p>}
        {proposed && <p>Suggested · {proposed.name}. The reported asset and location support this catalogue suggestion.</p>}
        {!!direction.flags.length && <ul className="plain-list">{direction.flags.map((flag) => <li key={flag}>{routingReasons[flag]}</li>)}</ul>}
        {!!requests.length && <ul className="plain-list">
          {requests.map(({ reportId, choice, reason }) => <li key={reportId}>
            <a href={`#report-${reportId}`}>Citizen request</a> · {authorityName(choice)}{reason && <> · {reason}</>}
          </li>)}
        </ul>}
        {!!options.length && <details className="review-details">
          <summary>Authority scope and sources</summary>
          <ul className="authority-list">{options.map((entry) => <li key={entry.id}>
            <strong>{entry.name}</strong>
            <p>{entry.scope}. {entry.limitations}</p>
            <p>Checked {verifiedOn} · <a target="_blank" rel="noreferrer" href={entry.source}>Official source</a>
              {entry.coverageSource && <> · <a target="_blank" rel="noreferrer" href={entry.coverageSource}>Coverage source</a></>}</p>
          </li>)}</ul>
        </details>}
        {["received","under_verification","reopened"].includes(incident.stage) ? <div className="review-form">
          <h5>Confirm responsible authority</h5>
          <form className="review-form" method="post" action={`/api/incidents/${incident.incidentId}`}>
            <input type="hidden" name="action" value="route" />
            <AuthorityChoice initial={incident.assignment && options.some((entry)=>entry.id === incident.assignment) ? incident.assignment :
              jurisdiction?.kind && jurisdiction.kind !== "catalogue" ? jurisdiction.kind : direction.proposed ?? "manual"}
              options={options.map(({id,name})=>({id,name}))} owner={jurisdiction?.owner ?? ""} source={jurisdiction?.source ?? ""} />
            <DecisionFields label="Assignment or correction reason" id={incident.incidentId} configured={configured}>
              <button className="button button-solid button-small" type="submit">Save routing decision</button>
            </DecisionFields>
          </form>
        </div> : incident.stage !== "closed" && <p>Return the incident to evidence review to change the responsible authority during active work.</p>}
      </div>},
        {name:"Communication",content:<>
          <OfficerCompose scope="shared" id={incident.incidentId} configured={configured} />
          <OfficerSentMessages messages={sharedMessages} shared />
          {reports.map((report)=><section key={report.id} className="triage-panel">
            <p>{report.title ?? "Citizen report"} · {formatDate(report.createdAt)}</p>
            <OfficerCompose scope="private" id={report.id} configured={configured} />
            <OfficerSentMessages messages={messages.get(report.id) ?? []} />
          </section>)}
        </>},
        {name:"Progress",content:<>
          <OfficerTracking report={incident} resolution={resolution} configured={configured} />
          {assignments.filter((item) => !currentTeams.includes(item)).map((item)=><TeamReport key={item.id} item={item} />)}
        </>},
        {name:"Audit",content:<div>
        <h4>Incident audit history</h4>
        <ol className="history-list">
          {events.map((event) => <li key={event.id}>
            <div><strong>{eventLabels[event.kind] ?? event.kind}</strong>
              {event.value && <> · {event.kind === "status" ? statusLabels[event.value as keyof typeof statusLabels] :
                event.kind === "lifecycle" ? stageLabel(event.value as Stage) : event.kind === "routing_proposal" || event.kind === "routing_request" ? authorityName(event.value) : event.value}</>}
              {event.reason && <p dir="auto">{event.reason}</p>}
            </div>
            <span className="tracking-meta">{event.role && <span>{event.role} · </span>}<time dateTime={event.at}>{formatDate(event.at)} IST</time></span>
          </li>)}
        </ol>
      </div>},
      ]} />
    </section>
  );
}
