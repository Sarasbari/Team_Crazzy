import {judgeOutcomes,staffDashboard,withHistory} from "@/lib/services/staff-dashboard";
import {withReportDates} from "@/lib/services/report-dates";
import {taskQueue} from "@/lib/engines/staff-queue";
import {redactTurns} from "@/lib/engines/dialogue";
import { citizenId } from "@/lib/auth/citizen";
import { getSupabaseAdmin } from "@/lib/db/supabase";
import { NextRequest, NextResponse } from "next/server";
import { randomBytes } from "node:crypto";
import { digest } from "@/lib/auth/receipt";
import { logEvent } from "@/lib/observability/logger";
import { enforceRateLimit, rejectOversizedBody } from "@/lib/http/guards";
import { runPreLlmSafetyScreen } from "@/lib/ai/safety";
import { flagInjection } from "@/lib/ai/injection-log";
import {
  proofBlockers,
  resolutionEnabled,
  resolutionPhoto,
  resolutionRequest,
  resolutionRpc,
  training,
} from "@/lib/services/resolution";

import {
  type LiveRole,
} from "@/lib/live-portals";
import { createLiveNoAuthSession } from "@/lib/live-no-auth-db";
import { portalSession } from "@/lib/auth/portal-session";

function applyStaffCookie(
  response:NextResponse,
  cookie:string,
  token:string,
  role:LiveRole|undefined,
  local:boolean,
  isLocalhost:boolean
){
  response.cookies.set(cookie,token,{
    httpOnly:true,
    secure:!local&&process.env.NODE_ENV==="production",
    sameSite:"strict",
    path:"/api/v1/resolution",
    maxAge:28800,
    // Omit Domain for 127.0.0.1 because browsers reject Domain=localhost on IP hosts.
    ...(role&&isLocalhost?{domain:"localhost"}:{}),
  });
}
async function mintLiveNoAuthSession(
  role:LiveRole,
  scope:(token:string)=>string,
  memberId?:string
){
  const token=randomBytes(32).toString("hex");
  const scoped=scope(token);
  const picked=await createLiveNoAuthSession(role,scoped,memberId);
  if(!picked)return null;
  return {member:picked,token,session:scoped};
}
/** What the citizen typed, before restricted turns are removed from the saved chat. */
const citizenTurns=(turns?:readonly {speaker:string;body:string}[])=>
  (turns??[]).filter(turn=>turn.speaker==="citizen").map(turn=>turn.body);
const reply = (data: unknown, status = 200) =>
  NextResponse.json(data, { status, headers: { "Cache-Control": "private, no-store" } });
