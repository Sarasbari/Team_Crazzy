import test from "node:test";
import assert from "node:assert/strict";
import {seededCity,key} from "../../scripts/seed-city";
import {prepareClock,clockReport} from "../../scripts/judge-clock";
import {digest} from "@/lib/auth/receipt";

test("Collector sees the current escalation once across pages and respects district, privacy and deadline", async t=>{
 const city=await seededCity(0);
 t.after(()=>city.db.close());
 const {db,rpc}=city;
 const token=digest(await city.sessionFor("admin","Dev"));
 const list=()=>rpc(token,"list",{limit:10,offset:0,filter:"all",search:"GRV-00016"});
 await prepareClock(city);
 assert.equal((await list()).alertCount,0);
 await db.exec("select monitor_deadlines();select monitor_deadlines()");
 const r=await list();
 assert.equal(r.alertCount,1);
 assert.equal((r.focus as {report:string}[])[0]?.report,clockReport);
 assert.equal((r.focus as {event:string}[])[0]?.event,"SLA_SUPERVISOR");
 await assert.rejects(rpc(digest(key()),"list",{}));
 // Emulate changes by the enrolled workflow inside this disposable fixture only.
 await db.query("select set_config('nivaran.resolution',$1,false)",[clockReport]);
 await db.query("update grievances set sensitive=true where grievance_id=$1",[clockReport]);
 assert.equal((await list()).alertCount,0);
 await db.query("update grievances set sensitive=false where grievance_id=$1",[clockReport]);
 await db.query("update resolution_cases set district='Elsewhere' where report=$1",[clockReport]);
 assert.equal((await list()).alertCount,0);
 await db.query("update resolution_cases set district='Nanded' where report=$1",[clockReport]);
 await db.query("update grievances set due_at=due_at+interval '2 days' where grievance_id=$1",[clockReport]);
 assert.equal((await list()).alertCount,0);
});
