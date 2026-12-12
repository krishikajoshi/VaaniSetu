import { displayAddress } from "@/lib/location/names";
import Image from "next/image";
import { Camera, ShieldCheck, Trash2 } from "lucide-react";
import { IncidentMap } from "@/components/incident-map";
import { Notice } from "@/components/ui";
import type { Report } from "@/lib/db/repository";
import type { LanguageCode } from "@/lib/domain";
import { locationCopy } from "@/lib/location/copy";
import { coordinates, type GpsResult } from "@/lib/location/model";
import type { Findings } from "@/lib/verify/model";

export function ReportLocation({ report, citizenLanguage }: { report: Report; citizenLanguage?: LanguageCode }) {
  const c = locationCopy(citizenLanguage ?? "en-IN");
  if (!report.phase3) return <Notice>{c.legacy}</Notice>;
  const gps = report.gpsResult ? JSON.parse(report.gpsResult) as GpsResult : null;
  const findings = report.photoFindings ? JSON.parse(report.photoFindings) as Findings : null;
  const pin = coordinates(report.lat, report.lon);
  const endpoint = report.photoId ? `/api/photos/${report.photoId}` : null;
  const ai = findings?.assessment;
  const flags = [
    findings?.exactDuplicate && "Exact photo match in a prior submitted demo case",
    findings?.visuallySimilar && "Possible visual similarity to a prior submitted demo photo",
    findings?.photoLocation === "possible_mismatch" && "Photo metadata and incident pin may differ",
    ai?.relevance === "possibly_unrelated" && "AI flagged possible relevance mismatch",
    ai?.categoryMatch === "possibly_inconsistent" && "AI flagged possible category mismatch",
    ai?.manipulation === "possible_indicators" && "AI noted possible manipulation cues",
    ai?.generated === "possible_indicators" && "AI noted possible generation cues",
    ai?.reuse === "possible_indicators" && "AI noted possible reuse cues",
  ].filter(Boolean);

  return (
    <div className="report-verification stack">
      <section className="location-box">
        <h4 className="report-label">{c.place}</h4>
        <p dir="auto">{displayAddress(report.address,report.locality,report.city,report.district,report.state)}</p>
        {pin && <><p>{c.lat} {pin.lat} · {c.lon} {pin.lon}</p>
          {!citizenLanguage && <IncidentMap point={pin} label={c.map} unavailable={c.mapUnavailable} />}
        </>}
        {gps && <p><strong>{c[gps.status]}</strong>{gps.accuracy !== null ? ` · ±${gps.accuracy} m` : ""}{gps.distance !== null ? ` · ${gps.distance} m` : ""}</p>}
        {report.gpsExplanation && <p dir="auto">{report.gpsExplanation}</p>}
        <p className="field-help">{c.gpsHelp}</p>
      </section>
      {findings && endpoint ? <section className="location-box">
        <h4 className="report-label"><Camera size={16} aria-hidden="true" /> VaaniVerify · {c.evidence}</h4>
        <Image src={citizenLanguage ? endpoint : `${endpoint}?view=officer`} width={findings.width} height={findings.height}
          unoptimized className="report-photo" alt={c.evidence} />
        <p><strong>{c.checked}</strong> · {findings.format.toUpperCase()} · {findings.width} × {findings.height}</p>
        {citizenLanguage ? <p>{c.metadata} · {findings.gps ? c.metadataYes : c.metadataNo}</p> : <>
          <p>EXIF {findings.exif ? "present" : "unavailable"} · Photo GPS {findings.photoLocation.replaceAll("_", " ")}</p>
          {flags.length ? <ul className="verification-flags">{flags.map((flag) => <li key={String(flag)}>{flag}</li>)}</ul>
            : <p>No duplicate or inconsistency was flagged by the checks that ran.</p>}
          {ai && <p lang="en"><strong>AI advisory</strong> · {ai.note}</p>}
        </>}
        <p>{findings.vision === "assessed" ? c.visionDone : findings.vision === "pending" ? c.visionPending : c.visionOff}</p>
        <p><ShieldCheck size={16} aria-hidden="true" /> {c.manual}</p>
        {citizenLanguage && <form action={endpoint} method="post">
          <input type="hidden" name="action" value="remove" />
          <button type="submit" className="button button-outline button-small"><Trash2 size={16} aria-hidden="true" />{c.remove}</button>
        </form>}
      </section> : <Notice>{c.withdrawn}</Notice>}
    </div>
  );
}
