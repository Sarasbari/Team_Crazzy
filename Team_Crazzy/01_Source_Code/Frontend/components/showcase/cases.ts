import type {Scene,Copy} from "./paper";
export type Role=Exclude<Scene,"village">;
export type Stage=keyof typeof flow;
export const flow={
  routing:["officer","assigned",0,"Reported","दर्ज","नोंदली","Route to department","विभाग को भेजें","विभागाकडे पाठवा"],
  assigned:["department","accepted",1,"Routed","विभाग को भेजा","विभागाकडे पाठवली","Accept case","स्वीकार करें","स्वीकारा"],
  accepted:["department","allocated",1,"Accepted","स्वीकृत","स्वीकृत","Assign worker","कर्मचारी चुनें","कर्मचारी नेमा"],
  allocated:["worker","started",2,"Assigned","नियुक्त","नेमणूक","Start work","काम शुरू करें","काम सुरू करा"],
  started:["worker","quality",3,"In progress","काम जारी","काम सुरू","Submit repair","काम भेजें","दुरुस्ती सादर करा"],
  blocked:["department","allocated",3,"Blocked","बाधित","अडथळा","Reassign","फिर नियुक्त करें","पुन्हा नेमा"],
  quality:["department","verify",4,"Quality review","गुणवत्ता जाँच","गुणवत्ता तपासणी","Send to officer","अधिकारी को भेजें","अधिकाऱ्याकडे पाठवा"],
  verify:["officer","response",4,"For review","समीक्षा","पुनरावलोकन","Approve repair","मंजूर करें","मंजूर करा"],
  response:["citizen","closed",4,"Repaired","मरम्मत हुई","दुरुस्ती झाली","Confirm resolution","पुष्टि करें","पुष्टी करा"],
  closed:["citizen","routing",5,"Closed","बंद","बंद","Reopen case","फिर खोलें","पुन्हा उघडा"],
  info:["citizen","routing",0,"Details needed","जानकारी चाहिए","माहिती हवी","Reply","उत्तर दें","उत्तर द्या"],
  disputed:["officer","allocated",3,"Disputed","विवादित","आक्षेप","Request rework","दोबारा काम","पुन्हा काम"],
} as const;
export const workers=["Ravi Jadhav","Suresh More","Ganesh Wadi"];
export const roles:Role[]=["citizen","officer","department","worker","admin"];
export const names={citizen:"Asha Patil",officer:"Meera Deshmukh",department:"Arjun Patil",worker:workers[0]!,admin:"Kavita Deshmukh"};
export type Ticket={id:string;title:string;location:string;service:string;worker?:string;escalated?:boolean;priority?:string;due?:string;
 history:{stage:Stage;role:Role;note:string;person:string}[]};
export const stageOf=(ticket:Ticket)=>ticket.history[ticket.history.length-1]!.stage;
export function stageName(s:Stage,t:Copy){const f=flow[s];return t(f[3],f[4],f[5])}
export function advance(ticket:Ticket,role:Role,note:string,back=false,worker?:string,service?:string):Ticket{
  const s=stageOf(ticket),[actor,next]=flow[s];
  const alternatives:Partial<Record<Stage,Stage>>={routing:"info",assigned:"routing",started:"blocked",quality:"allocated",verify:"allocated",response:"disputed"};
  const stage=back?alternatives[s]:next;
  if(role!==actor||!stage||back&&!note.trim())return ticket;
  const assignee=s==="accepted"||s==="blocked"?worker:ticket.worker;
  if(stage==="allocated"&&(!assignee||!workers.includes(assignee)))return ticket;
  const person=role==="worker"?ticket.worker!:names[role];
  return {...ticket,worker:stage==="routing"?undefined:assignee,service:s==="routing"&&service?service:ticket.service,
    history:[...ticket.history,{stage,role,note,person}]};
}
export function report(n:number,title:string,location:string,service:string):Ticket{
  return {id:"NV-"+n,title,location,service,history:[{stage:"routing",role:"citizen",note:"",person:names.citizen}]};
}
export function examples(){
  const water=report(104,"Water leak","School Road · CIDCO","Water supply");
  let road=report(309,"Pothole on main road","East market gate","Roads");
  let pipe=report(115,"Burst pipe","Shivajinagar","Water supply");
  let lamp=report(207,"Street light","Ganesh Wadi","Electricity");
  for(const role of ["officer","department","department","worker","worker","department"] as Role[]){
    lamp=advance(lamp,role,"",false,workers[1]);
    if(stageOf(pipe)!=="allocated")pipe=advance(pipe,role,"",false,workers[0]);
    if(stageOf(road)==="routing")road=advance(road,role,"");
  }
  function sample(n:number,stage:Stage,service:string,worker:string){
    let r=report(n,"","CIDCO · Nanded",service);
    for(const who of ["officer","department","department","worker","worker","department","officer"] as Role[]){
      if(stageOf(r)===stage)break;
      r=advance(r,who,"",false,worker);
    }
    return r;
  }
  const blocked=advance(sample(116,"started","Water supply",workers[0]!),"worker","Valve · 25 mm",true);
  const returned=advance(sample(112,"quality","Water supply",workers[0]!),"department","NV-112",true);
  const dispute=advance(sample(208,"response","Roads",workers[1]!),"citizen","NV-208",true);
  return [water,pipe,road,lamp,blocked,returned,dispute,sample(101,"response","Water supply",workers[0]!),
    sample(102,"started","Water supply",workers[0]!),sample(103,"quality","Sanitation",workers[0]!),
    sample(105,"accepted","Roads",workers[1]!),sample(106,"closed","Sanitation",workers[0]!)];
}
