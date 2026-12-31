"use client";

import {sampleNotice} from "./public-label";
import {useEffect,useRef,useState,type FormEvent} from "react";
import {Bell,Bookmark,CalendarDays,ArrowLeft,Landmark,MapPin,Volume2} from "lucide-react";
import type {Copy} from "@/components/resolution/model";
import {NANDED_TALUKAS,TALUKA_LOCALITIES,type NandedTaluka} from "@/lib/constants/nanded";
import type {Place,VillageEntry as Item,VillageBoard as Board,VillageKind as Kind} from "@/lib/village";
import s from "./village.module.css";
import {Intelligence} from "./intelligence";

type Props={token?:string;t:Copy};
type Action=Record<string,unknown>;
type Apply=(action:Action)=>Promise<boolean>;
type Report=(area:Place,reference:string)=>void;
type Alert=Place & {id:string;version:number;title?:string;event?:string;state:string;correction?:string};
const fullCommunity=process.env.NEXT_PUBLIC_FULL_COMMUNITY==="true";
const kinds:Kind[]=fullCommunity?["notice","meeting","scheme","project","poll","community"]:["notice","meeting","scheme","project"];
const languages={en:"English",hi:"हिन्दी",mr:"मराठी"};
function labels(t:Copy):Record<string,string>{
  return {
    notice:t("Announcements","घोषणाएँ","घोषणा"),meeting:t("Meetings","बैठकें","सभा"),
    scheme:t("Schemes","योजनाएँ","योजना"),project:t("Projects","परियोजनाएँ","प्रकल्प"),
    community:t("Community","समुदाय","समुदाय"),poll:t("Advisory polls","सलाहकार मतदान","सल्लागार मतदान"),
    water:t("Water","पानी","पाणी"),power:t("Power","बिजली","वीज"),roads:t("Roads","सड़कें","रस्ते"),
    health:t("Health","स्वास्थ्य","आरोग्य"),school:t("School","स्कूल","शाळा"),agriculture:t("Agriculture","कृषि","शेती"),
    emergency:t("Emergency","आपातकाल","आपत्कालीन"),general:t("General","सामान्य","सामान्य"),
    reported:t("Reported","दर्ज","दाखल"),active:t("Active","सक्रिय","सक्रिय"),overdue:t("Overdue","विलंबित","मुदत संपली"),
    resolved:t("Resolved","हल हुई","निराकरण झाले"),published:t("Published","प्रकाशित","प्रकाशित"),
    corrected:t("Corrected","संशोधित","दुरुस्त"),scheduled:t("Scheduled","निर्धारित","नियोजित"),
    cancelled:t("Cancelled","रद्द","रद्द"),draft:t("Draft","मसौदा","मसुदा"),expired:t("Expired","समाप्त","कालबाह्य"),
    returned:t("Changes requested","बदलाव आवश्यक","बदल आवश्यक"),denied:t("Rejected","अस्वीकृत","नामंजूर"),
    appealed:t("Appeal pending","अपील लंबित","अपील प्रलंबित"),pending:t("Awaiting review","समीक्षा बाकी","तपासणी बाकी"),
    reminder:t("Starts within an hour","एक घंटे में शुरू","एका तासात सुरू"),saved:t("Saved","सहेजा","जतन केले"),
    all:t("Latest","नवीनतम","नवीनतम"),work:t("My submissions","मेरे प्रस्ताव","माझ्या नोंदी"),
    new:t("Create","बनाएँ","तयार करा"),archive:t("Archive","संग्रह","संग्रह"),
  };
}
function fmt(iso:string,t:Copy){
  return new Date(iso).toLocaleString(t("en-IN","hi-IN","mr-IN"),{dateStyle:"medium",timeStyle:"short",timeZone:"Asia/Kolkata"})+" IST";
}
function localTime(iso:string|number){
  return new Date(new Date(iso).getTime()+330*60000).toISOString().slice(0,16);
}
async function send<T>(data:Action,token?:string,signal?:AbortSignal):Promise<T>{
  const res=await fetch("/api/v1/village",{method:"POST",body:JSON.stringify(data),signal,cache:"no-store",
    headers:{"Content-Type":"application/json",...(token?{Authorization:"Bearer "+token}:{})}});
  if(!res.ok)throw Error(String(res.status));
  return res.json();
}
function useBoardData<T>(action:Action,token:string|undefined,revision:number){
  const body=JSON.stringify(action);
  const key=body+":"+revision;
  const [state,set]=useState<{key:string;data?:T}>();
  useEffect(()=>{
    const abort=new AbortController();
    send<T>(JSON.parse(body),token,abort.signal).then(data=>{
      if(!abort.signal.aborted)set({key,data});
    }).catch(()=>{if(!abort.signal.aborted)set({key});});
    return ()=>abort.abort();
  },[body,key,token]);
  return state?.key===key?state:undefined;
}

