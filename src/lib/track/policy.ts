import type { Status } from "@/lib/domain";

export const stages = ["received", "under_verification", "assigned", "in_progress", "work_completed", "closed", "reopened"] as const;
export type Stage = (typeof stages)[number];
export const verificationStates = ["pending", "reviewed", "follow_up"] as const;
export type Verification = (typeof verificationStates)[number];
export const feedbackActions = ["confirm", "unresolved", "reopen"] as const;
export type FeedbackAction = (typeof feedbackActions)[number];
export type ResolutionSummary = { citizens: number; confirmed: number; outstanding: number; disputed: number; pending: number };

export const legacyStages: Record<Status, Stage> = { received: "received", reviewing: "under_verification", resolved: "closed" };

export function legacyStatus(stage: Stage): Status {
  if (stage === "received") return "received";
  if (stage === "closed") return "resolved";
  return "reviewing";
}

export type WorkPrerequisites = { jurisdiction: boolean; team: boolean };

export const activeStageSql = `CASE WHEN i.operational_status = 'in_progress' AND EXISTS
  (SELECT 1 FROM incident_work w WHERE w.incident_id = i.id AND w.completed_at IS NOT NULL)
  THEN 'work_completed' ELSE i.operational_status END`;

export function transitions(stage: Stage, verification: Verification, work: WorkPrerequisites): Stage[] {
  const reviewed = verification === "reviewed";
  switch (stage) {
    case "received":
    case "reopened":
      return ["under_verification"];
    case "under_verification":
      return reviewed && work.jurisdiction ? ["assigned"] : [];
    case "assigned":
      return reviewed && work.jurisdiction && work.team ? ["in_progress", "under_verification"] : ["under_verification"];
    case "in_progress":
      return reviewed && work.jurisdiction && work.team ? ["work_completed", "under_verification"] : ["under_verification"];
    case "work_completed":
      return reviewed && work.jurisdiction && work.team ? ["closed", "under_verification"] : ["under_verification"];
    case "closed":
      return [];
  }
}

export function feedbackAllowed() {
  return false;
}

export function estimateDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value);
  return Number.isFinite(date.valueOf()) && date.toISOString().slice(0, 10) === value;
}
