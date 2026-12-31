/**
 * "Where is my report?": the list, one report's steps, and the replies the portal
 * allows (confirm a fix, say it is still broken, answer an officer). Wording
 * comes from the portal.
 */
import { publicLabel } from "../../../Frontend/components/citizen/public-label";
import { date, word } from "../../../Frontend/components/resolution/model";
import { catalogLabel } from "../i18n/catalog";
import type { Translate } from "../engines/report-prompts";

export interface FiledRef {
  report: string;
  /** Idempotency key the report was filed with; its receipt code derives from it. */
  key?: string;
  /** For a report filed elsewhere and added to the chat: its receipt code, hashed. */
  auth?: string;
  category?: string;
}
export interface Tracked {
  stage: string;
  department?: string | null;
  publicNote?: string | null;
  outcome?: string | null;
  disputed?: boolean | null;
  protected?: boolean;
  timeline?: { stage: string; at: string }[] | null;
  due?: string | null;
  /** Before and after photos were released to the citizen. */
  comparison?: boolean;
}
export interface Escalation {
  level: number;
  at: string;
}
export interface CaseHistory {
  rating: number | null;
  escalations: Escalation[];
}
export interface RepairPhoto {
  kind: string;
  /** JPEG as base64. */
  image: string;
}
export type CitizenAction = "CONFIRM" | "DISPUTE" | "APPEAL" | "CLARIFY";
export interface StatusReply {
  text: string;
  buttons?: { id: string; title: string }[];
  /** JPEG as base64, sent with the text as its caption. */
  image?: string;
}

/** Reports shown at once, newest first. */
export const SHOWN = 5;
/** WhatsApp allows three reply buttons. */
const MAX_BUTTONS = 3;
const DAY_MS = 86_400_000;

export const isStatusCommand = (value: string): boolean =>
  /^(status|my reports|स्थिती|स्थिति|माझ्या तक्रारी|मेरी शिकायतें)[.?।! ]*$/iu.test(value.trim());

/** What the citizen may do now, as on the portal's tracking page. */
export function choices(row: Tracked): { confirm?: true; unresolved?: "DISPUTE" | "APPEAL"; answer?: true } {
  if (row.stage === "NEEDS_INFO") return { answer: true };
  if (row.stage === "RESPONSE") return row.disputed ? {} : { confirm: true, unresolved: "DISPUTE" };
  if (row.stage === "CLOSED" && row.outcome === "OFFICER_COMPLETED") return { confirm: true, unresolved: "APPEAL" };
  if (row.stage === "CLOSED" && row.outcome === "DUPLICATE") return { unresolved: "APPEAL" };
  return {};
}

export const addButton = (t: Translate, report: string) =>
  ({ id: "add:" + report, title: t("Add details", "जानकारी जोड़ें", "तपशील जोडा") });
export const rateButton = (t: Translate, report: string) =>
  ({ id: "rate:" + report, title: t("Rate the work", "काम को रेटिंग दें", "कामाला रेटिंग द्या") });

/** The question a report is waiting on the citizen for, if any. */
export function waitingReply(t: Translate, report: string, row: Tracked): StatusReply | null {
  const can = choices(row);
  const note = row.publicNote ? `\n“${row.publicNote}”` : "";
  if (can.answer) {
    return {
      text: `${report}: ${t("The officer needs more details.", "अधिकारी को और जानकारी चाहिए।", "अधिकाऱ्याला अधिक तपशील हवा आहे.")}${note}`,
      buttons: [{ id: "answer:" + report, title: t("Answer", "जवाब दें", "उत्तर द्या") }],
    };
  }
  if (!can.confirm) return null;
  return {
    text: `${report}: ${t("The work is reported done. Is it fixed?", "काम पूरा बताया गया है। क्या ठीक हो गया?", "काम पूर्ण झाल्याचे कळवले आहे. दुरुस्त झाले का?")}${note}`,
    buttons: [
      { id: "fix:" + report, title: t("Yes, fixed", "हाँ, ठीक है", "हो, झाले") },
      { id: "unfixed:" + report, title: t("Still not fixed", "अभी ठीक नहीं", "अजून नाही") },
    ],
  };
}

/** The repair photos, ready to send ahead of the question about the fix. */
export const photoReplies = (t: Translate, report: string, photos: RepairPhoto[]): StatusReply[] =>
  photos.map(({ kind, image }) => ({
    image,
    text: `${report} · ${kind === "before" ? t("Before the work", "काम से पहले", "कामापूर्वी") : t("After the work", "काम के बाद", "कामानंतर")}`,
  }));

/** A duplicate is closed without any work, so it must not read as completed. */
const stageName = (t: Translate, row: Tracked) =>
  word(t, row.stage === "CLOSED" && row.outcome === "DUPLICATE" ? "DUPLICATE" : row.stage);

const departmentLine = (t: Translate, row: Tracked | null) => (row?.department ? " · " + publicLabel(t, row.department) : "");

export function statusReplies(
  t: Translate,
  rows: { ref: FiledRef; row: Tracked | null; photos?: RepairPhoto[] }[],
  categoryName: (id: string) => string,
): StatusReply[] {
  const list = rows.map(({ ref, row }) => {
    const stage = row ? stageName(t, row) + departmentLine(t, row) : t("Received", "मिल गई", "मिळाली");
    // As under the portal's "My cases", a private report does not show what it is about.
    const about = row && !row.protected && ref.category
      ? ` · ${catalogLabel(t, ref.category, categoryName(ref.category))}` : "";
    return `${ref.report}${about}\n${stage}`;
  });
  const waiting = rows.flatMap(({ ref, row, photos }): StatusReply[] => {
    const question = row ? waitingReply(t, ref.report, row) : null;
    return question ? [...photoReplies(t, ref.report, photos ?? []), question] : [];
  });
  const hint = t("Tap a number to see its steps.", "पूरी प्रगति देखने के लिए नंबर दबाएँ।", "पूर्ण प्रगती पाहण्यासाठी क्रमांक दाबा.");
  return [{
    text: [t("Your reports:", "आपकी शिकायतें:", "तुमच्या तक्रारी:"), ...list, hint].join("\n\n"),
    buttons: rows.slice(0, MAX_BUTTONS).map(({ ref }) => ({ id: "view:" + ref.report, title: ref.report })),
  }, ...waiting];
}

