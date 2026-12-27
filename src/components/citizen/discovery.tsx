"use client";

import {EvidenceNotices} from "../paper/evidence-check";
import { useEffect, useState } from "react";
import { Bell, Compass, House, MapPin, PenLine, Star } from "lucide-react";
import { NANDED_HQ_LOCALITIES } from "@/lib/constants/nanded";
import {publicLabel} from "./public-label";
import type { Filters, Page, Issue, Subscription, Point } from "@/lib/discovery";
import type { Copy } from "@/components/resolution/model";
import { IssueMap } from "./issue-map";
import { CollectiveInbox, Participation } from "./collective";
import { VillageInbox } from "./village";
import { IntelligenceInbox } from "./intelligence";
import s from "./discovery.module.css";

type Entry={event:string;at:string;seen:boolean;label:string;id?:string;receipt?:string;category?:Issue["category"];locality?:string;due?:string;department?:string};
type Detail=Issue & {timeline:{at:string;status:Issue["status"]}[]};
type Cursor={after:string;asOf:number};
type Mode=Filters["view"]|"inbox";
const initial:Filters={view:"home",sort:"rank",radius:1000};
const paths=["home","nearby","following","resolved","inbox"] as const;

async function request<T,>(token:string|undefined,body:string,signal?:AbortSignal):Promise<T>{
  const res=await fetch("/api/v1/discovery",{method:"POST",cache:"no-store",signal,
    headers:{"Content-Type":"application/json",...(token?{Authorization:"Bearer "+token}:{})},body});
  if(!res.ok) throw Error();
  return res.json();
}

// A response belongs to one session, filter set and revision only.
function useRead<T>(token:string|undefined,body:string,revision:number){
  const [snapshot,set]=useState<{key:string;value?:T;error?:boolean}>();
  const key=JSON.stringify([body,revision]);
  useEffect(()=>{
    if(!body) return;
    const abort=new AbortController();
    request<T>(token,body,abort.signal).then(value=>{
      if(!abort.signal.aborted)set({key,value});
    }).catch(()=>{if(!abort.signal.aborted)set({key,error:true});});
    return ()=>abort.abort();
  },[token,body,key]);
  return body && snapshot?.key===key?snapshot:undefined;
}

