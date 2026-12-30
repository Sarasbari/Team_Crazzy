import {useState} from "react";
import type {Copy} from "../resolution/model";
import {CameraPick} from "../camera/camera";
export type Attachment={src:string;share:boolean;checkedFor?:string;assessment?:{reason:string;state:"related"|"uncertain"|"mismatch";signature:string}};
export async function photo(file:Blob,size:number,zoom=1){
 const bitmap=await createImageBitmap(file);
 try{
 const canvas=document.createElement("canvas");
 const w=bitmap.width,h=bitmap.height;
 const side=Math.min(w,h)/zoom;
 const square=size===256;
 const scale=Math.min(1,size/Math.max(w,h));
 canvas.width=square?size:w*scale;
 canvas.height=square?size:h*scale;
 const ctx=canvas.getContext("2d");
 if(!ctx)throw Error();
 if(square)ctx.drawImage(bitmap,(w-side)/2,(h-side)/2,side,side,0,0,size,size);
 else ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);
 return canvas.toDataURL("image/jpeg",.8);
 }finally{bitmap.close()}
}
export function Portrait({avatar,picture,t}:{avatar?:string;picture?:string;t:Copy}){
 const [value,set]=useState(avatar??"");
 const [source,save]=useState<Blob>();
 const [failed,fail]=useState(false);
 async function load(input:Blob|string,zoom=1){
 try{
 const file=typeof input==="string"?await fetch(input,{referrerPolicy:"no-referrer"}).then(r=>r.blob()):input;
 if(file.size>10000000)throw Error();
 set(await photo(file,256,zoom));save(file);fail(false)
 }catch{fail(true)}
 }
 return <div className="pc-portrait">
 <input type="hidden" name="avatar" value={value}/>
 {/* eslint-disable-next-line @next/next/no-img-element */}
 {value&&<img width="72" height="72" src={value} alt={t("Profile","प्रोफ़ाइल","प्रोफाइल")}/>}
 <label>{t("Profile photo · optional","फोटो · वैकल्पिक","फोटो · ऐच्छिक")}<input type="file" accept="image/*" onChange={e=>{const file=e.target.files?.[0];if(file)void load(file);e.target.value=""}}/></label>
 {source&&<label>{t("Crop","काटें","कापा")}<input type="range" min="1" max="3" step=".1" defaultValue={1} onChange={e=>void load(source,+e.target.value)}/></label>}
 {picture&&<button type="button" onClick={()=>void load(picture)}>{t("Use Google photo","Google फोटो लें","Google फोटो वापरा")}</button>}
 {value&&<button type="button" onClick={()=>{set("");save(undefined)}}>{t("Remove","हटाएँ","काढा")}</button>}
 {failed&&<span role="alert">{t("Choose another photo","दूसरी फोटो चुनें","दुसरा फोटो निवडा")}</span>}
 <small>{t("Only you see this photo. Officials and field teams never do.","यह फोटो केवल आपको दिखता है। अधिकारियों और कार्य दल को नहीं।","हा फोटो फक्त तुम्हाला दिसतो. अधिकारी व पथकाला नाही.")}</small>
 </div>
}
export function Evidence({items,change,t,videoOnly=false,privateOnly=false}:{items:Attachment[];change:(v:Attachment[])=>void;t:Copy;videoOnly?:boolean;privateOnly?:boolean}){
 const [failed,fail]=useState(false);
 const [busy,wait]=useState(false);
 async function add(file:File){
 wait(true);fail(false);
 try{
 const isVideo=file.type.startsWith("video/");
 if(file.size>(isVideo?3000000:10000000)||items.filter(i=>i.src.startsWith("data:video/")===isVideo).length>=(isVideo?(videoOnly?1:2):5))throw Error();
 let src="";
 if(isVideo){
 const player=document.createElement("video");
 player.preload="metadata";
 const url=URL.createObjectURL(file);
 try{await new Promise<void>((ok,no)=>{player.onloadedmetadata=()=>player.duration>0&&player.duration<=30?ok():no();player.onerror=no;player.src=url})}
 finally{URL.revokeObjectURL(url)}
 src=await new Promise<string>((ok,no)=>{const reader=new FileReader();reader.onload=()=>ok(String(reader.result));reader.onerror=no;reader.readAsDataURL(file)})
 }else src=await photo(file,1200);
 change([...items,{src,share:false}])
 }catch{fail(true)}finally{wait(false)}
 }
 const full=items.filter(i=>!i.src.startsWith("data:video/")).length>=5;
 return <section className="pc-media">
 {!videoOnly&&<small>{t("Staff handling your report never see your name or profile photo. Keep faces, number plates and documents out of what you attach.","आपकी शिकायत देखने वाले कर्मचारियों को आपका नाम या प्रोफ़ाइल फोटो नहीं दिखता। तस्वीरों में चेहरे, नंबर प्लेट और दस्तावेज़ न रखें।","तुमची तक्रार हाताळणाऱ्या कर्मचाऱ्यांना तुमचे नाव किंवा प्रोफाइल फोटो दिसत नाही. फोटोत चेहरे, नंबर प्लेट व कागदपत्रे टाळा.")}</small>}
 {!videoOnly&&<CameraPick t={t} longest={1200} disabled={busy||full} label={t("Take photo","फ़ोटो लें","फोटो काढा")}
   shoot={shot=>{fail(false);change([...items,{src:shot.image,share:false}])}} choose={file=>void add(file)}/>}
 <label>{videoOnly?t("Work video","कार्य वीडियो","कामाचा व्हिडिओ"):t("Choose from gallery · photos or videos","गैलरी से चुनें · 5 फोटो, 2 वीडियो","गॅलरीतून निवडा · 5 फोटो, 2 व्हिडिओ")} · MP4/WebM ≤30s · 3 MB
 <input type="file" disabled={busy} capture={videoOnly?"environment":undefined} accept={(videoOnly?"":"image/*,")+"video/mp4,video/webm"} onChange={e=>{const file=e.target.files?.[0];if(file)void add(file);e.target.value=""}}/></label>
 {busy&&<progress/>}
 {failed&&<p role="alert">{t("Use up to 5 photos and 2 MP4 or WebM videos. Each video must be under 30 seconds and 3 MB.","फ़ाइल सीमा जाँचें","फाइल मर्यादा तपासा")}</p>}
 {items.map((item,i)=><div key={i}>
 <Preview src={item.src}/>
 {!videoOnly&&!privateOnly&&<label><input type="checkbox" checked={item.share} onChange={()=>change(items.map(x=>x===item?{...x,share:!x.share}:x))}/>{t("Share with assigned field team","कार्य दल को दिखाएँ","कामाच्या पथकाला दाखवा")}</label>}
 <button type="button" onClick={()=>change(items.filter(x=>x!==item))}>{t("Remove","हटाएँ","काढा")}</button>
 </div>)}
 </section>
}
export function Preview({src}:{src:string}){
 if(src.startsWith("data:video/"))return <video controls playsInline preload="metadata" width="280" height="187" style={{aspectRatio:"3 / 2",objectFit:"cover"}} src={src}/>;
 // eslint-disable-next-line @next/next/no-img-element
 return <img width="280" height="187" style={{aspectRatio:"3 / 2",objectFit:"cover"}} src={src} alt="Evidence"/>;
}
