/**
 * The WhatsApp report chat as a state machine: one message in, replies and the
 * new state out. It follows the portal's assistant (ReportChat) and leaves the
 * database and the model to the caller.
 */
import { randomUUID } from "node:crypto";
import { NANDED_TALUKAS, inferTalukaFromLocality, normalizeLocality, suggestPlace } from "../constants/nanded";
import { relevantTurns, type Exchange } from "../engines/dialogue";
import { reportFields } from "../engines/report-chat";
import { appendAnswer, isFinish, reportLabels, reportOptions, reportQuestions, type Translate } from "../engines/report-prompts";
import { splitIssues } from "../engines/split-issues";
import { suggestCategory } from "../engines/suggest-category";
import { catalogLabel } from "../i18n/catalog";
import type { CaseHistory, CitizenAction, FiledRef, RepairPhoto, Tracked } from "./status";
import { isCancel, remember, say, trackingStep, translator, westernDigits, type Result } from "./tracking";

export type { Tracked };
export { remember };

export type Lang = "en" | "hi" | "mr";
export type Stage = "language" | "name" | "village" | "taluka" | "address" | "describe" | "category" | "place" | "photo" | "confirm" | "note" | "add" | "rate" | "code";

export interface Input {
  type: string;
  text?: string;
  /** Id of a tapped button. */
  button?: string;
  /** Media id of a voice note, not yet transcribed. */
  audio?: string;
  /** The text is a transcript of a voice note. */
  voice?: boolean;
  /** Media id of a photo, with the message it came in. */
  photo?: string;
  message?: string;
}
export interface PhotoCheck {
  state: "related" | "uncertain" | "mismatch";
  reason: string;
}
export interface Photo {
  media: string;
  /** What the model saw, and the problem it was compared with. */
  check?: PhotoCheck;
  checkedFor?: string;
  message: string;
  /** Which of several reports it belongs to. */
  part?: number;
}
export interface Reply {
  text: string;
  /** Id of an earlier message to show this reply against. */
  quote?: string;
  /** JPEG as base64, sent with the text as its caption. */
  image?: string;
  buttons?: { id: string; title: string }[];
}
export interface Profile {
  name: string;
  surname: string;
  taluka: string;
  locality: string;
  address: string;
}
export interface Draft {
  reply: string;
  ready: boolean;
  suggestions: string[];
  issues: { category: string; body: string }[];
}
export interface Filing {
  key: string;
  text: string;
  language: string;
  category: string;
  taluka: string | null;
  locality: string | null;
  turns: Exchange[];
  /** Dictation the portal's voice screen asked to protect. */
  protectedDictation?: boolean;
  /** Media ids of the photos attached to this report. */
  photos?: string[];
  /** The model's check of each photo, in the same order; null when not checked. */
  photoChecks?: (PhotoCheck | null)[];
}
/** One of several problems found in a message. */
export interface Part {
  body: string;
  category: string;
  /** Receipt ID, once this part has been filed. */
  report?: string;
}
export interface Services {
  hasProfile: () => Promise<boolean>;
  saveProfile: (profile: Profile) => Promise<void>;
  categories: () => Promise<{ id: string; name: string }[]>;
  /** Null when the model cannot or must not help; the fixed questions are used. */
  draft: (text: string, language: Lang, previous: string) => Promise<Draft | null>;
  /** `alerts` says the phone was signed up for updates on the report. */
  file: (filing: Filing) => Promise<{ report: string; droppedPhotos?: boolean; alerts?: boolean }>;
  /** Compares a photo with the problem described. Null when it cannot. */
  checkPhoto: (media: string, category: string, text: string, language: Lang) => Promise<PhotoCheck | null>;
  /** Null when the report is not yet on an officer's desk. */
  track: (ref: FiledRef) => Promise<Tracked | null>;
  respond: (ref: FiledRef, action: CitizenAction, note?: string) => Promise<void>;
  history: (ref: FiledRef) => Promise<CaseHistory>;
  /** Released before and after photos; empty when there are none. */
  photos: (ref: FiledRef) => Promise<RepairPhoto[]>;
  /** Adds a note or a photo (by media id) to an open report. */
  add: (ref: FiledRef, detail: { note?: string; photo?: string }) => Promise<void>;
  rate: (ref: FiledRef, stars: number) => Promise<void>;
  alerts: (ref: FiledRef, on: boolean) => Promise<void>;
  /** A report filed elsewhere, proven by its private code; null when they do not match. */
  link: (report: string, code: string) => Promise<FiledRef | null>;
  /** This citizen's open reports on the same kind of problem in the same place. */
  openOwn?: (place: { taluka: string | null; locality: string | null; category: string }) => Promise<{ report: string; filed: string }[]>;
  /** Adds the draft to one of those instead of filing it again. Photos are media ids. */
  addToOwn?: (report: string, detail: { note: string; photos?: string[] }) => Promise<void>;
  /** Null when the note could not be turned into text. */
  transcribe: (media: string, language: Lang) => Promise<{ text: string; protected: boolean } | null>;
}
export interface Session {
  lang?: Lang;
  stage: Stage;
  text: string;
  turns: Exchange[];
  /** The assistant's last question, which the next answer responds to. */
  prompt: string;
  options: string[];
  skipped: string[];
  answered: boolean;
  category?: string;
  /** Part of the draft was private dictation, so it is never repeated or sent to the model. */
  private?: boolean;
  photos?: Photo[];
  /** Reports filed from this chat, newest first. */
  reports?: FiledRef[];
  /** The filed report the chat has stepped aside to deal with. */
  replying?: { report: string; action?: CitizenAction; from: Pick<Session, "stage" | "prompt"> };
  /** When the person last wrote; free messages are allowed for 24 hours after it. */
  seenAt?: string;
  /** Set when the draft holds more than one problem. */
  issues?: Part[];
  /** Idempotency key of the current draft; a retry must reuse it. */
  key?: string;
  profile: Partial<Profile>;
}

