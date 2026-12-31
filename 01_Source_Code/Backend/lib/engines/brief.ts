export type DistrictCase={
  id:string; stage:string; department:string|null; due:string|null; returned:boolean;
  priority?:string; alert?:string; recurrence?:number; impact?:number;
};
export function intervention(c:DistrictCase, now:number){
  if(c.stage==="CLOSED") return null;
  const remaining=c.due?Date.parse(c.due)-now:NaN;
  if(c.priority==="CRITICAL")return "urgent";
  if(["APPEAL","DISPUTED"].includes(c.stage))return "challenge";
  if(c.stage==="MISROUTED"||!c.department)return "owner";
  if(c.stage==="BLOCKED")return "blocked";
  if((c.recurrence??0)>=3||c.returned)return "repeat";
  if(remaining<=0)return "late";
  if(c.alert||remaining<=86400000)return "risk";
  return null;
}
const order=["urgent","challenge","owner","blocked","late","repeat","risk"];
export function morningBrief<T extends DistrictCase>(rows:T[], now:number){
 const ranked=rows.flatMap(row=>{
   const issue=intervention(row,now);
   return issue?[{row,issue}]:[];
 }).sort((a,b)=>order.indexOf(a.issue)-order.indexOf(b.issue)
   || (b.row.impact??0)-(a.row.impact??0)
   || (Date.parse(a.row.due||"")||Infinity)-(Date.parse(b.row.due||"")||Infinity)
   || a.row.id.localeCompare(b.row.id));
 // Never displace immediate hazards. Otherwise surface distinct reasons before filling gaps.
 const first=ranked.filter((x,i)=>x.issue==="urgent"||ranked[i-1]?.issue!==x.issue);
 return [...new Set([...first,...ranked])].slice(0,3);
}

export function inspectionRates(due:number,missing:number,clean:number){
 const inspected=due-missing;
 const valid=clean>=0&&missing>=0&&due>=0&&clean<=inspected;
 return {inspected:valid?inspected:0,coverage:valid&&due?Math.round(100*inspected/due):null,
   durable:valid&&inspected?Math.round(100*clean/inspected):null};
}
