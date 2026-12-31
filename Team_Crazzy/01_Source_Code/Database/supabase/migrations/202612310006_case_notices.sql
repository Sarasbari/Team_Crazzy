-- A distinct notice for each moment of a case, alerts for officers, and a demo
-- clock for one named report. No notice ever carries complaint text.

-- 1. Citizen notices: the moment decides the wording and the channels. Anything
-- not listed here (internal warnings, review queue, linked incidents) sends nothing.
create or replace function notify_citizen(rid text,what text,origin_key text)
returns void language plpgsql set search_path=public as $$
declare lang text; actor text; moment text:=what; channels text[]; words text;
begin
  select language,resolution_actor into lang,actor from grievances where grievance_id=rid;
  if moment='GRIEVANCE_RESOLVED' and actor='AI_SYSTEM' then moment:='ANSWERED'; end if;

  channels:=case
    when moment in ('NEEDS_INFO','ANSWERED','GRIEVANCE_RESOLVED','GRIEVANCE_ESCALATED','GRIEVANCE_REOPENED')
      then array['EMAIL','WHATSAPP']
    when moment in ('RECEIVED','SUBSCRIBED','GRIEVANCE_CONFIRMED','GRIEVANCE_CLOSED') or moment like '%ASSIGNED'
      then array['EMAIL']
  end;
  if channels is null then return; end if;

  -- One notice per event. `created` is the transaction time, so this only
  -- matches a notice queued by the same action.
  if exists(select from citizen_messages m where m.report=rid and m.created=now() and (
       (moment='GRIEVANCE_REOPENED' and m.kind='GRIEVANCE_ESCALATED')
    or (moment='GRIEVANCE_CLOSED' and m.kind in ('GRIEVANCE_CONFIRMED','GRIEVANCE_RESOLVED'))
    or (moment='GRIEVANCE_CONFIRMED' and m.kind='GRIEVANCE_CLOSED'))) then return; end if;

  words:=case
    when lang like 'mr%' then case
      when moment='RECEIVED' then 'तुमची तक्रार {id} नोंदवली आहे. तपशील पावती कोडने पाहा.'
      when moment='SUBSCRIBED' then 'तक्रार {id} साठी सूचना सुरू झाल्या आहेत.'
      when moment like '%ASSIGNED' then 'तक्रार {id} विभागाकडे सोपवली आहे.'
      when moment='NEEDS_INFO' then 'तक्रार {id} साठी अधिक माहिती हवी आहे. पावती उघडून उत्तर द्या.'
      when moment='ANSWERED' then 'तक्रार {id} चे उत्तर आले आहे. पावती उघडून मान्य करा किंवा आक्षेप नोंदवा.'
      when moment='GRIEVANCE_RESOLVED' then 'तक्रार {id} चे काम पूर्ण झाल्याचे नोंदवले आहे. पावती उघडून खात्री करा, किंवा समस्या अजून आहे ते सांगा.'
      when moment='GRIEVANCE_CONFIRMED' then 'धन्यवाद. तक्रार {id} ची खात्री झाली असून ती बंद आहे.'
      when moment='GRIEVANCE_CLOSED' then 'तक्रार {id} बंद केली आहे.'
      when moment='GRIEVANCE_ESCALATED' then 'तक्रार {id} लक्ष देण्यासाठी वरच्या स्तरावर पाठवली आहे.'
      else 'तक्रार {id} पुन्हा उघडली आहे.' end
    when lang like 'hi%' then case
      when moment='RECEIVED' then 'आपकी शिकायत {id} दर्ज हो गई है। विवरण रसीद कोड से देखें।'
      when moment='SUBSCRIBED' then 'शिकायत {id} के लिए सूचनाएँ चालू हैं।'
      when moment like '%ASSIGNED' then 'शिकायत {id} विभाग को सौंप दी गई है।'
      when moment='NEEDS_INFO' then 'शिकायत {id} के लिए और जानकारी चाहिए। रसीद खोलकर उत्तर दें।'
      when moment='ANSWERED' then 'शिकायत {id} का उत्तर आ गया है। रसीद खोलकर पुष्टि करें या आपत्ति दर्ज करें।'
      when moment='GRIEVANCE_RESOLVED' then 'शिकायत {id} का काम पूरा बताया गया है। रसीद खोलकर पुष्टि करें, या बताएँ कि समस्या बाकी है।'
      when moment='GRIEVANCE_CONFIRMED' then 'धन्यवाद। शिकायत {id} की पुष्टि हो गई और वह बंद है।'
      when moment='GRIEVANCE_CLOSED' then 'शिकायत {id} बंद कर दी गई है।'
      when moment='GRIEVANCE_ESCALATED' then 'शिकायत {id} को ध्यान के लिए ऊपर के स्तर पर भेजा गया है।'
      else 'शिकायत {id} फिर खोली गई है।' end
    else case
      when moment='RECEIVED' then 'Your grievance {id} is registered. Open your receipt to follow it.'
      when moment='SUBSCRIBED' then 'Alerts are on for grievance {id}.'
      when moment like '%ASSIGNED' then 'Grievance {id} has been assigned to a department.'
      when moment='NEEDS_INFO' then 'We need more information on grievance {id}. Open your receipt and reply.'
      when moment='ANSWERED' then 'Grievance {id} has an answer. Open your receipt to confirm or dispute it.'
      when moment='GRIEVANCE_RESOLVED' then 'Work on grievance {id} is marked complete. Open your receipt to confirm, or say it is still unresolved.'
      when moment='GRIEVANCE_CONFIRMED' then 'Thank you. Grievance {id} is confirmed and closed.'
      when moment='GRIEVANCE_CLOSED' then 'Grievance {id} is closed.'
      when moment='GRIEVANCE_ESCALATED' then 'Grievance {id} has moved to a higher level for attention.'
      else 'Grievance {id} has been reopened.' end
  end;

  insert into citizen_messages(report,channel,kind,body,source)
  select rid,c,moment,replace(words,'{id}',rid),origin_key from unnest(channels) c
  on conflict(report,channel,source) do nothing;
