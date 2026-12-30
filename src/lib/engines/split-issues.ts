/** Finds separate problems in one message, each of which becomes its own report. */
import {suggestCategory} from "./suggest-category";

// What a burst or leaking pipe does is the same failure, not a second report.
const effects:Record<string,string[]>={C003:["C004","C027"]};

export function splitIssues(text:string):{body:string;category:string}[]{
 const parts=text.split(/(?:\s+(?:and also|also|and|आणि|और|तसेच|plus)\s+|[।.!?;]\s*|\n+)/iu).map(x=>x.trim()).filter(Boolean);
 const items:{body:string;category:string}[]=[];
 let prefix="";
 for(const part of parts){
  const id=/^(Location|Since|Impact|स्थान|ठिकाण|शुरुआत|सुरुवात|प्रभाव|परिणाम):/.test(part)?undefined:suggestCategory(part);
  const last=items.at(-1);
  if(id&&last?.category!==id&&!effects[last?.category??""]?.includes(id)&&!(last&&/because|due to|caus(?:ing|es)|as a result|जिससे|त्यामुळे/i.test(part))){
    items.push({body:prefix+part,category:id});prefix="";
  }else if(last)last.body+="\n"+part;
  else prefix+=part+" ";
 }
 return items.length>1?items:[];
}
