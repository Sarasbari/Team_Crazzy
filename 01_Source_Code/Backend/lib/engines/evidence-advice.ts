/** What is wrong with a job's repair photos, and what the worker should photograph. Pure rules. */
import { completionBlockers, type CheckedPhoto } from "./capture";

export type Language = "en" | "hi" | "mr";
export type Localised = Record<Language, string>;

export interface AdviceFinding {
  code: string;
  level: string;
  meters?: number;
  /** Written by the AI for this case, when it compared the photos. */
  message?: Localised;
  retake?: Localised;
}

export interface AdviceEvidence {
  photos: readonly { kind: string; checked: boolean; findings: readonly AdviceFinding[] }[];
  ai: { findings: readonly AdviceFinding[] } | null;
}

export interface Advice {
  problems: string[];
  retake: string[];
}

interface Context {
  job: string;
  photo: Localised;
  away: Localised;
}

interface Rule {
  problem: (context: Context) => Localised;
  retake?: (context: Context) => Localised;
}

const BEFORE: Localised = { en: "before", hi: "पहले की", mr: "पूर्वीच्या" };
const AFTER: Localised = { en: "after", hi: "बाद की", mr: "नंतरच्या" };

const say = (en: string, hi: string, mr: string): Localised => ({ en, hi, mr });

const fresh = ({ job }: Context) =>
  say(
    `Take a new after photo of the finished work for “${job}” with the app camera.`,
    `“${job}” के पूरे हुए काम की नई बाद की फ़ोटो ऐप के कैमरे से लें।`,
    `“${job}” च्या पूर्ण झालेल्या कामाचा नवीन नंतरचा फोटो ॲपच्या कॅमेऱ्याने घ्या.`,
  );

const atSpot = ({ job }: Context) =>
  say(
    `Go to the reported spot for “${job}”, turn location on and take the after photo there.`,
    `“${job}” की बताई गई जगह पर जाएँ, लोकेशन चालू करें और वहीं बाद की फ़ोटो लें।`,
    `“${job}” च्या नोंदवलेल्या ठिकाणी जा, लोकेशन सुरू करा आणि तिथेच नंतरचा फोटो घ्या.`,
  );

const sameAngle = () =>
  say(
    "Take the after photo from where the before photo was taken, with the surroundings visible.",
    "बाद की फ़ोटो उसी जगह से लें जहाँ से पहले की ली थी, आसपास दिखे।",
    "पूर्वीचा फोटो जिथून घेतला तिथूनच, परिसर दिसेल असा नंतरचा फोटो घ्या.",
  );

