"use client";
import {publicLabel} from "../citizen/public-label";
import {alertNames,dueDate} from "./staff-copy";
import {useState,useEffect,useRef} from "react";
import {useVoiceRecorder} from "../citizen/use-voice-recorder";
import {proposals} from "@/lib/engines/staff-actions";
import {api,actionLabel,type Desk,type Row,type Copy} from "./model";

type Answer={advice:string;topic:string;proposal:string|null};
type Turn=Answer&{question:string};
export function CaseGuide({desk,row,t,review}:{desk:Desk;row:Row;t:Copy;review:(action:string)=>void}){
 const [turns,save]=useState<Turn[]>([]);
 const [busy,wait]=useState(false);
 const [error,fail]=useState("");
 const request=useRef<AbortController|null>(null);
 useEffect(()=>()=>request.current?.abort(),[]);
 const language=t("en","hi","mr") as "en"|"hi"|"mr";
 const scope={member:desk.member,report:row.report,revision:row.revision,language};
 const voice=useVoiceRecorder({lang:language,errMicDenied:t("Microphone unavailable","माइक उपलब्ध नहीं","माइक उपलब्ध नाही"),
   transcribe:async(file,signal)=>{
     const audio=await new Promise<string>((resolve,reject)=>{
       const reader=new FileReader();
       reader.onload=()=>resolve(String(reader.result));reader.onerror=reject;reader.readAsDataURL(file);
     });
     return api<{transcript:string}>({op:"staff_voice",...scope,audio},undefined,signal);
   },
   onTranscript:text=>set(old=>[old,text].filter(Boolean).join(" "))
 });
 const micBusy=voice.recording||voice.transcribing||voice.phase==="requesting_mic";
 const [topic,select]=useState(0);
 const [message,set]=useState("");
 const labels=[t("Next step","अगला कदम","पुढील पाऊल"),t("Deadline","समय सीमा","मुदत"),t("Evidence","प्रमाण","पुरावा")];
 const event=desk.focus?.find(x=>x.report===row.report)?.event;
 const appeal=["APPEAL","DISPUTED"].includes(row.stage);
 const next=row.protected?t("Restricted review. Keep identifying details private.","गोपनीय समीक्षा। पहचान सुरक्षित रखें।","गोपनीय तपासणी. ओळख सुरक्षित ठेवा."):
  row.stage==="CLOSED"?t("Check the outcome and citizen reply window.","नतीजा और उत्तर की अवधि देखें।","निकाल व प्रतिसादाची मुदत तपासा."):
  appeal?t("Review the dispute and consider reinspection.","आपत्ति देखें और फिर से जाँच पर विचार करें।","आक्षेप पाहा व पुन्हा तपासणीचा विचार करा."):
  ({admin:t("Check the responsible department and request a progress update.","विभाग से प्रगति पूछें।","विभागाकडून प्रगती विचारा."),
    officer:t("Check routing, related reports and policy before deciding.","निर्णय से पहले विभाग, संबंधित मामले और नीति देखें।","निर्णयापूर्वी विभाग, संबंधित तक्रारी व नियम तपासा."),
    department:row.job?t("Check crew progress and blockers.","दल की प्रगति और बाधाएँ देखें।","पथकाची प्रगती व अडथळे तपासा."):t("Check jurisdiction and crew capacity before allocating.","बाँटने से पहले क्षेत्र और क्षमता देखें।","वाटपापूर्वी कार्यक्षेत्र व क्षमता तपासा."),
    worker:row.stage==="BLOCKED"?t("Record the obstacle and wait for instructions.","बाधा लिखें और निर्देश की प्रतीक्षा करें।","अडथळा नोंदवून सूचनेची वाट पाहा."):t("Check the work order. Record safe before and after views.","आदेश देखें। सुरक्षित रूप से पहले और बाद की स्थिति दर्ज करें।","आदेश तपासा. आधीची व नंतरची स्थिती सुरक्षितपणे नोंदवा.")})[desk.role];
 const count=(kind:string)=>row.photos?.filter(x=>x.kind===kind).length??0;
 const replies=[next,[row.department&&publicLabel(t,row.department),dueDate(t,row.due),event&&alertNames(t)[event]].filter(Boolean).join(" · "),
   row.protected?next:t("Visible photos · before","उपलब्ध फोटो · पहले","उपलब्ध फोटो · आधी")+" "+count("before")+" · "+t("after","बाद","नंतर")+" "+count("after")+" · "+t("Verify independently.","स्वतंत्र जाँच करें।","स्वतंत्र तपासणी करा.")];
 async function ask(){
  const question=message.trim();
  if(!question||question.length>500||busy||micBusy)return;
  wait(true);fail("");
  const ctrl=new AbortController();request.current=ctrl;
  try{
   const answer=await api<Answer>({op:"staff_chat",...scope,question,history:turns.slice(-3).map(x=>x.question)},undefined,ctrl.signal);
   if(ctrl.signal.aborted)return;
   save(old=>[...old.slice(-4),{...answer,question}]);set("");
   select(answer.topic==="deadline"?1:answer.topic==="evidence"?2:0);
  }catch(e){
   if(!ctrl.signal.aborted)fail(["401","403","409"].includes((e as Error).message)?
    t("Check access, remove private details or refresh this case.","अनुमति जाँचें, निजी विवरण हटाएँ या फिर से खोलें।","परवानगी तपासा, खाजगी तपशील काढा किंवा पुन्हा उघडा."):
    t("Try again or use the guidance above.","फिर कोशिश करें या ऊपर दिए सुझाव देखें।","पुन्हा प्रयत्न करा किंवा वरील सूचना पाहा."));
  }finally{if(!ctrl.signal.aborted)wait(false)}
 }
 const proposal=turns.at(-1)?.proposal;
 return <details className="pc-guide" onToggle={e=>{if(!e.currentTarget.open)voice.cancelRecording()}}>
  <summary>{t("Nivaran assistant","निवारण सहायक","निवारण सहाय्यक")}</summary>
  <div>{labels.map((label,i)=><button type="button" aria-pressed={topic===i} key={i} onClick={()=>select(i)}>{label}</button>)}</div>
  <p role="status">{replies[topic]}</p>
  {!row.protected&&<>
   <button type="button" disabled={busy||micBusy} onClick={()=>set(({admin:t("How does this case compare with district overdue totals?","जिले में कितने मामले लंबित हैं?","जिल्ह्यात किती प्रकरणे मुदतबाह्य आहेत?"),officer:t("What should I check before routing?","भेजने से पहले क्या जाँचें?","पाठवण्याआधी काय तपासावे?"),worker:t("What proof is still needed?","कौन सा प्रमाण चाहिए?","कोणता पुरावा हवा?"),department:t("What could delay this job?","देरी का जोखिम क्या है?","विलंबाचा धोका काय आहे?")})[desk.role])}>{t("Suggest a question","प्रश्न सुझाएँ","प्रश्न सुचवा")}</button>
   <small>{t("AI uses your question and case status. Voice is transcribed. Leave out personal details.","एआई सवाल और मामले की स्थिति देखता है। आवाज़ को लिखता है। निजी जानकारी न दें।","एआय प्रश्न व तक्रारीची स्थिती वापरतो. आवाजाचे लेखन होते. वैयक्तिक माहिती देऊ नका.")}</small>
   <div className="pc-dialog" aria-live="polite">{turns.map((turn,i)=><div key={i}>
     <p dir="auto">{turn.question}</p>
     <p><strong>AI · {t("Suggestion","सुझाव","सूचना")}</strong> {turn.advice}</p>
   </div>)}</div>
   {proposal&&proposals(desk,row).includes(proposal)&&!busy&&!message&&!micBusy&&!error&&
    <button type="button" className="pc-propose" onClick={()=>review(proposal)}>
       {t("Review action","कार्रवाई जाँचें","कृती तपासा")} · {actionLabel(t,proposal)} →
    </button>}
   {error&&<p role="alert">{error}</p>}
   <div className="pc-compose-line"><input disabled={busy||micBusy} aria-label={t("Ask about this case","मामले पर पूछें","तक्रारीबद्दल विचारा")} value={message} maxLength={500} onChange={e=>set(e.target.value)} onKeyDown={e=>{if(e.key==="Enter"&&!e.nativeEvent.isComposing){e.preventDefault();void ask()}}}/>
    <button type="button" disabled={busy||micBusy||!message.trim()||message.length>500} onClick={()=>void ask()}>{busy?"…":t("Ask","पूछें","विचारा")}</button>
   </div>
   {message.length>500&&<small role="alert">{message.length}/500</small>}
   <button type="button" className="pc-speak" disabled={busy||voice.transcribing||voice.phase==="requesting_mic"} onClick={()=>void voice.toggleVoiceRecording()}>
    {voice.recording?t("Stop","रोकें","थांबा")+" · "+voice.recordSeconds+"s":voice.transcribing?t("Transcribing…","लिख रहे हैं…","लिहीत आहोत…"):t("Dictate question","बोलकर पूछें","बोलून विचारा")}</button>
   <small role="status">{voice.voiceError||t("Review your words before asking. Actions require confirmation.","पहले शब्द जाँचें। कार्रवाई की पुष्टि जरूरी है।","आधी मजकूर तपासा. कृतीसाठी पुष्टी आवश्यक आहे.")}</small>
   {!!turns.length&&<button type="button" disabled={busy||micBusy} onClick={()=>{save([]);set("");fail("")}}>{t("Clear chat","चैट हटाएँ","संवाद साफ करा")}</button>}
  </>}
 </details>
}
