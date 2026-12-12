import type { Category, LanguageCode, Status } from "@/lib/domain";
import type { Stage } from "@/lib/track/policy";
import type { LocationFields } from "@/lib/location/model";

export type MatchText = {
  language: LanguageCode;
  transcript: string;
  translation: string | null;
  clues?: string[];
};

export type IntakeIdentity = MatchText & {
  category: Category | null;
  place: LocationFields;
  photoHash?: string | null;
  visualHash?: string | null;
  locationUncertain?: boolean;
  pinAccuracy?: number | null;
};

export type ExistingIncident = IntakeIdentity & {
  id: string;
  reportId: string;
  ticket: string;
  status: Status;
  stage?: Stage;
  reportedAt: string;
  activeAt: string;
  reportCount: number;
  estimatedResolution: string | null;
  semanticConsent?: boolean;
};

export type SemanticOpinion = "similar" | "distinct" | "uncertain";
export type MatchMethod = "text" | "semantic";
export type PhotoComparison = "match" | "mismatch" | "exact_reuse" | "reuse" | "inconclusive" | "unavailable";

export type Candidate = {
  id: string;
  ticket: string;
  category: Category;
  city: string | null;
  state: string | null;
  nearPin: boolean;
  title?: string;
  landmark?: string | null;
  photoComparison?: PhotoComparison;
  preview?: boolean;
  alreadyLinked?: boolean;
  reportedAt: string;
  status: Status;
  stage?: Stage;
  reportCount: number;
  estimatedResolution: string | null;
  quality: "probable" | "review";
  method: MatchMethod;
};

export type Decision = "new" | "same" | "different" | "review";