const LIMIT = 5000;
const TITLE_LIMIT = 20;
const MAX_PHOTOS = 5;
const GREETING = /^(hi+|hello|hey|start|नमस्कार|नमस्ते|हाय|हॅलो)[.!। ]*$/iu;
const LANGUAGES: Record<string, Lang> = { "1": "mr", मराठी: "mr", marathi: "mr", "2": "hi", हिंदी: "hi", hindi: "hi", "3": "en", english: "en" };

export const newSession = (): Session => ({
  stage: "language", text: "", turns: [], prompt: "", options: [], skipped: [], answered: false, profile: {},
});

const short = (title: string) => (title.length > TITLE_LIMIT ? title.slice(0, TITLE_LIMIT - 1).trimEnd() + "…" : title);
const stamp = () => new Date().toISOString();
/** Forgets the draft. Photos are kept by `startPrompt` unless the citizen cancels. */
const clearDraft = (session: Session): Session =>
  ({ ...session, stage: "describe", text: "", turns: [], prompt: "", options: [], skipped: [], answered: false, category: undefined, issues: undefined, key: undefined, private: undefined, photos: undefined });
const SIGN_UP: Stage[] = ["name", "village", "taluka", "address"];

const languageMenu: Reply = {
  text: "नमस्कार! मी निवारण सहाय्यक.\nनमस्ते! मैं निवारण सहायक हूँ।\nHello! I am the Nivaran assistant.\n\nभाषा निवडा · भाषा चुनें · Choose a language",
  buttons: [{ id: "lang:mr", title: "मराठी" }, { id: "lang:hi", title: "हिंदी" }, { id: "lang:en", title: "English" }],
};

function startPrompt(session: Session): Result {
  const t = translator(session.lang);
  const privacy = t("Leave out private details.", "निजी जानकारी न दें।", "खाजगी माहिती देऊ नका.");
  const question = reportQuestions(t).start;
  const extra = t("You can also send photos. AI checks them, so leave out faces.", "आप फ़ोटो भी भेज सकते हैं। AI उन्हें जाँचता है, चेहरे न दिखाएँ।", "तुम्ही फोटोही पाठवू शकता. AI ते तपासते, चेहरे दाखवू नका.");
  const photos = session.photos?.map(({ media, message }) => ({ media, message }));
  return say({ ...clearDraft(session), photos, prompt: question }, `${question}\n\n${extra} ${privacy}`);
}

const cancelButton = (t: Translate) => ({ id: "cancel", title: t("Cancel", "रद्द करें", "रद्द करा") });

function describeReport(t: Translate, heading: string, body: string, category: string, hidden = false): string {
  const fields = reportFields(body, "", category);
  const restricted = hidden || fields.restricted;
  const found = suggestPlace(body);
  const place = [found?.locality ?? fields.location, found?.taluka].filter((v, i, all) => v && all.indexOf(v) === i).join(", ");
  return [
    heading,
    ...(place && !restricted ? [`${t("Place", "स्थान", "ठिकाण")}: ${place}`] : []),
    // Restricted words stay out of any message the phone could show on its lock screen.
    restricted
      ? t("Your description is kept private.", "आपका विवरण निजी रखा गया है।", "तुमचे वर्णन खाजगी ठेवले आहे.")
      : body,
  ].join("\n");
}

const confirmButton = (t: Translate, count = 1) => ({
  id: "send",
  title: count > 1
    ? `${t("Confirm all", "सभी दर्ज करें", "सर्व नोंदवा")} (${count})`
    : t("Confirm", "पुष्टि करें", "पुष्टी करा"),
});

const checkKey = (body: string, category: string) => `${category}|${body}`;

/** Has the model look at each photo that has not been compared with its problem yet. */
async function checkPhotos(session: Session, services: Services): Promise<Session> {
  if (!session.photos?.length || session.private) return session;
  const photos = await Promise.all(session.photos.map(async (photo) => {
    const part = session.issues ? session.issues[photo.part ?? -1] : { body: session.text, category: session.category! };
    if (!part || reportFields(part.body, "", part.category).restricted) return photo;
    const checkedFor = checkKey(part.body, part.category);
    if (photo.checkedFor === checkedFor) return photo;
    const check = await services.checkPhoto(photo.media, part.category, part.body, session.lang!);
    // A failed check is not remembered, so the next summary tries again.
    return check ? { ...photo, check, checkedFor } : { ...photo, check: undefined, checkedFor: undefined };
  }));
  return { ...session, photos };
}

