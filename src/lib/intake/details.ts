import { languages, maxTranscript, type Category, type LanguageCode } from "@/lib/domain";

export const preferenceCookie = "vaanisetu_language";
export const maxPlace = 250;
export const maxTitle = 100;
export const prompts = ["describe", "city", "location", "clarify", "gpsClarify", "confirm", "duplicate", "routeCorrection", "greeting", "addressClarify", "locationRequired", "confirmPlace", "photo", "categoryClarify", "filed"] as const;
export type Prompt = (typeof prompts)[number];
export type AnalysisInput = {
  transcript: string;
  language: LanguageCode;
  city: string;
  location: string;
};
export type Suggestions = {
  title: string | null;
  summary: string | null;
  category: Category | null;
  clues: string[];
  needsClarification: boolean;
};
export type Analysis = Suggestions & {
  translation: string | null;
  source: "sarvam" | "local";
  translationUnavailable: boolean;
};
export type Transcript = { transcript: string; detected: string | null; uncertain: boolean };

export function languageCode(value: unknown) {
  return languages.find(({ code }) => code === value)?.code;
}

const scripts: Record<LanguageCode, RegExp> = {
  "en-IN": /\p{Script=Latin}/u,
  "te-IN": /\p{Script=Telugu}/u,
  "kn-IN": /\p{Script=Kannada}/u,
  "ta-IN": /\p{Script=Tamil}/u,
  "gu-IN": /\p{Script=Gujarati}/u,
  "hi-IN": /\p{Script=Devanagari}/u,
  "mr-IN": /\p{Script=Devanagari}/u,
};

export function needsLanguageReview(text: string, language: LanguageCode, detected?: string | null) {
  if (detected && detected !== language) return true;
  const observed = Object.values(scripts).filter((script) => script.test(text));
  return observed.length > 0 && (!scripts[language].test(text) || observed.some((script) => script.source !== scripts[language].source));
}

export function hasIssue(text: string) {
  return text.length <= maxTranscript && (text.match(/\p{L}/gu)?.length ?? 0) >= 4;
}

const unspecified = new Set([
  "unknown", "here", "there", "nearby", "not sure", "dont know", "i dont know",
  "पता नहीं", "यहाँ", "తెలియదు", "ఇక్కడ", "ಗೊತ್ತಿಲ್ಲ", "ಇಲ್ಲಿ",
  "தெரியாது", "இங்கே", "ખબર નથી", "અહીં", "माहीत नाही", "इथे",
]);

export function hasPlace(text: string, max = maxPlace) {
  const value = text.trim().toLowerCase().replace(/\p{P}/gu, "");
  return value.length >= 2 && text.length <= max && /\p{L}/u.test(value) && !unspecified.has(value);
}

export function normalizeInput(form: { get(name: string): unknown }): AnalysisInput | null {
  const read = (name: string) => {
    const value = form.get(name);
    return typeof value === "string" ? value.trim().normalize("NFC") : "";
  };
  const transcript = read("transcript");
  const language = languageCode(form.get("language"));
  const city = read("city");
  const location = read("location");
  if (!language || !hasIssue(transcript) || city.length > 80 || location.length > maxPlace) return null;
  return { transcript, language, city, location };
}

const localizedWater = [
  /నీ[టరు].{0,24}(లీక్|కార|లీకేజీ)|పైపు.{0,15}(లీక్|పగిల)/u,
  /ನೀರ.{0,24}(ಸೋರಿಕೆ|ಸೋರು)|ಪೈಪ್.{0,15}(ಸೋರ|ಒಡೆ)/u,
  /நீர்.{0,24}(கசிவு|கசிக)|குழாய்.{0,15}(கசிவு|உடை)/u,
  /પાણી.{0,24}(લીક|વહી)|પાઇપ.{0,15}(લીક|તૂટ)/u,
  /पानी.{0,24}(रिस|लीक|बह)|पाइप.{0,15}(लीक|फट)|पाणी.{0,24}(गळ|लीक)|पाईप.{0,15}(गळ|फुट)/u,
];

