"use client";

import {useEffect,useRef,useState,type FormEvent} from "react";
import type {Copy} from "@/components/resolution/model";
import type {UiLang} from "@/lib/i18n/ui-labels";
import {useVoiceRecorder} from "./use-voice-recorder";
import css from "./collective.module.css";

type Params=Record<string,unknown>;
type Post={entry:string;body:string;translations?:Record<string,string>;lang:UiLang;photo:boolean;kind:string;alias:string;verified:boolean;at:string};
type Row=Post & {issue:string;version:number;choice?:string;state:string;reason?:string;locality:string;
  group?:{root:string;oldest:string;due?:string;cases:number;affected:number};
  receipt?:string;due?:string;caseStatus?:string;burst:boolean;target?:string};
type Thread={counts:Record<string,number>;roles:string[];matches:string[];posts:Post[];actions:Record<string,string>};
type Base={t:Copy;token?:string;revision:number};
type Run=(data:Params)=>Promise<boolean>;
const url="/api/v1/collective";

async function call<T>(data:Params,token?:string,signal?:AbortSignal):Promise<T>{
  const response=await fetch(url,{method:"POST",headers:{"Content-Type":"application/json",
    ...(token?{Authorization:"Bearer "+token}:{})},cache:"no-store",body:JSON.stringify(data),signal});
  if(!response.ok)throw Error();
  return response.json();
}

function useCommunity<T>(params:Base,query:Params){
  const {token,revision,t}=params;
  const [result,set]=useState<{key:string;value?:T}>();
  const [busy,lock]=useState(false);
  const [epoch,refresh]=useState(0);
  const [error,fail]=useState(false);
  const pending=useRef<{body:string;key:string}|null>(null);
  const body=JSON.stringify(query);
  const key=JSON.stringify([body,revision,epoch]);
  useEffect(()=>{
    const abort=new AbortController();
    call<T>(JSON.parse(body),token,abort.signal).then(value=>{
      if(!abort.signal.aborted)set({key,value});
    }).catch(()=>{if(!abort.signal.aborted)set({key});});
    return ()=>abort.abort();
  },[key,token,body]);
  async function run(data:Params){
    if(busy)return false;
    lock(true);fail(false);
    const content=JSON.stringify(data);
    if(pending.current?.body!==content)pending.current={body:content,key:crypto.randomUUID()};
    try{
      await call({...data,request:pending.current.key},token);
      pending.current=null;
      refresh(n=>n+1);
      return true;
    }catch{fail(true);return false;}
    finally{lock(false);}
  }
  return {value:result?.key===key?result.value:undefined,busy,run,
    notice:(error||(result?.key===key&&!result.value)) &&
    <p role="alert">{t("Unavailable. Refresh to check access or a newer decision.","उपलब्ध नहीं। फिर से जाँचें।","उपलब्ध नाही. पुन्हा तपासा.")}</p>};
}

