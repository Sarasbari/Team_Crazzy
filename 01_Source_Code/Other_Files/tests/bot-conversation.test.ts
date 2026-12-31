import test from "node:test";
import assert from "node:assert/strict";
import { newSession, step, type Filing, type Input, type Services, type Session } from "../../Backend/lib/bot/conversation";
import type { Profile, Tracked } from "../../Backend/lib/bot/conversation";

function fake(options: { complete?: boolean; draft?: Services["draft"]; fail?: boolean } = {}) {
  const filed: Filing[] = [];
  const profiles: Profile[] = [];
  let complete = options.complete ?? true;
  const services: Services = {
    hasProfile: async () => complete,
    saveProfile: async (profile) => { profiles.push(profile); complete = true; },
    transcribe: async () => null,
    checkPhoto: async () => null,
    track: async () => null,
    respond: async () => {},
    history: async () => ({ rating: null, escalations: [] }),
    photos: async () => [],
    add: async () => {},
    rate: async () => {},
    alerts: async () => {},
    link: async () => null,
    categories: async () => [{ id: "C001", name: "Potholes or damaged roads" }, { id: "C009", name: "Streetlight failure" }],
    draft: options.draft ?? (async () => null),
    file: async (filing) => {
      if (options.fail) throw new Error("down");
      filed.push(filing);
      return { report: "GRV-00042" };
    },
  };
  return { services, filed, profiles };
}

async function talk(services: Services, inputs: (string | Input)[], session: Session = newSession()) {
  let replies: { text: string; quote?: string; buttons?: { id: string; title: string }[] }[] = [];
  for (const value of inputs) {
    const input = typeof value === "string" ? { type: "text", text: value } : value;
    ({ session, replies } = await step(session, input, services));
  }
  return { session, replies, last: replies.at(-1)! };
}
const tap = (button: string): Input => ({ type: "interactive", button });

test("the first message asks for one of the three portal languages", async () => {
  const { last } = await talk(fake().services, ["hi"]);
  assert.deepEqual(last.buttons!.map((b) => b.id), ["lang:mr", "lang:hi", "lang:en"]);
});

test("a citizen without a profile is asked for name, village and address once", async () => {
  const f = fake({ complete: false });
  const { last, session } = await talk(f.services, ["hi", tap("lang:en"), "Asha", "Asha Patil", "Vazirabad", "Near the old temple"]);
  assert.deepEqual(f.profiles, [{ name: "Asha", surname: "Patil", locality: "Vazirabad", taluka: "Nanded", address: "Near the old temple" }]);
  assert.match(last.text, /What happened/);
  assert.equal(session.stage, "describe");
});

test("an unknown village is followed by the taluka list", async () => {
  const f = fake({ complete: false });
  const asked = await talk(f.services, ["hi", tap("lang:en"), "Asha Patil", "Sample Wadi"]);
  assert.match(asked.last.text, /1\. Nanded/);
  await talk(f.services, ["2", "House 4, main road"], asked.session);
  assert.equal(f.profiles[0]!.taluka, "Ardhapur");
  assert.equal(f.profiles[0]!.locality, "Sample Wadi");
});

test("the portal's follow-up questions lead to a summary, and confirming files the report", async () => {
  const f = fake();
  const asked = await talk(f.services, ["hi", tap("lang:en"), "There is a big pothole on the road"]);
  assert.match(asked.last.text, /Which village, ward or landmark/);
  const since = await talk(f.services, ["Vazirabad"], asked.session);
  assert.match(since.last.text, /When did this start/);
  assert.deepEqual(since.last.buttons!.map((b) => b.title), ["Today", "Yesterday", "Three days"]);
  const impact = await talk(f.services, [tap("opt:2")], since.session);
  const summary = await talk(f.services, ["Several families"], impact.session);
  assert.match(summary.last.text, /Potholes or damaged roads/);
  assert.match(summary.last.text, /Vazirabad/);
  assert.deepEqual(summary.last.buttons!.map((b) => b.id), ["send", "edit", "cancel"]);
  assert.equal(f.filed.length, 0, "nothing is filed before Confirm");

  const sent = await talk(f.services, [tap("send")], summary.session);
  assert.match(sent.last.text, /GRV-00042/);
  assert.equal(f.filed.length, 1);
  assert.equal(f.filed[0]!.category, "C001");
  assert.equal(f.filed[0]!.language, "en-IN");
  assert.equal(f.filed[0]!.locality, "Vazirabad");
  assert.equal(f.filed[0]!.taluka, "Nanded");
  assert.match(f.filed[0]!.text, /big pothole/);
  assert.match(f.filed[0]!.text, /Since: Three days/);
  assert.ok(f.filed[0]!.turns.some((t) => t.speaker === "citizen"));
  assert.equal(sent.session.text, "", "the draft is cleared once filed");
});

