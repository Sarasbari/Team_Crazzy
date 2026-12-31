"use client";
import { Flight } from "../paper/desk-notes";
import {Badge,useProfile} from "./residence";
import {useEffect,useState,useRef} from "react";
import {Bell,ChevronRight,Compass,LogOut,MapPin,Megaphone,MessagesSquare,Mic,Newspaper,PenLine,Search,TriangleAlert} from "lucide-react";
import {NANDED_TALUKAS,TALUKA_LOCALITIES,NANDED_HQ_LOCALITIES} from "@/lib/constants/nanded";
import {catalogLabel} from "@/lib/i18n/catalog";
import type {Page} from "@/lib/discovery";
import type {Place,VillageBoard} from "@/lib/village";
import dynamic from "next/dynamic";
import {PaperNav,useEdition} from "./edition";
import {type CasesProps} from "./my-cases";
import accountStyle from "./my-cases.module.css";
import {CivicWelcome} from "../paper/civic-welcome";
import {Story} from "../paper/welcome";
import {usePathname, useRouter} from "next/navigation";

import {ScreenMenu} from "../showcase/navigation";
import {Community} from "../resolution/completion";
import s from "./citizen-home.module.css";

const loadVillage = () => import("./village").then((m) => m.Village);
const loadDiscovery = () => import("./discovery").then((m) => m.Discovery);
const loadEdition = () => import("./edition").then((m) => m.Edition);
const loadCaseSession = () => import("./my-cases").then((m) => m.CaseSession);
const loadBrowserAlerts = () => import("./intelligence").then((m) => m.BrowserAlerts);

const Village = dynamic(loadVillage, { ssr: false });
const Discovery = dynamic(loadDiscovery, { ssr: false });
const Edition = dynamic(loadEdition, {
  loading: () => <div className="min-h-[260px]" aria-hidden="true" />,
});
const CaseSession = dynamic(loadCaseSession, { ssr: false });
const BrowserAlerts = dynamic(loadBrowserAlerts, { ssr: false });

const issues=process.env.NEXT_PUBLIC_M2_PREVIEW==="true";
const village=process.env.NEXT_PUBLIC_M4_VILLAGE==="true";
const assistant=village&&process.env.NEXT_PUBLIC_M5_INTELLIGENCE==="true";
const pilot={taluka:"Nanded",locality:"CIDCO"};
type Profile=Place & {name:string;state:string};
type History={items:{id:string;status:string;filed:string}[]};
type Screen="home"|"village"|"ask"|"nearby"|"feed"|"inbox";
type Props=CasesProps & {language?:(lang:"en"|"hi"|"mr")=>void;start:(choice:"edit"|"voice"|"track")=>void;project:(place:Place,ref:string)=>void};

function useHome<T>(path:string,token:string|undefined,body:object|null,revision:number){
  const input=body?JSON.stringify(body):"";
  const [snapshot,save]=useState<{key:string;data?:T}>();
  const key=JSON.stringify([path,input,revision]);
  useEffect(()=>{
    if(!path)return;
    const controller=new AbortController();
    fetch("/api/v1/"+path,{method:input?"POST":"GET",cache:"no-store",body:input||undefined,signal:controller.signal,
      headers:{"content-type":"application/json",...(token?{authorization:"Bearer "+token}:{})}})
      .then(async r=>{if(!r.ok)throw Error();return await r.json() as T;})
      .then(data=>{if(!controller.signal.aborted)save({key,data});})
      .catch(()=>{if(!controller.signal.aborted)save({key});});
    return ()=>controller.abort();
  },[path,input,token,key]);
  return snapshot?.key===key?snapshot:undefined;
}

