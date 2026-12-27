import { z } from "zod";
import { getSupabaseAdmin } from "@/lib/db/supabase";
import { completionBlockers } from "@/lib/engines/capture";

function runtimeValue(key: string) {
  return process.env[key];
}
export function localTraining() {
  return (
    process.env.RESOLUTION_TRAINING === "local" &&
    /^http:\/\/127\.0\.0\.1:\d+$/.test(runtimeValue("NEXT_PUBLIC_SUPABASE_URL") ?? "")
  );
}
export function hostedDemo() {
  return (
    process.env.RESOLUTION_TRAINING === "hosted-demo" &&
    process.env.NIVARAN_HOSTED_DEMO === "true"
  );
}
export function training() {
  return localTraining() || hostedDemo();
}
export function resolutionEnabled() {
  return process.env.RESOLUTION_ENABLED === "true";
}
export function resolutionCookieSecure(request: Request, demo: boolean) {
  const forwarded = request.headers
    .get("x-forwarded-proto")
    ?.split(",")[0]
    ?.trim()
    .toLowerCase();
  const https = forwarded === "https";
  let secureUrl = false;
  try {
    secureUrl = new URL(request.url).protocol === "https:";
  } catch {
    // Fall through to the production default below.
  }
  if (https || secureUrl) return true;
  // Preserve Secure cookies for production staff auth behind a TLS proxy that
  // omits X-Forwarded-Proto. Hosted demo needs plain HTTP to work only until
  // a domain/ACM certificate exists; HTTPS requests still get Secure cookies.
  return !demo && process.env.NODE_ENV === "production";
}
export async function resolutionRpc(auth: string, op: string, input: Record<string, unknown>) {
  const { data, error } = await getSupabaseAdmin().rpc("resolution_workspace", {
    p_auth: auth,
    p_op: op,
    p_input: input,
  });
  if (error) throw error;
  return data;
}
/** A repair photo and the facts read from it are saved in one transaction. */
export async function resolutionPhoto(auth: string, input: Record<string, unknown>) {
  const { data, error } = await getSupabaseAdmin().rpc("resolution_photo", { p_auth: auth, p_input: input });
  if (error) throw error;
  return data;
}
/** Why this case's repair photos cannot complete it, whatever note the officer writes. */
export async function proofBlockers(auth: string, report: string): Promise<string[]> {
  const { data, error } = await getSupabaseAdmin().rpc("evidence_check", {
    p_auth: auth,
    p_op: "view",
    p_input: { report },
  });
  // Protected reports have no evidence view; the database still decides who may complete them.
  if (error?.code === "42501") return [];
  if (error) throw error;
  return completionBlockers(data.photos);
}
const report = z.string().regex(/^GRV-\d{5,}$/);
const key = z.uuid();
const note = z.string().trim().max(800).optional();
const membership = z.uuid();
const common = { report, key, revision: z.int().nonnegative(), note };
const siteProof = z
  .strictObject({
    consent: z.literal(true),
    capturedAt: z.iso.datetime().optional(),
    photo: z
      .string()
      .max(2300000)
      .regex(/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/)
      .optional(),
    landmark: z.string().trim().min(1).max(160).optional(),
    latitude: z.number().min(-90).max(90).optional(),
    longitude: z.number().min(-180).max(180).optional(),
    source: z.enum(["photo", "device", "manual"]).optional(),
    accuracy: z.number().nonnegative().optional(),
  })
  .refine(
    (v) =>
      !!(v.photo || v.landmark || v.source) &&
      (v.latitude !== undefined) === !!v.source &&
      (v.longitude !== undefined) === !!v.source &&
      (v.source !== "photo" || !!v.photo),
  );
