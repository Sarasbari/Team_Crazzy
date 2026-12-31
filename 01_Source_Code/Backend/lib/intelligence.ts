import type {UiLang} from "./i18n/ui-labels";
import type {VillageEntry,Place} from "./village";
import type {Issue} from "./discovery";

export type Language=UiLang;
export type Notice=Pick<VillageEntry,"id"|"kind"|"office"|"content"|"correction"|"ends"> & {updated:string};
export type Trends={
  from:string;previousFrom:string;asOf:string;total:number;current:number;previous:number;
  active:number;overdue:number;resolved:number;repeat:number;disputed:number|null;
  backlog:{locality:string;active:number;overdue:number}[];
  topics:{category:string;current:number;previous:number}[];
};
export type Preferences={urgent:boolean;weekly:boolean;nearby:boolean;desktop:boolean};
export type Snapshot={notices:Notice[];issues:Issue[];trends:Trends;preferences:Preferences|null};
export type Reference={id:string;type:"notice"|"issue"|"receipt";title:string;authority:string;
  updated:string;quote:string;original?:string;lang?:string;event?:string;correction?:string;url?:string;ends?:string};
type Assistance={ai?:{text:string;model:string}|null;canGenerate?:boolean};
export type Answer=Assistance & {text:string;refs:Reference[];conflict:boolean};
export type Brief=Assistance & {trends:Trends;lines:string[];refs:Reference[];preferences:Preferences|null};

