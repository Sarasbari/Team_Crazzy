"use client";

import {publicLabel} from "./public-label";
import {useEffect,useState,type FormEvent} from "react";
import {Volume2} from "lucide-react";
import type {Copy} from "@/components/resolution/model";
import type {Place,VillageEntry} from "@/lib/village";
import {questionLanguage,formatTime,local,type Language,type Answer,type Brief,type Reference,type Preferences} from "@/lib/intelligence";
import s from "./village.module.css";

const desktop=process.env.NEXT_PUBLIC_M5_BROWSER_ALERTS==="true";
type Props={token?:string;t:Copy};
type Project={id:string;content:VillageEntry["content"];verified_at:string};
type Alert={key:string;kind:string;at:string;locality:string;read:boolean;failed:boolean;
  payload:{title?:string;office?:string;current?:number;previous?:number;count?:number}};

async function request<T>(input:unknown,token?:string,signal?:AbortSignal):Promise<T>{
  const response=await fetch("/api/v1/intelligence",{method:"POST",signal,body:JSON.stringify(input),
    headers:{"Content-Type":"application/json",...(token?{Authorization:"Bearer "+token}:{})}});
  const data=await response.json();
  if(!response.ok)throw new Error(data.error);
  return data;
}

export function BrowserAlerts({token}:{token:string}){
  useEffect(()=>{
    if(!desktop||!("Notification" in window))return;
    let stopped=false,running=false;
    async function poll(){
      if(running||Notification.permission!=="granted"||!navigator.onLine)return;
      running=true;
      try{
        const job=await request<{lease?:string;key:string}>({op:"claim"},token);
        if(!job.lease||stopped)return;
        const check=await request<{ready:boolean}>({op:"ready",lease:job.lease},token);
        if(!check.ready||stopped||Notification.permission!=="granted")return;
        let result="sent";
        try{
          new Notification("NivaranOS",{tag:job.key,body:"Inbox · सूचना · सूचना पेटी"});
        }catch(err){result=err instanceof TypeError?"failed":"retry";}
        await request({op:"ack",lease:job.lease,result},token);
      }catch{/* The next poll can recover expired leases. */}
      finally{running=false;}
    }
    void poll();
    const timer=setInterval(poll,60000);
    window.addEventListener("civic-alerts",poll);
    return ()=>{stopped=true;clearInterval(timer);window.removeEventListener("civic-alerts",poll);};
  },[token]);
  return null;
}

export function IntelligenceInbox({token,t,revision}:Props & {revision:number}){
  const [items,set]=useState<Alert[]>([]);
  const [error,fail]=useState(false);
  const [tick,reload]=useState(0);
  useEffect(()=>{
    const abort=new AbortController();
    request<Alert[]>({op:"inbox"},token,abort.signal).then(list=>{
      if(!abort.signal.aborted){set(list);fail(false);}
    }).catch(()=>{if(!abort.signal.aborted){set([]);fail(true);}});
    return ()=>abort.abort();
  },[token,revision,tick]);
  return <div className={s.alerts}>
    {error&&<p role="alert">{t("Local alerts unavailable","अलर्ट उपलब्ध नहीं","सूचना उपलब्ध नाहीत")}</p>}
    {items.map(a=><div key={a.key}>
      <strong>{a.kind==="urgent"?"⚠ ":""}{a.locality} · {a.payload.title??(a.kind==="weekly"?
        t("Weekly brief","साप्ताहिक सारांश","साप्ताहिक सारांश")+" · "+a.payload.current+" "+t("new, previously","नए, पहले","नवीन, आधी")+" "+a.payload.previous:
        t("New issues yesterday","कल की समस्याएँ","कालच्या समस्या")+" · "+a.payload.count)}</strong>
      <p>{a.payload.office} {formatTime(a.at,t("en","hi","mr") as Language)}</p>
      {a.failed&&<p>{t("Browser delivery failed","ब्राउज़र अलर्ट विफल","ब्राउझर सूचना अयशस्वी")}</p>}
      {!a.read&&<button type="button" onClick={()=>request({op:"seen",key:a.key},token).then(()=>reload(v=>v+1)).catch(()=>fail(true))}>
        {t("Mark alert read","अलर्ट पढ़ लिया","सूचना वाचली")}</button>}
    </div>)}
  </div>;
}

