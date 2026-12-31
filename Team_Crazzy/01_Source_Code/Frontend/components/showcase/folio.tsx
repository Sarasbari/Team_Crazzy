"use client";
import {Portrait,ServiceMark,sampleLabel,sampleLocation} from "./local-print";
import {useState,type ReactNode} from "react";
import {MapPin,CheckCircle2,ChevronRight,Mic,Send} from "lucide-react";
import {Paper,Progress,type Copy} from "./paper";
import {caption,type Screen} from "./screens";
import {Bars,PaperMap,Print} from "./navigation";
import {advance,report,names,workers,flow,stageName,stageOf,type Ticket,type Role,type Stage} from "./cases";
import {Photos,type Evidence} from "./evidence";

export const targets:Partial<Record<Screen,Stage[]>>={
  askDetails:["routing"],route:["routing"],verify:["verify"],rework:["verify"],appeals:["disputed"],
  incoming:["assigned"],return:["assigned"],allocate:["accepted"],blocked:["blocked"],reassign:["blocked"],quality:["quality"],inspect:["quality"],sendBack:["quality"],
  job:["allocated"],map:["allocated","started"],site:["allocated"],checklist:["started"],photos:["started"],block:["started"],notes:["started"],submit:["started"],submitted:["quality","verify","response"],returned:["allocated"],
  confirm:["response"],cleanup:["quality","verify","closed"],escalate:["routing","assigned","blocked"]
};
export function matches(page:Screen,r:Ticket){
  if(page==="returned")return stageOf(r)==="allocated"&&r.history.some(x=>x.stage==="quality");
  if(page==="cleanup")return r.service==="Sanitation";
  if(page==="escalations")return r.escalated||stageOf(r)==="blocked"||stageOf(r)==="disputed";
  if(page==="escalate"&&r.escalated)return false;
  return targets[page]?.includes(stageOf(r))??true;
}
export type LocalDiary={
  selectedMember?:string;selectedWorker?:string;
  resident:string;area:string;notice:string;pending:string;verified:boolean;following:boolean;checks:Record<string,number[]>;
  draft:{title:string;site:string;service:string};note:Record<string,string>;permissions:Record<string,boolean>;log:string[];alerts:boolean;
};
export function initialDiary():LocalDiary{
  return {resident:names.citizen,area:"CIDCO",notice:"",pending:"",verified:false,following:false,checks:{},
    draft:{title:"",site:"",service:"Water supply"},note:{},permissions:{},log:[],alerts:true};
}
type Props={role:Role;t:Copy;page:Screen;diary:LocalDiary;patch:(change:Partial<LocalDiary>)=>void;
  rows:Ticket[];ticket?:Ticket;visit:(page:Screen,row?:Ticket)=>void;title:(row:Ticket)=>string;services:Record<string,string>;
  add:(ticket:Ticket)=>void;save:(ticket:Ticket)=>void;photos:Record<string,Evidence>;attach:(key:string,x:Evidence)=>void;
  person:string;setPerson:(name:string)=>void;comments:string[];comment:(text:string,i?:number)=>void;vote:string;voteFor:(s:string)=>void;
  menu:ReactNode;live?:()=>void;nextId:number};
