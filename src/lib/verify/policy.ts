import type { Category } from "@/lib/domain";
import type { Findings } from "./model";

const photographable = new Set<Category>(["Roads","Water supply","Sanitation","Drainage","Public infrastructure"]);
const hazard = /\b(?:live wire|electrocut\w*|fire|collapse\w*|gas leak|sinkhole|sparking|explosion)\b/i;

export function evidenceDecision(category: Category | null, findings: Findings | null, text = "") {
  const assessment = findings?.assessment;
  const visibleCategory = category !== null && photographable.has(category) &&
    !(category === "Water supply" && /\b(?:intermittent|no water supply|water shortage|low pressure)\b|నీటి సరఫరా లేదు/u.test(text.toLowerCase()));
  const location = findings?.photoLocation === "possible_mismatch";
  const reused = Boolean(findings?.exactDuplicate || findings?.visuallySimilar || assessment?.reuse === "possible_indicators");
  const suspicious = Boolean(assessment?.watermark === "possible_indicator" ||
    assessment?.manipulation === "possible_indicators" || assessment?.generated === "possible_indicators");
  const unsafe = Boolean(assessment?.safety === "possible_hazard" || hazard.test(text));
  const unavailable = !assessment || findings?.vision !== "assessed";
  const visuallyConsistent = !unavailable && assessment.relevance === "related" && assessment.categoryMatch === "consistent" &&
    assessment.visibleIssue === "observed";
  const unrelated = !unavailable && (assessment.relevance === "possibly_unrelated" || assessment.categoryMatch === "possibly_inconsistent");
  const insufficient = !visibleCategory || assessment?.quality === "limited" || assessment?.visibleIssue !== "observed" || assessment.relevance !== "related" ||
    assessment.categoryMatch !== "consistent" || findings?.source !== "camera" || findings.photoLocation !== "consistent";
  const eligible = !unsafe && !unavailable && !suspicious && !reused && !location && !insufficient;
  return { eligible, insufficient, suspicious, reused, location, unavailable, physical: !eligible, unsafe,
    visuallyConsistent, unrelated, staticLimit: category !== null && !visibleCategory };
}