function words(t:Copy):Record<string,string>{
  return {
    affected:t("Affected","प्रभावित","बाधित"),observed:t("Observed","देखा","पाहिले"),
    verified:t("Verified local observations","सत्यापित स्थानीय अवलोकन","पडताळलेली स्थानिक निरीक्षणे"),
    other:t("Other observations","अन्य अवलोकन","इतर निरीक्षणे"),
    followers:t("Followers","फ़ॉलोअर","फॉलोअर"),linked:t("Formal complaints","औपचारिक शिकायतें","औपचारिक तक्रारी"),
    link:t("Receipt link","रसीद लिंक","पावती जोडणी"),comment:t("Comment","टिप्पणी","टिप्पणी"),
    photo:t("Photo evidence","फ़ोटो प्रमाण","फोटो पुरावा"),dispute:t("Private report","निजी रिपोर्ट","खाजगी अहवाल"),
    progress:t("Official update","आधिकारिक अपडेट","अधिकृत अपडेट"),before:t("Before work","काम से पहले","कामापूर्वी"),
    after:t("After work","काम के बाद","कामानंतर"),repair:t("Repair feedback","मरम्मत प्रतिक्रिया","दुरुस्ती अभिप्राय"),
    fixed:t("Repair confirmed","मरम्मत की पुष्टि","दुरुस्तीची पुष्टी"),unresolved:t("Still unresolved","अभी भी लंबित","अद्याप प्रलंबित"),
    pending:t("Awaiting review","समीक्षा बाकी","पुनरावलोकन बाकी"),active:t("Active","सक्रिय","सक्रिय"),
    approved:t("Reviewed","समीक्षित","तपासले"),denied:t("Withheld","रोका गया","रोखले"),
    appealed:t("Under appeal","अपील जारी","अपील सुरू"),split:t("Separate cases","अलग शिकायतें","स्वतंत्र तक्रारी"),
    approve:t("Approve","मंज़ूर करें","मंजूर करा"),deny:t("Withhold","रोकें","रोखा"),remove:t("Remove","हटाएँ","काढा"),
    checked:t("Review complete","समीक्षा पूरी","तपासणी पूर्ण"),privacy:t("Private information","निजी जानकारी","खाजगी माहिती"),
    unsafe:t("Unsafe content","असुरक्षित सामग्री","असुरक्षित मजकूर"),wrong_issue:t("Different incident","अलग घटना","वेगळी घटना"),
    insufficient:t("More evidence needed","और प्रमाण चाहिए","आणखी पुरावा हवा"),duplicate:t("Duplicate","दोहराव","पुनरावृत्ती"),
    investigate:t("Investigation needed","जाँच ज़रूरी","तपास आवश्यक"),location:t("Wrong location","गलत स्थान","चुकीचे ठिकाण"),
    outdated:t("Outdated","पुराना","जुने"),misleading:t("Misleading evidence","भ्रामक प्रमाण","दिशाभूल करणारा पुरावा"),
    abuse:t("Abuse","दुरुपयोग","गैरवापर"),reopen:t("Recommend reopening","फिर खोलने की सिफारिश","पुन्हा उघडण्याची शिफारस"),
    partial:t("Partial repair","आंशिक मरम्मत","अंशतः दुरुस्ती"),new_incident:t("New incident needed","नई घटना आवश्यक","नवीन घटना आवश्यक"),
    upheld:t("Uphold outcome","निर्णय बरकरार","निर्णय कायम"),
  };
}

function Photo({issue,entry,t,token}:Base & {issue:string;entry:string}){
  const [source,set]=useState("");
  const [error,fail]=useState(false);
  const title=t("View evidence","प्रमाण देखें","पुरावा पहा");
  return source?<figure>
    {/* The server only returns a newly encoded JPEG after a fresh audience check. */}
    {/* eslint-disable-next-line @next/next/no-img-element */}
    <img src={source} alt={title} width={480} height={320} style={{ width: "100%", height: "auto", aspectRatio: "3 / 2", objectFit: "cover" }} />
    <button type="button" onClick={()=>set("")}>{t("Hide photo","फ़ोटो छिपाएँ","फोटो लपवा")}</button>
  </figure>:<button type="button" onClick={async()=>{
    try{
      const {image}=await call<{image:string}>({op:"media",issue,entry},token);
      set("data:image/jpeg;base64,"+image);
    }catch{fail(true);}
  }}>{error?t("Unavailable","उपलब्ध नहीं","उपलब्ध नाही"):title}</button>;
}

