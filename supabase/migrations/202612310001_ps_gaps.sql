-- Auto-resolution with citizen confirmation, the AI_SYSTEM audit actor,
-- simulated email/WhatsApp notices and proactive alerts for new demo cases.

-- 1. Citizen email/WhatsApp. Contacts are opt-in, kept apart from the case and
-- never used for protected reports. No complaint text is ever sent.
create table if not exists citizen_contacts(
  report text primary key references grievances(grievance_id) on delete cascade,
  email text check(email is null or email ~ '^[^@[:space:]]+@[^@[:space:]]+[.][^@[:space:]]+$'),
  phone text check(phone is null or phone ~ '^91[6-9][0-9]{9}$'),
  consented timestamptz not null default now()
);
create table if not exists citizen_messages(
  id bigint generated always as identity primary key,
  report text not null references grievances(grievance_id) on delete cascade,
  channel text not null check(channel in ('EMAIL','WHATSAPP')),
  kind text not null,
  body text not null,
  status text not null default 'PENDING'
    check(status in ('PENDING','SENDING','SENT','SIMULATED_SENT','FAILED','WITHHELD')),
  attempts int not null default 0,
  error text,
  source text not null,
  created timestamptz not null default now(),
  updated timestamptz not null default now(),
  unique(report,channel,source)
);
alter table citizen_contacts enable row level security;
alter table citizen_messages enable row level security;
revoke all on citizen_contacts,citizen_messages from public,anon,authenticated;

create or replace function notify_citizen(rid text,what text,origin_key text)
returns void language plpgsql set search_path=public as $$
declare lang text;
begin
  select language into lang from grievances where grievance_id=rid;
  insert into citizen_messages(report,channel,kind,body,source)
  select rid,c,what,
    case when what='RECEIVED' then
      case when lang like 'mr%' then 'तुमची तक्रार '||rid||' नोंदवली आहे. तपशील पावती कोडने पाहा.'
           when lang like 'hi%' then 'आपकी शिकायत '||rid||' दर्ज हो गई है। विवरण रसीद कोड से देखें।'
           else 'Your grievance '||rid||' is registered. Open your receipt to follow it.' end
    else
      case when lang like 'mr%' then 'तक्रार '||rid||' बाबत नवीन माहिती आहे. तुमची पावती उघडा.'
           when lang like 'hi%' then 'शिकायत '||rid||' पर नया अपडेट है। अपनी रसीद खोलें।'
           else 'There is an update on grievance '||rid||'. Open your receipt to view it.' end
    end,
    origin_key
  from unnest(array['EMAIL','WHATSAPP']) c
  on conflict(report,channel,source) do nothing;
end $$;

create or replace function notify_on_intake() returns trigger language plpgsql set search_path=public as $$
begin
  perform notify_citizen(new.grievance_id,'RECEIVED','intake');
  return new;
end $$;
drop trigger if exists citizen_intake_notice on grievances;
create trigger citizen_intake_notice after insert on grievances for each row
when (new.status='Submitted' and new.receipt_hash is not null and new.submission_date>=current_date-1)
execute function notify_on_intake();

create or replace function notify_on_receipt_update() returns trigger language plpgsql set search_path=public as $$
begin
  perform notify_citizen(new.report,new.event_kind,new.delivery::text);
  return new;
end $$;
drop trigger if exists citizen_update_notice on receipt_updates;
create trigger citizen_update_notice after insert on receipt_updates for each row
execute function notify_on_receipt_update();

create or replace function case_protected(g grievances) returns boolean language sql immutable as $$
  select coalesce(g.sensitive,true) or coalesce(g.identity_hiding,true)
$$;

create or replace function save_contact(p_id text,p_hash text,p_email text,p_phone text)
returns jsonb language plpgsql security definer set search_path=public as $$
declare g grievances; mail text:=nullif(lower(btrim(p_email)),''); tel text:=nullif(btrim(p_phone),'');
begin
  select * into strict g from grievances where grievance_id=p_id and receipt_hash=p_hash for update;
  if case_protected(g) then raise insufficient_privilege; end if;
  if mail is null and tel is null then
    delete from citizen_contacts where report=p_id;
    return jsonb_build_object('subscribed',false);
  end if;
  insert into citizen_contacts(report,email,phone) values(p_id,mail,tel)
    on conflict(report) do update set email=excluded.email,phone=excluded.phone,consented=now();
  perform notify_citizen(p_id,'SUBSCRIBED','subscribe:'||md5(coalesce(mail,'')||coalesce(tel,'')));
  return jsonb_build_object('subscribed',true);