/** When the report first reached one of these stages. */
const reached = (row: Tracked, ...stages: string[]) => row.timeline?.find((e) => stages.includes(e.stage))?.at;

function dueLines(t: Translate, row: Tracked, escalations: Escalation[], now: number): string[] {
  const due = row.due ? Date.parse(row.due) : NaN;
  const open = row.stage !== "CLOSED" && row.stage !== "RESPONSE";
  const late = open && now > due ? Math.max(1, Math.ceil((now - due) / DAY_MS)) : 0;
  const top = escalations.at(-1);
  const to = !top ? "" : top.level === 1
    ? t("the supervisor", "पर्यवेक्षक", "पर्यवेक्षक")
    : top.level === 2
      ? t("the senior officer", "वरिष्ठ अधिकारी", "वरिष्ठ अधिकारी")
      : t("human review at the district", "ज़िला स्तर की समीक्षा", "जिल्हा स्तरावरील पुनरावलोकन");
  return [
    ...(late
      ? [`⚠️ ${t(`Overdue by ${late} day(s)`, `${late} दिन की देरी`, `${late} दिवस उशीर`)}`]
      : open && Number.isFinite(due) ? [`${t("Due by", "समय सीमा", "मुदत")} ${date(row.due!, t)}`] : []),
    ...(top ? [`⏫ ${t("Moved up to", "आगे भेजी गई:", "वरिष्ठांकडे पाठवली:")} ${to} (${date(top.at, t)})`] : []),
  ];
}

/** One report's journey: what is done, what is left, and whether it is late. */
export function progressText(
  t: Translate,
  ref: FiledRef,
  row: Tracked,
  history: CaseHistory,
  categoryName: (id: string) => string,
  now: number = Date.now(),
): string {
  const about = !row.protected && ref.category ? ` · ${catalogLabel(t, ref.category, categoryName(ref.category))}` : "";
  const step = (label: string, at: string | undefined) => (at ? `✅ ${label} · ${date(at, t)}` : `⬜ ${label}`);
  // An officer's completion closes the report at once; the citizen may still confirm it.
  const completed = row.outcome === "OFFICER_COMPLETED" || row.outcome === "CITIZEN_CONFIRMED";
  const done = reached(row, "RESPONSE") ?? (row.stage === "CLOSED" && completed ? reached(row, "CLOSED") : undefined);
  const ended = row.stage === "CLOSED" && row.outcome !== "OFFICER_COMPLETED" ? row.timeline?.at(-1)?.at : undefined;
  const last = row.outcome === "CITIZEN_CONFIRMED"
    ? t("Confirmed by you", "आपने पुष्टि की", "तुम्ही पुष्टी केली")
    : ended ? t("Closed", "बंद", "बंद") : t("Your confirmation", "आपकी पुष्टि", "तुमची पुष्टी");
  return [
    `${ref.report}${about}${departmentLine(t, row)}`,
    "",
    step(t("Received", "मिल गई", "मिळाली"), row.timeline?.[0]?.at),
    step(t("Sent to department", "विभाग को भेजी", "विभागाकडे पाठवली"), reached(row, "ASSIGNED")),
    step(t("Work started", "काम शुरू", "काम सुरू"), reached(row, "STARTED")),
    step(t("Work done", "काम पूरा", "काम पूर्ण"), done),
    step(last, ended),
    "",
    `${t("Now", "अभी", "सध्या")}: ${stageName(t, row)}`,
    ...dueLines(t, row, history.escalations, now),
    ...(row.publicNote ? [`${t("Officer's note", "अधिकारी की टिप्पणी", "अधिकाऱ्याची टीप")}: “${row.publicNote}”`] : []),
    ...(history.rating ? [`${t("Your rating", "आपकी रेटिंग", "तुमचे रेटिंग")}: ${"⭐".repeat(history.rating)}`] : []),
  ].join("\n");
}

/** One report in full: its steps, any repair photos, then whatever can be done now. */
export function detailReplies(
  t: Translate,
  ref: FiledRef,
  row: Tracked,
  history: CaseHistory,
  photos: RepairPhoto[],
  categoryName: (id: string) => string,
): StatusReply[] {
  const text = progressText(t, ref, row, history, categoryName);
  const question = waitingReply(t, ref.report, row);
  const duplicate = row.stage === "CLOSED" && row.outcome === "DUPLICATE";
  // Nothing was repaired on a duplicate, so there is no work to rate; it can be contested instead.
  const rate = duplicate
    ? [{ id: "unfixed:" + ref.report, title: t("Different problem", "अलग समस्या", "वेगळी समस्या") }]
    : row.stage === "CLOSED" && !history.rating ? [rateButton(t, ref.report)] : [];
  const add = row.stage !== "CLOSED" && !row.protected ? [addButton(t, ref.report)] : [];
  const pictures = photoReplies(t, ref.report, photos);
  if (!question) {
    const buttons = [...rate, ...add];
    return [{ text, ...(buttons.length ? { buttons } : {}) }, ...pictures];
  }
  return [{ text }, ...pictures,
    { ...question, buttons: [...question.buttons!, ...rate, ...add].slice(0, MAX_BUTTONS) }];
}
