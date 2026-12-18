-- Apply after the enrollment migration. Keep the original state machine private.
do $$ begin
 if to_regprocedure('resolution_core(text,text,jsonb)') is null then
   alter function resolution_api(text,text,jsonb) rename to resolution_core;
 end if;
end $$;
revoke execute on function resolution_core(text,text,jsonb) from public,anon,authenticated;
alter table resolution_members add column if not exists valid_from timestamptz default now() not null,
 add column if not exists valid_until timestamptz, add column if not exists authorized_by uuid references resolution_members;
create table if not exists resolution_tasks(
 id uuid primary key default gen_random_uuid(), job uuid not null references resolution_orders,
 report text not null references resolution_cases, worker uuid not null references resolution_members,
 title text not null check(length(title) between 2 and 150), revision integer not null default 0,
 state text not null default 'READY' check(state in ('READY','ACTIVE','BLOCKED','SUBMITTED','RETURNED','APPROVED')),
 evidence text, reason text, reviewer uuid references resolution_members, minutes int check(minutes between 1 and 1440),
 created timestamptz not null default now(), updated timestamptz not null default now()
);
create index if not exists resolution_tasks_job on resolution_tasks(job,state);
create index if not exists resolution_tasks_worker on resolution_tasks(worker,state);
create index if not exists resolution_events_report on resolution_events(report,id);
create index if not exists resolution_cases_job on resolution_cases(job);
create table if not exists resolution_task_history(
 id bigint generated always as identity primary key, task uuid references resolution_tasks, revision int,
 actor uuid references resolution_members, state text, evidence text, reason text, worker uuid,
 created timestamptz default now(), unique(task,revision)
);
alter table resolution_tasks enable row level security;
alter table resolution_task_history enable row level security;
revoke all on resolution_tasks,resolution_task_history from public,anon,authenticated;
alter table resolution_events add column if not exists request_digest text;
alter table resolution_proof add column if not exists review_state text not null default 'PRIVATE',
 add column if not exists reviewed_by uuid references resolution_members;
