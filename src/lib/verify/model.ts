export const maxPhotoBytes = 8 * 1024 * 1024;
export const imageTypes = ["image/jpeg", "image/png", "image/webp"] as const;
export type PhotoPreview = {
  id: string; width: number; height: number; format: string; exif: boolean;
  source?: "camera" | "evaluation"; capturedAt?: string;
  captureLocation?: "sample" | "denied" | "unavailable" | "inaccurate"; accuracy?: number;
  gps: boolean; vision: "not_configured" | "pending" | "assessed" | "unavailable";
};
export type VisionAssessment = {
  relevance: "related" | "unclear" | "possibly_unrelated";
  categoryMatch: "consistent" | "unclear" | "possibly_inconsistent";
  manipulation: "unclear" | "possible_indicators";
  generated: "unclear" | "possible_indicators";
  reuse: "unclear" | "possible_indicators";
  quality?: "usable" | "limited" | "unclear";
  visibleIssue?: "observed" | "unclear" | "not_observed";
  watermark?: "unclear" | "possible_indicator";
  safety?: "unclear" | "possible_hazard";
  note: string;
};
export type Findings = PhotoPreview & {
  exactDuplicate: boolean; visuallySimilar: boolean;
  photoLocation: "consistent" | "possible_mismatch" | "unavailable";
  assessment: VisionAssessment | null;
};