test("the assistant's own question and answer chips are used when it replies", async () => {
  const f = fake({ draft: async () => ({ reply: "Sorry about that. How large is it?", ready: false,
    suggestions: ["Small", "Big enough to trap a two wheeler wheel"], issues: [{ category: "C001", body: "x" }] }) });
  const { last, session } = await talk(f.services, ["hi", tap("lang:en"), "pothole near Vazirabad"]);
  assert.match(last.text, /How large is it/);
  assert.equal(last.buttons![0]!.title, "Small");
  assert.ok(last.buttons![1]!.title.length <= 20);
  const next = await talk(f.services, [tap("opt:1")], session);
  assert.match(next.session.text, /trap a two wheeler wheel/);
});

test("done ends the questions early and an unknown problem type is chosen from the list", async () => {
  const f = fake();
  const asked = await talk(f.services, ["hi", tap("lang:en"), "Something is wrong near the market", "done"]);
  assert.match(asked.last.text, /1\. Potholes or damaged roads/);
  const summary = await talk(f.services, ["2"], asked.session);
  assert.match(summary.last.text, /Streetlight failure/);
  await talk(f.services, [tap("send")], summary.session);
  assert.equal(f.filed[0]!.category, "C009");
});

test("cancel drops the draft and edit replaces it", async () => {
  const f = fake();
  const summary = await talk(f.services, ["hi", tap("lang:en"), "pothole", "done"]);
  const edited = await talk(f.services, [tap("edit"), "streetlight is off", "done"], summary.session);
  assert.match(edited.last.text, /Streetlight failure/);
  assert.doesNotMatch(edited.session.text, /pothole/);
  const cancelled = await talk(f.services, [tap("cancel")], edited.session);
  assert.equal(cancelled.session.text, "");
  assert.equal(f.filed.length, 0);
});

test("a failed submission keeps the draft and the same key for the retry", async () => {
  const down = fake({ fail: true });
  const summary = await talk(down.services, ["hi", tap("lang:en"), "pothole in Vazirabad", "done"]);
  const failed = await talk(down.services, [tap("send")], summary.session);
  assert.match(failed.last.text, /Could not send/);
  const up = fake();
  await talk(up.services, [tap("send")], failed.session);
  assert.equal(up.filed[0]!.key, failed.session.key);
});

test("sensitive words are never sent to the model or repeated back", async () => {
  let asked = 0;
  const f = fake({ draft: async () => { asked++; return null; } });
  const { replies } = await talk(f.services, ["hi", tap("lang:en"), "there is a death threat against my family", "done"]);
  assert.equal(asked, 0);
  assert.ok(replies.every((r) => !r.text.includes("death threat against")));
});

test("videos are declined for now, in the chosen language", async () => {
  const { last } = await talk(fake().services, ["hi", tap("lang:hi"), { type: "video" }]);
  assert.match(last.text, /लिख/);
});

test("cancelling during sign-up does not skip it", async () => {
  const f = fake({ complete: false });
  const { last, session } = await talk(f.services, ["hi", tap("lang:en"), "cancel"]);
  assert.match(last.text, /full name/);
  assert.equal(session.stage, "name");
});

test("the language menu repeats until a language is picked", async () => {
  const { last, session } = await talk(fake().services, ["hi", tap("lang:en"), "language", "pothole"]);
  assert.equal(last.buttons![0]!.id, "lang:mr");
  assert.equal(session.text, "");
});

test("the assistant's answers always leave a way to finish, with distinct button titles", async () => {
  const f = fake({ draft: async () => ({ reply: "Which side?", ready: false,
    suggestions: ["The side near the school gate", "The side near the school ground", "Both"], issues: [] }) });
  const { last } = await talk(f.services, ["hi", tap("lang:en"), "pothole near Vazirabad"]);
  const titles = last.buttons!.map((b) => b.title);
  assert.equal(last.buttons!.at(-1)!.id, "done");
  assert.equal(new Set(titles).size, titles.length);
});

