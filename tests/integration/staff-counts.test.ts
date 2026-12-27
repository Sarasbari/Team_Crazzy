import test from "node:test";
import assert from "node:assert/strict";
import {seededCity} from "../../scripts/seed-city";
import {prepareClock,clockReport} from "../../scripts/judge-clock";
import {digest} from "@/lib/auth/receipt";
import {staffDashboard} from "@/lib/services/staff-dashboard";

test("Collector dashboard matches the authorized queue before and after a deadline escalation",async t=>{
  const city=await seededCity(0);
  t.after(()=>city.db.close());
  const auth=digest(await city.sessionFor("admin","Dev"));
  await prepareClock(city);
  for(const monitor of [false,true]){
    if(monitor)await city.db.exec("select monitor_deadlines();select monitor_deadlines()");
    const queue=await city.rpc(auth,"list",{filter:"all",offset:0,limit:10,search:""});
    const dashboard=await staffDashboard(true,true,async source=>{
      const raw=await city.rpc(auth,"dashboard",{source});
      const enrichment=await city.db.query<{extras:Record<string,{alert?:string}>}>(
        "select district_interventions($1,$2) extras",[auth,source]);
      const extras=enrichment.rows[0]!.extras;
      return {limited:false,items:(raw.items as {id:string}[]).map(item=>({...item,...extras[item.id]}))};
    });
    assert.equal(dashboard.items.length,queue.total);
    assert.equal(new Set(dashboard.items.map(x=>x.id)).size,queue.total);
    const clock=dashboard.items.find(x=>x.id===clockReport);
    assert.ok(clock);
    assert.equal("alert" in clock?clock.alert:undefined,monitor?"SLA_SUPERVISOR":undefined);
    assert.equal(queue.alertCount,Number(monitor));
  }
});
