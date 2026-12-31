/**
 * Everything the chat does with a report that is already filed: status, one
 * report's steps, confirming or disputing, adding details, rating, updates and
 * adding a website report by its private code.
 */
import { reportFields } from "../engines/report-chat";
import type { Translate } from "../engines/report-prompts";
import type { Input, Lang, Reply, Services, Session, Stage } from "./conversation";
import {
  SHOWN, choices, detailReplies, isStatusCommand, rateButton, statusReplies,
  type CitizenAction, type FiledRef, type Tracked,
} from "./status";

export type Result = { session: Session; replies: Reply[] };

const REMEMBERED_REPORTS = 10;
const NOTE_LIMIT = 500;
/** Where the chat steps aside from a draft to deal with a filed report. */
const ASIDE: ReadonlySet<Stage> = new Set(["note", "add", "rate", "code"]);
const SIGNING_UP: ReadonlySet<Stage> = new Set(["name", "village", "taluka", "address"]);

export const translator = (lang: Lang = "en"): Translate => (en, hi, mr) => (lang === "mr" ? mr : lang === "hi" ? hi : en);
export const say = (session: Session, ...replies: (Reply | string)[]): Result =>
  ({ session, replies: replies.map((r) => (typeof r === "string" ? { text: r } : r)) });
export const westernDigits = (value: string) => value.replace(/[०-९]/g, (d) => String("०१२३४५६७८९".indexOf(d)));
export const isCancel = (value: string) => /^(cancel|रद्द|रद्द करा|रद्द करें)$/iu.test(value);
const isDone = (value: string) => /^(done|बस|एवढेच|झाले|हो गया)[.।! ]*$/iu.test(value);

/** Keeps the newest reports first, each listed once. */
export const remember = (session: Session, filed: FiledRef[]): Session => ({
  ...session,
  reports: [...filed, ...(session.reports ?? []).filter((r) => !filed.some((f) => f.report === r.report))]
    .slice(0, REMEMBERED_REPORTS),
});

/** The receipt code a website report shows, wherever it sits in a message. */
const PRIVATE_CODE = /(?<![a-f0-9])[a-f0-9]{64}(?![a-f0-9])/i;
const REPORT_IN_TEXT = /grv[-\s]?(\d{1,8})/i;
/** A message that is only a report number. */
const REPORT_ONLY = /^(?:(?:track|status)\s+)?grv[-\s]?(\d{1,8})[.?!। ]*$/i;
const reportId = (digits: string) => "GRV-" + digits.padStart(5, "0");

const find = (session: Session, report: string | undefined) => session.reports?.find((r) => r.report === report);

/** Where the chat was before it stepped aside. */
export const resume = (session: Session): Session =>
  ({ ...session, ...(ASIDE.has(session.stage) ? session.replying?.from : {}), replying: undefined });

function stepAside(session: Session, stage: Stage, report: string, prompt: string, action?: CitizenAction): Session {
  const from = resume(session);
  return { ...session, stage, prompt, replying: { report, from: { stage: from.stage, prompt: from.prompt }, ...(action ? { action } : {}) } };
}

const categoryNames = async (services: Services) => {
  const categories = await services.categories();
  return (id: string) => categories.find((c) => c.id === id)?.name ?? id;
};

/** Repair photos are only asked for when the officer released them. */
const photosOf = async (services: Services, ref: FiledRef, row: Tracked | null) =>
  (row?.comparison ? services.photos(ref) : []);

async function showStatus(session: Session, services: Services): Promise<Result> {
  const t = translator(session.lang);
  const refs = (session.reports ?? []).slice(0, SHOWN);
  if (!refs.length) {
    return say(session, t(
      "There are no reports from this chat yet. Describe a problem to file one. For a website report, type its number.",
      "इस चैट से अभी कोई शिकायत दर्ज नहीं है। समस्या लिखें। वेबसाइट की शिकायत के लिए उसका नंबर भेजें।",
      "या चॅटमधून अजून कोणतीही तक्रार नाही. समस्या लिहा. वेबसाइटवरील तक्रारीसाठी तिचा क्रमांक पाठवा.",
    ));
  }
  const rows = await Promise.all(refs.map(async (ref) => {
    const row = await services.track(ref);
    return { ref, row, photos: row && choices(row).confirm ? await photosOf(services, ref, row) : [] };
  }));
  return say(session, ...statusReplies(t, rows, await categoryNames(services)));
}