function Sources({refs,lang,open}:{refs:Reference[];lang:Language;open:(id:string)=>void}){
  const t=local(lang);
  return refs.map((r,i)=><div key={r.type+r.id} className={s.source}>
    <strong>{r.type==="notice"&&"[S"+(i+1)+"] "}{r.title}</strong> · {r.authority}<br/>
    <small>{t("Updated","अद्यतन","बदल")} · {formatTime(r.updated,lang)}</small>
    {r.event&&<p>{t("Listed event","कार्यक्रम","कार्यक्रम")} · {formatTime(r.event,lang)}</p>}
    {r.correction&&<p className={s.change}>{r.correction}</p>}
    <p lang={r.original?lang:r.lang}>{r.quote}</p>
    {r.original&&<details><summary>{t("Original","मूल","मूळ")}</summary><p lang={r.lang}>{r.original}</p></details>}
    {r.lang&&r.lang!==lang&&!r.original&&<small>{t("Original language","मूल भाषा","मूळ भाषा")} · {r.lang}</small>}
    <div className={s.row}>
      {r.type==="notice"&&<button type="button" onClick={()=>open(r.id)}>{t("View entry","प्रविष्टि देखें","नोंद पहा")}</button>}
      {r.type==="issue"&&<a href={"#issue="+r.id}>{t("Issue details","विवरण","तपशील")}</a>}
      {r.url&&<a href={r.url} target="_blank" rel="noreferrer">{t("Project record","परियोजना","प्रकल्प")}</a>}
    </div>
  </div>);
}

function Settings({token,t,place,initial}:Props & {place:Place;initial:Preferences|null}){
  const [result,set]=useState("");
  const names={weekly:t("Weekly brief","साप्ताहिक सारांश","साप्ताहिक सारांश"),
    nearby:t("Nearby issues and notices","पास की समस्याएँ और सूचनाएँ","जवळच्या समस्या व सूचना"),
    urgent:t("Emergency notices, even during quiet hours","शांत समय में भी आपात सूचना","शांत वेळेतही आपत्कालीन सूचना"),
    desktop:t("Browser alerts while the app is open","ऐप खुला हो तो ब्राउज़र अलर्ट","अॅप उघडे असताना ब्राउझर सूचना")};
  async function save(e:FormEvent<HTMLFormElement>){
    e.preventDefault();
    const data=new FormData(e.currentTarget);
    const enabled=desktop&&data.has("desktop");
    try{
      if(enabled&&(!("Notification" in window)||await Notification.requestPermission()!=="granted")){
        set(t("Allow browser alerts or uncheck this option.","अनुमति दें या विकल्प हटाएँ।","परवानगी द्या किंवा पर्याय काढा."));return;
      }
      await request({op:"preferences",...place,weekly:data.has("weekly"),nearby:data.has("nearby"),urgent:data.has("urgent"),desktop:enabled},token);
      set(t("Alert settings saved","अलर्ट सहेजे गए","सूचना जतन झाल्या"));
      window.dispatchEvent(new Event("civic-alerts"));
    }catch{set(t("Could not save. Retry.","फिर कोशिश करें।","पुन्हा प्रयत्न करा."));}
  }
  return <details><summary>{t("Local alerts","स्थानीय अलर्ट","स्थानिक सूचना")} · {place.locality}</summary>
    <form onSubmit={save} onChange={()=>set("")}>
      {(Object.keys(names) as (keyof Preferences)[]).filter(k=>desktop||k!=="desktop").map(k=>
        <label key={k}><input name={k} type="checkbox" defaultChecked={initial?.[k]}/>{names[k]}</label>)}
      <button type="submit">{t("Save alerts","अलर्ट सहेजें","सूचना जतन करा")}</button>
      <span role="status">{result}</span>
    </form>
  </details>;
}