const TWO = "There is a big pothole on the main road near Vazirabad market, and the streetlight next to it has not been working for three days. Many families pass there at night.";

test("two problems in one message are asked about their place, then shown separately", async () => {
  const f = fake();
  const asked = await talk(f.services, ["hi", tap("lang:en"), TWO]);
  assert.match(asked.last.text, /Vazirabad/);
  assert.deepEqual(asked.last.buttons!.map((b) => b.id), ["same:yes", "same:no", "cancel"]);

  const shown = await talk(f.services, [tap("same:yes")], asked.session);
  assert.match(shown.last.text, /1\. Potholes or damaged roads/);
  assert.match(shown.last.text, /2\. Streetlight failure/);
  assert.deepEqual(shown.last.buttons!.map((b) => b.id), ["send", "merge", "cancel"]);
  assert.ok(shown.last.buttons!.every((b) => b.title.length <= 20));

  const sent = await talk(f.services, [tap("send")], shown.session);
  assert.deepEqual(f.filed.map((x) => x.category), ["C001", "C009"]);
  assert.notEqual(f.filed[0]!.key, f.filed[1]!.key);
  assert.doesNotMatch(f.filed[0]!.text, /streetlight/);
  assert.match(f.filed[1]!.text, /Location: Vazirabad/);
  assert.equal(f.filed[1]!.locality, "Vazirabad");
  assert.match(sent.last.text, /GRV-00042/);
  assert.equal(sent.session.text, "");
});

test("a different place is left off the second report", async () => {
  const f = fake();
  const shown = await talk(f.services, ["hi", tap("lang:en"), TWO, "no"]);
  await talk(f.services, [tap("send")], shown.session);
  assert.doesNotMatch(f.filed[1]!.text, /Location:/);
});

test("the citizen can keep the problems as one report", async () => {
  const f = fake();
  const merged = await talk(f.services, ["hi", tap("lang:en"), TWO, tap("same:no"), tap("merge")]);
  assert.deepEqual(merged.last.buttons!.map((b) => b.id), ["send", "edit", "cancel"]);
  await talk(f.services, [tap("send")], merged.session);
  assert.equal(f.filed.length, 1);
  assert.match(f.filed[0]!.text, /streetlight/);
});

test("the model's split is used when it finds several problems", async () => {
  const f = fake({ draft: async () => ({ reply: "I made a draft for each.", ready: true, suggestions: [],
    issues: [{ category: "C009", body: "Light is off at CIDCO" }, { category: "C001", body: "Road is broken at CIDCO" }] }) });
  const shown = await talk(f.services, ["hi", tap("lang:en"), "light off and road broken at CIDCO"]);
  assert.match(shown.last.text, /1\. Streetlight failure/);
  await talk(f.services, [tap("send")], shown.session);
  assert.deepEqual(f.filed.map((x) => x.text), ["Light is off at CIDCO", "Road is broken at CIDCO"]);
});

test("a retry after a half-sent pair files only the missing report", async () => {
  const f = fake();
  const file = f.services.file;
  let calls = 0;
  const flaky: Services = { ...f.services, file: async (filing) => {
    if (++calls === 2) throw new Error("down");
    return file(filing);
  } };
  const half = await talk(flaky, ["hi", tap("lang:en"), TWO, tap("same:no"), tap("send")]);
  assert.match(half.last.text, /GRV-00042/);
  assert.match(half.last.text, /Could not send/);
  assert.deepEqual(half.last.buttons!.map((b) => b.id), ["send", "cancel"]);
  await talk(flaky, [tap("send")], half.session);
  assert.equal(calls, 3);
  assert.deepEqual(f.filed.map((x) => x.category), ["C001", "C009"]);
});

test("typing edit at the summary starts the description again", async () => {
  const f = fake();
  const again = await talk(f.services, ["hi", tap("lang:en"), TWO, tap("same:no"), "edit"]);
  assert.equal(again.session.stage, "describe");
  assert.equal(again.session.text, "");
});