/** The photo count and what the model said about each, for one report. */
function photoLines(t: Translate, photos: Photo[], body: string, category: string): string {
  if (!photos.length) return "";
  const verdict = {
    related: `✅ ${t("AI check: matches your report.", "AI जाँच: शिकायत से मेल खाता है।", "AI तपासणी: तक्रारीशी जुळतो.")}`,
    uncertain: `❓ ${t("AI check: not sure.", "AI जाँच: पक्का नहीं।", "AI तपासणी: खात्री नाही.")}`,
    mismatch: `⚠️ ${t("AI check: may not match.", "AI जाँच: शायद मेल नहीं खाता।", "AI तपासणी: कदाचित जुळत नाही.")}`,
  };
  const lines = photos.flatMap((photo) => {
    if (!photo.check || photo.checkedFor !== checkKey(body, category)) return [];
    const { state, reason } = photo.check;
    return [state === "related" ? verdict[state] : `${verdict[state]} ${reason}`];
  });
  return [`📷 ${t("Photos", "फ़ोटो", "फोटो")}: ${photos.length}`, ...lines].join("\n");
}

const mismatched = (session: Session) => !!session.photos?.some((photo) => photo.check?.state === "mismatch");
const removeButton = (t: Translate) => ({ id: "unphoto", title: t("Remove photo", "फ़ोटो हटाएँ", "फोटो काढा") });

async function summary(session: Session, name: string, services: Services): Promise<Result> {
  const t = translator(session.lang);
  const next = await checkPhotos({ ...session, issues: undefined }, services);
  const report = describeReport(t, `${t("Type of problem", "समस्या का प्रकार", "समस्येचा प्रकार")}: ${catalogLabel(t, next.category!, name)}`, next.text, next.category!, next.private);
  const photos = photoLines(t, next.photos ?? [], next.text, next.category!);
  const second = mismatched(next) ? removeButton(t) : { id: "edit", title: t("Edit", "बदलें", "बदला") };
  const text = [t("Check your report:", "अपनी शिकायत जाँचें:", "तुमची तक्रार तपासा:"), report, photos].filter(Boolean).join("\n");
  const own = await alreadyOpen(next, services);
  if (!own.length) {
    return say({ ...next, stage: "confirm", options: [] }, { text, buttons: [confirmButton(t), second, cancelButton(t)] });
  }
  const first = own[0]!.report;
  const warning = `⚠️ ${t("You already have an open report like this here:", "यहाँ ऐसी आपकी शिकायत पहले से खुली है:", "येथे अशी तुमची तक्रार आधीच खुली आहे:")} ${own.map((item) => item.report).join(", ")}`;
  // Three buttons at most, so cancelling or editing is by typing while this is shown.
  return say({ ...next, stage: "confirm", options: [] }, {
    text: `${text}\n\n${warning}`,
    buttons: [
      { id: "addto:" + first, title: short(`${t("Add to", "इसमें जोड़ें", "यात जोडा")} ${first}`) },
      { id: "send", title: t("Different problem", "अलग समस्या", "वेगळी समस्या") },
      mismatched(next) ? removeButton(t) : cancelButton(t),
    ],
  });
}

/** Never for private words, and a failed lookup never holds up a report. */
async function alreadyOpen(session: Session, services: Services): Promise<{ report: string; filed: string }[]> {
  if (!services.openOwn || session.private || reportFields(session.text, "", session.category).restricted) return [];
  const place = suggestPlace(session.text);
  try {
    return await services.openOwn({ taluka: place?.taluka ?? null, locality: place?.locality ?? null, category: session.category! });
  } catch {
    return [];
  }
}

/** The draft becomes a note, and any photos, on the report that is already open. */
async function addToOpen(session: Session, report: string, services: Services): Promise<Result> {
  const t = translator(session.lang);
  const photos = session.photos?.map((photo) => photo.media) ?? [];
  try {
    await services.addToOwn!(report, { note: session.text, ...(photos.length ? { photos } : {}) });
  } catch {
    return say(session, {
      text: t("Could not add it. You can send it as a new report.", "जोड़ा नहीं जा सका। नई शिकायत के रूप में भेज सकते हैं।", "जोडता आले नाही. नवीन तक्रार म्हणून पाठवू शकता."),
      buttons: [confirmButton(t), cancelButton(t)],
    });
  }
  return say(clearDraft(session), t(
    `Added to ${report}. No new report was made. Type status to see it.`,
    `${report} में जोड़ दिया। नई शिकायत नहीं बनाई गई। देखने के लिए status भेजें।`,
    `${report} मध्ये जोडले. नवीन तक्रार तयार केली नाही. पाहण्यासाठी status पाठवा.`,
  ));
}

/** Shows the reports still to be sent, one numbered block each. */
async function summaryAll(current: Session, services: Services): Promise<Result> {
  const session = await checkPhotos(current, services);
  const t = translator(session.lang);
  const categories = await services.categories();
  const parts = session.issues!;
  const open = parts.filter((part) => !part.report);
  const blocks = open.map((part, i) => {
    const name = categories.find((c) => c.id === part.category)?.name ?? part.category;
    const block = describeReport(t, `${i + 1}. ${catalogLabel(t, part.category, name)}`, part.body, part.category, session.private);
    const own = session.photos?.filter((photo) => photo.part === parts.indexOf(part)) ?? [];
    return [block, photoLines(t, own, part.body, part.category)].filter(Boolean).join("\n");
  });
  const heading = t("Check your reports:", "अपनी शिकायतें जाँचें:", "तुमच्या तक्रारी तपासा:");
  const hint = t("To write it again, type edit.", "दोबारा लिखने के लिए edit भेजें।", "पुन्हा लिहिण्यासाठी edit पाठवा.");
  // Once one part is filed, the rest can no longer be merged or rewritten.
  const sent = open.length < parts.length;
  return say({ ...session, stage: "confirm", options: [] }, {
    text: [heading, ...blocks, ...(sent ? [] : [hint])].join("\n\n"),
    buttons: [
      confirmButton(t, open.length),
      ...(sent ? [] : [mismatched(session) ? removeButton(t) : { id: "merge", title: t("Keep as one", "एक ही शिकायत", "एकच तक्रार") }]),
      cancelButton(t),
    ],
  });
}