const dictionary:Record<string,RegExp>={
  water:/\b(water|pipeline|leak|supply|pani|paani)\b|पानी|पाणी|जल|गळती|नल|पाइप|पाईप/,
  power:/power|electric|बिजली|वीज|विद्युत/,
  roads:/road|pothole|street|सड़क|सडक|रस्त|गड्ढ|खड्ड/,
  health:/health|hospital|clinic|स्वास्थ्य|आरोग्य|अस्पताल|रुग्णालय/,
  school:/school|शाळ|स्कूल|विद्यालय/,
  agriculture:/farm|agricultur|कृषि|शेती|शेतकरी|किसान/,
  emergency:/emergency|alert|आपात|आपत्|तातडी/,
  meeting:/meeting|gram sabha|gramsabha|बैठक|सभा|agenda|कार्यसूची/,
  scheme:/scheme|benefit|योजना/,
  project:/project|budget|milestone|बजट|परियोजना|प्रकल्प|अर्थसंकल्प/,
  waste:/garbage|waste|dumping|कचरा|कूड़ा|सफाई|स्वच्छता/,
};
const codes:Record<string,string>={C001:"roads",C003:"water",C007:"waste"};
export function local(lang:Language){
  return (en:string,hi:string,mr:string)=>({en,hi,mr})[lang];
}
export function formatTime(at:string,lang:Language){
  return new Date(at).toLocaleString(lang+"-IN",{dateStyle:"medium",timeStyle:"short",timeZone:"Asia/Kolkata"})+" IST";
}
const clean=(text:string)=>text.normalize("NFKC").toLowerCase();
const MARATHI=/ळ|च्या|(?<![\p{L}\p{M}])(?:आहे|आहेत|काय|कधी|किती|कुठे|कसे|माझा|माझी|माझे|तक्रार|तक्रारी|पाणी|वीज|रस्ता|नाही|येईल)(?![\p{L}\p{M}])/u;
const HINDI=/(?<![\p{L}\p{M}])(?:है|हैं|कब|क्या|कितना|कितनी|कितने|कहाँ|कैसे|मेरा|मेरी|मेरे|में|पानी|बिजली|सड\u093C?क|नहीं|शिकायत|आएगा|आएगी)(?![\p{L}\p{M}])/u;
/** A question written in Hindi or Marathi is answered in it, whatever the menu says. */
export function questionLanguage(question:string,chosen:Language):Language{
  const text=question.normalize("NFKC");
  if((text.match(/[\u0900-\u097F]/g)?.length??0)<=(text.match(/[A-Za-z]/g)?.length??0))return chosen;
  if(MARATHI.test(text))return "mr";
  if(HINDI.test(text))return "hi";
  // The district's own language when nothing else decides.
  return chosen==="en"?"mr":chosen;
}
export function receiptQuery(text:string){
  const ids=Array.from(clean(text).matchAll(/grv[ -]?(\d{5,12})(?!\d)/g));
  if(ids.length===1&&clean(text).split("grv").length===2)return "GRV-"+ids[0]![1];
  if(ids.length || /\bgrv|my (case|receipt|complaint|grievance)|मेरी शिकायत|माझी तक्रार|रसीद|पावती/i.test(text))return "missing";
  return null;
}
function status(code:string,lang:Language){
  const t=local(lang);
  return ({Submitted:t("Submitted","दर्ज","दाखल"),"In Progress":t("In progress","कार्य जारी","काम सुरू"),
    Resolved:t("Resolved","समाधान हुआ","निराकरण झाले"),Closed:t("Closed","बंद","बंद")} as Record<string,string>)[code]??code;
}
export function privateAnswer(record:{status:string;updated:string;due?:string;department?:string},lang:Language):Answer{
  const t=local(lang);
  const text=t("Your saved complaint","आपकी सहेजी शिकायत","तुमची जतन केलेली तक्रार")+" · "+status(record.status,lang)+
    (record.due && !["Closed","Resolved"].includes(record.status)?" · "+t("Deadline","समय सीमा","मुदत")+" "+formatTime(record.due,lang):"");
  return {text,conflict:false,refs:[{type:"receipt",id:"mine",title:t("My Cases","मेरी शिकायतें","माझ्या तक्रारी"),
    authority:record.department??"NivaranOS",updated:record.updated,quote:status(record.status,lang)}]};
}
function cite(n:Notice,lang:Language):Reference{
  const c=n.content;
  const quote=c.lang===lang?c.body:c.translations?.[lang]||c.body;
  const extras=[c.venue,c.milestone,c.budgetSource?c.budget:undefined].filter(Boolean);
  return {id:n.id,type:"notice",title:c.title,updated:n.updated,authority:n.office!,lang:c.lang,
    quote:[quote,...extras].join(" · "),original:quote===c.body?undefined:c.body,
    event:c.event,correction:n.correction,url:c.source,ends:n.ends};
}
export function answer(snapshot:Snapshot,question:string,lang:Language):Answer{
  const t=local(lang);
  const q=clean(question);
  const intent=Object.keys(dictionary).filter(k=>dictionary[k]!.test(q));
  const tokens=q.split(/[^\p{L}\p{N}\p{M}]+/u).filter(k=>k.length>=3&&!/^(what|where|when|the|are|this|about|with|क्या|कब|में|आहे|कधी|बारे|लिए)$/.test(k));
  const all=/latest|summary|updates|news|समाचार|बातम्या|ताज़ा|सारांश|अपडेट/.test(q);
  const wantsTime=/when|time|date|resume|कब|कधी|वेळ|समय|तारीख|बजे|वाज/.test(q);
  const ranked=snapshot.notices.flatMap(n=>{
    const c=n.content;
    const body=clean([c.title,c.body,c.milestone,c.venue,...Object.values(c.translations??{})].join(" "));
    const topics=intent.filter(k=>k===n.kind||k===c.topic||dictionary[k]!.test(body));
    if(topics.length<intent.length)return [];
    if(wantsTime&&n.kind!=="notice"&&!intent.includes(n.kind))return [];
    const score=topics.length*5+tokens.filter(x=>body.includes(x)).length;
    return score || all?[{n,score}]:[];
  }).sort((a,b)=>b.score-a.score||Date.parse(b.n.updated)-Date.parse(a.n.updated));
  const pair:Notice[]=[];
  for(const [i,{n}] of ranked.entries()){
    const match=ranked.slice(0,i).find(({n:other})=>
    n.kind==="notice" && other.kind==="notice" &&
    ((n.content.topic && n.content.topic!=="general" && n.content.topic===other.content.topic) ||
     clean(n.content.title)===clean(other.content.title) ||
     intent.some(k=>dictionary[k]!.test(clean(n.content.title)) && dictionary[k]!.test(clean(other.content.title)))) &&
    (n.content.event!==other.content.event || n.content.body!==other.content.body));
    if(match){pair.push(match.n,n);break;}
  }
  const conflict=pair.length>0;
  const refs=[...new Set([...pair,...ranked.map(r=>r.n)])].slice(0,5).map(n=>cite(n,lang));
  if(intent.length<=1){
    for(const issue of snapshot.issues){
      if(refs.length>=5)break;
      if(intent.includes(codes[issue.category]!) || q.includes(issue.id) || q.includes(issue.category.toLowerCase())){
        refs.push({type:"issue",id:issue.id,title:issue.locality+" · "+issue.category,authority:issue.department,
          updated:issue.updated,quote:status(issue.status,lang)});
      }
    }
  }
  let text=t("I found no current source for that here. Check the locality or ask the issuing office.",
    "यहाँ वर्तमान जानकारी नहीं मिली। क्षेत्र जाँचें या संबंधित कार्यालय से पूछें।",
    "येथे सध्याची माहिती मिळाली नाही. परिसर तपासा किंवा संबंधित कार्यालयाला विचारा.");
  if(refs.length){
    const first=refs[0]!;
    text=conflict?t("These notices differ. Check both with the issuing offices before relying on a time.",
      "सूचनाओं में अंतर है। समय की पुष्टि संबंधित कार्यालयों से करें।",
      "सूचनांमध्ये फरक आहे. वेळेची खात्री संबंधित कार्यालयांकडून करा."):
      wantsTime && !first.event?t("No confirmed event time is listed. See the sources below.",
        "समय की पुष्टि नहीं हुई है। नीचे स्रोत देखें।","वेळ निश्चित नाही. खाली स्रोत पहा."):
      (first.event?t("Listed event","दर्ज कार्यक्रम","नोंदवलेला कार्यक्रम")+" · "+formatTime(first.event,lang)+" · ":"")+first.quote;
  }
  return {text,refs,conflict};
}