create or replace function resolution_outcomes(scope_name text, filters jsonb)
returns jsonb language sql stable security invoker set search_path=public as $$
 with cohort as (
   select x.*,g.created_at,g.due_at,g.category_id,g.data_origin,
    (x.delivered_at is not null and x.deadline<=now()) as mature,
    (select min(e.created) from resolution_events e where e.report=x.report and e.action='VERIFY') first_verified
   from resolution_cases x join grievances g on g.grievance_id=x.report
   where x.district=scope_name and g.data_origin=filters->>'source'
    and (filters->>'department' is null or x.department=filters->>'department')
    and (filters->>'category' is null or g.category_id=filters->>'category')
    and g.created_at >= ((filters->>'from')::date::timestamp at time zone 'Asia/Kolkata')
    and g.created_at < (((filters->>'to')::date+1)::timestamp at time zone 'Asia/Kolkata')
 ), jobs as (
   select distinct o.* from resolution_orders o join resolution_events e on e.job=o.id
    join cohort c on c.report=e.report
 ), events as (
   select e.* from resolution_events e join cohort c on c.report=e.report
 ), result as (
 select count(*) reports,count(*) filter(where stage<>'CLOSED') open,
 count(*) filter(where stage='ASSIGNED') awaiting,
 count(*) filter(where accepted_at is not null) accepted,
 round(avg(extract(epoch from accepted_at-assigned_at)/3600),2) acceptance_hours,
 count(first_verified) verified,round(avg(extract(epoch from first_verified-created_at)/3600),2) resolution_hours,
 count(*) filter(where first_verified<=due_at) on_time,
 count(*) filter(where first_verified is not null and due_at is not null) sla_known,
 count(*) filter(where stage<>'CLOSED' and due_at<now() and verified_at is null) overdue,
 count(*) filter(where mature) eligible,
 count(*) filter(where mature and outcome='CITIZEN_CONFIRMED' and stage='CLOSED') confirmed,
 count(*) filter(where outcome='CITIZEN_CONFIRMED' and stage='CLOSED') confirmations,
 count(*) filter(where outcome='ADMINISTRATIVE' and stage='CLOSED') administrative,
 count(*) filter(where stage='RESPONSE' and mature) nonresponse,
 count(*) filter(where stage='RESPONSE' and delivered_at is null) undelivered,
 count(*) filter(where cycle>1) repeat_cycles,
 count(*) filter(where escalated) escalated from cohort
 )
 select to_jsonb(result)||jsonb_build_object(
 'jobs',(select count(*) from jobs),
 'recurrences',(select count(*) from jobs where predecessor is not null and not disputed),
 'orders_started',(select count(distinct job) from events where action='START'),
 'shared',(select count(*) from events where action='ALLOCATE' and job is not null and exists(
    select 1 from events earlier where earlier.action='ALLOCATE' and earlier.job=events.job and earlier.id<events.id and earlier.report<>events.report)
    and id=(select min(id) from events a where a.report=events.report and a.job=events.job and a.action='ALLOCATE')),
 'disputes',(select count(distinct report) from events where action='DISPUTE'),
 'appeals',(select count(distinct report) from events where action='APPEAL'),
 'rework',(select count(*) from events where action in ('REWORK','SEND_BACK','TASK_RETURN')),
 'misrouted',(select count(*) from events where action='RETURN'),
 'suspect',(select count(*) from jobs where disputed),
 'due_checks',(select count(*) from jobs where site is not null and verified<=now()-interval '7 days'),
 'clean',(select count(*) from jobs j join resolution_checks h on h.job=j.id and h.hours=168 where h.due<=now() and h.outcome='CLEAN' and not j.disputed),
 'missing',(select count(*) from jobs j where site is not null and verified<=now()-interval '7 days' and not exists(
  select from resolution_checks h where h.job=j.id and h.hours=168 and h.outcome in ('CLEAN','DIRTY'))),
 'tasks',(select count(*) from resolution_tasks where job in (select id from jobs)),
 'staff_minutes',(select sum(minutes) from resolution_tasks where job in (select id from jobs)),
 'timed_tasks',(select count(minutes) from resolution_tasks where job in (select id from jobs)),
 'breakdown',coalesce((select jsonb_agg(to_jsonb(b) order by b.reports desc,b.department) from (
    select department,count(*) reports,count(*) filter(where stage='CLOSED') closed,
     count(*) filter(where stage='ASSIGNED') waiting,count(*) filter(where stage='DISPUTED') disputed
    from cohort group by department) b),'[]'::jsonb),
 'as_of',now()) from result
$$;
revoke execute on function resolution_outcomes(text,jsonb) from public,anon,authenticated;

create or replace function resolution_api(p_auth text,p_op text,p_input jsonb)
returns jsonb language plpgsql security definer set search_path=public as $$
declare
 m resolution_members; c resolution_cases; o resolution_orders; t resolution_tasks; h resolution_replays;
 rid text:=p_input->>'report'; act text:=p_input->>'action'; note text:=nullif(trim(p_input->>'note'),'');
 ident uuid:=(p_input->>'key')::uuid; fingerprint_value text:=md5(p_op||p_input::text);
 result jsonb; restricted boolean; worker_id uuid:=(p_input->>'worker')::uuid;
