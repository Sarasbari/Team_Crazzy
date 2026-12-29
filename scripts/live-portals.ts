import {createServer, connect, type Server} from "node:net";
import {execFileSync, spawn, type ChildProcess} from "node:child_process";
import {existsSync} from "node:fs";
import {once} from "node:events";
import {join} from "node:path";
import {liveBase,liveRoles,type LiveMember,type LiveRole} from "../src/lib/live-portals";

const host = "127.0.0.1";
const liveNoAuth = process.env.LIVE_NO_AUTH !== "0";
const servers: Server[] = [];
let next: ChildProcess | undefined;
let closing=false;
function loadLiveResolutionEnv(): { members: LiveMember[]; codes: Record<string, string> } | null {
  if (!liveNoAuth || process.env.OS !== "Windows_NT") return null;
  const storePath = join(process.cwd(), ".env.resolution.local");
  if (!existsSync(storePath)) return null;
  try {
    // Decrypt DPAPI keys in memory only; never write decrypted secrets to disk or logs.
    const script = [
      "$ErrorActionPreference='Stop'",
      "$items=Get-Content -Raw -LiteralPath '.env.resolution.local'|ConvertFrom-Json",
      "$out=@($items|ForEach-Object{",
      "  $sec=ConvertTo-SecureString -String $_.encrypted",
      "  $key=[pscredential]::new('staff',$sec).GetNetworkCredential().Password",
      "  [pscustomobject]@{id=$_.member;person=$_.person;role=$_.role;key=$key}",
      "})",
      "$out|ConvertTo-Json -Compress",
    ].join(";");
    const raw = execFileSync(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-Command", script],
      { encoding: "utf8", windowsHide: true, maxBuffer: 1024 * 1024 }
    );
    const decoded = JSON.parse(raw) as Array<{ id: string; person: string; role: LiveRole; key: string }>;
    const members: LiveMember[] = [];
    const codes: Record<string, string> = {};
    for (const item of decoded) {
      if (!item?.id || !item?.person || !item?.role || typeof item.key !== "string" || item.key.length < 32) {
        continue;
      }
      const deptMatch = /^(?:Lead|Crew) (D\d{3})$/.exec(item.person);
      members.push({
        id: item.id,
        person: item.person,
        role: item.role,
        department: deptMatch?.[1] ?? null,
        active: true,
        clearance: item.role === "officer" || item.role === "admin",
        district: "Nanded",
      });
      codes[item.id] = item.key;
    }
    return members.length ? { members, codes } : null;
  } catch (error) {
    console.warn("Could not decrypt .env.resolution.local for LIVE_NO_AUTH:", error instanceof Error ? error.message : String(error));
    return null;
  }
}
function shutdown(code:number){
  if(closing)return;
  closing=true;
  for(const server of servers)server.close();
  next?.kill();
  process.exitCode=code;
  setTimeout(()=>process.exit(code),800).unref();
}
async function start(){
  // Preserve Host, Origin, cookies and Next's development WebSocket. Never
  // inject a training account or backend URL here. When LIVE_NO_AUTH is active,
  // pass local encrypted staff credentials in memory only to the loopback dev server.
  const resolutionEnv = loadLiveResolutionEnv();
  for(const [i,role] of liveRoles.entries()){
    const port=liveBase+i+1;
    // `npm run dev:live` is often restarted while a prior proxy is still
    // listening. Reuse a verified Nivaran endpoint instead of binding twice.
    try{
      const response=await fetch("http://"+host+":"+port+"/resolution",{signal:AbortSignal.timeout(1800)});
      const page=await response.text();
      if(response.ok&&page.includes('class="rv-shell pc-staff')){
        console.log(role,"http://"+host+":"+port,"already running");
        continue;
      }
    }catch{}
    const server=createServer(client=>{
      const upstream=connect(liveBase,host);
      client.on("error",()=>upstream.destroy());
      upstream.on("error",()=>client.destroy());
      client.on("close",()=>upstream.destroy());
      upstream.on("close",()=>client.destroy());
      client.pipe(upstream).pipe(client);
    });
    servers.push(server);
    const failed=once(server,"error").then(([error])=>{
      const detail=error as NodeJS.ErrnoException;
      throw new Error(detail.code==="EADDRINUSE"
        ? `${host}:${port} is occupied by another process. Close that process or keep its existing portal open.`
        : `${role} portal failed on ${host}:${port}: ${detail.message}`);
    });
    server.listen(port,host);
    await Promise.race([once(server,"listening"),failed]);
    console.log(role,"http://"+host+":"+port);
  }
  if(process.argv.includes("--attach")){
    const r=await fetch("http://"+host+":"+liveBase+"/api/v1/resolution");
    if(!r.ok||!(await r.json()).enabled)throw Error("Start the configured live Next server first.");
  }else{
    next=spawn(process.execPath,["node_modules/next/dist/bin/next","dev","--turbopack","-H",host,"-p",String(liveBase)],{
      stdio:"inherit",windowsHide:true,env:{
        ...process.env,
        RESOLUTION_ENABLED:"true",
        RESOLUTION_TRAINING:"",
        PAPER_PORTALS:"",
        PAPER_JUDGE:"",
        PAPER_DEV:"0",
        PAPER_BASE:"",
        LIVE_NO_AUTH:liveNoAuth?"1":"",
        ...(resolutionEnv?{
          RESOLUTION_MEMBERS:JSON.stringify(resolutionEnv.members),
          RESOLUTION_CODES:JSON.stringify(resolutionEnv.codes),
        }:{}),
      }
    });
    next.once("exit",code=>shutdown(code??1));
    next.once("error",()=>shutdown(1));
  }
  if(liveNoAuth){
    console.log(
      resolutionEnv
        ? `LIVE_NO_AUTH=1 active (${resolutionEnv.members.length} staff accounts loaded in memory from .env.resolution.local).`
        : "LIVE_NO_AUTH=1 active (no .env.resolution.local accounts loaded)."
    );
  }
  console.log("citizen http://"+host+":"+liveBase);
  if(!process.argv.includes("--no-open")&&process.env.PAPER_NO_OPEN!=="1"){
    for(let n=0;n<90;n++){
      const ready=await fetch("http://"+host+":"+liveBase+"/api/v1/resolution").then(r=>r.ok).catch(()=>false);
      if(ready){
        for(let i=0;i<=liveRoles.length;i++){
          const url="http://"+host+":"+(liveBase+i);
          const [cmd,...args]=process.platform==="win32"?["rundll32.exe","url.dll,FileProtocolHandler",url]:
            process.platform==="darwin"?["open",url]:["xdg-open",url];
          spawn(cmd!,args,{stdio:"ignore",windowsHide:true}).on("error",()=>console.warn("Open",url)).unref();
        }
        return;
      }
      await new Promise(resolve=>setTimeout(resolve,1000));
    }
    throw Error("Live server did not become ready.");
  }
}
process.on("SIGINT",()=>shutdown(0));
process.on("SIGTERM",()=>shutdown(0));
start().catch(error=>{console.error(error.message);shutdown(1)});