export function summarise(data:Snapshot,place:Place,lang:Language):Brief{
  const t=local(lang);
  const n=data.trends;
  const diff=n.current-n.previous;
  const lines=[
    place.locality+" · "+t("New public issues","नई सार्वजनिक समस्याएँ","नवीन सार्वजनिक समस्या")+" "+n.current+" · "+
      t("Previous seven days","पिछले सात दिन","आधीचे सात दिवस")+" "+n.previous+" ("+(diff>0?"+":"")+diff+")",
    t("Overdue among active issues","सक्रिय मामलों में विलंबित","सक्रिय प्रकरणांपैकी मुदत संपलेली")+" · "+n.overdue+"/"+n.active,
  ];
  if(n.topics[0]?.current)lines.push(t("Most reported category","सबसे अधिक दर्ज श्रेणी","सर्वाधिक नोंदींचा प्रकार")+" · "+
    n.topics[0].category+" · "+n.topics[0].current+"/"+n.current);
  const ordered=[...data.notices].sort((a,b)=>Number(!!b.content.urgent)-Number(!!a.content.urgent)||
    (a.content.event?Date.parse(a.content.event):Infinity)-(b.content.event?Date.parse(b.content.event):Infinity)||
    Date.parse(b.updated)-Date.parse(a.updated));
  const refs=ordered.filter(n=>!n.content.event||Date.parse(n.content.event)>=Date.parse(data.trends.asOf)).slice(0,3).map(n=>cite(n,lang));
  if(refs.length)lines.push(t("Local updates","स्थानीय अपडेट","स्थानिक अपडेट")+" · "+refs.map(r=>r.title).join(" · "));
  return {lines,refs,trends:n,preferences:data.preferences};
}
