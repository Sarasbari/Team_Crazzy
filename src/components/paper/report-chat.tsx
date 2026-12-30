"use client";
import {useEffect,useState,type ReactNode} from "react";
import {Mic,Paperclip,Volume2,Send,MessagesSquare} from "lucide-react";
import type {useAutoCategory} from "./issues";
import {splitIssues} from "./issues";
import {reportFields} from "@/lib/engines/report-chat";
import type {useVoiceRecorder} from "../citizen/use-voice-recorder";
export type Turn={speaker:"assistant"|"citizen";body:string;at:string;via:"text"|"voice"|"prompt"};
export function useDialogue(){
 const [turns,log]=useState<Turn[]>([]);
 const [reply,set]=useState("");
 const [spoken,mark]=useState(false);
 const [original,keep]=useState("");
 return {turns,log,reply,set,spoken,mark,original,keep,record:(value:string,raw=value)=>{set(old=>[old,value].filter(Boolean).join(" "));keep(old=>[old,raw].filter(Boolean).join(" "));mark(true)}};
}

// Reveals an already validated reply. The model's raw output is never shown while it is still unchecked.
function Reveal({text}:{text:string}){
 const [shown,show]=useState(0);
 useEffect(()=>{
  const still=window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  let count=0;
  const timer=setInterval(()=>{count=still?text.length:count+3;show(count);if(count>=text.length)clearInterval(timer)},24);
  return ()=>clearInterval(timer);
 },[text]);
 return <><span className="pc-sr">{text}</span><span aria-hidden="true">{text.slice(0,shown)}</span></>;
}
import type {Copy} from "../resolution/model";

