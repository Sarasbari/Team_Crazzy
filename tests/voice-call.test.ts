import assert from "node:assert/strict";
import { test } from "node:test";

import type { Draft, Filing, Profile, Services } from "@/lib/bot/conversation";
import { callTurn, startCall, type CallResult, type CallState, type Line } from "@/lib/bot/voice-call";

const CATEGORIES = [
  { id: "C001", name: "Potholes / damaged roads" },
  { id: "C004", name: "Irregular water supply" },
  { id: "C009", name: "Streetlight not working" },
];

function fake(options: { complete?: boolean; draft?: Services["draft"]; fail?: number } = {}) {
  const filed: Filing[] = [];
  const profiles: Profile[] = [];
  const asked: string[] = [];
  let failures = options.fail ?? 0;
  const services: Services = {
    history: async () => ({ rating: null, escalations: [] }),
    photos: async () => [],
    add: async () => {},
    rate: async () => {},
    alerts: async () => {},
    link: async () => null,
    hasProfile: async () => options.complete ?? true,
    saveProfile: async (profile) => void profiles.push(profile),
    categories: async () => CATEGORIES,
    draft: async (text, language, previous) => {
      asked.push(text);
      return options.draft ? options.draft(text, language, previous) : null;
    },
    file: async (filing) => {
      if (failures-- > 0) throw new Error("offline");
      filed.push(filing);
      return { report: `GRV-000${41 + filed.length}` };
    },
    checkPhoto: async () => null,
    track: async () => null,
    respond: async () => {},
    transcribe: async () => null,
  };
  return { services, filed, profiles, asked };
}

const spoken = (lines: Line[]) => lines.map((line) => line.text).join(" ");

/** Says each phrase in turn; a phrase starting with "!" is private dictation. */
async function call(services: Services, phrases: (string | null)[], from: CallState = startCall().state) {
  let state = from;
  const turns: CallResult[] = [];
  for (const phrase of phrases) {
    const heard = phrase === null ? null : { text: phrase.replace(/^!/, ""), protected: phrase.startsWith("!") };
    const result = await callTurn(state, heard, services);
    state = result.state;
    turns.push(result);
  }
  const last = turns.at(-1)!;
  return { state, turns, last, said: spoken(last.say), all: turns.map((t) => spoken(t.say)).join("\n") };
}

const POTHOLE = "There is a big pothole on the road near Vazirabad market.";
const toConfirm = ["English", POTHOLE, "that's all"];

test("the call opens by offering three languages, each in its own voice", () => {
  const opening = startCall();
  assert.deepEqual(opening.say.map((line) => line.lang), ["mr", "hi", "en"]);
  assert.equal(opening.end, false);
});

test("saying a language picks it, and anything else repeats the choice", async () => {
  const { services } = fake();
  const unsure = await call(services, ["hello"]);
  assert.equal(unsure.state.session.stage, "language");
  const chosen = await call(services, ["मराठी."], unsure.state);
  assert.equal(chosen.state.session.lang, "mr");
  assert.equal(chosen.state.session.stage, "describe");
  assert.match(chosen.said, /काय/);
  assert.equal(chosen.last.say[0]!.lang, "mr");
});

test("a report is read back, a spoken yes files it and the receipt is spelled twice", async () => {
  const f = fake();
  const shown = await call(f.services, toConfirm);
  assert.equal(shown.state.session.stage, "confirm");
  assert.match(shown.said, /big pothole/);
  assert.match(shown.said, /yes/i);
  assert.equal(f.filed.length, 0);

  const sent = await call(f.services, ["Yes, send it."], shown.state);
  assert.equal(f.filed.length, 1);
  assert.equal(f.filed[0]!.category, "C001");
  assert.equal(sent.said.match(/G R V 0 0 0 4 2/g)?.length, 2);

  const over = await call(f.services, ["No."], sent.state);
  assert.equal(over.last.end, true);
});

test("Marathi and Hindi yes file the report", async () => {
  for (const [language, yes] of [["मराठी", "हो, नोंदवा."], ["हिंदी", "हाँ।"]] as const) {
    const f = fake();
    await call(f.services, [language, POTHOLE, "that's all", yes]);
    assert.equal(f.filed.length, 1, yes);
  }
});

