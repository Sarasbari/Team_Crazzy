/**
 * Which routine requests may be answered without an officer. The model may say
 * that a message only asks for information; it never writes the answer. Each
 * answer states what an official page says and links it. No department has
 * reviewed the wording. A problem that needs work is never "resolved" from text.
 * Pure.
 */
import type { DeterministicPolicyDecision } from "./policy";

export const AUTO_RESOLUTION_MIN_CONFIDENCE = 0.85;
const MAX_REQUEST_LENGTH = 400;

type Lang = "en" | "hi" | "mr";

const AAPLE_SARKAR = "https://aaplesarkar.mahaonline.gov.in/";

const track: Record<Lang, string> = {
  en: "On the Aaple Sarkar portal, use \"Track your Application\" with the Application ID you received when you applied for a certificate.",
  hi: "आपले सरकार पोर्टल पर \"Track your Application\" में प्रमाणपत्र के आवेदन पर मिला Application ID डालकर स्थिति देखें।",
  mr: "आपले सरकार पोर्टलवर \"Track your Application\" मध्ये प्रमाणपत्र अर्जाचा Application ID टाकून स्थिती पाहा.",
};

interface Guidance extends Record<Lang, string> {
  source: string;
}

const GUIDANCE: Readonly<Record<string, Guidance>> = {
  C013: { source: AAPLE_SARKAR, ...track },
  C014: {
    source: "https://nanded.gov.in/?p=31766",
    en: "The Nanded district website gives https://pdeigr.maharashtra.gov.in/ for applying online for a ferfar (mutation). For a correction to a 7/12 entry, ask the Talathi office which application applies.",
    hi: "नांदेड़ ज़िले की वेबसाइट फेरफार के ऑनलाइन आवेदन के लिए https://pdeigr.maharashtra.gov.in/ बताती है। 7/12 प्रविष्टि सुधार के लिए तलाठी कार्यालय से सही आवेदन पूछें।",
    mr: "नांदेड जिल्ह्याच्या संकेतस्थळावर फेरफारसाठी ऑनलाइन अर्ज https://pdeigr.maharashtra.gov.in/ येथे करण्यास सांगितले आहे. 7/12 नोंद दुरुस्तीसाठी तलाठी कार्यालयात योग्य अर्ज विचारा.",
  },
  C015: {
    source: AAPLE_SARKAR,
    en: "The Aaple Sarkar portal lists Rural Development and Panchayat Raj certificates, such as birth, death and no-dues certificates. Apply there or ask at your gram panchayat office.",
    hi: "आपले सरकार पोर्टल पर ग्रामीण विकास व पंचायत राज विभाग के प्रमाणपत्र (जन्म, मृत्यु, बकाया नहीं) सूचीबद्ध हैं। वहाँ आवेदन करें या ग्राम पंचायत कार्यालय में पूछें।",
    mr: "आपले सरकार पोर्टलवर ग्रामविकास व पंचायत राज विभागाचे दाखले (जन्म, मृत्यू, येणे बाकी नसल्याचा) दिले आहेत. तेथे अर्ज करा किंवा ग्रामपंचायत कार्यालयात विचारा.",
  },
  C019: {
    source: "https://mahadbt.maharashtra.gov.in/",
    en: "For a scheme applied through MahaDBT, sign in to the MahaDBT portal and track your application to see its current stage.",
    hi: "MahaDBT से किए गए योजना आवेदन के लिए MahaDBT पोर्टल पर साइन इन करके आवेदन की वर्तमान स्थिति देखें।",
    mr: "MahaDBT वरून केलेल्या योजना अर्जासाठी MahaDBT पोर्टलवर साइन इन करून अर्जाचा सध्याचा टप्पा पाहा.",
  },
  C022: {
    source: "https://mkisan.gov.in/Home/AboutKCC",
    en: "For farming advice, call the Kisan Call Centre toll-free on 1800-180-1551, from 6 am to 10 pm.",
    hi: "खेती की सलाह के लिए किसान कॉल सेंटर के टोल-फ्री नंबर 1800-180-1551 पर सुबह 6 से रात 10 बजे तक फ़ोन करें।",
    mr: "शेतीविषयक सल्ल्यासाठी किसान कॉल सेंटरच्या 1800-180-1551 या टोल-फ्री क्रमांकावर सकाळी 6 ते रात्री 10 दरम्यान फोन करा.",
  },
  C025: {
    source: "https://nfsa.gov.in/State/MH",
    en: "For ration card and fair price shop questions, the Maharashtra helpdesk numbers listed on the national food security portal are 1800-22-4950 and 1967.",
    hi: "राशन कार्ड और राशन दुकान के प्रश्नों के लिए राष्ट्रीय खाद्य सुरक्षा पोर्टल पर महाराष्ट्र के हेल्पडेस्क नंबर 1800-22-4950 और 1967 दिए हैं।",
    mr: "शिधापत्रिका आणि रेशन दुकानाच्या प्रश्नांसाठी राष्ट्रीय अन्न सुरक्षा पोर्टलवर महाराष्ट्राचे मदत क्रमांक 1800-22-4950 आणि 1967 दिले आहेत.",
  },
};