export function CitizenHome(props:Props){
  const badge=useProfile(props.account.session?.token);
  const {account,t,start}=props;
  const token=account.session?.token;
  // "" is the local no-login session, so test for a session, not a truthy token.
  const signedIn=token!==undefined;
  const path=usePathname();
  const router=useRouter();
  const [guest,enter]=useState(false);
  const profileDialog=useRef<HTMLDialogElement>(null);
  const [editing,edit]=useState<string>();
  const report=useRef<HTMLDialogElement>(null);
  const [revision,refresh]=useState(0);
  const edition=useEdition();
  const openCases=()=>{
    const url=new URL(location.href);
    url.pathname="/my-cases";
    url.hash="";
    url.searchParams.delete("section");
    url.searchParams.delete("item");
    router.push(url.pathname+url.search, { scroll: true });
  };
  const [screenState,set]=useState<Screen>("home");
  const screen=edition.tab==="nearby"&&issues?"nearby":screenState==="nearby"?"home":screenState;
  const [area,browse]=useState<Place>();
  const [entry,focus]=useState<string>();
  const [run,reset]=useState(0);
  const [villageTab,setVillageTab]=useState("all");
  function navigate(screen:Screen,id?:string,place?:Place){
    edition.open(screen==="nearby"?"nearby":"home");
    setVillageTab("all");
    if(location.hash.startsWith("#issue="))router.replace(location.pathname+location.search, { scroll: false });
    focus(id);browse(place);reset(i=>i+1);set(screen);
    if(screen==="home")refresh(x=>x+1);
    window.scrollTo({top:0,behavior:"instant"});
  }
  useEffect(()=>{
    if(!signedIn)return;
    const url=new URL(location.href);
    const destination=url.searchParams.get("desk");
    if(!destination||!["publish","notices","moderation","residence"].includes(destination))return;
    const frame=requestAnimationFrame(()=>{
      url.searchParams.delete("desk");
      url.pathname="/";
      router.replace(url.pathname+url.search, { scroll: false });
      if(destination==="residence"){edit(token);profileDialog.current?.showModal()}
      else if(village){
        setVillageTab(destination==="moderation"?"work":destination==="notices"?"all":"new");
        set("village");
      }
    });
    return ()=>cancelAnimationFrame(frame);
  },[signedIn, token, router]);
  useEffect(()=>{
    function link(){
      if(issues&&/^#issue=[a-f0-9-]{36}$/i.test(location.hash)){enter(true);set("feed");}
    }
    const frame=requestAnimationFrame(link);
    window.addEventListener("hashchange",link);
    return ()=>{cancelAnimationFrame(frame);window.removeEventListener("hashchange",link);};
  },[]);
  const labels={home:t("Home","होम","मुख्यपृष्ठ"),nearby:t("Nearby","आसपास","जवळपास"),
    village:t("My Village","मेरा गाँव","माझे गाव"),report:t("Report","दर्ज करें","तक्रार करा")};
  const home=()=>router.push("/", { scroll: true });
  const welcome=!guest&&!signedIn;
  const bar=<PaperNav t={t} guest={welcome} nearby={issues}
    current={path==="/my-cases"?"cases":edition.tab==="home"&&!welcome?screen:edition.tab}
    extra={!welcome&&village?<button onClick={()=>navigate("village",undefined,area)}>{labels.village}</button>:null}
    report={()=>{
      if(path==="/my-cases")home();
      if(!report.current)start("edit");else report.current.showModal()
    }}
    visit={next=>{
      if(next==="cases"){if(path!=="/my-cases")openCases();return}
      if(path==="/my-cases")home();
      if(next==="nearby"){enter(true);navigate("nearby")}
      else if(next==="home")navigate("home");
      else edition.open(next)
    }}>{signedIn&&path!=="/my-cases"&&edition.tab==="home"&&<button className="ed-person" aria-label={t("My profile","मेरी प्रोफ़ाइल","माझी माहिती")} onClick={()=>{edit(token);profileDialog.current?.showModal()}}><Badge profile={badge}/></button>}
    {props.language&&<select className="ed-lang" aria-label="Language" value={t("en","hi","mr")} onChange={e=>props.language?.(e.target.value as "en"|"hi"|"mr")}>
      <option value="en">EN</option><option value="hi">हिंदी</option><option value="mr">मराठी</option>
    </select>}
  </PaperNav>;
  if(path!=="/my-cases"&&(edition.tab==="news"||edition.tab==="announcements"))return <>{bar}
    <Edition t={t} token={token} place={area} village={village} manage={()=>{enter(true);navigate("village",undefined,area)}}/></>;
  if(path!=="/my-cases"&&edition.tab==="nearby"&&issues&&welcome)return <>{bar}<Community t={t} token={token}><Discovery token={token} t={t} report={()=>start("edit")} initialMode="nearby" back={()=>navigate("home")}/></Community></>;

  if(path==="/my-cases")return <>{bar}<main className="pc-book">
    <button onClick={home}>← {labels.home}</button>
    {!signedIn&&<button onClick={()=>{home();start("track")}}>{t("Track by receipt","रसीद से देखें","पावतीने शोधा")}</button>}
    <CaseSession {...props} close={home}/>
  </main></>;
  if(welcome)return <>{bar}
    <nav className="ed-tools">
      {village&&<button onPointerEnter={()=>void loadVillage()} onFocus={()=>void loadVillage()} onClick={()=>{enter(true);navigate("village",undefined,pilot)}}>{labels.village}</button>}
      {assistant&&<button onPointerEnter={()=>void loadVillage()} onFocus={()=>void loadVillage()} onClick={()=>{enter(true);navigate("ask",undefined,pilot)}}>{t("Ask Nivaran","निवारण से पूछें","निवारणला विचारा")}</button>}
      {issues&&<button onPointerEnter={()=>void loadDiscovery()} onFocus={()=>void loadDiscovery()} onClick={()=>{navigate("inbox");openCases()}}>{t("Inbox","इनबॉक्स","इनबॉक्स")}</button>}
      <button onPointerEnter={()=>{void loadDiscovery();void loadVillage()}} onFocus={()=>{void loadDiscovery();void loadVillage()}} onClick={()=>enter(true)}>{t("Explore your locality","अपना क्षेत्र देखें","परिसर पहा")}</button></nav>
    <CivicWelcome t={t} lang={t("en","hi","mr") as "en"|"hi"|"mr"} start={start}/>
    {village&&<Edition home t={t} manage={()=>{enter(true);navigate("village")}}/>}
  </>;
  return <div className={s.shell}>
    {signedIn&&<dialog className={accountStyle.panel} ref={profileDialog} aria-label={t("My profile","मेरी प्रोफ़ाइल","माझी माहिती")} onClose={()=>{edit(undefined);refresh(x=>x+1)}}>
      {editing===token&&<CaseSession {...props} profileOnly close={()=>{edit(undefined);profileDialog.current?.close()}}/>}
    </dialog>}
    <dialog ref={report} className={s.choices} aria-label={labels.report}>
      <div className="nv-line"><h2>{labels.report}</h2><button onClick={()=>report.current?.close()}>{t("Close","बंद करें","बंद करा")}</button></div>
      <button onClick={()=>start("edit")}><PenLine/>{t("Type report","शिकायत लिखें","तक्रार लिहा")}</button>
      <button onClick={()=>start("voice")}><Mic/>{t("Record voice","बोलकर दर्ज करें","बोलून नोंदवा")}</button>
      <button onClick={()=>start("track")}><Search/>{t("Track a report","स्थिति देखें","स्थिती पहा")}</button>
    </dialog>
    {assistant&&signedIn&&<BrowserAlerts token={token}/>}
    {bar}
    <div className={s.tools}>
      <ScreenMenu role="citizen" t={t} available={page=>{
        if(["location","review","receipt","confirm","today","setup","welcome"].includes(page))return false;
        if(["nearby","inbox","public"].includes(page))return issues;
        if(page==="ask")return assistant;
        if(page==="village")return village;
        return true;
      }} visit={page=>{
        if(page==="profile"){if(signedIn){edit(token);profileDialog.current?.showModal()}else openCases()}
        else if(page==="cases")openCases();
        else if(page==="track")start("track");
        else if(page==="report")report.current?.showModal();
        else if(page==="public")navigate("feed");
        else if(page==="home"||page==="village"||page==="ask"||page==="nearby"||page==="inbox")navigate(page,undefined,area);
      }}/>
      {assistant&&<button type="button" onClick={()=>navigate("ask",undefined,area)}><MessagesSquare/>{t("Ask Nivaran","निवारण से पूछें","निवारणला विचारा")}</button>}
      {issues&&<button type="button" onClick={()=>navigate("inbox")}><Bell/>{t("Inbox","इनबॉक्स","इनबॉक्स")}</button>}
      {!signedIn&&<button onClick={()=>openCases()}>{t("Sign in","साइन इन","साइन इन")}</button>}
      {signedIn&&<button type="button" onClick={()=>{account.signOut();enter(false);navigate("home");}}><LogOut/>{t("Sign out","साइन आउट","साइन आउट")}</button>}
    </div>
    <div key={(account.session?.id??"guest")+run}>
      {screen==="home"?<Overview {...props} revision={revision} navigate={navigate} browse={browse} profileOpen={()=>{edit(token);profileDialog.current?.showModal()}} manage={()=>openCases()}/>:
        screen==="village"||screen==="ask"?<Village token={token} t={t} report={props.project} initialPlace={area??(!token?pilot:undefined)}
          ask={screen==="ask"} entry={entry} initialTab={villageTab} back={()=>navigate("home")}/>:
        screen==="nearby"?<Community t={t} token={token}><Discovery token={token} t={t} report={()=>start("edit")} initialMode="nearby" back={()=>navigate("home")}/></Community>:
        <Discovery key={screen} token={token} t={t} report={()=>start("edit")} initialMode={screen==="feed"?"home":screen} issue={entry} back={()=>navigate("home")}/>}
    </div>
  </div>;
}

function Overview({account,t,revision,manage,profileOpen,navigate,track,browse}:Props & {revision:number;profileOpen:()=>void;manage:()=>void;browse:(area:Place)=>void;navigate:(screen:Screen,id?:string,p?:Place)=>void}){
  const token=account.session?.token;
  const signedIn=token!==undefined;
  const [picked,pick]=useState<Place>();
  const [tick,reload]=useState(0);
  useEffect(()=>{
    const timer=setInterval(()=>reload(x=>x+1),60000);
    return ()=>clearInterval(timer);
  },[]);
  const profile=useHome<Profile>(signedIn?"citizen/account":"",token,{op:"read"},revision);
  const saved=profile?.data;
  const place=picked??(saved?.locality&&saved.taluka?{taluka:saved.taluka,locality:saved.locality}:pilot);
  const history=useHome<History>(signedIn?"citizen/cases?q=&view=all":"",token,null,revision+tick);
  const board=useHome<VillageBoard>(village&&(!signedIn||profile)?"village":"",token,{op:"board",...place},revision+tick);
  const feed=useHome<Page>(issues&&(!signedIn||profile)?"discovery":"",token,{op:"feed",view:"home",sort:"rank",radius:1000,
    ...(place.taluka==="Nanded"&&NANDED_HQ_LOCALITIES.some(l=>l===place.locality)?{area:place.locality}:{})},revision+tick);
  const current=(board?.data?.items??[]).filter(i=>i.state==="published"||i.state==="corrected");
  const news=current.filter(i=>i.kind!=="community"&&i.kind!=="poll"&&!i.content.urgent)
    .sort((a,b)=>Number(!!b.correction)-Number(!!a.correction)||Date.parse(b.updated??b.starts)-Date.parse(a.updated??a.starts));
  const urgent=current.filter(i=>i.content.urgent&&i.kind!=="poll"&&i.kind!=="community");
  const cards=feed?.data?.cards.filter(i=>place.taluka==="Nanded"&&i.locality===place.locality)??[];
  const loading=t("Loading…","लोड हो रहा है…","लोड होत आहे…");
  const offline=t("Updates unavailable","अपडेट उपलब्ध नहीं","अपडेट उपलब्ध नाहीत");
  const categoryEn: Record<string, string> = { C001: "Road damage", C003: "Pipeline leak", C007: "Open dumping" };
  const categoryName=(code:string)=>catalogLabel(t,code,categoryEn[code]??code);
  const status=(v:string)=>({Submitted:t("Submitted","दर्ज","दाखल"),"In Progress":t("In progress","कार्य जारी","काम सुरू"),Resolved:t("Resolved","हल हुआ","निराकरण झाले"),Closed:t("Closed","बंद","बंद")} as Record<string,string>)[v]??v;
  const language=t("en","hi","mr") as "en"|"hi"|"mr";
  const date=(value:string)=>new Date(value).toLocaleDateString(language+"-IN",{day:"numeric",month:"short",year:"numeric",timeZone:"Asia/Kolkata"});
  return <section aria-label={t("Citizen home","नागरिक होम","नागरिक मुख्यपृष्ठ")}>
    <div className={s.hero}>
      <div>
        <span className="nv-kicker">{t("Village briefing","गाँव की खबरें","गावच्या बातम्या")}</span>
        {village?<label className={s.place}><MapPin size={17}/>
          <select aria-label={t("Home news locality","समाचार क्षेत्र","बातम्यांचा परिसर")} value={place.taluka+"|"+place.locality}
            onChange={e=>{const [taluka,locality]=e.target.value.split("|");const p={taluka:taluka!,locality:locality!};pick(p);browse(p);}}>
            {NANDED_TALUKAS.map(taluka=><optgroup key={taluka} label={taluka}>{TALUKA_LOCALITIES[taluka].map(locality=>
              <option key={locality} value={taluka+"|"+locality}>{locality} · {taluka}</option>)}</optgroup>)}
          </select></label>:<b>{t("Nanded district","नांदेड़ जिला","नांदेड जिल्हा")}</b>}
        <h1>{signedIn?t("Namaste","नमस्ते","नमस्कार")+(saved?.name||account.session?.name?", "+(saved?.name||account.session?.name):""):t("Your neighbourhood","आपका इलाका","तुमचा परिसर")}</h1>
        {signedIn?<button className={s.link} onClick={profileOpen}>{saved?.locality?t("My profile","मेरी प्रोफ़ाइल","माझी माहिती")+" · "+saved.locality:t("Set up my profile","प्रोफ़ाइल बनाएँ","प्रोफाइल तयार करा")} <ChevronRight size={17}/></button>:null}
      </div>
      <div className={s.story}><Story lang={language}/></div>
    </div>
    {urgent.map(i=><button className={s.urgent} key={i.id} onClick={()=>navigate("village",i.id,place)}><TriangleAlert/>{i.office} · {i.content.title}<ChevronRight/></button>)}
    {signedIn&&<section className={s.box}>
      <h2>{t("My complaint updates","मेरी शिकायतों के अपडेट","माझ्या तक्रारींची स्थिती")}<button onClick={manage}>{t("All cases","सभी मामले","सर्व तक्रारी")} →</button></h2>
      {history?.data?.items.length?history.data.items.slice(0,1).map(c=><Flight id={c.id} stage={c.status} t={t} key={c.id} open={()=>track?.(c.id)}/>):
        <p>{!history?loading:history.data?t("No saved complaints yet.","अभी कोई शिकायत सहेजी नहीं गई।","अजून तक्रारी जतन केल्या नाहीत."):offline}</p>}
    </section>}
    <div className={s.columns}>
      {village&&<section className={s.box}>
        <h2><Newspaper/>{t("Village news","गाँव की खबरें","गावच्या बातम्या")}<button onClick={()=>navigate("village",undefined,place)}>{t("View all","सभी देखें","सर्व पहा")} →</button></h2>
        {news.length?news.slice(0,3).map(i=><button className={s.item} key={i.id} onClick={()=>navigate("village",i.id,place)}>
          <Megaphone/><span><small>{i.office} · {date(i.updated??i.starts)}</small><strong>{i.content.title}</strong>
          <span>{i.correction?t("Correction","सुधार","दुरुस्ती")+" · "+i.correction:i.content.translations?.[language]??i.content.body}</span></span><ChevronRight/></button>):
          <p>{!board?loading:board.data?t("No current announcements in ","अभी कोई घोषणा नहीं · ","सध्या घोषणा नाहीत · ")+place.locality:offline}</p>}
        {assistant&&<button className={s.link} onClick={()=>navigate("ask",undefined,place)}><MessagesSquare/>{t("Ask Nivaran & weekly brief","निवारण और साप्ताहिक सारांश","निवारण आणि साप्ताहिक सारांश")}</button>}
      </section>}
      {issues&&<section className={s.box}>
        <h2><Compass/>{t("Nearby issues","आसपास की समस्याएँ","जवळच्या समस्या")}<button onClick={()=>navigate("feed")}>{t("All issues","सभी समस्याएँ","सर्व समस्या")} →</button></h2>
        {cards.length?cards.slice(0,4).map(c=><button className={s.item} key={c.id} onClick={()=>navigate("feed",c.id)}>
          <span><strong>{categoryName(c.category)}</strong><small>{c.locality} · {date(c.updated)}</small></span><b>{status(c.status)}</b><ChevronRight/></button>):
          <p>{!feed?loading:feed.data?t("No recent public issues here.","यहाँ हाल की सार्वजनिक समस्याएँ नहीं हैं।","येथे अलीकडील सार्वजनिक समस्या नाहीत."):offline}</p>}
        <button className={s.link} onClick={()=>navigate("nearby")}><MapPin/>{t("Explore the map","नक्शा देखें","नकाशा पहा")}</button>
      </section>}
    </div>
    {((board&&!board.data)||(feed&&!feed.data)||(history&&!history.data))&&<button className={s.link} onClick={()=>reload(x=>x+1)}>{t("Try again","पुनः प्रयास करें","पुन्हा प्रयत्न करा")}</button>}
  </section>;
}