const voice: Input = { type: "audio", audio: "111222333" };
function speaking(words: string, extra: { protected?: boolean; draft?: Services["draft"] } = {}) {
  const f = fake({ draft: extra.draft });
  const heard: string[] = [];
  f.services.transcribe = async (_media, language) => {
    heard.push(language);
    return words ? { text: words, protected: !!extra.protected } : null;
  };
  return { ...f, heard };
}

test("a voice note is read back and continues the same questions", async () => {
  const f = speaking("There is a big pothole on the road.");
  const { replies, session, last } = await talk(f.services, ["hi", tap("lang:mr"), voice]);
  assert.deepEqual(f.heard, ["mr"]);
  assert.match(replies[0]!.text, /big pothole/);
  assert.match(last.text, /गाव, प्रभाग/);
  assert.equal(session.turns.at(-1)!.via, "voice");
});

test("a spoken message with two problems is split like a typed one", async () => {
  const f = speaking("There is a big pothole on the road, and the streetlight is not working.");
  const { session } = await talk(f.services, ["hi", tap("lang:en"), voice]);
  assert.equal(session.issues?.length, 2);
});

test("sign-up details are typed, so a voice note there is not transcribed", async () => {
  const f = fake({ complete: false });
  let calls = 0;
  f.services.transcribe = async () => { calls++; return { text: "Asha Patil", protected: false }; };
  const { last, session } = await talk(f.services, ["hi", tap("lang:en"), voice]);
  assert.equal(calls, 0);
  assert.equal(session.stage, "name");
  assert.match(last.text, /full name/);
});

test("a voice note that cannot be heard says how to retry", async () => {
  const f = speaking("");
  const { last, session } = await talk(f.services, ["hi", tap("lang:en"), voice]);
  assert.match(last.text, /30 seconds/);
  assert.equal(session.text, "");
});

test("private dictation is not repeated, sent to the model or kept as chat turns", async () => {
  let asked = 0;
  const f = speaking("Something private happened at the office", { protected: true, draft: async () => { asked++; return null; } });
  const shown = await talk(f.services, ["hi", tap("lang:en"), voice, "done", "1"]);
  assert.equal(asked, 0);
  assert.ok(shown.replies.every((r) => !r.text.includes("private happened")));
  await talk(f.services, [tap("send")], shown.session);
  assert.equal(f.filed[0]!.protectedDictation, true);
  assert.deepEqual(f.filed[0]!.turns, []);
});

const snap = (id: string, text?: string): Input => ({ type: "image", photo: id, message: "wamid." + id, text });

test("a photo sent first waits for the description and is filed with it", async () => {
  const f = fake();
  const added = await talk(f.services, ["hi", tap("lang:en"), snap("11")]);
  assert.match(added.replies[0]!.text, /Photo added \(1\/5\)/);
  assert.match(added.last.text, /what happened/i);
  const shown = await talk(f.services, ["pothole near Vazirabad", "done"], added.session);
  assert.match(shown.last.text, /Photos: 1/);
  await talk(f.services, [tap("send")], shown.session);
  assert.deepEqual(f.filed[0]!.photos, ["11"]);
});

test("a caption is the description, and a photo can still be added at the summary", async () => {
  const f = fake();
  const asked = await talk(f.services, ["hi", tap("lang:en"), snap("11", "pothole near Vazirabad")]);
  assert.match(asked.session.text, /pothole near Vazirabad/);
  const more = await talk(f.services, ["done", snap("12")], asked.session);
  assert.deepEqual(more.last.buttons!.map((b) => b.id), ["send", "edit", "cancel"]);
  await talk(f.services, [tap("send")], more.session);
  assert.deepEqual(f.filed[0]!.photos, ["11", "12"]);
});

test("with two reports the citizen says which one each photo belongs to", async () => {
  const f = fake();
  const asked = await talk(f.services, ["hi", tap("lang:en"), snap("11"), snap("22"), TWO, tap("same:yes")]);
  assert.equal(asked.last.quote, "wamid.11");
  assert.deepEqual(asked.last.buttons!.map((b) => b.id), ["part:0", "part:1"]);
  assert.ok(asked.last.buttons!.every((b) => b.title.length <= 20));
  const second = await talk(f.services, [tap("part:1")], asked.session);
  assert.equal(second.last.quote, "wamid.22");
  const shown = await talk(f.services, ["1"], second.session);
  assert.deepEqual(shown.last.buttons!.map((b) => b.id), ["send", "merge", "cancel"]);
  await talk(f.services, [tap("send")], shown.session);
  assert.deepEqual(f.filed.map((x) => x.photos), [["22"], ["11"]]);
});

