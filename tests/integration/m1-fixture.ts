// Loopback only. Browser test identities are synthetic. No cloud credentials or external services.
import { createServer } from "node:http";
import { createTestDb, applyAllMigrations, insertCategory, insertDepartment } from "./pg-harness";
import { createHash } from "node:crypto";

async function start() {
  const db = await createTestDb();
  await applyAllMigrations(db);
  const google = {id:"11111111-1111-4111-8111-111111111111",email_confirmed_at:"2026-01-01",
    identities:[{provider:"google",identity_data:{email_verified:true}}]};
  const reviewer = {id:"22222222-2222-4222-8222-222222222222",phone:"919000000000",phone_confirmed_at:"2026-01-01"};
  await db.query("insert into residence_reviewers values($1,'Nanded',now()+interval '1 day')",[reviewer.id]);
  const sharing = process.env.NEXT_PUBLIC_M2_PREVIEW === "true";
  if(process.env.NEXT_PUBLIC_M5_INTELLIGENCE==="true")await db.query(
    "insert into civic_project_register(taluka,locality,content,verified_by,valid_until) values('Nanded','CIDCO',$1,$2,now()+interval '7 days')",
    [{title:"Water main renewal",body:"Pipe replacement",lang:"en",department:"Water",milestone:"Survey complete",source:"https://example.invalid/verified"},google.id]);
  if(process.env.NEXT_PUBLIC_M4_VILLAGE==="true"){
    for(const duty of ["publish","moderate"])await db.query(
      "insert into village_grants values($1,'Nanded','CIDCO',$2,'Nanded pilot office',now()+interval '1 day')",[reviewer.id,duty]);
  }
  if (sharing) {
    await insertDepartment(db,{department_id:"D002"});
    await insertCategory(db,{category_id:"C003",responsible_department_id:"D002"});
    await db.exec("insert into issue_policy values('C003','public')");
    await db.exec("insert into discovery_places values('CIDCO',19.12,77.30),('Taroda',19.16,77.29)");
    await db.query("insert into issue_reviewers values($1,'D002','Nanded',now()+interval '1 day')",[reviewer.id]);
    if(process.env.NEXT_PUBLIC_M3_COLLECTIVE==="true"){
      await db.exec("insert into discovery_threshold(minimum) values(3)");
      for(const duty of ["officer","moderator"]) await db.query(
        "insert into collective_staff values($1,'CIDCO','D002',$2,now()+interval '1 day')",[reviewer.id,duty]);
    }
  }
  let challenge = "";
  let linking = false;
  let phoneChange = false;
  createServer(async (req,res) => {
    const url = new URL(req.url!, "http://127.0.0.1:38912");
    const path = url.pathname;
    res.setHeader("Access-Control-Allow-Origin","http://127.0.0.1:38913");
    res.setHeader("Access-Control-Allow-Headers","*");
    res.setHeader("Access-Control-Allow-Methods","GET,POST,PUT,OPTIONS");
    res.setHeader("Content-Type","application/json");
    if(req.method==="OPTIONS") return res.end();
    function json(value:unknown, status=200) {
      res.statusCode=status;
      res.end(JSON.stringify(value));
    }
    try {
      let raw="";
      for await(const chunk of req) raw+=chunk;
      const b=JSON.parse(raw||"{}");
      if(sharing && path==="/fixture/progress" && req.method==="POST"){
        await db.query("update grievances set status='Resolved',resolution_date=current_date where grievance_id=$1",[b.receipt]);
        return json({ok:true});
      }
      const session=(user:typeof google|typeof reviewer)=>json({user,access_token:user.id,refresh_token:"fixture",expires_in:3600,token_type:"bearer"});
      if(path==="/auth/v1/user/identities/authorize"){
        if(req.headers.authorization!=="Bearer "+reviewer.id) return json({},401);
        linking=true;
        return json({url:"http://127.0.0.1:38912/auth/v1/authorize"+url.search});
      }
      if(path==="/auth/v1/authorize"){
        challenge=url.searchParams.get("code_challenge")??"";
        if(!challenge || url.searchParams.get("provider")!=="google" ||
          url.searchParams.get("redirect_to")!=="http://127.0.0.1:38913/citizen/callback") return json({},400);
        res.writeHead(302,{location:"http://127.0.0.1:38913/citizen/callback?code=fixture"});
        return res.end();
      }
      if(path==="/auth/v1/token"){
        if(b.auth_code!=="fixture" || createHash("sha256").update(b.code_verifier).digest("base64url")!==challenge)
          return json({},400);
        challenge="";
        if(linking){
          linking=false;
          Object.assign(reviewer,{identities:google.identities});
          return session(reviewer);
        }
        return session(google);
      }
      if(path==="/auth/v1/otp" || path==="/auth/v1/logout") return json({});
      if(path==="/auth/v1/verify") {
        if(b.token!=="123456") return json({message:"invalid"},400);
        if(b.type==="phone_change"){
          if(!phoneChange) return json({},400);
          phoneChange=false;
          Object.assign(google,{phone:b.phone,phone_confirmed_at:"2026-01-01"});
          return session(google);
        }
        return session(reviewer);
      }
      if(path==="/auth/v1/user"){
        if(req.method==="PUT" && req.headers.authorization==="Bearer "+google.id && b.phone){
          phoneChange=true;
          return json(google);
        }
        const user=[google,reviewer].find(u=>req.headers.authorization==="Bearer "+u.id);
        return user ? json(user) : json({},401);
      }
      const scalar=async(sql:string,args:unknown[])=>(await db.query<{v:unknown}>(sql,args)).rows[0]!.v;
      if(path==="/rest/v1/grievances"){
        const params=url.searchParams;
        const owner=params.get("citizen_cases.citizen_id")?.slice(3);
        if(!owner || params.get("sensitive")!=="eq.false" || params.get("identity_hiding")!=="eq.false" ||
          !params.get("workflow_stage")?.includes("FAILED_ANALYSIS") || !params.get("select")?.includes("citizen_cases!inner"))
          return json({},400);
        const filters=params.getAll("grievance_id");
        return json((await db.query(`select g.grievance_id,g.status,g.submission_date,g.due_at,g.department_id
          from citizen_cases c join grievances g using(grievance_id)
          where c.citizen_id=$1 and not g.sensitive and not g.identity_hiding
          and g.workflow_stage not in ('ANALYSIS_PENDING','ANALYZING','FAILED_ANALYSIS')
          and g.grievance_id like $2 and ($3::text is null or g.grievance_id<$3)
          and ($4::text is null or ($4 like '%Resolved%')=(g.status in ('Resolved','Closed')))
          and ($5::text is null or g.due_at<now())
          order by g.grievance_id desc limit 21`,[owner,filters.find(f=>f.startsWith("like."))?.slice(5)??"%",
          filters.find(f=>f.startsWith("lt."))?.slice(3)??null,params.get("status"),params.get("due_at")])).rows);
      }
      if(path==="/rest/v1/rpc/citizen_account") return json(await scalar("select citizen_account($1,$2) v",[b.p_actor,b.p_input]));
      if(path==="/rest/v1/rpc/publication_review") return json(await scalar("select publication_review($1,$2) v",[b.p_actor,b.p_input]));
      if(path==="/rest/v1/rpc/discovery") return json(await scalar("select discovery($1,$2) v",[b.p_actor,b.p_input]));
      if(path==="/rest/v1/rpc/collective") return json(await scalar("select collective($1,$2) v",[b.p_actor,b.p_input]));
      if(path==="/rest/v1/rpc/village_board") return json(await scalar("select village_board($1,$2) v",[b.p_actor,b.p_input]));
      if(path==="/rest/v1/rpc/civic_intelligence") return json(await scalar("select civic_intelligence($1,$2) v",[b.p_actor,b.p_input]));
      if(path==="/rest/v1/rpc/save_citizen_case") return json(await scalar("select save_citizen_case($1,$2,$3) v",[b.p_owner,b.p_case,b.p_digest]));
      if(path==="/rest/v1/rpc/list_citizen_cases") return json((await db.query("select * from list_citizen_cases($1,$2)",[b.p_owner,b.p_after])).rows);
      if(path==="/rest/v1/rpc/create_intake"){
        const created=await scalar("select create_intake($1,$2,$3) v",[b.p_key,b.p_hash,b.p_row]) as {grievance_id:string};
        // Supply deterministic analysis in place of Gemini.
        await db.query("update grievances set identity_hiding=sensitive,workflow_stage='REVIEW_PENDING' where grievance_id=$1",[created.grievance_id]);
        if (sharing) await db.query(`update grievances set normalized_taluka='Nanded',normalized_locality='CIDCO',
          category_id='C003',department_id='D002',workflow_stage='HUMAN_ASSIGNED'
          where grievance_id=$1 and not sensitive`,[created.grievance_id]);
        return json(created);
      }
      return json({},404);
    } catch(error) {
      const code=(error as {code?:string}).code;
      console.error(path,code);
      json({code},400);
    }
  }).listen(38912,"127.0.0.1",()=>console.log("Ready"));
}
void start();
