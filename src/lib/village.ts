import { z } from "zod";
import { NANDED_TALUKAS,TALUKA_LOCALITIES } from "./constants/nanded";

const text=(max:number)=>z.string().trim().min(1).max(max).refine(v=>!v.includes("\0"));
const https=z.url({protocol:/^https$/}).max(500).refine(v=>{
  const url=new URL(v);
  return !url.username && !url.password;
});
const instant=z.iso.datetime({offset:true});
const place={taluka:z.enum(NANDED_TALUKAS),locality:text(80)};
const item={...place,id:z.uuid(),version:z.int().positive()};
const description={title:text(120),body:text(1600),lang:z.enum(["en","hi","mr"])};
const official={
  ...description,translations:z.strictObject({en:text(1600).optional(),hi:text(1600).optional(),mr:text(1600).optional()}).optional(),
  attachment:https.optional(),
};
const content=z.strictObject({
  ...official,event:instant.optional(),venue:text(140).optional(),minutes:text(1200).optional(),
  topic:z.enum(["water","power","roads","health","school","agriculture","emergency","general"]).optional(),
  urgent:z.boolean().optional(),options:z.array(text(100)).min(2).max(5).optional(),
  department:text(100).optional(),source:https.optional(),budget:text(60).optional(),budgetSource:https.optional(),
  milestone:text(300).optional(),photoDate:z.iso.date().optional(),
});
const documentFields={
  kind:z.enum(["notice","meeting","scheme","project","poll","community"]),
  starts:instant,ends:instant,content,
};
export const villageInput=z.union([
  z.strictObject({op:z.literal("board")}),
  z.strictObject({op:z.literal("board"),...place}),
  z.strictObject({op:z.literal("inbox")}),
  z.strictObject({op:z.literal("create"),...place,id:z.uuid(),...documentFields}),
  z.strictObject({op:z.literal("edit"),...item,...documentFields,reason:text(240).optional(),screened:z.boolean()}),
  z.strictObject({op:z.literal("publish"),...item,screened:z.literal(true)}),
  z.strictObject({op:z.literal("review"),...item,decision:z.enum(["published","returned","denied"]),reason:text(240),screened:z.literal(true)}),
  z.strictObject({op:z.literal("appeal"),...item}),
  z.strictObject({op:z.literal("cancel"),...item,reason:text(240)}),
  z.strictObject({op:z.literal("vote"),...item,choice:z.int().min(0).max(4)}),
  z.strictObject({op:z.literal("save"),...item,saved:z.boolean(),remind:z.boolean()}),
]).refine(input=>{
  if("taluka" in input && !TALUKA_LOCALITIES[input.taluka].includes(input.locality))return false;
  if(!("content" in input))return true;
  const {content:c,kind}=input;
  const allowed:Record<typeof kind,string[]>={
    notice:["event","topic","urgent"],meeting:["event","venue","minutes"],scheme:["event"],
    poll:["options"],community:[],project:["department","source","milestone","budget","budgetSource","photoDate","event"],
  };
  if(Object.keys(c).some(k=>!(k in (kind==="community"?description:official))&&!allowed[kind].includes(k)))return false;
  const start=Date.parse(input.starts),end=Date.parse(input.ends);
  if(end<=start || end<=Date.now())return false;
  if(c.event && (Date.parse(c.event)<start || Date.parse(c.event)>=end))return false;
  if(kind==="meeting" && !(c.event && c.venue))return false;
  if(kind==="project" && !(c.source && c.milestone && c.department && (!c.budget||c.budgetSource)
    && (!c.attachment||c.photoDate)))return false;
  if(kind==="poll" && (!c.options || new Set(c.options.map(v=>v.normalize("NFKC").toLowerCase())).size!==c.options.length))return false;
  if(kind==="community" && /GRV-\d{5,}|https?:\/\/|[\w.+-]+@[\w.-]+|(?:\d[ .+-]*){10}/i.test(c.title+" "+c.body))return false;
  return !c.translations?.[c.lang];
});

export type VillageKind=keyof {notice:1;meeting:1;scheme:1;project:1;poll:1;community:1};
export type Place={taluka:string;locality:string};
export type VillageEntry={
  id:string;version:number;kind:VillageKind;state:string;office?:string;starts:string;ends:string;
  content:z.infer<typeof content>;saved?:boolean;remind?:boolean;reason?:string;correction?:string;
  mine?:boolean;updated?:string;voted?:boolean;results?:Record<string,number>;
};
export type VillageBoard=Place & {
  office?:string;moderator:boolean;verified:boolean;items:VillageEntry[];work:VillageEntry[];
  month:string;asOf:string;stats:Record<string,number>;
};
