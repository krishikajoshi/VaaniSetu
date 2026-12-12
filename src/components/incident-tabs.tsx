"use client";
import { useState, type ReactNode } from "react";

export function IncidentTabs({ sections, initial }: { sections:{name:string; content:ReactNode}[]; initial?:string }) {
  const [active,setActive] = useState(sections.findIndex(({name})=>name === initial));
  return <div className="incident-tabs">
    <nav className="queue-filters" aria-label="Incident sections">{sections.map(({name},index)=>
      <button key={name} type="button" className="button button-small button-outline" aria-pressed={index === active}
        onClick={()=>setActive(active===index ? -1 : index)}>{name}</button>)}</nav>
    {sections.map(({name,content},index)=><section key={name} aria-label={name} hidden={index!==active} className="stack">{content}</section>)}
  </div>;
}
