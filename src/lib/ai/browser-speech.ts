import type { LanguageCode } from "@/lib/domain";

type SpeechResult = { isFinal: boolean; 0: { transcript: string } };
type SpeechEvent = { resultIndex: number; results: ArrayLike<SpeechResult> };
type BrowserRecognition = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onstart: (() => void) | null;
  onend: (() => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onresult: ((event: SpeechEvent) => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
};

type SpeechWindow = Window & {
  SpeechRecognition?: new () => BrowserRecognition;
  webkitSpeechRecognition?: new () => BrowserRecognition;
};

export type SpeechSession = { stop(): void; abort(): void };
export type SpeechCallbacks = {
  started(): void;
  ended(): void;
  failed(code: string): void;
  result(final: string, interim: string): void;
};

export interface SpeechAdapter {
  available(): boolean;
  start(language: LanguageCode, callbacks: SpeechCallbacks): SpeechSession;
}

function browserConstructor() {
  const browser = window as SpeechWindow;
  return browser.SpeechRecognition ?? browser.webkitSpeechRecognition;
}

function errorCode(code: string) {
  switch (code) {
    case "not-allowed":
    case "service-not-allowed":
      return "micDenied";
    case "audio-capture":
      return "micUnavailable";
    case "network":
      return "network";
    case "language-not-supported":
      return "unavailable";
    case "no-speech":
      return "unclear";
    default:
      return "unavailable";
  }
}

export const browserSpeech: SpeechAdapter = {
  available() {
    return window.isSecureContext && Boolean(browserConstructor());
  },
  start(language, callbacks) {
    const Recognition = browserConstructor();
    if (!Recognition) throw new Error("Speech recognition is unavailable.");

    const recognition = new Recognition();
    recognition.lang = language;
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.onstart = callbacks.started;
    recognition.onend = callbacks.ended;
    recognition.onerror = ({ error }) => callbacks.failed(errorCode(error));
    recognition.onresult = ({ resultIndex, results }) => {
      const final: string[] = [];
      const interim: string[] = [];
      for (let index = resultIndex; index < results.length; index++) {
        const result = results[index];
        const value = result[0].transcript.trim();
        if (value) (result.isFinal ? final : interim).push(value);
      }
      callbacks.result(final.join(" "), interim.join(" "));
    };
    recognition.start();
    return { stop: () => recognition.stop(), abort: () => recognition.abort() };
  },
};
