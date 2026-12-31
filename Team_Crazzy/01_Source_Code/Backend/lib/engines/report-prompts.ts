/**
 * The report assistant's wording and how an answer joins the draft. The web chat
 * and the WhatsApp chat both use these, so they ask the same questions.
 */
import { reportFields } from "./report-chat";

export type Translate = (en: string, hi: string, mr: string) => string;
export type ReportStep = ReturnType<typeof reportFields>["next"];

export function reportQuestions(t: Translate): Record<ReportStep, string> {
  return {
    start: t("What happened? Type or speak in your own words.", "क्या हुआ? लिखें या बोलें।", "काय झाले? लिहा किंवा बोला."),
    location: t("Which village, ward or landmark?", "गाँव, वार्ड या पहचान बताएं।", "गाव, प्रभाग किंवा खूण सांगा."),
    since: t("When did this start?", "यह कब शुरू हुआ?", "हे कधी सुरू झाले?"),
    impact: t("How many people or households are affected?", "कितने लोग या घर प्रभावित हैं?", "किती लोक किंवा घरे प्रभावित आहेत?"),
    extra: t("Anything else? Check the draft before confirming.", "कुछ और? दर्ज करने से पहले मसौदा देखें।", "आणखी काही? नोंदणीपूर्वी मसुदा तपासा."),
  };
}

export function reportLabels(t: Translate): Record<ReportStep, string> {
  return {
    start: "",
    location: t("Location", "स्थान", "ठिकाण"),
    since: t("Since", "शुरुआत", "सुरुवात"),
    impact: t("Impact", "प्रभाव", "परिणाम"),
    extra: "",
  };
}

/** Ready-made answers offered when the model has not suggested its own. */
export function reportOptions(step: ReportStep, t: Translate): string[] {
  if (step === "since") return [t("Today", "आज", "आज"), t("Yesterday", "कल", "काल"), t("Three days", "तीन दिन", "तीन दिवस")];
  if (step === "impact") return [t("My household", "मेरा घर", "माझे घर"), t("Several families", "कई परिवार", "अनेक कुटुंबे")];
  return [];
}

export const isFinish = (value: string): boolean => /^(done|submit|that's all|बस|एवढेच)[.! ]*$/i.test(value.trim());

/** Adds one answer to the draft. A correction of the start date replaces the old one. */
export function appendAnswer(text: string, value: string, label: string): { next: string; updated: string } {
  const next = [text.trim(), (label ? label + ": " : "") + value.trim()].filter(Boolean).join("\n");
  const corrected = /^(?:actually|correction|sorry|खरं तर|दरअसल)/i.test(value.trim()) && reportFields(value).since;
  const since = reportFields(text).since;
  return { next, updated: corrected && since ? text.replace(since, corrected) : next };
}
