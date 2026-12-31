-- Repeat reports. A citizen is told about their own open report before filing
-- another, and an officer can close a repeat as a duplicate of an earlier one.
-- Nothing is merged or deleted: both reports keep their number and their history.
create table if not exists case_duplicates(
  report text primary key references resolution_cases on delete cascade,
  original text not null references grievances(grievance_id) on delete cascade,
  reason text not null check(length(reason) between 5 and 400),
  -- The stage the report returns to if the officer reopens it.
  previous text not null,
  closed_by text not null,
  request uuid not null unique,
  created timestamptz not null default now(),
  reopened timestamptz,
  check(report<>original)
);
create index if not exists case_duplicates_original on case_duplicates(original) where reopened is null;
alter table case_duplicates enable row level security;
revoke all on case_duplicates from public,anon,authenticated;

-- A duplicate may be appealed and the appeal answered. Any other move needs a
-- reopen first, or the report would be worked on while marked as a duplicate.
create or replace function case_duplicates_hold() returns trigger
language plpgsql set search_path=public as $$
begin
  if current_setting('nivaran.duplicate',true) is distinct from new.report
    and not (old.stage='CLOSED' and new.stage='APPEAL')
    and not (old.stage='APPEAL' and new.stage='CLOSED')
    and exists(select from case_duplicates where report=new.report and reopened is null) then
    raise check_violation using message='Reopen this duplicate report before working on it';
  end if;
  return new;
end $$;
drop trigger if exists case_duplicates_hold on resolution_cases;
create trigger case_duplicates_hold before update of stage on resolution_cases for each row
  when (new.stage is distinct from old.stage)
  execute function case_duplicates_hold();

create or replace function case_duplicate(p_auth text,p_op text,p_input jsonb) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare
  m resolution_members; c resolution_cases; g grievances; o resolution_cases; b grievances; d case_duplicates;
  rid text:=p_input->>'report'; said text:=nullif(btrim(p_input->>'reason'),''); first text:=p_input->>'original';
  press uuid; back text; lang text; words text; restricted boolean; movable boolean;