export function ReportChat({ai,split,text,t,limit,site,category,change,dialogue,voice,enabled=true,suggestion,children,attached,protect,check,skips,onSkip}:{
 ai:ReturnType<typeof useAutoCategory>;split?:boolean;dialogue:ReturnType<typeof useDialogue>;voice:ReturnType<typeof useVoiceRecorder>;enabled?:boolean; text:string;t:Copy;limit:number;site?:string;category?:string;change:(v:string)=>void;
 choose?:(v:string)=>void;suggestion?:string;children?:ReactNode;attached?:number;protect?:boolean;check?:(v:string)=>void;skips?:string[];onSkip?:(values:string[])=>void;
}){
 const {turns,log,reply,set,spoken,mark,original,keep}=dialogue;
 const [unsafe,decline]=useState(false);
 const [local,skip]=useState<string[]>([]);
 const skipped=skips??local;
 const fields=reportFields(text,site,category||suggestion,skipped);
 const questions={
  start:t("What happened? Type or speak in your own words.","क्या हुआ? लिखें या बोलें।","काय झाले? लिहा किंवा बोला."),
  location:t("Which village, ward or landmark?","गाँव, वार्ड या पहचान बताएं।","गाव, प्रभाग किंवा खूण सांगा."),
  since:t("When did this start?","यह कब शुरू हुआ?","हे कधी सुरू झाले?"),
  impact:t("How many people or households are affected?","कितने लोग या घर प्रभावित हैं?","किती लोक किंवा घरे प्रभावित आहेत?"),
  extra:t("Anything else? Check the draft before confirming.","कुछ और? दर्ज करने से पहले मसौदा देखें।","आणखी काही? नोंदणीपूर्वी मसुदा तपासा.")
 };
 const labels={start:"",location:t("Location","स्थान","ठिकाण"),since:t("Since","शुरुआत","सुरुवात"),impact:t("Impact","प्रभाव","परिणाम"),extra:""};
 const step=fields.next;
 const count=split?ai.answer?.issues.length??splitIssues(text).length:0;
 const finished=skipped.includes("done");
 const ready=ai.pending||!!count||finished||(ai.answer?.ready??(step==="extra"));
 const prompt=ai.pending?t("Reading your message…","आपका संदेश पढ़ रहे हैं…","तुमचा संदेश वाचत आहोत…"):ai.answer?.reply&&!finished&&!split&&ai.answer.issues.length===1?ai.answer.reply:count?t("I made a draft for each problem. You can edit them below.","अलग समस्याएँ मिलीं। हर शिकायत जाँचें।","वेगवेगळ्या समस्या आढळल्या. प्रत्येक तक्रार तपासा."):ready?t("Your draft is ready. Review it before sending.","मसौदा तैयार है। भेजने से पहले देखें।","मसुदा तयार आहे. पाठवण्याआधी तपासा."):questions[step];
 const options=ai.answer?[...new Set(ai.answer.suggestions)]:step==="since"?[t("Today","आज","आज"),t("Yesterday","कल","काल"),t("Three days","तीन दिन","तीन दिवस")]:step==="impact"?[t("My household","मेरा घर","माझे घर"),t("Several families","कई परिवार","अनेक कुटुंबे")]:[];
 const stamp=()=>new Date().toISOString();
 const add=(value=reply,omit=false)=>{
   const finish=/^(done|submit|that's all|बस|एवढेच)[.! ]*$/i.test(value.trim())&&!!text;
   const label=ai.answer||ready||omit||finish||splitIssues(text+"\n"+value).length?"":labels[step];
   const next=[text.trim(),(label?label+": ":"")+value.trim()].filter(Boolean).join("\n");
   if(!value.trim()||(!omit&&!finish&&next.length>limit))return;
   log(old=>[...old,{speaker:"assistant",body:prompt,at:stamp(),via:"prompt"},{speaker:"citizen",body:value.trim(),at:stamp(),via:spoken?"voice":"text"}]);
   set("");mark(false);keep("");
   if(omit||finish){(onSkip??skip)([...skipped,finish||ai.answer?"done":step]);return}
   const corrected=/^(?:actually|correction|sorry|खरं तर|दरअसल)/i.test(value.trim())&&reportFields(value).since;
   const updated=corrected&&fields.since?text.replace(fields.since,corrected):next;
   change(updated);check?.(updated);
 };
 const send=()=>add();
 const tooLong=reply.trim().length+text.length+(labels[step]?labels[step].length+2:0)+(text?1:0)>limit;
 const listening=ai.pending||voice.recording||voice.transcribing||voice.phase==="requesting_mic";
 const restricted=fields.restricted||protect;
 return <section className="pc-chat">
  <strong><MessagesSquare size={18}/> {t("Nivaran assistant","निवारण सहायक","निवारण सहाय्यक")}</strong>
  <small className="pc-privacy">{t("AI helps draft your report. Leave out private details and check before sending.","एआई आपकी शिकायत लिखने में मदद करता है। निजी जानकारी न दें। भेजने से पहले जाँचें।","एआय तक्रार लिहायला मदत करते. खाजगी माहिती देऊ नका. पाठवण्यापूर्वी तपासा.")}</small>
  <div className="pc-thread" role="log" ref={el=>{if(el)el.scrollTop=el.scrollHeight}}>{turns.map((turn,i)=><p key={i} data-who={turn.speaker} dir="auto"><b>{turn.speaker==="assistant"?"Nivaran":t("You","आप","तुम्ही")}</b> {turn.body}</p>)}</div>
  <div className="pc-prompt" aria-live="polite">
    <Reveal key={prompt} text={prompt}/>
    {restricted?<small>{t("Keep your distance. Leave out names and identifying media.","सुरक्षित रहें। नाम और पहचान वाली तस्वीरें न दें।","सुरक्षित रहा. नावे आणि ओळख दाखवणारी दृश्ये देऊ नका.")}</small>:
     !split&&fields.evidence!=="none"&&!!text.trim()&&(!attached?<small>{fields.evidence==="flow"?
       t("Have a photo or short video showing the flow?","बहाव का फोटो या छोटा वीडियो है?","प्रवाहाचा फोटो किंवा छोटा व्हिडिओ आहे का?"):
       t("Have a photo of the affected spot?","स्थान का फोटो है?","त्या ठिकाणाचा फोटो आहे का?")} {t("Optional. Use existing files without faces or number plates.","वैकल्पिक। चेहरे या नंबर प्लेट न दिखाएँ।","ऐच्छिक. चेहरे किंवा नंबर प्लेट दाखवू नका.")}</small>:
       <small>{t("Files attached","फाइलें जोड़ीं","फाइल जोडल्या")} · {attached}</small>)}
  </div>
  {ai.answer&&ready&&!finished&&!split&&<small>{t("Your draft is ready to review.","दर्ज करने से पहले जाँचें।","पाठवण्याआधी तपासा.")}</small>}
  {ai.failed&&<small role="status">{t("Please check the details yourself. You can still submit.","स्थानीय मसौदा जाँचें।","स्थानिक मसुदा तपासा.")}</small>}
  {children&&!split&&!restricted&&!unsafe&&fields.evidence!=="none"&&!!text.trim()&&!attached&&<div className="pc-chips pc-proof">
    <button type="button" onClick={e=>e.currentTarget.closest(".pc-chat")?.querySelector<HTMLInputElement>(".pc-media input[type=file]")?.click()}><Paperclip size={16}/>{t("Add proof now","अभी प्रमाण जोड़ें","आता पुरावा जोडा")}</button>
    <button type="button" onClick={()=>decline(true)}>{t("Not safe right now","अभी सुरक्षित नहीं","आत्ता सुरक्षित नाही")}</button>
  </div>}
  <div className="pc-chips">
   {!ready&&!reply&&!listening&&options.map(o=><button type="button" key={o} onClick={()=>ai.answer?set(o):add(o)}>{o}</button>)}
   {!ready&&!ai.answer&&labels[step]&&!reply&&!listening&&<button type="button" onClick={()=>add(t("Skip","छोड़ें","वगळा"),true)}>{t("Skip","छोड़ें","वगळा")}</button>}
   {text&&!ready&&!reply&&!listening&&<button type="button" onClick={()=>add(t("Done","बस","एवढेच"))}>{t("Finish draft","मसौदा पूरा करें","मसुदा पूर्ण करा")}</button>}
  </div>
  {children}
  {!split&&<div className="pc-compose-line">
    <input disabled={listening} aria-label={prompt} placeholder={t("Type a message…","संदेश लिखें…","संदेश लिहा…")} value={reply}
      ref={el=>el?.setCustomValidity(reply.trim()?t("Send or clear this message first.","संदेश भेजें या हटाएँ।","संदेश पाठवा किंवा हटवा."):"")}
      onChange={e=>{set(e.target.value);if(!e.target.value)keep("")}} onKeyDown={e=>{if(e.key==="Enter"&&!e.nativeEvent.isComposing){e.preventDefault();send()}}}/>
    <button type="button" disabled={!reply.trim()||tooLong||listening} onClick={send}><Send size={16}/>{t("Send","भेजें","पाठवा")}</button>
  </div>}
  {!!reply&&!!original&&original!==reply&&<details className="pc-original"><summary>{t("Voice, cleaned up. Show original","आवाज़ साफ़ की गई। मूल देखें","आवाज स्वच्छ केली. मूळ पहा")}</summary><p dir="auto">{original}</p></details>}
  {tooLong&&<small role="alert">{t("Shorten your message","संदेश छोटा करें","संदेश लहान करा")}</small>}
  <div className="pc-chips">
    <button type="button" disabled={split||!enabled||voice.transcribing||voice.phase==="requesting_mic"} onClick={()=>void voice.toggleVoiceRecording()}><Mic size={16}/>{voice.recording?t("Stop","रोकें","थांबा")+" "+voice.recordSeconds+"s":t("Record","बोलें","बोला")}</button>
    {children&&<button type="button" onClick={e=>e.currentTarget.closest(".pc-chat")?.querySelector<HTMLInputElement>(".pc-media input[type=file]")?.click()}><Paperclip size={16}/>{t("Photo or video","फोटो या वीडियो","फोटो किंवा व्हिडिओ")}</button>}
    <button type="button" disabled={listening} onClick={()=>{if(!window.speechSynthesis)return;window.speechSynthesis.cancel();const u=new SpeechSynthesisUtterance(prompt);u.lang=t("en-IN","hi-IN","mr-IN");window.speechSynthesis.speak(u)}}><Volume2 size={16}/>{t("Listen","सुनें","ऐका")}</button>
  </div>
  <small role="status">{!enabled?t("Voice unavailable. Type instead.","आवाज़ उपलब्ध नहीं।","आवाज उपलब्ध नाही."):voice.voiceError||(voice.transcribing?t("Transcribing…","लिख रहे हैं…","लिहीत आहोत…"):spoken?t("Edit the transcript before sending.","भेजने से पहले जाँचें।","पाठवण्याआधी तपासा."):"")}</small>
  {children&&text.trim()&&<button type="button" className="pc-jump" onClick={e=>{
    const draft=e.currentTarget.form?.querySelector<HTMLElement>(".pj-evidence")??
      e.currentTarget.closest(".pj-compose,.pc-sheet")?.querySelector<HTMLElement>(".pj-evidence,.pc-issues,#citizen-complaint-text");
    draft?.scrollIntoView({block:"start"});
  }}>{split?t("Review reports","शिकायतें जाँचें","तक्रारी तपासा"):t("Review report","शिकायत जाँचें","तक्रार तपासा")} ↓</button>}
 </section>
}