async function showDetail(session: Session, ref: FiledRef, services: Services): Promise<Result> {
  const t = translator(session.lang);
  const row = await services.track(ref);
  if (!row) {
    return say(session, t(
      `${ref.report} is registered but has not reached an officer's desk yet.`,
      `${ref.report} दर्ज है पर अभी अधिकारी तक नहीं पहुँची।`,
      `${ref.report} नोंदवली आहे पण अजून अधिकाऱ्यापर्यंत पोहोचली नाही.`,
    ));
  }
  const [history, photos, name] = await Promise.all([
    services.history(ref), photosOf(services, ref, row), categoryNames(services),
  ]);
  return say(session, ...detailReplies(t, ref, row, history, photos, name));
}

/** Sends the citizen's answer to the officer, then returns to where the chat was. */
async function respond(session: Session, ref: FiledRef, action: CitizenAction, services: Services, note?: string): Promise<Result> {
  const t = translator(session.lang);
  const back = resume(session);
  try {
    await services.respond(ref, action, note);
  } catch {
    return say(back, t(
      `Could not send that. ${ref.report} may have moved on; type status to check.`,
      `भेजा नहीं जा सका। ${ref.report} की स्थिति बदली हो सकती है; status भेजें।`,
      `पाठवता आले नाही. ${ref.report} ची स्थिती बदलली असू शकते; status पाठवा.`,
    ));
  }
  if (action !== "CONFIRM") {
    return say(back, t(`Sent to the officer for ${ref.report}.`, `${ref.report} के लिए अधिकारी को भेज दिया।`, `${ref.report} साठी अधिकाऱ्याला पाठवले.`));
  }
  return say(back, {
    text: t(`Thank you. ${ref.report} is confirmed as fixed.`, `धन्यवाद। ${ref.report} के ठीक होने की पुष्टि हुई।`, `धन्यवाद. ${ref.report} दुरुस्त झाल्याची पुष्टी झाली.`),
    buttons: [rateButton(t, ref.report)],
  });
}

/** A tap on "Yes, fixed", "Still not fixed" or "Answer". */
async function chooseReply(session: Session, kind: string, ref: FiledRef | undefined, services: Services): Promise<Result> {
  const t = translator(session.lang);
  const row = ref ? await services.track(ref) : null;
  const can = row ? choices(row) : {};
  if (ref && kind === "fix" && can.confirm) return respond(session, ref, "CONFIRM", services);
  const action = kind === "answer" && can.answer ? "CLARIFY" : kind === "unfixed" ? can.unresolved : undefined;
  if (!ref || !action) return showStatus(session, services);
  const question = action === "CLARIFY"
    ? t("Type or speak your answer.", "अपना जवाब लिखें या बोलें।", "तुमचे उत्तर लिहा किंवा बोला.")
    : row?.outcome === "DUPLICATE"
      ? t("How is it a different problem? Type or speak.", "यह समस्या अलग कैसे है? लिखें या बोलें।", "ही समस्या वेगळी कशी आहे? लिहा किंवा बोला.")
      : t("What is still wrong? Type or speak.", "अभी क्या ठीक नहीं है? लिखें या बोलें।", "अजून काय बरोबर नाही? लिहा किंवा बोला.");
  return say(stepAside(session, "note", ref.report, question, action), question);
}

const doneButton = (t: Translate) => ({ id: "added", title: t("Done", "हो गया", "झाले") });

function askForDetails(session: Session, ref: FiledRef): Result {
  const t = translator(session.lang);
  const question = t(
    `Send a note, voice note or photo for ${ref.report}. Leave out faces and private details. Tap Done when finished.`,
    `${ref.report} के लिए संदेश, वॉइस नोट या फ़ोटो भेजें। चेहरे और निजी जानकारी न दें। पूरा होने पर Done दबाएँ।`,
    `${ref.report} साठी संदेश, व्हॉइस नोट किंवा फोटो पाठवा. चेहरे आणि खाजगी माहिती नको. झाल्यावर Done दाबा.`,
  );
  return say(stepAside(session, "add", ref.report, question), { text: question, buttons: [doneButton(t)] });
}

/** One note or photo added to a report that is still open. */
async function addDetail(session: Session, ref: FiledRef, input: Input, value: string, services: Services): Promise<Result> {
  const t = translator(session.lang);
  const buttons = [doneButton(t)];
  if (!input.photo && value.length < 3) return say(session, { text: session.prompt, buttons });
  if (value && reportFields(value).restricted) {
    return say(session, { text: t(
      "That looks private, so it was not added. Please send it as a new report.",
      "यह निजी लगता है, इसलिए नहीं जोड़ा गया। इसे नई शिकायत के रूप में भेजें।",
      "हे खाजगी वाटते, म्हणून जोडले नाही. कृपया नवीन तक्रार म्हणून पाठवा.",
    ), buttons });
  }
  try {
    await services.add(ref, {
      ...(value ? { note: value.slice(0, NOTE_LIMIT) } : {}),
      ...(input.photo ? { photo: input.photo } : {}),
    });
  } catch {
    return say(session, { text: t(
      `Could not add that to ${ref.report}. It may be closed, or full (20 notes, 5 photos).`,
      `${ref.report} में नहीं जोड़ा जा सका। शायद वह बंद है या सीमा पूरी है (20 संदेश, 5 फ़ोटो)।`,
      `${ref.report} मध्ये जोडता आले नाही. ती बंद असेल किंवा मर्यादा पूर्ण झाली (20 संदेश, 5 फोटो).`,
    ), buttons });
  }
  return say(session, { text: t(
    `Added to ${ref.report}. Send more, or tap Done.`,
    `${ref.report} में जुड़ गया। और भेजें या Done दबाएँ।`,
    `${ref.report} मध्ये जोडले. आणखी पाठवा किंवा Done दाबा.`,
  ), buttons });
}

