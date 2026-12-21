"use client";
import {useRef} from "react";
import {Menu,ChevronRight,MapPin} from "lucide-react";
import {boards,caption,type Screen} from "./screens";
import type {Copy} from "./paper";
import type {Role} from "./cases";

export function ScreenMenu({role,t,current,visit,available}:{role:Role;t:Copy;current?:Screen;visit:(screen:Screen)=>void;available?:(s:Screen)=>boolean}){
  const menu=useRef<HTMLDialogElement>(null);
  const label=t("All pages","सभी पृष्ठ","सर्व पाने");
  return <div className="js-index">
    <button type="button" aria-haspopup="dialog" onClick={()=>menu.current?.showModal()}><Menu size={18}/>{label}</button>
    <dialog ref={menu} aria-label={label} className="js-sheet">
      <header><h2>{label}</h2><button type="button" onClick={()=>menu.current?.close()}>{t("Close","बंद करें","बंद करा")} ×</button></header>
      <div>{boards[role].map((screen,i)=>available&&!available(screen)?null:
        <button type="button" key={screen} data-page={screen} aria-current={current===screen?"page":undefined} onClick={()=>{menu.current?.close();visit(screen)}}>
          <small>{String(i+1).padStart(2,"0")}</small>{caption(screen,t)}<ChevronRight size={15}/>
        </button>)}</div>
    </dialog>
  </div>
}
export function Print({tile,label=""}:{tile:number;label?:string}){
  return <div className="js-print" role={label?"img":undefined} aria-label={label||undefined} aria-hidden={!label}
    style={{backgroundPosition:((tile%3)*50)+"% "+(Math.floor(tile/3)*50)+"%"}}/>
}
export function PaperMap({points,onSelect,t}:{points:string[];onSelect:(i:number)=>void;t:Copy}){
  return <div className="js-map"><Print tile={6}/>
    {points.slice(0,5).map((p,i)=><button key={i} aria-label={p} onClick={()=>onSelect(i)} style={{left:[55,12,69,36,19][i]+"%",top:[25,48,60,65,16][i]+"%"}}><MapPin size={18}/>{i+1}</button>)}
    <small>{t("Illustrative map","उदाहरण मानचित्र","नमुना नकाशा")}</small></div>
}
export function Bars({items}:{items:[string,number][]}){
  const max=Math.max(...items.map(x=>x[1]),1);
  return <div className="js-bars">{items.map(([s,n])=><div key={s}><span>{s}</span><span><i style={{width:(100*n/max)+"%"}}/></span><b>{n}</b></div>)}</div>
}
