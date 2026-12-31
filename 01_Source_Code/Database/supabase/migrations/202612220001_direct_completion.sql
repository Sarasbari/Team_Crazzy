-- Preserve the deployed enrollment, receipt, replay, membership and safety checks.
-- Reapply safely when the migration harness replays the earlier functions.
do $migration$
declare
 src text:=pg_get_functiondef('public.resolution_core(text,text,jsonb)'::regprocedure);
begin
 if strpos(src,'OFFICER_COMPLETED')=0 then
  if strpos(src,$q$new_stage:='QUALITY';c.note:=null;$q$)=0 or strpos(src,$q$new_stage:='RESPONSE';$q$)=0 then raise exception 'Unknown resolution contract';end if;
  src:=replace(src,$q$new_stage:='QUALITY';c.note:=null;$q$,$q$new_stage:='VERIFY';c.note:=null;$q$);
  src:=replace(src,'j.supervisor<>m.person','coalesce(j.supervisor,c.acknowledged_by)<>m.person');
  src:=replace(src,'m.person,j.proof_by,j.supervisor','m.person,j.proof_by,coalesce(j.supervisor,c.acknowledged_by)');
  src:=replace(src,$q$new_stage:='RESPONSE';$q$,$q$new_stage:='CLOSED'; c.outcome:='OFFICER_COMPLETED'; c.deadline:=now()+make_interval(hours=>c.response_hours);$q$);
  src:=replace(src,$q$elsif act='DISPUTE' and c.stage='RESPONSE'$q$,$q$elsif act='CONFIRM' and c.stage='CLOSED' and c.outcome='OFFICER_COMPLETED' then
     c.outcome:='CITIZEN_CONFIRMED';c.delivered_at:=now();
   elsif act='DISPUTE' and c.stage='RESPONSE'$q$);
  src:=replace(src,$q$and act<>'CHECK' then c.closed_at$q$,$q$and act not in ('CHECK','CONFIRM') then c.closed_at$q$);
  src:=replace(src,$q$elsif act='REWORK' and c.stage$q$,$q$elsif act='UPHOLD' and c.stage='APPEAL' and note_text is not null then
     new_stage:='CLOSED';c.outcome:='UPHELD';c.public_note:=case when not restricted then note_text end;
     update resolution_orders set disputed=false where id=c.job and not exists(select from resolution_cases x where x.job=c.job and x.report<>rid);
   elsif act='REWORK' and c.stage$q$);
  src:=replace(src,$q$'RETURNED','QUALITY'$q$,$q$'RETURNED','QUALITY','VERIFY','CLOSED'$q$);
  src:=replace(src,$q$'QUALITY','RETURNED'$q$,$q$'QUALITY','RETURNED','VERIFY','CLOSED'$q$);
  src:=replace(src,$q$elsif act='PHOTO' and c.stage='STARTED'$q$,$q$elsif act='REMOVE_PHOTO' and c.stage='STARTED' and not restricted then
     delete from resolution_proof where id=(p_input->>'proofId')::uuid and job=c.job and uploader=m.id and review_state='PRIVATE';
     if not found then raise insufficient_privilege;end if;
   elsif act='PHOTO' and c.stage='STARTED'$q$);
  execute src;
 end if;
 src:=pg_get_functiondef('public.resolution_operations(text,text,jsonb)'::regprocedure);
 execute replace(src,$q$'BLOCKED','RETURNED','QUALITY')$q$,$q$'BLOCKED','RETURNED','QUALITY','VERIFY')$q$);
 src:=pg_get_functiondef('public.workspace_v7(text,text,jsonb)'::regprocedure);
 src:=replace(src,$q$c.stage<>'RESPONSE' or exists$q$,$q$c.stage<>'CLOSED' or exists$q$);
 execute src;
 if to_regprocedure('public.workspace_v8(text,text,jsonb)') is null then
   alter function resolution_workspace(text,text,jsonb) rename to workspace_v8;
 else
   -- Phase 8 is recreated before this migration on a full replay.
   src:=pg_get_functiondef('public.resolution_workspace(text,text,jsonb)'::regprocedure);
   if strpos(src,'workspace_v8(')=0 then execute replace(src,'FUNCTION public.resolution_workspace(','FUNCTION public.workspace_v8(');end if;
 end if;