begin
  select a.* into strict m from resolution_sessions x join resolution_members a on a.id=x.member
    where x.token=p_auth and x.expires>now() and a.active and a.valid_from<=now()
      and (a.valid_until is null or a.valid_until>now());
  if m.role<>'officer' then raise insufficient_privilege; end if;

  select * into strict c from resolution_cases where report=rid and district=m.district for update;
  select * into strict g from grievances where grievance_id=rid;
  restricted:=g.sensitive or g.identity_hiding;
  if restricted and not m.clearance then raise insufficient_privilege; end if;
  select * into d from case_duplicates where report=rid and reopened is null;
  -- Only before any work is ordered, and never a report that others point to.
  movable:=not restricted and d.report is null and c.job is null
    and c.stage in ('ROUTING','MISROUTED','NEEDS_INFO','ASSIGNED','ACKNOWLEDGED')
    and not exists(select from case_duplicates where original=rid and reopened is null);

  if p_op='view' then
    return jsonb_build_object(
      'duplicateOf',d.original,'reason',d.reason,
      'canClose',movable,
      'canReopen',d.report is not null and c.stage in ('CLOSED','APPEAL'),
      'duplicates',coalesce((select jsonb_agg(x.report order by x.report) from case_duplicates x
        where x.original=rid and x.reopened is null),'[]'::jsonb),
      'candidates',case when not movable then '[]'::jsonb else coalesce((
        select jsonb_agg(to_jsonb(q)) from (
          select e.grievance_id as report,coalesce(k.subcategory,e.category_id) as "categoryName",
            e.normalized_locality as locality,e.submission_date as filed,x.stage
          from resolution_cases x join grievances e on e.grievance_id=x.report
            left join category_master k on k.category_id=e.category_id
          where x.report<>rid and x.district=m.district and x.stage<>'CLOSED'
            and not (e.sensitive or e.identity_hiding) and e.data_origin=g.data_origin
            and e.category_id=g.category_id
            and case when nullif(btrim(g.normalized_locality),'') is not null and e.normalized_locality is not null
                  then lower(e.normalized_locality)=lower(g.normalized_locality)
                  else lower(e.normalized_taluka)=lower(g.normalized_taluka) end
            and not exists(select from case_duplicates z where z.report=x.report and z.reopened is null)
          order by e.submission_date,e.grievance_id limit 5) q),'[]'::jsonb) end);
  end if;

  if p_op='close' then
    press:=(p_input->>'key')::uuid;
    if exists(select from case_duplicates where request=press) then
      if not exists(select from case_duplicates where request=press and report=rid) then raise unique_violation; end if;
      return jsonb_build_object('report',rid,'stage',c.stage,'revision',c.revision);
    end if;
    if c.revision is distinct from (p_input->>'revision')::int then raise unique_violation; end if;
    if not movable or first is null or first=rid or said is null or length(said) not between 5 and 400 then
      raise check_violation;
    end if;
    -- The original must be a report somebody is still working on.
    select * into o from resolution_cases where report=first and district=m.district for share;
    if not found or o.stage='CLOSED' then raise check_violation; end if;
    select * into strict b from grievances where grievance_id=first;
    if b.sensitive or b.identity_hiding or b.data_origin<>g.data_origin
      or exists(select from case_duplicates where report=first and reopened is null) then
      raise check_violation;
    end if;

    words:='Closed as a duplicate of '||first||'. '||said;
    back:=c.stage;
    update case_steps set state='CANCELLED',note='Closed as a duplicate' where report=rid and state='WAITING';
    perform set_config('nivaran.resolution',rid,true);
    perform set_config('nivaran.duplicate',rid,true);
    update resolution_cases set stage='CLOSED',outcome='DUPLICATE',public_note=words,note=said,closed_at=now(),
      deadline=null,reminder_at=null,revision=revision+1 where report=rid returning * into c;
    -- No resolution date: nothing was repaired, so it must never count as a repair.
    update grievances set status='Closed',resolution_date=null,resolution_actor='HUMAN_OFFICER',
      resolution_text=words,ai_auto_closed=false where grievance_id=rid;
    perform set_config('nivaran.resolution','',true);
    perform set_config('nivaran.duplicate','',true);
    insert into case_duplicates(report,original,reason,previous,closed_by,request)
      values(rid,first,said,back,m.person,press)
      on conflict(report) do update set original=excluded.original,reason=excluded.reason,
        previous=excluded.previous,closed_by=excluded.closed_by,request=excluded.request,
        created=now(),reopened=null;
    insert into resolution_events(district,report,actor,action,stage,reason,revision,department)
      values(c.district,rid,m.id::text,'CLOSE_DUPLICATE','CLOSED',words,c.revision,c.department);

    lang:=g.language;
    insert into citizen_messages(report,channel,kind,body,source)
    select rid,channel,'CLOSED_DUPLICATE',
      case
        when lang like 'mr%' then 'तक्रार '||rid||' ही '||first||' सारखीच असल्याने बंद केली आहे. समस्या वेगळी असल्यास पावती उघडून सांगा.'
        when lang like 'hi%' then 'शिकायत '||rid||', '||first||' जैसी होने के कारण बंद की गई है। समस्या अलग हो तो रसीद खोलकर बताएँ।'
        else 'Grievance '||rid||' was closed as a duplicate of '||first||'. If it is a different problem, open your receipt and tell us.'
      end,'duplicate:'||press
    from unnest(array['EMAIL','WHATSAPP']) channel
    on conflict(report,channel,source) do nothing;
    return jsonb_build_object('report',rid,'stage',c.stage,'revision',c.revision);
  end if;

  if p_op<>'reopen' then raise check_violation; end if;
  if c.revision is distinct from (p_input->>'revision')::int then raise unique_violation; end if;
  if d.report is null or c.stage not in ('CLOSED','APPEAL') or said is null or length(said) not between 5 and 400 then
    raise check_violation;
  end if;
  back:=case when d.previous in ('ASSIGNED','ACKNOWLEDGED','MISROUTED') then d.previous else 'ROUTING' end;
  update case_duplicates set reopened=now() where report=rid;
  perform set_config('nivaran.resolution',rid,true);
  update resolution_cases set stage=back,outcome=null,public_note=null,note=said,closed_at=null,
    revision=revision+1 where report=rid returning * into c;
  update grievances set status=case when back='ROUTING' then 'Submitted' else 'In Progress' end,
    resolution_date=null,resolution_actor='NOT_RESOLVED',resolution_text=null where grievance_id=rid;
  perform set_config('nivaran.resolution','',true);
  insert into resolution_events(district,report,actor,action,stage,reason,revision,department)
    values(c.district,rid,m.id::text,'REOPEN_DUPLICATE',back,said,c.revision,c.department);
  perform notify_citizen(rid,'GRIEVANCE_REOPENED','reopen:'||c.revision);
  return jsonb_build_object('report',rid,'stage',c.stage,'revision',c.revision);
