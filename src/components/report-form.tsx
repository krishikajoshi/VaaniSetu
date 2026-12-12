"use client";

import { AudioLines, Check, CircleStop, Keyboard, Mic, Trash2, Volume2 } from "lucide-react";
import { useEffect, useRef, useState, useSyncExternalStore, type FormEvent, type SyntheticEvent } from "react";
import { PermissionHelp, useExperience, WisprField } from "./experience-settings";
import { experienceCopy } from "@/lib/experience/copy";
import { promptText } from "@/lib/experience/prompt";
import { duplicateAnswer, extractSpokenAddress, type SpokenPlace } from "@/lib/location/spoken";
import { knownCity } from "@/lib/location/names";
import { missingLocationFields } from "@/lib/location/validation";
import { LocationStep } from "@/components/location-step";
import { PhotoStep } from "@/components/photo-step";
import { TriageStep, type ClusterSelection } from "@/components/triage-step";
import { clusterCopy } from "@/lib/cluster/copy";
import type { Triage } from "@/lib/db/phase4-receipts";
import { locationCopy } from "@/lib/location/copy";
import { compareGps, emptyLocation, parseLocation, type GpsAttempt, type LocationFields } from "@/lib/location/model";
import type { PhotoPreview } from "@/lib/verify/model";
import { Notice } from "@/components/ui";
import { canRecord, useRecorder } from "@/components/use-recorder";
import { browserSpeech, type SpeechSession } from "@/lib/ai/browser-speech";
import { categories, languages, maxTranscript, type Category, type LanguageCode } from "@/lib/domain";
import {
  complaintTitle, hasIssue, hasPlace, languageCode, localAnalysis, maxTitle, needsLanguageReview,
  spokenConfirmation, type Analysis, type Prompt, type Transcript,
} from "@/lib/intake/details";
import { categoriesFor, errorFor, messagesFor } from "@/lib/intake/locales";
import { maxAudioSeconds } from "@/lib/intake/wav";

const subscribe = () => () => {};
const serverCapability = () => null;
type CapturePrompt = Exclude<Prompt, "greeting" | "addressClarify" | "locationRequired" | "photo" | "confirmPlace" | "categoryClarify" | "filed">;
type VoiceClip = { blob: Blob; url: string; purpose: CapturePrompt };
const phases = ["capture", "details", "place", "evidence", "review"] as const;
type Phase = (typeof phases)[number];
type Draft = { payload: Record<string, unknown>; photo: PhotoPreview | null };

class IntakeRequestError extends Error {}

async function sendIntake(task: string, body: FormData | URLSearchParams, signal?: AbortSignal) {
  try {
    const response = await fetch(task, { method: "POST", headers: { Accept: "application/json" }, body, signal, cache: "no-store" });
    if (!response.ok) {
      const error = await response.json().catch(() => ({}));
      throw new IntakeRequestError(typeof error.error === "string" ? error.error : "unavailable");
    }
    return response;
  } catch (error) {
    if (error instanceof IntakeRequestError) throw error;
    throw new IntakeRequestError("network");
  }
}

function measurePlayback(event: SyntheticEvent<HTMLAudioElement>) {
  if (performance.getEntriesByName("vaanisetu-prompt-ready").length) {
    const timing = performance.measure("vaanisetu-playback", "vaanisetu-prompt-ready");
    event.currentTarget.dataset.playbackMs = timing.duration.toFixed(1);
    performance.clearMarks("vaanisetu-prompt-ready");
  }
}

function errorKey(error: unknown) {
  return error instanceof IntakeRequestError ? error.message : "unavailable";
}

function SpeechLevel({ values }: { values: number[] }) {
  const history = Array.from({ length: 23 }, (_, index) => values[index - (23 - values.length)] ?? 0);
  return <div className="speech-level" aria-hidden="true">
    {history.map((level, index) => <span key={index} style={{ height: `${4 + Math.min(38, level * 64)}px` }} />)}
  </div>;
}