function Compose({issue,t,staff,run,busy,target,clear}:{issue:string;t:Copy;staff:boolean;run:Run;busy:boolean;target?:string;clear:()=>void}){
  const labels=words(t);
  const [kind,choose]=useState(target?"dispute":"comment");
  const [text,set]=useState("");
  const [error,fail]=useState(false);
  const [uploading,upload]=useState(false);
  const [lang,language]=useState<UiLang>(t("en","hi","mr") as UiLang);
  const voice=useVoiceRecorder({lang,errMicDenied:t("Use text instead.","लिखकर भेजें।","लिहून पाठवा."),
    onTranscript:(value,_draft,_clarify,protectedText)=>{
      if(protectedText){fail(true);return;}
      set(value.slice(0,600));
    }});
  const photo=["photo","before","after"].includes(kind);
  async function submit(event:FormEvent<HTMLFormElement>){
    event.preventDefault();
    const form=new FormData(event.currentTarget);
    fail(false);upload(true);
    const input:Params={op:"submit",issue,kind,body:text.trim(),lang};
    try{
      if(kind==="dispute"){input.choice=form.get("choice");if(target)input.target=target;}
      if(photo){
        const file=form.get("image");
        if(!(file instanceof File)||file.size>2097152||!file.size)throw Error();
        const bytes=new Uint8Array(await file.arrayBuffer());
        let payload="";
        for(let i=0;i<bytes.length;i+=8192)payload+=String.fromCharCode(...bytes.subarray(i,i+8192));
        input.image=btoa(payload);
      }
      if(await run(input)){set("");clear();}
    }catch{fail(true);}finally{upload(false);}
  }
  return <form onSubmit={submit}>
    {target?<button type="button" onClick={clear}>{t("Cancel report","रिपोर्ट रद्द करें","अहवाल रद्द करा")}</button>:
      <label>{t("Contribution","योगदान","योगदान")}<select value={kind} onChange={e=>{choose(e.target.value);set("");}}>
        {["comment","photo","dispute",...(staff?["progress","before","after"]:[])].map(k=><option key={k} value={k}>{labels[k]}</option>)}
      </select></label>}
    {kind==="dispute" && <label>{labels.dispute}<select name="choice">
      {["location","duplicate","outdated","misleading","abuse"].map(k=><option key={k} value={k}>{labels[k]}</option>)}
    </select></label>}
    <label>{t("Language","भाषा","भाषा")}<select value={lang} onChange={e=>language(e.target.value as UiLang)}>
      <option value="en">English</option><option value="hi">हिन्दी</option><option value="mr">मराठी</option>
    </select></label>
    <button disabled={voice.transcribing} type="button" onClick={()=>void voice.toggleVoiceRecording()}>
      {voice.recording?t("Stop recording","रिकॉर्डिंग रोकें","रेकॉर्डिंग थांबवा"):t("Dictate text","बोलकर लिखें","बोलून लिहा")}
    </button>
    {voice.voiceError && <p role="alert">{voice.voiceError}</p>}
    <label>{kind==="dispute"?t("Private explanation","निजी विवरण","खाजगी तपशील"):t("Public text after approval","मंज़ूरी के बाद सार्वजनिक","मंजुरीनंतर सार्वजनिक")}
      <textarea value={text} required maxLength={600} onChange={e=>set(e.target.value)}/>
    </label>
    {photo && <label>{t("JPEG or PNG · 2 MB maximum","JPEG या PNG · 2 MB तक","JPEG किंवा PNG · 2 MB पर्यंत")}
      <input name="image" required type="file" accept="image/jpeg,image/png"/>
    </label>}
    <small>{t("Omit names, faces, plates and contact details. Use private reporting for sensitive issues.",
      "नाम, चेहरे, वाहन नंबर और संपर्क विवरण न दें। संवेदनशील मामले निजी रखें।",
      "नावे, चेहरे, वाहन क्रमांक आणि संपर्क तपशील टाळा. संवेदनशील बाबी खाजगी ठेवा.")}</small>
    {error && <p role="alert">{t("Check the file or use private reporting.","फ़ाइल जाँचें या निजी रिपोर्ट करें।","फाइल तपासा किंवा खाजगी अहवाल द्या.")}</p>}
    <button disabled={busy||uploading||voice.recording||voice.transcribing||!text.trim()}>{t("Send for review","समीक्षा के लिए भेजें","तपासणीसाठी पाठवा")}</button>
  </form>;
}