export function VillageInbox({token,t,revision}:Props & {revision:number}){
  const response=useBoardData<Alert[]>({op:"inbox"},token,revision);
  const words=labels(t);
  if(!response?.data?.length)return null;
  return <section className={s.alerts}>
    <h3>{t("Village reminders","गाँव की याद दिलाएँ","गावातील स्मरणपत्रे")}</h3>
    {response.data.map(a=><article key={a.id}>
      <strong>{words[a.state]} · {a.locality}</strong>
      <p>{a.title}</p>
      {a.correction && <p>{a.correction}</p>}
      {a.event && <time>{fmt(a.event,t)}</time>}
    </article>)}
  </section>;
}

function Summary({item,t}:{item:Item;t:Copy}){
  const c=item.content;
  const preferred=t("en","hi","mr") as typeof c.lang;
  const [manual,setManual]=useState<{item:string;ui:string;language:typeof c.lang}>();
  const requested=manual?.item===item.id&&manual.ui===preferred?manual.language:preferred;
  const lang=requested===c.lang||c.translations?.[requested]?requested:c.lang;
  const choose=(language:typeof c.lang)=>setManual({item:item.id,ui:preferred,language});
  const words=labels(t);
  const [speaking,speak]=useState(false);
  const [noVoice,unavailable]=useState(false);
  const current=sampleNotice(item.office,lang===c.lang?c.body:c.translations?.[lang]||c.body);
  const speech=useRef<SpeechSynthesisUtterance|null>(null);
  function stop(){
    if(speech.current)window.speechSynthesis.cancel();
    speech.current=null;speak(false);
  }
  useEffect(()=>()=>{if(speech.current)window.speechSynthesis.cancel();},[current,lang]);
  function listen(){
    if(speaking){stop();return;}
    if(!("speechSynthesis" in window)){unavailable(true);return;}
    const utterance=new SpeechSynthesisUtterance(current);
    utterance.lang=lang+"-IN";
    utterance.onend=()=>speak(false);
    utterance.onerror=()=>{speak(false);unavailable(true);};
    speech.current=utterance;
    window.speechSynthesis.cancel();window.speechSynthesis.speak(utterance);speak(true);
  }
  return <>
    <div className={s.row}>
      <strong className={s.badge}>{item.kind==="community"?t("Resident post","नागरिक पोस्ट","नागरिकाची पोस्ट"):
        item.office==="Nanded training office"?t("Sample notice","नमूना सूचना","नमुना सूचना"):t("Official","आधिकारिक","अधिकृत")+" · "+item.office}</strong>
      <span>{words[item.state]}</span>
      {c.urgent && <strong>{words.emergency}</strong>}
    </div>
    <h3>{c.title}</h3>
    <small>{words[item.kind]} {c.topic && "· "+words[c.topic]} · {fmt(item.starts,t)} – {fmt(item.ends,t)}</small>
    {item.correction && <p className={s.change}>{words.corrected} · {item.correction}</p>}
    {preferred!==lang&&lang===c.lang&&<small>{t("Showing the original language","मूल भाषा में दिखाया गया है","मूळ भाषेत दाखवले आहे")}</small>}
    <p lang={lang}>{current}</p>
    {c.event && <p><CalendarDays size={16}/> {fmt(c.event,t)} {c.venue && " · "+c.venue}</p>}
    {c.minutes && <p>{t("Minutes","कार्यवृत्त","इतिवृत्त")} · {c.minutes}</p>}
    {item.kind==="project" && <>
      <p>{c.department} · {c.milestone}</p>
      <p>{t("Budget","बजट","अर्थसंकल्प")} · {c.budget && c.budgetSource?
        <a href={c.budgetSource} target="_blank" rel="noopener noreferrer">{c.budget}</a>:t("Unavailable","उपलब्ध नहीं","उपलब्ध नाही")}</p>
      <a href={c.source} target="_blank" rel="noopener noreferrer">{t("Source record","स्रोत अभिलेख","मूळ नोंद")}</a>
      {item.updated && <small> · {t("Last updated","अंतिम अपडेट","अंतिम अपडेट")} {fmt(item.updated,t)}</small>}
    </>}
    {c.attachment && <p><a href={c.attachment} target="_blank" rel="noopener noreferrer">{t("Open attachment","संलग्नक खोलें","जोडपत्र उघडा")} {c.photoDate}</a></p>}
    <div className={s.row}>
      <button type="button" onClick={listen}><Volume2 size={16}/>{speaking?t("Stop","रोकें","थांबा"):t("Listen","सुनें","ऐका")}</button>
      {Object.keys(languages).map(code=>{
        const key=code as keyof typeof languages;
        return (c.lang===key||c.translations?.[key]) && <button type="button" key={key} aria-pressed={lang===key}
          onClick={()=>{stop();choose(key);}}>{languages[key]}{key===c.lang?" · "+t("Original","मूल","मूळ"):""}</button>;
      })}
    </div>
    {noVoice && <small>{t("Audio unavailable on this device.","ऑडियो उपलब्ध नहीं।","ऑडिओ उपलब्ध नाही.")}</small>}
  </>;
}

