"use client";

import { useState } from "react";

export function AuthorityChoice({initial,options,owner,source}: {
  initial:string; options:{id:string;name:string}[]; owner:string; source:string;
}) {
  const [choice,setChoice]=useState(initial);
  const researched = choice === "institution" || choice === "government";
  return <>
    <label className="field">Authority
      <select name="choice" value={choice} onChange={(event)=>setChoice(event.currentTarget.value)}>
        <option value="manual">Manual review</option>
        {options.map((option)=><option key={option.id} value={option.id}>{option.name}</option>)}
        <option value="simulation">Simulation only · VaaniSetu demo repair desk</option>
        <option value="institution">Researched campus or institutional owner</option>
        <option value="government">Researched municipal or other government owner</option>
      </select>
    </label>
    {choice === "simulation" && <p className="field-help">The demo desk keeps the ticket in this simulation. No real authority is contacted.</p>}
    {researched && <div className="field-row">
      <label className="field">Researched owner<input name="owner" required maxLength={160} defaultValue={owner} /></label>
      <label className="field">Public source URL<input type="url" name="source" required maxLength={850} defaultValue={source} /></label>
    </div>}
  </>;
}