/** The place the first problem names, when another problem names none. */
function sharedPlace(parts: Part[]): string | undefined {
  const place = reportFields(parts[0]!.body).location;
  const missing = parts.slice(1).some((part) => !reportFields(part.body).location);
  const restricted = parts.some((part) => reportFields(part.body, "", part.category).restricted);
  return place && missing && !restricted ? place : undefined;
}

function askPlace(session: Session, place: string): Result {
  const t = translator(session.lang);
  const prompt = t(
    `I found ${session.issues!.length} problems, so each gets its own report. Are they all at ${place}?`,
    `${session.issues!.length} अलग समस्याएँ मिलीं, हर एक की अलग शिकायत होगी। क्या सभी ${place} पर हैं?`,
    `${session.issues!.length} वेगवेगळ्या समस्या आढळल्या, प्रत्येकीची वेगळी तक्रार होईल. सर्व ${place} येथेच आहेत का?`,
  );
  return say({ ...session, stage: "place", options: [], prompt }, {
    text: prompt,
    buttons: [
      { id: "same:yes", title: t("Yes, same place", "हाँ, वही जगह", "हो, तेच ठिकाण") },
      { id: "same:no", title: t("No", "नहीं", "नाही") },
      cancelButton(t),
    ],
  });
}

/** Asks which report a photo belongs to, or shows the summary once all are matched. */
async function match(session: Session, services: Services): Promise<Result> {
  const open = session.issues!.flatMap((part, i) => (part.report ? [] : [i]));
  const photos = session.photos?.map((photo) =>
    open.length === 1 && photo.part === undefined ? { ...photo, part: open[0] } : photo);
  const next = { ...session, photos };
  const pending = photos?.find((photo) => photo.part === undefined);
  if (!pending) return summaryAll(next, services);

  const t = translator(session.lang);
  const categories = await services.categories();
  const names = open.map((i) => {
    const { category } = session.issues![i]!;
    return catalogLabel(t, category, categories.find((c) => c.id === category)?.name ?? category);
  });
  const ask = t("Which report is this photo for? Reply with its number.", "यह फ़ोटो किस शिकायत की है? नंबर भेजें।", "हा फोटो कोणत्या तक्रारीचा आहे? क्रमांक पाठवा.");
  return say({ ...next, stage: "photo", options: [] }, {
    text: `${ask}\n\n${names.map((name, n) => `${n + 1}. ${name}`).join("\n")}`,
    quote: pending.message,
    ...(open.length <= 3 ? { buttons: open.map((i, n) => ({ id: `part:${i}`, title: short(`${n + 1}. ${names[n]}`) })) } : {}),
  });
}

/** Keeps a photo, then carries on with wherever the chat had got to. */
async function addPhoto(session: Session, input: Input, services: Services): Promise<Result> {
  const t = translator(session.lang);
  if (SIGN_UP.includes(session.stage)) {
    const later = t("Send photos when you describe the problem.", "फ़ोटो समस्या बताते समय भेजें।", "फोटो समस्या सांगताना पाठवा.");
    return say(session, later, ...(await profileStep(session, "", services)).replies);
  }
  const held = session.photos ?? [];
  if (held.length >= MAX_PHOTOS) {
    return say(session, t("You can add up to 5 photos.", "ज़्यादा से ज़्यादा 5 फ़ोटो जोड़ सकते हैं।", "जास्तीत जास्त 5 फोटो जोडता येतात."));
  }
  if (session.stage === "note") {
    return say(session, t("Send your reply as text or voice.", "अपना जवाब लिखकर या बोलकर भेजें।", "तुमचे उत्तर लिहून किंवा बोलून पाठवा."));
  }
  const next: Session = { ...session, photos: [...held, { media: input.photo!, message: input.message ?? "" }] };
  const added = { text: `📷 ${t("Photo added", "फ़ोटो जुड़ गया", "फोटो जोडला")} (${next.photos!.length}/${MAX_PHOTOS}).` };
  const then = ({ session: after, replies }: Result): Result => ({ session: after, replies: [added, ...replies] });

  if (next.stage === "describe") {
    const caption = input.text?.trim();
    if (caption) return then(await step(next, { type: "text", text: caption }, services));
    return then(say(next, next.text ? next.prompt : t("Now tell me what happened.", "अब बताइए क्या हुआ।", "आता काय झाले ते सांगा.")));
  }
  if (next.issues && (next.stage === "confirm" || next.stage === "photo")) return then(await match(next, services));
  if (next.stage === "confirm") return then(await review(next, services));
  if (next.stage === "place") return then(askPlace(next, sharedPlace(next.issues!)!));
  return then(await review(next, services));
}

