"use client";

import { displayAddress } from "@/lib/location/names";

import { useEffect, useId, useRef, useState } from "react";
import { LocateFixed, MapPin, Search } from "lucide-react";
import { IncidentMap } from "./incident-map";
import { capturePosition } from "@/lib/experience/device";
import { PermissionHelp, useExperience, useRememberDevice } from "./experience-settings";
import { promptText } from "@/lib/experience/prompt";
import { experienceCopy } from "@/lib/experience/copy";
import { clusterCopy } from "@/lib/cluster/copy";
import { statesAndTerritories } from "@/lib/location/admin";
import { compareGps, coordinates, type Coordinates, type GpsAttempt, type LocationFields } from "@/lib/location/model";
import type { PlaceResult } from "@/lib/location/geocoder";
import { locationCopy } from "@/lib/location/copy";
import { errorFor, messagesFor } from "@/lib/intake/locales";
import type { LanguageCode } from "@/lib/domain";
import { missingLocationFields } from "@/lib/location/validation";

type Props = {
  language: LanguageCode; place: LocationFields; update: (place: LocationFields, receipt?: string) => void; receipt: string;
  geocode: boolean; blocked: boolean; attempt: GpsAttempt | null; setAttempt: (attempt: GpsAttempt | null) => void;
  explanation: string; setExplanation: (value: string) => void;
  onVoiceField: (field: "city" | "location" | "gpsClarify") => void;
  confirmed: boolean; setConfirmed: (value: boolean) => void; spokenQuery: {value:string} | null;
  validationAttempt: number; onAddressClarify: () => void; onDeviceAddress: () => void;
};

