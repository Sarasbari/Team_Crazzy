import { createServer } from "node:http";
import { once } from "node:events";
import { spawn } from "node:child_process";
import { cp } from "node:fs/promises";
import { existsSync } from "node:fs";
import { randomInt, randomUUID } from "node:crypto";
import { digest } from "../../Backend/lib/auth/receipt";
import { resolutionFixture } from "../tests/integration/resolution-fixture";

async function main() {
  const distDir =
    process.env.NIVARAN_QA_BUILD === "staff"
      ? ".next/staff"
      : process.env.NIVARAN_QA_BUILD === "main"
        ? ".next/main-qa"
        : process.env.NIVARAN_QA_BUILD === "true" || !existsSync("Frontend/.next/standalone/Frontend/server.js")
          ? ".next/site"
          : ".next";
  const devLive=process.env.NIVARAN_LIVE_FIXTURE==="1"&&process.env.RESOLUTION_TEST==="1";
  const dist = "Frontend/" + distDir;
  const standalone = dist + "/standalone/Frontend";
  if(!devLive)await cp(dist + "/static", standalone + "/" + distDir + "/static", { recursive: true });
  if(!devLive)await cp("Frontend/public/paper", standalone + "/public/paper", { recursive: true });
  const { db, rpc, members, codes } = await resolutionFixture();
  // Only the test runner supplies these ephemeral credentials to its own PGlite database.
  const testAccounts = process.env.RESOLUTION_TEST === "1" && process.env.NIVARAN_BROWSER_FIXTURE;
  if (testAccounts) {
    for (const [name, account] of Object.entries(
      JSON.parse(testAccounts) as Record<string, { member: string; credential: string; username: string; password: string }>,
    )) {
      await db.query("update resolution_members set id=$1,credential=$2 where person=$3", [
        account.member,
        digest(account.credential),
        name,
      ]);
      await db.query("select staff_set_password($1,$2,$3)", [account.member, account.username, account.password]);
    }
  } else await seedPresentation({ rpc, members, codes });
  const citizen=randomUUID(), bearer=randomUUID();
  if(!testAccounts)await db.query("insert into citizen_profiles(owner_id,display_name,surname,taluka,locality,address,phone) values($1,'Aarav','Patil','Nanded','CIDCO','Demo site','9000000000')",[citizen]);
  const secret = randomUUID();
  const transport = createServer(async (req, res) => {
    res.setHeader("Content-Type", "application/json");
    const user={id:citizen,email_confirmed_at:"2026-01-01",identities:[{provider:"google",identity_data:{email_verified:true}}]};
    if(req.url==="/auth/v1/user"&&req.headers.authorization==="Bearer "+bearer)return void res.end(JSON.stringify(user));
    if(devLive&&req.url?.startsWith("/auth/v1/")){
      res.setHeader("Access-Control-Allow-Origin","http://127.0.0.1:3200");
      res.setHeader("Access-Control-Allow-Headers","*");
      if(req.method==="OPTIONS")return void res.end();
      if(req.url.startsWith("/auth/v1/authorize"))return void res.writeHead(302,{location:"http://127.0.0.1:3200/citizen/callback?code=fixture"}).end();
      if(req.url.startsWith("/auth/v1/token"))return void res.end(JSON.stringify({user,access_token:bearer,refresh_token:"fixture",expires_in:3600,token_type:"bearer"}));
    }
    // The application's readiness probe requests only the department count.
    if (req.method === "HEAD" && req.headers.apikey === secret &&
        req.url === "/rest/v1/departments?select=department_id") {
      try {
        const result = await db.query<{ n: number }>("select count(*)::int as n from departments");
        res.writeHead(200, { "Content-Range": "*/" + result.rows[0]!.n }).end();
      } catch {
        res.writeHead(503).end();
      }
      return;
    }
    if (
      req.method !== "POST" ||
      req.headers.apikey !== secret ||
      (req.url !== "/rest/v1/rpc/resolution_workspace" && req.url!=="/rest/v1/rpc/save_citizen_case" && req.url!=="/rest/v1/rpc/citizen_account" &&
        !(testAccounts && /^\/rest\/v1\/rpc\/(create_intake|staff_password_login|staff_account)$/.test(req.url??"")))
    ) {
      res.writeHead(403).end("{}");
      return;
    }
    try {
      let raw = "";
      for await (const chunk of req) raw += chunk;
      if(req.url==="/rest/v1/rpc/save_citizen_case"){
        const {p_owner,p_case,p_digest}=JSON.parse(raw);
        const q=await db.query<{v:unknown}>("select save_citizen_case($1,$2,$3) v",[p_owner,p_case,p_digest]);
        res.end(JSON.stringify(q.rows[0]!.v));return;
      }
      if(req.url==="/rest/v1/rpc/citizen_account"){
        const {p_actor,p_input}=JSON.parse(raw);
        const q=await db.query<{v:unknown}>("select citizen_account($1,$2) v",[p_actor,JSON.stringify(p_input)]);
        res.end(JSON.stringify(q.rows[0]!.v));return;
      }
      if (testAccounts && req.url === "/rest/v1/rpc/staff_password_login") {
        const { p_username, p_password, p_role, p_session } = JSON.parse(raw);
        const q = await db.query<{ v: unknown }>("select staff_password_login($1,$2,$3,$4) v", [p_username, p_password, p_role, p_session]);
        res.end(JSON.stringify(q.rows[0]!.v));return;
      }
      if (testAccounts && req.url === "/rest/v1/rpc/staff_account") {
        const { p_auth, p_input } = JSON.parse(raw);
        const q = await db.query<{ v: unknown }>("select staff_account($1,$2) v", [p_auth, JSON.stringify(p_input)]);
        res.end(JSON.stringify(q.rows[0]!.v));return;
      }
      if (testAccounts && req.url === "/rest/v1/rpc/create_intake") {
        const { p_key, p_hash, p_row } = JSON.parse(raw);
        const q = await db.query<{ result: unknown }>("select create_intake($1,$2,$3) result", [
          p_key,
          p_hash,
          JSON.stringify(p_row),
        ]);
        res.end(JSON.stringify(q.rows[0]!.result));
        return;
      }
      const { p_auth, p_op, p_input } = JSON.parse(raw);
      res.end(JSON.stringify(await rpc(p_auth, p_op, p_input)));
    } catch (e) {
      const { code } = e as { code: string };
      console.warn("Resolution request rejected", code);
      res.writeHead(400).end(JSON.stringify({ code, message: "Rejected" }));
    }
  });
  transport.listen(0, "127.0.0.1");
  await once(transport, "listening");
  const addr = transport.address();
  if (!addr || typeof addr === "string") throw Error();
  const port = String(Number(process.env.RESOLUTION_PORT ?? 3477));
  const access = String(randomInt(10000000, 100000000));
  const child = spawn(devLive?(process.platform==="win32"?"cmd.exe":"npm"):process.execPath, devLive?(process.platform==="win32"?["/d","/c","npm run dev:live"]:["run","dev:live"]):[standalone + "/server.js"], {
    windowsHide: true,
    stdio: ["ignore","inherit","inherit"],
    env: {
      ...process.env,
      HOSTNAME: "127.0.0.1",
      PORT: port,
      NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:" + addr.port,
      SUPABASE_SERVICE_ROLE_KEY: secret,
      OFFICER_DEMO_TOKEN: "",
      NEXT_PUBLIC_SUPABASE_ANON_KEY: "fixture", RESOLUTION_LOCAL_RESIDENT:testAccounts?"":citizen,
      LANGFUSE_SECRET_KEY: "",
      LANGFUSE_PUBLIC_KEY: "",
      SARVAM_API_KEY: "",
      GEMINI_API_KEY: "",
      SANITATION_JOBS_ENABLED: "false",
      RESOLUTION_ENABLED: "true",
      NIVARAN_BROWSER_FIXTURE: "",
      RESOLUTION_TRAINING: testAccounts ? "" : "local",
      RESOLUTION_MEMBERS: testAccounts ? "[]" : JSON.stringify(members),
      RESOLUTION_DEMO_ACCESS: access,
      RESOLUTION_CODES: testAccounts ? "{}" : JSON.stringify(codes),
      NEXT_TELEMETRY_DISABLED: "1",
    },
  });
  const host = process.env.NIVARAN_QA_BUILD === "staff" ? "localhost" : "127.0.0.1";
  console.log("Disposable five-role training · http://" + host + ":" + port + "/resolution");
  console.log("Presenter sign-in code for this local demo:", access);
  const stop = () => {
    if(devLive&&process.platform==="win32"&&child.pid)spawn("taskkill",["/pid",String(child.pid),"/t","/f"],{windowsHide:true});
    else child.kill();
  };
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
  if (process.env.RESOLUTION_TEST === "1") {
    process.stdin.once("end", stop);
    process.stdin.resume();
  }
  const [code] = await once(child, "exit");
  process.stdin.pause();
  transport.close();
  await db.close();
  process.exitCode = code ?? 0;
}
main().catch((err) => {
  console.error("Demo startup", err.code, err.constraint);
  console.error("Build the app and check the migrations first.");
  process.exit(1);
});