function Editor({t,board,editing,run,busy}:{t:Copy;board:Board;editing?:Item;run:Apply;busy:boolean}){
  const [kind,set]=useState<Kind>(editing?.kind??(board.office?"notice":"community"));
  const [lang,language]=useState(editing?.content.lang??t("en","hi","mr") as "en"|"hi"|"mr");
  const [id]=useState(()=>editing?.id??crypto.randomUUID());
  const [created]=useState(()=>Date.now());
  const [preview,show]=useState<Item>();
  const c=editing?.content;
  const words=labels(t);
  const revise=editing && editing.state!=="draft" && kind!=="community";
  const when=(value?:string)=>value?localTime(value):"";
  function prepare(event:FormEvent<HTMLFormElement>){
    event.preventDefault();
    const f=new FormData(event.currentTarget);
    const get=(name:string)=>String(f.get(name)??"").trim();
    const time=(name:string)=>new Date(get(name)+":00+05:30").toISOString();
    const content:Record<string,unknown>={title:get("title"),body:get("body"),lang};
    for(const key of ["topic","venue","minutes","department","milestone","source","budget","budgetSource","attachment","photoDate"]){
      if(get(key))content[key]=get(key);
    }
    if(get("event"))content.event=time("event");
    if(get("urgent"))content.urgent=true;
    if(kind==="poll")content.options=get("options").split("\n").map(x=>x.trim()).filter(Boolean);
    if(kind!=="community")content.translations=Object.fromEntries(Object.keys(languages).filter(k=>k!==lang&&get(k)).map(k=>[k,get(k)]));
    show({kind,id,office:kind==="community"?undefined:board.office,state:kind==="community"?"pending":"draft",
      version:editing?.version??1,content:content as Item["content"],starts:time("starts"),ends:time("ends"),correction:get("reason")||undefined});
  }
  return <form className={s.editor} onSubmit={prepare} onChange={()=>show(undefined)}>
    <h3>{editing?t("Revise","संशोधन","सुधारणा"):words.new} · {board.locality}</h3>
    {!editing && <label>{t("Content type","सामग्री प्रकार","मजकूर प्रकार")}
      <select value={kind} onChange={e=>set(e.target.value as Kind)}>
        {(board.office?kinds:["community"]).map(k=><option key={k} value={k}>{words[k]}</option>)}
      </select></label>}
    <label>{t("Title","शीर्षक","शीर्षक")}<input name="title" maxLength={120} required defaultValue={c?.title}/></label>
    <label>{t("Original language","मूल भाषा","मूळ भाषा")}<select value={lang} onChange={e=>language(e.target.value as typeof lang)}>
      {Object.entries(languages).map(([k,v])=><option key={k} value={k}>{v}</option>)}
    </select></label>
    <label>{kind==="meeting"?t("Agenda","कार्यसूची","कार्यसूची"):t("Message","संदेश","संदेश")}
      <textarea name="body" required maxLength={1600} defaultValue={c?.body}/></label>
    <div className={s.fields}>
      <label>{t("Publish from","प्रकाशन समय","प्रकाशन वेळ")} · IST<input type="datetime-local" name="starts" required defaultValue={when(editing?.starts)||localTime(created)}/></label>
      <label>{t("Expires","समाप्ति","समाप्ती")} · IST<input type="datetime-local" name="ends" required defaultValue={when(editing?.ends)||localTime(created+7*86400000)}/></label>
    </div>
    {kind==="notice" && <>
      <label>{t("Topic","विषय","विषय")}<select name="topic" defaultValue={c?.topic??"general"}>
        {["general","water","power","roads","health","school","agriculture","emergency"].map(k=><option key={k} value={k}>{words[k]}</option>)}
      </select></label>
      <label><input type="checkbox" name="urgent" defaultChecked={c?.urgent}/>{t("Urgent alert","तत्काल सूचना","तातडीची सूचना")}</label>
    </>}
    {kind==="poll"?<label>{t("Options · 2 to 5, one per line","विकल्प · 2 से 5, एक प्रति पंक्ति","पर्याय · २ ते ५, प्रत्येक ओळीवर एक")}
      <textarea name="options" required defaultValue={c?.options?.join("\n")}/></label>:
      kind!=="community" && <label>{t("Event time","कार्यक्रम का समय","कार्यक्रमाची वेळ")} · IST
        <input type="datetime-local" name="event" required={kind==="meeting"} defaultValue={when(c?.event)}/></label>}
    {kind==="meeting" && <>
      <label>{t("Venue","स्थान","ठिकाण")}<input name="venue" required defaultValue={c?.venue}/></label>
      <label>{t("Minutes","कार्यवृत्त","इतिवृत्त")}<textarea name="minutes" defaultValue={c?.minutes}/></label>
    </>}
    {kind==="project" && <>
      <label>{t("Department","विभाग","विभाग")}<input required name="department" defaultValue={c?.department}/></label>
      <label>{t("Milestone","प्रगति","टप्पा")}<input required name="milestone" defaultValue={c?.milestone}/></label>
      <label>{t("Project record URL","परियोजना रिकॉर्ड URL","प्रकल्प नोंद URL")}<input required type="url" name="source" defaultValue={c?.source}/></label>
      <label>{t("Budget with source only","केवल स्रोत सहित बजट","स्रोतासहच अर्थसंकल्प")}<input name="budget" defaultValue={c?.budget}/></label>
      <label>{t("Budget source URL","बजट स्रोत URL","अर्थसंकल्प स्रोत URL")}<input type="url" name="budgetSource" defaultValue={c?.budgetSource}/></label>
      <label>{t("Photo date","फ़ोटो दिनांक","फोटो दिनांक")}<input type="date" name="photoDate" defaultValue={c?.photoDate}/></label>
    </>}
    {kind!=="community" && <>
      <label>{t("Approved attachment URL","अनुमोदित संलग्नक URL","मंजूर जोडपत्र URL")}<input type="url" name="attachment" placeholder="https://" defaultValue={c?.attachment}/></label>
      <details><summary>{t("Reviewed translations","समीक्षित अनुवाद","तपासलेली भाषांतरे")}</summary>
        {Object.entries(languages).filter(([k])=>k!==lang).map(([k,v])=><label key={k}>{v}
          <textarea name={k} maxLength={1600} defaultValue={c?.translations?.[k as typeof lang]}/></label>)}
      </details>
    </>}
    {revise && <label>{t("What changed?","क्या बदला?","काय बदलले?")}<input name="reason" maxLength={240} required/></label>}
    <button disabled={busy}>{t("Preview","पूर्वावलोकन","पूर्वदृश्य")}</button>
    {preview && <article className={s.card}>
      <Summary item={preview} t={t}/>
      {preview.content.options?.map(option=><p key={option}>{option}</p>)}
      <button className={s.primary} type="button" disabled={busy} onClick={()=>void run({
        op:editing?"edit":"create",kind,id,content:preview.content,starts:preview.starts,ends:preview.ends,
        ...(editing?{version:editing.version,reason:preview.correction,screened:true}:{})})}>
        {kind==="community"?t("Submit for review","समीक्षा के लिए भेजें","तपासणीसाठी पाठवा"):revise?
          t("Publish checked correction","जाँचा संशोधन प्रकाशित करें","तपासलेली दुरुस्ती प्रकाशित करा"):t("Save draft","मसौदा सहेजें","मसुदा जतन करा")}
      </button>
    </article>}
  </form>;
}

