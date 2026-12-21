import {Droplet, Trash2, Zap, Route, FileText} from "lucide-react";
import type {Copy} from "./paper";
import type {Role} from "./cases";

// Presentation only. Keep IDs, permissions and option values stable across locales.
const terms:Record<string,[string,string]>={
 "Asha Patil":["आशा पाटिल","आशा पाटील"],
 "Meera Deshmukh":["मीरा देशमुख","मीरा देशमुख"],
 "Arjun Patil":["अर्जुन पाटिल","अर्जुन पाटील"],
 "Kavita Deshmukh":["कविता देशमुख","कविता देशमुख"],
 "Ravi Jadhav":["रवि जाधव","रवी जाधव"],
 "Suresh More":["सुरेश मोरे","सुरेश मोरे"],
 "Ganesh Wadi":["गणेश वाड़ी","गणेश वाडी"],
 "School Road":["स्कूल रोड","शाळेचा रस्ता"],
 "East market gate":["बाज़ार का पूर्वी द्वार","बाजाराचे पूर्वेकडील प्रवेशद्वार"],
 Shivajinagar:["शिवाजीनगर","शिवाजीनगर"], Taroda:["तरोड़ा","तरोडा"],
 CIDCO:["सिडको","सिडको"], Nanded:["नांदेड़","नांदेड"],
 "Valve · 25 mm":["वाल्व · २५ मिमी","झडप · २५ मिमी"]
};
export function sampleLabel(t:Copy,value:string){
 const pair=Object.hasOwn(terms,value)?terms[value]:undefined;
 return pair?t(value,...pair):value;
}
export function sampleLocation(t:Copy,id:string,value:string){
 return /^NV-\d{3}$/.test(id)?value.split(" · ").map(v=>sampleLabel(t,v)).join(" · "):value;
}
export function Portrait({role}:{role:Role}){
 return <span aria-hidden className={"js-scene js-portrait js-face-"+role}/>;
}
export function ServiceMark({service}:{service:string}){
 const Icon=service==="Water supply"?Droplet:service==="Roads"?Route:service==="Sanitation"?Trash2:service==="Electricity"?Zap:FileText;
 return <Icon aria-hidden size={22} className="js-service" data-unit={service}/>;
}
