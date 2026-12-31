/**
 * A phone call over the same report chat as WhatsApp. It turns what the caller
 * said into the chat's answers and buttons, and turns the chat's state back into
 * short spoken sentences. No audio here: the transport hears and speaks.
 */
import { reportFields } from "../engines/report-chat";
import { reportQuestions, type Translate } from "../engines/report-prompts";
import { suggestCategory } from "../engines/suggest-category";
import { catalogLabel } from "../i18n/catalog";
import { newSession, step, type Input, type Lang, type Reply, type Services, type Session } from "./conversation";
import { isStatusCommand } from "./status";

export interface Line {
  text: string;
  lang: Lang;
}
export interface Heard {
  text: string;
  /** The speech service's privacy screen asked to protect these words. */
  protected: boolean;
}
export interface CallState {
  session: Session;
  /** The question now being asked, repeated when an answer is not heard. */
  asked: Line[];
  /** A sign-up answer waiting for a yes or no. */
  unconfirmed?: string;
  /** Silences in a row. */
  misses: number;
  /** Failed attempts to learn the problem type. */
  typeTries: number;
}
export interface CallResult {
  state: CallState;
  say: Line[];
  /** Hang up after speaking. */
  end: boolean;
}

const THINKING_MS = 5_000;
const MAX_MISSES = 3;
const MAX_TYPE_TRIES = 2;

const translator = (lang: Lang = "en"): Translate => (en, hi, mr) => (lang === "mr" ? mr : lang === "hi" ? hi : en);

const MENU: Line[] = [
  { lang: "mr", text: "नमस्कार, निवारण सहाय्यक. मराठीसाठी, मराठी म्हणा." },
  { lang: "hi", text: "हिंदी के लिए, हिंदी कहिए." },
  { lang: "en", text: "For English, say English." },
];
const LANGUAGE_NAMES: [Lang, RegExp][] = [
  ["mr", /मराठी|marathi/i],
  ["hi", /हिंदी|हिन्दी|hindi/i],
  ["en", /english|इंग्रजी|इंग्लिश|अंग्रेज़ी|अंग्रेजी/i],
];