/** Most serious first: this order is the order the officer reads. */
const RULES: Record<string, Rule> = {
  SAME_AS_CITIZEN_PHOTO: {
    problem: ({ photo }) =>
      say(
        `The ${photo.en} photo is the citizen's own photo of the problem.`,
        `${photo.hi} फ़ोटो नागरिक की ही भेजी हुई फ़ोटो है।`,
        `${photo.mr} फोटोच्या जागी नागरिकाचाच फोटो आहे.`,
      ),
    retake: fresh,
  },
  SAME_AS_OTHER_PHOTO: {
    problem: () =>
      say("The before and after photos are the same picture.", "पहले और बाद की फ़ोटो एक ही हैं।", "पूर्वीचा व नंतरचा फोटो एकच आहे."),
    retake: fresh,
  },
  REUSED_OTHER_CASE: {
    problem: ({ photo }) =>
      say(
        `The ${photo.en} photo was already used on another case.`,
        `${photo.hi} फ़ोटो दूसरी शिकायत में लग चुकी है।`,
        `${photo.mr} फोटोचा वापर आधीच दुसऱ्या तक्रारीत झाला आहे.`,
      ),
    retake: fresh,
  },
  SIMILAR_OTHER_CASE: {
    problem: ({ photo }) =>
      say(
        `The ${photo.en} photo is almost identical to one on another case.`,
        `${photo.hi} फ़ोटो दूसरी शिकायत की फ़ोटो जैसी है।`,
        `${photo.mr} फोटोसारखाच फोटो दुसऱ्या तक्रारीत आहे.`,
      ),
    retake: fresh,
  },
  CROPPED_COPY: {
    problem: ({ photo }) =>
      say(
        `The ${photo.en} photo looks like a cut-out of an earlier photo.`,
        `${photo.hi} फ़ोटो किसी पुरानी फ़ोटो का कटा हिस्सा लगती है।`,
        `${photo.mr} फोटोच्या जागी जुन्या फोटोचा कापलेला भाग वाटतो.`,
      ),
    retake: fresh,
  },
  LOCATION_FAR: {
    problem: ({ photo, away }) =>
      say(
        `The ${photo.en} photo was taken ${away.en} from the complaint spot.`,
        `${photo.hi} फ़ोटो शिकायत की जगह से ${away.hi} दूर ली गई।`,
        `${photo.mr} फोटोचे ठिकाण तक्रारीपासून ${away.mr} दूर आहे.`,
      ),
    retake: atSpot,
  },
  LOCATION_MISSING: {
    problem: ({ photo }) =>
      say(
        `The ${photo.en} photo has no location, so it cannot be matched to the complaint spot.`,
        `${photo.hi} फ़ोटो में स्थान नहीं है, इसलिए शिकायत की जगह से मिलान नहीं हो सकता।`,
        `${photo.mr} फोटोसोबत ठिकाण नाही, त्यामुळे तक्रारीच्या जागेशी जुळवता येत नाही.`,
      ),
    retake: atSpot,
  },
  TAKEN_BEFORE_COMPLAINT: {
    problem: ({ photo }) =>
      say(
        `The ${photo.en} photo was taken before this complaint was filed.`,
        `${photo.hi} फ़ोटो शिकायत दर्ज होने से पहले की है।`,
        `${photo.mr} फोटोची वेळ तक्रार नोंदवण्यापूर्वीची आहे.`,
      ),
    retake: fresh,
  },
  TIME_IN_FUTURE: {
    problem: ({ photo }) =>
      say(
        `The camera time on the ${photo.en} photo is in the future.`,
        `${photo.hi} फ़ोटो का कैमरा समय भविष्य का है।`,
        `${photo.mr} फोटोवरील कॅमेरा वेळ भविष्यातील आहे.`,
      ),
    retake: () =>
      say(
        "Correct the phone's date and time, then retake the after photo.",
        "फ़ोन की तारीख और समय ठीक करके बाद की फ़ोटो फिर लें।",
        "फोनची तारीख व वेळ दुरुस्त करून नंतरचा फोटो पुन्हा घ्या.",
      ),
  },
  TIME_MISSING: {
    problem: ({ photo }) =>
      say(
        `The ${photo.en} photo has no capture time.`,
        `${photo.hi} फ़ोटो में लेने का समय नहीं है।`,
        `${photo.mr} फोटोत घेतल्याची वेळ नाही.`,
      ),
    retake: fresh,
  },
  NOT_CHECKED: {
    problem: ({ photo }) =>
      say(`The ${photo.en} photo was never checked.`, `${photo.hi} फ़ोटो की जाँच नहीं हुई।`, `${photo.mr} फोटोची तपासणी झालेली नाही.`),
    retake: fresh,
  },
  UNCLEAR_IMAGE: {
    problem: ({ photo }) =>
      say(
        `The ${photo.en} photo is too plain or unclear to check.`,
        `${photo.hi} फ़ोटो जाँचने के लिए बहुत अस्पष्ट है।`,
        `${photo.mr} फोटोमधील तपशील तपासण्याइतका स्पष्ट नाही.`,
      ),
    retake: () =>
      say(
        "Retake the after photo in good light, showing the whole spot.",
        "अच्छी रोशनी में पूरी जगह दिखाते हुए बाद की फ़ोटो फिर लें।",
        "चांगल्या प्रकाशात पूर्ण जागा दिसेल असा नंतरचा फोटो पुन्हा घ्या.",
      ),
  },
  // Nothing the worker can fix.
  NO_COMPLAINT_PIN: {
    problem: () =>
      say(
        "The complaint has no map pin, so the photo location cannot be checked.",
        "शिकायत में नक्शा-पिन नहीं है, इसलिए फ़ोटो का स्थान नहीं जाँचा जा सकता।",
        "तक्रारीत नकाशा-पिन नाही, त्यामुळे फोटोचे ठिकाण तपासता येत नाही.",
      ),
  },
  AI_SCREEN_OR_EDITED: {
    problem: () =>
      say(
        "A photo looks like it may be of a screen or printout, or edited. Please check it.",
        "एक फ़ोटो स्क्रीन या छपी तस्वीर की, या बदली हुई लगती है। कृपया देखें।",
        "एक फोटो स्क्रीन किंवा छापील चित्राचा, किंवा बदललेला वाटतो. कृपया तपासा.",
      ),
    retake: ({ job }) =>
      say(
        `Photograph the actual spot for “${job}”, not a screen or a printout.`,
        `“${job}” की असली जगह की फ़ोटो लें, स्क्रीन या छपी तस्वीर की नहीं।`,
        `“${job}” च्या प्रत्यक्ष जागेचा फोटो घ्या, स्क्रीन किंवा छापील चित्राचा नको.`,
      ),
  },
  AI_WRONG_SUBJECT: {
    problem: ({ job }) =>
      say(
        `The after photo does not appear to show this job: “${job}”.`,
        `बाद की फ़ोटो में यह काम नहीं दिखता: “${job}”।`,
        `नंतरच्या फोटोत हे काम दिसत नाही: “${job}”.`,
      ),
    retake: fresh,
  },
  AI_DIFFERENT_PLACE: {
    problem: ({ job }) =>
      say(
        `The after photo appears to show a different place from this “${job}” complaint.`,
        `बाद की फ़ोटो “${job}” शिकायत से अलग जगह की लगती है।`,
        `नंतरचा फोटो “${job}” तक्रारीपेक्षा वेगळ्या जागेचा वाटतो.`,
      ),
    retake: sameAngle,
  },
  AI_NO_CHANGE: {
    problem: ({ job }) =>
      say(
        `The “${job}” problem appears unchanged in the after photo.`,
        `बाद की फ़ोटो में “${job}” की समस्या जस की तस लगती है।`,
        `नंतरच्या फोटोत “${job}” ची समस्या तशीच वाटते.`,
      ),
    retake: () =>
      say(
        "Finish the work, then photograph the same spot from the same angle.",
        "काम पूरा करें, फिर उसी जगह की उसी कोण से फ़ोटो लें।",
        "काम पूर्ण करा, मग त्याच जागेचा त्याच कोनातून फोटो घ्या.",
      ),
  },
  AI_PLACE_UNCLEAR: {
    problem: ({ job }) =>
      say(
        `It is unclear whether the photos show the same “${job}” spot.`,
        `साफ़ नहीं कि फ़ोटो “${job}” की उसी जगह की हैं।`,
        `फोटो “${job}” च्या त्याच जागेचे आहेत का हे स्पष्ट नाही.`,
      ),
    retake: sameAngle,
  },
  AI_CHANGE_UNCLEAR: {
    problem: ({ job }) =>
      say(
        `It is unclear what was done for “${job}” from the after photo.`,
        `बाद की फ़ोटो से साफ़ नहीं कि “${job}” के लिए क्या काम हुआ।`,
        `नंतरच्या फोटोवरून “${job}” साठी काय काम झाले हे स्पष्ट नाही.`,
      ),
    retake: () =>
      say(
        "Take a closer, well-lit after photo of the finished work.",
        "पूरे हुए काम की पास से, अच्छी रोशनी में फ़ोटो लें।",
        "पूर्ण झालेल्या कामाचा जवळून, चांगल्या प्रकाशात फोटो घ्या.",
      ),
  },
};
const ORDER = Object.keys(RULES);

