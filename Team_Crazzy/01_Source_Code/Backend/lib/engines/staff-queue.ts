import type {Desk, Row} from "@/components/resolution/model";
import {actions} from "./staff-actions";
import {officerTurn} from "./related-reports";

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
  yourTurn: {role:"officer", stage:"all"},
  repeat: {role:"officer", stage:"all"},
  sensitive: {role:"officer", stage:"all"},
  toAssign: {role:"department", stage:"all"},
} as const;
type View = keyof typeof queueViews;

function matches(view:View, desk:Desk, row:Row){
  const rule=queueViews[view];
  if("command" in rule)return actions(desk,row).includes(rule.command);
  if(view==="cleanup")return row.category==="C007"&&row.department==="D003";
  if(view==="map")return row.hasSite&&!row.protected;
  if(view==="yourTurn")return officerTurn(row,actions(desk,row))==="yours";
  if(view==="repeat")return !!row.related&&(row.related.same>0||row.related.returned);
  if(view==="sensitive")return row.protected;
  if(view==="toAssign")return row.stage==="ASSIGNED"||row.stage==="ACKNOWLEDGED";
  return row.escalated;
}

// Read through the existing permission-checked workspace. Retain only the requested
// result window. Do not send nonmatching reports to the browser.
export async function taskQueue(view:string, offset:number, limit:number,
  read:(filter:string,offset:number,limit:number)=>Promise<Desk>,
  /** Adds what a view needs to the whole queue at once, before rows are chosen. */
  prepare?:(desk:Desk)=>Promise<Desk>){
  if(!Object.hasOwn(queueViews,view))throw Object.assign(Error("Unknown queue"),{code:"22023"});
  const key=view as View;
  const rule=queueViews[key];
  const size=100;
  const first=await read(rule.stage,0,size);
  if(first.role!==rule.role)throw Object.assign(Error("Wrong role"),{code:"42501"});
  const starts=Array.from({length:Math.max(0,Math.ceil(first.total/size)-1)},(_,i)=>(i+1)*size);
  const pages=first.total?[first,...await Promise.all(starts.map(start=>read(rule.stage,start,size)))]:[];
  const seen=new Set<string>();
  for(const [index,page] of pages.entries()){
    if(page.member!==first.member||page.total!==first.total||page.cases.length!==Math.min(size,first.total-index*size))
      throw Object.assign(Error("Queue changed"),{code:"40001"});
    for(const row of page.cases){
      if(seen.has(row.report))throw Object.assign(Error("Queue changed"),{code:"40001"});
      seen.add(row.report);
    }
  }
  const all={...first,cases:pages.flatMap(page=>page.cases)};
  const ready=prepare?await prepare(all):all;
  const chosen=ready.cases.filter(row=>matches(key,ready,row));
  return {...first,cases:chosen.slice(offset,offset+limit),total:chosen.length};
}