/** Splits the draft when it holds several problems, as the portal does. */
async function split(session: Session, parts: Part[], services: Services): Promise<Result | null> {
  if (parts.length < 2) return null;
  const known = new Set((await services.categories()).map((c) => c.id));
  if (parts.some((part) => part.body.trim().length < 5 || !known.has(part.category))) return null;
  // The keyword split cuts at "and", which can leave a comma behind.
  const issues = parts.map((part) => ({ ...part, body: part.body.replace(/[,\s]+$/u, "") }));
  const next = { ...session, issues };
  const place = session.private ? undefined : sharedPlace(issues);
  return place ? askPlace(next, place) : match(next, services);
}

/** The draft is complete: show it, or first ask for a problem type the model could not tell. */
async function review(session: Session, services: Services): Promise<Result> {
  const t = translator(session.lang);
  if (session.text.trim().length < 5) {
    return say({ ...session, stage: "describe" },
      t("Please tell us a little more about the problem.", "समस्या के बारे में थोड़ा और बताएं।", "समस्येबद्दल थोडे अधिक सांगा."));
  }
  const categories = await services.categories();
  const known = categories.find((c) => c.id === session.category);
  if (known) return summary(session, known.name, services);
  const list = categories.map((c, i) => `${i + 1}. ${catalogLabel(t, c.id, c.name)}`).join("\n");
  const ask = t("Which type of problem is this? Reply with its number.", "यह किस प्रकार की समस्या है? नंबर भेजें।", "ही कोणत्या प्रकारची समस्या आहे? क्रमांक पाठवा.");
  return say({ ...session, stage: "category", options: [] }, `${ask}\n\n${list}`);
}

/** One answer from the citizen while the draft is being written. */
async function describe(session: Session, value: string, services: Services, via: "text" | "voice" = "text"): Promise<Result> {
  const t = translator(session.lang);
  const lang = session.lang!;
  const step = reportFields(session.text, "", session.category, session.skipped).next;
  const skip = !!session.text && value === t("Skip", "छोड़ें", "वगळा");
  const finish = !!session.text && isFinish(value);
  if (skip || finish) {
    const skipped = [...session.skipped, finish || session.answered ? "done" : step];
    const next = { ...session, skipped };
    return finish || session.answered ? review(next, services) : ask(next, services);
  }
  const label = session.answered || splitIssues(session.text + "\n" + value).length ? "" : reportLabels(t)[step];
  const { next, updated } = appendAnswer(session.text, value, label);
  if (next.length > LIMIT) return say(session, t("Shorten your message", "संदेश छोटा करें", "संदेश लहान करा"));
  const turns: Exchange[] = [...session.turns,
    { speaker: "assistant", body: session.prompt || reportQuestions(t).start, at: stamp(), via: "prompt" },
    { speaker: "citizen", body: value, at: stamp(), via }];
  const written: Session = { ...session, lang, text: updated, turns: turns.slice(-60), key: session.key ?? randomUUID() };
  return ask(written, services);
}

/** Decides what to say about the draft as it now stands. */
async function ask(session: Session, services: Services): Promise<Result> {
  const t = translator(session.lang);
  const guessed = suggestCategory(session.text);
  const answer = session.private || reportFields(session.text, "", guessed).restricted
    ? null
    : await services.draft(session.text, session.lang!, session.prompt.slice(0, 400));
  const category = answer?.issues[0]?.category ?? guessed ?? session.category;
  const step = reportFields(session.text, "", category, session.skipped).next;
  const next: Session = { ...session, stage: "describe", category, answered: !!answer };
  // The model's split wins; the keyword split covers for it, as on the portal.
  const parts = answer ? answer.issues.map(({ body, category }) => ({ body, category })) : splitIssues(session.text);
  const several = await split(next, parts, services);
  if (several) return several;
  if (session.skipped.includes("done") || (answer ? answer.ready : step === "extra")) return review(next, services);

  const prompt = answer?.reply ?? reportQuestions(t)[step];
  // Meta rejects two buttons with the same title, which shortening could produce.
  const options = (answer ? answer.suggestions : reportOptions(step, t))
    .filter((o, i, all) => o.trim() && all.findIndex((other) => short(other) === short(o)) === i);
  const chips = options.map((o, i) => ({ id: `opt:${i}`, title: short(o) }));
  const finishButton = { id: "done", title: t("Finish draft", "मसौदा पूरा करें", "मसुदा पूर्ण करा") };
  const skipButton = !answer && reportLabels(t)[step] ? [{ id: "skip", title: t("Skip", "छोड़ें", "वगळा") }] : [];
  // Three buttons at most. The model decides when a draft is ready, so its
  // answers always leave one for finishing early.
  const buttons = !chips.length ? [...skipButton, finishButton] : answer ? [...chips.slice(0, 2), finishButton] : chips.slice(0, 3);
  return say({ ...next, prompt, options }, { text: prompt, buttons });
}