begin
 if p_op='login' then
   if not exists(select from resolution_members where id=(p_input->>'member')::uuid and active
    and valid_from<=now() and (valid_until is null or valid_until>now())) then raise no_data_found; end if;
 elsif p_op not in ('track','enroll','respond','demo_intake','logout') then
   select a.* into strict m from resolution_sessions s join resolution_members a on a.id=s.member
    where s.token=p_auth and s.expires>now() and a.active and a.valid_from<=now() and (a.valid_until is null or a.valid_until>now()) for share of a,s;
 end if;
 if p_op='export' then
   if m.role is distinct from 'admin' or note is null then raise insufficient_privilege; end if;
   select coalesce(jsonb_agg(to_jsonb(q) order by q.id),'[]'::jsonb) into result from (
     select e.id,e.created,e.action,e.stage,e.department from resolution_events e
     where e.district=m.district and e.created>=(p_input->>'from')::date::timestamp at time zone 'Asia/Kolkata'
       and e.created<((p_input->>'to')::date+1)::timestamp at time zone 'Asia/Kolkata'
   ) q;
   insert into resolution_events(district,actor,action,stage,reason,request_digest)
    values(m.district,m.id::text,'MASKED_EXPORT','ADMIN',note,fingerprint_value);
   return result;
 end if;
 if p_op='provision' then
   if m.role is distinct from 'admin' or note is null or act not in ('ISSUE','ROTATE')
     or (p_input->>'days')::integer not between 1 and 365 or length(p_input->>'credential')<>64 then raise insufficient_privilege; end if;
   if act='ISSUE' then
     if p_input->>'role' not in ('department','worker','officer') then raise insufficient_privilege; end if;
     perform pg_advisory_xact_lock(hashtext(lower(trim(p_input->>'person'))));
     if exists(select from resolution_members where lower(person)=lower(trim(p_input->>'person'))) then raise unique_violation; end if;
     insert into resolution_members(person,role,department,district,credential,authorized_by,valid_until)
       values(trim(p_input->>'person'),p_input->>'role',p_input->>'department',m.district,
         p_input->>'credential',m.id,now()+make_interval(days=>(p_input->>'days')::int)) returning id into worker_id;
   else
     update resolution_members set credential=p_input->>'credential',valid_until=now()+make_interval(days=>(p_input->>'days')::int),
       authorized_by=m.id where id=(p_input->>'member')::uuid and district=m.district and role<>'admin'
       and active and not clearance and person<>m.person returning id into strict worker_id;
     delete from resolution_sessions where member=worker_id;
   end if;
   insert into resolution_events(district,actor,action,stage,reason,request_digest)
     values(m.district,m.id::text,act,'ADMIN',worker_id::text||' '||note,fingerprint_value);
   return jsonb_build_object('member',worker_id);
 end if;
 if p_op='outcomes' then
   if m.role is distinct from 'admin' then raise insufficient_privilege; end if;
   if (p_input->>'from')::date>(p_input->>'to')::date then raise check_violation; end if;
   return resolution_outcomes(m.district,p_input);
 end if;
 if p_op='tasks' then
   if m.role not in ('worker','department','officer') then raise insufficient_privilege; end if;
   return (select coalesce(jsonb_agg(jsonb_build_object('id',u.id,'title',u.title,'report',u.report,
    'worker',a.person,'state',u.state,'reason',u.reason,'evidence',u.evidence,'revision',u.revision,
    'minutes',u.minutes,'protected',g.sensitive or g.identity_hiding) order by u.updated desc),'[]'::jsonb)
    from resolution_tasks u join resolution_cases x on x.report=u.report and x.job=u.job
     join grievances g on g.grievance_id=x.report join resolution_members a on a.id=u.worker
     where x.district=m.district and (m.clearance or not (g.sensitive or g.identity_hiding))
      and (m.role='officer' or (x.department=m.department and (m.role='department' or
       (u.worker=m.id and u.state<>'APPROVED' and x.stage in ('ALLOCATED','STARTED','BLOCKED','RETURNED','QUALITY')))))
      and (p_input->>'report' is null or u.report=p_input->>'report'));
 end if;
 if p_op='task' then
   if m.role not in ('worker','department') or ident is null then raise insufficient_privilege; end if;
   select * into strict c from resolution_cases where report=rid and district=m.district and department=m.department for update;
   select * into strict o from resolution_orders where id=c.job for update;
   select sensitive or identity_hiding into strict restricted from grievances where grievance_id=rid;
   if restricted and not m.clearance then raise insufficient_privilege; end if;
   select * into h from resolution_replays where actor=m.id::text and request_id=ident;
   if found then
     if h.fingerprint<>fingerprint_value then raise unique_violation; end if;
     return h.result;
   end if;
   if c.stage not in ('ALLOCATED','STARTED','BLOCKED','RETURNED','QUALITY') or o.disputed then raise check_violation; end if;
   if act in ('ADD','REASSIGN') then
     if m.role<>'department' or not exists(select from resolution_members where id=worker_id and district=m.district
      and department=m.department and role='worker' and person<>m.person and active and valid_from<=now()
      and (valid_until is null or valid_until>now()) and (clearance or not restricted) for share) then raise insufficient_privilege; end if;
   end if;
   if act='ADD' then
     if c.revision is distinct from (p_input->>'revision')::int then raise unique_violation; end if;
     insert into resolution_tasks(job,report,worker,title) values(o.id,rid,worker_id,trim(p_input->>'title')) returning * into t;
   else
     select * into strict t from resolution_tasks where id=(p_input->>'task')::uuid and job=o.id and report=rid for update;
     if m.role='worker' and t.worker<>m.id then raise insufficient_privilege; end if;
     if t.revision is distinct from (p_input->>'revision')::int then raise unique_violation; end if;
     if m.role='worker' then
       if act='START' and t.state in ('READY','RETURNED','BLOCKED') then t.state:='ACTIVE';
       elsif act='BLOCK' and t.state in ('READY','ACTIVE') and note is not null then t.state:='BLOCKED'; t.reason:=note;
       elsif act='SUBMIT' and t.state='ACTIVE' and note is not null then
         t.state:='SUBMITTED';t.evidence:=note;t.minutes:=(p_input->>'minutes')::int;t.reason:=null;
       else raise check_violation; end if;
     elsif act='REASSIGN' and t.state in ('READY','BLOCKED','ACTIVE','RETURNED') and note is not null then
       t.state:='READY'; t.worker:=worker_id;t.reason:=note;t.evidence:=null;t.minutes:=null;
     elsif act in ('APPROVE','RETURN') and t.state='SUBMITTED' and not exists(select from resolution_members where id=t.worker and person=m.person) then
       if act='RETURN' and note is null then raise check_violation; end if;
       t.state:=case when act='APPROVE' then 'APPROVED' else 'RETURNED' end;t.reason:=note;t.reviewer:=m.id;
     else raise check_violation; end if;
     update resolution_tasks set state=t.state,worker=t.worker,revision=revision+1,evidence=t.evidence,
       minutes=t.minutes,reason=t.reason,reviewer=t.reviewer,updated=now() where id=t.id returning * into t;
   end if;
   insert into resolution_task_history(task,revision,actor,state,evidence,reason,worker)
    values(t.id,t.revision,m.id,t.state,t.evidence,t.reason,t.worker);
   update resolution_cases set revision=revision+1 where job=o.id;
   insert into resolution_events(district,report,job,actor,action,stage,revision,department,request_digest)
    values(c.district,rid,c.job,m.id::text,'TASK_'||act,c.stage,c.revision+1,c.department,fingerprint_value);
   result:=jsonb_build_object('id',t.id,'state',t.state,'revision',t.revision);
   insert into resolution_replays values(m.id::text,ident,fingerprint_value,result);
   return result;
 end if;
 if p_op='command' and act in ('QUALITY_OK','VERIFY') then
   select * into strict c from resolution_cases where report=rid and district=m.district for update;
   select * into strict o from resolution_orders where id=c.job for update;
   if exists(select from resolution_tasks u join resolution_members a on u.worker=a.id
     left join resolution_members b on u.reviewer=b.id where u.job=c.job and
      (u.state<>'APPROVED' or (act='VERIFY' and m.person in (a.person,b.person)))) then raise check_violation; end if;
 end if;
 if p_op='switch' or (p_op='command' and act='ALLOCATE') then
   if not exists(select from resolution_members where id=coalesce(worker_id,(p_input->>'member')::uuid)
    and active and valid_from<=now() and (valid_until is null or valid_until>now())) then raise no_data_found; end if;
 end if;
 result:=resolution_core(p_auth,p_op,p_input);
 if p_op='admin' and act in ('ENABLE','REVOKE') then
   update resolution_members set authorized_by=m.id where id=(p_input->>'member')::uuid;
 end if;
 if p_op='command' and act in ('QUALITY_OK','SEND_BACK') then
   update resolution_proof set review_state=case when act='QUALITY_OK' then 'REVIEWED' else 'RETURNED' end,
    reviewed_by=m.id where job=(select job from resolution_cases where report=rid) and review_state='PRIVATE';
 end if;
 return result;
end $$;
revoke execute on function resolution_api(text,text,jsonb) from public,anon,authenticated;
do $$ begin
 if exists(select from pg_roles where rolname='service_role') then
   revoke execute on function resolution_core(text,text,jsonb) from service_role;
   grant execute on function resolution_api(text,text,jsonb) to service_role;
 end if;
end $$;