export function ReportForm({ initialLanguage, configured, canShare, geocode, vision, semanticConfigured, draft, evaluation, prior }: {
  prior?: { id: string; ticket: string }; initialLanguage: LanguageCode; evaluation: boolean; configured: boolean; canShare: boolean; geocode: boolean; vision: boolean; semanticConfigured: boolean; draft: Draft | null;
}) {
  const prefs = useExperience();
  const preferred = prefs?.interface ?? initialLanguage;
  const spoken = prefs?.spoken ?? initialLanguage;
  const experience = experienceCopy(preferred);
  const recorder = useRecorder();
  const micAvailable = useSyncExternalStore(subscribe, canRecord, serverCapability);
  const speechAvailable = useSyncExternalStore(subscribe, browserSpeech.available, serverCapability);
  const [phase, setPhase] = useState<Phase>("capture");
  const [contentLanguage, setContentLanguage] = useState(spoken);
  const [transcript, setTranscript] = useState("");
  const [place, setPlace] = useState<LocationFields>(emptyLocation);
  const [placeTurn, setPlaceTurn] = useState<"city" | "location" | "gpsClarify">("city");
  const [locationConfirmed, setLocationConfirmed] = useState(false);
  const [locationReceipt, setLocationReceipt] = useState("");
  const [gps, setGps] = useState<GpsAttempt | null>(null);
  const allowedGps = gps;
  const [explanation, setExplanation] = useState("");
  const [photo, setPhoto] = useState<PhotoPreview | null>(null);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [assessingPhoto, setAssessingPhoto] = useState(false);
  const [draftBusy, setDraftBusy] = useState(false);
  const [savedDraft, setSavedDraft] = useState(draft);
  const [draftNotice, setDraftNotice] = useState(false);
  const { city, address: location } = place;
  const [typed, setTyped] = useState(false);
  const [micHelp, setMicHelp] = useState(false);
  const externalConsent = Boolean(prefs?.consent.includes("ai"));
  const browserConsent = Boolean(prefs?.consent.includes("browserSpeech"));
  const [guide,setGuide] = useState(false);
  const [muted,setMuted] = useState(false);
  const [correction,setCorrection] = useState(false);
  const [spokenQuery,setSpokenQuery] = useState<{ value:string } | null>(null);
  const [locationValidation, setLocationValidation] = useState(0);
  const [addressClarification, setAddressClarification] = useState(false);
  const player = useRef<HTMLAudioElement>(null);
  const promptOperation = useRef<AbortController | null>(null);
  const promptClips = useRef(new Map<string, Blob>());
  const localPrompt = useRef(false);
  const played = useRef("");
  const [requestDemo,setRequestDemo] = useState(false);
  const [fiction, setFiction] = useState(false);
  const captureConsent = useRef({ externalConsent, fiction });
  useEffect(() => { captureConsent.current = { externalConsent, fiction }; }, [externalConsent, fiction]);
  const [analysis, setAnalysis] = useState<Analysis | null>(null);
  const [analysisReceipt, setAnalysisReceipt] = useState("");
  const [speech, setSpeech] = useState<(Transcript & { receipt: string | null }) | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [languageAcknowledged, setLanguageAcknowledged] = useState(false);
  const [clip, setClip] = useState<VoiceClip | null>(null);
  const [originalClip, setOriginalClip] = useState<VoiceClip | null>(null);
  const [retainAudio, setRetainAudio] = useState(false);
  const [shareAudio, setShareAudio] = useState(false);
  const [category, setCategory] = useState("");
  const [title, setTitle] = useState("");
  const titleEdited = useRef(false);
  const categoryEdited = useRef(false);
  const [semanticConsent, setSemanticConsent] = useState(false);
  const [preview, setPreview] = useState<(Triage & { receipt: string; analysisReceipt:string }) | null>(null);
  const [selection, setSelection] = useState<ClusterSelection>({ target: "", decision: null });
  const [routeChoice, setRouteChoice] = useState("");
  const [routeReason, setRouteReason] = useState("");
  const [error, setError] = useState("");
  const [activity, setActivity] = useState<"transcribe" | "triage" | "save" | "browser" | null>(null);
  const analysisOperation = useRef<AbortController | null>(null);
  const analysisPending = useRef<Promise<string> | null>(null);
  const [enriching, setEnriching] = useState(false);
  const [promptAudio, setPromptAudio] = useState<{ url: string; prompt: Prompt; language: LanguageCode } | null>(null);
  const [retryClip, setRetryClip] = useState(false);
  const speechRef = useRef<SpeechSession | null>(null);
  const clipUrl = useRef("");
  const originalUrl = useRef("");
  const promptUrl = useRef("");
  const operation = useRef<AbortController | null>(null);
  const promptHeading = useRef<HTMLHeadingElement>(null);

  const copy = messagesFor(preferred);
  const geo = locationCopy(preferred);
  const cluster = clusterCopy(preferred);
  const localizedCategory = categoriesFor(preferred);
  const mismatch = needsLanguageReview(transcript, contentLanguage, speech?.detected);
  const selectedCandidate = preview?.candidates.find((candidate) => candidate.id === selection.target);
  const canSpeakLink = phase === "review" && !selection.decision && selectedCandidate?.quality === "probable" && !selectedCandidate.alreadyLinked;
  const canConfirmDetails = phase !== "review" || Boolean(preview && selection.decision);
  const prompt: CapturePrompt = correction && phase === "review" ? "routeCorrection" : phase === "capture"
    ? speech?.uncertain || analysis?.needsClarification || error === "unclear" ? "clarify" : "describe"
    : phase === "place" ? placeTurn : phase === "details" ? "clarify" : canSpeakLink ? "duplicate" : "confirm";
  const target: CapturePrompt = prompt;
  const working = activity !== null || recorder.state !== "idle" || photoBusy || draftBusy;
  const recording = recorder.state === "recording";
  const requesting = recorder.state === "requesting";
  const micLabel = recording ? copy.stop : requesting ? copy.cancel : clip?.purpose === target ? copy.rerecord : copy.record;
  const elapsed = `0:${String(recorder.seconds).padStart(2, "0")}`;

  useEffect(() => () => {
    operation.current?.abort();
    analysisOperation.current?.abort();
    promptOperation.current?.abort();
    const session = speechRef.current;
    speechRef.current = null;
    session?.abort();
    if (clipUrl.current) URL.revokeObjectURL(clipUrl.current);
    if (promptUrl.current) URL.revokeObjectURL(promptUrl.current);
    if (originalUrl.current) URL.revokeObjectURL(originalUrl.current);
  }, []);

  function resetCategory() { categoryEdited.current = false; setCategory(""); }

  function noteChange() {
    analysisOperation.current?.abort();
    analysisOperation.current = null;
    analysisPending.current = null;
    setEnriching(false);
    setAnalysis(null);
    setAnalysisReceipt("");
    if (spokenQuery) {
      setSpokenQuery(null);
      setLocationReceipt("");
      setLocationConfirmed(false);
      setPlace(emptyLocation);
    }
    setConfirmed(false);
  }

  function showPhase(next: Phase) {
    setPhase(next);
    window.requestAnimationFrame(() => promptHeading.current?.focus());
  }

  function discardOriginal() {
    if (originalUrl.current) URL.revokeObjectURL(originalUrl.current);
    originalUrl.current = "";
    setOriginalClip(null);
    setRetainAudio(false);
    setShareAudio(false);
  }

  function discard() {
    if (clipUrl.current) URL.revokeObjectURL(clipUrl.current);
    clipUrl.current = "";
    if (clip?.blob === originalClip?.blob) discardOriginal();
    setClip(null);
    setRetryClip(false);
  }

  function applySpeech(purpose: CapturePrompt, result: Transcript & { receipt: string | null }) {
    if (purpose === "routeCorrection") {
      if (result.uncertain) { setError("unclear"); return; }
      setRouteChoice("manual");
      setRouteReason(result.transcript.trim().slice(0,500));
      setCorrection(false);
      setConfirmed(false);
      return;
    }
    if (purpose === "duplicate") {
      const answer = duplicateAnswer(result.transcript);
      if (!result.uncertain && answer && selectedCandidate) {
        setSelection({target:selectedCandidate.id,decision:answer});
        setConfirmed(false);
        return;
      }
      if (!result.uncertain && spokenConfirmation(result.transcript, spoken) && selectedCandidate?.quality === "probable" && !selectedCandidate.alreadyLinked) {
        setSelection({ target: selectedCandidate.id, decision: "same" });
        setConfirmed(false);
      } else setError("unclear");
      return;
    }
    if (purpose === "confirm") {
      if (!result.uncertain && spokenConfirmation(result.transcript, spoken)) setConfirmed(true);
      else setError("unclear");
      return;
    }
    if (purpose === "clarify" && transcript && (phase === "details" || analysis?.needsClarification)) {
      if (result.uncertain || !hasIssue(result.transcript)) { setError("unclear"); setTyped(true); return; }
      const text = `${transcript.trim()} ${result.transcript.trim()}`.slice(0, maxTranscript);
      setTranscript(text);
      resetCategory();
      setConfirmed(false);
      const clarified = localAnalysis({ transcript:result.transcript, language:contentLanguage, city:"", location:"" });
      reviewIssue({ transcript: text, language: contentLanguage }, clarified.needsClarification ? null : clarified.category);
    } else if (purpose === "describe" || purpose === "clarify") {
      noteChange();
      resetCategory();
      setSpeech(result);
      const originalLanguage = languageCode(result.detected) ?? spoken;
      const text = result.transcript.slice(0,maxTranscript);
      setTranscript(text);
      setContentLanguage(originalLanguage);
      setLanguageAcknowledged(!result.uncertain);
      setTyped(result.uncertain);
      if (!result.uncertain && hasIssue(text)) void reviewIssue({transcript:text,language:originalLanguage});
    } else {
      if (purpose === "city") {
        if (result.uncertain) { clarifyAddress(); return; }
        const name = result.transcript.trim().replace(/^(?:city\s*[:：]|(?:the )?city is|i (?:am|'m) in|it is in|in)\s*/iu, "")
          .replace(/[.!?।]+$/u, "").trim();
        if (!hasPlace(name, 80) || name.split(/\s+/u).length > 5) { clarifyAddress(); return; }
        setLocationReceipt("");
        setPlace((value) => ({ ...value, city: knownCity(name) ?? name }));
        setLocationConfirmed(false);
        setAddressClarification(false);
        setPlaceTurn("location");
      } else if (purpose === "gpsClarify") {
        setExplanation(result.transcript.slice(0, 500));
      } else {
        const address = !result.uncertain && extractSpokenAddress(result.transcript);
        if (!address) { clarifyAddress(); return; }
        applyAddress(address);
      }
    }
    if (result.uncertain) setError("unclear");
  }

  async function transcribe(blob: Blob, purpose: CapturePrompt) {
    if (!configured || !captureConsent.current.externalConsent || !captureConsent.current.fiction) {
      setTyped(true);
      if (configured) {
        setError("consent");
        setRetryClip(true);
      }
      return;
    }
    const controller = new AbortController();
    operation.current = controller;
    setActivity("transcribe");
    setError("");
    setRetryClip(false);
    const body = new FormData();
    body.set("audio", blob, "report.wav");
    body.set("language", spoken);
    body.set("purpose", purpose);
    body.set("micConsent", "yes");
    body.set("externalConsent", "yes");
    body.set("demoConsent", "agreed");
    try {
      const response = await sendIntake("/api/intake/transcribe", body, controller.signal);
      applySpeech(purpose, await response.json());
    } catch (failure) {
      if (!controller.signal.aborted) {
        setError(errorKey(failure));
        setRetryClip(true);
        setTyped(true);
      }
    } finally {
      if (operation.current === controller) {
        operation.current = null;
        setActivity(null);
      }
    }
  }

  function startRecording() {
    stopPrompt();
    if (micAvailable !== true) { setMicHelp(true); return; }
    setMicHelp(false);
    if (!fiction && externalConsent && configured) setRequestDemo(true);
    if (externalConsent) setGuide(true);
    setError("");
    if (target === "confirm") setConfirmed(false);
    void recorder.start((blob) => {
      if (clipUrl.current) URL.revokeObjectURL(clipUrl.current);
      const url = URL.createObjectURL(blob);
      clipUrl.current = url;
      setClip({ blob, url, purpose: target });
      if (target === "describe" || target === "clarify" && phase === "capture" && !analysis?.needsClarification) {
        discardOriginal();
        originalUrl.current = URL.createObjectURL(blob);
        setOriginalClip({ blob, url: originalUrl.current, purpose: target });
        setSpeech(null);
        setLanguageAcknowledged(false);
      }
      void transcribe(blob, target);
    });
  }

  function startBrowser() {
    stopPrompt();
    if (speechRef.current) { speechRef.current.stop(); return; }
    if (!browserConsent) { setError("consent"); return; }
    if (!fiction) { setRequestDemo(true); return; }
    setGuide(true);
    setError("");
    if (target === "confirm") setConfirmed(false);
    setActivity("browser");
    let text = "";
    let failed = false;
    try {
      const session = browserSpeech.start(spoken, {
        started() {},
        ended() {
          if (speechRef.current !== session) return;
          speechRef.current = null;
          setActivity(null);
          if (text && !failed) {
            if (target === "describe" || target === "clarify" && phase === "capture" && !analysis?.needsClarification) {
              if (clip?.purpose === "describe") discard();
              discardOriginal();
            }
            applySpeech(target, { transcript: text, detected: null, uncertain: false, receipt: null });
          }
          else if (!failed) setError("unclear");
        },
        failed(code) {
          failed = true;
          if (speechRef.current === session) setError(code);
        },
        result(final) { if (final) text = `${text} ${final}`.trim().slice(0, maxTranscript); },
      });
      speechRef.current = session;
    } catch {
      setActivity(null);
      setError("unavailable");
    }
  }

  function stopPrompt() {
    promptOperation.current?.abort();
    player.current?.pause();
    if (localPrompt.current) window.speechSynthesis?.cancel();
    localPrompt.current = false;
    setPromptAudio(null);
  }

  async function listen(request: Prompt) {
    if (!externalConsent || !fiction || recorder.state !== "idle" || speechRef.current) return;
    promptOperation.current?.abort();
    const controller = new AbortController();
    promptOperation.current = controller;
    try {
      const key = `${spoken}:${request}`;
      let blob = promptClips.current.get(key);
      if (!blob) {
        const response = await sendIntake("/api/intake/speak", new URLSearchParams({
          language: spoken, prompt: request, externalConsent: "yes", demoConsent: "agreed",
        }), controller.signal);
        blob = await response.blob();
        if (controller.signal.aborted || !captureConsent.current.externalConsent) return;
        if (promptClips.current.size >= 12) promptClips.current.delete(promptClips.current.keys().next().value!);
        promptClips.current.set(key, blob);
      }
      performance.mark("vaanisetu-prompt-ready");
      if (promptUrl.current) URL.revokeObjectURL(promptUrl.current);
      promptUrl.current = URL.createObjectURL(blob);
      setPromptAudio({ url: promptUrl.current, prompt: request, language: spoken });
    } catch (failure) {
      if (!controller.signal.aborted) setError(errorKey(failure));
    }
  }

  function speakLocationNotice(request: "addressClarify" | "locationRequired" | "confirmPlace") {
    if (muted || recorder.state !== "idle" || speechRef.current) return;
    stopPrompt();
    if (configured && externalConsent && fiction) { void listen(request); return; }
    const voices = window.speechSynthesis;
    const voice = voices?.getVoices().find((voice) => voice.localService && voice.lang.split("-")[0] === spoken.split("-")[0]);
    if (!voice) return;
    const sentence = new SpeechSynthesisUtterance(promptText(spoken, request));
    sentence.voice = voice;
    sentence.lang = spoken;
    localPrompt.current = true;
    voices.speak(sentence);
  }

  function clarifyAddress() {
    setAddressClarification(true);
    setError("");
    speakLocationNotice("addressClarify");
  }

  function applyAddress(address: SpokenPlace) {
    setAddressClarification(false);
    setLocationReceipt("");
    setLocationConfirmed(false);
    setSpokenQuery({value:address.query});
    setPlace({address:address.address, city:address.city, state:address.state, locality:address.locality, district:"", pin:null});
  }

  const playback = useRef(listen);
  useEffect(() => { playback.current = listen; });
  const voiceTurn = phase === "capture" || phase === "place" || phase === "evidence" || phase === "details" && !category ||
    phase === "review" && (canConfirmDetails || canSpeakLink || correction);
  const audioTurn: Prompt = phase === "evidence" ? "photo" : phase === "details" ? "categoryClarify" :
    phase === "place" && locationReceipt && !locationConfirmed ? "confirmPlace" : prompt;
  useEffect(() => {
    if (!guide || muted || working || !configured || !externalConsent || !fiction || !voiceTurn) return;
    const key = `${phase}:${audioTurn}:${spoken}`;
    if (played.current === key) return;
    const request = !played.current && audioTurn === "describe" ? "greeting" : audioTurn;
    played.current = key;
    void playback.current(request);
  },[guide,muted,working,configured,externalConsent,fiction,voiceTurn,phase,audioTurn,spoken]);

  function goToPlace(knownCityName = city) {
    setPlaceTurn(geocode || hasPlace(knownCityName, 80) ? "location" : "city");
    setError("");
    setLocationValidation(0);
    showPhase("place");
  }

  async function enrichIssue(input: {transcript:string; language:LanguageCode; city:string; location:string}) {
    analysisOperation.current?.abort();
    const controller = new AbortController();
    analysisOperation.current = controller;
    setEnriching(true);
    try {
      const response = await sendIntake("/api/intake/analyze", new URLSearchParams({ ...input, externalConsent: "yes", demoConsent: "agreed" }), controller.signal);
      const {analysis: output, receipt} = await response.json() as {analysis:Analysis; receipt:string};
      if (controller.signal.aborted || !captureConsent.current.externalConsent) return "";
      // Keep the fields already shown to the citizen stable. The receipt supplies translation and the officer summary.
      setAnalysis((current) => current && { ...current, translation:output.translation, translationUnavailable:output.translationUnavailable,
        summary:output.summary, category:current.category ?? output.category, clues:output.clues.length ? output.clues : current.clues });
      if (output.category && !categoryEdited.current) setCategory(output.category);
      if (!titleEdited.current && !localAnalysis(input).category && output.category)
        setTitle(complaintTitle(output.translation ?? input.transcript,output.category) ?? "");
      setAnalysisReceipt(receipt);
      return receipt;
    } catch {
      if (!controller.signal.aborted) setAnalysis((current) => current && { ...current, translationUnavailable: input.language !== "en-IN" });
      return "";
    } finally {
      if (analysisOperation.current === controller) {
        analysisOperation.current = null;
        setEnriching(false);
      }
    }
  }

  function reviewIssue(answer?: {transcript:string; language:LanguageCode}, clarifiedCategory:Category | null = null) {
    setError("");
    if (!hasIssue((answer?.transcript ?? transcript).trim())) { setTyped(true); setError("unclear"); return; }
    if (!answer && mismatch && !languageAcknowledged) { setError("language"); return; }
    if (analysis && !answer) { showPhase("details"); return; }
    const input = { transcript: (answer?.transcript ?? transcript).trim(), language: answer?.language ?? contentLanguage, city: "", location: "" };
    const output = localAnalysis(input);
    setAnalysis(output);
    setAnalysisReceipt("");
    if (configured && externalConsent && fiction) analysisPending.current = enrichIssue(input);
    if (!titleEdited.current) setTitle(output.title ?? "");
    if (clarifiedCategory) {
      categoryEdited.current = true;
      setCategory(clarifiedCategory);
    } else if (!categoryEdited.current) setCategory(output.category ?? "");
    const addressStart = performance.now();
    const address = extractSpokenAddress(input.transcript, false);
    performance.measure("vaanisetu-address-extraction", { start: addressStart, end: performance.now() });
    if (address && (!place.address || spokenQuery)) applyAddress(address);
    setConfirmed(false);
    if (clarifiedCategory || output.category && !output.needsClarification) goToPlace(address?.city || city);
    else showPhase("details");
  }

  function proceedToEvidence() {
    if (!locationConfirmed || missingLocationFields(place, Boolean(locationReceipt)).length) {
      setError("placeRequired");
      setLocationValidation((value) => value + 1);
      speakLocationNotice("locationRequired");
      return;
    }
    setError("");
    showPhase("evidence");
  }

  function recoverDraft(draft: Draft) {
    const { payload } = draft;
    const language = languageCode(payload.language) ?? preferred;
    setContentLanguage(language);
    setTranscript(typeof payload.text === "string" ? payload.text : "");
    titleEdited.current = Boolean(payload.title);
    categoryEdited.current = Boolean(payload.category);
    setTitle(typeof payload.title === "string" ? payload.title : "");
    setCategory(typeof payload.category === "string" ? payload.category : "");
    setExplanation(typeof payload.explanation === "string" ? payload.explanation : "");
    setPlace(parseLocation(payload.place) ?? emptyLocation);
    setLocationReceipt("");
    setPhoto(draft.photo);
    setGps(null);
    setFiction(true);
    setTyped(true);
    setSpeech(null);
    discard();
    discardOriginal();
    noteChange();
    setLocationConfirmed(false);
    setLanguageAcknowledged(false);
    setDraftNotice(false);
    setError("");
    showPhase("capture");
  }

  async function draftAction(action: "save" | "delete") {
    if (action === "save" && !fiction) { setRequestDemo(true); return; }
    setDraftBusy(true);
    setError("");
    try {
      await sendIntake("/api/drafts", new URLSearchParams({
        action, transcript, title, language: contentLanguage, place: JSON.stringify(place), category,
        explanation, photoId: photo?.id ?? "", demoConsent: "agreed",
      }));
      setSavedDraft(action === "delete" ? null : { payload: { text: transcript, title, language: contentLanguage, place, category, explanation }, photo });
      if (action === "delete" && savedDraft?.photo?.id === photo?.id) setPhoto(null);
      setDraftNotice(action === "save");
    } catch (failure) { setError(errorKey(failure)); }
    finally { setDraftBusy(false); }
  }

  function triageFields() {
    return {
      transcript: transcript.trim(), city: city.trim(), location: location.trim(), category, language: contentLanguage,
      recurrence: prior?.id ?? "", analysisReceipt, photoId: photo?.id ?? "", place: JSON.stringify(place), locationConfirmed: locationConfirmed ? "yes" : "no",
      gpsConsent: allowedGps ? "yes" : "no", gps: JSON.stringify(allowedGps), explanation,
      locationReceipt, demoConsent: fiction ? "agreed" : "", semanticConsent: semanticConsent && fiction ? "yes" : "no",
    };
  }

  async function findMatches() {
    if (!photo || !locationConfirmed) return;
    setConfirmed(false);
    setPreview(null);
    setSelection({ target: "", decision: null });
    setRouteChoice("");
    setRouteReason("");
    setError("");
    const controller = new AbortController();
    operation.current = controller;
    setActivity("triage");
    try {
      const fields = triageFields();
      if (analysisPending.current) fields.analysisReceipt = await analysisPending.current;
      if (controller.signal.aborted) return;
      const response = await sendIntake("/api/triage", new URLSearchParams(fields), controller.signal);
      const data = await response.json() as Triage & { receipt: string };
      setPreview({...data, candidates: prior ? [] : data.candidates, analysisReceipt:fields.analysisReceipt});
      if (prior) { setSelection({ target: "", decision: "new" }); return; }
      setSelection({ target: data.candidates.length === 1 ? data.candidates[0].id : "",
        decision: data.candidates.length ? null : "new" });
    } catch (failure) {
      if (controller.signal.aborted) return;
      const reason = errorKey(failure);
      if (reason === "expired") { noteChange(); showPhase("capture"); }
      if (reason === "photoRequired") { setPhoto(null); showPhase("evidence"); }
      if (reason === "placeRequired") showPhase("place");
      setError(reason);
    } finally {
      if (operation.current === controller) {
        operation.current = null;
        setActivity(null);
      }
    }
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (phase !== "review" || working || !confirmed || !fiction || !photo || !locationConfirmed || !preview || !selection.decision) return;
    const body = new FormData();
    const fields = {
      ...triageFields(), analysisReceipt:preview.analysisReceipt, title: title.trim(), selectedLanguage: spoken, confirmed: "yes", demoConsent: "agreed",
      languageAcknowledged: languageAcknowledged ? "yes" : "no", speechReceipt: speech?.receipt ?? "",
      retainAudio: retainAudio ? "yes" : "no", shareAudio: retainAudio && shareAudio ? "yes" : "no",
      micConsent: originalClip ? "yes" : "no", submissionKey: photo.id, triageReceipt: preview.receipt,
      clusterDecision: selection.decision, clusterTarget: selection.target, routeChoice, routeReason,
    };
    for (const [key, value] of Object.entries(fields)) body.set(key, value);
    if (retainAudio && originalClip) body.set("audio", originalClip.blob, "report.wav");

    const controller = new AbortController();
    operation.current = controller;
    setActivity("save");
    setError("");
    try {
      const response = await sendIntake("/api/reports", body, controller.signal);
      const { location } = await response.json() as { location: string };
      window.location.assign(location);
    } catch (failure) {
      if (!controller.signal.aborted) {
        const reason = errorKey(failure);
        if (reason === "expired") {
          setAnalysis(null);
          setAnalysisReceipt("");
          setSpeech((value) => value ? { ...value, receipt: null } : null);
          setConfirmed(false);
          showPhase("capture");
        }
        if (reason === "photoRequired") { setPhoto(null); showPhase("evidence"); }
        if (reason === "placeRequired") showPhase("place");
        if (reason === "triageRequired" || reason === "triageChanged" || reason === "routeChoice") {
          setPreview(null);
          setConfirmed(false);
        }
        setError(reason);
      }
    } finally {
      if (operation.current === controller) {
        operation.current = null;
        setActivity(null);
      }
    }
  }

  const stepNames = [copy.capture, geo.details, geo.place, geo.evidence, copy.review];
  const step = phases.indexOf(phase);
  const gpsResult = compareGps(place.pin, allowedGps);
  const status = activity === "transcribe" || recorder.state === "finishing" ? copy.processing
    : activity === "triage" ? cluster.checking
    : activity === "browser" ? copy.listening
    : recorder.state === "requesting" ? copy.requesting
    : recording ? copy.recording : "";

  return (
    <div className="intake" lang={preferred}>
      <div className="intake-header">
        <div className="section-heading">
          <span className="step-icon"><AudioLines size={23} aria-hidden="true" /></span>
          <div><h2 id="report-heading">{copy.heading}</h2><p>{copy.demoOnly}</p></div>
        </div>
      </div>
      {prior && <Notice>Report issue again · {prior.ticket}</Notice>}
      <ol className="intake-progress phase3-progress" aria-label={copy.heading}>
        {stepNames.map((name, index) => <li key={index} aria-current={index === step ? "step" : undefined}>
          {index < step && <Check size={15} aria-hidden="true" />}{name}
        </li>)}
      </ol>
      <form onSubmit={save} className="report-form">
        {phase === "review" && preview && <button type="button" className="button button-outline button-small"
          aria-pressed={correction} disabled={working} onClick={()=>setCorrection(!correction)}>{experience.authorityVoice}</button>}
        {phase === "review" && preview && <TriageStep language={preferred} preview={preview} receipt={preview.receipt} photoId={photo?.id ?? ""} selection={selection}
          choose={(value) => { setSelection(value); setConfirmed(false); }}
          routeChoice={routeChoice} setRouteChoice={(value) => { setRouteChoice(value); setConfirmed(false); }}
          reason={routeReason} setReason={(value) => { setRouteReason(value); setConfirmed(false); }} busy={working} />}
        {phase === "review" && !preview && activity === "triage" && <p role="status">{cluster.checking}</p>}
        {phase === "review" && !preview && !working && <button type="button" className="button button-outline"
          onClick={() => void findMatches()}>{cluster.refresh}</button>}
        {(phase === "capture" || phase === "place" || phase === "details" && !category || phase === "review" && (canConfirmDetails || canSpeakLink || correction)) && <section className="voice-panel intake-voice" aria-labelledby="intake-prompt">
          <h3 id="intake-prompt" ref={promptHeading} tabIndex={-1} aria-live="polite">{promptText(preferred,phase === "details" ? "categoryClarify" : prompt)}</h3>
          <div className="voice-visual">
            <button type="button" className={recording ? "intake-mic intake-mic-active" : "intake-mic"}
              aria-label={micLabel}
              disabled={!recording && !requesting && working}
              onClick={recording ? recorder.stop : requesting ? recorder.cancel : startRecording}>
              {recording ? <CircleStop size={30} aria-hidden="true" /> : <Mic size={31} aria-hidden="true" />}
            </button>
            <div className="intake-meter">
              <SpeechLevel values={recording ? recorder.levels : []} />
              <div className="intake-time"><span>{micLabel}</span><span>{elapsed} / 0:{maxAudioSeconds}</span></div>
            </div>
          </div>
          <p className="intake-live voice-note" role="status" aria-live="polite">{status}</p>
          <div className="voice-actions">
            {configured && !guide && <button type="button" className="button button-voice-outline" disabled={working || !externalConsent}
              onClick={() => { if (!fiction) setRequestDemo(true); setMuted(false); setGuide(true); }}><Volume2 size={17} aria-hidden="true" />{experience.begin}</button>}
            {configured && guide && <button type="button" className="button button-voice-outline" disabled={working || !externalConsent || !fiction}
              onClick={() => {setMuted(false); void listen(audioTurn);}}><Volume2 size={17} aria-hidden="true" />{copy.audioQuestion}</button>}
            {guide && <button type="button" className="button button-voice-outline" aria-pressed={muted}
              onClick={() => { if (!muted) stopPrompt(); setMuted(!muted); }}>{experience.mute}</button>}
            {guide && promptAudio && <button type="button" className="button button-voice-outline" onClick={stopPrompt}>{experience.stopVoice}</button>}
            {speechAvailable && <button type="button" className="button button-voice-outline" disabled={working && activity !== "browser"} onClick={startBrowser}>
              {activity === "browser" ? copy.stop : copy.browser}</button>}
            {phase === "capture" && !typed && <button type="button" className="button button-voice-outline" onClick={() => {
              if (requesting) recorder.cancel();
              setTyped(true);
              window.requestAnimationFrame(() => document.getElementById("transcript")?.focus());
            }}><Keyboard size={17} aria-hidden="true" />{copy.type}</button>}
          </div>
          {(micHelp || recorder.error === "micDenied" || recorder.error === "micUnavailable") && <PermissionHelp
            device="microphone" language={preferred} issue={recorder.error === "micDenied" ? "denied" :
              recorder.error === "micUnavailable" || micAvailable === false ? "unavailable" : undefined} />}
          {((configured && !externalConsent) || error === "consent" && !browserConsent) && <a className="voice-note" href="#settings">
            {experience.processingHeading} · {experience.settings}
          </a>}
          {!muted && promptAudio && (promptAudio.prompt === audioTurn || promptAudio.prompt === "greeting" && prompt === "describe" ||
            phase === "place" && (promptAudio.prompt === "addressClarify" || promptAudio.prompt === "locationRequired" || promptAudio.prompt === "confirmPlace")) &&
            promptAudio.language === spoken && <audio ref={player} className="intake-audio" onPlaying={measurePlayback} controls autoPlay src={promptAudio.url} aria-label={copy.audioQuestion} />}
        </section>}
        {phase === "capture" && (guide || externalConsent || requestDemo) && !fiction && <label className="checkbox-label">
          <input type="checkbox" checked={fiction} disabled={working} onChange={(event)=>{
            const agreed = event.target.checked;
            captureConsent.current = {externalConsent, fiction:agreed};
            setFiction(agreed);
            if (agreed && retryClip && clip && externalConsent && configured) void transcribe(clip.blob,clip.purpose);
          }} />{copy.agree}
        </label>}
        {!configured && phase === "capture" && <Notice>{errorFor(preferred, "notConfigured")}</Notice>}
        {((error && !(phase === "place" && error === "placeRequired")) || (phase === "capture" && recorder.error)) && <Notice type="error">
          {error === "triageRequired" || error === "triageChanged" || error === "routeChoice" ? cluster.changed :
            error === "alreadyLinked" ? cluster.alreadyLinked : Object.hasOwn(geo, error) ? geo[error as keyof typeof geo] :
              errorFor(preferred, error || recorder.error || "unavailable")}
        </Notice>}
        {draftNotice && <Notice type="success">{geo.draftSaved}</Notice>}
        {phase === "capture" && savedDraft && <div className="phase3-actions">
          <button className="button button-outline" disabled={working} type="button" onClick={() => recoverDraft(savedDraft)}>{geo.resume}</button>
          <button className="button button-outline" disabled={working} type="button" onClick={() => void draftAction("delete")}>{geo.discardDraft}</button>
        </div>}
        {clip && <div className="audio-preview">
          <audio className="intake-audio" controls aria-label={copy.preview} src={clip.url} />
          {retryClip && configured && clip.purpose === target &&
            <button type="button" className="button button-outline button-small" disabled={working} onClick={() => void transcribe(clip.blob, clip.purpose)}>{copy.retry}</button>}
          <button type="button" className="button button-outline button-small" disabled={working} onClick={discard}><Trash2 size={16} aria-hidden="true" />{copy.discard}</button>
        </div>}
        {phase === "capture" && <>
          {typed && <div className="field">
            <WisprField language={preferred} field="transcript" />
            <label htmlFor="transcript">{copy.transcript}</label>
            <textarea id="transcript" lang={contentLanguage} dir="auto" maxLength={maxTranscript} rows={4} value={transcript} readOnly={working}
              onChange={(event) => { setTranscript(event.target.value); setLanguageAcknowledged(false); resetCategory(); noteChange(); }} />
            {speech?.receipt && speech.transcript !== transcript &&
              <details className="intake-original"><summary>{copy.original}</summary><p lang={languageCode(speech.detected) ?? contentLanguage} dir="auto">{speech.transcript}</p></details>}
            <label htmlFor="content-language">{copy.contentLanguage}</label>
            <select id="content-language" disabled={working} value={contentLanguage} onChange={(event) => {
              const next = languageCode(event.target.value);
              if (next) { setContentLanguage(next); setLanguageAcknowledged(false); noteChange(); }
            }}>{languages.map(({ code, native }) => <option key={code} value={code} lang={code}>{native}</option>)}</select>
          </div>}
          {mismatch && <>
            <Notice>{copy.mismatch}</Notice>
            <label className="checkbox-label"><input type="checkbox" disabled={working} checked={languageAcknowledged} onChange={(event) => setLanguageAcknowledged(event.target.checked)} />{copy.acknowledge}</label>
          </>}
          <div className="form-footer"><button type="button" className="button button-solid button-large" disabled={working} onClick={() => void reviewIssue()}>{copy.next}</button></div>
        </>}
        {phase === "evidence" && promptAudio?.prompt === audioTurn && !muted &&
          <audio ref={player} className="intake-audio" onPlaying={measurePlayback} controls autoPlay src={promptAudio.url} aria-label={copy.audioQuestion} />}
        {phase === "place" && <>
          <div className="intake-heard">
            <div><strong>{category ? localizedCategory[category as keyof typeof localizedCategory] : copy.transcript}</strong>
              <p lang={contentLanguage} dir="auto">{transcript}</p></div>
            <button type="button" className="button button-outline button-small" disabled={working}
              onClick={() => showPhase("details")}>{geo.details}</button>
          </div>
          {addressClarification && <Notice>{geo.addressClarify}</Notice>}
          <LocationStep spokenQuery={spokenQuery} language={preferred} place={place} receipt={locationReceipt}
            update={(value, receipt) => {
              setPlace(value); setSpokenQuery(null); setLocationReceipt(receipt ?? ""); setLocationConfirmed(false); setAddressClarification(false);
              if (error === "placeRequired") setError("");
            }}
            validationAttempt={locationValidation} onAddressClarify={clarifyAddress} onDeviceAddress={() => speakLocationNotice("confirmPlace")}
            geocode={geocode} blocked={working} attempt={allowedGps} setAttempt={(value) => {
              setGps(value);
              if (compareGps(place.pin, value).status === "mismatch") setPlaceTurn("gpsClarify");
              else if (placeTurn === "gpsClarify") setPlaceTurn("location");
            }}
            explanation={explanation} setExplanation={setExplanation} onVoiceField={setPlaceTurn}
            confirmed={locationConfirmed} setConfirmed={setLocationConfirmed} />
          <div className="form-footer">
            <button type="button" className="button button-outline" disabled={working} onClick={() => { setError(""); showPhase("details"); }}>{copy.back}</button>
            <button type="button" className="button button-solid button-large" disabled={working} onClick={proceedToEvidence}>{copy.next}</button>
          </div>
        </>}
        {phase === "evidence" && <>
          <h3 ref={promptHeading} tabIndex={-1} className="report-label">{geo.evidence}</h3>
          <PhotoStep evaluation={evaluation} pin={place.pin} language={preferred} photo={photo} onPhoto={setPhoto} setBusy={setPhotoBusy} disabled={working}
            vision={vision} transcript={transcript} category={category} assessing={assessingPhoto} onAssessing={setAssessingPhoto} />
          {semanticConfigured && fiction && <label className="checkbox-label">
            <input type="checkbox" disabled={working} checked={semanticConsent} onChange={(event) => setSemanticConsent(event.target.checked)} />
            {cluster.semanticConsent}
          </label>}
          <div className="form-footer">
            <button type="button" className="button button-outline" disabled={working} onClick={() => goToPlace()}>{copy.back}</button>
            <button type="button" className="button button-solid button-large" disabled={working || assessingPhoto || !photo}
              onClick={() => { showPhase("review"); void findMatches(); }}>{copy.next}</button>
          </div>
        </>}
        {phase === "details" && <>
          <h3 ref={category ? promptHeading : undefined} tabIndex={-1} className="report-label">{geo.details}</h3>
          {analysis && <div className="intake-review">
            <h4>{copy.transcript}</h4><p lang={contentLanguage} dir="auto">{transcript}</p>
            {category && <p className="field-help">{localizedCategory[category as keyof typeof localizedCategory]}</p>}
            {location && <><h4>{copy.locationLabel}</h4><p dir="auto">{location}, {city}</p></>}
            {analysis.translation && <><h4>{copy.translation}</h4><p lang="en-IN">{analysis.translation}</p></>}
            {analysis.translationUnavailable && <p className="field-help">{copy.noTranslation}</p>}
            {analysis.summary && <><h4>{copy.summary}</h4><p lang="en-IN">{analysis.summary}</p></>}
            {analysis.clues.length > 0 && <><h4>{copy.clues}</h4><p dir="auto">{analysis.clues.join(" · ")}</p></>}
          </div>}
          {analysis?.needsClarification && <Notice>{copy.clarify}</Notice>}
          <div className="field-row">
            <div className="field"><label htmlFor="report-title">{copy.title}</label>
              <input id="report-title" maxLength={maxTitle} value={title} lang={contentLanguage} readOnly={working} onChange={(event) => { titleEdited.current = true; setTitle(event.target.value); setConfirmed(false); }} />
            </div>
            <div className="field"><label htmlFor="report-category">{copy.category}</label>
              <select id="report-category" disabled={working} value={category} onChange={(event) => { categoryEdited.current = true; setCategory(event.target.value); setConfirmed(false); }}>
                <option value="">{copy.unknown}</option>
                {categories.map((value) => <option key={value} value={value}>{localizedCategory[value]}</option>)}
              </select>
              {analysis?.category && <p className="field-help">{analysis.source === "sarvam" ? copy.suggested : copy.rule} · {localizedCategory[analysis.category]}</p>}
            </div>
          </div>
          <div className="form-footer">
            <button type="button" className="button button-outline" disabled={working} onClick={() => { setError(""); showPhase("capture"); }}>{copy.back}</button>
            <button type="button" className="button button-solid button-large" disabled={working} onClick={() => goToPlace()}>{copy.next}</button>
          </div>
        </>}
        {phase === "review" && <>
          <div className="intake-review">
            <h4>{copy.transcript}</h4><p lang={contentLanguage} dir="auto">{transcript}</p>
            <h4>{geo.place}</h4><p dir="auto">{[place.address, place.locality, place.city, place.district, place.state].filter(Boolean).join(" · ")}</p>
            <p>{geo[gpsResult.status]}{gpsResult.accuracy !== null ? ` · ±${gpsResult.accuracy} m` : ""}</p>
            {explanation && <p dir="auto">{explanation}</p>}
            <h4>{geo.evidence}</h4>
            <p>{photo ? `${geo.checked} · ${photo.width} × ${photo.height}` : geo.photoRequired}</p>
            {photo && <p>{photo.vision === "assessed" ? geo.visionDone : photo.vision === "pending" ? geo.visionPending : geo.visionOff}</p>}
            {(assessingPhoto || enriching) && <p role="status" className="field-help">{copy.analyzing}</p>}
          </div>
          {preview?.candidates.length && !selection.decision ? <p className="field-help">{cluster.selectDecision}</p> : null}
          <label className="checkbox-label"><input type="checkbox" disabled={working || !canConfirmDetails} checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} />{copy.confirmed}</label>
          {!fiction && <label className="checkbox-label"><input type="checkbox" disabled={working} checked={fiction} onChange={(event) => setFiction(event.target.checked)} />{copy.agree}</label>}
          {originalClip && <>
            {clip?.blob !== originalClip.blob && <div className="audio-preview">
              <audio className="intake-audio" controls aria-label={copy.preview} src={originalClip.url} />
              <button type="button" className="button button-outline button-small" disabled={working} onClick={discardOriginal}>{copy.discard}</button>
            </div>}
            <label className="checkbox-label"><input type="checkbox" disabled={working} checked={retainAudio} onChange={(event) => { setRetainAudio(event.target.checked); if (!event.target.checked) setShareAudio(false); }} />{copy.retain}</label>
            {retainAudio && canShare && <label className="checkbox-label"><input type="checkbox" disabled={working} checked={shareAudio} onChange={(event) => setShareAudio(event.target.checked)} />{copy.share}</label>}
          </>}
          <div className="form-footer">
            <button type="button" className="button button-outline" disabled={working} onClick={() => { setError(""); showPhase("evidence"); }}>{copy.back}</button>
            <button type="submit" className="button button-solid button-large" disabled={working || !confirmed || !fiction || !photo || !preview || !selection.decision}>{activity === "save" ? copy.saving : geo.submit}</button>
          </div>
        </>}
        {requestDemo && !fiction && phase !== "review" && phase !== "capture" && <label className="checkbox-label">
          <input type="checkbox" onChange={(event)=>setFiction(event.target.checked)} />{copy.agree}
        </label>}
        <div className="form-footer"><button type="button" className="button button-outline button-small" disabled={working}
          onClick={() => void draftAction("save")}>{geo.draft}</button></div>
      </form>
    </div>
  );
}
