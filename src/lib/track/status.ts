import type { LanguageCode } from "@/lib/domain";
import { clusterCopy, sharedDate } from "@/lib/cluster/copy";
import { authorities } from "@/lib/routing/catalogue";
import type { Stage, Verification } from "./policy";
import { trackingCopy, trackingDate } from "./copy";

type Facts = { ticket: string; stage: Stage; verification: Verification; assignment: string | null; proposed: string | null; estimate: string | null;
  deskAssigned?: number; routeKind?:string|null; routeOwner?:string|null };

export function authorityFact(facts: Facts, language: LanguageCode) {
  const copy = trackingCopy(language);
  const assigned = authorities.find((entry) => entry.id === facts.assignment);
  if (assigned) return `${copy.assignment} · ${assigned.name}`;
  if (facts.routeKind === "simulation") return `${copy.assignment} · ${copy.desk}`;
  if (facts.routeOwner) return `${copy.assignment} · ${facts.routeOwner}`;
  if (facts.deskAssigned) return `${copy.assignment} · ${copy.desk}`;
  const proposed = authorities.find((entry) => entry.id === facts.proposed);
  return proposed ? `${copy.proposal} · ${proposed.name}` : copy.routedManual;
}

const statusLanguage: Record<LanguageCode, readonly [string,string,string]> = {
  "en-IN":["There is no recorded answer to that yet.","View the approved completion photo.","Use Report issue again to file a new linked ticket."],
  "hi-IN":["इसकी जानकारी अभी दर्ज नहीं है।","स्वीकृत मरम्मत की फ़ोटो देखें।","नया जुड़ा टिकट बनाने के लिए समस्या फिर से दर्ज करें।"],
  "te-IN":["ఆ వివరాలు ఇంకా నమోదు కాలేదు.","మరమ్మత్తు పూర్తయ్యాక తీసిన, ఆమోదించిన ఫొటో చూడండి.","కొత్త లింక్‌డ్ టికెట్ కోసం సమస్యను మళ్లీ నివేదించండి."],
  "kn-IN":["ಈ ಮಾಹಿತಿ ಇನ್ನೂ ದಾಖಲಾಗಿಲ್ಲ.","ಅನುಮೋದಿತ ದುರಸ್ತಿ ಚಿತ್ರ ನೋಡಿ.","ಹೊಸ ಸಂಬಂಧಿತ ಟಿಕೆಟ್‌ಗಾಗಿ ಸಮಸ್ಯೆಯನ್ನು ಮತ್ತೆ ವರದಿ ಮಾಡಿ."],
  "ta-IN":["இந்தத் தகவல் இன்னும் பதிவாகவில்லை.","அங்கீகரிக்கப்பட்ட பழுதுபார்ப்புப் படத்தைக் காணுங்கள்.","இணைக்கப்பட்ட புதிய புகாரை மீண்டும் பதிவு செய்யுங்கள்."],
  "gu-IN":["આ માહિતી હજી નોંધાઈ નથી.","મંજૂર સમારકામનો ફોટો જુઓ.","નવી જોડાયેલી ટિકિટ માટે સમસ્યા ફરી નોંધાવો."],
  "mr-IN":["ही माहिती अजून नोंदलेली नाही.","मंजूर दुरुस्तीचा फोटो पाहा.","नव्या जोडलेल्या तिकिटासाठी समस्या पुन्हा नोंदवा."],
};

const completionReported: Record<LanguageCode,string> = {
  "en-IN":"Repair completion report submitted", "hi-IN":"मरम्मत पूरी होने की रिपोर्ट जमा हुई",
  "te-IN":"మరమ్మత్తు పూర్తయినట్లు నివేదిక సమర్పించారు", "kn-IN":"ದುರಸ್ತಿ ಪೂರ್ಣಗೊಂಡ ವರದಿ ಸಲ್ಲಿಕೆಯಾಯಿತು",
  "ta-IN":"பழுதுபார்ப்பு நிறைவு அறிக்கை சமர்ப்பிக்கப்பட்டது", "gu-IN":"સમારકામ પૂર્ણ થયાનો અહેવાલ સબમિટ થયો",
  "mr-IN":"दुरुस्ती पूर्ण झाल्याचा अहवाल सादर झाला",
};
const closeIntent = /\bclos(?:e|ed|ure|ing)\b|ముగిస|ముగించ|క్లోజ్|बंद|ಮುಚ್ಚ|முடித்த|બંધ/u;
const startIntent = /\b(?:start\w*|began|begin)\b|మొదల|शुरू|ಆರಂಭ|தொடங்க|શરૂ|सुरू/u;
const completeIntent = /complet|finish|పూర్త|पूरा|ಪೂರ್ಣ|நிறைவ|પૂર્ણ|पूर्ण/u;
const whenIntent = /\b(?:when|what time|what date)\b|ఎప్పుడు|कब|ಯಾವಾಗ|எப்போது|ક્યારે|कधी/u;

