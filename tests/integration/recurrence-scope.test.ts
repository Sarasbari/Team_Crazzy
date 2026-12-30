import test from "node:test";
import assert from "node:assert/strict";
import {resolutionFixture} from "./resolution-fixture";
test("recurrences respect locality, source and confirmed incident boundaries",async t=>{
 const {db}=await resolutionFixture(); t.after(()=>db.close());
 await db.exec(`insert into grievances(grievance_id,complaint_text,category_id,normalized_taluka,normalized_locality,submission_date,resolution_date,sensitive,identity_hiding,data_origin)
 select 'GRV-'||(10000+i),'Test water supply','C004','Kinwat',case when i=3 then 'B' else 'A' end,current_date-5,current_date-1,false,false,
 case when i=4 then 'SYNTHETIC_DEMO' else 'LIVE' end from generate_series(0,4) i;
 insert into incident_groups(incident_id) values ('INC-00001');
 insert into incident_members(incident_id,grievance_id,score_total,link_status)
 values ('INC-00001','GRV-10001',1,'CONFIRMED'),('INC-00001','GRV-10002',1,'CONFIRMED');`);
 const result=await db.query<{n:number}>("select count_recurrences('GRV-10000','C004',current_date,'Kinwat','A',false) n");
 assert.equal(result.rows[0]?.n,1);
 // The same reports with no repair recorded are one open problem, not a repeat.
 await db.exec("update grievances set resolution_date=null");
 const open=await db.query<{n:number}>("select count_recurrences('GRV-10000','C004',current_date,'Kinwat','A',false) n");
 assert.equal(open.rows[0]?.n,0);
});