export async function GET(request: NextRequest) {
  if (!resolutionEnabled()) return reply({ enabled: false, authenticated: false }, 200);
  const {session,role,cookie,scope,isLocalhost,noAuth}=portalSession(request);
  if(session&&/^[a-f0-9]{64}$/.test(session)){
    return reply({enabled:true,authenticated:true});
  }
  if(noAuth&&role){
    try{
      const minted=await mintLiveNoAuthSession(role,scope);
      if(minted){
        const response=reply({enabled:true,authenticated:true,autoAuth:true});
        applyStaffCookie(response,cookie,minted.token,role,false,isLocalhost);
        return response;
      }
      return reply({enabled:true,authenticated:false,noAuthError:true});
    }catch{
      return reply({enabled:true,authenticated:false,noAuthError:true});
    }
  }
  return reply({
    enabled: true,
    authenticated: false,
  });
}
export async function POST(request: NextRequest) {
  if (!resolutionEnabled()) return reply({}, 404);
  if (
    !request.headers.get("content-type")?.startsWith("application/json") ||
    (request.headers.has("origin") &&
      new URL(request.headers.get("origin")!).host !== request.headers.get("host"))
  )
    return reply({}, 403);
  const blocked =
    rejectOversizedBody(request, 21000000) ??
    enforceRateLimit(request, "resolution", { limit: 240, windowMs: 60000 });
  if (blocked) return blocked;
  let operation="unknown";
  try {
    const raw = await request.text();
    if (raw.length > 21000000) return reply({}, 413);
    const parsed = resolutionRequest.safeParse(JSON.parse(raw));
    if (!parsed.success) return reply({}, 422);
    const body = parsed.data;
    const { op, ...input } = body;
    operation=op;
    let params: Record<string, unknown> = { ...input };
    const local = training();
    const {session:existingSession,role,cookie,scope,isLocalhost,noAuth}=portalSession(request);
    let session=existingSession;
    let mintedToken:string|undefined;
    const respond=(data:unknown,status=200)=>{
      const response=reply(data,status);
      if(mintedToken)applyStaffCookie(response,cookie,mintedToken,role,local,isLocalhost);
      return response;
    };
    const citizenOps=["demo_intake","comparison","track","enroll","respond","subscribe"];
    if(noAuth&&role&&!session&&!["login","logout","draft","mine","interest","community",...citizenOps].includes(op)){
      const minted=await mintLiveNoAuthSession(role,scope);
      if(minted){
        session=minted.session;
        mintedToken=minted.token;
      }
    }
    if(role&&op==="switch"){
      if(!session)return respond({},401);
      const switched=await resolutionRpc(digest(session),"switch",{member:body.member});
      return respond(switched);
    }
    if(role&&op==="outcomes")params.source="LIVE";
    if(op==="draft"){
      if(body.notices){
        const residentId=local&&process.env.RESOLUTION_LOCAL_RESIDENT||await citizenId(getSupabaseAdmin(),request);
        if(!residentId)return reply({},401);
        return reply(await resolutionRpc("","evidence_notices",{residentId}));
      }
      const limited=enforceRateLimit(request,"draft",{limit:18,windowMs:60000});
      if(limited)return limited;
      if(!local && !await citizenId(getSupabaseAdmin(),request))return reply({},401);
      if(!process.env.GEMINI_API_KEY)return reply({},503);
      const screen=runPreLlmSafetyScreen(body.description);
      if(screen.pre_screen_sensitive||screen.prompt_injection_detected)return reply({manual:true});
      const {data,error}=await getSupabaseAdmin().from("category_master").select("*");
      if(error||!data?.length){logEvent("error","resolution.failed",{op,code:error?.code??null,error:"category list unavailable"});return reply({},503)}
      if(body.conversation){
        const {converse}=await import("@/lib/services/gemini-intake");
        return reply(await converse(body.description,body.conversation.language,data,request.signal,body.conversation.previous));
      }
      if(body.visual){
        const {category,src,language}=body.visual;
        const entry=data.find(c=>c.category_id===category);
        if(!entry||entry.sensitive||entry.identity_hiding)return reply({manual:true});
        const {visualReview}=await import("@/lib/services/visual-review");
        return reply(await visualReview(category,entry.subcategory,src,language,body.description)??{manual:true});
      }
      const {runGeminiCall1}=await import("@/lib/ai/gemini");
      const {output}=await runGeminiCall1({normalizedText:body.description.normalize("NFKC"),
        categories:data,talukaHint:null,localityHint:null});
      const category=data.find(c=>c.category_id===output.category_id);
      if(!category||category.sensitive||category.identity_hiding||output.sensitive_signals.length)return reply({manual:true});
      return reply({category:category.category_id,place:[output.locality_extracted,output.taluka_extracted].filter(Boolean).join(", "),
        urgency:output.urgency_candidate,missing:output.missing_fields,confidence:output.confidence});
    }
    if(op==="mine"){
      const owner=await citizenId(getSupabaseAdmin(),request);
      if(!owner)return reply({},401);
      return reply(await resolutionRpc("",op,{...params,owner}));
    }
    if(op==="interest"||op==="community"){
      const owner=await citizenId(getSupabaseAdmin(),request);
      if(!owner&&op==="interest")return reply({},401);
      params.owner=owner;
    }
    if(op==="community"||op==="interest")params.source=local?"SYNTHETIC_DEMO":"LIVE";
    if(op==="community"||op==="interest")return reply(await resolutionRpc("",op,params));
    if (op === "login") {
      const limit = enforceRateLimit(request, "resolution-login", {
        limit: local && session ? 100 : 12,
        windowMs: 60000,
      });
      if (limit) return limit;
      let secret = body.credential;
      if (local) {
        const access = process.env.RESOLUTION_DEMO_ACCESS;
        if (!access || !/^[0-9]{8}$/.test(access)) return reply({}, 403);
        if (body.credential !== access) {
          if (body.credential || !session) return reply({}, 401);
          // A current, active training membership authorizes a change of persona.
          await resolutionRpc(digest(session), "list", {
            filter: "all",
            offset: 0,
            limit: 10,
            search: "",
          });
        }
        const codes = JSON.parse(process.env.RESOLUTION_CODES ?? "{}");
        secret = Object.hasOwn(codes, body.member) ? codes[body.member] : undefined;
      } else if (noAuth && role && !body.credential) {
        const minted = await mintLiveNoAuthSession(role, scope, body.member);
        if (!minted) return reply({}, 403);
        if (session) await resolutionRpc(digest(session), "logout", {});
        const response = reply({ role: minted.member.role });
        applyStaffCookie(response, cookie, minted.token, role, local, isLocalhost);
        return response;
      }
      if (typeof secret !== "string" || secret.length < 32) return reply({}, 401);
      const token = randomBytes(32).toString("hex");
      const data = await resolutionRpc(digest(secret), op, {
        member: body.member,
        session: digest(scope(token)),
      });
      if (session) await resolutionRpc(digest(session), "logout", {});
      const response = reply(data);
      applyStaffCookie(response, cookie, token, role, local, isLocalhost);
      return response;
    }
    if (op === "logout") {
      if (session) await resolutionRpc(digest(session), op, {});
      const response = reply({});
      response.cookies.set(cookie, "", { path: "/api/v1/resolution", maxAge: 0,...(role&&isLocalhost?{domain:"localhost"}:{}) });
      return response;
    }
    const citizen = citizenOps.includes(op);
    const secret = citizen ? request.headers.get("x-receipt-token") : session;
    if (!secret || !/^[a-f0-9]{64}$/.test(secret)) return reply({}, 401);
    if(body.op==="subscribe"){
      const limited=enforceRateLimit(request,"subscribe",{limit:6,windowMs:60000});
      if(limited)return limited;
      const {data,error}=await getSupabaseAdmin().rpc("save_contact",{p_id:body.report,p_hash:digest(secret),
        p_email:body.email,p_phone:body.phone?"91"+body.phone:""});
      if(error)throw error;
      const {deliverCitizenMessages}=await import("@/lib/services/citizen-delivery");
      await deliverCitizenMessages();
      return respond(data);
    }
    if(op==="staff_chat"||op==="staff_voice"){
      const limited=enforceRateLimit(request,op,{limit:18,windowMs:60000});
      if(limited)return limited;
      const {authorizeCase,staffChat}=await import("@/lib/services/staff-assistant");
      const read=async()=>{
        const desk=await resolutionRpc(digest(secret),"list",{filter:"all",offset:0,limit:10,search:body.report});
        return {desk,row:authorizeCase(desk,body)};
      };
      const {desk,row}=await read();
      if(op==="staff_voice"){
        const [header,encoded]=body.audio.split(",");
        const mime=header!.slice(5).split(";")[0]!;
        const form=new FormData();
        form.append("file",new Blob([new Uint8Array(Buffer.from(encoded!,"base64"))],{type:mime}),"staff."+mime.split("/")[1]);
        form.append("language_code",body.language+"-IN");
        const {POST:transcribe}=await import("../intake/voice/route");
        const response=await transcribe(new Request(request.url,{method:"POST",body:form,signal:request.signal}));
        if(!response.ok)return reply({},response.status);
        await read();
        return reply({transcript:(await response.json()).transcript});
      }
      if(body.brief){
        if(desk.role!=="officer"||!row.dialogue?.length)return reply({},403);
        const {officerBrief}=await import("@/lib/services/gemini-intake");
        const result=await officerBrief(row,body.language,request.signal);
        const current=await read();
        if(current.desk.role!=="officer"||!current.row.dialogue?.length)return reply({},403);
        return result?reply(result):reply({},503);
      }
      const answer=await staffChat(desk,row,body,request.signal);
      if(!answer)return reply({},503);
      const current=await read();
      if(current.desk.role!==desk.role)return reply({},403);
      return reply(answer);
    }
    if(body.op==="related"||body.op==="link"){
      const {relatedDetail,reviewMatch}=await import("@/lib/services/related-reports");
      return respond(body.op==="related"
        ?await relatedDetail(digest(secret),body.report)
        :await reviewMatch(digest(secret),body.report,body.other,body.decision));
    }
    if(body.op==="checklist"||body.op==="tick"){
      const {readChecklist,saveChecklist}=await import("@/lib/services/work-checklist");
      return respond(body.op==="checklist"
        ?await readChecklist(digest(secret),body.report)
        :await saveChecklist(digest(secret),body.report,body.since,body.done));
    }
    if (op === "provision") {
      const code = randomBytes(32).toString("hex");
      const result = await resolutionRpc(digest(secret), op, {
        ...params,
        credential: digest(code),
      });
      return reply({ ...result, code });
    }
    if(op==="demo_intake"||op==="enroll"){
      const actor=local&&op==="demo_intake"&&process.env.RESOLUTION_LOCAL_RESIDENT || await citizenId(getSupabaseAdmin(),request);
      if(!actor)return reply({},401);
      params.residentId=actor;
      if(body.dialogue)params.dialogue=redactTurns(body.dialogue);
      if(body.attachments?.length){
        const {verifyAssessment}=await import("@/lib/services/visual-review");
        const description=op==="demo_intake"?body.description:
          (await getSupabaseAdmin().from("grievances").select("complaint_text").eq("grievance_id",body.report).eq("receipt_hash",digest(secret)).maybeSingle()).data?.complaint_text;
        params.assessments=body.attachments.map(item=>verifyAssessment(body.category??"",item.src,item.assessment,description??""));
        params.attachments=body.attachments.map(({src,share})=>({src,share}));
      }
    }
    // A gallery file can be an old or edited picture: work proof comes from the camera only.
    if(body.op==="command"&&body.action==="PHOTO"&&!body.live)return reply({},422);
    if(body.op==="command"&&body.action==="VERIFY"){
      const blockers=await proofBlockers(digest(secret),body.report);
      if(blockers.length)return reply({blockers},422);
    }
    if(op==="command"&&["VERIFY","UPHOLD"].includes(body.action)&&!body.note?.trim()){
      const desk=await resolutionRpc(digest(secret),"list",{filter:"all",offset:0,limit:10,search:body.report});
      const row=desk.cases.find((x:{report:string})=>x.report===body.report);
      if(!row||row.assessments?.some((x:{state:string})=>x.state!=="related"))return reply({},422);
    }
    if(op==="command"&&body.action==="VERIFY"&&body.publish){
      if(body.release?.length!==2||new Set(body.release).size!==2)return reply({},422);
      const sharp=(await import("sharp")).default;
      const copies:Record<string,string>={};
      for(const image of body.release){
        const file=await resolutionRpc(digest(secret),"image",{report:body.report,image});
        if(!file?.shareable)return reply({},422);
        const source=sharp(Buffer.from(file.image,"base64"),{limitInputPixels:16000000});
        const {width:w,height:h}=await source.metadata();
        const width=Math.ceil(w*.2),height=Math.ceil(h*.2);
        const blocks=(body.masks?.[image]??[]).map(([x,y])=>({
          input:{create:{width,height,channels:3 as const,background:"#172d29"}},
          left:Math.min(w-width,Math.max(0,Math.round(x*w-width/2))),
          top:Math.min(h-height,Math.max(0,Math.round(y*h-height/2)))
        }));
        const redacted=await source.composite(blocks).png().toBuffer();
        copies[image]=(await sharp(redacted).resize(900,900,{fit:"inside",withoutEnlargement:true}).jpeg({quality:78}).toBuffer()).toString("base64");
      }
      params.publicCopies=copies;
    }
    if(op==="demo_intake"||op==="enroll"||op==="respond"){
      if(body.attachments?.length){
        const sharp=(await import("sharp")).default;
        try {
          for(const item of params.attachments as {src:string}[]){
            if(!item.src.startsWith("data:image/"))continue;
            const bytes=Buffer.from(item.src.slice(item.src.indexOf(",")+1),"base64");
            const cleaned=await sharp(bytes,{limitInputPixels:16000000}).rotate()
              .resize(1200,1200,{fit:"inside",withoutEnlargement:true}).jpeg({quality:80}).toBuffer();
            item.src="data:image/jpeg;base64,"+cleaned.toString("base64");
          }
        }catch{return reply({},422)}
      }
    }
    if(op==="respond"&&body.attachments){
      params.disputeFiles=body.attachments.map(item=>item.src);
      delete params.attachments;
    }
    if (op === "demo_intake") {
      if (!local) return reply({}, 404);
      params.protect = body.protect || runPreLlmSafetyScreen(body.description).pre_screen_sensitive;
      if(params.protect){delete params.dialogue;delete params.assessments}
    }
    if (params.origin) params.originHash = digest(request.headers.get("x-prior-receipt") ?? "");
    const intake = op === "demo_intake" || op === "enroll" ? body.siteProof : undefined;
    const completion = op === "command" && body.action === "PHOTO";
    if (completion || intake?.photo) {
      const file = completion ? body.image : intake?.photo;
      if (!file || (completion && !body.kind)) return reply({}, 422);
      try {
        const sharp = (await import("sharp")).default;
        const source = sharp(Buffer.from(file.split(",")[1]!, "base64"), {
          limitInputPixels: 16000000,
        });
        const metadata = await source.metadata();
        if (!["jpeg", "png", "webp"].includes(metadata.format ?? "") || (metadata.pages ?? 1) > 1)
          return reply({}, 422);
        const buffer = await source
          .rotate()
          .resize(1280, 1280, { fit: "inside", withoutEnlargement: true })
          .jpeg({ quality: 78 })
          .toBuffer();
        if (buffer.length > 1500000) return reply({}, 422);
        const encoded = buffer.toString("base64");
        if (intake) params.siteProof = { ...intake, photo: encoded, checksum: digest(encoded) };
        else {
          params.image = encoded;
          params.checksum = digest(encoded);
          const {photoFacts}=await import("@/lib/evidence/photo");
          const {device,live,...rest}=params as typeof params&{device?:Parameters<typeof photoFacts>[2];live?:boolean;capturedAt?:string};
          params=rest;
          params.evidence=await photoFacts(Buffer.from(file.split(",")[1]!,"base64"),buffer,device,{at:rest.capturedAt,live});
        }
      } catch {
        return reply({}, 422);
      }
    } else if ("image" in params && op !== "image") return reply({}, 422);
    if (op === "demo_intake") {
      const {scheduleLangfuseFlush}=await import("@/lib/telemetry/langfuse");
      scheduleLangfuseFlush();
      const {analyzePaperReport}=await import("@/lib/services/paper-analysis");
      const filed=await analyzePaperReport(digest(secret),params);
      await flagInjection(getSupabaseAdmin(),filed.report,"complaint",[body.description,...citizenTurns(body.dialogue)]);
      return reply(filed);
    }
    if (op === "enroll" && body.category) {
      const enrolled=await resolutionRpc(digest(secret), "finalize", params);
      await flagInjection(getSupabaseAdmin(),body.report,"follow_up",citizenTurns(body.dialogue));
      return reply(enrolled);
    }
    if(body.op==="list"&&body.filter.startsWith("view:")){
      const {attachRelated,withRelated}=await import("@/lib/services/related-reports");
      const view=body.filter.slice(5);
      const read=(filter:string,offset:number,limit:number)=>
        resolutionRpc(digest(secret),"list",{filter,offset,limit,search:body.search});
      // Only the repeat view needs the counts to choose its rows; the others get them for the page shown.
      // Its lookup must not fail quietly, or the queue would wrongly read as having no repeats.
      return reply(view==="repeat"
        ?await taskQueue(view,body.offset,body.limit,read,withRelated)
        :await attachRelated(await taskQueue(view,body.offset,body.limit,read)));
    }
    const judge=local&&process.env.PAPER_JUDGE==="1"&&process.env.PAPER_PORTALS==="1";
    if(op==="outcomes"&&judge&&params.source==="SYNTHETIC_DEMO"){
      const auth=digest(secret);
      const base=await resolutionRpc(auth,op,params);
      const rehearsal=await resolutionRpc(auth,"dashboard",{source:"LIVE"});
      return reply(await judgeOutcomes(base,rehearsal.items,()=>resolutionRpc(auth,op,{...params,source:"LIVE"})));
    }
    if(op==="dashboard"){
      const auth=digest(secret);
      const read=async(source:"LIVE"|"SYNTHETIC_DEMO")=>{
        const board=await resolutionRpc(auth,"dashboard",{source});
        const {data,error}=await getSupabaseAdmin().rpc("district_interventions",{p_auth:auth,p_source:source});
        return {...board,limited:!!error,items:board.items.map((item:{id:string})=>({...item,...data?.[item.id]}))};
      };
      const board=await staffDashboard(local,judge,read);
      if(!("history" in body&&body.history))return reply(board);
      // A training desk already holds only sample reports.
      const full=local?board:await withHistory(board,read);
      return reply({...full,items:await withReportDates(full.items)});
    }
    const result = completion
      ? await resolutionPhoto(digest(secret), params)
      : await resolutionRpc(digest(secret), op === "policy" ? "admin" : op, params);
    if(role&&op==="list"&&result?.role!==role)return respond({},403);
    // Only after the database accepted the citizen's receipt for this action.
    if(body.op==="respond")await flagInjection(getSupabaseAdmin(),body.report,"follow_up",[body.note]);
    if(body.op==="enroll")await flagInjection(getSupabaseAdmin(),body.report,"follow_up",citizenTurns(body.dialogue));
    if(op==="track" && result && typeof body.report==="string"){
      const {data,error}=await getSupabaseAdmin().rpc("receipt_activity",{p_id:body.report,p_hash:digest(secret)});
      const extras=await getSupabaseAdmin().rpc("receipt_extras",{p_id:body.report,p_hash:digest(secret)});
      return respond({...result,updates:error?null:data,...(extras.error?{}:extras.data)});
    }
    if(op==="list"&&result?.role==="officer"){
      const {attachRelated}=await import("@/lib/services/related-reports");
      return respond(await attachRelated(result));
    }
    return respond(result);
  } catch (e) {
    const code = (e as { code?: string }).code;
    const status =
      e instanceof SyntaxError
        ? 400
        : code === "P0002"
          ? 404
          : code === "42501"
            ? 403
            : code === "23505" || code === "40P01" || code === "40001"
              ? 409
              : code?.startsWith("23") || code?.startsWith("22")
                ? 422
                : 503;
    // Names and codes only: a message or payload could carry citizen text.
    if(status===503)logEvent("error","resolution.failed",{op:operation,code:code??null,error:e instanceof Error?e.name:"unknown"});
    return reply({},status);
  }
}
