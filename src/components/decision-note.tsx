"use client";

import { useId, useState } from "react";
import { TrackingVoice } from "./tracking-voice";
import { useExperience, WisprField } from "./experience-settings";

export function DecisionNote({ id, target = "shared", configured, label, options = [] }: {
  id:string; target?:"shared"|"private"; configured:boolean; label:string; options?:string[];
}) {
  const prefs = useExperience();
  const field = useId();
  const [reason,setReason] = useState("");
  const [extra,setExtra] = useState("");
  const [spoken,setSpoken] = useState(false);
  const combined = [reason,extra.trim()].filter(Boolean).join(". ").slice(0,500);
  return <div className="decision-note">
    <input name="reason" type="hidden" value={combined} />
    {options.length > 0 && <label className="field">{label}<select value={reason} onChange={(event)=>setReason(event.target.value)}>
      <option value="">Choose a reason</option>{options.map((value)=><option key={value}>{value}</option>)}
    </select></label>}
    {configured && !spoken && <button type="button" className="button button-outline button-small" onClick={()=>setSpoken(true)}>
      Dictate reason</button>}
    {spoken ? <TrackingVoice purpose="officer" scope={target} id={id} language={prefs?.spoken ?? "en-IN"}
      locale={prefs?.interface ?? "en-IN"} configured label={label} value={extra} change={setExtra}
      maxLength={420} disabled={false} /> : <>
      <label className="field">{options.length ? "Additional details" : label}
        <textarea id={field} required={!options.length || !reason} value={extra} onChange={(event)=>setExtra(event.target.value)} maxLength={420} rows={2} /></label>
      <WisprField language={prefs?.interface ?? "en-IN"} field={field} />
    </>}
  </div>;
}