end $migration$;
update resolution_orders set stage='VERIFY' where stage='QUALITY';
update resolution_cases set stage='VERIFY',revision=revision+1 where stage='QUALITY';

-- Random public identifiers never double as receipt or case credentials.
alter table resolution_cases add column if not exists community_key uuid default gen_random_uuid();
create unique index if not exists community_keys on resolution_cases(community_key);
alter table resolution_release add column if not exists public_safe boolean not null default false;
alter table resolution_release add column if not exists rendition text;
create table if not exists resolution_dispute_files(
 report text references resolution_cases on delete cascade, revision int, files jsonb not null, primary key(report,revision)
);
alter table resolution_dispute_files enable row level security;
revoke all on resolution_dispute_files from public,anon,authenticated;
create table if not exists community_interest(
  report text references resolution_cases on delete cascade, resident uuid, kind text check(kind in ('follow','affected')),
  primary key(report,resident,kind)
);
alter table community_interest enable row level security;
revoke all on community_interest from public,anon,authenticated;
create index if not exists resolution_submits on resolution_events(report,created desc) where action='SUBMIT';

create or replace function resolution_workspace(p_auth text,p_op text,p_input jsonb)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare
 m resolution_members; r jsonb; rid text:=p_input->>'report'; a text:=p_input->>'action';
