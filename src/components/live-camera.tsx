"use client";

import { Camera } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { experienceCopy } from "@/lib/experience/copy";
import { locationCopy } from "@/lib/location/copy";
import type { LanguageCode } from "@/lib/domain";
import type { Permission } from "@/lib/experience/preferences";
import { capturePosition, deviceFailure, openMedia } from "@/lib/experience/device";
import { PermissionHelp, useRememberDevice } from "./experience-settings";

export function LiveCamera({ language, consent, sharing, blocked, onPhoto, onError, onBusy, challengePath = "/api/photos/capture" }: {
  language: LanguageCode; consent: Permission[]; sharing: boolean; blocked: boolean;
  onPhoto: (file: Blob, data: Record<string,string>) => Promise<void>; onError: (value: string) => void; onBusy: (value: boolean) => void;
  challengePath?: string;
}) {
  const copy = experienceCopy(language);
  const remember = useRememberDevice();
  const element = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const mounted = useRef(true);
  const [open, setOpen] = useState(false);
  const [help, setHelp] = useState<"denied" | "unavailable" | null>(null);

  function close() {
    stream.current?.getTracks().forEach((track) => track.stop());
    stream.current = null;
    setOpen(false);
  }
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; stream.current?.getTracks().forEach((track) => track.stop()); };
  }, []);
  useEffect(() => {
    if (open && element.current) element.current.srcObject = stream.current;
  }, [open]);

  async function start() {
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) { setHelp("unavailable"); return; }
    setHelp(null);
    onBusy(true);
    onError("");
    try {
      const camera = await openMedia("camera");
      if (!mounted.current) { camera.getTracks().forEach((track) => track.stop()); return; }
      stream.current = camera;
      setOpen(true);
    } catch (error) { setHelp(deviceFailure(error)); }
    finally { onBusy(false); }
  }

  async function capture() {
    const video = element.current;
    if (!video?.videoWidth || !sharing) return;
    onBusy(true);
    try {
      const frame = document.createElement("canvas");
      const scale = Math.min(1,1920 / Math.max(video.videoWidth, video.videoHeight));
      frame.width = Math.round(video.videoWidth * scale);
      frame.height = Math.round(video.videoHeight * scale);
      const context = frame.getContext("2d");
      if (!context) throw new Error();
      context.drawImage(video,0,0,frame.width,frame.height);
      const capturedAt = String(Date.now());
      close();
      if (!consent.includes("camera") && !(await remember?.("camera"))) throw new Error();
      const [ticket, gps, file] = await Promise.all([
        fetch(challengePath, { method:"POST", body:new URLSearchParams({demoConsent:"agreed"}), signal:AbortSignal.timeout(10000) }),
        consent.includes("location") ? capturePosition() : Promise.resolve({kind:"unavailable"}),
        new Promise<Blob | null>((resolve) => frame.toBlob(resolve,"image/jpeg",0.89)),
      ]);
      if (!ticket.ok || !file) throw new Error();
      const {challenge} = await ticket.json();
      await onPhoto(file,{source:"camera",challenge,capturedAt,captureGps:JSON.stringify(gps)});
    } catch { onError("photoInvalid"); }
    finally { onBusy(false); }
  }

  return open ? <div className="camera-panel">
    <video ref={element} playsInline autoPlay muted aria-label={locationCopy(language).camera} />
    <div className="form-footer"><button type="button" className="button button-solid" onClick={() => void capture()} disabled={blocked || !sharing}>{copy.cameraReady}</button>
      <button type="button" className="button button-outline" onClick={close}>{copy.cameraStop}</button></div>
  </div> : <>
    <button className="button button-solid" type="button" disabled={blocked} onClick={() => void start()}>
      <Camera size={18} aria-hidden="true" />{locationCopy(language).camera}
    </button>
    {help && <PermissionHelp device="camera" language={language} issue={help} />}
  </>;
}
