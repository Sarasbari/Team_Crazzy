"use client";
import {alertNames} from "./staff-copy";
import {publicLabel} from "../citizen/public-label";
import {useEffect,useState} from "react";
import {api,type Copy,type Catalog,word} from "./model";
import {ArrowUpRight,Clock3,CheckCircle2,Inbox,RotateCcw} from "lucide-react";

import {morningBrief,intervention,type DistrictCase} from "@/lib/engines/brief";
type Case=DistrictCase & {id:string;stage:string;department:string;category:string;area:string;worker:string;filed:string;submitted:string;due:string;closed:string;job:string;returned:boolean;confirmed:boolean};
const day=86400000;
const done=(x:Case)=>x.stage==="CLOSED";
const pct=(a:number,b:number)=>b?Math.round(100*a/b)+"%":"—";
const count=(rows:Case[],key:keyof Case)=>{
 const groups=new Map<string,Case[]>();
 for(const row of rows){
   const name=String(row[key]||"");
   if(!name)continue;
   if(!groups.has(name))groups.set(name,[]);
   groups.get(name)!.push(row);
 }
 return [...groups].sort((a,b)=>b[1].length-a[1].length);
};
export function DistrictBoard({t,catalog,version,open,demo,total}:{total:number;t:Copy;catalog:Catalog;version:number;open:(id:string)=>void;demo:boolean}){
 const [data,set]=useState<Case[]>(),[failed,fail]=useState(false),[period,days]=useState(0),[unit,select]=useState("");
 const [focus,choose]=useState<{name:string;match:(x:Case)=>boolean}>(),[limit,more]=useState(8);
 const [limited,setLimited]=useState(false);
 const [now,stamp]=useState(0);
 useEffect(()=>{
  const ctrl=new AbortController();
  const refresh=()=>api<{items:Case[];limited?:boolean}>({op:"dashboard"},undefined,ctrl.signal).then(r=>{
   if(!ctrl.signal.aborted){set(r.items);setLimited(!!r.limited);stamp(Date.now());fail(false)}
  }).catch(()=>{if(!ctrl.signal.aborted)fail(true)});
  void refresh();
  return ()=>ctrl.abort()
 },[version]);
 const pending=(x:Case)=>x.stage==="VERIFY";
 const late=(x:Case)=>!done(x)&&Date.parse(x.due)<now;
 const disputed=(x:Case)=>["APPEAL","DISPUTED"].includes(x.stage);
 const tasks=(x:Case)=>pending(x)||late(x)||disputed(x);
 const rows=(data??[]).filter(x=>(!unit||unit===x.department)&&(!period||Date.parse(x.filed)>=now-period*day));
 const alerts=alertNames(t);
 const brief=morningBrief(rows,now);
 const reasons:Record<string,string>={
   urgent:t("Critical priority","अति आवश्यक","अत्यावश्यक"),
   challenge:t("Closure challenged","समाधान पर आपत्ति","निकालावर आक्षेप"),
   owner:t("Check ownership","जिम्मेदारी तय करें","जबाबदारी ठरवा"),
   blocked:t("Blocked work","रुका काम","अडकलेले काम"),
   repeat:t("Repeat or returned work","दोबारा काम","पुन्हा काम"),
   risk:t("Deadline at risk","समय सीमा का जोखिम","मुदतीचा धोका"),
   late:t("Overdue","विलंबित","मुदत संपली")
 };
 const closed=rows.filter(done),due=closed.filter(x=>x.due&&x.closed);
 const tiles=[
  {name:t("Reports","शिकायतें","तक्रारी"),icon:Inbox,match:()=>true},
  {name:t("Completed","पूर्ण","पूर्ण"),icon:CheckCircle2,match:done},
  {name:t("Awaiting checks","अधिकारी के पास","अधिकाऱ्याकडे"),icon:Clock3,match:pending},
  {name:t("Overdue","विलंबित","विलंबित"),icon:RotateCcw,match:late},
  {name:t("Disputes","विवाद","वाद"),icon:Inbox,match:disputed}
 ];
 const selected=rows.filter(focus?.match??tasks).sort((a,b)=>Number(disputed(b))-Number(disputed(a))||Date.parse(a.submitted||a.filed)-Date.parse(b.submitted||b.filed));
 const unitName=(id:string)=>catalog.departments.find(d=>d.id===id)?.name||id;
 const pick=(name:string,match:(x:Case)=>boolean)=>{
   choose({name,match});more(8);
   document.getElementById("p9-focus")?.scrollIntoView({block:"center"});
 };
 const span=period||Math.max(7,...rows.map(x=>Math.ceil((now-Date.parse(x.filed))/day)));
 const start=now-span*day;
 const bucket=(date:string)=>Math.floor((Date.parse(date)-start)*10/(span*day+1));
 const series=(["filed","closed"] as const).map(field=>Array.from({length:10},(_,i)=>rows.filter(x=>bucket(x[field])===i)));
 const top=Math.max(1,...series.flat().map(group=>group.length));
 const dates=(ms:number)=>new Date(ms).toLocaleDateString("en-IN",{day:"numeric",month:"short",year:"2-digit"});
 const labels=[t("Received","प्राप्त","प्राप्त"),t("Completed","पूर्ण","पूर्ण")];
 const metric=t("Needs attention","ध्यान दें","लक्ष द्या");
 const bars=(field:"category"|"department"|"area",name:string)=>{
  const groups=count(rows,field);
  return <article><h3>{name}</h3><div className={"p9-bars "+(field==="area"?"p9-heat":"")}>{groups.map(([key,set])=>{
    const label=field==="department"?unitName(key):field==="category"?catalog.categories.find(x=>x.id===key)?.name||key:key;
    const ratio=field==="department"?pct(set.filter(done).length,set.length):pct(set.length,groups[0]![1].length);
    return <button key={key} onClick={()=>pick(label,x=>x[field]===key)} style={field==="area"?{background:"color-mix(in srgb,#eaad62 "+ratio+",#fffcf3)"}:{}}>
      <span>{label}</span><b>{field==="department"?ratio:set.length}</b><i style={{width:ratio}}/></button>
  })}{!groups.length&&"—"}</div></article>
 };
 if(!data&&!failed)return <progress/>;
 return <section className="p9-board p9-district">
 <header><div><small>{demo?t("Demo","डेमो","डेमो"):t("Live","लाइव","थेट")} · {new Date(now).toLocaleTimeString("en-IN")}</small>
 <h2>{t("Reports in view","चुनी हुई शिकायतें","निवडलेल्या तक्रारी")}</h2>
 {data&&data.length!==total&&<small>{t("Dashboard reports","डैशबोर्ड की शिकायतें","फलकावरील तक्रारी")} {data.length} · {t("Inbox total","कुल शिकायतें","एकूण तक्रारी")} {total}</small>}</div>
 <nav><select aria-label="Period" value={period} onChange={e=>{days(+e.target.value);choose(undefined)}}><option value={0}>{t("All dates","सभी तिथियाँ","सर्व तारखा")}</option>{[7,30,90,365].map(n=><option value={n} key={n}>{n} {t("days","दिन","दिवस")}</option>)}</select>
 <select aria-label="Department filter" value={unit} onChange={e=>{select(e.target.value);choose(undefined)}}><option value="">{t("All departments","सभी विभाग","सर्व विभाग")}</option>{catalog.departments.map(d=><option key={d.id} value={d.id}>{d.name}</option>)}</select></nav></header>
 {failed&&<p role="alert">{t("Refresh failed. Check the last update time.","अपडेट विफल","अद्ययावत झाले नाही")}</p>}
 <div className="p9-tiles">{tiles.map(({icon:Icon,name,match})=><button key={name} onClick={()=>pick(name,match)}><Icon size={19}/><b>{rows.filter(match).length}</b>{name}</button>)}</div>
 <section className="pn-brief">
  <div className="pn-controls">
   <h3>{t("For your decision","आपके निर्णय के लिए","तुमच्या निर्णयासाठी")}</h3>
   <small>{dates(now)}</small>
   <button type="button" onClick={()=>window.print()}>{t("Print daily brief","दैनिक सार छापें","दैनिक आढावा छापा")} ↗</button>
  </div>
  {limited&&<p role="status">{t("Priority feed unavailable. Showing workflow and deadline exceptions only.","केवल समय और स्थिति उपलब्ध है।","फक्त स्थिती व मुदत उपलब्ध आहे.")}</p>}
  {!brief.length&&<p>{t("No exceptions in this selection.","कोई अपवाद नहीं।","या निवडीत अपवाद नाहीत.")}</p>}
  <div className="pn-decisions">{brief.map(({row:x,issue},i)=>
    <article key={x.id}>
      <small>0{i+1} / {reasons[issue]}</small>
      <strong>{x.area||t("District","ज़िला","जिल्हा")} · {x.category?publicLabel(t,x.category):t("Restricted","सुरक्षित","संरक्षित")}</strong>
      <p>{!x.category?t("Restricted desk","सुरक्षित कक्ष","संरक्षित कक्ष"):x.department?unitName(x.department):t("Coordination required","समन्वय आवश्यक","समन्वय आवश्यक")}</p>
      <p><span className="pn-reference">{x.id} · </span>{word(t,x.stage)}</p>
      {x.due&&<p>{late(x)?t("Overdue since","लंबित","विलंबित"):t("Due","अंतिम तिथि","मुदत")} · {dates(Date.parse(x.due))}</p>}
      {x.alert&&<p>{t("Alert logged","सूचना दर्ज","सूचना नोंदली")} · {alerts[x.alert]??t("Needs review","समीक्षा करें","तपासा")}</p>}
      <button type="button" onClick={()=>open(x.id)}>{issue==="owner"?t("Review routing","विभाग जाँचें","विभाग तपासा"):t("Review case","शिकायत देखें","तक्रार पहा")} →</button>
    </article>)}</div>
  <button type="button" onClick={()=>pick(metric,x=>!!intervention(x,now))}>{t("See all flagged cases","सभी अपवाद","सर्व अपवाद")} · {rows.filter(x=>intervention(x,now)).length} ↓</button>
 </section>
 <details className="sd-trends">
 <summary>{t("Trends and team performance","रुझान और टीम का प्रदर्शन","कल आणि पथकाची कामगिरी")}</summary>
 <div className="p9-charts">
 <article className="p9-trend"><h3>{labels.join(" / ")}</h3>
 <svg viewBox="0 0 400 150" role="img" aria-label={labels.join(" / ")}>
 {[20,60,100,140].map(y=><path key={y} d={"M15 "+y+"H385"} stroke="#d9cfbd" strokeDasharray="3 3"/>)}
 {series.map((s,i)=><g key={i} color={i?"#126554":"#be491e"}><polyline fill="none" stroke="currentColor" strokeWidth="3" points={s.map((v,j)=>[20+j*40,140-120*v.length/top].join(",")).join(" ")}/>
 {s.map((v,j)=><circle key={j} cx={20+j*40} cy={140-120*v.length/top} r={5} fill="currentColor" onClick={()=>pick(labels[i]+" · "+dates(start+j*span*day/10),x=>bucket(i?x.closed:x.filed)===j)}><title>{labels[i]} · {dates(start+j*span*day/10)} · {v.length}</title></circle>)}</g>)}
 </svg><small>{dates(start)} — {dates(now)} · {t("Filed in selection","अवधि में दर्ज","कालावधीत नोंद")}</small></article>
 <article><h3>{t("Resolution","समाधान","निराकरण")}</h3>
 <div className="p9-ring" style={{background:"conic-gradient(#155c51 "+(rows.length?pct(closed.length,rows.length):"0%")+",#eee6d5 0)"}}><b>{pct(closed.length,rows.length)}</b></div>
 <p>{t("On time","समय पर","वेळेत")} · {pct(due.filter(x=>Date.parse(x.closed)<=Date.parse(x.due)).length,due.length)}</p>
 <p>{t("Citizen confirmed","नागरिक पुष्टि","नागरिक पुष्टी")} · {closed.filter(x=>x.confirmed).length}</p></article>
 {bars("department",t("Completion by department","विभागवार समाधान","विभागानुसार पूर्ण"))}
 {bars("area",t("Taluka hotspots","तालुका वितरण","तालुकानिहाय तक्रारी"))}
 {bars("category",t("Top issues","मुख्य समस्याएँ","मुख्य समस्या"))}
 <article><h3>{t("Field teams","कार्य दल","पथके")}</h3><div className="p9-bars"><small>{t("Jobs / Submitted / Completed / Returned","कार्य / प्रस्तुत / पूर्ण / वापस","काम / सादर / पूर्ण / परत")}</small>
 {count(rows,"worker").map(([key,group])=>{
 const jobs=[...new Map(group.map(x=>[x.job,x])).values()];
 return <button key={key} onClick={()=>pick(key,x=>x.worker===key)}>{key}<b>{[jobs.length,jobs.filter(pending).length,jobs.filter(done).length,jobs.filter(x=>x.returned).length].join(" / ")}</b></button>})}</div></article>
 </div></details>
 <article id="p9-focus"><header><h3>{focus?.name||metric} · {selected.length}</h3>{focus&&<button onClick={()=>choose(undefined)}>{metric}</button>}</header>
 {selected.slice(0,limit).map(x=><button className="p9-line" key={x.id} onClick={()=>open(x.id)}><b>{x.id}</b><span>{unitName(x.department)}</span><span>{word(t,x.stage)} {pending(x)&&now-Date.parse(x.submitted)>day?"· 24h+":""}</span><ArrowUpRight size={17}/></button>)}
 {selected.length>limit&&<button onClick={()=>more(limit+12)}>{t("More","और","आणखी")}</button>}</article>
 </section>
}