test("keeping one report keeps every photo", async () => {
  const f = fake();
  const merged = await talk(f.services,
    ["hi", tap("lang:en"), snap("11"), TWO, tap("same:no"), tap("part:1"), tap("merge"), tap("send")]);
  assert.equal(f.filed.length, 1);
  assert.deepEqual(f.filed[0]!.photos, ["11"]);
  assert.equal(merged.session.photos, undefined);
});

test("no more than five photos are taken", async () => {
  const { last, session } = await talk(fake().services,
    ["hi", tap("lang:en"), ...["1", "2", "3", "4", "5", "6"].map((id) => snap(id))]);
  assert.equal(session.photos?.length, 5);
  assert.match(last.text, /up to 5/);
});

test("a photo during sign-up repeats the question and is not kept", async () => {
  const { last, session } = await talk(fake({ complete: false }).services, ["hi", tap("lang:en"), snap("11")]);
  assert.match(last.text, /full name/);
  assert.equal(session.photos, undefined);
});

test("editing keeps the photos and cancelling drops them", async () => {
  const f = fake();
  const shown = await talk(f.services, ["hi", tap("lang:en"), snap("11"), "pothole", "done"]);
  const edited = await talk(f.services, [tap("edit")], shown.session);
  assert.equal(edited.session.photos?.length, 1);
  const cancelled = await talk(f.services, ["cancel"], edited.session);
  assert.equal(cancelled.session.photos, undefined);
});

test("the citizen is told when a private report keeps no photos", async () => {
  const f = fake();
  f.services.file = async () => ({ report: "GRV-00042", droppedPhotos: true });
  const { last } = await talk(f.services, ["hi", tap("lang:en"), snap("11"), "pothole", "done", tap("send")]);
  assert.match(last.text, /not kept/);
});

function checking(states: Record<string, "related" | "uncertain" | "mismatch">) {
  const f = fake();
  const asked: string[] = [];
  f.services.checkPhoto = async (media, category) => {
    asked.push(media + ":" + category);
    const state = states[media];
    return state ? { state, reason: "Seen in " + media } : null;
  };
  return { ...f, asked };
}

test("the AI check of each photo is shown before confirming and filed with it", async () => {
  const f = checking({ "11": "related" });
  const shown = await talk(f.services, ["hi", tap("lang:en"), snap("11"), "pothole near Vazirabad", "done"]);
  assert.match(shown.last.text, /matches your report/);
  assert.deepEqual(f.asked, ["11:C001"]);
  await talk(f.services, ["yes please", tap("send")], shown.session);
  assert.equal(f.asked.length, 1, "an unchanged photo is checked once");
  assert.deepEqual(f.filed[0]!.photoChecks, [{ state: "related", reason: "Seen in 11" }]);
});

test("a photo that does not match can be removed before confirming", async () => {
  const f = checking({ "11": "mismatch", "22": "related" });
  const shown = await talk(f.services, ["hi", tap("lang:en"), snap("11"), snap("22"), "pothole", "done"]);
  assert.match(shown.last.text, /may not match.*Seen in 11/);
  assert.deepEqual(shown.last.buttons!.map((b) => b.id), ["send", "unphoto", "cancel"]);
  const removed = await talk(f.services, [tap("unphoto")], shown.session);
  assert.deepEqual(removed.session.photos?.map((p) => p.media), ["22"]);
  assert.deepEqual(removed.last.buttons!.map((b) => b.id), ["send", "edit", "cancel"]);
});

test("a check that is unavailable leaves the photo marked as unchecked", async () => {
  const f = checking({});
  const shown = await talk(f.services, ["hi", tap("lang:en"), snap("11"), "pothole", "done"]);
  assert.doesNotMatch(shown.last.text, /AI check/);
  await talk(f.services, [tap("send")], shown.session);
  assert.deepEqual(f.filed[0]!.photoChecks, [null]);
});

test("private reports never send a photo to the model", async () => {
  const f = checking({ "11": "related" });
  await talk(f.services, ["hi", tap("lang:en"), snap("11"), "there is a death threat against my family", "done", "1"]);
  assert.deepEqual(f.asked, []);
});