test("a doubtful or negative answer never files", async () => {
  for (const answer of ["no", "नाही", "don't send it", "नोंदवू नका", "हो पण पत्ता चुकला आहे", "yes but it is the wrong road", "what did you say"]) {
    const f = fake();
    await call(f.services, [...toConfirm, answer]);
    assert.equal(f.filed.length, 0, answer);
  }
});

test("saying no at the summary asks for the problem again", async () => {
  const { said, state } = await call(fake().services, [...toConfirm, "no"]);
  assert.equal(state.session.stage, "describe");
  assert.equal(state.session.text, "");
  assert.match(said, /again/i);
});

test("another problem can follow the first on the same call", async () => {
  const f = fake();
  await call(f.services, [...toConfirm, "yes", "the streetlight is not working", "that's all", "yes"]);
  assert.equal(f.filed.length, 2);
});

test("a new caller's details are read back before they are saved", async () => {
  const f = fake({ complete: false });
  const named = await call(f.services, ["मराठी", "माझं नाव आशा पवार आहे."]);
  assert.match(named.said, /आशा पवार/);
  assert.equal(named.state.session.stage, "name");

  const retried = await call(f.services, ["नाही", "आशा पवार"], named.state);
  assert.equal(retried.state.session.stage, "name");

  const done = await call(f.services, ["हो", "वजीराबाद.", "हो", "घर नंबर बारा, मुख्य रस्ता", "हो"], retried.state);
  assert.equal(done.state.session.stage, "describe");
  assert.equal(f.profiles[0]!.name, "आशा");
  assert.equal(f.profiles[0]!.surname, "पवार");
  assert.equal(f.profiles[0]!.locality, "Vazirabad");
});

test("a taluka is understood by its spoken name", async () => {
  const f = fake({ complete: false });
  const asked = await call(f.services, ["मराठी", "आशा पवार", "हो", "लहानवाडी", "हो"]);
  assert.equal(asked.state.session.stage, "taluka");
  assert.doesNotMatch(asked.said, /1\./);
  const chosen = await call(f.services, ["मुदखेड."], asked.state);
  assert.equal(chosen.state.session.stage, "address");
  assert.equal(chosen.state.session.profile.taluka, "Mudkhed");
});

test("silence is asked about twice, then the call ends", async () => {
  const { turns } = await call(fake().services, ["English", null, null, null]);
  assert.deepEqual(turns.slice(1).map((t) => t.end), [false, false, true]);
  assert.match(spoken(turns[1]!.say), /What happened/i);
});

test("nothing spoken on a call mentions typing, tapping or photos", async () => {
  const f = fake({ complete: false });
  const phrases = ["English", "Asha Pawar", "yes", "Vazirabad", "yes", "house twelve main road", "yes",
    POTHOLE, "that's all", "what", "no", "cancel", "hi"];
  const { turns } = await call(f.services, phrases);
  const everything = turns.map((t) => spoken(t.say)).join(" ");
  assert.doesNotMatch(everything, /\btype\b|\btap\b|photo|button|\bedit\b|Confirm\b/i);
});

test("an unknown problem type is asked in a few words, never as a long list", async () => {
  const f = fake();
  const asked = await call(f.services, ["English", "something is very wrong here", "that's all"]);
  assert.equal(asked.state.session.stage, "category");
  assert.ok(asked.said.length < 220, asked.said);
  assert.doesNotMatch(asked.said, /1\./);
  const answered = await call(f.services, ["it is about the road"], asked.state);
  assert.equal(answered.state.session.stage, "confirm");
  assert.equal(answered.state.session.category, "C001");
});

test("if the type stays unknown the call ends politely without filing", async () => {
  const f = fake();
  const { last, said } = await call(f.services, ["English", "something is very wrong here", "that's all", "hmm", "hmm"]);
  assert.equal(last.end, true);
  assert.match(said, /WhatsApp/);
  assert.equal(f.filed.length, 0);
});

test("a slow model does not leave the caller waiting", async () => {
  const slow = () => new Promise<Draft | null>((resolve) => setTimeout(resolve, 5000, null).unref());
  const f = fake({ draft: slow });
  const first = await call(f.services, ["English"]);
  const started = Date.now();
  const result = await callTurn(first.state, { text: POTHOLE, protected: false }, f.services, { thinkingMs: 50 });
  assert.ok(Date.now() - started < 1000);
  assert.equal(result.state.session.stage, "describe");
  assert.ok(spoken(result.say).length > 0);
});