type Panel=Props & {place:Place;publisher:boolean;revision:number;open:(id:string)=>void;imported:()=>void;pin:()=>void};
export function Intelligence(props:Panel & {initialOpen?:boolean}){
  const [active,set]=useState(!!props.initialOpen);
  return <details open={active} className={s.card} onToggle={e=>{if(e.currentTarget.open)props.pin();set(e.currentTarget.open);}}>
    <summary>{props.t("Nivaran assistant","निवारण सहायक","निवारण सहाय्यक")}</summary>
    {active&&<Assistant {...props}/>}
  </details>;
}
function Generated({value,t}:{value:Answer["ai"];t:Copy}){
  if(value===undefined)return null;
  return value?<div data-gemini={value.model} className={s.source}>
    <strong className={s.badge}>{t("AI answer · Check the sources","स्रोतों से जाँचें","स्रोतांशी पडताळा")}</strong>
    <p>{value.text}</p>
  </div>:<p role="status">{t("Showing local sources only.","केवल स्थानीय स्रोत दिखाए गए हैं।","फक्त स्थानिक स्रोत दाखवले आहेत.")}</p>;
}
function Assistant({place,token,t:copy,publisher,revision,open,imported}:Panel){
  const [lang,language]=useState(copy("en","hi","mr") as Language);
  const t=local(lang);
  const [question,type]=useState("");
  const [result,show]=useState<Answer>();
  const [brief,summary]=useState<Brief>();
  const [projects,list]=useState<Project[]>([]);
  const [busy,lock]=useState(false);
  const [error,fail]=useState("");
  const [retry,reload]=useState(0);
  const {taluka,locality}=place;
  const unavailable=t("Unavailable. Check connection and retry.","कनेक्शन जाँचें और फिर प्रयास करें।","जोडणी तपासा आणि पुन्हा प्रयत्न करा.");
  useEffect(()=>{
    const controller=new AbortController();
    const signal=controller.signal;
    request<Brief>({op:"summary",taluka,locality,lang},token,signal).then(data=>{
      if(!signal.aborted)summary(data);
    }).catch(()=>{if(!signal.aborted)summary(undefined);});
    if(publisher)request<Project[]>({op:"register",taluka,locality},token,signal)
      .then(data=>{if(!signal.aborted)list(data);}).catch(()=>{if(!signal.aborted)list([]);});
    return ()=>{controller.abort();window.speechSynthesis?.cancel();};
  },[token,taluka,locality,lang,revision,publisher,retry]);
  useEffect(()=>{
    if(!result)return;
    const timer=setTimeout(()=>show(undefined),Math.max(0,Math.min(60000,...result.refs.map(r=>r.ends?Date.parse(r.ends)-Date.now():60000))));
    return ()=>clearTimeout(timer);
  },[result]);
  async function generateBrief(){
    lock(true);fail("");
    try{summary(await request<Brief>({op:"summary",...place,lang,ai:true},token));}
    catch{fail(unavailable);}finally{lock(false);}
  }
  async function ask(e:FormEvent){
    e.preventDefault();lock(true);fail("");show(undefined);
    const ai=(e.nativeEvent as SubmitEvent).submitter?.getAttribute("value")==="gemini";
    const asked=questionLanguage(question,lang);
    if(asked!==lang){language(asked);summary(undefined);}
    try{show(await request<Answer>({op:"ask",...place,lang:asked,question,ai},token));}
    catch(err){
      const code=err instanceof Error?err.message:"";
      fail(code==="SIGN_IN"?t("Sign in for private cases.","पहले साइन इन करें।","आधी साइन इन करा."):
        code==="RECEIPT"?t("Enter one report number.","एक GRV रसीद दें।","एक GRV पावती द्या."):
        code==="UNAVAILABLE"?t("Case unavailable. Check My Cases.","मेरी शिकायतें देखें।","माझ्या तक्रारी पहा."):unavailable);
    }finally{lock(false);}
  }
  const n=brief?.trends;
  return <section aria-label={copy("Nivaran assistant","नागरिक सहायक","नागरिक सहाय्यक")} lang={lang}>
    <div className={s.row}><strong>{locality}</strong>
      <select aria-label={copy("Answer language","उत्तर की भाषा","उत्तराची भाषा")} disabled={busy} value={lang} onChange={e=>{language(e.target.value as Language);show(undefined);summary(undefined);fail("");}}>
        <option value="en">English</option><option value="hi">हिन्दी</option><option value="mr">मराठी</option>
      </select>
    </div>
    <form onSubmit={ask}>
      <label>{t("Ask about a service or enter your report number","सेवा पूछें या अपनी GRV रसीद दें","सेवा विचारा किंवा GRV पावती द्या")}
        <textarea required maxLength={400} disabled={busy} value={question} onChange={e=>{type(e.target.value);show(undefined);fail("");}}
          placeholder={t("When will water supply resume?","पानी कब आएगा?","पाणी कधी येईल?")}/>
      </label>
      <button className={s.primary} disabled={busy||!question.trim()}>{t("Ask","पूछें","विचारा")}</button>
      {brief?.canGenerate&&<>
        <button type="submit" value="gemini" disabled={busy||!question.trim()}>{t("Ask with AI","एआई से पूछें","एआयला विचारा")}</button>
        <small>{t("AI uses public updates. Your private reports stay with Nivaran.","एआई केवल सार्वजनिक जानकारी देखता है। आपकी शिकायतें निजी हैं।","एआय सार्वजनिक माहिती वापरते. तुमच्या तक्रारी खाजगी राहतात.")}</small>
      </>}
    </form>
    {busy&&<p role="status">{t("Checking sources…","स्रोत जाँच रहे हैं…","स्रोत तपासत आहोत…")}</p>}
    {error&&<p role="alert">{error}</p>}
    {result&&<div aria-live="polite">
      <Generated value={result.ai} t={t}/>
      {result.ai&&/resume|restore|आएगा|येईल|पुन्हा/i.test(question)&&
        <p className={s.change}>{t("An event time alone does not confirm service restoration.","कार्यक्रम का समय सेवा बहाली की पुष्टि नहीं है।","कार्यक्रमाची वेळ म्हणजे सेवा पूर्ववत होण्याची खात्री नाही.")}</p>}
      <p className={result.conflict?s.change:undefined}>{result.text}</p>
      {result.refs[0]?.type!=="receipt"&&"speechSynthesis" in window&&<button type="button" onClick={()=>{
        const voice=new SpeechSynthesisUtterance([result.ai?.text,result.text,...result.refs.map(r=>r.authority+" "+formatTime(r.updated,lang)+" "+r.quote)].filter(Boolean).join(". "));
        voice.lang=lang+"-IN";speechSynthesis.cancel();speechSynthesis.speak(voice);
      }}><Volume2 size={16}/>{t("Listen","सुनें","ऐका")}</button>}
      <Sources refs={result.refs} lang={lang} open={open}/>
    </div>}
    {brief&&n?<><details>
      <summary>{t("This week in your area","साप्ताहिक सारांश और रुझान","साप्ताहिक सारांश आणि कल")}</summary>
      <small>{t("Public issues","सार्वजनिक समस्याएँ","सार्वजनिक समस्या")} · {formatTime(n.from,lang)} – {formatTime(n.asOf,lang)}</small>
      {brief.canGenerate&&<div className={s.row}><button type="button" disabled={busy} onClick={generateBrief}>
        {t("Summarise with AI","एआई से सारांश","एआय सारांश")}</button></div>}
      <Generated value={brief.ai} t={t}/>
      {brief.lines.map(line=><p key={line}>{line}</p>)}
      <p>{t("Repeated resolutions","बार-बार समाधान","पुन्हा निराकरण")} · {n.repeat}/{n.resolved}</p>
      <p>{t("Issues with approved disputes","स्वीकृत आपत्ति वाले मामले","मान्य आक्षेप असलेली प्रकरणे")} · {n.disputed===null?t("Too few reports to show","न्यूनतम संख्या से कम","किमान संख्येपेक्षा कमी"):n.disputed+"/"+n.total}</p>
      <small>{t("Previous → current week","पिछला → वर्तमान सप्ताह","मागील → चालू आठवडा")} · {formatTime(n.previousFrom,lang)}</small>
      {n.topics.map(row=><p key={row.category}>{publicLabel(t,row.category)} · {row.previous} → {row.current}</p>)}
      {n.backlog.length>0&&<details><summary>{taluka} · {t("Overdue by locality","क्षेत्रवार देरी","परिसरानुसार विलंब")}</summary>
        <small>{t("Late reports out of all open reports. Small groups are hidden for privacy.","विलंबित / सक्रिय सार्वजनिक मामले, न्यूनतम सीमा लागू","विलंबित / सक्रिय सार्वजनिक प्रकरणे, किमान मर्यादा लागू")}</small>
        {n.backlog.map(row=><p key={row.locality}>{row.locality} · {row.overdue}/{row.active}</p>)}
      </details>}
      <Sources refs={brief.refs} lang={lang} open={open}/>
    </details>
    {token&&<Settings t={t} token={token} place={place} initial={brief.preferences}/>}</>:
      <button type="button" onClick={()=>reload(x=>x+1)}>{t("Reload brief","सारांश लोड करें","सारांश पुन्हा पहा")}</button>}
    {publisher&&projects.map(p=><details key={p.id}><summary>{t("Verified project","सत्यापित परियोजना","पडताळलेला प्रकल्प")} · {p.content.title}</summary>
      <p>{p.content.body} · {p.content.milestone} · {p.content.department}</p>
      <a href={p.content.source} target="_blank" rel="noreferrer">{formatTime(p.verified_at,lang)}</a>
      <button type="button" disabled={busy} onClick={async()=>{
        lock(true);
        try{await request({op:"import",...place,id:p.id,content:p.content,checked:true},token);imported();}
        catch{fail(unavailable);}finally{lock(false);}
      }}>{t("Import as draft","मसौदा बनाएँ","मसुदा तयार करा")}</button>
    </details>)}
  </section>;
}
