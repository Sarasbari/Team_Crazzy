"use client";
import { useState } from "react";
import type { Copy } from "@/components/resolution/model";
import type { Ranked,Point } from "@/lib/discovery";
import s from "./discovery.module.css";

export function IssueMap({cards,origin,t,open}:{cards:Ranked[];origin?:Point;t:Copy;open:(id:string)=>void}){
  const [zoom,setZoom]=useState(1);
  const [chosen,choose]=useState("");
  const points=cards.flatMap(c=>c.point?[c.point]:[]);
  if(origin) points.push(origin);
  const min=(i:0|1)=>Math.min(...points.map(p=>p[i]));
  const max=(i:0|1)=>Math.max(...points.map(p=>p[i]));
  const mid=([0,1] as const).map(i=>(min(i)+max(i))/2);
  const scale=Math.max(0.01,(max(0)-min(0))*1.6,max(1)-min(1));
  function position([lat,lng]:Point){
    return {left:(50+(lng-mid[1]!)*78/scale)+"%",top:(50-(lat-mid[0]!)*126/scale)+"%"};
  }
  const groups=Map.groupBy(cards,c=>c.point?.join(",")??"");
  return <>
    <p>{t("Approximate area centres · North up","अनुमानित क्षेत्र केंद्र · उत्तर ऊपर","अंदाजे क्षेत्र केंद्रे · उत्तर वर")}</p>
    {points.length>0 && <div className={s.frame}>
      <div className={s.map} style={{width:zoom*100+"%",height:zoom*100+"%"}}>
        <b aria-hidden>↑ N</b>
        {origin && <span className={s.origin} style={position(origin)} title={t("Current location","वर्तमान स्थान","सध्याचे ठिकाण")} />}
        {[...groups].map(([key,items])=>key && <button key={key} type="button" className={s.pin}
          aria-pressed={chosen===key} style={position(items[0]!.point!)}
          onClick={()=>choose(chosen===key?"":key)}>
          {items[0]!.locality} · {items.length}
        </button>)}
      </div>
    </div>}
    <div className={s.row}>
      <button type="button" disabled={zoom>=4} onClick={()=>setZoom(zoom*2)} aria-label={t("Zoom in","बड़ा करें","मोठे करा")}>+</button>
      <button type="button" disabled={zoom<=1} onClick={()=>setZoom(zoom/2)} aria-label={t("Zoom out","छोटा करें","लहान करा")}>−</button>
    </div>
    {[...groups].map(([key,items])=><div key={key} className={chosen===key?s.chosen:undefined}>
      <strong>{key?items[0]!.locality:t("No approved point","स्थान उपलब्ध नहीं","ठिकाण उपलब्ध नाही")}</strong>
      <div className={s.row}>{items.map(c=><button type="button" key={c.id} data-issue={c.id}
        onClick={()=>open(c.id)}>{c.category} · {c.locality} · {c.id.slice(0,6)}</button>)}</div>
    </div>)}
  </>;
}
