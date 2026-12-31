// The isolated judge clock needs LIVE classification for monitor_deadlines.
// Never expose other LIVE records through a demo dashboard.
export const clockReport="GRV-90001";

type Item={id:string};
type Source="LIVE"|"SYNTHETIC_DEMO";
type Result={items:Item[];limited:boolean};

export async function staffDashboard(local:boolean,judge:boolean,load:(source:Source)=>Promise<Result>){
  const board=await load(local?"SYNTHETIC_DEMO":"LIVE");
  if(!local||!judge||board.items.some(row=>row.id===clockReport))return board;
  const rehearsal=await load("LIVE");
  const clock=rehearsal.items.find(row=>row.id===clockReport);
  if(!clock)return board;
  return {...board,items:[...board.items,clock],limited:board.limited||rehearsal.limited};
}

// The Collector may also see the sample history beside live work. Each row says
// which it is, so the screen can show live work alone.
export async function withHistory(board:Result,load:(source:Source)=>Promise<Result>):Promise<Result>{
  const past=await load("SYNTHETIC_DEMO");
  return {...board,limited:board.limited||past.limited,items:[
    ...board.items.map(item=>({...item,live:true})),
    ...past.items.map(item=>({...item,live:false})),
  ]};
}

type Counts=Record<string,number|null>;
type Breakdown={department:string|null;reports:number;closed:number;waiting:number;disputed:number};
type Outcomes={reports:number;as_of:string;breakdown:Breakdown[]};

// SQL aggregates are additive for a single independent rehearsal with no shared
// orders. Durations are averages, so they need their respective denominators.
export async function judgeOutcomes<T extends Outcomes>(base:T, live:Item[], load:()=>Promise<T>):Promise<T>{
  // An aggregate cannot be redacted by report ID after it has been computed.
  if(live.length!==1||live[0]?.id!==clockReport)return base;
  const clock=await load();
  if(clock.reports!==1)return base; // date, category or department filter
  const left:Counts={},right:Counts={};
  for(const [source,target] of [[base,left],[clock,right]] as const){
    for(const [key,n] of Object.entries(source))if(typeof n==="number"||n===null)target[key]=n;
  }
  const sums:Counts={};
  for(const key of Object.keys(left)){
    sums[key]=left[key]==null&&right[key]==null?null:(left[key]??0)+(right[key]??0);
  }
  for(const [avg,count] of [["acceptance_hours","accepted"],["resolution_hours","verified"]] as const){
    const a=left[avg]==null?0:left[count]??0;
    const b=right[avg]==null?0:right[count]??0;
    sums[avg]=a+b?Number((((left[avg]??0)*a+(right[avg]??0)*b)/(a+b)).toFixed(2)):null;
  }
  const breakdown=base.breakdown.map(row=>({...row}));
  for(const row of clock.breakdown){
    const group=breakdown.find(x=>x.department===row.department);
    if(!group)breakdown.push(row);
    else for(const key of ["reports","closed","waiting","disputed"] as const)group[key]+=row[key];
  }
  return {...base,...sums,breakdown:breakdown.sort((a,b)=>b.reports-a.reports)};
}
