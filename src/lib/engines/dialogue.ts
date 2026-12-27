import {reportFields} from "./report-chat";
export type Exchange={speaker:"citizen"|"assistant";body:string;via:"text"|"voice"|"prompt";at:string};

// Keep verbatim excerpts only. Edits that remove a fact also remove its source turn.
export function relevantTurns(turns:Exchange[],text:string){
 if(reportFields(text).restricted)return [];
 const out:Exchange[]=[];
 for(const [i,turn] of turns.entries()){
  if(turn.speaker!=="citizen")continue;
  const parts=turn.body.split(/(?:\s+(?:and also|also|and|आणि|और|तसेच|plus)\s+|[।.!?;]\s*|\n+)/iu);
  const exact=text.split("\n").filter(s=>s.trim().length>=4&&turn.body.includes(s));
  const body=text.includes(turn.body)?turn.body:exact.length?exact.join(" … "):parts.map(s=>s.trim()).filter(s=>s.length>=5&&text.includes(s)).join(" … ");
  if(!body||reportFields(body).restricted)continue;
  const prompt=turns[i-1];
  if((i===1||turns.filter(t=>t.speaker==="citizen").every(t=>text.includes(t.body)))&&prompt?.speaker==="assistant"&&prompt.via==="prompt")out.push(prompt);
  out.push({...turn,body});
 }
 return out.slice(-60);
}
export function redactTurns(turns:Exchange[]){
 return turns.filter(x=>!reportFields(x.body).restricted).map(x=>({...x,body:x.body
  .replace(/\S+@\S+|https?:\/\/\S+|(?:[\d०-९][\s()+.-]*){8,}|[a-f0-9]{24,}/giu,"[private]")}));
}