function Work({item,t,edit,run,busy}:{item:Item;t:Copy;edit:()=>void;run:Apply;busy:boolean}){
  const words=labels(t);
  const key={id:item.id,version:item.version};
  return <article className={s.card}>
    <Summary item={item} t={t}/>
    {item.content.options?.map((option,index)=><p key={index}>{option}</p>)}
    {item.reason && <p>{item.reason}</p>}
    {item.mine?<>
      {item.state==="draft" && <button type="button" className={s.primary} disabled={busy}
        onClick={()=>void run({...key,op:"publish",screened:true})}>{t("Publish reviewed draft","समीक्षित मसौदा प्रकाशित करें","तपासलेला मसुदा प्रकाशित करा")}</button>}
      {item.state==="denied" && <button type="button" disabled={busy}
        onClick={()=>void run({...key,op:"appeal"})}>{t("Appeal","अपील","अपील")}</button>}
      {(item.state==="draft" || item.kind!=="poll" && ["published","scheduled","returned","denied"].includes(item.state)) &&
        <button type="button" onClick={edit}>{t("Edit","संपादित करें","संपादन")}</button>}
      {!["expired","cancelled"].includes(item.state) && <details>
        <summary>{t("Withdraw","वापस लें","मागे घ्या")}</summary>
        <form onSubmit={e=>{e.preventDefault();void run({...key,op:"cancel",reason:new FormData(e.currentTarget).get("reason")});}}>
          <label>{t("Reason for withdrawal","वापसी का कारण","मागे घेण्याचे कारण")}<input name="reason" required maxLength={240}/></label>
          <button disabled={busy}>{t("Confirm withdrawal","वापसी की पुष्टि","मागे घेण्याची पुष्टी")}</button>
        </form>
      </details>}
    </>:<form onSubmit={e=>{
      e.preventDefault();
      const form=new FormData(e.currentTarget);
      void run({...key,op:"review",decision:form.get("decision"),reason:form.get("reason"),screened:true});
    }}>
      <label>{t("Decision","निर्णय","निर्णय")}<select name="decision" required defaultValue="">
        <option value="" disabled>—</option>
        <option value="published">{t("Approve","स्वीकृत","मंजूर")}</option>
        <option value="returned">{words.returned}</option>
        <option value="denied">{words.denied}</option>
      </select></label>
      <label>{t("Reason for author","लेखक को कारण","लेखकासाठी कारण")}<input name="reason" required maxLength={240}/></label>
      <label><input required type="checkbox"/>{t("Checked dates, safety and privacy","तारीख, सुरक्षा और गोपनीयता जाँची","तारीख, सुरक्षा आणि गोपनीयता तपासली")}</label>
      <button disabled={busy}>{t("Record decision","निर्णय दर्ज करें","निर्णय नोंदवा")}</button>
    </form>}
  </article>;
}