end $$;

-- A question to the citizen raises no department event, so it gets its own trigger.
create or replace function notify_on_question() returns trigger language plpgsql set search_path=public as $$
begin
  perform notify_citizen(new.report,'NEEDS_INFO','ask:'||new.id);
  return new;
end $$;
drop trigger if exists citizen_question_notice on resolution_events;
create trigger citizen_question_notice after insert on resolution_events for each row
  when (new.report is not null and new.action='ASK')
  execute function notify_on_question();

-- The sender now needs the moment, to pick a WhatsApp template.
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
    select m.id,m.report,m.channel,m.kind,m.body,g.language,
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
      'kind',item.kind,'body',item.body,'address',item.address,'language',item.language);
  end loop;
  return result;
end $$;

-- 2. Officer alerts live in their own queue, so a receipt can never show one.
-- The officer's address is server configuration, never stored here.
create table if not exists staff_messages(
  id bigint generated always as identity primary key,
  report text not null references grievances(grievance_id) on delete cascade,
  channel text not null check(channel in ('EMAIL','WHATSAPP')),
  kind text not null,
  body text not null,
  status text not null default 'PENDING'
    check(status in ('PENDING','SENDING','SENT','SIMULATED_SENT','FAILED')),
  attempts int not null default 0,
  error text,
  source text not null,
  created timestamptz not null default now(),
  updated timestamptz not null default now(),
  unique(report,channel,source)
);
alter table staff_messages enable row level security;
revoke all on staff_messages from public,anon,authenticated;

create or replace function notify_officer(rid text,what text,words text,channels text[],origin_key text)
returns void language plpgsql set search_path=public as $$
declare g grievances;
begin
  select * into g from grievances where grievance_id=rid;
  if not found then return; end if;
  insert into staff_messages(report,channel,kind,body,source)
  select rid,c,what,
    case when case_protected(g) then 'Grievance '||rid||' needs your attention. Open the officer desk.' else words end,
    origin_key
  from unnest(channels) c
  on conflict(report,channel,source) do nothing;
end $$;

create or replace function notify_on_escalation() returns trigger language plpgsql set search_path=public as $$
begin
  perform notify_officer(new.report,'ESCALATED',
    'Grievance '||new.report
      ||case new.level when 1 then ' is escalated to the supervisor' when 2 then ' is escalated to the senior officer'
        else ' needs human intervention' end
      ||case new.trigger when 'DISPUTE' then ': the citizen disputed the result.' else ': the deadline was missed.' end
      ||coalesce(' Act by '||to_char(new.due at time zone 'Asia/Kolkata','DD Mon HH24:MI')||' IST.',''),
    array['EMAIL','WHATSAPP'],'escalation:'||new.id);
  return new;