export function Folio(p:Props){
 const {t,role,page,diary:d,patch,visit,title,rows,ticket:r,services}=p;
 const [text,write]=useState("");
 const [feedback,say]=useState("");
 const team=d.selectedWorker??workers[0]!;
 const [service,unit]=useState(r?.service??"Water supply");
 const [reason,setReason]=useState("");
 const [status,byStatus]=useState("all");
 const [filter,filterBy]=useState("");
 const person=d.selectedMember??names.department;
 const pick=(selectedMember:string)=>patch({selectedMember});
 const [period,periodSet]=useState("all");
 const [mark,pin]=useState(0);
 const [due,deadline]=useState("");
 const [priority,rank]=useState("normal");
 const done=t("Saved","सहेजा","जतन केले");
 const action=t("Continue","आगे बढ़ें","पुढे चला");
 const empty=t("No matching cases","कोई शिकायत नहीं","तक्रारी नाहीत");
 const natural=role==="citizen"?"cases":role==="worker"?"jobs":role==="admin"?"monitor":role==="department"?"orders":"queue";
 const count=(worker:string)=>rows.filter(x=>x.worker===worker&&stageOf(x)!=="closed").length;
 const who=role==="worker"?p.person:role==="citizen"?d.resident:names[role];
 const entry=d.draft;
 const update=(part:Partial<typeof entry>)=>patch({draft:{...entry,...part}});
 const saved=(change:Partial<LocalDiary>)=>{patch(change);say(done)};
 const prompt=t("Add a note","टिप्पणी लिखें","नोंद लिहा");
 const note=<label>{prompt}<textarea rows={3} value={text} onChange={e=>write(e.target.value)} maxLength={500}/></label>;
 const btn=(label:string,onClick:()=>void,alt=false)=><button type="button" className={alt?"nv-link":"nv-primary"} onClick={onClick}>{label}</button>;
 const link=(name:Screen,x?:Ticket)=>btn(caption(name,t),()=>visit(name,x),true);
 const selectService=(v:string,set:(s:string)=>void)=><label>{t("Department","विभाग","विभाग")}<select value={v} onChange={e=>set(e.target.value)}>{Object.entries(services).map(([id,label])=><option key={id} value={id}>{label}</option>)}</select></label>;
 const brief=(x:Ticket)=><div className="js-brief"><strong>{x.id} · {title(x)}</strong><span className="nv-chip" data-state={stageOf(x)}>{stageName(stageOf(x),t)}</span><small><MapPin size={14}/> {sampleLocation(t,x.id,x.location)} · {services[x.service]}</small></div>;
 const record=(x:Ticket)=>{const s=stageOf(x); if(role==="worker")return s==="started"?"checklist":s==="allocated"?"job":"jobHistory";
   if(role==="department")return s==="quality"?"inspect":s==="accepted"?"allocate":s==="blocked"?"reassign":"detail";
   if(role==="citizen")return s==="response"?"confirm":"track";
   if(role==="admin")return "history";
   return s==="verify"?"verify":s==="disputed"?"appeals":"detail"};
 const list=(items:Ticket[],target?:Screen)=>items.length?items.map(x=><button className="nv-row" key={x.id} onClick={()=>visit(target??record(x),x)}><ServiceMark service={x.service}/>{brief(x)}<ChevronRight size={16}/></button>):<p>{empty}</p>;
 const members=workers.map(w=><button className="nv-row" key={w} aria-pressed={w===team} onClick={()=>patch({selectedWorker:w})}><Portrait role="worker"/><span className="js-row-text"><strong>{sampleLabel(t,w)}</strong><small>{t("Active jobs","सक्रिय काम","सक्रिय कामे")} · {count(w)}</small></span>{w===team&&<CheckCircle2/>}</button>);
 const notice=d.notice||t("Water supply at 4 PM","शाम 4 बजे जल आपूर्ति","संध्याकाळी ४ वाजता पाणीपुरवठा");
 const lines=rows.flatMap(x=>x.history.map(h=>({x,h})));
 function render():ReactNode{
  switch(page){
   case "welcome":return <div className="js-home"><Paper t={t} scene="citizen" story/><div><h2>{t("Your village, in your hands.","आपका गाँव, आपके हाथों में।","आपलं गाव, आपल्या हातात.")}</h2>
    {p.live?btn(t("Google sign-in","Google से प्रवेश","Google ने प्रवेश"),p.live):<p>{t("Google sign-in requires the connected app.","Google के लिए ऑनलाइन ऐप खोलें।","Google साठी ऑनलाइन अ‍ॅप उघडा.")}</p>}
    {btn(t("Browse as guest","अतिथि के रूप में देखें","पाहुणे म्हणून पहा"),()=>visit("nearby"))}{link("report")}</div></div>;
   case "setup":return <form onSubmit={e=>{e.preventDefault();const f=new FormData(e.currentTarget);patch({resident:String(f.get("name")),area:String(f.get("area")),verified:false});visit("profile")}}>
    <Portrait role="citizen"/><label>{t("Name","नाम","नाव")}<input name="name" required defaultValue={d.resident} maxLength={60}/></label>
    <label>{t("Village","गाँव","गाव")}<select name="area" defaultValue={d.area}>{["CIDCO","Taroda","Ganesh Wadi"].map(area=><option value={area} key={area}>{sampleLabel(t,area)}</option>)}</select></label>
    <button className="nv-primary">{t("Save","सहेजें","जतन करा")}</button></form>;
   case "officerProfile":case "profile":return <><div className="js-id"><Portrait role={role}/><div><h3>{sampleLabel(t,who)}</h3>{role==="citizen"?sampleLabel(t,d.area):role==="worker"?services["Water supply"]:caption(role==="admin"?"district":role==="officer"?"officerHome":"departmentHome",t)} · {sampleLabel(t,"Nanded")}</div></div>
    {role==="citizen"&&<><p>{d.verified?t("Residence verified","निवास सत्यापित","निवास पडताळला"):t("Verification pending","जाँच बाकी","पडताळणी बाकी")}</p>{link("setup")}</>}
    {role==="worker"&&<label>{caption("team",t)}<select value={p.person} onChange={e=>p.setPerson(e.target.value)}>{workers.map(w=><option key={w} value={w}>{sampleLabel(t,w)}</option>)}</select></label>}
    {link(natural)}{link("inbox")}</>;
   case "today":return <><Paper scene={role==="worker"?"worker":"village"} t={t}/><h3>{t("Namaste","नमस्ते","नमस्कार")}, {sampleLabel(t,who)}</h3>
    {role==="citizen"?<><p className="js-alert">{notice}</p>{link("report")}{link("village")}</>:link("jobs")}{list(rows.slice(0,2))}</>;
   case "report":return <><label>{t("Describe the issue","समस्या बताएँ","समस्या सांगा")}<textarea rows={5} value={entry.title} onChange={e=>update({title:e.target.value})} maxLength={120}/></label>
    {selectService(entry.service,s=>update({service:s}))}
    {p.live&&<button className="nv-link" onClick={p.live}><Mic/>{t("Use voice in the connected app","ऑनलाइन ऐप में बोलें","ऑनलाइन अ‍ॅपमध्ये बोला")}</button>}
    {btn(action,()=>entry.title.trim()?visit("location"):say(t("Describe the issue first","पहले समस्या बताएँ","आधी समस्या सांगा")))}</>;
   case "location":case "map":return <><PaperMap t={t} points={[d.area,"School Road","Ganesh Wadi"].map(v=>sampleLabel(t,v))} onSelect={i=>{pin(i);if(page==="location")update({site:[d.area,"School Road","Ganesh Wadi"].map(v=>sampleLabel(t,v))[i]!})}}/>
    {page==="location"?<><label>{t("Address","पता","पत्ता")}<input value={entry.site} onChange={e=>update({site:e.target.value})}/></label>
    {btn(t("Confirm location","स्थान की पुष्टि","ठिकाण निश्चित करा"),()=>entry.site.trim()?visit("review"):say(t("Enter an address","पता लिखें","पत्ता लिहा")))}</>:r&&<>{brief(r)}<p>{t("Landmark","पहचान","खूण")} · {[d.area,"School Road","Ganesh Wadi"].map(v=>sampleLabel(t,v))[mark]}</p>{link("site",r)}</>}</>;
   case "review":return !entry.title.trim()||!entry.site.trim()?<>
    <Paper scene="citizen" t={t}/>
    <h3>{t("Finish your report","शिकायत पूरी करें","तक्रार पूर्ण करा")}</h3>
    <p>{entry.title.trim()||t("Describe what needs fixing.","समस्या का विवरण लिखें।","समस्येचे वर्णन लिहा.")}</p>
    <p><MapPin size={16}/> {entry.site.trim()||t("Choose the location of the issue.","समस्या का स्थान चुनें।","समस्येचे ठिकाण निवडा.")}</p>
    {btn(action,()=>visit(entry.title.trim()?"location":"report"))}</>:<><h3>{entry.title}</h3><p>{entry.site} · {services[entry.service]}</p>{link("report")}
    {btn(t("Submit report","शिकायत भेजें","तक्रार पाठवा"),()=>{if(!entry.title.trim()||!entry.site.trim()){visit("report");return}
      const row=report(p.nextId,entry.title,entry.site,entry.service);row.history[0]!.person=d.resident;p.add(row);update({title:"",site:""});visit("receipt",row)})}</>;
   case "cases":case "queue":case "incoming":case "orders":case "blocked":case "quality":case "jobs":case "monitor":case "escalations":case "inbox":{
    const items=rows.filter(x=>matches(page,x)&&[x.id,x.location,sampleLocation(t,x.id,x.location),title(x)].join(" ").toLowerCase().includes(filter.toLowerCase()));
    const groups=Array.from(new Set(items.map(stageOf)));
    return <><label>{t("Search","खोजें","शोधा")}<input type="search" value={filter} onChange={e=>{filterBy(e.target.value);byStatus("all")}}/></label>
    {page!=="inbox"&&groups.length>1&&<div className="js-filters">{["all",...groups.slice(0,2)].map(g=><button key={g} aria-pressed={g===status} onClick={()=>byStatus(g)}>{g==="all"?t("All","सभी","सर्व"):stageName(g as Stage,t)} ({g==="all"?items.length:items.filter(x=>stageOf(x)===g).length})</button>)}{groups.length>2&&<select aria-label={t("Filter status","स्थिति से छाँटें","स्थितीनुसार निवडा")} value={groups.slice(2).some(g=>g===status)?status:""} onChange={e=>byStatus(e.target.value||"all")}>
      <option value="">{t("More","अन्य","आणखी")}</option>{groups.slice(2).map(g=><option key={g} value={g}>{stageName(g,t)} ({items.filter(x=>stageOf(x)===g).length})</option>)}
    </select>}</div>}
    {page==="inbox"?lines.slice().reverse().filter(a=>items.includes(a.x)).slice(0,20).map(({x,h},i)=><button key={i} className="nv-row" onClick={()=>visit(record(x),x)}><span>{x.id} · {title(x)}<strong>{stageName(h.stage,t)}</strong>{sampleLabel(t,h.person)}</span></button>):list(items.filter(x=>status==="all"||stageOf(x)===status))}
    {page==="cases"&&entry.title&&link("report")}</>}
   case "team":return <>{members}{btn(caption("allocate",t),()=>visit("allocate"))}</>;
   case "nearby":case "district":case "incidents":{
    const displayed=page==="nearby"?rows.filter(x=>x.id==="NV-309"):rows;
    return <><PaperMap t={t} points={displayed.map(title)} onSelect={i=>{const x=displayed[i]!;visit(page==="nearby"?"public":record(x),x)}}/>{list(displayed,page==="nearby"?"public":undefined)}</>}
   case "public":return <><Print tile={2}/>{rows.filter(x=>x.id==="NV-309").map(x=><div key={x.id}>{brief(x)}</div>)}
    {btn(d.following?t("Following","अनुसरण जारी","अनुसरण सुरू"):t("Follow","अनुसरण करें","अनुसरण करा"),()=>patch({following:!d.following}))}
    <h3>{t("Comments","टिप्पणियाँ","प्रतिक्रिया")}</h3>{p.comments.map((c,i)=><p key={i}>{c}</p>)}{note}
    {btn(t("Comment","टिप्पणी करें","प्रतिक्रिया द्या"),()=>{if(text.trim()){p.comment(text);write("")}})}</>;
   case "village":return <><p className="js-alert">{notice}</p><Print tile={5}/><h3>{t("School roof repair begins","स्कूल की छत की मरम्मत शुरू","शाळेच्या छताची दुरुस्ती सुरू")}</h3>
     <p>{t("What should we prioritise?","किसे प्राथमिकता दें?","प्राधान्य कोणाला द्यावे?")}</p>
     {["Roads","Sanitation"].map(s=><button className="nv-row" key={s} disabled={!!p.vote} onClick={()=>p.voteFor(s)}>{services[s]} {p.vote===s&&"✓"}</button>)}
     {link("ask")}</>;
   case "ask":return <><p className="js-alert">{notice}</p><form onSubmit={e=>{e.preventDefault();say(text);write("")}}><label>{t("Ask about water or a case ID","पानी या शिकायत क्रमांक के बारे में पूछें","पाणी किंवा तक्रार क्रमांक विचारा")}<input required value={text} onChange={e=>write(e.target.value)}/></label>
    <button className="nv-primary"><Send size={16}/>{t("Ask","पूछें","विचारा")}</button></form>
    {feedback&&(rows.some(x=>feedback.toUpperCase().includes(x.id))?list(rows.filter(x=>feedback.toUpperCase().includes(x.id))):<p>{/water|पानी|पाणी/i.test(feedback)?notice:t("Try a case number or water supply.","शिकायत क्रमांक या जल आपूर्ति पूछें।","तक्रार क्रमांक किंवा पाणीपुरवठा विचारा.")}</p>)}{link("village")}</>;
   case "notices":case "publish":return <><Print tile={7}/><p>{notice}</p>{note}
    {btn(t("Preview notice","पूर्वावलोकन","पूर्वावलोकन"),()=>{if(text.trim())patch({pending:text})})}
    {d.pending&&<><p className="js-alert">{d.pending}</p>{btn(t("Publish","प्रकाशित करें","प्रकाशित करा"),()=>{saved({notice:d.pending,pending:""});write("")})}</>}</>;
   case "residence":return <><Print tile={5}/><h3>{sampleLabel(t,d.resident)}</h3><p>{sampleLabel(t,d.area)} · {sampleLabel(t,"Nanded")}</p>
    {btn(t("Approve","मंजूर करें","मंजूर करा"),()=>saved({verified:true}))}{btn(t("Request correction","सुधार माँगें","दुरुस्ती मागा"),()=>saved({verified:false}),true)}</>;
   case "moderation":return <><Print tile={2}/><h3>{caption("public",t)}</h3>
    {p.comments.length?p.comments.map((c,i)=><div key={i}><p>{c}</p>{btn(t("Remove","हटाएँ","काढा"),()=>p.comment("",i))}</div>):<p>{t("No comments to review","कोई टिप्पणी नहीं","प्रतिक्रिया नाहीत")}</p>}</>;
   case "departments":case "reports":case "insights":case "performance":case "departmentReport":{
     const metrics=Object.entries(services).filter(([s])=>period==="all"||s===period).map(([key,label])=>{
       const items=rows.filter(x=>x.service===key);return {key,label,total:items.length,closed:items.filter(x=>stageOf(x)==="closed").length};
     });
     return <><label>{caption("departments",t)}<select value={period} onChange={e=>periodSet(e.target.value)}><option value="all">{t("All","सभी","सर्व")}</option>
     {Object.entries(services).map(([id,label])=><option value={id} key={id}>{label}</option>)}</select></label>
     <Bars items={metrics.map(x=>[x.label,page==="performance"?Math.round(100*x.closed/(x.total||1)):x.total])}/>
     <p>{page==="performance"?t("Closed (%)","बंद (%)","बंद (%)"):caption("cases",t)}</p>
     {metrics.map(x=><div className="js-brief" key={x.key}><b>{x.label}</b>{x.closed} / {x.total} {stageName("closed",t)}</div>)}
     {page==="reports"&&<a className="nv-primary" download="district.csv" href={"data:text/csv;charset=utf-8,"+encodeURIComponent(["Service,Total,Closed",...metrics.map(x=>[x.label,x.total,x.closed].join(","))].join("\r\n"))}>{t("Download CSV","CSV डाउनलोड","CSV डाउनलोड")}</a>}</>}
   case "directory":case "access":return <><label>{caption("directory",t)}<select value={person} onChange={e=>pick(e.target.value)}>{[names.officer,names.department,...workers].map(w=><option key={w} value={w}>{sampleLabel(t,w)}</option>)}</select></label>
    <h3>{sampleLabel(t,person)}</h3>{page==="directory"?<>{[names.officer,names.department,...workers].map(w=><button className="nv-row" key={w} onClick={()=>pick(w)}><Portrait role={w===names.officer?"officer":w===names.department?"department":"worker"}/>{sampleLabel(t,w)} · {d.permissions[w]===false?t("Inactive","निष्क्रिय","निष्क्रिय"):t("Active","सक्रिय","सक्रिय")}</button>)}{link("access")}</>:
    <><label><input type="checkbox" checked={d.permissions[person]!==false} onChange={e=>saved({permissions:{...d.permissions,[person]:e.target.checked},log:[...d.log,person+" "+(e.target.checked?"✓":"×")]})}/>{t("Active","सक्रिय","सक्रिय")}</label>{link("audit")}</>}</>;
   case "audit":return <>{d.log.map((s,i)=><p key={i}>{s}</p>)}{lines.map(({x,h},i)=><div className="js-brief" key={i}><strong>{x.id}</strong>{sampleLabel(t,h.person)} · {stageName(h.stage,t)}<small>{sampleLabel(t,h.note)}</small></div>)}</>;
   case "health":return <><p>{t("Offline sample · Local checks only","नमूना · स्थानीय जाँच","नमुना · स्थानिक तपासणी")}</p>{btn(t("Check now","जाँचें","तपासा"),()=>say(rows.every(x=>!!x.history.length&&!!flow[stageOf(x)])?t("Case history available","इतिहास उपलब्ध है","इतिहास उपलब्ध"):empty))}</>;
   case "settings":return <><label><input type="checkbox" checked={d.alerts} onChange={e=>saved({alerts:e.target.checked})}/>{caption("inbox",t)}</label>{link("access")}{link("reports")}{link("health")}</>;
  }
  if(!r)return <><p>{empty}</p>{link(natural)}</>;
  const stage=stageOf(r),[owner,,, ,,,en,hi,mr]=flow[stage];
  const history=<ol>{r.history.map((h,i)=><li key={i}><b>{stageName(h.stage,t)}</b> · {sampleLabel(t,h.person)}<p>{sampleLabel(t,h.note)}</p></li>)}</ol>;
  const checks=d.checks[r.id]??[];
  const verify=[t("Inspect the site","स्थल की जाँच","स्थळ तपासा"),t("Complete repair","मरम्मत पूरी","दुरुस्ती पूर्ण"),t("Test repair","फिर जाँचें","दुरुस्ती तपासा")];
  const tasks=verify.map((v,i)=><label key={i}><input type="checkbox" checked={checks.includes(i)} onChange={e=>patch({checks:{...d.checks,[r.id]:e.target.checked?[...checks,i]:checks.filter(k=>k!==i)}})}/>{v}</label>);
  const picture=p.photos[r.id];
  const proof=picture?.before||picture?.after?<Photos files={picture} t={t}/>:r.id==="NV-103"||r.id==="NV-101"?<div className="js-pair">{[0,1].map(i=><div key={i}><Print tile={i+(r.id==="NV-103"?3:0)}/>{i?t("After","बाद","नंतर"):t("Before","पहले","पूर्वी")}</div>)}</div>:null;
  const back=["askDetails","return","block","sendBack","rework"].includes(page);
  function submit(reverse=back){
    if(!r||owner!==role)return;
    const message=[reason,text||d.note[r.id]].filter(Boolean).join(" · ");
    if((reverse||stage==="started"||stage==="info")&&!message){say(prompt);return}
    if(d.permissions[who]===false){say(t("Inactive","निष्क्रिय","निष्क्रिय"));return}
    if(["accepted","blocked"].includes(stage)&&d.permissions[team]===false){say(t("Choose an active worker","सक्रिय कर्मचारी चुनें","सक्रिय कर्मचारी निवडा"));return}
    let updated=advance(r,role,message,reverse,team,service);
    if(page==="route")updated={...updated,priority,due};
    p.save(updated);
    if(page==="submit"&&!reverse)visit("submitted",updated);
  }
  const advanceButton=owner===role?btn(back?caption(page,t):t(en,hi,mr),()=>submit()):link(natural,r);
  const stageBar=<Progress t={t} step={flow[stage][2]}/>;
  switch(page){
   case "receipt":case "submitted":return <div className="js-stamp"><CheckCircle2 size={54}/>{brief(r)}<Paper scene={page==="receipt"?"village":"department"} t={t}/>{stageBar}{link(page==="receipt"?"track":"jobHistory",r)}</div>;
   case "history":case "track":case "jobHistory":case "journey":return <>{brief(r)}{stageBar}{history}{role==="citizen"&&owner===role&&(stage==="info"?<>{note}{advanceButton}</>:stage==="response"?link("confirm",r):advanceButton)}{role==="admin"&&link("audit")}</>;
   case "detail":case "job":return <>{brief(r)}{r.id==="NV-104"&&<Print tile={0}/>}<PaperMap points={[sampleLocation(t,r.id,r.location)]} onSelect={()=>visit(role==="worker"?"map":"journey",r)} t={t}/>
     <p>{sampleLabel(t,r.history.at(-1)?.note??"")}</p>{role==="officer"&&stage==="routing"?<>{link("route",r)}{link("askDetails",r)}</>:role==="worker"?link("site",r):advanceButton}
     {role==="department"&&stage==="assigned"&&link("return",r)}</>;
   case "allocate":case "reassign":return <>{brief(r)}{members}{note}{advanceButton}</>;
   case "route":return <>{brief(r)}{selectService(service,unit)}<label>{t("Priority","प्राथमिकता","प्राधान्य")}<select value={priority} onChange={e=>rank(e.target.value)}><option value="normal">{t("Normal","सामान्य","सामान्य")}</option><option value="urgent">{t("Urgent","तत्काल","तातडीचे")}</option></select></label>
   <label>{t("Due date","अंतिम तिथि","अंतिम मुदत")}<input type="date" value={due} onChange={e=>deadline(e.target.value)}/></label>{note}{advanceButton}</>;
   case "verify":case "inspect":case "cleanup":case "confirm":return <>{brief(r)}{proof}{stageBar}<p>{sampleLabel(t,r.history.at(-1)?.note??"")}</p>
   {owner===role&&<>{note}{advanceButton}{page==="confirm"?btn(t("Still unresolved","समस्या बाकी है","समस्या कायम"),()=>submit(true),true):link(role==="officer"?"rework":"sendBack",r)}</>}{link(role==="citizen"?"track":"journey",r)}</>;
   case "site":case "returned":return <>{brief(r)}{r.id==="NV-112"&&<Print tile={8}/>}<p>{sampleLabel(t,r.history.at(-1)?.note??"")}</p>{stageBar}{link("map",r)}{advanceButton}</>;
   case "checklist":return <>{brief(r)}{tasks}<progress value={checks.length} max={3}/>{link("photos",r)}{link("notes",r)}{link("block",r)}</>;
   case "photos":return <>{brief(r)}<Photos files={picture??{}} change={v=>p.attach(r.id,v)} t={t}/>{link("notes",r)}</>;
   case "notes":return <>{brief(r)}<label>{caption("notes",t)}<textarea value={d.note[r.id]??""} onChange={e=>patch({note:{...d.note,[r.id]:e.target.value}})}/></label>{tasks}{link("submit",r)}</>;
   case "submit":return <>{brief(r)}{proof}<p>{d.note[r.id]}</p>{link("notes",r)}{advanceButton}</>;
   case "escalate":return <>{brief(r)}{note}{btn(caption("escalate",t),()=>text.trim()?p.save({...r,escalated:true,history:[...r.history,{stage,person:who,role,note:text}]}):say(prompt))}</>;
   case "appeals":return <>{brief(r)}{history}{note}{advanceButton}</>;
   case "askDetails":case "return":case "rework":case "sendBack":case "block":return <>{brief(r)}
    {page!=="askDetails"&&<label>{t("Reason","कारण","कारण")}<select value={reason} onChange={e=>setReason(e.target.value)}><option value="">—</option>
      {(page==="block"?[t("No access","प्रवेश नहीं","प्रवेश नाही"),t("Missing part","पुर्जा नहीं है","भाग उपलब्ध नाही")]:page==="return"?[t("Wrong department","गलत विभाग","चुकीचा विभाग")]:[t("Incomplete repair","अधूरी मरम्मत","अपूर्ण दुरुस्ती"),t("Issue persists","समस्या जारी","समस्या कायम")]).map((v,i)=><option key={i}>{v}</option>)}</select></label>}
    {note}{advanceButton}</>;
  }
  return list(rows)
 }
 return <article className="js-folio nv-story" data-screen={page}>
   <header><h2>{caption(page,t)}</h2>{p.menu}</header>
   {render()}{feedback&&<p role="status" className="js-alert">{feedback}</p>}
 </article>
}