export function LocationStep(props: Props) {
  const { place, update, language, geocode, blocked, attempt, setAttempt, onVoiceField } = props;
  const prefs = useExperience();
  const remember = useRememberDevice();
  const c = locationCopy(language);
  const x = experienceCopy(language);
  const route = clusterCopy(language);
  const m = messagesFor(language);
  const id = useId();
  const [search, setSearch] = useState<{value:string; spoken:Props["spokenQuery"]} | null>(null);
  const [results, setResults] = useState<PlaceResult[]>([]);
  const [fetching,setFetching] = useState(false);
  const [checking,setChecking] = useState(false);
  const [locationHelp, setLocationHelp] = useState(false);
  const [deviceAddress, setDeviceAddress] = useState<PlaceResult | null>(null);
  const [findingDevice, setFindingDevice] = useState(false);
  const deviceLookup = useRef<AbortController | null>(null);
  const [center, setCenter] = useState<Coordinates | null>(null);
  const [geocoded, setGeocoded] = useState(false);
  const [status,setStatus] = useState("");
  const [pendingPin,setPendingPin] = useState<Coordinates | null>(null);
  const lookup = useRef<AbortController | null>(null);
  const query = search && search.spoken === props.spokenQuery ? search.value : props.spokenQuery?.value ?? "";
  const coordinatesInput = useRef<{lat:HTMLInputElement|null;lon:HTMLInputElement|null}>({lat:null,lon:null});
  const point = attempt?.kind === "sample" ? attempt.sample : null;
  const missing = missingLocationFields(place, Boolean(props.receipt));
  const invalid = props.validationAttempt > 0 ? missing : [];
  const missingField = useRef<HTMLInputElement | null>(null);
  const confirmation = useRef<HTMLInputElement | null>(null);
  useEffect(() => {
    if (props.validationAttempt > 0) (missingField.current ?? confirmation.current)?.focus();
  }, [props.validationAttempt]);
  const gps = compareGps(place.pin,attempt);
  const canLookup = geocode && Boolean(prefs?.consent.includes("geocode"));
  const latest = useRef({update,place});
  useEffect(() => { latest.current = {update,place}; },[update,place]);

  async function request(input: string | Coordinates, controller: AbortController) {
    const body = new URLSearchParams({language,consent:"yes"});
    if (typeof input === "string") body.set("query",input);
    else { body.set("lat",String(input.lat)); body.set("lon",String(input.lon)); }
    const response = await fetch("/api/geocode",{method:"POST",body,signal:AbortSignal.any([controller.signal,AbortSignal.timeout(8500)])});
    if (!response.ok) throw new Error(response.status === 429 ? "limited" : "geocodeOff");
    return (await response.json()).results as PlaceResult[];
  }
  const execute = useRef(request);
  useEffect(() => { execute.current = request; });
  useEffect(() => {
    if (!canLookup || !pendingPin) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      lookup.current?.abort();
      lookup.current = controller;
      setFetching(true);
      void execute.current(pendingPin,controller).then((found) => {
        if (controller.signal.aborted) return;
        const current = latest.current;
        if (current.place.pin?.lat !== pendingPin.lat || current.place.pin.lon !== pendingPin.lon) return;
        if (!found[0]) { setStatus(c.noResults); return; }
        const {receipt, label: _label, ...fields} = found[0];
        void _label;
        setGeocoded(true);
        setStatus("");
        current.update(fields, receipt ?? undefined);
      }).catch(() => { if (!controller.signal.aborted) setStatus(c.geocodeOff); })
        .finally(() => { if (!controller.signal.aborted) setFetching(false); });
    },650);
    return () => { clearTimeout(timer); controller.abort(); };
  },[pendingPin,canLookup,c.geocodeOff,c.noResults]);

  async function find(value: string) {
    if (!canLookup || value.trim().length < 3) return;
    setPendingPin(null);
    lookup.current?.abort();
    const controller = new AbortController();
    lookup.current = controller;
    setFetching(true);
    setResults([]);
    setStatus("");
    try {
      const found = await execute.current(value.trim(),controller);
      if (!controller.signal.aborted) {
        setResults(found);
        if (!found.length) setStatus(c.noResults);
        if (!found.length) addressClarification.current();
      }
    } catch (error) { if (!controller.signal.aborted) setStatus(error instanceof Error && error.message === "limited" ? errorFor(language,"limited") : c.geocodeOff); }
    finally { if (!controller.signal.aborted) setFetching(false); }
  }
  const searchAction = useRef(find);
  const addressClarification = useRef(props.onAddressClarify);
  useEffect(() => { searchAction.current = find; addressClarification.current = props.onAddressClarify; });
  useEffect(() => {
    const value = props.spokenQuery?.value;
    lookup.current?.abort();
    if (!value || !canLookup) return;
    const timer = setTimeout(() => void searchAction.current(value), 550);
    return () => clearTimeout(timer);
  },[canLookup,props.spokenQuery]);
  useEffect(() => () => { lookup.current?.abort(); deviceLookup.current?.abort(); }, []);

  function edit(fields: LocationFields, receipt?: string) {
    lookup.current?.abort();
    setFetching(false);
    setPendingPin(null);
    setGeocoded(Boolean(receipt));
    update(fields, receipt);
  }
  function selectPin(pin: Coordinates) {
    edit(geocoded || props.receipt ? { address: "", locality: "", city: "", district: "", state: "", pin } : { ...place, pin });
    setResults([]);
    setStatus("");
    setPendingPin(pin);
  }
  async function readDevice() {
    setLocationHelp(false);
    setChecking(true);
    try {
      const result = await capturePosition();
      setAttempt(result);
      if (result.kind !== "sample") { setLocationHelp(true); setDeviceAddress(null); return; }
      setCenter({lat: result.sample.lat, lon: result.sample.lon});
      void remember?.("location");
      setDeviceAddress(null);
      if (canLookup) await findDevice(result.sample);

    }
    finally { setChecking(false); }
  }
  async function findDevice(sample: Coordinates) {
    deviceLookup.current?.abort();
    const controller = new AbortController();
    deviceLookup.current = controller;
    setFindingDevice(true);
    setStatus("");
    try {
      const [first] = await execute.current(sample, controller);
      if (!controller.signal.aborted) {
        setDeviceAddress(first ?? null);
        if (first) props.onDeviceAddress();
        if (!first) setStatus(c.noResults);
      }
    } catch {
      if (!controller.signal.aborted) setStatus(c.geocodeOff);
    } finally {
      if (!controller.signal.aborted) setFindingDevice(false);
    }
  }

  function typedPin() {
    const lat = coordinatesInput.current.lat?.value;
    const lon = coordinatesInput.current.lon?.value;
    const pin = lat && lon ? coordinates(Number(lat),Number(lon)) : null;
    if (pin) selectPin(pin);
    else setStatus(errorFor(language,"invalid"));
  }

  return <fieldset disabled={blocked} className="location-step">
    <p className="field-help">{c.deviceMapConsent}</p>
    <div className="location-tools">
      <button type="button" className="button button-outline" disabled={checking} onClick={() => void readDevice()}>
        <LocateFixed size={17} aria-hidden="true" />{checking ? m.analyzing : x.here}
      </button>

      {attempt && <span role="status">{point ? `${c.devicePosition} · ±${Math.ceil(point.accuracy)} m` : attempt.kind !== "sample" ? c[attempt.kind] : ""}</span>}
    </div>
    {point && <div className="location-summary stack">
      {deviceAddress && <><p dir="auto">{deviceAddress.label}</p><p>{promptText(language, "confirmPlace")}</p></>}
      {findingDevice && <p role="status">{m.analyzing}</p>}
      {!findingDevice && canLookup && !deviceAddress && <button type="button" className="button button-outline button-small"
        onClick={() => void findDevice(point)}>{c.reverse}</button>}
      {!findingDevice && <button type="button" className="button button-outline" onClick={() => {
        if (deviceAddress) {
          const { label, receipt, ...fields } = deviceAddress;
          void label;
          edit(fields, receipt ?? undefined);
          props.setConfirmed(missingLocationFields(fields, Boolean(receipt)).length === 0);
          setGeocoded(true);
          setResults([]);
        } else selectPin({lat:point.lat,lon:point.lon});
      }}>{x.usePin}</button>}
    </div>}
    {locationHelp && <PermissionHelp device="location" language={language} issue={attempt && attempt.kind !== "sample" ? attempt.kind : undefined} />}
    {geocode ? <>
      <div className="location-search">
        <label className="field">{c.search}<input value={query} dir="auto" maxLength={250} onFocus={() => onVoiceField("location")}
          onChange={(event) => {
            lookup.current?.abort();
            setFetching(false);
            setStatus("");
            setResults([]);
            setSearch({ value: event.target.value, spoken: props.spokenQuery });
          }} /></label>
        <button type="button" className="button button-outline" disabled={!canLookup || fetching || query.trim().length < 3} onClick={() => void find(query)}>
          <Search size={17} aria-hidden="true" />{c.search}
        </button>
      </div>
      {!canLookup && <a href="#settings">{x.settings} · {x.geocode}</a>}
    </> : <p className="field-help">{c.geocodeOff}</p>}
    {fetching && <p role="status">{m.analyzing}</p>}
    {status && <p role="status">{status}</p>}
    {results.length > 0 && <div><p>{results.length > 1 ? x.multiple : c.search}</p>
      <ul className="geo-results">{results.map(({label,receipt,...fields},index) => <li key={index}>
        <button type="button" className="button button-outline" onClick={() => {
          edit(fields, receipt ?? undefined);
          props.setConfirmed(missingLocationFields(fields, Boolean(receipt)).length === 0);
          setGeocoded(true);
          setCenter(fields.pin);
          setResults([]);
        }}>
          <MapPin size={16} aria-hidden="true" />{label}
        </button></li>)}</ul>
    </div>}
    <IncidentMap auto point={place.pin} center={center ?? place.pin} device={point} deviceLabel={c.devicePosition}
      label={c.incidentPin} unavailable={c.mapUnavailable} onPoint={selectPin} />
    <p className="map-legend"><span>{c.incidentPin}</span>{point && <span>{c.devicePosition}</span>}</p>
    <p className="field-help">{c.mapHelp}</p>
    <div className="location-summary" dir="auto">{displayAddress(place.address,place.locality,place.city,place.state)}</div>
    {props.validationAttempt > 0 && (invalid.length > 0 || !props.confirmed) && <p className="location-validation" role="alert">{c.placeRequired}
      {" "}{invalid.map((key) => key === "city" ? m.cityLabel : c[key]).join(" · ")}</p>}
    <div className="field-row address-fields">
        {(["address","city","state","locality","district"] as const).map((key) => <label className="field" key={key}>
          {key === "city" ? m.cityLabel : c[key]}
          <input value={place[key]} dir="auto" maxLength={{address:250,city:80,state:100,locality:120,district:100}[key]}
            aria-required={key !== "district" && (key !== "locality" || !props.receipt)} aria-invalid={key !== "district" && invalid.includes(key)}
            ref={key === invalid[0] ? missingField : undefined}
            list={key === "state" ? id+"-states" : undefined}
            onFocus={() => { if (key === "city" || key === "address") onVoiceField(key === "city" ? "city" : "location"); }}
            onChange={(event) => edit({...place,[key]:event.target.value})} />
        </label>)}
        <datalist id={id+"-states"}>{statesAndTerritories.map((state) => <option value={state} key={state} />)}</datalist>
    </div>
    <details className="review-details">
      <summary>{c.coordinatesPanel}</summary>
      <div className="review-form">
        <div className="field-row" key={place.pin ? `${place.pin.lat}:${place.pin.lon}` : "none"}>
          <label className="field">{c.lat}<input inputMode="decimal" defaultValue={place.pin?.lat} ref={(node)=>{coordinatesInput.current.lat=node;}} /></label>
          <label className="field">{c.lon}<input inputMode="decimal" defaultValue={place.pin?.lon} ref={(node)=>{coordinatesInput.current.lon=node;}} /></label>
        </div>
        <div className="form-footer"><button type="button" className="button button-outline" onClick={typedPin}>{c.setPin}</button>
          {place.pin && <button type="button" className="button button-outline" onClick={() => edit({...place,pin:null})}>{c.clearPin}</button>}</div>
      </div>
    </details>
    {place.pin && attempt && <p role="status">{c[gps.status]}</p>}
    {(gps.status === "mismatch" || props.explanation) && <label className="field">{c.explanation}
      <textarea maxLength={500} value={props.explanation} onFocus={() => onVoiceField("gpsClarify")} onChange={(event) => props.setExplanation(event.target.value)} />
    </label>}
    <p className="field-help">{props.receipt ? route.addressMatched : route.verifyAddress}</p>
    <label className="checkbox-label"><input ref={confirmation} type="checkbox" checked={props.confirmed}
      aria-invalid={!props.confirmed && props.validationAttempt > 0 && !invalid.length}
      onChange={(event) => props.setConfirmed(event.target.checked)} />{c.confirmPlace}</label>
  </fieldset>;
}