function askForRating(session: Session, ref: FiledRef): Result {
  const t = translator(session.lang);
  const question = t(
    `How was the work on ${ref.report}? Reply with a number from 1 (poor) to 5 (very good).`,
    `${ref.report} का काम कैसा रहा? 1 (खराब) से 5 (बहुत अच्छा) तक नंबर भेजें।`,
    `${ref.report} चे काम कसे झाले? 1 (वाईट) ते 5 (खूप चांगले) असा क्रमांक पाठवा.`,
  );
  return say(stepAside(session, "rate", ref.report, question), question);
}

async function rate(session: Session, ref: FiledRef, stars: number, services: Services): Promise<Result> {
  const t = translator(session.lang);
  try {
    await services.rate(ref, stars);
  } catch {
    return say(resume(session), t("Could not save your rating.", "रेटिंग सहेजी नहीं गई।", "रेटिंग जतन झाले नाही."));
  }
  return say(resume(session), `${"⭐".repeat(stars)}\n${t("Thank you for rating the work.", "रेटिंग के लिए धन्यवाद।", "रेटिंगसाठी धन्यवाद.")}`);
}

async function setUpdates(session: Session, refs: FiledRef[], on: boolean, services: Services): Promise<Result> {
  const t = translator(session.lang);
  const results = await Promise.allSettled(refs.map((ref) => services.alerts(ref, on)));
  if (!refs.length || results.some((r) => r.status === "rejected")) {
    return say(session, t("Could not change updates just now.", "अभी सूचना सेटिंग नहीं बदली।", "आत्ता सूचना सेटिंग बदलता आली नाही."));
  }
  return say(session, on
    ? t("Updates are on. I will message you when it moves. To stop, type stop updates.", "सूचनाएँ चालू हैं। प्रगति होने पर संदेश भेजूँगा। बंद करने के लिए stop updates लिखें।", "सूचना सुरू आहेत. प्रगती झाल्यावर संदेश पाठवेन. बंद करण्यासाठी stop updates लिहा.")
    : t("Updates are off. Type status to check any time.", "सूचनाएँ बंद हैं। जब चाहें status लिखें।", "सूचना बंद आहेत. केव्हाही status लिहा."));
}

const updatesQuestion = (t: Translate, reports: string[]) => ({
  text: t("Send you updates on this chat?", "क्या इस चैट पर सूचनाएँ भेजूँ?", "या चॅटवर सूचना पाठवू का?"),
  buttons: [
    { id: "alerts:on:" + reports.join(","), title: t("Yes", "हाँ", "हो") },
    { id: "alerts:off:" + reports.join(","), title: t("No", "नहीं", "नाही") },
  ],
});

/** Adds a report filed on the website, proven by its private code. */
async function link(session: Session, report: string, code: string, services: Services): Promise<Result> {
  const t = translator(session.lang);
  const back = resume(session);
  const remove = t(
    "Now delete your message that has the private code.",
    "अब निजी कोड वाला अपना संदेश हटा दें।",
    "आता खाजगी कोड असलेला तुमचा संदेश काढून टाका.",
  );
  const ref = await services.link(report, code.toLowerCase()).catch(() => null);
  if (!ref) {
    return say(back, `${t(
      `I could not open ${report} with that code. Check both, and that it was sent to the district team.`,
      `इस कोड से ${report} नहीं खुली। दोनों जाँचें, और यह कि वह ज़िला टीम को भेजी गई थी।`,
      `या कोडने ${report} उघडली नाही. दोन्ही तपासा, आणि ती जिल्हा टीमकडे पाठवली होती का ते पाहा.`,
    )} ${remove}`);
  }
  const next = remember(back, [ref]);
  const shown = await showDetail(next, ref, services);
  return say(next, remove, ...shown.replies, updatesQuestion(t, [report]));
}

