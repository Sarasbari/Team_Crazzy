/**
 * Made-up reports for the two demo patterns of recurring hotspots. Local demo only.
 * Dates are counted back from today so the patterns stay current.
 */
import type { seededCity } from "./seed-city";

type Database = Awaited<ReturnType<typeof seededCity>>["db"];

interface Example {
  id: string;
  category: "C001" | "C003";
  locality: string;
  text: string;
  filedDaysAgo: number;
  repairedDaysAgo: number;
}

const leak = "Water is leaking from the main pipe near the corner";
const pothole = "The road has caved in where water keeps collecting";

export const HOTSPOT_EXAMPLES: Example[] = [
  // Five people report one leak, repaired once: one incident.
  ...[70, 70, 69, 69, 68].map((filedDaysAgo, index): Example => ({
    id: "GRV-9000" + (index + 1),
    category: "C003",
    locality: "Shivaji Chowk",
    text: leak + " at Shivaji Chowk",
    filedDaysAgo,
    repairedDaysAgo: 65,
  })),
  // A leak, then road damage, then a leak again, each after the earlier repair.
  { id: "GRV-90011", category: "C003", locality: "Ganesh Nagar", text: leak + " at Ganesh Nagar", filedDaysAgo: 240, repairedDaysAgo: 235 },
  { id: "GRV-90012", category: "C001", locality: "Ganesh Nagar", text: pothole + " at Ganesh Nagar", filedDaysAgo: 150, repairedDaysAgo: 142 },
  { id: "GRV-90013", category: "C003", locality: "Ganesh Nagar", text: leak + " again at Ganesh Nagar", filedDaysAgo: 40, repairedDaysAgo: 36 },
];

export async function seedHotspotExamples(db: Database): Promise<void> {
  await db.query(
    `with example as (
       select * from jsonb_to_recordset($1::jsonb)
         as e(id text,category text,locality text,text text,"filedDaysAgo" int,"repairedDaysAgo" int)
     ), stored as (
       insert into grievances(grievance_id,complaint_text,category_id,category,subcategory,department_id,
         broad_location_taluka,broad_location_locality,normalized_taluka,normalized_locality,submission_date,
         resolution_date,status,priority,sla_days,sensitive,identity_hiding,resolution_actor,data_origin,
         created_at,due_at,workflow_stage)
       select e.id,e.text,e.category,c.category,c.subcategory,c.responsible_department_id,
         'Nanded',e.locality,'Nanded',e.locality,current_date-e."filedDaysAgo",
         current_date-e."repairedDaysAgo",'Closed',c.default_priority,c.sla_days,false,false,'HUMAN_OFFICER',
         'SYNTHETIC_DEMO',current_date-e."filedDaysAgo",current_date-e."filedDaysAgo"+c.sla_days,'HUMAN_ASSIGNED'
       from example e join category_master c on c.category_id=e.category
       returning grievance_id,department_id,created_at,resolution_date
     )
     insert into resolution_cases(report,district,stage,department,observed,assigned_at,verified_at,closed_at,
       response_hours,policy_version)
     select grievance_id,'Nanded','CLOSED',department_id,created_at,created_at,resolution_date,resolution_date,72,1
     from stored`,
    [JSON.stringify(HOTSPOT_EXAMPLES)],
  );
}