end $$;

-- Hands pending messages to the sender once. Protected reports are withheld and
-- rows with no contact become simulated notices, all at once, so that a backlog
-- can never delay a real message.
create or replace function claim_citizen_messages(p_limit int default 10)
returns jsonb language plpgsql security definer set search_path=public as $$
declare item record; result jsonb:='[]'::jsonb;
begin
  delete from citizen_contacts k using grievances g
    where g.grievance_id=k.report and g.status='Closed' and g.resolution_date<current_date-7;
  update citizen_messages m set status='WITHHELD',updated=now() from grievances g
    where g.grievance_id=m.report and m.status in ('PENDING','FAILED')
      and g.workflow_stage not in ('ANALYSIS_PENDING','ANALYZING') and case_protected(g);
  update citizen_messages m set status='SIMULATED_SENT',updated=now() from grievances g
    where g.grievance_id=m.report and m.status='PENDING'
      and g.workflow_stage not in ('ANALYSIS_PENDING','ANALYZING')
      and not exists(select 1 from citizen_contacts k where k.report=m.report
        and case m.channel when 'EMAIL' then k.email else k.phone end is not null);
  for item in
    select m.id,m.report,m.channel,m.body,g.language,
      case m.channel when 'EMAIL' then k.email else k.phone end as address
    from citizen_messages m
    join grievances g on g.grievance_id=m.report
    join citizen_contacts k on k.report=m.report
    where (m.status='PENDING' or (m.status='FAILED' and m.attempts<3 and m.updated<now()-interval '1 minute')
        or (m.status='SENDING' and m.updated<now()-interval '5 minutes' and m.attempts<3))
      and g.workflow_stage not in ('ANALYSIS_PENDING','ANALYZING') and not case_protected(g)
      and case m.channel when 'EMAIL' then k.email else k.phone end is not null
    order by m.id desc limit least(greatest(p_limit,1),50) for update of m skip locked
  loop
    update citizen_messages set status='SENDING',attempts=attempts+1,updated=now() where id=item.id;
    result:=result||jsonb_build_object('id',item.id,'report',item.report,'channel',item.channel,
      'body',item.body,'address',item.address,'language',item.language);
  end loop;
  return result;
end $$;

create or replace function finish_citizen_message(p_id bigint,p_status text,p_error text)
returns void language sql security definer set search_path=public as $$
  update citizen_messages set status=p_status,error=left(p_error,200),updated=now()
  where id=p_id and status='SENDING' and p_status in ('SENT','SIMULATED_SENT','FAILED')
$$;

create or replace function receipt_extras(p_id text,p_hash text) returns jsonb
language sql stable set search_path=public as $$
  select jsonb_build_object(
    'automated',g.resolution_actor='AI_SYSTEM',
    'contactAllowed',not case_protected(g),
    'subscribed',exists(select 1 from citizen_contacts where report=p_id),
    'messages',case when case_protected(g) then '[]'::jsonb else coalesce((select jsonb_agg(jsonb_build_object(
        'channel',m.channel,'kind',m.kind,'body',m.body,'status',m.status,'at',m.created) order by m.id desc)
      from (select * from citizen_messages where report=p_id and status<>'WITHHELD'
        order by id desc limit 20) m),'[]'::jsonb) end)
  from grievances g where g.grievance_id=p_id and g.receipt_hash=p_hash
$$;

-- 2. Every AI action is logged by AI_SYSTEM with model, confidence, time and reasoning.
create or replace function ai_audit(evidence jsonb) returns jsonb
language sql stable set search_path=public as $$
  select coalesce(evidence,'{}'::jsonb)||jsonb_build_object(
    'actor','AI_SYSTEM','model',evidence->>'model','confidence',evidence->'confidence',
    'timestamp',now(),'reasoning',coalesce(evidence->>'reasoning',evidence->>'failure'))
$$;

