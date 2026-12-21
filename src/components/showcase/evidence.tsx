"use client";
import {useEffect,useState} from "react";
import type {Copy} from "./paper";

// Object URLs stay in the sample tab. No upload or persistence.
export type Evidence={before?:File;after?:File};
function Preview({file,label}:{file:File;label:string}){
  const [url,set]=useState("");
  useEffect(()=>{
    const src=URL.createObjectURL(file);
    const frame=requestAnimationFrame(()=>set(src));
    return ()=>{cancelAnimationFrame(frame);URL.revokeObjectURL(src)};
  },[file]);
  return url?<a href={url} target="_blank" rel="noopener noreferrer">
    <span role="img" aria-label={label} style={{backgroundImage:"url("+url+")"}}/>
  </a>:null
}
export function Photos({t,files,change}:{t:Copy;files:Evidence;change?:(value:Evidence)=>void}){
  const [error,set]=useState(false);
  if(!change&&!files.before&&!files.after)return null;
  return <section className="js-photos">
    {(["before","after"] as const).map(k=>{
      const label=k==="before"?t("Before","पहले","पूर्वी"):t("After","बाद में","नंतर");
      const file=files[k];
      return <div key={k}>{file&&<Preview label={label} file={file}/>}
        {change?<label>{label}<input type="file" accept="image/jpeg,image/png,image/webp" capture="environment" onChange={e=>{
          const f=e.target.files?.[0];if(!f)return;
          if(!["image/png","image/jpeg","image/webp"].includes(f.type)||f.size>8388608){set(true);e.target.value="";return}
          set(false);change({...files,[k]:f});
        }}/></label>:file&&<strong>{label}</strong>}</div>
    })}
    {error&&<p role="alert">{t("Choose JPG, PNG or WebP up to 8 MB.","8 MB तक JPG, PNG या WebP चुनें।","८ MB पर्यंत JPG, PNG किंवा WebP निवडा.")}</p>}
  </section>
}