const FOOTER: Record<Lang, (department: string, days: number, source: string) => string> = {
  en: (department, days, source) =>
    `Office: ${department}. Service time under current policy: ${days} days. Source: ${source} . This is an automated answer that no officer has checked. Confirm if it answers your question, or dispute it to reach an officer.`,
  hi: (department, days, source) =>
    `कार्यालय: ${department}। वर्तमान नीति के अनुसार सेवा अवधि: ${days} दिन। स्रोत: ${source} । यह स्वचालित उत्तर है जिसे किसी अधिकारी ने नहीं जाँचा। उत्तर मिल गया हो तो पुष्टि करें, नहीं तो अधिकारी के लिए आपत्ति दर्ज करें।`,
  mr: (department, days, source) =>
    `कार्यालय: ${department}. सध्याच्या धोरणानुसार सेवा कालावधी: ${days} दिवस. स्रोत: ${source} . हे स्वयंचलित उत्तर कोणत्याही अधिकाऱ्याने तपासलेले नाही. उत्तर मिळाले असल्यास खात्री करा, नाहीतर अधिकाऱ्यासाठी आक्षेप नोंदवा.`,
};

const ASKS_FOR_INFORMATION =
  /\bhow (?:do|can|should) (?:i|we)\b|\bhow to\b|\bwhat (?:documents?|is the (?:process|procedure))\b|\bwhich documents?\b|\bwhere (?:do|can|should) (?:i|we) (?:apply|submit)\b|\bneed (?:guidance|information)\b|\b(?:guidance|information) (?:on|about|for)\b|कैसे|कौन ?से (?:दस्तावेज|कागज)|प्रक्रिया क्या|जानकारी चाहिए|मार्गदर्शन|कसे|कशी|कसा|कोणती कागदपत्रे|प्रक्रिया काय|माहिती हवी/iu;

// Any sign that something went wrong sends the request to a person.
const REPORTS_A_PROBLEM =
  /\b(?:not|never|nobody|delay\w*|pending|weeks?|months?|broken|damag\w*|leak\w*|overflow\w*|block\w*|missing|unsafe|danger\w*|bribe\w*|refus\w*|complain\w*|fail\w*|closed|wrong\w*)\b|n't|नहीं|देरी|लंबित|टूट|खराब|रिश्वत|महीन|हफ्त|नाही|विलंब|प्रलंबित|तुट|लाच|महिन|आठवड/iu;

/**
 * The model's reading of intent widens or narrows the keyword rule; a reported
 * problem vetoes either. `undefined` (no model answer) falls back to keywords.
 */
export function isInformationRequest(text: string, modelSays?: boolean): boolean {
  const value = text.normalize("NFKC");
  if (value.length > MAX_REQUEST_LENGTH || REPORTS_A_PROBLEM.test(value)) return false;
  return modelSays ?? ASKS_FOR_INFORMATION.test(value);
}

export interface AutoResolutionInput {
  decision: DeterministicPolicyDecision;
  confidence: number;
  text: string;
  language: string;
  departmentName: string | null;
  informationRequest?: boolean;
}

export type AutoResolutionPlan =
  | { eligible: true; answer: string; reasoning: string }
  | { eligible: false; reasoning: string };

const held = (reasoning: string): AutoResolutionPlan => ({ eligible: false, reasoning });

export function planAutoResolution(input: AutoResolutionInput): AutoResolutionPlan {
  const { decision, confidence, departmentName } = input;
  if (!decision.resolution_eligible || decision.sensitive || decision.identity_hiding)
    return held("Held for a person: the policy gate does not permit automatic resolution.");
  if (confidence < AUTO_RESOLUTION_MIN_CONFIDENCE)
    return held(`Held for a person: confidence ${confidence.toFixed(2)} is below ${AUTO_RESOLUTION_MIN_CONFIDENCE}.`);
  if (decision.priority === "CRITICAL") return held("Held for a person: critical priority.");
  const guidance = GUIDANCE[decision.category_id ?? ""];
  if (!guidance || !departmentName || !decision.sla_days)
    return held("Held for a person: no fixed answer exists for this category.");
  if (!isInformationRequest(input.text, input.informationRequest))
    return held("Held for a person: the text reports a problem or needs action, not only information.");
  const language: Lang = input.language.startsWith("mr") ? "mr" : input.language.startsWith("hi") ? "hi" : "en";
  return {
    eligible: true,
    answer: `${guidance[language]} ${FOOTER[language](departmentName, decision.sla_days, guidance.source)}`,
    reasoning: `Auto-resolved: routine information request in ${decision.category_id} with a fixed answer, confidence ${confidence.toFixed(2)}, all policy gates passed. The citizen can dispute it.`,
  };
}
