"use client";
import {useEffect,useRef,useState} from "react";
import {publicLabel} from "../citizen/public-label";
import {catalogLabel} from "@/lib/i18n/catalog";
import {api,type Row,type Copy,word} from "./model";
import {Images,MapPinned,ArrowUpRight} from "lucide-react";
type Photo={image:string;kind:string};
export function Pair({photos,t}:{photos:Photo[];t:Copy}){
 const dialog=useRef<HTMLDialogElement>(null);
 const [position,slide]=useState(50);
 const before=photos.find(p=>p.kind==="before"),after=photos.find(p=>p.kind==="after");
 if(!before||!after)return null;
 const label=t("Compare repair photos","तस्वीरें तुलना करें","फोटो तुलना करा");
 const panel=<div className="p9-pair">
   {[after,before].map((p,i)=>
    // eslint-disable-next-line @next/next/no-img-element
    <img key={p.kind} width={480} height={320} style={{...(i?{clipPath:"inset(0 "+(100-position)+"% 0 0)"}:{}),aspectRatio:"3 / 2",objectFit:"cover"}} src={"data:image/jpeg;base64,"+p.image} alt={p.kind}/>)}
   <b>{t("Before","पहले","पूर्वी")}</b><b>{t("After","बाद","नंतर")}</b>
   <i style={{left:position+"%"}}>↔</i>
   <input type="range" aria-label={label} value={position} onChange={e=>slide(+e.target.value)}/>
 </div>;
 return <div>{panel}<button type="button" onClick={()=>dialog.current?.showModal()}><Images size={16}/> {label}</button>
 <dialog ref={dialog} className="p9-zoom"><button type="button" onClick={()=>dialog.current?.close()}>× {t("Close","बंद","बंद")}</button>{panel}</dialog></div>
}
export function ProofPreview({row,t}:{row:Row;t:Copy}){
 const [data,set]=useState<Photo[]>([]);
 const [failed,fail]=useState(false);
 const key=JSON.stringify(row.photos);
 useEffect(()=>{
  const ctrl=new AbortController();
  const files=JSON.parse(key||"null") as Row["photos"];
  Promise.all((files??[]).map(async p=>({...p,...await api<{image:string}>({op:"image",report:row.report,image:p.id},undefined,ctrl.signal)})))
   .then(x=>{if(!ctrl.signal.aborted)set(x)}).catch(()=>{if(!ctrl.signal.aborted)fail(true)});
  return ()=>ctrl.abort()
 },[key,row.report]);
 return <section className="p9-proof">
 <strong>{word(t,row.stage)}</strong>
 {failed?<p role="alert">{t("Reload to retry preview","फिर लोड करें","पुन्हा लोड करा")}</p>:<Pair photos={data} t={t}/>}
 <div>{data.map((x,i)=><figure key={i}>
 {/* eslint-disable-next-line @next/next/no-img-element */}
 <img width={480} height={320} style={{aspectRatio:"3 / 2",objectFit:"cover"}} src={"data:image/jpeg;base64,"+x.image} alt={x.kind}/><figcaption>{x.kind==="before"?t("Before","पहले","पूर्वी"):t("After","बाद","नंतर")}</figcaption></figure>)}</div>
 </section>
}
type Post={id:string;mine?:string[];department?:string;category:string;title:string;area:string;stage:string;filed:string;updated:string;photos?:Photo[]};
export function Community({t,children,token}:{token?:string;t:Copy;children:React.ReactNode}){
 const [nearby,toggle]=useState(false),[view,choose]=useState("all"),[offset,page]=useState(0),[search,find]=useState("");
 const [state,show]=useState<{key:string;items?:Post[]}>();
 const [error,fail]=useState(false);
 const [tick,retry]=useState(0);
 const key=JSON.stringify({op:"community",view,search,offset});
 useEffect(()=>{
  if(nearby)return;
  const ctrl=new AbortController();
  const load=()=>api<{items:Post[]}>(JSON.parse(key),undefined,ctrl.signal,undefined,token).then(r=>{if(!ctrl.signal.aborted)show({key,items:r.items})}).catch(()=>{if(!ctrl.signal.aborted)show({key})});
  const timer=setTimeout(load,220);
  const poll=setInterval(()=>{if(!document.hidden)void load()},20000);
  return ()=>{clearTimeout(timer);clearInterval(poll);ctrl.abort()}
 },[key,tick,nearby,token]);
 return <section className="p9-board">
 <header><div><small>NANDED · {t("PUBLIC REPORTS","सार्वजनिक","सार्वजनिक")}</small><h1>{t("Community","समुदाय","समुदाय")}</h1></div>
 <button onClick={()=>toggle(!nearby)}><MapPinned size={17}/> {nearby?t("All reports","सभी शिकायतें","सर्व तक्रारी"):t("Explore nearby","आसपास · नक्शा","जवळपास · नकाशा")}</button></header>
 {nearby?children:<>
 <nav>{["all","active","resolved",...(token?["following"]:[])].map((v,i)=><button key={v} aria-pressed={view===v} onClick={()=>{choose(v);page(0)}}>{[t("All reports","सभी","सर्व"),t("In progress","जारी","सुरू"),t("Resolved","पूर्ण","पूर्ण"),t("Following","अनुसरण","अनुसरण")][i]}</button>)}
 <input aria-label={t("Search community","खोजें","शोधा")} placeholder={t("Search issues","समस्या खोजें","समस्या शोधा")} value={search} maxLength={80} onChange={e=>{find(e.target.value);page(0)}}/></nav>
 {error&&<p role="alert">{t("Please retry","पुनः प्रयास करें","पुन्हा प्रयत्न करा")}</p>}
 {state?.key!==key?<progress/>:!state.items?<button onClick={()=>retry(tick+1)}>{t("Retry","पुनः प्रयास","पुन्हा")}</button>:<>
 <div className="p9-posts">{state.items.map(post=><article key={post.id}>
 <small>{post.area} · {new Date(post.filed).toLocaleDateString("en-IN")}</small>
 <h2>{catalogLabel(t,post.category,post.title)}</h2>{post.department&&<p>{publicLabel(t,post.department)}</p>}
 <strong>{post.stage==="CLOSED"?"✓ ":""}{word(t,post.stage)}</strong>
 {post.photos?.length===2?<Pair photos={post.photos} t={t}/>:<div className="p9-paper" style={{backgroundImage:"url(/paper/"+(post.stage==="CLOSED"?"receipt":"track")+".webp)"}}/>}
 {post.stage==="CLOSED"&&<p>{t("Completed","पूर्ण","पूर्ण")} · {new Date(post.updated).toLocaleDateString("en-IN")}</p>}
 {token&&<nav>{["follow","affected"].map((kind,i)=><button key={kind} aria-pressed={!!post.mine?.includes(kind)} onClick={async()=>{
   fail(false);
   try{await api({op:"interest",kind,id:post.id,enabled:!post.mine?.includes(kind)},undefined,undefined,undefined,token);retry(x=>x+1)}catch{fail(true)}
 }}>{i?t("I’m affected too","मैं भी प्रभावित हूँ","मलाही त्रास आहे"):t("Follow","अनुसरण","अनुसरण")}</button>)}</nav>}
 </article>)}</div>
 {!state.items.length&&<p>{t("No reports here yet","कोई शिकायत नहीं","तक्रारी नाहीत")}</p>}
 <nav><button disabled={!offset} onClick={()=>page(offset-6)}>← {t("Previous","पिछला","मागील")}</button><button disabled={state.items.length<6} onClick={()=>page(offset+6)}>{t("Next","अगला","पुढे")} <ArrowUpRight size={16}/></button></nav>
 </>}
 </>}
 </section>
}
