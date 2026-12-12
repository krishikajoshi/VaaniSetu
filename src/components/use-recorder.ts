"use client";

import { useEffect, useRef, useState } from "react";
import { openMedia, deviceFailure } from "@/lib/experience/device";
import { encodeWav, inspectWav, maxAudioSeconds } from "@/lib/intake/wav";

type CaptureState = "idle" | "requesting" | "recording" | "finishing";
type RecorderError = "micDenied" | "micUnavailable" | "unclear" | "unsupported";

type Capture = {
  context: AudioContext;
  onComplete: (blob: Blob) => void;
  frames: Float32Array[];
  samples: number;
  stream?: MediaStream;
  worklet?: AudioWorkletNode;
  timer?: number;
};

export function canRecord() {
  return window.isSecureContext && typeof window.AudioContext === "function"
    && typeof window.AudioWorkletNode === "function" && Boolean(navigator.mediaDevices?.getUserMedia);
}

function release(capture: Capture) {
  window.clearTimeout(capture.timer);
  if (capture.worklet) {
    capture.worklet.port.onmessage = null;
    capture.worklet.port.close();
  }
  capture.stream?.getTracks().forEach((track) => track.stop());
  if (capture.context.state !== "closed") void capture.context.close().catch(() => {});
}

export function useRecorder() {
  const active = useRef<Capture | null>(null);
  const [state, setState] = useState<CaptureState>("idle");
  const [seconds, setSeconds] = useState(0);
  const [levels, setLevels] = useState<number[]>([]);
  const [error, setError] = useState<RecorderError | null>(null);

  useEffect(() => () => {
    if (active.current) release(active.current);
    active.current = null;
  }, []);

  function finish(capture: Capture) {
    if (active.current !== capture) return;
    active.current = null;
    release(capture);
    setState("idle");
    const bytes = encodeWav(capture.frames, capture.context.sampleRate);
    const details = inspectWav(bytes);
    if (!details) setError(capture.samples < capture.context.sampleRate / 4 ? "unclear" : "unsupported");
    else capture.onComplete(new Blob([bytes], { type: "audio/wav" }));
  }

  function stop() {
    const capture = active.current;
    if (!capture?.worklet) return;
    setState("finishing");
    window.clearTimeout(capture.timer);
    capture.worklet.port.postMessage({ flush: true });
    capture.timer = window.setTimeout(() => finish(capture), 250);
  }

  function cancel() {
    const capture = active.current;
    if (!capture) return;
    active.current = null;
    release(capture);
    setState("idle");
  }

  async function start(onComplete: (blob: Blob) => void) {
    if (active.current) return;
    setError(null);
    setSeconds(0);
    setLevels([]);
    if (!canRecord()) { setError("micUnavailable"); return; }
    let capture: Capture | undefined;
    setState("requesting");

    try {
      let context: AudioContext;
      try { context = new AudioContext({ sampleRate: 16_000 }); }
      catch { context = new AudioContext(); }
      capture = { context, onComplete, frames: [], samples: 0 };
      active.current = capture;
      const stream = await openMedia("microphone");
      if (active.current !== capture) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      capture.stream = stream;
      await context.resume();
      await context.audioWorklet.addModule("/voice-capture.js");
      if (active.current !== capture) return;

      const session = capture;
      const processor = new AudioWorkletNode(context, "vaani-capture");
      capture.worklet = processor;
      const mute = context.createGain();
      mute.gain.value = 0;
      context.createMediaStreamSource(stream).connect(processor).connect(mute).connect(context.destination);
      processor.port.onmessage = ({ data }: MessageEvent<{ frames?: Float32Array; finished?: boolean }>) => {
        if (active.current !== session) return;
        if (data.finished) { finish(session); return; }
        const frames = data.frames;
        if (!frames || session.samples >= maxAudioSeconds * context.sampleRate) return;
        session.frames.push(frames);
        session.samples += frames.length;
        const peak = frames.reduce((max, sample) => Math.max(max, Math.abs(sample)), 0);
        setLevels((previous) => [...previous.slice(-22), peak]);
        setSeconds(Math.min(maxAudioSeconds, Math.floor(session.samples / context.sampleRate)));
        if (session.samples >= maxAudioSeconds * context.sampleRate) stop();
      };
      stream.getAudioTracks()[0]?.addEventListener("ended", () => {
        if (active.current === session) stop();
      }, { once: true });
      capture.timer = window.setTimeout(stop, maxAudioSeconds * 1_000);
      setState("recording");
    } catch (failure) {
      if (capture && active.current !== capture) return;
      if (capture) release(capture);
      active.current = null;
      setState("idle");
      setError(deviceFailure(failure) === "denied" ? "micDenied" : "micUnavailable");
    }
  }

  return { start, stop, cancel, state, seconds, levels, error };
}