async function seedPresentation({
  rpc,
  members,
  codes,
}: Omit<Awaited<ReturnType<typeof resolutionFixture>>, "db">) {
  const member = (name: string) => members.find((m) => m.person === name)!.id;
  async function login(name: string) {
    const id = member(name),
      session = digest(randomUUID());
    await rpc(digest(codes[id]!), "login", { member: id, session });
    return session;
  }
  const officer = await login("Mira"),
    lead = await login("Lead D002"),
    worker = await login("Crew D002");
  const examples = [
    [
      "Pipe leaking beside the east entrance to the municipal garden",
      "East entrance",
      19.1534,
      77.3142,
    ],
    ["Water pooling across the garden footpath", "Garden footpath", 19.1536, 77.3144],
    ["Broken valve at the market loading bay", "Market loading bay", 19.16, 77.32],
    ["Low water pressure near the reading room", "Reading room gate", 19.17, 77.33],
  ] as const;
  for (const [index, [description, landmark, latitude, longitude]] of examples.entries()) {
    const owner = digest(randomUUID());
    const { report } = await rpc(owner, "demo_intake", {
      key: randomUUID(),
      description,
      category: "C003",
      siteProof: { landmark, source: "manual", latitude, longitude, consent: true },
    });
    if (index < 2) continue;
    async function step(auth: string, action: string, extra = {}) {
      const { revision } = await rpc(owner, "track", { report });
      await rpc(auth, auth === owner ? "respond" : "command", {
        action,
        key: randomUUID(),
        report,
        revision,
        ...extra,
      });
    }
    await step(officer, "ASSIGN", { department: "D002" });
    await step(lead, "ACCEPT");
    await step(lead, "ALLOCATE", { worker: member("Crew D002") });
    if (index === 2) continue;
    await step(worker, "START");
    for(const kind of ["before","after"])await step(worker,"PHOTO",{kind,image:"/9j/2Q==",checksum:digest(kind)});
    await step(worker, "SUBMIT", { note: "Replaced worn washer and tested the line." });
    await step(officer, "VERIFY", {
      note: "Water pressure restored and checked at the reading room.",
    });
    await step(owner, "CONFIRM");
    await rpc(digest(randomUUID()), "demo_intake", {
      key: randomUUID(),
      category: "C003",
      origin: report,
      originHash: owner,
      description: "Pressure has dropped again at the reading room.",
    });
  }
  for (const session of [worker, lead, officer]) await rpc(session, "logout", {});
}