/** A report number typed on its own, or with its private code. */
async function byNumber(session: Session, value: string, services: Services): Promise<Result | null> {
  const t = translator(session.lang);
  const code = PRIVATE_CODE.exec(value)?.[0];
  if (code) {
    const rest = westernDigits(value.replace(code, " "));
    const digits = REPORT_IN_TEXT.exec(rest)?.[1];
    const report = digits ? reportId(digits) : session.stage === "code" ? session.replying?.report : undefined;
    // A code is never treated as part of a description.
    return report
      ? link(session, report, code, services)
      : say(session, t("Send the report number together with the code.", "कोड के साथ शिकायत नंबर भी भेजें।", "कोडसोबत तक्रार क्रमांकही पाठवा."));
  }
  const digits = REPORT_ONLY.exec(westernDigits(value))?.[1];
  if (!digits) return null;
  const report = reportId(digits);
  const ref = find(session, report);
  if (ref) return showDetail(resume(session), ref, services);
  const question = t(
    `${report} was not filed from this chat. If it is yours, send its private code from the website receipt.`,
    `${report} इस चैट से दर्ज नहीं हुई। अगर आपकी है, तो वेबसाइट रसीद का निजी कोड भेजें।`,
    `${report} या चॅटमधून नोंदवलेली नाही. ती तुमची असल्यास वेबसाइट पावतीवरील खाजगी कोड पाठवा.`,
  );
  return say(stepAside(session, "code", report, question), question);
}

/** A button or command that means the same wherever the chat is. */
async function command(session: Session, button: string, value: string, services: Services): Promise<Result | null> {
  if (button) {
    const [kind, first, second] = button.split(":");
    if (kind === "alerts") {
      const refs = (second ?? "").split(",").flatMap((report) => find(session, report) ?? []);
      return setUpdates(session.stage === "note" ? session : resume(session), refs, first === "on", services);
    }
    const ref = find(session, first);
    if (kind === "fix" || kind === "unfixed" || kind === "answer") return chooseReply(session, kind, ref, services);
    if (kind === "view") return ref ? showDetail(resume(session), ref, services) : showStatus(session, services);
    if (kind === "add") return ref ? askForDetails(session, ref) : showStatus(session, services);
    if (kind === "rate") return ref ? askForRating(session, ref) : showStatus(session, services);
    return null;
  }
  // Asking something else ends adding or rating; a half-written reply to an officer is kept.
  const calm = session.stage === "note" ? session : resume(session);
  if (isStatusCommand(value)) return showStatus(calm, services);
  if (/^(stop updates|सूचना बंद)[.।! ]*$/iu.test(value)) return setUpdates(calm, session.reports ?? [], false, services);
  return byNumber(session, value, services);
}

/**
 * Handles a message about filed reports. When it is not one, returns the chat
 * ready to carry on with the draft.
 */
export async function trackingStep(session: Session, input: Input, services: Services): Promise<{ done: Result } | { session: Session }> {
  const value = (input.text ?? "").trim();
  const button = input.button ?? "";
  const t = translator(session.lang);
  const code = !button && PRIVATE_CODE.test(value);

  if (!SIGNING_UP.has(session.stage) || code) {
    const handled = !input.photo && (button || value) ? await command(session, button, value, services) : null;
    if (handled) return { done: handled };
  }

  const ref = find(session, session.replying?.report);
  const cancels = button === "cancel" || isCancel(value);
  if (session.stage === "note" && !input.photo && (button || value)) {
    // Cancelling a reply leaves the unfinished report alone.
    if (cancels || !ref) return { done: say(resume(session), t("Not sent.", "नहीं भेजा।", "पाठवले नाही.")) };
    if (value.length < 3) return { done: say(session, session.prompt) };
    return { done: await respond(session, ref, session.replying!.action!, services, value.slice(0, NOTE_LIMIT)) };
  }
  if (session.stage === "add") {
    if (!ref || cancels || button === "added" || isDone(value)) {
      return { done: say(resume(session), t("Done. Type status to check any time.", "ठीक है। जब चाहें status लिखें।", "ठीक. केव्हाही status लिहा.")) };
    }
    // A button from an earlier message ends adding and does what it says.
    if (button) return { session: resume(session) };
    return { done: await addDetail(session, ref, input, value, services) };
  }
  if (session.stage === "rate" && ref) {
    const stars = /^([1-5])\s*(⭐|star|stars)?$/iu.exec(westernDigits(value))?.[1];
    if (stars) return { done: await rate(session, ref, Number(stars), services) };
  }
  if ((session.stage === "rate" || session.stage === "code") && cancels) {
    return { done: say(resume(session), t("Okay.", "ठीक है।", "ठीक.")) };
  }
  // Anything else ends the side question and is read as usual.
  return { session: session.stage === "rate" || session.stage === "code" ? resume(session) : session };
}
