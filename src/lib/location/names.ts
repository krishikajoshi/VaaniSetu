import { statesAndTerritories } from "./admin";

export function normalizedName(value: string) {
  return value.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, " ").trim();
}

const cities = {
  Bengaluru: ["Bangalore", "ಬೆಂಗಳೂರು", "बेंगलुरु", "బెంగళూరు", "பெங்களூரு", "બેંગલુરુ", "बंगळुरू", "Bangalore City", "Bengaluru City"],
  Hyderabad: ["హైదరాబాద్", "ಹೈದರಾಬಾದ್", "हैदराबाद", "ஹைதராபாத்", "હૈદરાબાદ"],
  Mumbai: ["Bombay", "मुंबई", "ముంబై", "மும்பை", "ಮುಂಬೈ", "મુંબઈ", "Mumbai City", "Greater Mumbai"],
  Delhi: ["New Delhi", "NCT of Delhi", "National Capital Territory of Delhi", "दिल्ली", "नई दिल्ली", "దిల్లీ", "ఢిల్లీ", "ದೆಹಲಿ", "டெல்லி", "દિલ્હી"],
  Chennai: ["Madras", "சென்னை", "चेन्नई", "చెన్నై", "ಚೆನ್ನೈ", "ચેન્નઈ"],
  Gandhinagar: ["ગાંધીનગર", "गांधीनगर", "గాంధీనగర్", "ಗಾಂಧಿನಗರ", "காந்திநகர்"],
  Mysuru: ["Mysore", "ಮೈಸೂರು", "मैसूर", "మైసూరు"],
  Pune: ["Poona", "पुणे", "పుణే", "ಪುಣೆ"],
  Kolkata: ["Calcutta", "কলকাতা", "कोलकाता"],
} as const;

const stateAliases: Record<string, string[]> = {
  Karnataka: ["ಕರ್ನಾಟಕ", "కర్ణాటక", "कर्नाटक"],
  Telangana: ["తెలంగాణ", "तेलंगाना", "Telengana", "தெலங்கானா"],
  Maharashtra: ["महाराष्ट्र", "మహారాష్ట్ర", "મહારાષ્ટ્ર"],
  Delhi: ["New Delhi", "Delhi NCT", "NCT of Delhi", "National Capital Territory of Delhi", "दिल्ली", "దిల్లీ", "ఢిల్లీ"],
  "Tamil Nadu": ["தமிழ்நாடு", "தமிழ் நாடு", "तमिलनाडु", "Tamilnadu"],
  Gujarat: ["ગુજરાત", "गुजरात", "గుజరాత్"],
};

function makeLookup(options: Record<string, readonly string[]>) {
  return new Map(Object.entries(options).flatMap(([canonical, aliases]) =>
    [canonical, ...aliases].map((name) => [normalizedName(name), canonical] as const)));
}

const cityLookup = makeLookup(cities);
const stateLookup = makeLookup(Object.fromEntries(statesAndTerritories.map((state) => [state, stateAliases[state] ?? []])));

export const knownCity = (name: string) => cityLookup.get(normalizedName(name)) ?? null;
export const knownState = (name: string) => stateLookup.get(normalizedName(name)) ?? null;
export const cityKey = (name: string) => normalizedName(knownCity(name) ?? name);
export const stateKey = (name: string) => normalizedName(knownState(name) ?? name);

export function displayAddress(...values: (string|null|undefined)[]) {
  const parts = new Map<string,string>();
  for (const value of values) {
    for (const part of value?.split(/[,·]/u) ?? []) {
      const label = part.trim();
      const key = normalizedName(label);
      if (key && !parts.has(key)) parts.set(key,label);
    }
  }
  return [...parts.values()].join(" · ");
}