export function Participation(props:Base & {issue:string;resolved:boolean;report:()=>void}){
  const {t,token,issue,report,resolved}=props;
  const {value:data,notice,busy,run}=useCommunity<Thread>(props,{op:"read",issue});
  const [target,flag]=useState<string>();
  const [sent,saved]=useState(false);
  const labels=words(t);
  const staff=data?.roles.some(r=>r==="officer"||r==="worker")??false;
  const submit:Run=async action=>{
    const ok=await run(action);
    if(ok)saved(true);
    return ok;
  };
  return <section className={css.panel} aria-label={t("Participation","सहभागिता","सहभाग")}>
    <h3>{t("Community updates","समुदाय अपडेट","समुदाय अपडेट")}</h3>
    {notice}
    {sent && <p role="status">{t("Submitted. Check Inbox for review decisions.","भेजा गया। निर्णय इनबॉक्स में देखें।","पाठवले. निर्णय इनबॉक्समध्ये पहा.")}</p>}
    {data && <>
      <div className={css.stats}>{Object.entries(data.counts).map(([k,n])=><span key={k}>{labels[k]} · {n}</span>)}</div>
      <small>{t("Small counts are hidden. Joining does not file a complaint.","छोटी संख्याएँ छिपी हैं। जुड़ने से शिकायत दर्ज नहीं होती।","लहान संख्या लपवल्या आहेत. सहभाग म्हणजे तक्रार दाखल करणे नाही.")}</small>
      {token && <>
        <div className={css.row}>{["affected","observed"].map(k=><button type="button" key={k} disabled={busy}
          aria-pressed={!!data.actions[k]} onClick={()=>void run({op:"respond",issue,kind:k,enabled:!data.actions[k]})}>
          {data.actions[k]?t("Retract","वापस लें","मागे घ्या")+" · "+labels[k]:k==="affected"?
            t("I am affected","मैं प्रभावित हूँ","मी बाधित आहे"):t("I observed this","मैंने देखा है","मी हे पाहिले")}</button>)}</div>
        {resolved && data.actions.affected && <fieldset>
          <legend>{labels.repair}</legend>
          {data.actions.repair?<p>{labels[data.actions.repair]}</p>:["fixed","unresolved"].map(choice=>
            <button key={choice} type="button" disabled={busy} onClick={()=>void submit({op:"submit",issue,kind:"repair",choice,lang:t("en","hi","mr")})}>{labels[choice]}</button>)}
        </fieldset>}
        <details>
          <summary>{t("Link a formal complaint","औपचारिक शिकायत जोड़ें","औपचारिक तक्रार जोडा")}</summary>
          <p>{t("File separately and save your receipt. Return here to request a link. Your deadline stays unchanged.",
            "अलग शिकायत दर्ज कर रसीद सहेजें। यहाँ लौटकर लिंक माँगें। समय सीमा वही रहेगी।",
            "स्वतंत्र तक्रार दाखल करून पावती जतन करा. येथे परत येऊन जोडणी मागा. मुदत बदलत नाही.")}</p>
          <button type="button" onClick={report}>{t("File separately","अलग दर्ज करें","स्वतंत्र दाखल करा")}</button>
          {data.matches.map(receipt=><button type="button" key={receipt} disabled={busy} onClick={()=>void submit({op:"submit",issue,kind:"link",receipt})}>
            {t("Request link","लिंक माँगें","जोडणी मागा")} · {receipt}</button>)}
        </details>
      </>}
      {data.posts.map(p=><article key={p.entry}>
        <strong>{labels[p.kind]} · {p.alias}</strong>
        {p.verified && <small> · {t("Verified resident","सत्यापित निवासी","पडताळलेले रहिवासी")}</small>}
        <p lang={p.lang}>{p.body}</p>
        {Object.entries(p.translations??{}).map(([code,text])=><details key={code}><summary>{code}</summary><p lang={code}>{text}</p></details>)}
        {p.photo && <Photo {...props} entry={p.entry}/>}
        {token && <button type="button" onClick={()=>flag(p.entry)}>{t("Flag privately","निजी रिपोर्ट","खाजगी अहवाल")}</button>}
      </article>)}
    </>}
    {token && <details open={target?true:undefined}>
      <summary>{t("Add an update or report a concern","अपडेट या आपत्ति भेजें","अपडेट किंवा आक्षेप नोंदवा")}</summary>
      <Compose key={target??"compose"} issue={issue} t={t} staff={staff} run={submit} busy={busy} target={target} clear={()=>flag(undefined)}/>
    </details>}
  </section>;
}

