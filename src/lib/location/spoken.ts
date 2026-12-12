import { hasPlace } from "@/lib/intake/details";
import { knownCity, knownState, normalizedName } from "./names";

const explicit = /(?:^|[.!?।,;]\s*|\s)(?:the address is|the incident is at|it is at|incident address|location is|my address is|address|please search for|search for|पता है|पता|చిరునామా|ಸ್ಥలం|ವಿಳಾಸ|முகவரி|સરનામું|पत्ता)(?=\s|[:：—-])\s*[:：—-]?\s*/iu;
const nearby = /(?:^|\s)(?:near|beside|next to|opposite|in front of|close to)(?=[\s,:：]|$)\s*/iu;
const placeAfter = /(?:^|\s)(?:in|at)(?=\s)\s+/iu;
const nativeAfter = /(?:\s+|[‌‍])(?:లో|వద్ద|దగ్గర|పక్కన|lo|daggara|pakkana|ke paas|के पास|के सामने|में|ಹತ್ತಿರ|ನಲ್ಲಿ|அருகில்|இல்|પાસે|માં|मध्ये|जवळ)(?=\s|[,.;!?।]|$)/giu;
const incident = /(?:^|\s)(?:there (?:is|are)|(?:the |a )?(?:water |pipe )?(?:is |has been )?leak(?:s|ing|age)?|(?:the |a )?pipe (?:burst|broke|is broken)|(?:the |a )?(?:road|light|lamp) (?:is |has )?(?:broken|damaged|failed|not working)|(?:the |a )?potholes?|garbage (?:is |has )?(?:piled|dumped)|water outage|please (?:fix|help|send|repair)|పగిలింది|లీక్(?:\s|$)|గుంత\s+(?:ఉంది|పడింది)|సమస్య\s+ఉంది|गड्ढा है|पानी (?:बह|नहीं)|टूट गया|தண்ணீர் கசிவு|પાણી લીક|पाणी गळत)(?=\s|[,.!?।]|$)/iu;
const uncertainty = /(?:not sure|maybe|somewhere|i think|don['’]t know|पता नहीं|शायद|తెలియదు|ఏదో|ಗೊತ್ತಿಲ್ಲ|தெரியாது|ખબર નથી|माहीत नाही)/iu;
const onlyFiller = /^(?:yes|no|okay|ok|here|there|nearby|please|area|street|road|park|school|bus stop|metro station|city|state|landmark|location)$/iu;
const componentPrefix = /^(?:city|town|village|locality|area|state|district|street|landmark|pin(?: ?code)?|postal code|शहर|इलाका|राज्य|నగరం|ప్రాంతం|రాష్ట్రం|ನಗರ|ರಾಜ್ಯ|நகரம்|மாநிலம்|શહેર|રાજ્ય|शहर)\s*[:：]\s*/iu;
const alternatives = /\s(?:or|या|లేదా|ಅಥವಾ|அல்லது|અથવા|किंवा)\s/iu;
const iit = /(?:^|[^\p{L}\p{M}])(?:I\.?\s*I\.?\s*T\.?|ఐ\s*ఐ\s*టీ|आई\s*आई\s*टी|ಐ\s*ಐ\s*ಟಿ|ஐ\s*ஐ\s*டி|આઈ\s*આઈ\s*ટી)\s+([\p{L}\p{M}]+(?:\s+[\p{L}\p{M}]+)?)/giu;
const namedFacility = /(?:^|\s)(?:(?:school|college|university|library|hospital|(?:bus|metro) station)\s+(?:name is|is called)|(?:కాలేజ్|కళాశాల|స్కూల్|పాఠశాల|ఆసుపత్రి)\s+పేరు|(?:स्कूल|कॉलेज|अस्पताल) का नाम|(?:ಶಾಲೆ|ಕಾಲೇಜು|ಆಸ್ಪತ್ರೆ) ಹೆಸರು|(?:பள்ளி|கல்லூரி|மருத்துவமனை) பெயர்|(?:શાળા|કૉલેજ|હોસ્પિટલ)નું નામ|(?:शाळेचे|महाविद्यालयाचे|रुग्णालयाचे) नाव)\s*[:：]?\s+([^,.!?।;\n]+)/giu;
const genericReference = /(?:^|\s)(?:our|my|this|that|ఇది|అది|మా|మన|మాకు|हमारे|मेरा|ನಮ್ಮ|எங்கள்|અમારી|आमचे)(?=\s|$)/iu;

export type SpokenPlace = { query: string; address: string; city: string; state: string; locality: string };

function institutionalPlace(text: string): SpokenPlace | null | undefined {
  const cities = new Set<string>();
  const landmarks = [...text.matchAll(namedFacility)].flatMap((match)=>{
    let name = match[1].trim().replace(/\s+(?:is|ఉంది|है|ಇದೆ|உள்ளது|છે|आहे)(?:\s.*)?$/iu,"").trim();
    if (!hasPlace(name,100) || onlyFiller.test(name) || genericReference.test(name) || name.split(/\s+/u).length > 8 ||
      /[@/]|\b\d{8,}\b/u.test(name) || [...name.matchAll(iit)].length) return [];
    const location = name.match(/\s+(?:in|at)\s+(.+)$/iu);
    const city = location && knownCity(location[1]);
    if (city) {
      cities.add(city);
      name = name.slice(0,location.index).trim();
    }
    return [name];
  });
  let iitMention = false;
  for (const match of text.matchAll(iit)) {
    const words = match[1].split(/\s+/u);
    const city = knownCity(match[1]) ?? knownCity(words[0].replace(/(?:లో|માં|मध्ये|ನಲ್ಲಿ|இல்)$/u,""));
    if (city) {
      cities.add(city);
      iitMention = true;
      const trailing = [words.slice(1).join(" "), text.slice(match.index + match[0].length).split(/[,.;!?।]/u,1)[0]].join(" ").trim().replace(/\s+/gu," ");
      const hostel = trailing.match(/^hostel(?:\s+(?:area|road|gate))?/iu)?.[0];
      landmarks.push(["IIT " + (/^bombay$/iu.test(words[0]) ? "Bombay" : city),hostel].filter(Boolean).join(" "));
    }
  }
  for (const clause of text.split(/[,;.!?।\n]/u)) {
    const city = knownCity(clause.trim().replace(/(?:లో|માં|मध्ये|ನಲ್ಲಿ|இல்)$/u,""));
    if (city) cities.add(city);
  }
  if (cities.size > 1) return null;
  const city = [...cities][0] ?? "";
  const names = [...new Map(landmarks.map((name)=>[normalizedName(name),name])).values()];
  if (names.length > 1) return null;
  if (!names.length) return undefined;
  const states = new Set<string>();
  const words = text.match(/[\p{L}\p{M}]+/gu) ?? [];
  words.forEach((word,index)=>{
    const state = knownState(word.replace(/(?:లో|માં|मध्ये|ನಲ್ಲಿ|இல்)$/u,"")) ?? knownState(words[index-1] + " " + word);
    if (state && state !== city) states.add(state);
  });
  if (states.size > 1) return null;
  const state = [...states][0] ?? "";
  const address = names[0];
  return {address,city,state,locality:"",query:[address,(!state || !iitMention) && city,state,state && "India"].filter(Boolean).join(", ")};
}

export function extractSpokenAddress(answer: string, dedicated = true): SpokenPlace | null {
  let text = answer.normalize("NFC").trim();
  if (!text || uncertainty.test(text) || alternatives.test(text)) return null;
  const campus = institutionalPlace(text);
  if (campus !== undefined) return campus;
  const label = explicit.exec(text);
  if (label) text = text.slice(label.index + label[0].length);
  else {
    const qualifier = nearby.exec(text) ?? (incident.test(text) ? placeAfter.exec(text) : null);
    if (qualifier) text = text.slice(qualifier.index + qualifier[0].length);
    else if (!dedicated) return null;
  }
  text = text.replace(/\b(St|Dr|Rd|Mt)\.(?=\s+\p{L})/giu, "$1").split(/[.!?।](?:\s|$)/u, 1)[0];
  const parts: string[] = [];
  const result = { query: "", address: "", city: "", state: "", locality: "" };
  for (const clause of text.replace(nativeAfter, ", ").replace(/(?<=\p{L})లో(?=\s|[,.;!?।]|$)/gu, ", ").split(/[,;.!?।\n]+/u)) {
    const hit = incident.exec(clause);
    let raw = (hit ? clause.slice(0, hit.index) : clause).trim()
      .replace(/^(?:near|in|at|by|and)\s+/iu, "").replace(/\s+/gu, " ");
    const namedCity = raw.match(/^(.+?)\s+(?:in|at)\s+(.+)$/iu);
    const trailingCity = namedCity && knownCity(namedCity[2]);
    if (namedCity && trailingCity) {
      if (result.city && result.city !== trailingCity) return null;
      result.city = trailingCity;
      raw = namedCity[1];
    }
    if (/^(?:జరిగింది|హुआ|आहे|நடந்தது|ಆಯಿತು|થયું)$/u.test(raw)) break;
    const part = raw.replace(componentPrefix, "").trim();
    if (hasPlace(part, 100) && !genericReference.test(part) && !onlyFiller.test(part) && part.split(" ").length <= 10 && !/[@/]|\b\d{8,}\b/u.test(part) &&
        !(hit && /^(?:నీటి|నీరు|పైపు|రోడ్డు|पानी|सड़क|தண்ணீர்|પાણી|पाणी)(?:\s|$)/u.test(part))) {
      const state = knownState(part);
      const city = knownCity(part);
      const explicitField = componentPrefix.test(raw);
      if (city && result.city && result.city !== city && !(state && /^(?:state|राज्य|రాష్ట్రం)\s*[:：]/iu.test(raw))) return null;
      if (/^(?:locality|area|इलाका|ప్రాంతం)\s*[:：]/iu.test(raw)) result.locality = part;
      else if (city && !/^(?:state|राज्य|రాష్ట్రం)\s*[:：]/iu.test(raw)) result.city = city;
      else if ((explicitField && /^(?:city|town|village|शहर|నగరం)\s*[:：]/iu.test(raw)) && !result.city) result.city = part;
      else if (state && !result.state) result.state = state;
      else if (/^(?:state|राज्य|రాష్ట్రం)\s*[:：]/iu.test(raw)) result.state = part;
      else parts.push(part);
    }
    if (hit) break;
  }
  const final = [...parts, result.locality, result.city, result.state].filter(Boolean);
  if (!parts.length && !result.locality) return null;
  const unique = [...new Map(final.map((part) => [normalizedName(part), part])).values()];
  const query = unique.join(", ");
  if (!hasPlace(query) || query.length > 220) return null;
  return { ...result, query, address: parts.join(", ") || result.locality };
}

export function spokenAddress(answer: string) {
  return extractSpokenAddress(answer)?.query ?? "";
}

export function addressInComplaint(transcript: string) {
  return extractSpokenAddress(transcript, false)?.query ?? "";
}

export function duplicateAnswer(answer: string) {
  const text = answer.trim().replace(/[.?!।]+$/u, "").toLowerCase();
  if (/^(?:different(?: issue)?|no|नहीं|अलग|కాదు|వేరే సమస్య|ಇಲ್ಲ|ಬೇರೆ|இல்லை|வேறு|ના|અલગ|नाही|वेगळी समस्या)$/u.test(text)) return "different";
  if (/^(?:not sure|unsure|manual review|पता नहीं|తెలియదు|ಗೊತ್ತಿಲ್ಲ|தெரியாது|ખबर નથી|माहीत नाही)$/u.test(text)) return "review";
  return null;
}
