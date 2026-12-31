/**
 * The chat's side of the database and the model: who the phone belongs to, where
 * the chat has got to, and filing a report through the portal's own steps.
 */
import { createHmac, randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { runPreLlmSafetyScreen } from "@/lib/ai/safety";
import { flagInjection } from "@/lib/ai/injection-log";
import { digest } from "@/lib/auth/receipt";
import { redactTurns } from "@/lib/engines/dialogue";
import { logEvent } from "@/lib/observability/logger";
import { createGrievanceRequestSchema } from "@/lib/schemas";
import { createIntake } from "@/lib/services/intake";
import { addToOwnReport, openOwnReports } from "@/lib/services/own-reports";
import { visualReview } from "@/lib/services/visual-review";
import { newSession, type Filing, type Services, type Session } from "./conversation";
import type { CaseHistory, CitizenAction, FiledRef, RepairPhoto, Tracked } from "./status";
import { downloadMedia, type Env, type Fetcher } from "./whatsapp";

/** Runs the portal's analysis on a saved report. */
export type Analyze = (grievanceId: string, category: string) => Promise<void>;

/** Turns a voice note into text, or null when it cannot. */
export type Transcribe = (
  audio: Blob,
  languageCode: string,
  /** Whose speech allowance this uses. */
  caller?: string,
) => Promise<{ text: string; protected: boolean } | null>;

export interface BotDeps {
  db: SupabaseClient;
  env: Env;
  analyze: Analyze;
  transcribe: Transcribe;
  fetcher?: Fetcher;
}

const keyed = (env: Env, value: string) =>
  createHmac("sha256", env.BOT_RECEIPT_KEY!).update(value).digest("hex");

export async function loadSession(db: SupabaseClient, env: Env, phone: string): Promise<Session> {
  const { data, error } = await db.from("bot_sessions").select("state").eq("owner", keyed(env, "chat:" + phone)).maybeSingle();
  if (error) throw error;
  return (data?.state as Session | undefined) ?? newSession();
}

export async function saveSession(db: SupabaseClient, env: Env, phone: string, state: Session): Promise<void> {
  const { error } = await db.from("bot_sessions")
    .upsert({ owner: keyed(env, "chat:" + phone), state, updated_at: new Date().toISOString() });
  if (error) throw error;
}

/**
 * The citizen account for a number. WhatsApp has proven the number, so it counts
 * as phone sign-in: the same account the portal would give that phone.
 */
export async function citizenByPhone(db: SupabaseClient, phone: string): Promise<string> {
  const PAGE = 1000;
  for (let page = 1; ; page++) {
    const { data, error } = await db.auth.admin.listUsers({ page, perPage: PAGE });
    if (error) throw error;
    const user = data.users.find((u) => u.phone?.replace(/^\+/, "") === phone);
    if (user) {
      if (!user.phone_confirmed_at) await db.auth.admin.updateUserById(user.id, { phone_confirm: true });
      return user.id;
    }
    if (data.users.length < PAGE) break;
  }
  const { data, error } = await db.auth.admin.createUser({ phone, phone_confirm: true, app_metadata: { source: "whatsapp" } });
  if (error || !data.user) throw error ?? new Error("Account not created");
  return data.user.id;
}

/** A photo as the portal stores it: at most 1200px, location and camera data removed. */
async function loadPhoto(media: string, env: Env, fetcher?: Fetcher): Promise<string> {
  const file = await downloadMedia(media, env, fetcher);
  const sharp = (await import("sharp")).default;
  const jpeg = await sharp(Buffer.from(await file.arrayBuffer()), { limitInputPixels: 16_000_000 })
    .rotate()
    .resize(1200, 1200, { fit: "inside", withoutEnlargement: true })
    .jpeg({ quality: 80 })
    .toBuffer();
  return "data:image/jpeg;base64," + jpeg.toString("base64");
}

async function categoryRows(db: SupabaseClient) {
  const { data, error } = await db.from("category_master").select("*").order("category_id");
  if (error || !data?.length) throw error ?? new Error("Category list unavailable");
  return data as { category_id: string; subcategory: string; sensitive: boolean; identity_hiding: boolean }[];
}

/**
 * Saves, analyses and hands one report to the officer queue. A retry with the
 * same key finds the same report and carries on from where it stopped.
 */
export async function fileReport(
  deps: BotDeps, actor: string, phone: string, filing: Filing,
): Promise<{ report: string; droppedPhotos?: boolean; alerts?: boolean }> {
  const { db, env } = deps;
  // Fetched first, so a failed download leaves nothing half-filed.
  const photos = await Promise.all((filing.photos ?? []).map((media) => loadPhoto(media, env, deps.fetcher)));
  // Derived, not stored: the same draft always has the same receipt code.
  const secret = keyed(env, `receipt:${actor}:${filing.key}`);
  const input = createGrievanceRequestSchema.parse({
    complaint_text: filing.text,
    language: filing.language,
    broad_location_taluka: filing.taluka,
    broad_location_locality: filing.locality,
  });
  const created = await createIntake(db, {
    actor, idempotencyKey: filing.key, input, receipt: secret, protectedDictation: filing.protectedDictation,
  });
  if (created.error || !created.data) throw created.error ?? new Error("Report not saved");
  const report = String(created.data.grievance_id);

  if (created.data.workflow_stage === "ANALYSIS_PENDING") await deps.analyze(report, filing.category);

  const { data: row, error } = await db.from("grievances")
    .select("category_id,status,sensitive,identity_hiding").eq("grievance_id", report).maybeSingle();
  if (error || !row) throw error ?? new Error("Report not found");

  // An answered or closed report has nothing for an officer to pick up.
  const enrolls = env.RESOLUTION_ENABLED === "true" && row.status !== "Resolved" && row.status !== "Closed";
  if (enrolls) {
    const dialogue = redactTurns(filing.turns);
    const enrolled = await db.rpc("resolution_workspace", {
      p_auth: digest(secret),
      // Without a category from analysis, the citizen's choice settles it.
      p_op: row.category_id ? "enroll" : "finalize",
      p_input: {
        report,
        residentId: actor,
        ...(row.category_id ? {} : { category: filing.category }),
        ...(dialogue.length ? { dialogue } : {}),
        // As on the portal: not shared with the field team; the officer sees the AI check.
        ...(photos.length ? {
          attachments: photos.map((src) => ({ src, share: false })),
          assessments: photos.map((_, i) => filing.photoChecks?.[i] ?? { state: "unchecked", reason: "Manual review" }),
        } : {}),
      },
    });
    if (enrolled.error) throw enrolled.error;
    await flagInjection(db, report, "follow_up", filing.turns.filter((t) => t.speaker === "citizen").map((t) => t.body));
  }

  // Listed under "My cases" when the citizen signs in on the website with this phone.
  const listed = await db.rpc("save_citizen_case", { p_owner: actor, p_case: report, p_digest: digest(secret) });
  if (listed.error) logEvent("warn", "whatsapp.case.not_listed", { code: listed.error.code });

  // Later notices reach this phone. Refused for protected reports, which get none.
  const contact = await db.rpc("save_contact", { p_id: report, p_hash: digest(secret), p_email: "", p_phone: phone });
  if (contact.error && contact.error.code !== "42501") {
    logEvent("warn", "whatsapp.contact.not_saved", { code: contact.error.code });
  }
  // The database keeps no files for protected reports.
  const droppedPhotos = photos.length > 0 && (!enrolls || row.sensitive || row.identity_hiding);
  return { report, ...(droppedPhotos ? { droppedPhotos } : {}), ...(contact.error ? {} : { alerts: true }) };
}

/** What the database needs to see to accept that this chat may act on a report. */
const receiptAuth = (env: Env, actor: string, ref: FiledRef) =>
  ref.auth ?? digest(keyed(env, `receipt:${actor}:${ref.key}`));

type Reader = Pick<BotDeps, "db" | "env">;

/** The portal's tracking view of one report, or null before it reaches a desk. */
export async function trackReport(deps: Reader, actor: string, ref: FiledRef): Promise<(Tracked & { revision: number; delivered?: string | null }) | null> {
  const { data, error } = await deps.db.rpc("resolution_workspace", {
    p_auth: receiptAuth(deps.env, actor, ref), p_op: "track", p_input: { report: ref.report },
  });
  if (error) {
    logEvent("warn", "whatsapp.status.unavailable", { code: error.code });
    return null;
  }
  return data;
}

/** Confirms, disputes, appeals or answers, exactly as the portal's buttons do. */
export async function respondToOfficer(deps: BotDeps, actor: string, ref: FiledRef, action: CitizenAction, note?: string): Promise<void> {
  const send = async (act: string, revision: number) => {
    const { error } = await deps.db.rpc("resolution_workspace", {
      p_auth: receiptAuth(deps.env, actor, ref),
      p_op: "respond",
      p_input: { report: ref.report, action: act, revision, key: randomUUID(), ...(note ? { note } : {}) },
    });
    if (error) throw error;
  };
  let row = await trackReport(deps, actor, ref);
  if (!row) throw new Error("Report not found");
  // The reply must be marked as received before it can be confirmed.
  if (row.stage === "RESPONSE" && !row.delivered) {
    await send("READ", row.revision);
    row = await trackReport(deps, actor, ref);
    if (!row) throw new Error("Report not found");
  }
  await send(action, row.revision);
  if (note) await flagInjection(deps.db, ref.report, "follow_up", [note]);
}

/** Escalations and the rating already given; empty when they cannot be read. */
export async function reportHistory(deps: Reader, actor: string, ref: FiledRef): Promise<CaseHistory> {
  const p_auth = receiptAuth(deps.env, actor, ref);
  const input = { p_auth, p_input: { report: ref.report } };
  const [escalation, view] = await Promise.all([
    deps.db.rpc("escalation_check", { ...input, p_op: "mine" }),
    deps.db.rpc("citizen_case_action", { ...input, p_op: "view" }),
  ]);
  return {
    escalations: (escalation.data as { steps?: CaseHistory["escalations"] } | null)?.steps ?? [],
    rating: (view.data as { rating?: number | null } | null)?.rating ?? null,
  };
}

/** The before and after photos the officer released, as on the portal. */
export async function repairPhotos(deps: Reader, actor: string, ref: FiledRef): Promise<RepairPhoto[]> {
  const { data, error } = await deps.db.rpc("resolution_workspace", {
    p_auth: receiptAuth(deps.env, actor, ref), p_op: "comparison", p_input: { report: ref.report },
  });
  if (error) {
    logEvent("warn", "whatsapp.photos.unavailable", { code: error.code });
    return [];
  }
  return (data as { photos?: RepairPhoto[] } | null)?.photos ?? [];
}

/** Adding details, rating and updates, each proven by the receipt code. */
async function caseAction(
  deps: Reader, actor: string, ref: FiledRef, op: "add" | "rate" | "alerts", input: Record<string, unknown>,
): Promise<void> {
  const { error } = await deps.db.rpc("citizen_case_action", {
    p_auth: receiptAuth(deps.env, actor, ref), p_op: op, p_input: { report: ref.report, ...input },
  });
  if (error) {
    logEvent("warn", "whatsapp.case.action_failed", { op, code: error.code });
    throw error;
  }
}

/** A website report this chat may follow. Only the hash of its code is kept. */
export async function linkReport(deps: Reader, actor: string, report: string, code: string): Promise<FiledRef | null> {
  const ref: FiledRef = { report, auth: digest(code) };
  if (!(await trackReport(deps, actor, ref))) return null;
  const { data } = await deps.db.rpc("citizen_case_action", { p_auth: ref.auth, p_op: "view", p_input: { report } });
  const category = (data as { category?: string | null } | null)?.category;
  return category ? { ...ref, category } : ref;
}

export function citizenServices(deps: BotDeps, actor: string, phone: string): Services {
  const { db, env } = deps;
  const account = async (input: Record<string, unknown>) => {
    const { data, error } = await db.rpc("citizen_account", { p_actor: actor, p_input: input });
    if (error) throw error;
    return data as { complete?: boolean } | null;
  };
  return {
    hasProfile: async () => !!(await account({ op: "read" }))?.complete,
    saveProfile: async (profile) => {
      await account({ op: "profile", ...profile, phone: phone.slice(2), avatar: null });
    },
    categories: async () => (await categoryRows(db)).map((c) => ({ id: c.category_id, name: c.subcategory })),
    draft: async (text, language, previous) => {
      const screen = runPreLlmSafetyScreen(text);
      if (!env.GEMINI_API_KEY || screen.pre_screen_sensitive || screen.prompt_injection_detected) return null;
      try {
        const master = await categoryRows(db);
        const { converse } = await import("@/lib/services/gemini-intake");
        const answer = await converse(text, language, master, AbortSignal.timeout(25_000), previous);
        return "issues" in answer ? answer : null;
      } catch (error) {
        logEvent("warn", "whatsapp.draft.unavailable", { error: error instanceof Error ? error.name : "unknown" });
        return null;
      }
    },
    track: (ref) => trackReport(deps, actor, ref),
    respond: (ref, action, note) => respondToOfficer(deps, actor, ref, action, note),
    history: (ref) => reportHistory(deps, actor, ref),
    photos: (ref) => repairPhotos(deps, actor, ref),
    add: async (ref, { note, photo }) => {
      // Stored without the data: prefix, like the portal's repair photos.
      const image = photo ? (await loadPhoto(photo, env, deps.fetcher)).split(",")[1] : undefined;
      await caseAction(deps, actor, ref, "add", { ...(note ? { note } : {}), ...(image ? { photo: image } : {}) });
      if (note) await flagInjection(db, ref.report, "follow_up", [note]);
    },
    rate: (ref, stars) => caseAction(deps, actor, ref, "rate", { stars }),
    alerts: (ref, on) => caseAction(deps, actor, ref, "alerts", { on, ...(on ? { phone } : {}) }),
    link: (report, code) => linkReport(deps, actor, report, code),
    openOwn: (place) => openOwnReports(db, actor, place),
    addToOwn: async (report, { note, photos }) => {
      // Stored without the data: prefix, like any other addition.
      const images = await Promise.all((photos ?? []).map(async (media) => (await loadPhoto(media, env, deps.fetcher)).split(",")[1]!));
      await addToOwnReport(db, actor, report, { note, photos: images });
    },
    checkPhoto: async (media, category, text, language) => {
      try {
        const name = (await categoryRows(db)).find((c) => c.category_id === category)?.subcategory ?? category;
        // The portal's own photo check, with Google's Gemini vision.
        const result = await visualReview(category, name, await loadPhoto(media, env, deps.fetcher), language, text);
        return result ? { state: result.state, reason: result.reason } : null;
      } catch (error) {
        logEvent("warn", "whatsapp.photo.unchecked", { error: error instanceof Error ? error.name : "unknown" });
        return null;
      }
    },
    file: async (filing) => {
      try {
        return await fileReport(deps, actor, phone, filing);
      } catch (error) {
        const detail = error as { code?: unknown; message?: unknown };
        logEvent("warn", "whatsapp.file.failed", { code: detail?.code, error: String(detail?.message ?? "unknown") });
        throw error;
      }
    },
    transcribe: async (media, language) => {
      try {
        return await deps.transcribe(await downloadMedia(media, env, deps.fetcher), `${language}-IN`, `bot:${actor}`);
      } catch (error) {
        logEvent("warn", "whatsapp.voice.failed", { error: error instanceof Error ? error.message : "unknown" });
        return null;
      }
    },
  };
}

/**
 * The portal's voice route, called directly: same length limit, speech service,
 * local place names and privacy screen.
 */
export const portalTranscription: Transcribe = async (audio, languageCode, caller) => {
  const form = new FormData();
  form.append("file", audio, /webm|wav/.test(audio.type) ? `voice.${/webm|wav/.exec(audio.type)![0]}` : "voice.ogg");
  form.append("language_code", languageCode);
  form.append("refine", "1");
  const { POST } = await import("@/app/api/v1/intake/voice/route");
  // The route limits each caller; without this every bot user counts as one.
  const headers: Record<string, string> = caller ? { "x-real-ip": caller } : {};
  const response = await POST(new Request("http://localhost/api/v1/intake/voice", { method: "POST", headers, body: form }));
  if (!response.ok) {
    logEvent("warn", "whatsapp.voice.rejected", { status: response.status });
    return null;
  }
  const result = (await response.json()) as { transcript: string; draft?: string; protected?: boolean };
  const text = (result.draft ?? result.transcript).trim();
  return text ? { text, protected: !!result.protected } : null;
};

/** The portal's analysis, claimed and recovered the way its API route does it. */
export function portalAnalysis(db: SupabaseClient): Analyze {
  return async (grievanceId, category) => {
    const claim = randomUUID();
    const { data: claimed, error } = await db.from("grievances")
      .update({ workflow_stage: "ANALYZING", analysis_claim: claim, identity_hiding: true })
      .eq("grievance_id", grievanceId)
      .eq("workflow_stage", "ANALYSIS_PENDING")
      .select("grievance_id")
      .maybeSingle();
    if (error || !claimed) return;
    try {
      const { analyzeGrievancePipeline } = await import("@/lib/orchestrator/analyze");
      await analyzeGrievancePipeline({ grievanceId, claim, citizenCategory: category });
    } catch (cause) {
      logEvent("error", "whatsapp.analyze.failed", { grievance_id: grievanceId, error: cause });
      await db.from("grievances")
        .update({ workflow_stage: "FAILED_ANALYSIS", identity_hiding: true, analysis_claim: null })
        .eq("grievance_id", grievanceId)
        .eq("analysis_claim", claim)
        .eq("workflow_stage", "ANALYZING");
    }
  };
}