test("each of two reports has its photos checked against its own problem", async () => {
  const f = checking({ "11": "related", "22": "mismatch" });
  const shown = await talk(f.services,
    ["hi", tap("lang:en"), snap("11"), snap("22"), TWO, tap("same:no"), tap("part:0"), tap("part:1")]);
  assert.deepEqual(f.asked.sort(), ["11:C001", "22:C009"]);
  assert.deepEqual(shown.last.buttons!.map((b) => b.id), ["send", "unphoto", "cancel"]);
});

function tracking(row: Partial<Tracked>) {
  const f = fake();
  const sent: { report: string; action: string; note?: string }[] = [];
  f.services.track = async () => ({ stage: "ASSIGNED", department: "D001", ...row });
  f.services.respond = async (ref, action, note) => { sent.push({ report: ref.report, action, ...(note ? { note } : {}) }); };
  return { ...f, sent };
}
const filedOne = ["hi", tap("lang:en"), "pothole in Vazirabad", "done", tap("send")];

test("status says so when nothing has been filed from this chat", async () => {
  const { last } = await talk(fake().services, ["hi", tap("lang:en"), "status"]);
  assert.match(last.text, /no reports/i);
});

test("status lists each report with the portal wording and department", async () => {
  const f = tracking({});
  const { replies } = await talk(f.services, [...filedOne, "status"]);
  assert.match(replies[0]!.text, /GRV-00042/);
  assert.match(replies[0]!.text, /Potholes or damaged roads/);
  assert.match(replies[0]!.text, /Awaiting department/);
  assert.match(replies[0]!.text, /Public Works/);
  assert.equal(replies.length, 1);
});

test("finished work can be confirmed from the chat", async () => {
  const f = tracking({ stage: "RESPONSE" });
  const asked = await talk(f.services, [...filedOne, "status"]);
  assert.deepEqual(asked.last.buttons!.map((b) => b.id), ["fix:GRV-00042", "unfixed:GRV-00042"]);
  const done = await talk(f.services, [tap("fix:GRV-00042")], asked.session);
  assert.deepEqual(f.sent, [{ report: "GRV-00042", action: "CONFIRM" }]);
  assert.match(done.last.text, /confirmed/i);
});

test("still broken asks what is wrong and keeps the unfinished draft", async () => {
  const f = tracking({ stage: "RESPONSE" });
  const asked = await talk(f.services, [...filedOne, "streetlight is off", "status", tap("unfixed:GRV-00042")]);
  assert.match(asked.last.text, /still wrong/i);
  const sent = await talk(f.services, ["The hole is still there"], asked.session);
  assert.deepEqual(f.sent, [{ report: "GRV-00042", action: "DISPUTE", note: "The hole is still there" }]);
  assert.match(sent.session.text, /streetlight/);
});

test("work an officer closed can be reopened", async () => {
  const f = tracking({ stage: "CLOSED", outcome: "OFFICER_COMPLETED" });
  await talk(f.services, [...filedOne, "status", tap("unfixed:GRV-00042"), "not repaired"]);
  assert.equal(f.sent[0]!.action, "APPEAL");
});

test("an officer question can be answered by voice", async () => {
  const f = tracking({ stage: "NEEDS_INFO", publicNote: "Which side of the road?" });
  f.services.transcribe = async () => ({ text: "The side near the school.", protected: false });
  const asked = await talk(f.services, [...filedOne, "status"]);
  assert.match(asked.replies.at(-1)!.text, /Which side of the road/);
  await talk(f.services, [tap("answer:GRV-00042"), voice], asked.session);
  assert.deepEqual(f.sent, [{ report: "GRV-00042", action: "CLARIFY", note: "The side near the school." }]);
});

test("a reply to someone else's report is not sent", async () => {
  const f = tracking({ stage: "RESPONSE" });
  await talk(f.services, [...filedOne, tap("fix:GRV-99999")]);
  assert.deepEqual(f.sent, []);
});

test("replying to an officer midway through a report keeps your place", async () => {
  const f = tracking({ stage: "RESPONSE" });
  const midway = await talk(f.services, [...filedOne, "streetlight is off", "done"]);
  assert.equal(midway.session.stage, "confirm");
  const confirmed = await talk(f.services, [tap("fix:GRV-00042")], midway.session);
  assert.equal(confirmed.session.stage, "confirm");
  const noted = await talk(f.services, [tap("unfixed:GRV-00042"), "still broken"], midway.session);
  assert.equal(noted.session.stage, "confirm");
  const dropped = await talk(f.services, [tap("unfixed:GRV-00042"), tap("unfixed:GRV-00042"), "cancel"], midway.session);
  assert.equal(dropped.session.stage, "confirm");
});

