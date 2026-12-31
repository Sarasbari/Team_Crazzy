/** Finds separate problems in one message, each of which becomes its own report. */
import {suggestCategory} from "./suggest-category";

// What a burst or leaking pipe does is the same failure, not a second report.
const effects:Record<string,string[]>={C003:["C004","C027"]};

// A road and the leaking pipe or drain under it are one failure when the words tie them
// together. The case keeps the cause, and Public Works follows as a later step.
const causes=new Set(["C003","C008"]),roads=new Set(["C001","C002"]);
const tied=/\b(?:above|over|under|below|beneath|around|near|next to) (?:it|the (?:pipe|leak|drain))\b|\b(?:because|due to|same (?:spot|place))\b|त्याच ठिकाणी|त्यामुळे|उसी जगह|उसके ऊपर|इससे|जिससे/iu;

export function splitIssues(text:string):{body:string;category:string}[]{
 const parts=text.split(/(?:\s+(?:and also|also|and|आणि|और|तसेच|plus)\s+|[।.!?;]\s*|\n+)/iu).map(x=>x.trim()).filter(Boolean);
 const items:{body:string;category:string}[]=[];
 let prefix="";
 for(const part of parts){
  const id=/^(Location|Since|Impact|स्थान|ठिकाण|शुरुआत|सुरुवात|प्रभाव|परिणाम):/.test(part)?undefined:suggestCategory(part);
  const last=items.at(-1);
  if(id&&last&&tied.test(part)&&(causes.has(id)&&roads.has(last.category)||roads.has(id)&&causes.has(last.category))){
    last.body+="\n"+part;
    if(causes.has(id))last.category=id;
  }else if(id&&last?.category!==id&&!effects[last?.category??""]?.includes(id)&&!(last&&/because|due to|caus(?:ing|es)|as a result|जिससे|त्यामुळे/i.test(part))){
    items.push({body:prefix+part,category:id});prefix="";
  }else if(last)last.body+="\n"+part;
  else prefix+=part+" ";
 }
 return items.length>1?items:[];
}
