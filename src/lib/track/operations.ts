import type { FieldTeam, LanguageCode } from "@/lib/domain";

export const teamLabel: Record<FieldTeam,string> = {
  field_verification: "Field verification team",
  resolution: "Resolution team",
};

export const assignmentLabels = {
  assigned:"Awaiting acceptance",
  accepted:"Accepted",
  in_progress:"In progress",
  submitted:"Report submitted",
  cancelled:"Cancelled",
};

export const outcomeLabels = {
  confirmed:"Issue confirmed",
  not_found:"Issue not found",
  inconclusive:"Inspection inconclusive",
  completed:"Work completed",
};

const teamUpdates: Record<LanguageCode, readonly [string,string]> = {
  "en-IN":["Repair team completion report","Repair team progress"],
  "hi-IN":["मरम्मत टीम की पूर्णता रिपोर्ट","मरम्मत टीम की प्रगति"],
  "te-IN":["మరమ్మతు బృందం పని పూర్తి నివేదిక","మరమ్మతు బృందం పురోగతి"],
  "kn-IN":["ದುರಸ್ತಿ ತಂಡದ ಪೂರ್ಣಗೊಂಡ ಕೆಲಸದ ವರದಿ","ದುರಸ್ತಿ ತಂಡದ ಪ್ರಗತಿ"],
  "ta-IN":["பழுதுபார்ப்புக் குழுவின் நிறைவு அறிக்கை","பழுதுபார்ப்புக் குழுவின் முன்னேற்றம்"],
  "gu-IN":["સમારકામ ટીમનો પૂર્ણતાનો અહેવાલ","સમારકામ ટીમની પ્રગતિ"],
  "mr-IN":["दुरुस्ती पथकाचा काम पूर्ण केल्याचा अहवाल","दुरुस्ती पथकाची प्रगती"],
};

export function teamUpdateLabel(language:LanguageCode, origin:"field_completion"|"field_progress") {
  return teamUpdates[language][origin === "field_completion" ? 0 : 1];
}

export function trackingTeamLabel(language:LanguageCode, team:FieldTeam) {
  const names: Record<LanguageCode, readonly [string,string]> = {
    "en-IN":["Field verification team","Resolution team"],
    "hi-IN":["स्थल जाँच दल","मरम्मत दल"],
    "te-IN":["స్థల పరిశీలన బృందం","మరమ్మతు బృందం"],
    "kn-IN":["ಸ್ಥಳ ಪರಿಶೀಲನಾ ತಂಡ","ದುರಸ್ತಿ ತಂಡ"],
    "ta-IN":["கள ஆய்வுக் குழு","பழுதுபார்ப்புக் குழு"],
    "gu-IN":["સ્થળ તપાસ ટીમ","સમારકામ ટીમ"],
    "mr-IN":["स्थळ तपासणी पथक","दुरुस्ती पथक"],
  };
  return names[language][team === "field_verification" ? 0 : 1];
}