const distance = (meters = 0): Localised => {
  if (meters >= 1000) {
    const km = (meters / 1000).toFixed(1);
    return say(`${km} km`, `${km} किमी`, `${km} किमी`);
  }
  return say(`${meters} m`, `${meters} मी`, `${meters} मी`);
};

export function repairAdvice({ photos, ai }: AdviceEvidence, job: string, language: Language): Advice {
  const written = ai?.findings.find((finding) => finding.level !== "matched" && finding.message);
  const found = [
    ...photos.flatMap((photo) =>
      (photo.checked ? photo.findings : [{ code: "NOT_CHECKED", level: "uncertain" }]).map((finding: AdviceFinding) => ({
        ...finding,
        before: photo.kind === "before",
      })),
    ),
    // The AI's own sentence says this better than the general lines would, except for a
    // screen suspicion: that line is worded here so it is never stated as fact.
    ...(ai?.findings ?? [])
      .filter((finding) => !(written && finding.code.startsWith("AI_") && finding.code !== "AI_SCREEN_OR_EDITED"))
      .map((finding) => ({ ...finding, before: false })),
  ]
    .filter((finding) => finding.level !== "matched" && RULES[finding.code])
    .sort((a, b) => ORDER.indexOf(a.code) - ORDER.indexOf(b.code));

  const problems = written?.message ? [written.message[language]] : [];
  const retake = written?.retake?.[language] ? [written.retake[language]] : [];
  for (const finding of found) {
    const rule = RULES[finding.code]!;
    const context: Context = { job, photo: finding.before ? BEFORE : AFTER, away: distance(finding.meters) };
    problems.push(rule.problem(context)[language]);
    // The state before the repair cannot be photographed again.
    const covered = written?.retake && finding.code.startsWith("AI_");
    if (rule.retake && !finding.before && !covered) retake.push(rule.retake(context)[language]);
  }
  return { problems: [...new Set(problems)], retake: [...new Set(retake)] };
}

/** True when these photos, and nothing else, are why the case cannot be completed. */
export function photosHoldCompletion(evidence: {
  photos: readonly CheckedPhoto[];
  doubtful: boolean;
  decision: unknown;
}): boolean {
  return completionBlockers(evidence.photos).length > 0 || (evidence.doubtful && !evidence.decision);
}