export function statusReply(facts: Facts & {history:{stage:Stage;at:string}[]; latestUpdate?:string|null}, language:LanguageCode, question:string, photo:boolean) {
  const text = question.normalize("NFC").toLowerCase();
  const [unknown,showPhoto,again] = statusLanguage[language];
  const copy = trackingCopy(language);
  const answers = new Set<string>();
  const targets: ("photo"|"again")[] = [];
  const at = (stage:Stage) => facts.history.findLast((entry)=>entry.stage === stage)?.at;
  const time = (label:string,value:string|undefined) => value ? `${label} · ${trackingDate(language,value)} IST` : unknown;
  const clauses = text.split(/[.!?।;]+/u).filter((part)=>part.trim());
  for (const clause of clauses) {
    const asksPhoto = /photo|picture|image|ఫ[ొో]టో|తस्वीर|फ़?ोटो|ಚಿತ್ರ|படம்|ફોટો/u.test(clause);
    const asksAgain = /again|recurr|మళ్లీ|फिर|ಮತ್ತೆ|மீண்டும்|ફરી|पुन्हा/u.test(clause);
    const asksWhen = whenIntent.test(clause);
    const closes = closeIntent.test(clause);
    const starts = startIntent.test(clause);
    const completes = completeIntent.test(clause);
    const asksStatus = /\b(?:status|resolved|fixed|done)\b|ఏమైంది|పరిష్కార|स्थिति|ಸ್ಥಿತಿ|நிலை|સ્થિતિ|स्थिती/u.test(clause);
    if (asksStatus || (!asksPhoto && !asksWhen && (closes || completes)))
      answers.add(facts.stage === "closed" ? copy.resolvedNotice : `${copy.status} — ${copy[facts.stage]}.`);
    if (asksWhen) {
      if (starts) answers.add(time(copy.in_progress,at("in_progress")));
      if (completes || !closes && !starts && at("work_completed")) {
        answers.add(time(completionReported[language],at("work_completed")));
        if (facts.stage === "closed") answers.add(time(copy.closed,at("closed")));
      }
      if (closes) answers.add(time(copy.closed,at("closed")));
      if (!completes && !closes && !starts && !at("work_completed"))
        answers.add(facts.estimate ? `${clusterCopy(language).eta} · ${sharedDate(language,facts.estimate)}` : unknown);
    }
    if (/who.*review|ఎవరు.{0,30}(?:చూశ|పరిశీల)|किसने|ಯಾರು|யார்|કોણે|कोणी/u.test(clause))
      answers.add(facts.verification === "reviewed" ? copy.reviewed : unknown);
    if (/what (?:work|did.*(?:fix|repair))|ఏం.{0,25}(?:బాగు|మరమ్మతు|చేశారు)|क्या काम|ಏನು ಕೆಲಸ|என்ன வேலை|શું કામ|काय काम/u.test(clause))
      answers.add(facts.latestUpdate || unknown);
    if (asksPhoto) {
      answers.add(photo ? showPhoto : unknown);
      if (photo && !targets.includes("photo")) targets.push("photo");
    }
    if (asksAgain) {
      answers.add(facts.stage === "closed" ? again : unknown);
      if (facts.stage === "closed" && !targets.includes("again")) targets.push("again");
    }
  }
  return {
    answer: answers.size ? [...answers].join(" ") : [statusAnswer(facts,language),facts.latestUpdate].filter(Boolean).join(" "),
    ...(targets.length && { target:targets[0], targets }),
  };
}

export function statusAnswer(facts: Facts, language: LanguageCode) {
  const copy = trackingCopy(language);
  const rows = [`${facts.ticket}. ${copy.status} — ${copy[facts.stage]}.`,
    `${copy.verification} — ${copy[facts.verification]}.`, `${authorityFact(facts, language)}.`];
  if (facts.estimate) rows.push(`${clusterCopy(language).eta} — ${sharedDate(language, facts.estimate)}.`);
  return rows.join(" ");
}
