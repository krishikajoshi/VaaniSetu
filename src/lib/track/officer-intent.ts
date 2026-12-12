import type { Stage } from "./policy";

export type OfficerIntent = Stage | "remote" | "field" | "inspection" | "more_evidence" | "field_inconclusive" | "field_not_found";

const future = /\b(?:will|shall|going to|plan to|expect to|intend to|\w+['’]ll)\b|చేస్తారు|వెళ్తారు|करेंगे|जाएगी|ಮಾಡುತ್ತಾರೆ|ಹೋಗುತ್ತಾರೆ|செய்வார்கள்|போவார்கள்|કરશે|જશે|करतील|जाईल/u;
const inspection = /\b(?:field|inspection|site visit|verify the location|verify on[-\s]*site|on[-\s]*site verification|physical verification|inspect in person|send a team|suspicious)\b|స్థల\s*(?:పరిశీలన|తనిఖీ)|స్థలానికి.*(?:తనిఖీ|చూడ)|स्थल\s*जाँच|मौके पर.*जाँच|ಸ್ಥಳ\s*(?:ಪರಿಶೀಲನೆ|ತಪಾಸಣೆ)|கள\s*ஆய்வு|இடத்துக்கு.*பார்க்க|સ્થળ.*તપાસ|स्थळ.*तपासणी/u;
const dispatch = /\b(?:send(?:ing)?|dispatch(?:ing)?|ask(?:ing)?|deploy(?:ing)?)\b.*\b(?:people|team|crew)\b.*\b(?:check|inspect|look|visit|verify)\b/u;
const confirmed = /\b(?:confirmed|verified|findings|observed|found the|exists? there|existing there|team sent me the update)\b|నిర్ధార|కనిపించింది|पुष्टि|मिला|ದೃಢಪಡ|ಕಂಡುಬಂದ|உறுதிப்படுத்த|கண்டறிந்த|પુષ્ટિ|જોવા મળ્યું|पुष्टी|आढळला/u;
const reported = /\b(?:team|report|site visit|inspection|crew)\b|బృందం|टीम|दल|ತಂಡ|குழு|ટીમ|पथक/u;
const inconclusive = /\b(?:inconclusive|couldn['’]t verify|could not verify|unable to assess)\b|నిర్ధారించలేక|पुष्टि नहीं हो|ಖಚಿತವಾಗಲಿಲ್ಲ|உறுதி செய்ய முடியவில்லை|ખાતરી થઈ નહીં|पुष्टी झाली नाही/u;
const notFound = /\b(?:not found|didn['’]t find|did not find|no pothole found)\b|కనిపించలేదు|नहीं मिला|ಕಂಡುಬರಲಿಲ್ಲ|காணவில்லை|મળ્યું નહીં|आढळला नाही/u;

export function officerIntent(text: string): OfficerIntent | null {
  const value = text.normalize("NFC").toLowerCase();
  const clauses = value.split(/[.!?।;]+/u);
  if (clauses.some((clause) => /(?:^|,|\bplease)\s*(?:assign|send|dispatch|request)\s+(?:\w+\s+){0,4}(?:field verification|site inspection|field inspection)/u.test(clause)))
    return "inspection";
  if (/\b(?:never|don['’]t|do not|cannot|can['’]t)\b.*\b(?:send|assign|close|approve|confirm)\b|చేయవద్దు|मत (?:करो|करें|भेजो)|ಬೇಡ|வேண்டாம்|ન મોકલ|नको/u.test(value)
    || /\b(?:not (?:yet |been )?(?:confirmed|verified)|not sure|maybe|possibly)\b|ఖచ్చితంగా తెలియదు|शायद|ಬಹುಶಃ|ஒருவேளை|કદાચ|कदाचित/u.test(value)) return null;
  const field = inspection.test(value);
  const team = reported.test(value);
  if ((field || team) && inconclusive.test(value)) return "field_inconclusive";
  if ((field || team) && notFound.test(value)) return "field_not_found";
  if ((field || team) && confirmed.test(value) &&
    (!future.test(value) || /\b(?:sent|found|observed|actually|already)\b|నిర్ధారించింది|पुष्टि की|ದೃಢಪಡಿಸಿದೆ|உறுதிப்படுத்தியது|પુષ્ટિ કરી|पुष्टी केली/u.test(value))) return "field";
  if (dispatch.test(value) || field) return "inspection";
  if (/\b(?:more|additional|another)\b.*\b(?:evidence|photograph|photo)\b|మరిన్ని ఆధారాలు|और सबूत|ಹೆಚ್ಚುವರಿ ಸಾಕ್ಷ್ಯ|கூடுதல் ஆதாரம்|વધુ પુરાવા|अधिक पुरावे/u.test(value)) return "more_evidence";
  if (/\bremote\b.*\b(?:verif\w*|review)\b|రిమోట్ ధృవీకరణ|दूरस्थ सत्यापन|ದೂರಸ್ಥ ಪರಿಶೀಲನೆ|தொலை சரிபார்ப்பு|દૂરસ્થ ચકાસણી|दूरस्थ पडताळणी/u.test(value)) return "remote";
  if (/\b(?:assign|dispatch)\b.*\b(?:resolution|repair)\b|పరిష్కార బృందం|मरम्मत दल|ದುರಸ್ತಿ ತಂಡ|பழுதுபார்க்கும் குழு|સમારકામ ટીમ|दुरुस्ती पथक/u.test(value)) return "assigned";
  if (!future.test(value) && /\b(?:close|closure)\b|కేసు ముగించ|मामला बंद|ಪ್ರಕರಣ ಮುಚ್ಚ|புகாரை முடி|કેસ બંધ|प्रकरण बंद/u.test(value)) return "closed";
  if (!future.test(value) && /\b(?:work|repair)\b.*\b(?:complete\w*|finish\w*)\b|పని పూర్త|काम पूरा|ಕೆಲಸ ಮುಗಿದ|பணி முடிந்த|કામ પૂરું|काम पूर्ण/u.test(value)) return "work_completed";
  if (!future.test(value) && /\b(?:work|repair)\b.*\b(?:start\w*|beg\w*|progress)\b|పని మొదల|काम शुरू|ಕೆಲಸ ಆರಂಭ|பணி தொடங்க|કામ શરૂ|काम सुरू/u.test(value)) return "in_progress";
  if (/\b(?:begin|start|open|return to)\b.*\b(?:review|verification)\b|పరిశీలన ప్రారంభ|जाँच शुरू|ಪರಿಶೀಲನೆ ಆರಂಭ|ஆய்வை தொடங்|તપાસ શરૂ|तपासणी सुरू/u.test(value)) return "under_verification";
  return null;
}

export const officerActions: Partial<Record<OfficerIntent, { label: string; reason: string; prerequisite?: string }>> = {
  under_verification: { label: "Begin evidence review", reason: "Review the complaint and attached evidence. Record any point that needs checking." },
  remote: { label: "Approve remote verification", reason: "Name the camera evidence that supports the complaint.", prerequisite: "Review the complaint and check that eligible camera evidence supports it." },
  inspection: { label: "Assign field verification", reason: "Describe what the team needs to check on site.", prerequisite: "Begin evidence review or check the inspection assignment already in progress." },
  field: { label: "Approve confirmed inspection findings", reason: "Explain how the submitted findings support the complaint." },
  field_inconclusive: { label: "Review inconclusive inspection", reason: "Explain what remains uncertain and what further evidence is needed." },
  field_not_found: { label: "Review issue not found", reason: "Record that the inspection did not find the issue and identify any further evidence needed." },
  more_evidence: { label: "Request additional evidence", reason: "Say what evidence is missing or inconclusive." },
  assigned: { label: "Assign resolution team", reason: "Describe the work that the team should investigate or perform.", prerequisite: "Complete evidence review and confirm the responsible owner under Routing." },
  in_progress: { label: "Start work", reason: "The assigned resolution team records its own start from Field Operations." },
  work_completed: { label: "Record work completed", reason: "The resolution team must submit its completion report and photo from Field Operations." },
  closed: { label: "Close ticket", reason: "Record what you checked in the team's completion report and evidence.", prerequisite: "Wait for the resolution team to submit a completion report and evidence, then open them under Progress." },
};

export function interpretOfficerAction(text:string, available:readonly OfficerIntent[], outcome?:string|null, stage?:Stage) {
  const value = text.normalize("NFC").toLowerCase();
  const clauses = value.split(/[.!?।;]+/u);
  const blocksClosure = /\b(?:do not|don['’]t|cannot|can['’]t|never|should not|must not) close\b|\b(?:repair|completion) (?:evidence|photo|report) (?:is |was )?(?:insufficient|unclear|missing|rejected)\b/u.test(value);
  const asksClosure = clauses.some((clause) =>
    /\b(?:close (?:this |the )?(?:ticket|case|complaint)|(?:approve|accept).{0,42}(?:completed work|completion report|completion evidence))\b/u.test(clause) &&
    !/\b(?:if|maybe|possibly|will|already|not|uncertain)\b/u.test(clause));
  if (available.includes("closed")) {
    if (blocksClosure) return available.includes("under_verification")
      ? { intent:"under_verification" as const, notice:"" }
      : { intent:null, notice:"Closure was ruled out. Choose another available action." };
    if (asksClosure) return {intent:"closed" as const,notice:""};
  }
  const intent = officerIntent(text);
  if (!intent || intent === "closed" && blocksClosure) return {intent:null,notice:"No clear action for this stage. Choose an available action below."};
  if (available.includes(intent)) return {intent,notice:""};
  if (intent === "inspection" && available.includes("under_verification") && !available.includes("closed") && !outcome && (!stage || stage === "received" || stage === "reopened"))
    return {intent:"under_verification" as const,notice:"Begin evidence review first. Field verification can be assigned in the next step."};
  if (intent === "field" || intent === "field_inconclusive" || intent === "field_not_found") {
    return {intent:null,notice:outcome
      ? "Use the recorded inspection outcome to choose an available review action."
      : "Choose an available action for this stage. An inspection approval needs a submitted report."};
  }
  return {intent:null,notice:"That action is unavailable at this stage. Choose a permitted action below."};
}

export function requestsInspectionPhoto(text:string) {
  return /\b(?:fresh |new |take |capture |include |submit |with |attach |require )(?:an? |\w+ ){0,3}(?:photo(?:graph)?s?|photographic evidence)\b|తాజా ఫొటో|नई फ़ोटो|ಹೊಸ ಚಿತ್ರ|புதிய படம்|નવો ફોટો|नवीन फोटो/iu.test(text) &&
    !/\b(?:no |without |do not |don['’]t )[^.!?]{0,25}(?:photo|picture)/iu.test(text);
}

export function inspectionSuggestion(value:string) {
  const text=value.normalize("NFC").toLowerCase();
  if (inconclusive.test(text) || /not confirmed|cannot confirm|uncertain|not sure|అస్పష్టం|తెలియదు|पता नहीं|ಗೊತ್ತಿಲ್ಲ|தெரியாது|ખબર નથી|माहीत नाही/u.test(text))
    return "inconclusive";
  if (notFound.test(text) || /could not (?:see|find)|no (?:leak|issue|damage)/u.test(text)) return "not_found";
  if (/\b(?:not|never|maybe|possibly|if)\b|లేదు|नहीं|ಇಲ್ಲ|இல்லை|નથી|नाही/u.test(text)) return null;
  return confirmed.test(text) && /observed|found|saw|exists here|కనిపించింది|मिला|ಕಂಡುಬಂದ|கண்டறிந்த|જોવા મળ્યું|आढळला/u.test(text) ? "confirmed" : null;
}
