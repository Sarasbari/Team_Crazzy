import {NANDED_TALUKAS,suggestPlace} from "../constants/nanded";
import {runPreLlmSafetyScreen} from "../ai/safety";
import {reportedImpact} from "./impact";

const talukas=new Set<string>([...NANDED_TALUKAS.map(s=>s.toLowerCase()),
 "नांदेड","नांदेड़","अर्धापूर","मुदखेड","भोकर","बिलोली","देगलूर","कंधार","लोहा","नायगाव","हदगाव","किनवट","माहूर","धर्माबाद","उमरी","हिमायतनगर","मुखेड"]);
export function reportFields(text:string,site="",category="",skipped:string[]=[]){
 const screening=runPreLlmSafetyScreen(text);
 const names=[...new Set(text.split(/[^\p{L}\p{M}]+/u).filter(w=>talukas.has(w.toLowerCase())))];
 const location=site||text.match(/^(?:Location|स्थान|ठिकाण):\s*(.+)$/m)?.[1]||suggestPlace(text)?.locality||(names.length===1?names[0]:undefined);
 const since=text.match(/^(?:Since|शुरुआत|सुरुवात):\s*(.+)$/m)?.[1]||
   text.match(/(?:\d+|[०-९]+|one|two|three|four|five|एक|दोन|दो|तीन|चार|पाच|पांच)\s*(?:days?|weeks?|months?|hours?|दिवस|दिन|तास|घंटे|महिने)|yesterday|today|आज|काल|कल/iu)?.[0];
 const impact=reportedImpact(text);
 const reach=impact||/^(?:Impact|प्रभाव|परिणाम):/m.test(text);
 const restricted=screening.pre_screen_sensitive||screening.prompt_injection_detected||
   ["C010","C017","C018","C026","C030"].includes(category);
 const evidence=restricted?"none":["C003","C008"].includes(category)?"flow":
   ["C001","C002","C006","C007","C009"].includes(category)?"photo":"none";
 const next=!text.trim()?"start":!location&&!skipped.includes("location")?"location":!since&&!skipped.includes("since")?"since":!reach&&!skipped.includes("impact")?"impact":"extra";
 return {location,since,impact,restricted,evidence,next} as const;
}
