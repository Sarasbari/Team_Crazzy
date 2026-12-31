import {randomUUID} from "node:crypto";
import {getSupabaseAdmin} from "@/lib/db/supabase";
import {digest} from "@/lib/auth/receipt";
import {analyzeGrievancePipeline} from "@/lib/orchestrator/analyze";
import {resolutionRpc,training} from "./resolution";
import {NANDED_TALUKAS,suggestPlace} from "@/lib/constants/nanded";

// The training database is disposable. No request can opt a hosted case into it.
export async function analyzePaperReport(auth:string, input:Record<string,unknown>){
  if(!training()) throw Error("Local training only");
  const db=getSupabaseAdmin();
  const claim=randomUUID();
  const text=String(input.description);
  const category=String(input.category);
  const matches=NANDED_TALUKAS.filter(name=>new RegExp("\\b"+name+"\\b","i").test(text));
  const taluka=suggestPlace(text)?.taluka ?? (matches.length===1?matches[0]:null);
  const {data:ticket,error}=await db.rpc("paper_claim",{
    p_key:input.key,p_hash:digest(JSON.stringify(input)),p_auth:auth,p_text:text,
    p_category:category,p_protected:Boolean(input.protect),
    p_language:(input.language??"en")+"-IN",p_claim:claim,p_taluka:taluka,
  });
  if(error||!ticket?.report) throw error??Error("No receipt");
  const report=String(ticket.report);
  let fallback=!!ticket.fallback;
  // finalize only fills absent categories under human review and verifies ownership.
  let enrolled:Awaited<ReturnType<typeof resolutionRpc>>|undefined;
  const enroll=async()=>{enrolled=await resolutionRpc(auth,"finalize",{...input,report})};
  if(ticket.claimed){
    const result=await analyzeGrievancePipeline({grievanceId:report,claim,citizenCategory:category,onCommitted:enroll});
    fallback=!result.category_id;
  }
  if(!enrolled) await enroll();
  return {...enrolled,report,analysis:fallback?"manual":"analyzed"};
}
