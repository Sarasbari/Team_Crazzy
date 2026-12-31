import {GoogleGenAI} from "@google/genai";
import {createHash} from "node:crypto";
import {mkdir,readFile,writeFile} from "node:fs/promises";
import type {PGlite} from "@electric-sql/pglite";
import {AI_MODELS} from "../../Backend/lib/constants/enums";

export async function loadHistoryVectors(db:PGlite){
  const {rows}=await db.query<{id:string;body:string}>(`
    select grievance_id id,case when sensitive or identity_hiding then concat_ws(' | ',category,subcategory)
      else complaint_text end body
    from grievances where data_origin='SYNTHETIC_DEMO' order by grievance_id`);
  if(rows.length!==800)throw Error("Expected the untouched 800-row synthetic seed");
  const dir=".next/paper-vectors";
  await mkdir(dir,{recursive:true});
  const model=AI_MODELS.EMBEDDING;
  const texts=[...new Set(rows.map(x=>x.body))];
  const vectors=new Map<string,number[]>();
  for(let i=0;i<texts.length;i+=40){
    const batch=texts.slice(i,i+40);
    const hash=createHash("sha256").update(JSON.stringify([model,768,batch])).digest("hex");
    const path=dir+"/"+hash+".json";
    let values:number[][]=[];
    try{values=JSON.parse(await readFile(path,"utf8"))}catch{}
    const valid=()=>values.length===batch.length&&values.every(v=>v?.length===768&&v.every(Number.isFinite)&&v.some(x=>x!==0));
    if(!valid()){
      const apiKey=process.env.GEMINI_API_KEY;
      if(!apiKey||process.env.PAPER_PROVIDERS!=="1")throw Error("Missing opt-in or provider credentials for uncached history");
      const ai=new GoogleGenAI({apiKey});
      for(let attempt=0;attempt<3;attempt++){
        try{
          const result=await ai.models.embedContent({model,contents:batch,config:{outputDimensionality:768,abortSignal:AbortSignal.timeout(60000)}});
          values=result.embeddings?.map(e=>e.values??[])??[];
          if(!valid())throw Error("Malformed embedding batch");
          break;
        }catch(e){
          const status=(e as {status?:number}).status;
          console.warn("Embedding batch",i,"failed",status??"invalid response");
          if(attempt===2||status===403)throw Error("Embedding failed");
          await new Promise(r=>setTimeout(r,status===429?35000:2000));
        }
      }
      await writeFile(path,JSON.stringify(values));
    }
    batch.forEach((s,j)=>vectors.set(s,values[j]!));
  }
  for(let i=0;i<rows.length;i+=40){
    const chunk=rows.slice(i,i+40).map(x=>({id:x.id,v:JSON.stringify(vectors.get(x.body))}));
    await db.query(`update grievances g set embedding=b.v::vector, embedding_model=$2
      from jsonb_to_recordset($1) b(id text,v text) where g.grievance_id=b.id and g.data_origin='SYNTHETIC_DEMO'`,[JSON.stringify(chunk),model]);
  }
  console.log("Indexed",rows.length,"synthetic reports using",texts.length,"distinct inputs");
}