function Card({t,token,item,board,run,busy,report}:Props & {item:Item;board:Board;run:Apply;busy:boolean;report:Report}){
  const key={id:item.id,version:item.version};
  const expired=item.state==="expired";
  const c=item.content;
  const canVote=token && board.verified && !expired && !item.voted;
  return <article id={"notice-"+item.id} tabIndex={-1} className={s.card}>
    <Summary t={t} item={item}/>
    {item.kind==="poll" && <form onSubmit={e=>{
      e.preventDefault();
      void run({...key,op:"vote",choice:Number(new FormData(e.currentTarget).get("choice"))});
    }}>
      <strong>{t("Advisory only · one vote per verified resident","केवल सलाह · प्रति सत्यापित निवासी एक मत","फक्त सल्ला · प्रत्येक पडताळलेल्या रहिवाशाचे एक मत")}</strong>
      {c.options?.map((option,i)=><label key={i}>
        {canVote && <input type="radio" name="choice" value={i} required/>}
        {option}{item.results?.[i]!==undefined && " · "+item.results[i]}
      </label>)}
      {expired && <small>{t("Small vote totals are hidden.","छोटी संख्या नहीं दिखाई जाती।","लहान मतसंख्या लपवली आहे.")}</small>}
      {item.voted && <strong>{t("Vote recorded","मत दर्ज","मत नोंदवले")}</strong>}
      {canVote && <button disabled={busy}>{t("Cast vote","मत दें","मत द्या")}</button>}
      {!board.verified && !expired && <small>{t("Verified local residence required.","स्थानीय निवास सत्यापन आवश्यक।","स्थानिक निवास पडताळणी आवश्यक.")}</small>}
    </form>}
    {item.kind==="project" && <button type="button"
      onClick={()=>report({taluka:board.taluka,locality:board.locality},t("Project","परियोजना","प्रकल्प")+" · "+c.title+" · "+item.id)}>
      {t("Report a related issue","संबंधित शिकायत करें","संबंधित तक्रार करा")}</button>}
    {token && !expired && item.kind!=="community" && <div className={s.row}>
      <button type="button" disabled={busy} aria-pressed={!!item.saved}
        onClick={()=>void run({...key,op:"save",saved:!item.saved,remind:false})}>
        <Bookmark size={16}/>{item.saved?t("Unsave","हटाएँ","काढा"):t("Save notice","सूचना सहेजें","सूचना जतन करा")}</button>
      {c.event && Date.parse(c.event)>Date.parse(board.asOf) && <button type="button" disabled={busy} aria-pressed={!!item.remind}
        onClick={()=>void run({...key,op:"save",saved:true,remind:!item.remind})}>
        <Bell size={16}/>{item.remind?t("Reminder on","अनुस्मारक चालू","स्मरणपत्र चालू"):t("Remind one hour before","एक घंटे पहले याद दिलाएँ","एक तास आधी आठवण")}</button>}
    </div>}
  </article>;
}

