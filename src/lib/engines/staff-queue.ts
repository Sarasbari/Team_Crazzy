import type {Desk, Row} from "@/components/resolution/model";
import {actions} from "./staff-actions";

// Only views that further narrow a queue need a second predicate.
export const queueViews = {
  askDetails: {role:"officer", stage:"ROUTING", command:"ASK"},
  verify: {role:"officer", stage:"VERIFY", command:"VERIFY"},
  rework: {role:"officer", stage:"all", command:"REWORK"},
  cleanup: {role:"officer", stage:"all"},
  map: {role:"worker", stage:"all"},
  photos: {role:"worker", stage:"STARTED", command:"PHOTO"},
  block: {role:"worker", stage:"all", command:"BLOCK"},
  escalate: {role:"admin", stage:"all", command:"ESCALATE"},
  escalations: {role:"admin", stage:"all"},
} as const;
type View = keyof typeof queueViews;

function matches(view:View, desk:Desk, row:Row){
  const rule=queueViews[view];
  if("command" in rule)return actions(desk,row).includes(rule.command);
  if(view==="cleanup")return row.category==="C007"&&row.department==="D003";
  if(view==="map")return row.hasSite&&!row.protected;
  return row.escalated;
}

// Read through the existing permission-checked workspace. Retain only the requested
// result window. Do not send nonmatching reports to the browser.
export async function taskQueue(view:string, offset:number, limit:number,
  read:(filter:string,offset:number,limit:number)=>Promise<Desk>){
  if(!Object.hasOwn(queueViews,view))throw Object.assign(Error("Unknown queue"),{code:"22023"});
  const key=view as View;
  const rule=queueViews[key];
  const size=100;
  const first=await read(rule.stage,0,size);
  if(first.role!==rule.role)throw Object.assign(Error("Wrong role"),{code:"42501"});
  const cases:Row[]=[];
  const seen=new Set<string>();
  let total=0;
  for(let start=0;start<first.total;start+=size){
    const page=start===0?first:await read(rule.stage,start,size);
    if(page.member!==first.member||page.total!==first.total||page.cases.length!==Math.min(size,first.total-start))
      throw Object.assign(Error("Queue changed"),{code:"40001"});
    for(const row of page.cases){
      if(seen.has(row.report))throw Object.assign(Error("Queue changed"),{code:"40001"});
      seen.add(row.report);
      if(!matches(key,page,row))continue;
      if(total>=offset&&cases.length<limit)cases.push(row);
      total++;
    }
  }
  return {...first,cases,total};
}