create or replace function finish_analysis(p_id text,p_claim uuid,p_fields jsonb,p_department text)
returns jsonb language plpgsql security invoker set search_path=public,extensions as $$
declare g grievances; r record; entry uuid; delivery uuid;
begin
  select * into strict g from grievances where grievance_id=p_id and workflow_stage='ANALYZING'
    and analysis_claim=p_claim and status='Submitted' for update;
  g := jsonb_populate_record(g,p_fields);
  if g.category_id in ('C010','C017','C018','C026','C030') or g.sensitive then
    g.sensitive := true; g.identity_hiding := true; g.workflow_stage := 'REVIEW_PENDING';
  end if;
  update grievances set category_id=g.category_id, category=g.category, subcategory=g.subcategory,
    department_id=null, broad_location_taluka=g.broad_location_taluka, broad_location_locality=g.broad_location_locality,
    normalized_taluka=g.normalized_taluka,normalized_locality=g.normalized_locality,
    workflow_stage=g.workflow_stage,priority=g.priority,sla_days=g.sla_days,due_at=g.due_at,
    sensitive=g.sensitive,identity_hiding=g.identity_hiding,language=g.language,summary_en=g.summary_en,
    missing_fields=g.missing_fields,embedding=g.embedding,embedding_model=g.embedding_model,
    trace_id=g.trace_id,analysis_claim=null,decision_evidence=g.decision_evidence,
    citizen_ack=g.citizen_ack,officer_rationale=g.officer_rationale
    where grievance_id=p_id;
  -- The intake trigger may have moved the case back to review under local policy.
  select * into strict g from grievances where grievance_id=p_id;
  if g.workflow_stage='AUTO_ASSIGNED' then
    select * into strict r from assign_grievance_tx(p_id,p_department,'AI_SYSTEM','AUTO_ASSIGNED',
      'Submitted','auto-assign:'||p_claim,'Category policy '||g.category_id,'GRIEVANCE_AUTO_ASSIGNED',
      jsonb_build_object('category_id',g.category_id),
      ai_audit(g.decision_evidence)||jsonb_build_object('trace_id',g.trace_id));
    return to_jsonb(r);
  end if;
  insert into action_logs(grievance_id,actor,action,result) values
    (p_id,'AI_SYSTEM','AI_TRIAGE_'||g.workflow_stage,ai_audit(g.decision_evidence)) returning id into entry;
  -- The human queue gets a work item too: the district coordination desk.
  delivery:=enqueue_case_event(p_id,'GRIEVANCE_QUEUED_FOR_REVIEW','D020',entry);
  return case when delivery is null then '{}'::jsonb else jsonb_build_object('outbox_id',delivery) end;
end $$;

-- 3. Auto-resolution answers a routine request. It never closes the case: the
-- citizen confirms or disputes through the normal resolution workflow.
create or replace function auto_resolve_case(p_id text,p_answer text,p_audit jsonb)
returns jsonb language plpgsql security definer set search_path=public as $$
declare g grievances; cat category_master; c resolution_cases; entry uuid; delivery uuid;
begin
  select * into strict g from grievances where grievance_id=p_id for update;
  select * into strict cat from category_master where category_id=g.category_id;
  if g.status<>'Submitted' or g.workflow_stage<>'AUTO_ASSIGNED' or g.department_id is null
    or g.sensitive or g.identity_hiding or cat.sensitive or cat.identity_hiding
    or not cat.auto_resolution_allowed or g.category_id in ('C028','C029')
    or g.priority='CRITICAL' or nullif(btrim(p_answer),'') is null
    or coalesce(policy_category(g.category_id)->>'autoResolutionAllowed','true')='false'
    -- Under an active policy, unanswered intake questions come first.
    or (policy_category(g.category_id) is not null and coalesce(g.missing_fields::text,'[]') not in ('[]','{}'))
  then return jsonb_build_object('resolved',false); end if;

  insert into resolution_cases(report,district,observed,department,stage,assigned_at)
    values(p_id,'Nanded',g.created_at,g.department_id,'ASSIGNED',now()) on conflict do nothing;
  if found then
    insert into resolution_events(district,report,actor,action,stage)
      values('Nanded',p_id,'AI_SYSTEM','ENROLL','ASSIGNED');
  end if;
  select * into strict c from resolution_cases where report=p_id for update;
  if c.stage not in ('ROUTING','ASSIGNED') or c.job is not null then
    return jsonb_build_object('resolved',false);
  end if;

  perform set_config('nivaran.resolution',p_id,true);
  update resolution_cases set stage='RESPONSE',public_note=p_answer,verified_at=now(),
    response_hours=coalesce((select hours from resolution_policies where district=c.district),72),
    policy_version=coalesce((select revision from resolution_policies where district=c.district),1),
    revision=revision+1 where report=p_id;
  update grievances set status='Resolved',resolution_date=current_date,resolution_text=p_answer,
    resolution_actor='AI_SYSTEM',ai_auto_closed=false where grievance_id=p_id;
  perform set_config('nivaran.resolution','',true);

  insert into resolution_messages(report,kind,cycle) values(p_id,'RESPONSE',c.cycle) on conflict do nothing;
  insert into resolution_events(district,report,actor,action,stage,revision,department)
    values(c.district,p_id,'AI_SYSTEM','AUTO_RESOLVE','RESPONSE',c.revision+1,g.department_id);
  insert into action_logs(grievance_id,actor,action,result)
    values(p_id,'AI_SYSTEM','GRIEVANCE_RESOLVED',ai_audit(p_audit)) returning id into entry;
  select id into delivery from notification_outbox where audit_id=entry limit 1;
  return jsonb_build_object('resolved',true,'outbox_id',delivery);