test("private dictation is never repeated or sent to the model", async () => {
  const f = fake();
  const shown = await call(f.services, ["English", "!my neighbour keeps troubling me about water", "that's all"]);
  assert.equal(shown.state.session.private, true);
  assert.doesNotMatch(shown.all, /neighbour/);
  assert.deepEqual(f.asked, []);
});

test("two problems are read back one by one and both receipts are given", async () => {
  const f = fake();
  const two = "There is a large pothole on Vazirabad road and the streetlight is not working for 3 days";
  const shown = await call(f.services, ["English", two, "yes"]);
  assert.equal(shown.state.session.stage, "confirm");
  assert.match(shown.said, /pothole/i);
  assert.match(shown.said, /streetlight/i);
  const sent = await call(f.services, ["yes"], shown.state);
  assert.equal(f.filed.length, 2);
  assert.match(sent.said, /0 0 0 4 2/);
  assert.match(sent.said, /0 0 0 4 3/);
});

test("a report that could not be sent can be tried again by saying yes", async () => {
  const f = fake({ fail: 1 });
  const failed = await call(f.services, [...toConfirm, "yes"]);
  assert.match(failed.said, /could not/i);
  assert.equal(failed.state.session.stage, "confirm");
  await call(f.services, ["yes"], failed.state);
  assert.equal(f.filed.length, 1);
});

test("asking for status points to WhatsApp and keeps the draft", async () => {
  const f = fake();
  const { said, state } = await call(f.services, ["English", POTHOLE, "status"]);
  assert.match(said, /WhatsApp/);
  assert.match(state.session.text, /pothole/);
});

test("the ways people really say yes on a call file the report", async () => {
  for (const [language, yes] of [["हिंदी", "हाँ, भेज दीजिए।"], ["हिंदी", "जी हाँ, भेज दो"], ["मराठी", "हो, पाठवून द्या."], ["English", "Yes, please send it."]] as const) {
    const f = fake();
    await call(f.services, [language, POTHOLE, "that's all", yes]);
    assert.equal(f.filed.length, 1, yes);
  }
});

test("a model reply is cut to its question and never asks for a photo", async () => {
  const draft: Services["draft"] = async (text) => ({
    reply: "Thank you for telling us about this. How large is the pothole? If it is safe, a photo would help the repair team.",
    ready: false, suggestions: [], issues: [{ category: "C001", body: text }],
  });
  const { said } = await call(fake({ draft }).services, ["English", POTHOLE]);
  assert.equal(said, "How large is the pothole?");
});

test("the report is read back with one full stop between its lines", async () => {
  const { said } = await call(fake().services, ["English", POTHOLE, "three days.", "that's all"]);
  assert.doesNotMatch(said, /\.\.|[a-z] Shall/);
});

test("without the model, everyday words still give the problem type", async () => {
  const f = fake();
  await call(f.services, ["हिंदी", "शिवाजी नगर में तीन दिन से स्ट्रीट लाइट बंद है।", "बस इतना ही।", "हाँ"]);
  assert.equal(f.filed[0]?.category, "C009");
});

test("words pointing at two types are asked about, not guessed", async () => {
  const { state } = await call(fake().services, ["English", "something odd with the water by the road", "that's all"]);
  assert.equal(state.session.stage, "category");
});

test("saying send while still describing reads the report back, and files nothing", async () => {
  for (const [language, send] of [["मराठी", "हो, पाठवा."], ["हिंदी", "भेज दीजिए।"], ["English", "Yes, please send it."]] as const) {
    const f = fake();
    const { state } = await call(f.services, [language, POTHOLE, send]);
    assert.equal(state.session.stage, "confirm", send);
    assert.equal(f.filed.length, 0, send);
  }
});

test("a plain yes while describing is an answer, not a request to send", async () => {
  const { state } = await call(fake().services, ["मराठी", POTHOLE, "हो."]);
  assert.equal(state.session.stage, "describe");
});

test("the caller is told how to finish", async () => {
  const { said } = await call(fake().services, ["English"]);
  assert.match(said, /say that's all/i);
});