async function profileStep(session: Session, value: string, services: Services): Promise<Result> {
  const t = translator(session.lang);
  const questions = {
    name: t("Your full name (first name and surname)?", "आपका पूरा नाम (नाम और उपनाम)?", "तुमचे पूर्ण नाव (नाव आणि आडनाव)?"),
    village: t("Which village or area do you live in?", "आप किस गाँव या इलाके में रहते हैं?", "तुम्ही कोणत्या गावात किंवा भागात राहता?"),
    address: t("Your address (house, street or landmark)?", "आपका पता (घर, गली या पहचान)?", "तुमचा पत्ता (घर, गल्ली किंवा खूण)?"),
  };
  const talukas = `${t("Which taluka? Reply with its number.", "कौन सा तालुका? नंबर भेजें।", "कोणता तालुका? क्रमांक पाठवा.")}\n\n${
    NANDED_TALUKAS.map((name, i) => `${i + 1}. ${name}`).join("\n")}`;

  if (session.stage === "name") {
    const [name, ...rest] = value.split(/\s+/);
    const surname = rest.join(" ").slice(0, 60);
    if (GREETING.test(value) || !name || !surname) return say(session, questions.name);
    return say({ ...session, stage: "village", profile: { name: name.slice(0, 60), surname } }, questions.village);
  }
  if (session.stage === "village") {
    if (GREETING.test(value) || value.length < 2) return say(session, questions.village);
    const locality = suggestPlace(value)?.locality ?? normalizeLocality(value)!.slice(0, 80);
    const taluka = inferTalukaFromLocality(locality);
    const profile = { ...session.profile, locality, ...(taluka ? { taluka } : {}) };
    return taluka
      ? say({ ...session, stage: "address", profile }, questions.address)
      : say({ ...session, stage: "taluka", profile }, talukas);
  }
  if (session.stage === "taluka") {
    const taluka = NANDED_TALUKAS[Number(westernDigits(value)) - 1] ??
      NANDED_TALUKAS.find((name) => name.toLowerCase() === value.toLowerCase());
    return taluka
      ? say({ ...session, stage: "address", profile: { ...session.profile, taluka } }, questions.address)
      : say(session, talukas);
  }
  if (value.length < 4) return say(session, questions.address);
  const profile = { ...session.profile, address: value.slice(0, 300) } as Profile;
  await services.saveProfile(profile);
  return startPrompt({ ...session, profile: {} });
}

async function afterLanguage(session: Session, services: Services): Promise<Result> {
  if (await services.hasProfile()) return startPrompt(session);
  const t = translator(session.lang);
  const intro = t(
    "Before your first report we need a few details, only once.",
    "पहली शिकायत से पहले कुछ जानकारी चाहिए, सिर्फ़ एक बार।",
    "पहिल्या तक्रारीपूर्वी थोडी माहिती हवी, फक्त एकदाच.",
  );
  const name = t("Your full name (first name and surname)?", "आपका पूरा नाम (नाम और उपनाम)?", "तुमचे पूर्ण नाव (नाव आणि आडनाव)?");
  return say({ ...clearDraft(session), photos: session.photos, stage: "name", profile: {} }, `${intro}\n\n${name}`);
}