end $$;

-- Reading or confirming an automated answer must not relabel it as an officer's work.
create or replace function keep_ai_actor() returns trigger language plpgsql set search_path=public as $$
begin
  if old.resolution_actor='AI_SYSTEM' and new.resolution_actor='HUMAN_OFFICER' and new.status in ('Resolved','Closed') then
    new.resolution_actor:='AI_SYSTEM';
  end if;
  return new;
end $$;
drop trigger if exists keep_ai_resolution_actor on grievances;
create trigger keep_ai_resolution_actor before update on grievances for each row execute function keep_ai_actor();

-- A replayed intake of an answered case must not try to enrol it again.
do $migration$
declare src text:=pg_get_functiondef('public.resolution_finalize(text,jsonb)'::regprocedure);
  marker text:=$q$ return resolution_api(p_auth,'enroll',p_input-'category') ||$q$;
begin
  if strpos(src,'resolution_actor')=0 then
    if strpos(src,marker)=0 then raise exception 'Unknown finalize contract'; end if;
    execute replace(src,marker,$q$ if g.resolution_actor='AI_SYSTEM' then
   return jsonb_build_object('report',g.grievance_id,'protected',false);
 end if;
$q$||marker);
  end if;
end $migration$;

-- 4. Also warn about training cases that can still be saved. Old seed history is left alone.
do $migration$
declare src text:=pg_get_functiondef('public.monitor_deadlines()'::regprocedure);
  marker text:=$q$and g.data_origin='LIVE'$q$;
begin
  if strpos(src,'SYNTHETIC_DEMO')=0 then
    if strpos(src,marker)=0 then raise exception 'Unknown monitor contract'; end if;
    execute replace(src,marker,$q$and (g.data_origin='LIVE' or (g.data_origin='SYNTHETIC_DEMO'
          and g.receipt_hash is not null and g.due_at>now() and g.created_at>now()-interval '30 days'))$q$);
  end if;
end $migration$;

-- A disputed automatic answer was never accepted by a department, so rework
-- hands it to the department to accept instead of skipping that step.
do $migration$
declare
  proc record;
  marker text:=$q$c.reminder_at:=null;new_stage:='ACKNOWLEDGED';$q$;
  fixed text:=$q$c.reminder_at:=null;new_stage:=case when c.acknowledged_by is null then 'ASSIGNED' else 'ACKNOWLEDGED' end;
     if c.acknowledged_by is null then c.assigned_at:=now(); end if;$q$;
begin
  for proc in select oid from pg_proc where pronamespace='public'::regnamespace and strpos(prosrc,marker)>0 loop
    execute replace(pg_get_functiondef(proc.oid),marker,fixed);
  end loop;
  if not exists(select 1 from pg_proc where pronamespace='public'::regnamespace and strpos(prosrc,fixed)>0) then
    raise exception 'Unknown rework contract';
  end if;
end $migration$;

revoke execute on function notify_citizen(text,text,text),notify_on_intake(),notify_on_receipt_update(),
  case_protected(grievances),save_contact(text,text,text,text),claim_citizen_messages(int),
  finish_citizen_message(bigint,text,text),receipt_extras(text,text),ai_audit(jsonb),auto_resolve_case(text,text,jsonb),keep_ai_actor()
  from public,anon,authenticated;
do $$ begin
  if exists(select 1 from pg_roles where rolname='service_role') then
    grant select,insert,update on citizen_messages to service_role;
    grant select,insert,update,delete on citizen_contacts to service_role;
    grant execute on function case_protected(grievances),save_contact(text,text,text,text),
      claim_citizen_messages(int),finish_citizen_message(bigint,text,text) to service_role;
    grant execute on function notify_citizen(text,text,text),receipt_extras(text,text),ai_audit(jsonb),
      auto_resolve_case(text,text,jsonb) to service_role;
  end if;
end $$;
