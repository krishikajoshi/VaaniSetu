import type { LanguageCode } from "@/lib/domain";
import type { AnalysisInput, Suggestions, Transcript } from "@/lib/intake/details";

export interface SpeechToText {
  transcribe(wav: Uint8Array<ArrayBuffer>): Promise<Transcript>;
}
export interface Translation {
  translate(text: string, from: LanguageCode, to: LanguageCode): Promise<string>;
}
export interface SpeechSynthesis {
  synthesize(text: string, language: LanguageCode): Promise<Uint8Array<ArrayBuffer>>;
}
export interface ComplaintAnalysis {
  analyze(input: AnalysisInput): Promise<Suggestions>;
}
export type Intelligence = SpeechToText & Translation & SpeechSynthesis & ComplaintAnalysis;