end $$;
drop trigger if exists officer_escalation_notice on case_escalations;
create trigger officer_escalation_notice after insert on case_escalations for each row
  execute function notify_on_escalation();

create or replace function notify_on_deadline_warning() returns trigger language plpgsql set search_path=public as $$
begin
  perform notify_officer(new.grievance_id,'DEADLINE_WARNING',
    'Grievance '||new.grievance_id
      ||case new.event_type when 'SLA_BREACHED' then ' has missed its deadline.' else ' is close to its deadline.' end,
    array['EMAIL'],'warning:'||new.id);
  return new;
end $$;
drop trigger if exists officer_deadline_notice on notification_outbox;
create trigger officer_deadline_notice after insert on notification_outbox for each row
  when (new.event_type like 'SLA\_%')
  execute function notify_on_deadline_warning();

create or replace function claim_staff_messages(p_limit int default 10)
returns jsonb language plpgsql security definer set search_path=public as $$
declare item record; result jsonb:='[]'::jsonb;
begin
  for item in
    select id,report,channel,kind,body from staff_messages
    where status='PENDING' or (status='FAILED' and attempts<3 and updated<now()-interval '1 minute')
      or (status='SENDING' and updated<now()-interval '5 minutes' and attempts<3)
    order by id desc limit least(greatest(p_limit,1),50) for update skip locked
  loop
    update staff_messages set status='SENDING',attempts=attempts+1,updated=now() where id=item.id;
    result:=result||jsonb_build_object('id',item.id,'report',item.report,'channel',item.channel,
      'kind',item.kind,'body',item.body);
  end loop;
  return result;
end $$;

create or replace function finish_staff_message(p_id bigint,p_status text,p_error text)
returns void language sql security definer set search_path=public as $$
  update staff_messages set status=p_status,error=left(p_error,200),updated=now()
  where id=p_id and status='SENDING' and p_status in ('SENT','SIMULATED_SENT','FAILED')
$$;

-- 3. Demo clock for one citizen-filed report: moves the deadline now in force
-- into the past, so the normal sweep escalates it. Protected, finished and
-- seeded history reports are refused.
create or replace function demo_expire_deadline(p_report text)
returns jsonb language plpgsql security definer set search_path=public as $$
declare g grievances; c resolution_cases; step case_escalations; new_due timestamptz;
begin
  select * into g from grievances where grievance_id=p_report for update;
  if not found or g.receipt_hash is null or case_protected(g) then raise check_violation; end if;
  select * into c from resolution_cases where report=p_report for update;
  if not found or c.stage in ('CLOSED','RESPONSE') then raise check_violation; end if;
  select * into step from case_escalations where report=p_report order by level desc limit 1;
  if step.level>=3 then raise check_violation; end if;

  -- Deadlines from before escalation was switched on are ignored by the sweep.
  select greatest(now()-interval '1 minute',active_since) into new_due from escalation_settings;
  if step.id is null then
    perform set_config('nivaran.resolution',p_report,true);
    update grievances set due_at=new_due where grievance_id=p_report;
    perform set_config('nivaran.resolution','',true);
  else
    update case_escalations set due=new_due where id=step.id;
  end if;
  insert into action_logs(grievance_id,actor,action,result)
    values(p_report,'HUMAN_OFFICER','DEMO_DEADLINE_EXPIRED',jsonb_build_object('due',new_due));
  return jsonb_build_object('report',p_report,'due',new_due);
end $$;

revoke execute on function notify_citizen(text,text,text),notify_on_question(),claim_citizen_messages(int),
  notify_officer(text,text,text,text[],text),notify_on_escalation(),notify_on_deadline_warning(),
  claim_staff_messages(int),finish_staff_message(bigint,text,text),demo_expire_deadline(text)
  from public,anon,authenticated;
do $$ begin
  if exists(select 1 from pg_roles where rolname='service_role') then
    grant select,insert,update on staff_messages to service_role;
    grant execute on function notify_citizen(text,text,text),claim_citizen_messages(int),
      notify_officer(text,text,text,text[],text),claim_staff_messages(int),
      finish_staff_message(bigint,text,text),demo_expire_deadline(text) to service_role;
  end if;
end $$;