export function Village({token,t,report,initialPlace,ask,entry,back,initialTab="all"}:Props & {report:Report;initialPlace?:Place;ask:boolean;entry?:string;back:()=>void;initialTab?:string}){
  const [place,select]=useState<Place|undefined>(initialPlace);
  const target=useRef(entry);
  const [tab,view]=useState(initialTab);
  const [revision,refresh]=useState(0);
  const [editing,edit]=useState<Item>();
  const [busy,lock]=useState(false);
  const [error,fail]=useState("");
  const [done,success]=useState(false);
  const words=labels(t);
  const response=useBoardData<Board>({op:"board",...place},token,revision);
  const data=response?.data;
  useEffect(()=>{
    if(!data||!target.current)return;
    document.getElementById("notice-"+target.current)?.focus();
    target.current=undefined;
  },[data]);
  const current=place??(data?.locality?{taluka:data.taluka,locality:data.locality}:undefined);
  const next=()=>refresh(x=>x+1);
  const newest=data?.items.find(x=>kinds.includes(x.kind)&&x.kind!=="community" && x.state!=="expired");
  useEffect(()=>{
    if(tab==="new")return;
    const reload=()=>refresh(x=>x+1);
    const timer=setInterval(reload,60000);
    document.addEventListener("close",reload,true);
    document.addEventListener("visibilitychange",reload);
    return ()=>{clearInterval(timer);document.removeEventListener("close",reload,true);document.removeEventListener("visibilitychange",reload);};
  },[tab]);
  function switchTo(key:string,item?:Item){view(key);edit(item);fail("");success(false);}
  async function run(action:Action){
    if(!current||busy)return false;
    lock(true);fail("");success(false);
    try{
      await send({...current,...action},token);
      if(["create","edit","review","appeal","cancel"].includes(String(action.op)))switchTo("work");
      if(action.op==="publish")switchTo("all");
      success(true);next();return true;
    }catch(err){
      fail(err instanceof Error && err.message==="400"?
        t("Check dates, links and options. Remove personal details.","तारीख, लिंक और विकल्प जाँचें। निजी विवरण हटाएँ।","तारखा, दुवे व पर्याय तपासा. खाजगी माहिती काढा."):
        t("Could not save. Refresh and check access.","सहेजा नहीं गया। रीफ़्रेश करें।","जतन झाले नाही. रीफ्रेश करा."));
      return false;
    }finally{lock(false);}
  }
  const title=t("My Village","मेरा गाँव","माझे गाव");
  const items=data?.items.filter(item=>kinds.includes(item.kind)).filter(item=>tab==="archive"?item.state==="expired":
    item.state!=="expired" && (item.kind===tab || tab==="all" && item.kind!=="community"))??[];
  return <section aria-label={title} className={s.shell}>
    <button className={s.banner} type="button" aria-label={t("Back home","होम पर लौटें","मुख्यपृष्ठावर परत")} onClick={back}>
      <Landmark size={25}/><span><strong>{title}</strong>
        <small>{current?.locality||t("Browse local updates","स्थानीय समाचार","स्थानिक बातम्या")}
        {newest?" · "+newest.content.title:""}</small></span><ArrowLeft size={20}/>
    </button>
    <div className={s.body}>
      <div className={s.row}>
        <label><MapPin size={16}/>{t("Choose an area","क्षेत्र चुनें","परिसर निवडा")}
          <select aria-label={t("Choose an area","क्षेत्र चुनें","परिसर निवडा")} disabled={busy} value={current?current.taluka+"|"+current.locality:""}
            onChange={e=>{const [taluka,locality]=e.target.value.split("|");select({taluka:taluka!,locality:locality!});switchTo("all");}}>
            <option disabled value="">—</option>
            {NANDED_TALUKAS.map(taluka=><optgroup label={taluka} key={taluka}>
              {TALUKA_LOCALITIES[taluka as NandedTaluka].map(area=><option value={taluka+"|"+area} key={area}>{area}</option>)}
            </optgroup>)}
          </select>
        </label>
        {token && place && <button type="button" onClick={()=>{select(undefined);switchTo("all");}}>{t("Saved home","घर","घर")}</button>}
        <button type="button" onClick={()=>{next();fail("");}}>{t("Refresh","रीफ़्रेश","रीफ्रेश")}</button>
      </div>
      {data?.locality && <>
        <details><summary>{t("Reports this month","इस महीने की शिकायतें","या महिन्यातील तक्रारी")}</summary>
        <div className={s.stats}>{Object.entries(data.stats).map(([k,v])=><div key={k}><b>{v}</b>{words[k]}</div>)}</div>
          <small>{fmt(data.month,t)} – {fmt(data.asOf,t)}</small>
          <p>{t("Open reports still need work. Overdue reports have passed their due date.",
            "इस महीने प्रकाशित हर समस्या एक बार गिनी गई। हल और बंद मामले सक्रिय नहीं हैं। विलंबित मामले समय सीमा पार कर चुके हैं।",
            "या महिन्यात प्रकाशित झालेली प्रत्येक समस्या एकदा मोजली. निकाली व बंद प्रकरणे सक्रिय नाहीत. विलंबित प्रकरणांची मुदत संपली आहे.")}</p>
        </details>
      </>}
      {current && <nav className={s.row}>
        {["all",...kinds,"archive",...(token&&(fullCommunity||data?.office)?["new","work"]:[])].map(k=>
          <button key={k} type="button" disabled={busy} aria-pressed={tab===k} onClick={()=>switchTo(k)}>
            {k==="work" && data?.moderator?t("Submissions and review","प्रस्ताव और समीक्षा","नोंदी व तपासणी"):words[k]}
          </button>)}
      </nav>}
      {process.env.NEXT_PUBLIC_M5_INTELLIGENCE==="true"&&current&&tab!=="new"&&tab!=="work"&&
        <Intelligence key={current.taluka+"|"+current.locality} place={current} token={token} t={t} initialOpen={ask}
          publisher={!!data?.office} revision={revision} pin={()=>{if(!place)select(current);}} imported={()=>{switchTo("work");next();}}
          open={id=>{switchTo("all");requestAnimationFrame(()=>document.getElementById("notice-"+id)?.focus());}}/>}
      {(!response || busy) && <p role="status">{t("Loading…","लोड हो रहा है…","लोड होत आहे…")}</p>}
      {(error || response&&!data) && <p role="alert">{error||t("Updates unavailable. Retry.","अपडेट उपलब्ध नहीं।","अपडेट उपलब्ध नाहीत.")}</p>}
      {done && <p role="status">{t("Saved","सहेजा","जतन झाले")}</p>}
      {current && data && (tab==="new" && token&&(fullCommunity||data.office)?<Editor key={editing?.id??"new"} editing={editing} t={t} board={data} run={run} busy={busy}/>:
        tab==="work" && token?data.work.filter(item=>kinds.includes(item.kind)).map(item=><Work key={item.id+item.version} item={item} t={t} run={run} busy={busy} edit={()=>switchTo("new",item)}/>):
        items.map(item=><Card key={item.id+item.version} item={item} board={data} t={t} token={token} run={run} busy={busy} report={report}/>))}
      {data && (!current || tab!=="new" && !(tab==="work"?data.work:items).length) &&
        <p>{current?t("No entries here yet.","अभी कोई प्रविष्टि नहीं।","अद्याप नोंदी नाहीत."):t("Choose a locality.","क्षेत्र चुनें।","परिसर निवडा.")}</p>}
    </div>
  </section>;
}