export function classifyComplaint(transcript: string) {
  const text = transcript.normalize("NFC").toLowerCase();
  const signals: Category[] = [];
  const pit = /\b(?:potholes?|pit|hole in the road|road damage)\b|గుంత|ಗುಂಡಿ|பள்ளம்|ખાડો|खड्डा|गड्ढा/u.test(text);
  if (pit) signals.push(/\b(?:inside|within|beside|behind|next to|by)\s+(?:\w+\s+){0,4}(?:campus|college|building|school)\b/u.test(text) && !/\b(?:potholes?|hole in the road|(?:on|in) (?:the )?(?:road|street))\b/u.test(text) ? "Public infrastructure" : "Roads");
  const waterLeak = /\b(?:water|water supply|water pipe)\b.{0,50}\b(?:leak\w*|burst|gush\w*)\b|\b(?:leak\w*|burst)\b.{0,35}\b(?:water|water pipe)\b/u.test(text)
    || localizedWater.some((pattern) => pattern.test(text));
  if ((waterLeak || /\b(?:no water supply|water shortage|intermittent water supply)\b/u.test(text)) &&
      !/\b(?:sewage|sewer|drainage|wastewater)\b/u.test(text)) signals.push("Water supply");
  if (/\b(?:sewage|sewer|storm drain|blocked drain|drainage)\b/u.test(text)) signals.push("Drainage");
  if (/\b(?:garbage|trash|rubbish|uncollected waste)\b/u.test(text)) signals.push("Sanitation");
  if (/\b(?:street ?lights?|street ?lamps?)\b/u.test(text)) signals.push("Streetlights");
  if (/\b(?:power cut|electricity|live wire|power outage)\b/u.test(text)) signals.push("Electricity");
  if (/\b(?:metro station|metro train)\b/u.test(text)) signals.push("Metro");
  if (/\b(?:bus (?:stop|service|route|delay)|public transport)\b/u.test(text)) signals.push("Public transport");
  return { category: signals.length === 1 ? signals[0] : null, ambiguous: signals.length > 1 };
}

export function localAnalysis(input: AnalysisInput): Analysis {
  const result = classifyComplaint(input.transcript);
  return { title: complaintTitle(input.transcript,result.category), summary: null, translation: null, category: result.category, clues: [], source: "local",
    translationUnavailable: input.language !== "en-IN", needsClarification: result.ambiguous };
}

export function complaintTitle(text: string, category: Category | null) {
  if (!category) return null;
  const issue = text.normalize("NFC").toLowerCase();
  if (category === "Roads" && /pothole|గుంత|गड्ढा|ಖಾಡೋ|ಗುಂಡಿ|பள்ளம்|ખાડો|खड्डा/u.test(issue)) return "Road pothole";
  if (category === "Water supply" && /leak|burst|కార|లీక్|रिस|गळ|સોર|લીક|கசிவு|ಸೋರ/u.test(issue))
    return /pipe|ప[ైా]పు|पाइप|पाईप|પાઇપ|குழாய்|ಪೈಪ್/u.test(issue) ? "Water pipeline leakage" : "Water leakage";
  if (category === "Drainage" && /block|clog|obstruct|అడ్డం|जाम|அடைப்பு|અવરોધ/u.test(issue)) return "Drainage blockage";
  if (category === "Streetlights" && /failed|not working|broken|not functioning|పనిచేయ|बंद/u.test(issue)) return "Streetlight not functioning";
  return `${category} complaint`;
}

export function groundAnalysis(input: AnalysisInput, analysis: Analysis): Analysis {
  const direct = classifyComplaint(input.transcript);
  const translated = analysis.translation ? classifyComplaint(analysis.translation) : null;
  return {
    ...analysis,
    category: direct.ambiguous ? null : direct.category ??
      (translated?.category === analysis.category ? analysis.category : null),
    needsClarification: direct.ambiguous || analysis.needsClarification,
  };
}

const spokenYes: Record<LanguageCode, string[]> = {
  "en-IN": ["yes", "confirm", "yes confirm"],
  "hi-IN": ["हाँ", "हां", "पुष्टि करें"],
  "te-IN": ["అవును", "నిర్ధారించండి"],
  "kn-IN": ["ಹೌದು", "ದೃಢೀಕರಿಸಿ"],
  "ta-IN": ["ஆம்", "உறுதிப்படுத்துகிறேன்"],
  "gu-IN": ["હા", "પુષ્ટિ કરો"],
  "mr-IN": ["हो", "पुष्टी करा"],
};

export function spokenConfirmation(text: string, language: LanguageCode) {
  const phrase = text.toLowerCase().replace(/[\p{P}\p{S}]/gu, "").trim();
  return spokenYes[language].includes(phrase) || spokenYes["en-IN"].includes(phrase);
}