export function Discovery({token,t,report,initialMode,issue,back}:{token?:string;t:Copy;report:()=>void;initialMode:Mode;issue?:string;back:()=>void}){
  const [mode,modeTo]=useState<Mode>(initialMode);
  const [filter,set]=useState<Filters>({...initial,view:initialMode==="inbox"?"home":initialMode});
  const [revision,refresh]=useState(0);
  const [map,setMap]=useState(false);
  const [selected,open]=useState(issue??"");
  const [geo,locate]=useState<{point:Point;located:number}>();
  const [denied,deny]=useState(false);
  const [cursor,page]=useState<Cursor>();
  const [mail,nextMail]=useState<{after:string;event:string}>();
  const [busy,pending]=useState(false);
  const [failed,fail]=useState(false);
  const [expanded,expand]=useState(true);
  const nearby=mode==="nearby";
  const manual=nearby && !geo && !filter.area;
  const labels={
    home:t("Home","होम","मुख्यपृष्ठ"),nearby:t("Nearby","आसपास","जवळपास"),
    following:t("Following","फ़ॉलो कर रहे हैं","फॉलो करत आहात"),resolved:t("Resolved","हल किया गया","निराकरण झाले"),
    inbox:t("Inbox","इनबॉक्स","इनबॉक्स"),
  };
  const categoryName=(code:string)=>publicLabel(t,code);
  const statuses:Record<string,string>={"Submitted":t("Submitted","दर्ज","दाखल"),"In Progress":t("In progress","कार्य जारी","काम सुरू"),
    Resolved:labels.resolved,Closed:t("Closed","बंद","बंद"),published:t("Published","प्रकाशित","प्रकाशित"),overdue:t("Overdue","समय सीमा पार","मुदत संपली")};
  const reasons={home:t("In your home area","आपके क्षेत्र में","तुमच्या परिसरात"),area:t("Followed locality","चुना क्षेत्र","निवडलेला परिसर"),
    issue:labels.following,category:t("Followed category","चुनी श्रेणी","निवडलेला प्रकार"),recent:t("District update","ज़िला अपडेट","जिल्हा अपडेट"),
    older:t("Still unresolved","अब भी लंबित","अजून प्रलंबित"),nearby:labels.nearby};
  const locale=t("en-IN","hi-IN","mr-IN");
  const date=(at:string)=>new Date(at).toLocaleString(locale,{dateStyle:"medium",timeStyle:"short"});
  const inbox=mode==="inbox";
  const feed=useRead<Page>(token,JSON.stringify({op:"feed",...(manual||inbox?initial:filter),
    ...(!manual&&!inbox?cursor:{}),...(nearby?geo:{})}),revision);
  const detail=useRead<Detail>(token,selected?JSON.stringify({op:"detail",id:selected}):"",revision);
  const messages=useRead<{messages:Entry[];more:boolean}>(token,inbox&&token?JSON.stringify({op:"inbox",...mail}):"",revision);
  const data=feed?.value;
  const subscriptions=data?.subscriptions??[];
  const area=filter.area;
  const reload=()=>{refresh(n=>n+1);fail(false);};
  useEffect(()=>{
    const update=()=>refresh(n=>n+1);
    const link=()=>{
      const id=location.hash.slice(7);
      if(location.hash.startsWith("#issue=") && /^[0-9a-f-]{36}$/i.test(id)){
        expand(true);open(id);update();
      }
    };
    window.addEventListener("hashchange",link);
    const frame=requestAnimationFrame(link);
    const timer=setInterval(update,60000);
    window.addEventListener("focus",update);
    document.addEventListener("close",update,true);
    document.addEventListener("visibilitychange",update);
    return ()=>{clearInterval(timer);cancelAnimationFrame(frame);window.removeEventListener("hashchange",link);
      document.removeEventListener("close",update,true);window.removeEventListener("focus",update);document.removeEventListener("visibilitychange",update);};
  },[]);
  useEffect(()=>{
    if(!geo)return;
    const timeout=setTimeout(()=>{locate(undefined);deny(true);page(undefined);set(f=>({...f,sort:"rank"}));},Math.max(0,geo.located+300000-Date.now()));
    return ()=>clearTimeout(timeout);
  },[geo]);
  function navigate(view:Mode){
    modeTo(view);expand(true);open("");page(undefined);nextMail(undefined);setMap(false);locate(undefined);deny(false);
    set({...initial,view:view==="inbox"?"home":view});reload();
  }
  function change(values:Partial<Filters>){
    set(f=>({...f,...values}));page(undefined);open("");
  }
  function gps(){
    const fallback=()=>{deny(true);locate(undefined);change({area:undefined,sort:"rank"});};
    if(!navigator.geolocation)return fallback();
    navigator.geolocation.getCurrentPosition(pos=>{
      if(Date.now()-pos.timestamp>300000 || pos.coords.accuracy>500) return fallback();
      deny(false);locate({point:[pos.coords.latitude,pos.coords.longitude],located:pos.timestamp});
      change({area:undefined,sort:"nearest"});
    },fallback,{maximumAge:0,timeout:10000});
  }
  async function mutate(input:object){
    pending(true);fail(false);
    try{await request(token,JSON.stringify(input));page(undefined);reload();}
    catch{fail(true);refresh(n=>n+1);}finally{pending(false);}
  }
  function subscribe(kind:Subscription["kind"],target:string){
    if(!token || !data)return null;
    const current=subscriptions.find(x=>x.kind===kind && x.target===target);
    const save=(enabled:boolean,alerts:boolean)=>void mutate({op:"subscribe",kind,target,enabled,alerts});
    const follow=kind==="issue"?t("Follow issue","समस्या फ़ॉलो करें","समस्या फॉलो करा"):
      kind==="area"?t("Follow locality","क्षेत्र फ़ॉलो करें","परिसर फॉलो करा"):t("Follow category","श्रेणी फ़ॉलो करें","प्रकार फॉलो करा");
    return <div className={s.row}>
      <button type="button" disabled={busy} aria-pressed={!!current} onClick={()=>save(!current,true)}>
        {current?t("Unfollow","फ़ॉलो हटाएँ","फॉलो थांबवा"):follow}
      </button>
      {current && <label><input type="checkbox" disabled={busy} checked={current.alerts}
        onChange={e=>save(true,e.target.checked)}/> {t("Inbox updates","इनबॉक्स अपडेट","इनबॉक्स अपडेट")}</label>}
    </div>;
  }
  function select(title:string,value:string|undefined,options:Record<string,string>,update:(n:string)=>void){
    return <label>{title}<select value={value??""} onChange={e=>update(e.target.value)}>
      {Object.entries(options).map(([key,label])=><option key={key} value={key}>{label}</option>)}
    </select></label>;
  }
  const all=t("All","सभी","सर्व");
  const hint=t("Sign in through My Cases to follow issues and receive updates.","अपडेट के लिए मेरी शिकायतें में साइन इन करें।","अपडेटसाठी माझ्या तक्रारीमध्ये साइन इन करा.");
  const item=detail?.value;
  const buttons=[House,Compass,Star,MapPin,Bell];
  return <section className={s.shell} aria-label={t("Community issues","स्थानीय समस्याएँ","स्थानिक समस्या")}>
    <nav className={s.row}>
      {paths.map((path,i)=>{
        const Icon=buttons[i]!;
        return <button type="button" key={path} aria-pressed={expanded&&mode===path} onClick={()=>navigate(path)}>
          <Icon size={16} aria-hidden/>{labels[path]}{path==="inbox"&&!!data?.unread&&<b>{data.unread}</b>}
        </button>;
      })}
      <button type="button" onClick={report}><PenLine size={16}/>{t("Report","दर्ज करें","तक्रार करा")}</button>
    </nav>
    {expanded && <div className={s.body}>
      <div className={s.row}>
        <h2>{labels[mode]}</h2>
        <button type="button" onClick={()=>{page(undefined);nextMail(undefined);reload();}}>{t("Refresh","रीफ़्रेश","रीफ्रेश")}</button>
        <button type="button" onClick={back}>{t("Back home","होम पर लौटें","मुख्यपृष्ठावर परत")}</button>
      </div>
      {inbox&&<EvidenceNotices key={revision} t={t} access={token}/> }{!inbox&&data?.home && <p>{t("Saved home","घर","घर")} · {data.home}</p>}
      {(failed || feed?.error || detail?.error || messages?.error) && <p role="alert">{t("Unavailable. Refresh or sign in again.","उपलब्ध नहीं। रीफ़्रेश करें या दोबारा साइन इन करें।","उपलब्ध नाही. रीफ्रेश करा किंवा पुन्हा साइन इन करा.")}</p>}
      {selected ? <>
        <button type="button" onClick={()=>{open("");reload();}}>← {labels[mode]}</button>
        {item && <article>
          <h3>{categoryName(item.category)}</h3>
          <p>{item.locality} · {publicLabel(t,item.department)} · {statuses[item.status]}</p>
          <a href={"#issue="+item.id}>{t("Issue link","समस्या का लिंक","समस्येची लिंक")}</a>
          {item.affected!==undefined && <p>{t("Affected","प्रभावित","बाधित")} · {item.affected}</p>}
          {item.confirmations!==undefined && <p>{t("Community confirmations","स्थानीय पुष्टि","स्थानिक पुष्टी")} · {item.confirmations}</p>}
          <p>{item.audience==="local"?t("Verified residents only","केवल सत्यापित निवासी","फक्त पडताळलेले रहिवासी"):t("Public","सार्वजनिक","सार्वजनिक")}</p>
          <h3>{t("Official timeline","आधिकारिक घटनाक्रम","अधिकृत घटनाक्रम")}</h3>
          <ol className={s.events}>
            <li>{statuses.published} · {date(item.published)}</li>
            {item.timeline.map((e,i)=><li key={i}>{statuses[e.status]} · {date(e.at)}</li>)}
          </ol>
          {!token && <p>{hint}</p>}
          {subscribe("issue",item.id)}
          {subscribe("category",item.category)}
          {subscribe("area",item.locality)}
        </article>}
        {process.env.NEXT_PUBLIC_M3_COLLECTIVE==="true" && !detail?.error &&
          <Participation key={selected} issue={selected} token={token} revision={revision} t={t} report={report}
            resolved={item?.status==="Closed"||item?.status==="Resolved"}/>}
      </> : inbox ? <>
        {!token && <p>{hint}</p>}
        {process.env.NEXT_PUBLIC_M4_VILLAGE==="true" && token &&
          <VillageInbox token={token} t={t} revision={revision}/>}
        {process.env.NEXT_PUBLIC_M4_VILLAGE==="true" && process.env.NEXT_PUBLIC_M5_INTELLIGENCE==="true" && token &&
          <IntelligenceInbox token={token} t={t} revision={revision}/>}
        {process.env.NEXT_PUBLIC_M3_COLLECTIVE==="true" && token &&
          <details><summary>{t("Community activity","समुदाय की गतिविधियाँ","समुदायातील घडामोडी")}</summary><CollectiveInbox t={t} token={token} revision={revision} open={open}/></details>}
        {token && <details>
          <summary>{t("Followed updates","फ़ॉलो किए अपडेट","फॉलो केलेले अपडेट")}</summary>
          {data && <>
          <label><input type="checkbox" checked={!!data.daily} disabled={busy} onChange={e=>void mutate({
            op:"preferences",daily:e.target.checked,quiet:!!data.quiet})}/>{t("Daily summary at 8 am","रोज़ सुबह 8 बजे","दररोज सकाळी ८ वाजता")}</label>
          <label><input type="checkbox" checked={!!data.quiet} disabled={busy} onChange={e=>void mutate({
            op:"preferences",daily:!!data.daily,quiet:e.target.checked})}/>{t("Mute alerts from 10 pm to 8 am","शांत समय · रात 10 से सुबह 8","शांत वेळ · रात्री १० ते सकाळी ८")}</label>
          </>}
        </details>}
        {messages?.value?.messages.map(e=><article key={e.event}>
          <small>{date(e.at)}</small>
          <h3>{e.category?categoryName(e.category):e.receipt} · {statuses[e.label]}</h3>
          <p>{[e.locality||(e.department?publicLabel(t,e.department):""),e.due&&t("Due","समय सीमा","मुदत")+" "+date(e.due)].filter(Boolean).join(" · ")}</p>
          <div className={s.row}>
            {e.id && <button type="button" onClick={()=>open(e.id!)}>{t("View timeline","घटनाक्रम","घटनाक्रम")}</button>}
            {!e.seen && <button type="button" disabled={busy} onClick={()=>void mutate({op:"seen",event:e.event})}>{t("Mark read","पढ़ा हुआ चिह्नित करें","वाचले म्हणून नोंदवा")}</button>}
          </div>
        </article>)}
        {messages?.value?.messages.length===0 && <p>{t("No updates","कोई अपडेट नहीं","अपडेट नाहीत")}</p>}
        {messages?.value?.more && <button type="button" onClick={()=>{
          const last=messages.value!.messages.at(-1)!;nextMail({after:last.at,event:last.event});
        }}>{t("Older updates","पुराने अपडेट","जुने अपडेट")}</button>}
      </> : <>
        {mode==="following" && (!token?<p>{hint}</p>:subscriptions.filter(x=>x.kind!=="issue").map(x=>
          <div key={x.target}><strong>{x.target}</strong>{subscribe(x.kind,x.target)}</div>))}
        {nearby && <>
          <div className={s.row}>
            <button type="button" onClick={gps}>{t("Use current location","वर्तमान स्थान","सध्याचे ठिकाण")}</button>
            {select(t("Radius","दूरी","अंतर"),String(filter.radius),{"500":"500 m","1000":"1 km","5000":"5 km","10000":"10 km"},v=>change({radius:Number(v) as Filters["radius"]}))}
          </div>
          {geo && <p>{t("Current location · distances to area centres","वर्तमान स्थान से क्षेत्र केंद्रों की दूरी","सध्याच्या ठिकाणापासून केंद्रांचे अंतर")}</p>}
          {manual && <p role="status">{denied?t("We couldn’t find your location. Choose a locality.","स्थान उपलब्ध नहीं। क्षेत्र चुनें।","स्थान उपलब्ध नाही. परिसर निवडा."):t("Choose a locality or use GPS.","क्षेत्र चुनें या GPS का उपयोग करें।","परिसर निवडा किंवा GPS वापरा.")}</p>}
        </>}
        <div className={s.filters}>
          {select(t("Locality","क्षेत्र","परिसर"),area,{"":nearby?"—":all,...Object.fromEntries(NANDED_HQ_LOCALITIES.map(a=>[a,a]))},
            v=>{locate(undefined);deny(false);change({area:v||undefined,sort:"rank"});})}
          {select(t("Sort","क्रम","क्रम"),filter.sort,{rank:t("For you","आपके लिए","तुमच्यासाठी"),latest:t("Latest","नवीनतम","नवीनतम"),
            ...(geo?{nearest:t("Nearest","निकटतम","सर्वात जवळ")}:{ }),impact:t("Most affected","सबसे प्रभावित","सर्वाधिक प्रभावित"),resolved:t("Recently resolved","हाल में हल","अलीकडे निराकरण")},v=>change({sort:v as Filters["sort"]}))}
        </div>
        {area && subscribe("area",area)}
        <details>
          <summary>{t("Search and filters","खोज और फ़िल्टर","शोध आणि फिल्टर")}</summary>
          <div className={s.filters}>
            <label>{t("Area or report number","क्षेत्र या शिकायत क्रमांक","परिसर किंवा तक्रार क्रमांक")}<input maxLength={80} value={filter.query??""} onChange={e=>change({query:e.target.value})}/></label>
            {select(t("Category","श्रेणी","प्रकार"),filter.category,{"":all,...Object.fromEntries(["C001","C003","C007"].map(id=>[id,categoryName(id)]))},v=>change({category:v||undefined}))}
            {select(t("Department","विभाग","विभाग"),filter.department,{"":all,...Object.fromEntries(["D001","D002","D003"].map(id=>[id,publicLabel(t,id)]))},v=>change({department:v||undefined}))}
            {select(t("Urgency","प्राथमिकता","प्राधान्य"),filter.urgency,{"":all,LOW:t("Low","कम","कमी"),MEDIUM:t("Medium","मध्यम","मध्यम"),HIGH:t("High","उच्च","उच्च"),CRITICAL:t("Critical","अति आवश्यक","तातडीचे")},v=>change({urgency:v||undefined}))}
            {select(t("Status","स्थिति","स्थिती"),filter.status,{"":all,...Object.fromEntries(["Submitted","In Progress","Resolved","Closed"].map(v=>[v,statuses[v]!]))},v=>change({status:v||undefined}))}
            {select(t("Updated within days","दिनों के भीतर अपडेट","दिवसांत अपडेट"),String(filter.days??""),{"":all,1:"1",7:"7",30:"30",90:"90"},v=>change({days:Number(v)||undefined}))}
            <label><input type="checkbox" checked={!!filter.confirmed} onChange={e=>change({confirmed:e.target.checked})}/>{t("With confirmations","पुष्टि सहित","पुष्टीसह")}</label>
          </div>
        </details>
        {filter.category && subscribe("category",filter.category)}
        {filter.sort==="impact" && !data?.cards.some(c=>c.affected!==undefined) && <p>{t("No published counts yet. Showing latest first.","अभी आँकड़े उपलब्ध नहीं। नवीनतम पहले।","आकडे उपलब्ध नाहीत. नवीनतम प्रथम.")}</p>}
        {!manual && <>
          <div className={s.row}>
            <button type="button" aria-pressed={!map} onClick={()=>setMap(false)}>{t("List","सूची","यादी")}</button>
            <button type="button" aria-pressed={map} onClick={()=>setMap(true)}>{t("Map","मानचित्र","नकाशा")}</button>
          </div>
          {data?.cards.length===0 && <p>{t("No matching public updates.","कोई मिलान नहीं।","जुळणारे अपडेट नाहीत.")}</p>}
          {map && data?<IssueMap cards={data.cards} origin={geo?.point} open={open} t={t}/>:
            data?.cards.map(c=><article key={c.id} data-issue={c.id}>
              <small>{reasons[c.reason]} · {date(c.updated)}</small>
              <h3>{categoryName(c.category)}</h3>
              <p>{c.locality} · {statuses[c.status]} {c.distance!==null && " · "+c.distance+" m"}</p>
              {c.affected!==undefined && <small>{t("Affected","प्रभावित","बाधित")} · {c.affected} </small>}
              <button type="button" onClick={()=>open(c.id)}>{t("View timeline","घटनाक्रम","घटनाक्रम")}</button>
            </article>)}
          {cursor && <button type="button" onClick={()=>page(undefined)}>{t("First page","पहला पृष्ठ","पहिले पान")}</button>}
          {data?.after && <button type="button" onClick={()=>page({after:data.after!,asOf:data.asOf})}>{t("Next page","अगला पृष्ठ","पुढील पान")}</button>}
        </>}
      </>}
      {(!feed || (selected && !detail) || (inbox && token && !messages)) && <p role="status">{t("Loading…","लोड हो रहा है…","लोड होत आहे…")}</p>}
    </div>}
  </section>;
}