begin
 if p_op='mine' then
   select g.receipt_hash into strict p_auth from citizen_cases k join grievances g using(grievance_id)
     where k.grievance_id=rid and k.citizen_id=(p_input->>'owner')::uuid and not (g.sensitive or g.identity_hiding);
   r:=workspace_v8(p_auth,'track',jsonb_build_object('report',rid));
   if r->>'comparison'='true' then
     return r||workspace_v8(p_auth,'comparison',jsonb_build_object('report',rid));
   end if;
   return r;
 end if;
 if p_op='interest' then
   select c.report into strict rid from resolution_cases c join grievances g on g.grievance_id=c.report join category_master cat using(category_id)
    where c.community_key=(p_input->>'id')::uuid and not(g.sensitive or g.identity_hiding or cat.sensitive or cat.identity_hiding)
      and g.data_origin::text=p_input->>'source' and c.district='Nanded';
   if (p_input->>'enabled')::boolean then
     insert into community_interest values(rid,(p_input->>'owner')::uuid,p_input->>'kind') on conflict do nothing;
   else
     delete from community_interest where report=rid and resident=(p_input->>'owner')::uuid and kind=p_input->>'kind';
   end if;
   return '{}'::jsonb;
 end if;
 if p_op='community' then
   -- Build only from catalog fields. No citizen text, names, precise pins or original media.
   select jsonb_build_object('items',coalesce(jsonb_agg(to_jsonb(q) order by q.updated desc),'[]')) into r from (
     select c.community_key id,cat.subcategory title,cat.category_id category,c.department,c.stage,
       (select jsonb_agg(kind) from community_interest where report=c.report and resident=(p_input->>'owner')::uuid) mine,
       case when g.normalized_taluka in ('Nanded','Ardhapur','Mudkhed','Bhokar','Biloli','Degloor','Kandhar','Loha','Naigaon','Hadgaon','Kinwat','Mahur','Dharmabad','Umri','Himayatnagar','Mukhed') then g.normalized_taluka else 'Nanded' end area,
       g.created_at filed,coalesce(c.closed_at,g.created_at) updated,
       case when c.stage='CLOSED' and not o.disputed and not exists(select from resolution_cases z where z.job=c.job and z.report<>c.report)
       then (select jsonb_agg(jsonb_build_object('kind',p.kind,'image',coalesce(l.rendition,p.image)) order by p.kind desc)
          from resolution_release l join resolution_proof p on p.id=l.proof
          where l.report=c.report and l.cycle=c.cycle and l.public_safe and p.job=c.job and p.captured is not null)
       end photos
     from resolution_cases c join grievances g on g.grievance_id=c.report join category_master cat using(category_id)
       left join resolution_orders o on o.id=c.job
     where not(g.sensitive or g.identity_hiding or cat.sensitive or cat.identity_hiding)
       and g.data_origin::text=p_input->>'source' and c.district='Nanded'
       and (coalesce(p_input->>'view','all')='all' or (p_input->>'view'='resolved' and c.stage='CLOSED')
         or (p_input->>'view'='active' and c.stage<>'CLOSED') or (p_input->>'view'='following' and exists(
          select from community_interest where report=c.report and resident=(p_input->>'owner')::uuid and kind='follow')))
       and cat.subcategory ilike '%'||coalesce(p_input->>'search','')||'%'
     order by coalesce(c.closed_at,g.created_at) desc,c.community_key limit 6 offset coalesce((p_input->>'offset')::int,0)
   ) q;
   return r;
 end if;
 if p_op='dashboard' then
   select x.* into strict m from resolution_members x join resolution_sessions s on s.member=x.id
     where s.token=p_auth and s.expires>now() and x.active and x.role='admin' and x.valid_from<=now()
       and (x.valid_until is null or x.valid_until>now());
   select jsonb_build_object('items',coalesce(jsonb_agg(jsonb_build_object(
    'id',c.report,'stage',c.stage,'department',c.department,'category',case when not(g.sensitive or g.identity_hiding) then g.category_id end,
    'area',case when not(g.sensitive or g.identity_hiding) then g.normalized_taluka end,
    'worker',w.person,'filed',g.created_at,'closed',c.closed_at,'due',g.due_at,'job',c.job,
    'submitted',(select max(created) from resolution_events e where e.report=c.report and e.action='SUBMIT'),
    'returned',exists(select from resolution_events e where e.report=c.report and e.action in ('REWORK','SEND_BACK')),
    'confirmed',c.outcome='CITIZEN_CONFIRMED')),'[]')) into r
   from resolution_cases c join grievances g on g.grievance_id=c.report left join resolution_orders o on o.id=c.job
    left join resolution_members w on w.id=o.worker
   where c.district=m.district and g.data_origin::text=p_input->>'source';
   return r;
 end if;
 if p_op='command' and a in ('QUALITY_OK','SEND_BACK') then raise check_violation; end if;
 r:=workspace_v8(p_auth,p_op,p_input-'publicCopies'-'disputeFiles');
 if p_op='list' and r->>'role'='officer' then
   r:=r||jsonb_build_object('cases',coalesce((select jsonb_agg(v||jsonb_build_object('waitingDay',
    v->>'stage'='VERIFY' and (select max(created) from resolution_events e where e.report=v->>'report' and e.action='SUBMIT')<now()-interval '24 hours') order by n)
      from jsonb_array_elements(r->'cases') with ordinality as b(v,n)),'[]'));
 end if;
 if p_op='respond' and a in ('DISPUTE','APPEAL') and jsonb_array_length(p_input->'disputeFiles')>0 and
    exists(select from grievances where grievance_id=rid and not sensitive and not identity_hiding) then
   insert into resolution_dispute_files values(rid,(r->>'revision')::int,p_input->'disputeFiles') on conflict do nothing;
 elsif p_op='site_view' and exists(select from resolution_sessions s join resolution_members x on x.id=s.member
      where s.token=p_auth and x.role='officer') then
   r:=r||jsonb_build_object('disputeFiles',(select files from resolution_dispute_files where report=rid order by revision desc limit 1));
 end if;
 if p_op='command' and a='VERIFY' and r->>'stage'='CLOSED' then
   update resolution_proof set review_state='REVIEWED',reviewed_by=s.member from resolution_cases c,resolution_sessions s
     where c.report=rid and c.job=resolution_proof.job and s.token=p_auth and review_state='PRIVATE';
   if p_input->>'publish'='true' then
     update resolution_release l set public_safe=true,rendition=p_input->'publicCopies'->>(l.proof::text) from resolution_cases c
       where c.report=rid and l.report=c.report and l.cycle=c.cycle and l.reviewed=now()
       and l.proof in (select value::uuid from jsonb_array_elements_text(p_input->'release'));
   end if;
 end if;
 return r;
end $$;
revoke execute on function resolution_workspace(text,text,jsonb),workspace_v8(text,text,jsonb) from public,anon,authenticated;
do $$ begin
 if exists(select from pg_roles where rolname='service_role') then
   revoke execute on function workspace_v8(text,text,jsonb) from service_role;
   grant execute on function resolution_workspace(text,text,jsonb) to service_role;
 end if;
end $$;
