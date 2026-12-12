import type { LanguageCode } from "@/lib/domain";
import { languages } from "@/lib/domain";
import type { evidenceDecision } from "@/lib/verify/policy";

const labels = {
  visuallyConsistent: ["Photo visually supports the complaint","फ़ोटो शिकायत से मेल खाती है","ఫొటోలో ఫిర్యాదుకు సరిపడే అంశాలు కనిపిస్తున్నాయి","ಚಿತ್ರವು ದೂರಿಗೆ ದೃಷ್ಟಿಗೋಚರ ಬೆಂಬಲ ನೀಡುತ್ತದೆ","படம் புகாருக்கு காட்சி ஆதாரம் தருகிறது","ફોટો ફરિયાદ સાથે દૃશ્ય રીતે મેળ ખાય છે","फोटो तक्रारीशी दृश्यदृष्ट्या जुळतो"],
  unrelated: ["Photo may show a different issue","फ़ोटो किसी दूसरी समस्या की हो सकती है","ఫొటో వేరే సమస్యను చూపిస్తుండవచ్చు","ಚಿತ್ರವು ಬೇರೊಂದು ಸಮಸ್ಯೆಯನ್ನು ತೋರಿಸಬಹುದು","படம் வேறு சிக்கலைக் காட்டலாம்","ફોટો બીજી સમસ્યા બતાવી શકે છે","फोटो वेगळी समस्या दाखवत असू शकतो"],
  staticLimit: ["This issue needs more than a still photo","इस समस्या की जाँच के लिए फ़ोटो से अधिक जानकारी चाहिए","ఈ సమస్యను ఒక్క ఫొటోతో నిర్ధారించలేం","ಈ ಸಮಸ್ಯೆ ಪರಿಶೀಲಿಸಲು ಚಿತ್ರಕ್ಕಿಂತ ಹೆಚ್ಚಿನ ಮಾಹಿತಿ ಬೇಕು","ஒரு படத்தால் மட்டும் இந்தச் சிக்கலை உறுதிப்படுத்த முடியாது","આ સમસ્યા માટે ફોટા કરતાં વધુ પુરાવા જોઈએ","या समस्येसाठी फोटोव्यतिरिक्त पुरावा हवा"],
  eligible: ["Eligible for remote verification","दूर से सत्यापन संभव","దూరం నుంచే పరిశీలించవచ్చు","ದೂರದಿಂದ ಪರಿಶೀಲಿಸಬಹುದು","தொலைவிலிருந்து சரிபார்க்கலாம்","દૂરથી ચકાસી શકાય","दूरून पडताळणी शक्य"],
  insufficient: ["Insufficient evidence","अपर्याप्त सबूत","ఆధారం సరిపోదు","ಸಾಕ್ಷ್ಯ ಸಾಲದು","போதிய ஆதாரம் இல்லை","અપૂરતો પુરાવો","अपुरा पुरावा"],
  suspicious: ["Suspicious evidence indicators","संदिग्ध सबूत के संकेत","అనుమానాస్పద ఆధార సూచనలు","ಅನುಮಾನಾಸ್ಪದ ಸಾಕ್ಷ್ಯ ಸೂಚನೆಗಳು","சந்தேகத்திற்குரிய ஆதார அறிகுறிகள்","શંકાસ્પદ પુરાવાના સંકેતો","संशयास्पद पुराव्याचे संकेत"],
  reused: ["Possible reused image","तस्वीर पहले उपयोग हुई हो सकती है","ఫొటో గతంలో ఉపయోగించి ఉండవచ్చు","ಚಿತ್ರ ಮರುಬಳಕೆಯಾಗಿರಬಹುದು","படம் முன்பு பயன்படுத்தப்பட்டிருக்கலாம்","છબી અગાઉ વપરાઈ હોઈ શકે","फोटो आधी वापरला असण्याची शक्यता"],
  location: ["Location inconsistency","स्थान मेल नहीं खाता","స్థానాలు సరిపోలలేదు","ಸ್ಥಳ ಹೊಂದಿಕೆಯಾಗಿಲ್ಲ","இடம் பொருந்தவில்லை","સ્થાન મેળ ખાતું નથી","ठिकाण जुळत नाही"],
  unavailable: ["AI assessment unavailable","AI जाँच उपलब्ध नहीं","AI పరిశీలన అందుబాటులో లేదు","AI ಪರಿಶೀಲನೆ ಲಭ್ಯವಿಲ್ಲ","AI ஆய்வு கிடைக்கவில்லை","AI તપાસ ઉપલબ્ધ નથી","AI तपासणी उपलब्ध नाही"],
  physical: ["Physical verification recommended","स्थल की जाँच सुझाई जाती है","స్థల పరిశీలన మంచిది","ಸ್ಥಳ ಪರಿಶೀಲನೆ ಶಿಫಾರಸು","நேரடி ஆய்வு பரிந்துரை","સ્થળ તપાસ સૂચવાય છે","प्रत्यक्ष पडताळणी सुचवली आहे"],
  unsafe: ["Potential hazard","संभावित ख़तरा","ప్రమాదం ఉండవచ్చు","ಅಪಾಯ ಇರಬಹುದು","அபாயம் இருக்கலாம்","સંભવિત જોખમ","संभाव्य धोका"],
} as const;
const limits = ["Visual consistency describes what the photo shows. Authenticity and incident details need separate verification.",
  "दृश्य मेल से फ़ोटो में दिख रही बात पता चलती है। असलियत और घटना की अलग पुष्टि चाहिए।",
  "ఫొటోలో కనిపించేది ఫిర్యాదుతో సరిపోవచ్చు. ఫొటో అసలైనదా, ఘటన నిజంగా జరిగిందా అనేది విడిగా చూడాలి.",
  "ಚಿತ್ರದಲ್ಲಿ ಕಂಡದ್ದು ದೂರಿಗೆ ಹೊಂದಬಹುದು. ಚಿತ್ರದ ನೈಜತೆ ಮತ್ತು ಘಟನೆಗೆ ಪ್ರತ್ಯೇಕ ಪರಿಶೀಲನೆ ಬೇಕು.",
  "படத்திலுள்ள காட்சி புகாருடன் பொருந்தலாம். படத்தின் நம்பகத்தன்மையையும் நிகழ்வையும் தனியாகச் சரிபார்க்க வேண்டும்.",
  "ફોટોમાં દેખાતું ફરિયાદ સાથે મેળ ખાઈ શકે છે. ફોટાની અસલિયત અને ઘટનાની અલગથી તપાસ જરૂરી છે.",
  "फोटोत दिसणारे तक्रारीशी जुळू शकते. फोटोची अस्सलता आणि घटनेची स्वतंत्र पडताळणी हवी."] as const;

export function EvidenceSummary({ decision, language }: {decision:ReturnType<typeof evidenceDecision>; language:LanguageCode}) {
  const index = Math.max(0,languages.findIndex(({code})=>code===language));
  return <div className="evidence-assessment"><ul className="evidence-summary" aria-live="polite">
    {(Object.keys(labels) as (keyof typeof labels)[]).filter((flag)=>decision[flag]).map((flag)=>
      <li key={flag} className={flag === "eligible" || flag === "visuallyConsistent" ? "evidence-positive" : undefined}>{labels[flag][index]}</li>)}
  </ul>{decision.visuallyConsistent && <p className="field-help">{limits[index]}</p>}</div>;
}
