"use client";
import {useEffect,useState} from "react";
import {Pause,Play,RotateCcw,Mail,House,Landmark,Building2,HardHat,ClipboardCheck,BadgeCheck} from "lucide-react";
export type Lang="en"|"hi"|"mr";
export type Copy=(en:string,hi:string,mr:string)=>string;
export function LanguageBar({lang,change}:{lang:Lang;change:(l:Lang)=>void}){
  useEffect(()=>{
    try{
      const l=new URLSearchParams(location.search).get("lang")||localStorage.getItem("jan-language");
      if(l==="hi"||l==="mr"||l==="en") change(l);
    }catch{/* Private browsing can block storage. */}
  },[change]);
  useEffect(()=>{document.documentElement.lang=lang},[lang]);
  return <div className="js-language" role="group" aria-label="English / हिन्दी / मराठी">
    {(["en","hi","mr"] as const).map((l,i)=><button type="button" key={l} lang={l} aria-pressed={lang===l}
      onClick={()=>{change(l);try{localStorage.setItem("jan-language",l);
        const url=new URL(location.href);if(url.searchParams.has("lang")){url.searchParams.set("lang",l);history.replaceState(history.state,"",url)}
      }catch{/* In-memory selection remains available. */}}}>{["English","हिन्दी","मराठी"][i]}</button>)}
  </div>
}
export type Scene="citizen"|"officer"|"department"|"worker"|"admin"|"village";
const pages:Scene[]=["citizen","officer","department","worker","admin","village"];
const icons=[House,Landmark,Building2,HardHat,ClipboardCheck,BadgeCheck];
function captions(t:Copy){
  return [t("Report filed","शिकायत दर्ज","तक्रार नोंदली"),t("Officer review","अधिकारी की समीक्षा","अधिकारी तपासणी"),
    t("Worker assigned","कर्मचारी नियुक्त","कर्मचारी नियुक्त"),t("Field visit","स्थल पर काम","क्षेत्रभेट"),
    t("Quality review","गुणवत्ता जाँच","गुणवत्ता तपासणी"),t("Repair confirmed","मरम्मत की पुष्टि","दुरुस्तीची पुष्टी")];
}
export function Progress({step,t}:{step:number;t:Copy}){
  const names=captions(t);
  return <div className="js-progress">{icons.map((Icon,i)=><span key={i} aria-current={i===step?"step":undefined} data-done={i<=step} title={names[i]}><Icon aria-label={names[i]} size={19}/></span>)}</div>
}
export function Paper({scene,t,story=false}:{scene:Scene;t:Copy;story?:boolean}){
  const [frame,setFrame]=useState(0);
  const [playing,play]=useState(false);
  useEffect(()=>{
    if(!story)return;
    const reduced=matchMedia("(prefers-reduced-motion: reduce)");
    const sync=()=>play(!reduced.matches&&!document.hidden);
    sync();reduced.addEventListener("change",sync);document.addEventListener("visibilitychange",sync);
    return ()=>{reduced.removeEventListener("change",sync);document.removeEventListener("visibilitychange",sync)}
  },[story]);
  useEffect(()=>{
    if(!playing)return;
    const timer=setTimeout(()=>{if(frame===5)play(false);else setFrame(frame+1)},2000);
    return ()=>clearTimeout(timer);
  },[playing,frame]);
  const index=story?[0,1,2,3,1,5][frame]!:pages.indexOf(scene);
  return <figure className="js-paper">
    <div className="js-window" aria-hidden><div className="js-scene" key={scene+frame}
      style={{backgroundPosition:(index%2)*100+"% "+Math.floor(index/2)*50+"%"}}>
      {(!story||playing)&&<Mail className="js-letter"/>}</div></div>
    {story&&<figcaption><button type="button" aria-label={playing?t("Pause","रोकें","थांबा"):t("Play","चलाएँ","सुरू करा")} onClick={()=>{if(frame===5)setFrame(0);play(!playing)}}>{playing?<Pause/>:<Play/>}</button>
      <button type="button" aria-label={t("Replay","फिर से","पुन्हा")} onClick={()=>{setFrame(0);play(true)}}><RotateCcw/></button>
      <strong>{frame+1}/6 · {captions(t)[frame]}</strong>
      <button type="button" onClick={()=>{play(false);setFrame((frame+1)%6)}}>{t("Next","आगे","पुढे")} →</button>
    </figcaption>}
  </figure>
}
