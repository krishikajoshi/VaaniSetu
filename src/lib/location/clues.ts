import { normalizedName } from "./names";

const geographic = /(?:\b(?:near|opposite|beside|behind|outside|next to|in front of|at the junction|ward|sector|street|road|lane|landmark|school|temple|station|gate|park|colony|market|bridge|block)\b|దగ్గర|పక్కన|వద్ద|వీధి|రోడ్డు|పాఠశాల|ಬಳಿ|ಹತ್ತಿರ|ರಸ್ತೆ|ಶಾಲೆ|தெரு|அருகில்|பள்ளி|सड़क|पास|स्कूल|इलाका|परिसर|जवळ|रस्ता|शाळा|નજીક|શેરી|શાળા)/iu;
const nonLocation = /(?:\b(?:days?|weeks?|months?|years?|hours?|minutes?|lit(?:er|re)s?|gallons?|wast(?:e|ed|ing)|duration|leak\w*|dripp\w*|flowing|gush\w*|flood\w*|since|tonnes?|am|pm|yesterday|today)\b|లీక్|కారుతోంది|రోజులు|నెలలు|గంటలు|లీటర్లు|వ్యర్థం|ದಿನಗಳಿಂದ|ಗಂಟೆ|ಲೀಟರ್|நாட்களாக|மணி|லிட்டர்|दिनों|दिवस|घंटे|लीटर|लिटर|लीक|લિટર|દિવસથી)/iu;

export function locationClues(values: unknown, sources: readonly string[], verifiedFields: readonly string[] = []) {
  if (!Array.isArray(values)) return [];
  const context = sources.map(normalizedName);
  const fields = verifiedFields.map(normalizedName).filter(Boolean);
  const result = new Map<string, string>();
  for (const raw of values.slice(0, 24)) {
    if (typeof raw !== "string") continue;
    const value = raw.trim();
    const normalized = normalizedName(value);
    if (value.length > 120 || normalized.length < 4 || !/\p{L}/u.test(normalized) || nonLocation.test(normalized)) continue;
    const confirmedField = fields.includes(normalized);
    if (!confirmedField && (!geographic.test(normalized) || !context.some((source) => ` ${source} `.includes(` ${normalized} `)))) continue;
    if (!result.has(normalized)) result.set(normalized, value);
    if (result.size === 4) break;
  }
  return [...result.values()];
}