// Strict on purpose: a report is filed only on an answer that is nothing but yes.
const YES = new Set("हो होय हां हाँ हा yes yeah yep ok okay correct right sure send confirm बरोबर सही ठीक चालेल पाठवा पाठवून नोंदवा भेज भेजो भेजें भेजिए".split(" "));
const NO = new Set("no nope not नाही नको नहीं wrong change बदला बदलें चूक गलत".split(" "));
const FILLER = new Set("please it now that that's is the report again जी आहे है करा करो करें कर दो दीजिए दें दर्ज द्या".split(" "));
const FINISHED = /^(done|that's all|thats all|nothing else|बस|बस झालं|बस एवढेच|एवढेच|एवढंच|एवढच|इतकेच|इतकंच|झालं|हो गया|इतना ही|बस इतना ही)$/i;
/** Asking for it to be sent also means the description is over. */
const SEND = new Set("send पाठवा पाठवून नोंदवा भेज भेजो भेजें भेजिए".split(" "));
const CANCEL = /^(cancel|cancel it|रद्द|रद्द करा|रद्द करें|रद्द करो)$/i;
const GOODBYE = /^(no|bye|goodbye|no thanks|no thank you|thank you|thanks|नाही|नको|बस|धन्यवाद|नहीं|नहीं धन्यवाद|नाही धन्यवाद)$/i;

const TALUKA_NAMES: Record<string, string> = {
  नांदेड: "Nanded", नांदेड़: "Nanded", अर्धापूर: "Ardhapur", अर्धापुर: "Ardhapur", मुदखेड: "Mudkhed",
  भोकर: "Bhokar", बिलोली: "Biloli", देगलूर: "Degloor", कंधार: "Kandhar", लोहा: "Loha", नायगाव: "Naigaon",
  नायगांव: "Naigaon", हदगाव: "Hadgaon", हदगांव: "Hadgaon", किनवट: "Kinwat", माहूर: "Mahur",
  धर्माबाद: "Dharmabad", उमरी: "Umri", हिमायतनगर: "Himayatnagar", मुखेड: "Mukhed",
};
/** The few problem types a caller can name in one word. */
const SPOKEN_TYPES: [string, RegExp][] = [
  ["C008", /drain|gutter|गटार|नाली/i],
  ["C007", /garbage|waste|कचरा|कूड़ा/i],
  ["C009", /light|दिवा|दिवे|बत्ती|लाइट|लाईट/i],
  ["C004", /water|पाणी|पाण्या|पानी/i],
  ["C001", /road|रस्ता|रस्त्या|सड़क/i],
];

/** A type is guessed only when the words point at just one. */
const spokenType = (text: string) => {
  const found = SPOKEN_TYPES.filter(([, pattern]) => pattern.test(text));
  return found.length === 1 ? found[0]![0] : undefined;
};

const words = (text: string) => text.toLowerCase().replace(/[.,!?।"“”]+/g, " ").split(/\s+/).filter(Boolean);
const bare = (text: string) => words(text).join(" ");
const only = (core: Set<string>, text: string) => {
  const said = words(text);
  return said.some((w) => core.has(w)) && said.every((w) => core.has(w) || FILLER.has(w));
};
const isYes = (text: string) => only(YES, text);
const isNo = (text: string) => only(NO, text);
const isSend = (text: string) => isYes(text) && words(text).some((w) => SEND.has(w));

export function startCall(): CallResult {
  return { state: { session: newSession(), asked: MENU, misses: 0, typeTries: 0 }, say: MENU, end: false };
}

const line = (session: Session, text: string): Line => ({ text, lang: session.lang ?? "en" });

const respond = (state: CallState, say: Line[], patch: Partial<CallState> = {}, end = false): CallResult =>
  ({ state: { ...state, ...patch, asked: patch.asked ?? state.asked }, say, end });

const ask = (state: CallState, say: Line[], patch: Partial<CallState> = {}): CallResult =>
  respond(state, say, { misses: 0, ...patch, asked: say });

function signUpQuestion(session: Session): string {
  const t = translator(session.lang);
  if (session.stage === "name") {
    return t("Please say your first name and surname.", "अपना नाम और उपनाम बताइए।", "तुमचे नाव आणि आडनाव सांगा.");
  }
  if (session.stage === "village") {
    return t("Which village or area do you live in?", "आप किस गाँव या इलाके में रहते हैं?", "तुम्ही कोणत्या गावात किंवा भागात राहता?");
  }
  if (session.stage === "taluka") {
    return t("Which taluka is that? Please say its name.", "वह कौन सा तालुका है? नाम बताइए।", "तो कोणता तालुका आहे? नाव सांगा.");
  }
  return t("Say your address: house, street or a landmark.", "अपना पता बताइए: घर, गली या पहचान।", "तुमचा पत्ता सांगा: घर, गल्ली किंवा खूण.");
}

const SIGN_UP = new Set<Session["stage"]>(["name", "village", "taluka", "address"]);

const startQuestion = (t: Translate) =>
  t(
    "What happened, and where? Tell me in your own words. When you have told everything, say that's all.",
    "क्या हुआ, और कहाँ? अपने शब्दों में बताइए। पूरा बताने पर, बस इतना ही कहें।",
    "काय झाले, आणि कुठे? तुमच्या शब्दांत सांगा. सर्व सांगून झाल्यावर, एवढेच म्हणा.",
  );
const typeQuestion = (t: Translate) => t(
  "What is it about: road, water, garbage, drain or street light?",
  "यह किस बारे में है: सड़क, पानी, कचरा, नाली या स्ट्रीट लाइट?",
  "हे कशाबद्दल आहे: रस्ता, पाणी, कचरा, गटार की पथदिवा?",
);
const sendQuestion = (t: Translate) => t(
  "Shall I send it? Say yes to send, or no to tell it again.",
  "भेज दूँ? भेजने के लिए हाँ कहें, दोबारा बताने के लिए नहीं।",
  "पाठवू का? पाठवण्यासाठी हो म्हणा, पुन्हा सांगण्यासाठी नाही म्हणा.",
);

const PHOTO = /photo|picture|फोटो|फ़ोटो/i;

/** The model writes for a chat; a caller only needs its question, and has no camera. */
function spokenReply(reply: string): string {
  const sentences = reply.split(/(?<=[.!?।？])\s+/u).filter((sentence) => !PHOTO.test(sentence));
  const questions = sentences.filter((sentence) => /[?？]\s*$/u.test(sentence));
  return (questions.length ? questions : sentences).join(" ").trim();
}

/** Lines of a draft as one spoken paragraph. */
const sentencesOf = (body: string) =>
  body.split("\n").map((part) => part.replace(/[.।\s]+$/u, "")).filter(Boolean).join(". ") + ".";

/** The report, or each of the reports, read back before anything is sent. */
async function readBack(session: Session, services: Services): Promise<string> {
  const t = translator(session.lang);
  const categories = await services.categories();
  const parts = session.issues?.filter((part) => !part.report) ?? [{ body: session.text, category: session.category! }];
  const read = parts.map(({ body, category }, i) => {
    const name = catalogLabel(t, category, categories.find((c) => c.id === category)?.name ?? category);
    const hidden = session.private || reportFields(body, "", category).restricted;
    const words = hidden
      ? t("Your description is private, so I will not repeat it.", "आपका विवरण निजी है, इसलिए दोहराऊँगा नहीं।", "तुमचे वर्णन खाजगी आहे, म्हणून मी ते पुन्हा सांगणार नाही.")
      : sentencesOf(body);
    const number = parts.length > 1 ? `${t("Report", "शिकायत", "तक्रार")} ${i + 1}. ` : "";
    return `${number}${name}. ${words}`;
  });
  return [t("Here is your report.", "आपकी शिकायत यह है।", "तुमची तक्रार अशी आहे."), ...read, sendQuestion(t)].join(" ");
}

/** What to say about the chat as it now stands. */
async function render(
  before: Session, after: Session, replies: Reply[], input: Input, services: Services,
): Promise<Line[]> {
  const t = translator(after.lang);
  const say = (...texts: string[]) => texts.map((text) => line(after, text));

  const filed = (after.reports ?? []).filter((r) => !before.reports?.some((b) => b.report === r.report));
  if (filed.length) {
    const receipts = filed.reverse().map(({ report }) => {
      const spelled = report.replace(/[^A-Za-z0-9]/g, "").split("").join(" ");
      return t(
        `Your report is registered. The receipt number is ${spelled}. I repeat, ${spelled}.`,
        `आपकी शिकायत दर्ज हो गई। रसीद नंबर है ${spelled}. फिर से, ${spelled}.`,
        `तुमची तक्रार नोंदवली. पावती क्रमांक आहे ${spelled}. पुन्हा, ${spelled}.`,
      );
    });
    return say(...receipts, after.stage === "confirm"
      ? t("The rest could not be sent. Say yes to try again.", "बाकी नहीं भेजी जा सकी। फिर कोशिश के लिए हाँ कहें।", "उरलेली पाठवता आली नाही. पुन्हा प्रयत्नासाठी हो म्हणा.")
      : t("If you have another problem, tell me now. Otherwise say no.", "कोई और समस्या हो तो अभी बताइए। नहीं तो नहीं कहें।", "आणखी समस्या असल्यास आता सांगा. नसेल तर नाही म्हणा."));
  }

  if (after.stage === "language") return MENU;
  if (SIGN_UP.has(after.stage)) {
    const intro = before.stage === "language"
      ? [t("Before your first report I need a few details, only once.", "पहली शिकायत से पहले कुछ जानकारी चाहिए, सिर्फ़ एक बार।", "पहिल्या तक्रारीपूर्वी थोडी माहिती हवी, फक्त एकदाच.")]
      : [];
    return say(...intro, signUpQuestion(after));
  }
  if (after.stage === "confirm") {
    return before.stage === "confirm" && input.button === "send"
      ? say(t("I could not send it. Say yes to try again, or cancel.", "भेजा नहीं जा सका। फिर कोशिश के लिए हाँ, या रद्द कहें।", "पाठवता आले नाही. पुन्हा प्रयत्नासाठी हो, किंवा रद्द म्हणा."))
      : say(await readBack(after, services));
  }
  if (after.stage === "place") {
    return say(after.prompt, t("Say yes or no.", "हाँ या नहीं कहें।", "हो किंवा नाही म्हणा."));
  }
  if (after.stage === "category") return say(typeQuestion(t));

  if (!after.text) {
    if (input.button === "cancel") return say(t("Cancelled.", "रद्द किया।", "रद्द केले."), startQuestion(t));
    if (input.button === "edit") return say(t("Tell me the problem again.", "समस्या दोबारा बताइए।", "समस्या पुन्हा सांगा."));
    return say(startQuestion(t));
  }
  const question = replies.at(-1)?.text ?? after.prompt;
  const anythingElse = t("Anything else? Say that's all when you are done.", "कुछ और? पूरा होने पर, बस कहें।", "आणखी काही? झाल्यावर, एवढेच म्हणा.");
  return say(question === reportQuestions(t).extra ? anythingElse : spokenReply(question) || anythingElse);
}

/** The model is skipped when it is slow: a caller cannot be left in silence. */
function quickly(services: Services, limit: number): Services {
  return {
    ...services,
    draft: (...args) => {
      let timer: NodeJS.Timeout | undefined;
      const late = new Promise<null>((resolve) => { timer = setTimeout(resolve, limit, null); });
      return Promise.race([services.draft(...args).catch(() => null), late]).finally(() => clearTimeout(timer));
    },
  };
}

const button = (id: string): Input => ({ type: "text", button: id });

/** Sends one answer to the chat and speaks the result. */
async function advance(
  state: CallState, session: Session, input: Input, services: Services, patch: Partial<CallState> = {},
): Promise<CallResult> {
  let result = await step(session, input, services);
  // The model may be slow or unsure; the caller's own words often settle the type.
  const guess = result.session.stage === "category" ? spokenType(result.session.text) : undefined;
  if (guess && (await services.categories()).some((c) => c.id === guess)) {
    result = await step({ ...result.session, stage: "describe", category: guess }, button("done"), services);
  }
  const say = await render(session, result.session, result.replies, input, services);
  return ask(state, say, { session: result.session, unconfirmed: undefined, ...patch });
}

/** Names, villages and addresses are read back, since a phone line mishears them. */
function signUp(state: CallState, text: string, services: Services): Promise<CallResult> | CallResult {
  const { session, unconfirmed } = state;
  const t = translator(session.lang);
  const again = () => ask(state, [line(session, signUpQuestion(session))], { unconfirmed: undefined });

  if (CANCEL.test(bare(text))) return advance(state, session, button("cancel"), services);
  if (unconfirmed && isYes(text)) return advance(state, session, { type: "text", text: unconfirmed }, services);
  if (unconfirmed && NO.has(words(text)[0] ?? "")) return again();

  if (session.stage === "taluka") {
    const name = TALUKA_NAMES[bare(text).replace(/ (तालुका|तालुक्यात|taluka)$/u, "")] ?? bare(text).replace(/ taluka$/, "");
    return advance(state, session, { type: "text", text: name }, services);
  }
  const value = text
    .replace(/^\s*(माझं नाव|माझे नाव|मेरा नाम|my name is)\s+/iu, "")
    .replace(/\s+(आहे|है)\s*(?=[.।!]*\s*$)/u, "")
    .replace(/[.।!?\s]+$/u, "")
    .trim();
  if (value.length < 2 || (session.stage === "name" && words(value).length < 2)) return again();

  const check = t(`I heard: ${value}. Is that right? Say yes or no.`, `मैंने सुना: ${value}. सही है? हाँ या नहीं कहें।`, `मी ऐकले: ${value}. बरोबर आहे का? हो किंवा नाही म्हणा.`);
  return ask(state, [line(session, check)], { unconfirmed: value });
}

async function problemType(state: CallState, heard: Heard, services: Services): Promise<CallResult> {
  const { session } = state;
  const t = translator(session.lang);
  const categories = await services.categories();
  let found = suggestCategory(heard.text) ?? spokenType(heard.text);
  if (!found && !session.private) {
    found = (await services.draft(`${session.text}\n${heard.text}`, session.lang!, ""))?.issues[0]?.category;
  }
  if (found && categories.some((c) => c.id === found)) {
    return advance(state, { ...session, stage: "describe", category: found }, button("done"), services, { typeTries: 0 });
  }
  const typeTries = state.typeTries + 1;
  if (typeTries < MAX_TYPE_TRIES) return ask(state, [line(session, typeQuestion(t))], { typeTries });
  const sorry = t(
    "I could not work out the type of problem. Please send it on WhatsApp or the website. Goodbye.",
    "समस्या का प्रकार समझ नहीं आया। कृपया WhatsApp या वेबसाइट पर भेजें। नमस्ते।",
    "समस्येचा प्रकार समजला नाही. कृपया WhatsApp किंवा वेबसाइटवर पाठवा. नमस्कार.",
  );
  return respond(state, [line(session, sorry)], { typeTries }, true);
}

export async function callTurn(
  state: CallState, heard: Heard | null, services: Services, options: { thinkingMs?: number } = {},
): Promise<CallResult> {
  const service = quickly(services, options.thinkingMs ?? THINKING_MS);
  const { session } = state;
  const t = translator(session.lang);
  const text = heard?.text.trim() ?? "";
  const command = bare(text);

  if (!command) {
    const misses = state.misses + 1;
    if (misses >= MAX_MISSES) {
      return respond(state, [line(session, t("I cannot hear you. Please call again. Goodbye.", "आवाज़ नहीं आ रही। फिर कॉल करें। नमस्ते।", "आवाज येत नाही. पुन्हा कॉल करा. नमस्कार."))], { misses }, true);
    }
    const sorry = session.lang
      ? [line(session, t("Sorry, I did not hear you.", "माफ़ कीजिए, सुनाई नहीं दिया।", "माफ करा, ऐकू आले नाही."))]
      : [];
    return respond(state, [...sorry, ...state.asked], { misses });
  }

  if (session.stage === "language") {
    const named = LANGUAGE_NAMES.filter(([, pattern]) => pattern.test(text));
    return named.length === 1
      ? advance(state, session, button(`lang:${named[0]![0]}`), service)
      : ask(state, MENU);
  }
  if (SIGN_UP.has(session.stage)) return signUp(state, text, service);

  if (isStatusCommand(command)) {
    const note = t("To check a report, send status on our WhatsApp.", "शिकायत देखने के लिए हमारे WhatsApp पर status भेजें।", "तक्रार पाहण्यासाठी आमच्या WhatsApp वर status पाठवा.");
    return respond(state, [line(session, note), ...state.asked], { misses: 0 });
  }
  if (session.reports?.length && session.stage === "describe" && !session.text && GOODBYE.test(command)) {
    return respond(state, [line(session, t("Thank you. Goodbye.", "धन्यवाद। नमस्ते।", "धन्यवाद. नमस्कार."))], { misses: 0 }, true);
  }
  if (CANCEL.test(command)) return advance(state, session, button("cancel"), service, { typeTries: 0 });

  if (session.stage === "confirm") {
    if (isYes(text)) return advance(state, session, button("send"), service);
    if (/^(one report|keep as one|एकच|एकच तक्रार|एक ही|एक ही शिकायत)$/i.test(command) && session.issues) {
      return advance(state, session, button("merge"), service);
    }
    if (isNo(text)) return advance(state, session, button("edit"), service);
    return respond(state, [line(session, sendQuestion(t))], { misses: 0 });
  }
  if (session.stage === "place") {
    if (isYes(text)) return advance(state, session, button("same:yes"), service);
    if (isNo(text)) return advance(state, session, button("same:no"), service);
    return respond(state, state.asked, { misses: 0 });
  }

  // Dictation the speech service protects is never repeated or sent to the model.
  const current: Session = heard!.protected ? { ...session, private: true } : session;
  if (current.stage === "category") return problemType({ ...state, session: current }, heard!, service);
  if (current.text && (FINISHED.test(command) || isSend(text))) return advance(state, current, button("done"), service);
  return advance(state, current, { type: "text", text: words(text).length > 2 ? text : command, voice: true }, service);
}