export async function step(session: Session, input: Input, services: Services): Promise<Result> {
  const value = (input.text ?? "").trim();
  const button = input.button ?? "";

  const typed = session.stage === "language" && Object.hasOwn(LANGUAGES, value.toLowerCase());
  if (button.startsWith("lang:") || typed) {
    const lang = button ? (button.slice(5) as Lang) : LANGUAGES[value.toLowerCase()];
    return afterLanguage({ ...session, lang }, services);
  }
  // Each typed hello asks for the language again, unless a report is half written. A
  // greeting spoken on a call or in a voice note keeps the language already in use.
  const hello = !button && !input.photo && !input.voice && !session.text && !session.issues &&
    !SIGN_UP.includes(session.stage) && GREETING.test(value);
  // A button under an earlier message still works while the menu is showing.
  const waiting = session.stage === "language" && !(button && session.lang);
  if (hello || waiting || /^(language|भाषा)$/iu.test(value)) {
    // A photo sent before a language is picked is not lost.
    const early = input.photo && (session.photos?.length ?? 0) < MAX_PHOTOS
      ? { photos: [...(session.photos ?? []), { media: input.photo, message: input.message ?? "" }] }
      : {};
    return say({ ...session, ...early, stage: "language" }, languageMenu);
  }
  if (session.stage === "language") session = { ...session, stage: "describe" };
  const t = translator(session.lang);

  if (input.audio) return listen(session, input.audio, services);
  const aside = await trackingStep(session, input, services);
  if ("done" in aside) return aside.done;
  session = aside.session;
  if (input.photo) return addPhoto(session, input, services);
  if (!button && !value) {
    return say(session, t(
      "I can read text, voice notes and photos. Videos are not supported yet.",
      "मैं लिखे संदेश, वॉइस नोट और फ़ोटो समझता हूँ। वीडियो अभी नहीं। कृपया लिखें या बोलें।",
      "मला लिहिलेले संदेश, व्हॉइस नोट आणि फोटो समजतात. व्हिडिओ अजून नाही. कृपया लिहा किंवा बोला.",
    ));
  }
  const cancels = button === "cancel" || isCancel(value);
  if (cancels) {
    const cancelled = t("Draft cancelled.", "मसौदा रद्द किया।", "मसुदा रद्द केला.");
    // During sign-up this asks for the name again rather than skipping it.
    const filed = session.issues?.flatMap((part) => part.report ?? []) ?? [];
    const kept = filed.length
      ? `\n${t("Already registered", "पहले ही दर्ज", "आधीच नोंदवलेली")}: ${filed.join(", ")}`
      : "";
    const next = await afterLanguage({ ...session, photos: undefined }, services);
    return say(next.session, cancelled + kept, ...next.replies);
  }
  if (SIGN_UP.includes(session.stage)) return profileStep(session, value, services);

  if (session.stage === "place") {
    const yes = button === "same:yes" || /^(yes|y|हो|होय|हाँ|हां)$/iu.test(value);
    const no = button === "same:no" || /^(no|n|नाही|नहीं)$/iu.test(value);
    const place = sharedPlace(session.issues!)!;
    if (!yes && !no) return askPlace(session, place);
    const issues = session.issues!.map((part, i) =>
      yes && i && !reportFields(part.body).location ? { ...part, body: `${part.body}\nLocation: ${place}` } : part);
    return match({ ...session, issues }, services);
  }

  if (session.stage === "photo") {
    const open = session.issues!.flatMap((part, i) => (part.report ? [] : [i]));
    const chosen = button.startsWith("part:") ? Number(button.slice(5)) : open[Number(westernDigits(value)) - 1];
    const at = session.photos!.findIndex((photo) => photo.part === undefined);
    const photos = chosen !== undefined && open.includes(chosen)
      ? session.photos!.map((photo, i) => (i === at ? { ...photo, part: chosen } : photo))
      : session.photos;
    return match({ ...session, photos }, services);
  }

  if (session.stage === "confirm") {
    if (button === "unphoto" || /^(remove photo|फोटो काढा|फ़ोटो हटाएँ)$/iu.test(value)) {
      const kept = { ...session, photos: session.photos?.filter((photo) => photo.check?.state !== "mismatch") };
      return session.issues ? summaryAll(kept, services) : review(kept, services);
    }
    if (button === "merge" && session.issues && !session.issues.some((part) => part.report)) {
      return review({ ...session, category: session.issues[0]!.category, issues: undefined }, services);
    }
    if (button === "edit" || (/^(edit|बदला|बदलें)$/iu.test(value) && !session.issues?.some((part) => part.report))) {
      const next = startPrompt(session);
      return say(next.session, t("Type your description again.", "विवरण दोबारा लिखें।", "वर्णन पुन्हा लिहा."));
    }
    if (button === "send") return session.issues ? sendAll(session, services) : send(session, services);
    if (button.startsWith("addto:") && !session.issues && services.addToOwn) return addToOpen(session, button.slice(6), services);
    if (session.issues) return summaryAll(session, services);
    const categories = await services.categories();
    return summary(session, categories.find((c) => c.id === session.category)?.name ?? session.category!, services);
  }
  if (session.stage === "category") {
    const categories = await services.categories();
    const picked = categories[Number(westernDigits(value)) - 1];
    return picked ? summary({ ...session, category: picked.id }, picked.name, services) : review({ ...session, category: undefined }, services);
  }
  // A greeting with nothing written is not a report.
  if (!session.text && !button && GREETING.test(value)) return startPrompt(session);
  if (button === "skip") return describe(session, t("Skip", "छोड़ें", "वगळा"), services);
  if (button === "done") return describe(session, t("Done", "बस", "एवढेच"), services);
  if (button.startsWith("opt:")) {
    const chosen = session.options[Number(button.slice(4))];
    return chosen ? describe(session, chosen, services) : say(session, session.prompt);
  }
  // A button from an earlier message no longer applies.
  if (button) return say(session, session.prompt || reportQuestions(t).start);
  return describe(session, value, services, input.voice ? "voice" : "text");
}

/** Transcribes a voice note, reads it back, then treats it as a typed message. */
async function listen(session: Session, media: string, services: Services): Promise<Result> {
  const t = translator(session.lang);
  // Names, addresses and list numbers are easy to mishear and hard to correct.
  if (!["describe", "note", "add"].includes(session.stage)) {
    const notice = t(
      "Please type or tap this answer. Voice notes work when you describe a problem.",
      "यह जवाब लिखें या बटन दबाएँ। वॉइस नोट समस्या बताते समय काम करता है।",
      "हे उत्तर लिहा किंवा बटण दाबा. व्हॉइस नोट समस्या सांगताना चालते.",
    );
    // During sign-up, repeat the question being answered.
    const signingUp = SIGN_UP.includes(session.stage);
    const again = signingUp ? (await profileStep(session, "", services)).replies : [];
    return say(session, notice, ...again);
  }
  const heard = await services.transcribe(media, session.lang!);
  const text = heard?.text.trim();
  if (!text) {
    return say(session, t(
      "I could not hear that. Send a voice note under 30 seconds, or type it.",
      "सुनाई नहीं दिया। 30 सेकंड से छोटा वॉइस नोट भेजें या लिखें।",
      "ऐकू आले नाही. 30 सेकंदांपेक्षा लहान व्हॉइस नोट पाठवा किंवा लिहा.",
    ));
  }
  // Protected dictation is never added to a report that is already filed.
  if (session.stage === "add" && heard!.protected) {
    return say(session, t(
      "That sounds private, so it was not added. Please send it as a new report.",
      "यह निजी लगता है, इसलिए नहीं जोड़ा गया। इसे नई शिकायत के रूप में भेजें।",
      "हे खाजगी वाटते, म्हणून जोडले नाही. कृपया नवीन तक्रार म्हणून पाठवा.",
    ));
  }
  const hidden = heard!.protected || reportFields(text).restricted;
  const echo = hidden
    ? t("Voice note received. I will not repeat private details.", "वॉइस नोट मिला। निजी बातें दोहराई नहीं जाएँगी।", "व्हॉइस नोट मिळाली. खाजगी तपशील पुन्हा दाखवणार नाही.")
    : `🎙️ ${t("I heard", "मैंने सुना", "मी ऐकले")}: “${text}”`;
  // A spoken "cancel" or "done" arrives with a full stop.
  const command = text.replace(/[.।!?]+$/u, "");
  const result = await step(
    { ...session, private: session.private || heard!.protected },
    { type: "text", text: command.split(/\s+/).length > 2 ? text : command, voice: true },
    services,
  );
  return { session: result.session, replies: [{ text: echo }, ...result.replies] };
}

