import type { GpsAttempt } from "@/lib/location/model";

export type DevicePermission = "microphone" | "camera" | "location";

export function deviceFailure(error: unknown): "denied" | "unavailable" {
  return error instanceof DOMException && ["NotAllowedError", "SecurityError"].includes(error.name) ? "denied" : "unavailable";
}

export function capturePosition(): Promise<GpsAttempt> {
  return new Promise((resolve) => {
    if (!navigator.geolocation || !window.isSecureContext) { resolve({ kind: "unavailable" }); return; }
    const timeout = setTimeout(() => resolve({ kind: "unavailable" }), 8500);
    navigator.geolocation.getCurrentPosition(({ coords }) => {
      clearTimeout(timeout);
      resolve({ kind: "sample", sample: { lat: coords.latitude, lon: coords.longitude, accuracy: coords.accuracy } });
    }, (error) => {
      clearTimeout(timeout);
      resolve({ kind: error.code === 1 ? "denied" : "unavailable" });
    }, { enableHighAccuracy: true, maximumAge: 0, timeout: 7500 });
  });
}

export function openMedia(kind: "microphone" | "camera") {
  if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia)
    return Promise.reject(new DOMException("Media capture is unavailable", "NotSupportedError"));
  return navigator.mediaDevices.getUserMedia(kind === "microphone"
    ? { audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } }
    : { video: { facingMode: { ideal: "environment" } }, audio: false });
}