const clip=z.string().max(4000100).regex(/^data:video\/(mp4|webm);base64,[A-Za-z0-9+/]+=*$/).refine(src=>{
 const bytes=Buffer.from(src.slice(src.indexOf(",")+1),"base64");
 if(bytes.length<32||bytes.length>3000000)return false;
 return src.startsWith("data:video/mp4")?bytes.toString("ascii",4,8)==="ftyp":
   bytes.readUInt32BE(0)===0x1a45dfa3&&bytes.subarray(0,128).includes("webm");
});
const assessmentInput=z.strictObject({state:z.enum(["related","uncertain","mismatch"]),reason:z.string().min(1).max(280),signature:z.string().regex(/^[a-f0-9]{64}$/)});
const frame=z.string().max(2000000).regex(/^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/);
const attachments=z.array(z.strictObject({checkedFor:z.string().max(5100).optional(),assessment:assessmentInput.optional(),src:z.union([clip,z.string().max(2000000).regex(/^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/)]),share:z.boolean()})).max(7).refine(a=>{
 const n=a.filter(i=>i.src.startsWith("data:video")).length;
 return n<=2&&a.length-n<=5;
});
const enroll = {
  dialogue:z.array(z.strictObject({speaker:z.enum(["citizen","assistant"]),body:z.string().max(5000),at:z.iso.datetime(),via:z.enum(["text","voice","prompt"])})).max(60).optional(),
  attachments:attachments.optional(),
  observed: z.iso.datetime({ offset: true }).optional(),
  origin: report.optional(),
  siteProof: siteProof.optional(),
};
const staffScope={report,revision:z.int().nonnegative(),member:membership,language:z.enum(["mr","hi","en"])};
const question=z.string().trim().min(1).max(500);
export const resolutionRequest = z.discriminatedUnion("op", [
  z.strictObject({op:z.literal("staff_chat"),...staffScope,brief:z.boolean().optional(),question,history:z.array(question).max(3)}),
  z.strictObject({op:z.literal("staff_voice"),...staffScope,
    audio:z.string().max(6000000).regex(/^data:audio\/(webm|ogg|mp4)(;codecs=opus)?;base64,[A-Za-z0-9+/]+={0,2}$/i)}),
  z.strictObject({op:z.literal("draft"),description:z.string().trim().min(1).max(5000),conversation:z.strictObject({language:z.enum(["en","mr","hi"]),previous:z.string().max(400)}).optional(),notices:z.literal(true).optional(),visual:z.strictObject({category:z.string().regex(/^C\d{3}$/),src:z.union([frame,clip]),language:z.enum(["en","hi","mr"])}).optional()}),
  z.strictObject({op:z.literal("mine"),report}),
  z.strictObject({op:z.literal("interest"),id:z.uuid(),kind:z.enum(["follow","affected"]),enabled:z.boolean()}),
  z.strictObject({op:z.literal("community"),offset:z.int().nonnegative(),search:z.string().max(80),view:z.enum(["all","resolved","active","following"])}),
  z.strictObject({op:z.literal("dashboard"),history:z.boolean().optional()}),
  z.strictObject({ op: z.literal("site_view"), report }),
  z.strictObject({ op: z.literal("related"), report }),
  z.strictObject({ op: z.literal("additions"), report }),
  z.strictObject({ op: z.literal("checklist"), report }),
  z.strictObject({ op: z.literal("tick"), report, since: z.string().max(40), done: z.array(z.number().int().min(0).max(39)).max(40) }),
  z.strictObject({ op: z.literal("link"), report, other: report, decision: z.enum(["CONFIRMED", "REJECTED"]) }),
  z.strictObject({
    op: z.literal("export"),
    from: z.iso.date(),
    to: z.iso.date(),
    note: z.string().trim().min(4).max(200),
  }),
  z.strictObject({
    op: z.literal("provision"),
    action: z.enum(["ISSUE", "ROTATE"]),
    person: z.string().trim().min(3).max(80).optional(),
    role: z.enum(["department", "worker", "officer"]).optional(),
    department: z
      .string()
      .regex(/^D\d{3}$/)
      .optional(),
    member: membership.optional(),
    days: z.int().min(1).max(365),
    note: z.string().trim().min(4).max(200),
  }),
  z.strictObject({
    op: z.literal("outcomes"),
    from: z.iso.date(),
    to: z.iso.date(),
    source: z.enum(["LIVE", "SYNTHETIC_DEMO"]),
    department: z
      .string()
      .regex(/^D\d{3}$/)
      .optional(),
    category: z
      .string()
      .regex(/^C\d{3}$/)
      .optional(),
  }),
  z.strictObject({ op: z.literal("tasks"), report: report.optional() }),
  z.strictObject({
    op: z.literal("task"),
    ...common,
    action: z.enum(["ADD", "START", "BLOCK", "SUBMIT", "RETURN", "APPROVE", "REASSIGN"]),
    task: z.uuid().optional(),
    worker: membership.optional(),
    title: z.string().trim().min(2).max(150).optional(),
    minutes: z.int().min(1).max(1440).optional(),
  }),
  z.strictObject({
    op: z.literal("login"),
    member: membership,
    credential: z.string().max(128).optional(),
  }),
  z.strictObject({ op: z.literal("logout") }),
  z.strictObject({ op: z.literal("switch"), member: membership }),
  z.strictObject({
    op: z.literal("admin"),
    action: z.enum(["ENABLE", "REVOKE"]),
    member: membership,
  }),
  z.strictObject({ op: z.literal("signin"), username: z.string().trim().min(1).max(32), password: z.string().min(1).max(72) }),
  // The database decides who may do each of these, from the signed-in session.
  z.strictObject({
    op: z.literal("account"),
    action: z.enum(["mine", "change", "list", "create", "reset"]),
    current: z.string().max(72).optional(),
    password: z.string().min(8).max(72).optional(),
    username: z.string().trim().toLowerCase().regex(/^[a-z0-9][a-z0-9._-]{2,31}$/).optional(),
    person: z.string().trim().min(3).max(80).optional(),
    role: z.enum(["officer", "department", "worker"]).optional(),
    department: z.string().regex(/^D\d{3}$/).optional(),
    member: membership.optional(),
  }),
  z.strictObject({
    op: z.literal("policy"),
    action: z.enum(["PROPOSE", "PUBLISH"]),
    hours: z.int().min(24).max(720),
  }),
  z.strictObject({
    op: z.literal("list"),
    offset: z.int().nonnegative().max(100000),
    limit: z.union([z.literal(10), z.literal(25), z.literal(50), z.literal(100)]),
    filter: z.string().max(30),
    search: z.string().max(60),
  }),
  z.strictObject({
    op: z.literal("subscribe"),
    report,
    email: z.union([z.literal(""), z.email().max(160)]),
    phone: z.union([z.literal(""), z.string().regex(/^[6-9][0-9]{9}$/)]),
    consent: z.literal(true),
  }),
  z.strictObject({
    op: z.literal("demo_intake"),
    confirmed: z.literal(true),
    description: z.string().trim().min(5).max(2000),
    category: z.string().regex(/^C\d{3}$/),
    language: z.enum(["mr","hi","en"]).optional(),
    protect: z.boolean().optional(),
    key,
    ...enroll,
  }),
  z.strictObject({
    op: z.literal("enroll"),
    report,
    category: z
      .string()
      .regex(/^C\d{3}$/)
      .optional(),
    ...enroll,
  }),
  z.strictObject({ op: z.literal("comparison"), report }),
  z.strictObject({ op: z.literal("track"), report }),
  z.strictObject({
    op: z.literal("respond"),
    attachments:attachments.optional(),
    ...common,
    action: z.enum(["READ", "CONFIRM", "DISPUTE", "APPEAL", "CLARIFY"]),
  }),
  z.strictObject({ op: z.literal("image"), report, image: z.uuid() }),
  z.strictObject({
    op: z.literal("command"),
    clip:clip.optional(),exception:z.string().trim().min(5).max(200).optional(),
    category:z.string().regex(/^C\d{3}$/).optional(),
    ...common,
    action: z.enum([
      "CHECK",
      "ASK",
      "ASSIGN",
      "VERIFY","UPHOLD",
      "REWORK",
      "REINSPECT",
      "ADMIN_CLOSE",
      "ACCEPT",
      "RETURN",
      "ALLOCATE",
      "QUALITY_OK",
      "SEND_BACK",
      "START",
      "BLOCK",
      "SUBMIT",
      "ESCALATE",
      "PHOTO","REMOVE_PHOTO",
    ]),
    hours: z.union([z.literal(48), z.literal(168)]).optional(),
    outcome: z.enum(["CLEAN", "DIRTY", "UNKNOWN", "MISSED"]).optional(),
    department: z
      .string()
      .regex(/^D\d{3}$/)
      .optional(),
    worker: membership.optional(),
    site: z.string().trim().min(2).max(100).optional(),
    relation: z.enum(["NEW", "SHARE", "RECUR", "REINSPECT"]).optional(),
    masks:z.record(z.uuid(),z.array(z.tuple([z.number().min(0).max(1),z.number().min(0).max(1)])).max(40)).optional(),
    proofId:z.uuid().optional(),
    publish:z.boolean().optional(),
    release: z.array(z.uuid()).max(2).optional(),
    capturedAt: z.iso.datetime().optional(),
    live: z.boolean().optional(),
    device: z
      .strictObject({
        latitude: z.number().min(-90).max(90),
        longitude: z.number().min(-180).max(180),
        accuracy: z.number().nonnegative(),
      })
      .optional(),
    kind: z.enum(["before", "after"]).optional(),
    image: z
      .string()
      .regex(/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/)
      .optional(),
  }),
]);
