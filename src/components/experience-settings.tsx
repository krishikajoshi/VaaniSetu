"use client";

import { Settings2 } from "lucide-react";
import { createContext, useContext, useState, useSyncExternalStore, type FormEvent, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { languages, type WorkspaceRole } from "@/lib/domain";
import { experienceCopy } from "@/lib/experience/copy";
import { type DevicePermission } from "@/lib/experience/device";
import type { Permission, Preferences } from "@/lib/experience/preferences";
import { errorFor } from "@/lib/intake/locales";

const Context = createContext<{ preferences: Preferences; remember: (device: DevicePermission) => Promise<boolean> } | null>(null);
export const useExperience = () => useContext(Context)?.preferences ?? null;

export const useRememberDevice = () => useContext(Context)?.remember;
const subscribeToHash = (fn: () => void) => {
  window.addEventListener("hashchange", fn);
  return () => window.removeEventListener("hashchange", fn);
};
const onSettingsHash = () => window.location.hash === "#settings";
const onServerHash = () => false;

export function ExperienceProvider({ preferences, role, children }: { preferences: Preferences; role: WorkspaceRole; children: ReactNode }) {
  const [granted, setGranted] = useState<DevicePermission[]>([]);
  const consent = [...new Set([...preferences.consent, ...granted])];
  async function remember(device: DevicePermission) {
    if (consent.includes(device)) return true;
    try {
      const body = new URLSearchParams({ role, action: "device", device });
      const response = await fetch("/api/settings", { method: "POST", body, signal: AbortSignal.timeout(8000) });
      if (response.ok) setGranted((current) => [...new Set([...current, device])]);
      return response.ok;
    } catch { return false; }
  }
  return <Context.Provider value={{ preferences: { ...preferences, consent }, remember }}>{children}</Context.Provider>;
}

export function PermissionHelp({ device, language, issue }: {
  device: DevicePermission; language: Preferences["interface"]; issue?: "denied" | "unavailable";
}) {
  const copy = experienceCopy(language);
  return <aside className="device-help" aria-label={copy[device]}>
    <strong>{copy[device]}</strong>
    <p role="status">{copy[issue ?? "denied"]}</p>
  </aside>;
}

export function ExperienceSettings({ role, preferences }: { role: WorkspaceRole; preferences: Preferences }) {
  const router = useRouter();
  const [draft, setDraft] = useState(preferences);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const [saved, setSaved] = useState(false);
  const [editing, setEditing] = useState(false);
  const targeted = useSyncExternalStore(subscribeToHash, onSettingsHash, onServerHash);
  const copy = experienceCopy(draft.interface);
  const options = languages.map(({ code, native }) => <option key={code} value={code} lang={code}>{native}</option>);
  const setup = !preferences.onboarded;
  const citizenSetup = setup && role === "citizen";
  const open = citizenSetup || editing || targeted;
  async function save(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(false);
    try {
      const body = new URLSearchParams({ role, interface: draft.interface, spoken: draft.spoken, response: draft.response ?? "" });
      draft.consent.forEach((key) => body.append("consent", key));
      const result = await fetch("/api/settings", { method: "POST", body, signal: AbortSignal.timeout(8000) });
      if (!result.ok) throw new Error();
      setSaved(true);
      router.refresh();
      if (setup) window.location.hash = role === "citizen" ? "new-report" : "queue";
    } catch { setError(true); }
    finally { setBusy(false); }
  }
  function toggle(key: Permission, checked: boolean) {
    setDraft((current) => ({ ...current, consent: checked
      ? [...new Set([...current.consent, key])] : current.consent.filter((value) => value !== key) }));
    setSaved(false);
  }
  return <section id="settings" className="experience-settings setup-card" aria-labelledby="setup-title" lang={draft.interface}>
    <div className="section-heading">
      <span className="step-icon"><Settings2 size={21} aria-hidden="true" /></span>
      <div><h2 id="setup-title">{setup && open ? copy.setup : copy.settings}</h2>{setup && open && <p>{copy.setupIntro}</p>}</div>
      {!citizenSetup && !targeted && <button type="button" className="button button-outline button-small" aria-expanded={open}
        aria-controls="experience-choices" onClick={() => setEditing(!editing)}>{setup && !open ? copy.setup : copy.settings}</button>}
    </div>
    <form className="review-form" id="experience-choices" onSubmit={save} hidden={!open}>
      <div className="experience-language">
        <label className="field">{copy.ui}<select value={draft.interface} onChange={(event) => { setSaved(false); setDraft({ ...draft, interface: event.target.value as Preferences["interface"] }); }}>{options}</select></label>
        <label className="field">{copy.spoken}<select value={draft.spoken} onChange={(event) => { setSaved(false); setDraft({ ...draft, spoken: event.target.value as Preferences["spoken"] }); }}>{options}</select></label>
        <label className="field">{copy.response}<select value={draft.response ?? ""} onChange={(event) => { setSaved(false); setDraft({ ...draft, response: (event.target.value || null) as Preferences["response"] }); }}><option value="">{copy.follow}</option>{options}</select></label>
      </div>
      {!setup && <p className="field-help">Manage microphone, camera and location access in your browser’s site settings.</p>}
      <fieldset className="processing-consent">
        <legend>{copy.processingHeading}</legend>
        <p className="field-help">{copy.processingIntro}</p>
        <div className="permissions-grid">{(["ai", "geocode", "vision", "browserSpeech"] as const)
          .filter((key) => role === "citizen" || key === "ai").map((key) =>
            <label key={key} className="checkbox-label"><input type="checkbox" checked={draft.consent.includes(key)} onChange={(event) => toggle(key, event.target.checked)} />{copy[key]}</label>)}</div>
      </fieldset>
      <div className="form-footer"><button className="button button-solid" disabled={busy}>{setup ? copy.continueSetup : copy.save}</button>
        {saved && <span role="status">{copy.savedSettings}</span>}</div>
      {error && <p role="alert">{errorFor(draft.interface, "storage")}</p>}
    </form>
  </section>;
}

export function WisprField({ language, field }: { language: Preferences["interface"]; field: string }) {
  const copy = experienceCopy(language);
  const [open, setOpen] = useState(false);
  return <div className="wispr-note">
    <button type="button" className="button button-outline button-small" aria-expanded={open}
      onClick={() => setOpen(!open)}>{copy.wispr}</button>
    {open && <section className="wispr-guide" lang="en" aria-label="Wispr Flow instructions">
      <p>Open Wispr Flow and complete its setup on your device. Use fictional or authorized demo details.</p>
      <ol>
        <li>Focus the text field below.</li>
        <li>On Mac or Windows, hold your configured Flow shortcut and speak, then release it. On iPhone, use the Flow keyboard. On Android, use the Flow Bubble.</li>
        <li>Review the inserted text before saving or sending it. If desktop dictation stayed on the clipboard, paste it into the field.</li>
      </ol>
      <div className="form-footer">
        <button type="button" className="button button-solid button-small" onClick={() => document.getElementById(field)?.focus()}>{copy.focusField}</button>
        <a href="https://docs.wisprflow.ai/articles/6409258247-starting-your-first-dictation" target="_blank" rel="noreferrer">Official device instructions</a>
      </div>
    </section>}
  </div>;
}
