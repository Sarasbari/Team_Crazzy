import {createServer, connect, type Server} from "node:net";
import {spawn, type ChildProcess} from "node:child_process";
import {once} from "node:events";
import {liveBase,liveRoles} from "../../Backend/lib/live-portals";

const host = "127.0.0.1";
const liveNoAuth = process.env.LIVE_NO_AUTH !== "0";
const servers: Server[] = [];
let next: ChildProcess | undefined;
let closing=false;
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
  // inject a training account, staff key or backend URL here.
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
    next=spawn(process.execPath,["node_modules/next/dist/bin/next","dev","Frontend","--turbopack","-H",host,"-p",String(liveBase)],{
      stdio:"inherit",windowsHide:true,env:{
        ...process.env,
        RESOLUTION_ENABLED:"true",
        RESOLUTION_TRAINING:"",
        PAPER_PORTALS:"",
        PAPER_JUDGE:"",
        PAPER_DEV:"0",
        PAPER_BASE:"",
        LIVE_NO_AUTH:liveNoAuth?"1":"",
      }
    });
    next.once("exit",code=>shutdown(code??1));
    next.once("error",()=>shutdown(1));
  }
  console.log("Staff desks ask for a username and password."+(liveNoAuth?" Citizen sign-in is skipped here.":""));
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
