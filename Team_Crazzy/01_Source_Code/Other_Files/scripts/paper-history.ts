import type {PGlite} from "@electric-sql/pglite";
import {embedText768} from "../../Backend/lib/ai/gemini";
import {AI_MODELS} from "../../Backend/lib/constants/enums";

// Only the disposable, seeded database is accepted. Explicit, bounded provider spending.
export async function indexPaperHistory(db:PGlite,limit:number){
  if(!Number.isInteger(limit)||limit<1||limit>800)throw Error("Choose a history limit from 1 to 800");
  if(limit===800){
    const {loadHistoryVectors}=await import("./full-history");
    return loadHistoryVectors(db);
  }
  const {rows}=await db.query<{id:string;body:string}>(`
    select grievance_id id, concat_ws(' | ',category,subcategory,normalized_locality,normalized_taluka,complaint_text) body
    from grievances where data_origin='SYNTHETIC_DEMO' and not(sensitive or identity_hiding)
    and embedding is null and status in ('Resolved','Closed') and resolution_text is not null
    order by row_number() over(partition by category_id order by grievance_id),
      (category_id='C004') desc, category_id, grievance_id limit $1`,[limit]);
  for(const r of rows){
    const vector=await embedText768(r.body);
    await db.query("update grievances set embedding=$1::vector, embedding_model=$2 where grievance_id=$3",
      [JSON.stringify(vector),AI_MODELS.EMBEDDING,r.id]);
  }
  console.log("Synthetic resolved precedents embedded:",rows.length);
}