test("a private report shows no problem type in the status list", async () => {
  const f = tracking({ protected: true, department: null });
  const { replies } = await talk(f.services, [...filedOne, "status"]);
  assert.match(replies[0]!.text, /GRV-00042/);
  assert.doesNotMatch(replies[0]!.text, /Potholes/);
});

test("a disputed result is not asked about again", async () => {
  const f = tracking({ stage: "RESPONSE", disputed: true });
  const { replies } = await talk(f.services, [...filedOne, "status"]);
  assert.equal(replies.length, 1);
});

test("a new citizen's early photo survives sign-up", async () => {
  const f = fake({ complete: false });
  const { session } = await talk(f.services,
    [snap("11"), tap("lang:en"), "Asha Pawar", "Vazirabad", "House 12, main road"]);
  assert.equal(session.stage, "describe");
  assert.deepEqual(session.photos?.map((p) => p.media), ["11"]);
});

/** The chat up to "Check your report" for a pothole in Vazirabad. */
const draftPothole = (services: Services) =>
  talk(services, ["hi", tap("lang:en"), "There is a big pothole on the road", "Vazirabad", tap("opt:2"), "Several families"]);

test("an open report of the same problem is offered before another is filed", async () => {
  const f = fake();
  const added: { report: string; note: string }[] = [];
  const services: Services = {
    ...f.services,
    openOwn: async () => [{ report: "GRV-00007", filed: "2026-12-30" }],
    addToOwn: async (report, { note }) => { added.push({ report, note }); },
  };
  const summary = await draftPothole(services);
  assert.match(summary.last.text, /already have an open report.*\n?.*GRV-00007/);
  assert.deepEqual(summary.last.buttons!.map((b) => b.id), ["addto:GRV-00007", "send", "cancel"]);
  assert.ok(summary.last.buttons!.every((b) => b.title.length <= 20));

  const merged = await talk(services, [tap("addto:GRV-00007")], summary.session);
  assert.match(merged.last.text, /Added to GRV-00007/);
  assert.equal(added[0]!.report, "GRV-00007");
  assert.match(added[0]!.note, /big pothole/);
  assert.equal(f.filed.length, 0, "no second report");
  assert.equal(merged.session.text, "", "the draft is cleared");

  const separate = await talk(services, [tap("send")], summary.session);
  assert.match(separate.last.text, /GRV-00042/);
  assert.equal(f.filed.length, 1);
});

test("a failed lookup or addition never stops the report", async () => {
  const f = fake();
  const quiet = await draftPothole({ ...f.services, openOwn: async () => { throw new Error("down"); } });
  assert.deepEqual(quiet.last.buttons!.map((b) => b.id), ["send", "edit", "cancel"]);

  const services: Services = {
    ...f.services,
    openOwn: async () => [{ report: "GRV-00007", filed: "2026-12-30" }],
    addToOwn: async () => { throw new Error("closed"); },
  };
  const summary = await draftPothole(services);
  const failed = await talk(services, [tap("addto:GRV-00007")], summary.session);
  assert.match(failed.last.text, /new report/);
  await talk(services, [tap("send")], failed.session);
  assert.equal(f.filed.length, 1);
});

test("each typed hello asks the language again, then what happened", async () => {
  const f = fake();
  const first = await talk(f.services, ["hi", tap("lang:en")]);
  const back = await talk(f.services, ["hi"], first.session);
  assert.deepEqual(back.last.buttons?.map((b) => b.id), ["lang:mr", "lang:hi", "lang:en"]);
  const asked = await talk(f.services, [tap("lang:hi")], back.session);
  assert.equal(asked.session.lang, "hi");
  assert.equal(asked.session.stage, "describe");

  // A half-written report is not interrupted.
  const writing = await talk(f.services, ["pothole near Vazirabad"], asked.session);
  const still = await talk(f.services, ["hi"], writing.session);
  assert.equal(still.session.lang, "hi");
  assert.notEqual(still.session.stage, "language");
});