end $$;

-- The citizen's own open reports, for the warning before another is filed, and
-- a way to add the new words to one of them instead. The server supplies the
-- verified account; protected reports are never linked to an account.
create or replace function own_report(p_owner uuid,p_op text,p_input jsonb) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare
  rid text:=p_input->>'report'; words text:=nullif(btrim(p_input->>'note'),'');
  place text:=lower(nullif(btrim(p_input->>'locality'),'')); area text:=lower(nullif(btrim(p_input->>'taluka'),''));
  kind text:=nullif(p_input->>'category',''); g grievances; image text;
begin
  if p_owner is null then raise insufficient_privilege; end if;

  if p_op='open' then
    -- Without a place there is nothing to compare, so nothing is warned about.
    return coalesce((select jsonb_agg(to_jsonb(q)) from (
      select e.grievance_id as report,e.category_id as category,
        coalesce(k.subcategory,e.category_id) as "categoryName",e.submission_date as filed
      from citizen_cases o join grievances e on e.grievance_id=o.grievance_id
        join resolution_cases x on x.report=e.grievance_id
        left join category_master k on k.category_id=e.category_id
      where o.citizen_id=p_owner and x.stage<>'CLOSED' and not (e.sensitive or e.identity_hiding)
        and (kind is null or e.category_id is null or e.category_id=kind)
        and case when place is not null and e.normalized_locality is not null
              then lower(e.normalized_locality)=place else lower(e.normalized_taluka)=area end
      order by e.submission_date desc,e.grievance_id desc limit 3) q),'[]'::jsonb);
  end if;

  if p_op<>'add' then raise check_violation; end if;
  select e.* into g from citizen_cases o join grievances e on e.grievance_id=o.grievance_id
    where o.citizen_id=p_owner and e.grievance_id=rid for update of e;
  if not found then raise insufficient_privilege; end if;
  -- Additions keep 500 characters; say so rather than cut silently.
  if length(words)>500 then words:=left(words,499)||'…'; end if;
  -- A second tap, or the same words again, adds nothing.
  if words is not null and not exists(select from case_additions where report=rid and note=words) then
    perform citizen_case_action(g.receipt_hash,'add',jsonb_build_object('report',rid,'note',words));
  end if;
  for image in select jsonb_array_elements_text(coalesce(p_input->'photos','[]'::jsonb)) loop
    if not exists(select from case_additions where report=rid and photo=image) then
      perform citizen_case_action(g.receipt_hash,'add',jsonb_build_object('report',rid,'photo',image));
    end if;
  end loop;
  return jsonb_build_object('report',rid);
end $$;

-- A closed duplicate is not a second sighting of a problem, and the contact
-- details given for it are dropped after a week like those of any closed report.
do $$
declare src text;
begin
  select pg_get_functiondef('hotspot_check(text,text,jsonb)'::regprocedure) into src;
  if position('case_duplicates' in src)=0 then
    src:=replace(src,'and (c.district is null or c.district=m.district)),',
      'and (c.district is null or c.district=m.district)
        and not exists(select from case_duplicates z where z.report=g.grievance_id and z.reopened is null)),');
    if position('case_duplicates' in src)=0 then raise exception 'hotspot_check did not change'; end if;
    execute src;
  end if;
  select pg_get_functiondef('claim_citizen_messages(integer)'::regprocedure) into src;
  if position('case_duplicates' in src)=0 then
    src:=replace(src,'delete from citizen_contacts k using grievances g',
      'delete from citizen_contacts k using case_duplicates z
    where z.report=k.report and z.reopened is null and z.created<now()-interval ''7 days'';
  delete from citizen_contacts k using grievances g');
    if position('case_duplicates' in src)=0 then raise exception 'claim_citizen_messages did not change'; end if;
    execute src;
  end if;
end $$;

revoke execute on function case_duplicate(text,text,jsonb),case_duplicates_hold(),own_report(uuid,text,jsonb)
  from public,anon,authenticated;
do $$ begin
  if exists(select from pg_roles where rolname='service_role') then
    grant select on case_duplicates to service_role;
    grant execute on function case_duplicate(text,text,jsonb),own_report(uuid,text,jsonb) to service_role;
  end if;
end $$;
