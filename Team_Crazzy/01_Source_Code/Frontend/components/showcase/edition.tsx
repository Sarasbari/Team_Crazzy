"use client";
import {Portrait,ServiceMark,sampleLabel,sampleLocation} from "./local-print";
import {createContext,useState,type ReactNode} from "react";
import {Bell,Check,ChevronRight,House,MapPin,Newspaper,Plus,RotateCcw,UserRound,ClipboardList,ChartColumn} from "lucide-react";
import {advance,examples,flow,report,stageOf,stageName,roles,names,workers,type Role,type Stage,type Ticket} from "./cases";
import {LanguageBar,Paper,Progress,type Lang} from "./paper";
import {ScreenMenu,Print} from "./navigation";
import {Folio,initialDiary,matches} from "./folio";
import type {Screen} from "./screens";
import {Photos,type Evidence} from "./evidence";
import {localize} from "../resolution/model";
export const Explore=createContext<()=>void>(()=>{});
type Props={children?:ReactNode;utilities?:ReactNode;liveOfficer?:()=>void;liveCitizen?:()=>void;mode?:"officer"|"citizen";lang?:Lang;onLanguage?:(v:Lang)=>void;offline?:boolean};
type View="home"|"queue"|"profile"|"inbox"|"reports"|"file"|"folio";
export function Edition({children,utilities,liveOfficer,liveCitizen,mode="citizen",offline=false,lang,onLanguage}:Props){
  const [locale,setLocale]=useState<Lang>("en");
  const language=lang??locale,t=localize(language);
  const [sample,setRole]=useState<Role|null>(offline?"citizen":null);
  const role=sample??mode;
  const [diary,updateDiary]=useState(initialDiary);
  const [screen,pickScreen]=useState<Screen>("home");
  const [tickets,setTickets]=useState(examples);
  const [id,select]=useState("NV-104");
  const [view,open]=useState<View>("home");
  const [filter,show]=useState("all");
  const [query,search]=useState("");
  const [person,setPerson]=useState(workers[0]!);
  const [reset,confirm]=useState(false);
  const [message,notify]=useState("");
  const [photos,attach]=useState<Record<string,Evidence>>({});
  const [vote,voteFor]=useState("");
  const [comments,post]=useState<string[]>([]);
  const labels={citizen:t("Citizen","नागरिक","नागरिक"),officer:t("Officer","अधिकारी","अधिकारी"),department:t("Department","विभाग","विभाग"),worker:t("Field worker","क्षेत्र कर्मचारी","क्षेत्र कर्मचारी"),admin:t("Administration","प्रशासन","प्रशासन")};
  const heading={citizen:t("My cases","मेरी शिकायतें","माझ्या तक्रारी"),officer:t("Case workspace","शिकायत कक्ष","तक्रार कक्ष"),department:t("Assignment desk","कार्य आवंटन","कामाचे वाटप"),worker:t("My work orders","मेरे कार्य","माझी कामे"),admin:t("Case monitor","शिकायत निगरानी","तक्रार देखरेख")};
  const services:Record<string,string>={
    "Water supply":t("Water supply","जल आपूर्ति","पाणीपुरवठा"),Roads:t("Roads","सड़कें","रस्ते"),Sanitation:t("Sanitation","स्वच्छता","स्वच्छता"),Electricity:t("Electricity","बिजली","वीज"),Other:t("Other","अन्य","इतर")};
  const originals:Record<string,string>={
    "NV-116":t("Damaged valve","खराब वाल्व","नादुरुस्त झडप"),"NV-112":t("Hand pump","हैंडपंप","हातपंप"),
    "NV-208":t("Broken paving","टूटा फुटपाथ","तुटलेली फरसबंदी"),"NV-101":t("Leaking tap","नल का रिसाव","गळणारा नळ"),
    "NV-102":t("Water pressure","पानी का दबाव","पाण्याचा दाब"),"NV-103":t("Waste collection","कचरा संग्रह","कचरा संकलन"),
    "NV-105":t("Road repair","सड़क मरम्मत","रस्ता दुरुस्ती"),"NV-106":t("Street cleaning","सड़क सफाई","रस्ता सफाई"),
    "NV-104":t("Water leak","पानी का रिसाव","पाण्याची गळती"),"NV-115":t("Burst pipe","फटा पाइप","फुटलेली पाइपलाइन"),
    "NV-309":t("Pothole on main road","मुख्य सड़क पर गड्ढा","मुख्य रस्त्यावर खड्डा"),"NV-207":t("Street light","स्ट्रीट लाइट","पथदिवा")};
  const title=(x:Ticket)=>originals[x.id]??x.title;
  const assigned=tickets.filter(x=>role!=="worker"||x.worker===person);
  const mine=assigned.filter(x=>role==="admin"?stageOf(x)!=="closed":flow[stageOf(x)][0]===role&&stageOf(x)!=="closed");
  const rows=assigned.filter(x=>(filter==="all"||(filter==="mine"?mine.includes(x):stageOf(x)===filter))&&
    [title(x),x.id,x.location,sampleLocation(t,x.id,x.location),services[x.service],x.service].join(" ").toLowerCase().includes(query.toLowerCase()));
  const ticket=rows.find(x=>x.id===id)??rows[0];
  const user=role==="worker"?person:role==="citizen"?diary.resident:names[role];
  function go(next:View){
    open(next);search("");show("all");notify("");confirm(false);window.scrollTo(0,0);
  }
  function switchTo(next:Role|null){
    if(next==="worker")setPerson(tickets.find(x=>x.id===id)?.worker??workers[0]!);
    setRole(next);go("home");
  }
  function choose(row:Ticket){
    select(row.id);open("queue");notify("");
    requestAnimationFrame(()=>document.getElementById("nv-story")?.focus());
  }
  function visit(screen:Screen,x?:Ticket){
    const match=x??assigned.find(row=>row.id===id&&matches(screen,row))??assigned.find(row=>matches(screen,row));
    if(match)select(match.id);
    pickScreen(screen);
    go(["home","officerHome","departmentHome","workerHome","adminHome"].includes(screen)?"home":
      ["workspace","assignments","myOrders"].includes(screen)?"queue":"folio");
  }
  function save(row:Ticket){
    if(diary.permissions[user]===false||row.worker&&diary.permissions[row.worker]===false&&row.worker!==ticket?.worker){notify(t("Inactive account","निष्क्रिय खाता","निष्क्रिय खाते"));return}
    setTickets(tickets.map(x=>x.id===row.id?row:x));go("queue");select(row.id);
    const stage=stageOf(row);
    if(role==="admin"){notify(row.id+" · "+t("Escalated","उच्च स्तर पर भेजा","वरिष्ठांकडे पाठवली"));return}
    notify(row.id+" · "+(stage==="closed"?t("Case closed","शिकायत बंद","तक्रार बंद"):stageName(stage,t)+" → "+labels[flow[stage][0]]));
  }
  const cancel=t("Cancel","रद्द करें","रद्द करा");
  const reportLabel=t("Report","शिकायत करें","तक्रार करा");
  const profile=t("My profile","मेरी प्रोफ़ाइल","माझी माहिती");
  const inbox=t("Inbox","इनबॉक्स","इनबॉक्स");
  const desk=t("Live workspace","वास्तविक कार्यक्षेत्र","प्रत्यक्ष कार्यक्षेत्र");
  const overview=t("Performance","प्रदर्शन","कामगिरी");
  const all=t("All","सभी","सर्व");
  const waiting=t("Needs attention","ध्यान दें","लक्ष द्या");
  const list=(items:Ticket[])=>items.length?items.map(x=><button key={x.id} className="nv-row" aria-pressed={view==="queue"&&ticket===x}
    onClick={()=>choose(x)}><ServiceMark service={x.service}/><span className="js-row-text"><strong>{x.id} · {title(x)}</strong><small>{sampleLocation(t,x.id,x.location)}</small></span>
    {role==="citizen"&&view==="home"&&<Progress step={flow[stageOf(x)][2]} t={t}/>}
    <span className="nv-chip" data-state={stageOf(x)}>{stageName(stageOf(x),t)}</span><ChevronRight size={16}/></button>):<p>{t("No matching work","कोई काम नहीं","काम नाही")}</p>;
  return <div className="nv-edition">
    <header className="nv-header">
      <div className="nv-brand"><Newspaper aria-hidden/><span>Nivaran<em>OS</em></span></div>
      <nav aria-label={t("Workspace mode","भूमिका","भूमिका")}>{roles.map(r=><button key={r} type="button" aria-pressed={r===role}
        onClick={()=>{if(!sample&&r==="citizen"){liveCitizen?.();return}switchTo(r)}}>{labels[r]}</button>)}</nav>
      <div className="nv-utils"><LanguageBar lang={language} change={onLanguage??setLocale}/>{!sample&&utilities}</div>
    </header>
    <div className="nv-rule"/>
    {!offline&&<div hidden={!!sample}><Explore.Provider value={()=>switchTo("citizen")}>{children}</Explore.Provider></div>}
    {sample&&<main className="nv-page" data-role={role} data-view={view}>
      <div className="nv-byline"><span><MapPin size={15}/>{sampleLabel(t,diary.area)} · {sampleLabel(t,"Nanded")}</span><span className="nv-sample">{t("Sample records","नमूना डेटा","नमुना नोंदी")}</span>
        <ScreenMenu role={role} t={t} current={screen} visit={visit}/>
        <button onClick={()=>confirm(!reset)}><RotateCcw size={15}/>{t("Reset","रीसेट","पुन्हा सुरू")}</button>
        {!offline&&<button onClick={()=>{switchTo(null);liveCitizen?.()}}>{t("My account","मेरा खाता","माझे खाते")}</button>}
        {!offline&&role==="officer"&&<button onClick={()=>{switchTo(null);liveOfficer?.()}}>{t("District console","जिला कक्ष","जिल्हा कक्ष")} ↗</button>}
        {!offline&&role!=="citizen"&&<a href={"/resolution?lang="+language}>{desk} ↗</a>}
      </div>
      {reset&&<div className="nv-notice">{t("Clear sample changes?","नमूना बदलाव मिटाएँ?","नमुना बदल हटवायचे?")}
        <button onClick={()=>{updateDiary(initialDiary());setTickets(examples());select("NV-104");setPerson(workers[0]!);voteFor("");post([]);attach({});go("home")}}>{t("Restore examples","नमूने बहाल करें","नमुने पूर्ववत करा")}</button>
        <button onClick={()=>confirm(false)}>{cancel}</button></div>}
      <nav className="js-tabs">{([
        ["home",House,t("Home","होम","मुख्यपृष्ठ")],["queue",ClipboardList,role==="citizen"?heading[role]:role==="worker"?t("Jobs","काम","कामे"):t("Queue","सूची","यादी")],
        ["reports",ChartColumn,role==="citizen"?t("My Village","मेरा गाँव","माझे गाव"):t("Reports","रिपोर्ट","अहवाल")],
        ["inbox",Bell,inbox],["profile",UserRound,profile]
      ] as const).map(([v,Icon,label])=><button key={v} aria-pressed={view===v} onClick={()=>v==="profile"?visit(role==="officer"?"officerProfile":"profile"):v==="inbox"?visit("inbox"):v==="reports"&&role==="citizen"?visit("village"):go(v)}>{v==="profile"?<Portrait role={role}/>:<Icon size={17}/>}{label}</button>)}</nav>
      {message&&<div role="status" className="nv-notice"><Check/>{message}</div>}
      {view==="folio"&&<Folio key={screen+role+id} role={role} t={t} page={screen} diary={diary} patch={v=>updateDiary(d=>({...d,...v}))}
        rows={assigned} ticket={assigned.find(row=>row.id===id&&matches(screen,row))} visit={visit} title={title} services={services}
        add={row=>setTickets([row,...tickets])} save={save} photos={photos} attach={(key,x)=>attach({...photos,[key]:x})}
        person={person} setPerson={setPerson} comments={comments} comment={(v,i)=>post(i===undefined?[...comments,v]:comments.filter((_,n)=>n!==i))}
        vote={vote} voteFor={voteFor} menu={<button className="nv-link" onClick={()=>go("home")}>{t("Home","होम","मुख्यपृष्ठ")} ↗</button>}
        live={offline?undefined:()=>{switchTo(null);liveCitizen?.()}} nextId={1000+tickets.length}/>}
      {view==="home"&&<>
        <section className="js-home js-front">
          <Paper scene={role==="citizen"?"village":role} t={t}/>
          <div><div className="nv-kicker">{labels[role]} · {sampleLabel(t,"Nanded")}</div>
            <h1>{t("Namaste","नमस्ते","नमस्कार")}, {sampleLabel(t,user).split(" ")[0]}</h1>
            {role==="citizen"?<><button className="nv-primary" onClick={()=>go("file")}><Plus/>{reportLabel}</button>
              <p className="js-alert">{diary.notice||t("Water supply at 4 PM","शाम 4 बजे जल आपूर्ति","संध्याकाळी ४ वाजता पाणीपुरवठा")}</p></>:
            <div className="js-stats"><h2>{role==="worker"?t("My day","मेरा दिन","माझा दिवस"):role==="admin"?t("District today","आज का ज़िला","आजचा जिल्हा"):t("Action today","आज के काम","आजची कामे")}</h2>{[["mine",waiting,mine.length],["all",heading[role],assigned.length],["blocked",stageName("blocked",t),assigned.filter(x=>stageOf(x)==="blocked").length]].map(([f,label,n])=>
              <button key={f} onClick={()=>{go("queue");show(String(f))}}><b>{n}</b>{label}<ChevronRight size={17}/></button>)}</div>}
          </div>
        </section>
        <div className="nv-columns"><section className="nv-list"><h2>{role==="citizen"?t("My latest case","मेरी नवीनतम शिकायत","माझी नवीन तक्रार"):waiting}</h2>
          {list(role==="citizen"?tickets.slice(0,1):mine.slice(0,3))}</section>
          <section className="nv-news"><h2>{role==="citizen"?t("Village news","गाँव की खबरें","गावच्या बातम्या"):inbox}</h2>
          {role==="citizen"?<button className="nv-row" onClick={()=>visit("village")}><Print tile={5}/>{t("School roof repair begins","स्कूल की छत की मरम्मत शुरू","शाळेच्या छताची दुरुस्ती सुरू")} →</button>:list(assigned.slice(0,2))}</section>{role==="citizen"&&<section className="nv-news"><h2>{t("Nearby issues","आसपास की समस्याएँ","जवळच्या समस्या")}</h2><button className="nv-row" onClick={()=>visit("nearby")}><Print tile={2}/>{originals["NV-309"]} →</button></section>}</div>
      </>}
      {view==="profile"&&<section className="js-home"><Paper scene={role} t={t}/><div><h2>{profile}</h2><h3>{sampleLabel(t,user)}</h3><p>{labels[role]} · {sampleLabel(t,diary.area)} · {sampleLabel(t,"Nanded")}</p>
        {role==="worker"&&<label>{t("Field team","क्षेत्र दल","क्षेत्र पथक")}<select value={person} onChange={e=>setPerson(e.target.value)}>{workers.map(w=><option key={w} value={w}>{sampleLabel(t,w)}</option>)}</select></label>}
        <button className="nv-primary" onClick={()=>go("queue")}>{heading[role]}</button></div></section>}
      {view==="inbox"&&<section className="nv-compose"><h2>{inbox}</h2>{list(assigned)}</section>}
      {view==="reports"&&<section className="nv-compose">{role==="citizen"?<>
        <h2>{t("Village news","गाँव की खबरें","गावच्या बातम्या")}</h2>
        <Paper t={t} scene="village"/><p>{t("School roof repair begins. Use the east gate.","स्कूल की छत की मरम्मत शुरू। पूर्वी द्वार इस्तेमाल करें।","शाळेच्या छताची दुरुस्ती सुरू. पूर्व दरवाजा वापरा.")}</p>
        <h3>{t("What should we prioritise?","किसे प्राथमिकता दें?","प्राधान्य कोणाला द्यावे?")}</h3>
        <div className="nv-actions">{["Roads","Sanitation"].map(s=><button className="nv-primary" disabled={!!vote} key={s} onClick={()=>voteFor(s)}>{services[s]} {vote===s?"✓":""}</button>)}</div>
        <h3>{t("Nearby issues","आसपास की समस्याएँ","जवळच्या समस्या")}</h3>{list(tickets.filter(x=>x.id==="NV-309"))}
        {comments.map((c,i)=><p key={i}>{user} · {c}</p>)}
        <form onSubmit={e=>{e.preventDefault();post([...comments,String(new FormData(e.currentTarget).get("comment"))]);e.currentTarget.reset()}}>
          <label>{t("Observation","टिप्पणी","निरीक्षण")}<input required name="comment" maxLength={300}/></label><button className="nv-primary">{t("Comment","टिप्पणी करें","प्रतिक्रिया द्या")}</button></form>
      </>:<>
        <h2>{overview}</h2>{Object.keys(services).map(s=>{const n=assigned.filter(x=>x.service===s).length;return <div key={s} className="js-meter">{services[s]}<meter max={assigned.length||1} value={n}/>{n}</div>})}
        <h3>{t("Field team","क्षेत्र दल","क्षेत्र पथक")}</h3>{workers.map(w=><p key={w}>{sampleLabel(t,w)} · {assigned.filter(x=>x.worker===w&&stageOf(x)!=="closed").length}</p>)}
        {role==="admin"&&<><h3>{t("Audit log","गतिविधि लॉग","नोंदवही")}</h3>{tickets.map(x=><details key={x.id}><summary>{x.id} · {title(x)}</summary>{x.history.map((h,i)=><p key={i}>{sampleLabel(t,h.person)} · {stageName(h.stage,t)} {sampleLabel(t,h.note)}</p>)}</details>)}</>}
      </>}</section>}
      {view==="file"&&<form className="nv-compose" onSubmit={e=>{
        e.preventDefault();const data=new FormData(e.currentTarget);
        const row=report(1000+tickets.length,String(data.get("title")).trim(),String(data.get("site")).trim(),String(data.get("service")));
        setTickets([row,...tickets]);choose(row);notify(row.id+" · "+stageName("routing",t));
      }}>
        <h2>{reportLabel}</h2>
        <label>{t("Issue","समस्या","समस्या")}<input name="title" required pattern=".*\S.*" maxLength={120}/></label>
        <label>{t("Where is it?","स्थान","ठिकाण")}<input name="site" required pattern=".*\S.*" maxLength={90}/></label>
        <label>{t("Service","सेवा","सेवा")}<select name="service">{Object.entries(services).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
        <div className="nv-actions"><button className="nv-primary">{t("File report","दर्ज करें","नोंदवा")}</button><button type="button" onClick={()=>go("home")}>{cancel}</button></div>
      </form>}
      {view==="queue"&&<div className="nv-columns">
        <section className="nv-list"><div className="nv-line"><h2>{heading[role]}</h2>
          <select aria-label={t("Filter status","स्थिति","स्थिती")} value={filter} onChange={e=>show(e.target.value)}>
            <option value="all">{all}</option><option value="mine">{waiting}</option>
            {(Object.keys(flow) as Stage[]).map(k=><option key={k} value={k}>{stageName(k,t)}</option>)}</select></div>
          <input type="search" className="js-search" aria-label={t("Search","खोजें","शोधा")} placeholder={t("Search by case, ID or location","शिकायत या स्थान खोजें","तक्रार किंवा ठिकाण शोधा")} value={query} onChange={e=>search(e.target.value)}/>
          {list(rows)}</section>
        {ticket&&<article id="nv-story" className="nv-story" tabIndex={-1}>
          <div className="nv-kicker">{ticket.id} · {services[ticket.service]}</div>
          <h2>{title(ticket)}</h2><p><MapPin size={16}/>{sampleLocation(t,ticket.id,ticket.location)}</p>
          {["NV-104","NV-309","NV-112","NV-103"].includes(ticket.id)&&!photos[ticket.id]&&<div className="js-pair"><Print tile={ticket.id==="NV-309"?2:ticket.id==="NV-112"?8:ticket.id==="NV-103"?3:0}/><Print tile={6}/></div>}
          {ticket.due&&<p>{ticket.due}</p>}
          <Progress key={ticket.id+ticket.history.length} step={flow[stageOf(ticket)][2]} t={t}/>
          {ticket.worker&&<strong>{labels.worker} · {sampleLabel(t,ticket.worker)}</strong>}
          <ol>{ticket.history.map((h,i)=><li key={i}><strong>{stageName(h.stage,t)}</strong> · {sampleLabel(t,h.person)}<p>{sampleLabel(t,h.note)}</p></li>)}</ol>
          <Photos key={ticket.id} t={t} files={photos[ticket.id]??{}} change={role==="worker"&&stageOf(ticket)==="started"?value=>attach({...photos,[ticket.id]:value}):undefined}/>
          {ticket.escalated&&<div className="js-alert">{t("Escalated","उच्च स्तर पर भेजा","वरिष्ठांकडे पाठवली")}</div>}
          {(()=>{const s=stageOf(ticket),[owner,,, ,,,en,hi,mr]=flow[s];
            const back:Partial<Record<Stage,string>>={routing:t("Request details","जानकारी माँगें","माहिती मागा"),assigned:t("Return to officer","अधिकारी को लौटाएँ","अधिकाऱ्याकडे परत पाठवा"),started:t("Report blocker","बाधा बताएँ","अडथळा नोंदवा"),quality:t("Send back","लौटाएँ","परत पाठवा"),verify:t("Request rework","फिर काम कराएँ","पुन्हा काम"),response:t("Still unresolved","समस्या बाकी है","समस्या कायम")};
            if(role==="admin")return s!=="closed"&&!ticket.escalated&&<form onSubmit={e=>{e.preventDefault();save({...ticket,escalated:true,history:[...ticket.history,{stage:s,role,person:user,note:String(new FormData(e.currentTarget).get("note"))}]})}}>
              <label>{t("Escalation note","कारण","कारण")}<textarea name="note" required/></label><button className="nv-primary">{t("Escalate case","वरिष्ठ को भेजें","वरिष्ठांकडे पाठवा")}</button></form>;
            if(role!==owner)return <button className="nv-link" onClick={()=>{select(ticket.id);setRole(owner);if(ticket.worker)setPerson(ticket.worker);search("");show("all");notify("")}}>{t("Continue as","आगे बढ़ें","पुढे जा")} · {labels[owner]} →</button>;
            return <form key={ticket.id+s+role} onSubmit={e=>{
              e.preventDefault();const data=new FormData(e.currentTarget);
              const returned=(e.nativeEvent as SubmitEvent).submitter?.getAttribute("value")==="back";
              const note=String(data.get("note")??"").trim();
              if(!note&&(returned||s==="info")){notify(t("Add a note first","पहले टिप्पणी लिखें","प्रथम नोंद लिहा"));e.currentTarget.querySelector("textarea")?.focus();return}
              if(!note&&s==="started"){notify(t("Describe the repair","मरम्मत का विवरण दें","दुरुस्तीचे वर्णन करा"));e.currentTarget.querySelector("textarea")?.focus();return}
              save(advance(ticket,role,note,returned,String(data.get("worker")??""),String(data.get("service")??"")));
            }}>
              {s==="routing"&&<label>{labels.department}<select name="service" defaultValue={ticket.service}>{Object.entries(services).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>}
              {(s==="accepted"||s==="blocked")&&<label>{labels.worker}<select name="worker" defaultValue={ticket.worker}>{workers.map(w=><option key={w} value={w}>{sampleLabel(t,w)}</option>)}</select></label>}
              {s==="started"&&<details><summary>{t("Work checklist","कार्य सूची","कामाची यादी")}</summary>
                {[t("Inspect site","स्थान देखें","स्थळ तपासा"),t("Test repair","मरम्मत जाँचें","दुरुस्ती तपासा")].map((x,i)=><label key={i}><input type="checkbox"/>{x}</label>)}</details>}
              <label>{s==="started"?t("Repair details","मरम्मत का विवरण","दुरुस्तीची माहिती"):t("Note","टिप्पणी","नोंद")}<textarea rows={2} name="note" maxLength={500}/></label>
              <div className="nv-actions"><button className="nv-primary">{t(en,hi,mr)}</button>{back[s]&&<button className="nv-link" value="back">{back[s]}</button>}</div>
            </form>})()}
        </article>}
      </div>}
    </main>}
  </div>
}
