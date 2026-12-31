import { readFileSync } from "node:fs";
import { randomBytes, randomUUID } from "node:crypto";
import { parse } from "csv-parse/sync";
import { resolutionFixture } from "../tests/integration/resolution-fixture";
import { digest } from "../../Backend/lib/auth/receipt";

export const key = () => randomBytes(32).toString("hex");

export async function seededCity(historyLimit=0) {
  const fixture = await resolutionFixture();
  const { db, members, codes, rpc } = fixture;
  await db.exec(readFileSync("Other_Files/scripts/paper-intake.sql","utf8"));
  const rows: Record<string, string>[] = parse(
    readFileSync("Database/data/mock_grievance_history.csv"),
    { columns: true, bom: true, skip_empty_lines: true },
  );
  const receipts = new Map<string, string>();
  const counts = new Map<string, number>();
  const history = rows.map((row) => {
    const secret = key(),
      status = row.status!;
    if (
      row.sensitive === "False" &&
      row.identity_hiding === "False" &&
      (counts.get(status) ?? 0) < 3
    ) {
      counts.set(status, (counts.get(status) ?? 0) + 1);
      receipts.set(row.grievance_id!, secret);
    }
    return {
      ...row,
      resolution_date: row.resolution_date || null,
      receipt_hash: digest(secret),
    };
  });
  await db.query(
    `insert into grievances(grievance_id,complaint_text,category_id,category,subcategory,department_id,
    broad_location_taluka,broad_location_locality,normalized_taluka,normalized_locality,submission_date,
    resolution_date,status,resolution_text,citizen_feedback,priority,sla_days,sensitive,identity_hiding,
    resolution_actor,ai_auto_closed,data_origin,receipt_hash,created_at,due_at,workflow_stage)
    select grievance_id,complaint_text,category_id,category,subcategory,department_id,
    broad_location_taluka,broad_location_locality,broad_location_taluka,broad_location_locality,submission_date,
    resolution_date,status,resolution_text,citizen_feedback,priority,sla_days,sensitive,identity_hiding,
    resolution_actor,ai_auto_closed,'SYNTHETIC_DEMO',receipt_hash,submission_date,submission_date+sla_days,
    case when status='Submitted' then 'REVIEW_PENDING' else 'HUMAN_ASSIGNED' end
    from jsonb_populate_recordset(null::grievances,$1)`,
    [JSON.stringify(history)],
  );
  if(historyLimit){
    const {indexPaperHistory}=await import("./paper-history");
    await indexPaperHistory(db,historyLimit);
  }
  await db.exec(`
    create temp table assignments as
      select grievance_id,department_id,gen_random_uuid() job,created_at,
        case row_number() over(partition by department_id order by grievance_id)%4
          when 1 then 'ALLOCATED' when 2 then 'STARTED' when 3 then 'ASSIGNED' else 'ACKNOWLEDGED' end stage
      from grievances where status='In Progress';
    insert into resolution_orders(id,department,district,worker,stage,created)
      select job,department_id,'Nanded',m.id,stage,a.created_at from assignments a
      join resolution_members m on m.person='Crew '||department_id where stage in ('ALLOCATED','STARTED');
    insert into resolution_cases(report,district,stage,department,job,observed,assigned_at,accepted_at,
      verified_at,closed_at,public_note,response_hours,policy_version)
      select g.grievance_id,'Nanded',coalesce(a.stage,case status when 'Submitted' then 'ROUTING'
        when 'Resolved' then 'RESPONSE' else 'CLOSED' end),
        case when status<>'Submitted' then g.department_id end,o.id,g.created_at,
        case when status<>'Submitted' then g.created_at end,
        case when a.stage<>'ASSIGNED' then g.created_at end,
        resolution_date,case when status='Closed' then resolution_date end,
        case when not (sensitive or identity_hiding) then resolution_text end,72,1
      from grievances g left join assignments a using(grievance_id) left join resolution_orders o on o.id=a.job;
    insert into resolution_events(district,report,actor,action,stage,created,department,job)
      select district,report,'CSV training','ENROLL','ROUTING',observed,null,null::uuid from resolution_cases
      union all select district,report,'CSV training','IMPORT',stage,coalesce(closed_at,verified_at,observed),department,job
      from resolution_cases where stage<>'ROUTING';
    drop table assignments;
  `);
  // Demo only: the officer above the duty officer, for stopped hand-offs.
  const senior = "22222222-2222-4222-8222-222222222222";
  codes[senior] = key();
  await db.query(
    "insert into resolution_members(id,person,role,district,credential,clearance,level) values($1,'Sunita','officer','Nanded',$2,true,'senior')",
    [senior, digest(codes[senior])],
  );
  members.push({ id: senior, person: "Sunita", role: "officer", department: null });
  // Demo only: the first level of escalation.
  const supervisor = "33333333-3333-4333-8333-333333333333";
  codes[supervisor] = key();
  await db.query(
    "insert into resolution_members(id,person,role,district,credential,clearance,level) values($1,'Vikram','officer','Nanded',$2,true,'supervisor')",
    [supervisor, digest(codes[supervisor])],
  );
  members.push({ id: supervisor, person: "Vikram", role: "officer", department: null });
  const actor = "11111111-1111-4111-8111-111111111111";
  await db.query(
    "insert into citizen_profiles(owner_id,display_name,taluka,locality) values($1,'Aarav','Nanded','CIDCO')",
    [actor],
  );
  await db.query("update citizen_profiles set surname='Patil',phone='9000000000',address='Demo House, CIDCO' where owner_id=$1",[actor]);
  await db.query(
    "insert into citizen_cases(grievance_id,citizen_id) select unnest($1::text[]),$2",
    [[...receipts.keys()], actor],
  );
  await db.exec(`insert into discovery_places values ('CIDCO',19.12,77.30),('Taroda',19.16,77.29);
    insert into discovery_threshold(minimum) values(3);
    insert into village_items(id,author,taluka,locality,kind,office,content,starts,ends,state)
    select gen_random_uuid(),gen_random_uuid(),'Nanded','CIDCO','notice','Nanded training office',
      jsonb_build_object('lang','en','title','Water supply reports in the district',
        'body',count(*)::text || ' sample reports concern water supply. To report a leak, describe where the pipe is leaking.',
        'translations',jsonb_build_object(
          'hi','पानी की आपूर्ति से जुड़ी ' || count(*)::text || ' नमूना शिकायतें हैं। रिसाव बताने के लिए लिखें कि पाइप कहाँ से लीक हो रहा है।',
          'mr','पाणीपुरवठ्याशी संबंधित ' || count(*)::text || ' नमुना तक्रारी आहेत. गळती कळवण्यासाठी पाईप कुठे गळत आहे ते सांगा.')),
      now()-interval '1 hour',now()+interval '7 days','published'
      from grievances where department_id='D002' and not sensitive and not identity_hiding;
    insert into village_items(id,author,taluka,locality,kind,office,content,starts,ends,state)
    select gen_random_uuid(),gen_random_uuid(),'Nanded','CIDCO','notice','Nanded training office',
      jsonb_build_object('lang','en','title',title,'body',body,'translations',jsonb_build_object('hi',hi,'mr',mr)),
      now()-age,now()+interval '7 days','published' from (values
        ('How to follow a repair in your neighbourhood','Open My Cases and choose your receipt. Review the progress timeline and any approved repair photos. If the issue remains, use the dispute option on the receipt.',
          'मेरी शिकायतें खोलें और अपनी रसीद चुनें। प्रगति और मंज़ूर की गई मरम्मत की तस्वीरें देखें। समस्या बनी रहे तो रसीद पर आपत्ति का विकल्प चुनें।',
          'माझ्या तक्रारी उघडा आणि तुमची पावती निवडा. प्रगती आणि मंजूर केलेले दुरुस्तीचे फोटो पहा. समस्या कायम असल्यास पावतीवरील हरकतीचा पर्याय वापरा.',
          interval '10 minutes'),
        ('Keep your private receipt code safe','Use your private code to track a protected report. Keep it separate from public comments and photographs.',
          'सुरक्षित शिकायत देखने के लिए अपना निजी कोड इस्तेमाल करें। इसे सार्वजनिक टिप्पणियों और तस्वीरों से अलग रखें।',
          'संरक्षित तक्रार पाहण्यासाठी तुमचा खाजगी कोड वापरा. तो सार्वजनिक प्रतिक्रिया आणि फोटोंपासून वेगळा ठेवा.',
          interval '2 hours'),
        ('Add a useful location to your report','Include a landmark and written address. Check the map pin before sending.',
          'पास की कोई पहचान वाली जगह और लिखा हुआ पता जोड़ें। भेजने से पहले नक्शे का पिन जाँचें।',
          'जवळची ओळखीची खूण आणि लिहिलेला पत्ता द्या. पाठवण्यापूर्वी नकाशावरील पिन तपासा.',
          interval '3 hours')
      ) as notices(title,body,hi,mr,age);`);
  // Snapshots contain aggregate counts only. Never send individual records to the feed.
  const edition = (
    await db.query<{
      id: string;
      total: number;
      closed: number;
      resolved: number;
      active: number;
      submitted: number;
      first: string;
      last: string;
    }>(`
    select department_id as id, count(*)::int as total,
      count(*) filter(where status='Closed')::int as closed,
      count(*) filter(where status='Resolved')::int as resolved,
      count(*) filter(where status='In Progress')::int as active,
      count(*) filter(where status='Submitted')::int as submitted,
      min(submission_date)::text as first, max(submission_date)::text as last
    from grievances g join category_master c using(category_id)
    join departments d using(department_id)
    where c.responsible_department_id=g.department_id
      and g.data_origin='SYNTHETIC_DEMO' and not g.sensitive and not g.identity_hiding
      and not c.sensitive and not c.identity_hiding
    group by department_id having count(*)>=5 order by department_id`)
  ).rows;
  const reviewer = "22222222-2222-4222-8222-222222222222";
  const publisher = "33333333-3333-4333-8333-333333333333";
  await db.query(
    "insert into residence_reviewers values($1,'Nanded',now()+interval '1 day')",
    [reviewer],
  );
  await db.query(
    "insert into issue_reviewers values($1,'D002','Nanded',now()+interval '1 day')",
    [reviewer],
  );
  await db.query(
    "insert into village_grants values($1,'Nanded','CIDCO','moderate','Training review office',now()+interval '1 day'),($2,'Nanded','CIDCO','publish','Training district office',now()+interval '1 day')",
    [reviewer, publisher],
  );
  await db.query(
    "insert into collective_staff values($1,'CIDCO','D002','officer',now()+interval '1 day')",
    [reviewer],
  );
  const sessions = new Map<string, string>();
  for (const name of ["Mira", "Lead D002", "Crew D002", "Dev"]) {
    const member = members.find((m) => m.person === name)!;
    const token = key();
    await rpc(digest(codes[member.id]!), "login", {
      member: member.id,
      session: digest(token),
    });
    sessions.set(member.role, token);
    const desk = await rpc(digest(token), "list", {
      filter: "all",
      offset: 0,
      limit: 10,
      search: "",
    });
    if (!desk.total || (member.role === "admin" && desk.total !== 800))
      throw Error("Invalid seed " + member.role);
    console.log(member.role, desk.total);
  }
  if (receipts.size !== 12) throw Error("Invalid citizen seed");
  console.log("citizen", receipts.size);
  // Demo only: every department has a head and a field worker, including ones a later
  // policy version adds. Created after the history so seeded assignments do not change.
  let staffing: Promise<void> = Promise.resolve();
  // One run at a time, so parallel requests cannot add the same person twice.
  const ensureStaff = () => (staffing = staffing.catch(() => {}).then(addMissingStaff));
  async function addMissingStaff() {
    const missing = await db.query<{ department_id: string }>(
      `select d.department_id from departments d cross join (values('department'),('worker')) r(role)
       where not exists(select from resolution_members m where m.department=d.department_id and m.role=r.role)
       group by d.department_id order by d.department_id`,
    );
    for (const { department_id } of missing.rows) {
      for (const [role, person] of [["department", `Lead ${department_id}`], ["worker", `Crew ${department_id}`]] as const) {
        if (members.some((m) => m.role === role && m.department === department_id)) continue;
        const id = randomUUID();
        codes[id] = key();
        await db.query(
          "insert into resolution_members(id,person,role,department,district,credential) values($1,$2,$3,$4,'Nanded',$5)",
          [id, person, role, department_id, digest(codes[id])],
        );
        members.push({ id, person, role, department: department_id });
      }
    }
  }
  await ensureStaff();
  // Training personas are limited to the demo members of the listening role.
  const logins = new Map<string, Promise<string>>();
  async function sessionFor(role: string, person: string) {
    const member = members.find((m) => m.role === role && m.person === person);
    if (!member) throw Error("Unknown training member");
    const known = logins.get(member.id);
    if (known) return known;
    const token = key();
    const login = rpc(digest(codes[member.id]!), "login", {
      member: member.id,
      session: digest(token),
    }).then(() => token);
    logins.set(member.id, login);
    try {
      return await login;
    } catch (error) {
      logins.delete(member.id);
      throw error;
    }
  }
  return {
    ...fixture,
    edition,
    sessions,
    receipts,
    actor,
    reviewer,
    publisher,
    sessionFor,
    ensureStaff,
  };
}