const filing = (session: Session, key: string, body: string, category: string, part?: number): Filing => {
  const place = suggestPlace(body);
  const own = session.photos?.filter((photo) => part === undefined || photo.part === part) ?? [];
  const checkedFor = checkKey(body, category);
  return {
    ...(own.length ? {
      photos: own.map((photo) => photo.media),
      photoChecks: own.map((photo) => (photo.checkedFor === checkedFor ? photo.check ?? null : null)),
    } : {}),
    key,
    text: body,
    language: `${session.lang}-IN`,
    category,
    taluka: place?.taluka ?? null,
    locality: place?.locality ?? null,
    // Private dictation is filed as sensitive and leaves no chat turns, as on the portal.
    turns: session.private ? [] : relevantTurns(session.turns, body),
    ...(session.private ? { protectedDictation: true } : {}),
  };
};

function registered(session: Session, reports: string[], droppedPhotos = false, alerts: string[] = []): Result {
  const t = translator(session.lang);
  const ids = reports.join(", ");
  const check = t("Type status to see progress.", "प्रगति देखने के लिए status भेजें।", "प्रगती पाहण्यासाठी status पाठवा.");
  const dropped = droppedPhotos
    ? `\n\n${t("Photos are not kept for private reports.", "निजी शिकायतों के साथ फ़ोटो नहीं रखे जाते।", "खाजगी तक्रारींसोबत फोटो ठेवले जात नाहीत.")}`
    : "";
  const text = t(
    `Registered.\nReceipt ID: ${ids}\n\nAn officer will review it. To report another problem, just type it.`,
    `दर्ज हो गया।\nरसीद आईडी: ${ids}\n\nअधिकारी इसकी जाँच करेंगे। दूसरी समस्या के लिए बस लिखें।`,
    `नोंद झाली.\nपावती क्रमांक: ${ids}\n\nअधिकारी तपासणी करतील. दुसरी समस्या असल्यास फक्त लिहा.`,
  ) + ` ${check}` + dropped;
  if (!alerts.length) return say(clearDraft(session), text);
  return say(clearDraft(session), {
    text: `${text}\n\n${t("Send you updates on this chat?", "क्या इस चैट पर सूचनाएँ भेजूँ?", "या चॅटवर सूचना पाठवू का?")}`,
    buttons: [
      { id: "alerts:on:" + alerts.join(","), title: t("Yes", "हाँ", "हो") },
      { id: "alerts:off:" + alerts.join(","), title: t("No", "नहीं", "नाही") },
    ],
  });
}

function notSent(session: Session, reports: string[]): Result {
  const t = translator(session.lang);
  const done = reports.length ? `${t("Registered", "दर्ज", "नोंदवलेली")}: ${reports.join(", ")}\n` : "";
  return say(session, {
    text: done + t("Could not send your report. Tap Confirm to try again.", "शिकायत नहीं भेजी जा सकी। फिर पुष्टि करें।", "तक्रार पाठवता आली नाही. पुन्हा पुष्टी करा."),
    buttons: [confirmButton(t), cancelButton(t)],
  });
}

async function send(session: Session, services: Services): Promise<Result> {
  try {
    const { report, droppedPhotos, alerts } = await services.file(filing(session, session.key!, session.text, session.category!));
    const filed = remember(session, [{ report, key: session.key!, category: session.category! }]);
    return registered(filed, [report], droppedPhotos, alerts ? [report] : []);
  } catch {
    return notSent(session, []);
  }
}

/** Files each part in turn; a retry sends only what is still missing. */
async function sendAll(session: Session, services: Services): Promise<Result> {
  let issues = session.issues!;
  const reports = () => issues.flatMap((part) => part.report ?? []);
  let dropped = false;
  const filed: FiledRef[] = [];
  const alerts: string[] = [];
  for (const [i, part] of issues.entries()) {
    if (part.report) continue;
    try {
      const result = await services.file(filing(session, `${session.key}:${i}`, part.body, part.category, i));
      const { report } = result;
      if (result.alerts) alerts.push(report);
      dropped ||= !!result.droppedPhotos;
      issues = issues.map((other, j) => (j === i ? { ...other, report } : other));
      filed.push({ report, key: `${session.key}:${i}`, category: part.category });
    } catch {
      return notSent(remember({ ...session, issues }, filed), reports());
    }
  }
  return registered(remember(session, filed), reports(), dropped, alerts);
}
