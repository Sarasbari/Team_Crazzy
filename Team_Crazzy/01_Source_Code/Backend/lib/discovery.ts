import type { OfficialStatus, Priority } from "./constants/enums";

export type Point = [number,number];
export type Issue = {
  id:string; category:"C001"|"C003"|"C007"; department:string; urgency:Priority; status:OfficialStatus;
  published:string; updated:string; audience:"public"|"local"; locality:string; point:Point|null;
  // The database suppresses counts below the configured pilot threshold.
  affected?:number; confirmations?:number;
};
export type Subscription = {kind:"area"|"category"|"issue";target:string;alerts:boolean};
export type Source = {cards:Issue[]; home:string|null; subscriptions:Subscription[]; unread:number;daily?:boolean;quiet?:boolean};
export type Filters = {
  view:"home"|"nearby"|"following"|"resolved"; sort:"rank"|"latest"|"nearest"|"impact"|"resolved";
  area?:string; point?:Point; radius:500|1000|5000|10000; category?:string; department?:string;
  urgency?:string; status?:string; days?:number; confirmed?:boolean; query?:string;
  after?:string;
};
export type Ranked = Issue & { distance:number|null; reason:"home"|"area"|"nearby"|"issue"|"category"|"recent"|"older" };
export type Page = Omit<Source,"cards"> & {cards:Ranked[];after:string|null;asOf:number};

export function metres(a:Point,b:Point) {
  const rad = Math.PI/180;
  const h = Math.sin((a[0]-b[0])*rad/2)**2 +
    Math.cos(a[0]*rad)*Math.cos(b[0]*rad)*Math.sin((a[1]-b[1])*rad/2)**2;
  return 12742000*Math.asin(Math.sqrt(Math.min(1,h)));
}

export function rankFeed(source:Source,f:Filters,now:number):Page {
  const {home,subscriptions,unread} = source;
  const follows = new Set(subscriptions.map(s=>s.kind+":"+s.target));
  const anyArea = subscriptions.some(s=>s.kind==="area");
  const anyInterest = subscriptions.some(s=>s.kind==="category" || s.kind==="issue");
  const rows: Array<{card:Ranked;score:number;age:number}> = [];
  const query = f.query?.trim().toLowerCase();
  for (const c of source.cards) {
    const age = (now-Date.parse(c.updated))/86400000;
    const done = c.status==="Resolved" || c.status==="Closed";
    const area = follows.has("area:"+c.locality);
    const issue = follows.has("issue:"+c.id);
    const category = follows.has("category:"+c.category);
    const distance = f.point && c.point ? metres(f.point,c.point) : null;
    if (age<0 || (f.days && age>f.days) || (f.area && c.locality!==f.area)
      || (f.category && c.category!==f.category) || (f.department && c.department!==f.department)
      || (f.urgency && c.urgency!==f.urgency) || (f.status && c.status!==f.status)
      || (f.confirmed && !c.confirmations) || ((f.view==="resolved" || f.sort==="resolved") && !done)
      || (f.view==="following" && !(area || issue || category))
      || (f.view==="nearby" && !f.area && (distance===null || distance>f.radius+1e-6))
      || (query && ![c.id,c.category,c.locality,c.department,c.status].some(x=>x.toLowerCase().includes(query)))) continue;
    let total=0, weight=0;
    function signal(w:number,v:number|undefined) {
      if(v!==undefined){total+=w*Math.max(0,Math.min(v,1));weight+=w;}
    }
    signal(25,distance===null?undefined:1-distance/f.radius);
    signal(20,home===c.locality?1:area?0.7:home||anyArea?0:undefined);
    signal(20,({CRITICAL:1,HIGH:0.75,MEDIUM:0.5,LOW:0.25})[c.urgency]);
    signal(15,0.5**(age/7));
    signal(10,c.affected===undefined?undefined:Math.log1p(c.affected)/Math.log(101));
    signal(10,issue?1:category?0.5:anyInterest?0:undefined);
    const reason = issue?"issue":f.view==="nearby"?"nearby":home===c.locality?"home":area?"area":category?"category":"recent";
    rows.push({card:{...c,reason,distance:distance===null?null:Math.round(distance)},score:total/weight,age});
  }
  rows.sort((a,b)=>{
    const diff=f.sort==="rank"?b.score-a.score:f.sort==="nearest"?
      (a.card.distance??Infinity)-(b.card.distance??Infinity):f.sort==="impact"?
      (b.card.affected??0)-(a.card.affected??0):0;
    return diff || a.age-b.age || a.card.id.localeCompare(b.card.id);
  });
  if(f.view==="home" && f.sort==="rank"){
    const eligible = (r:typeof rows[number])=>r.age>=7 && !["Resolved","Closed"].includes(r.card.status);
    for(let i=9;i<rows.length;i+=10){
      if(rows.slice(i-9,i+1).some(eligible)) continue;
      const next=rows.findIndex((r,j)=>j>i && eligible(r));
      if(next<0) break;
      const [older]=rows.splice(next,1);
      older!.card.reason="older";
      rows.splice(i,0,older!);
    }
  }
  const start=f.after?rows.findIndex(r=>r.card.id===f.after)+1:0;
  if(f.after && !start) throw new RangeError("Stale cursor");
  const cards=rows.slice(start,start+10).map(r=>r.card);
  return {home,subscriptions,unread,daily:source.daily,quiet:source.quiet,cards,asOf:now,after:rows.length>start+10?cards.at(-1)!.id:null};
}