function Review({row,t,run,busy,...rest}:Base & {row:Row;run:Run;busy:boolean}){
  const labels=words(t);
  const {entry,issue,version,kind}=row;
  const actions=kind==="repair"?["partial","reopen","new_incident","upheld"]:
    row.state==="approved"?[kind==="link"?"split":"remove"]:["approve","deny"];
  const translates=["comment","photo","progress","before","after"].includes(kind);
  return <form onSubmit={e=>{
    e.preventDefault();
    const form=new FormData(e.currentTarget);
    const translations=Object.fromEntries(["en","hi","mr"].filter(k=>form.get(k)).map(k=>[k,form.get(k)]));
    void run({op:"review",entry,issue,version,decision:form.get("decision"),reason:form.get("reason"),
      screened:form.has("screened"),translations});
  }}>
    <strong>{row.locality} · {labels[kind]} · {labels[row.state]}</strong>
    <small>{row.at} · {issue.slice(0,8)}</small>
    {row.burst && <b>{t("Review activity spike","अचानक बढ़ी गतिविधि जाँचें","अचानक वाढलेली क्रिया तपासा")}</b>}
    {row.choice && <p>{labels[row.choice]}</p>}
    {row.reason && <p>{labels[row.reason]}</p>}
    {row.receipt && <p>{row.receipt} · {row.caseStatus} · {row.due}</p>}
    {row.group && <aside>
      <strong>{row.group.root}</strong>
      <p>{labels.linked} · {row.group.cases} · {labels.affected} · {row.group.affected}</p>
      <small>{t("Oldest filing","सबसे पुरानी शिकायत","सर्वात जुनी तक्रार")} · {row.group.oldest}
        {row.group.due && " · "+t("Earliest deadline","पहली समय सीमा","पहिली मुदत")+" · "+row.group.due}</small>
    </aside>}
    {row.target && <p>{t("Reported post","रिपोर्ट की गई पोस्ट","नोंदवलेली पोस्ट")} · {row.target.slice(0,6)}</p>}
    {row.body && <p lang={row.lang}>{row.body}</p>}
    {row.photo && <Photo {...rest} t={t} issue={issue} entry={entry}/>}
    {translates && row.state!=="approved" && <details>
      <summary>{t("Reviewed translations","जाँचे हुए अनुवाद","तपासलेली भाषांतरे")}</summary>
      {["en","hi","mr"].filter(k=>k!==row.lang).map(k=><label key={k}>{k}<textarea name={k} maxLength={600}/></label>)}
    </details>}
    <label>{t("Decision","निर्णय","निर्णय")}<select required defaultValue="" name="decision">
      <option disabled value="">—</option>
      {actions.map(k=><option value={k} key={k}>{labels[k]}</option>)}
    </select></label>
    <label>{t("Reason visible to author","लेखक को दिखने वाला कारण","लेखकाला दिसणारे कारण")}
      <select required defaultValue="" name="reason"><option disabled value="">—</option>
        {["checked","privacy","unsafe","wrong_issue","insufficient","duplicate","investigate"].map(k=><option key={k} value={k}>{labels[k]}</option>)}
      </select>
    </label>
    <label><input required type="checkbox" name="screened"/> {t("I checked the evidence, privacy and translations.","मैंने प्रमाण, गोपनीयता और अनुवाद जाँचे हैं।","मी पुरावा, गोपनीयता आणि भाषांतरे तपासली.")}</label>
    <button disabled={busy}>{t("Record review","निर्णय दर्ज करें","निर्णय नोंदवा")}</button>
  </form>;
}

export function CollectiveInbox(props:Base & {open:(id:string)=>void}){
  const {t,open}=props;
  const [staff,assign]=useState(false);
  const {value:rows,busy,notice,run}=useCommunity<Row[]>(props,{op:staff?"queue":"mine"});
  const labels=words(t);
  return <section className={css.panel}>
    <div className={css.row}>
      <button type="button" aria-pressed={!staff} onClick={()=>assign(false)}>{t("My participation","मेरी भागीदारी","माझा सहभाग")}</button>
      <button type="button" aria-pressed={staff} onClick={()=>assign(true)}>{t("Review worklist","समीक्षा सूची","तपासणी यादी")}</button>
    </div>
    {notice}
    {rows?.length===0 && <small>{t("Nothing here yet.","अभी कुछ नहीं।","अद्याप काही नाही.")}</small>}
    {rows?.map(row=>staff?<Review key={row.entry} {...props} row={row} busy={busy} run={run}/>:<article key={row.entry}>
      <strong>{row.locality} · {labels[row.kind]} · {labels[row.state]}</strong>
      <p><small>{new Date(row.at).toLocaleString(t("en-IN","hi-IN","mr-IN"))}</small></p>
      {row.reason && <p>{labels[row.reason]}</p>}
      <div className={css.row}>
        <button type="button" onClick={()=>open(row.issue)}>{t("Open issue","समस्या देखें","समस्या पहा")}</button>
        {row.state==="denied" && <button type="button" disabled={busy} onClick={()=>void run({op:"appeal",entry:row.entry,issue:row.issue,version:row.version})}>
          {t("Request appeal","अपील करें","अपील करा")}</button>}
        {["comment","photo","dispute","link"].includes(row.kind) && ["pending","approved","appealed"].includes(row.state)
          && !(row.kind==="link" && row.state==="approved") &&
          <button type="button" disabled={busy} onClick={()=>void run({op:"retract",entry:row.entry,issue:row.issue,version:row.version})}>
            {t("Withdraw contribution","योगदान हटाएँ","योगदान मागे घ्या")}</button>}
      </div>
    </article>)}
  </section>;
}
