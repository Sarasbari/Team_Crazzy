-- Keep the enrolled worker, stage, restricted-case and replay checks in the original function.
-- Fail on unexpected schema drift instead of silently patching a different policy.
do $migration$
declare
 source text:=pg_get_functiondef('public.resolution_core(text,text,jsonb)'::regprocedure);
 photo_clause text:=$sql$act='PHOTO' and c.stage='STARTED' and not restricted$sql$;
 old_clause text:=photo_clause||$sql$ and g.category_id in ('C001','C002','C003','C006','C007','C008','C009','C016','C023')$sql$;
begin
 if strpos(source,old_clause)>0 then execute replace(source,old_clause,photo_clause);
 elsif strpos(source,photo_clause||' then')=0 then raise exception 'Unexpected worker photo policy'; end if;
end $migration$;
-- Private account fields never enter the public feed or residence review queue.
alter table citizen_profiles add column if not exists surname text,
 add column if not exists phone text, add column if not exists address text,
 add column if not exists avatar text;
create table if not exists case_intake_private(
 report text primary key references resolution_cases on delete cascade,
 officer uuid references resolution_members, reporter text, portrait text,
 attachments jsonb not null default '[]'
);
create table if not exists repair_clips(
 report text references resolution_cases on delete cascade, job uuid references resolution_orders,
 revision int, clip text not null, primary key(report,job,revision)
);
alter table case_intake_private enable row level security;
alter table repair_clips enable row level security;
revoke all on case_intake_private,repair_clips from public,anon,authenticated;
do $$ begin
 if to_regprocedure('residence_account(uuid,jsonb)') is null then
   alter function citizen_account(uuid,jsonb) rename to residence_account;
 end if;
 if to_regprocedure('workspace_v7(text,text,jsonb)') is null then
   alter function resolution_workspace(text,text,jsonb) rename to workspace_v7;
 end if;
end $$;
create or replace function citizen_account(p_actor uuid,p_input jsonb)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare result jsonb; p citizen_profiles;
begin
 result:=residence_account(p_actor,p_input);
 if p_input->>'op'='profile' then
   update citizen_profiles set surname=p_input->>'surname',phone=p_input->>'phone',
    address=p_input->>'address',avatar=p_input->>'avatar' where owner_id=p_actor;
 end if;
 select * into p from citizen_profiles where owner_id=p_actor;
 return result||jsonb_build_object('surname',p.surname,'address',p.address,'phone',p.phone,'avatar',p.avatar,
 'complete',coalesce(trim(p.display_name)<>'' and trim(p.surname)<>'' and trim(p.locality)<>'' and
 trim(p.taluka)<>'' and length(trim(p.address))>=4 and p.phone ~ '^[6-9][0-9]{9}$',false));
end $$;

create or replace function resolution_workspace(p_auth text,p_op text,p_input jsonb)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare r jsonb; m resolution_members; c resolution_cases; g grievances; p citizen_profiles;
 rid text:=p_input->>'report'; a uuid:=(p_input->>'residentId')::uuid;
 item jsonb; rows_out jsonb:='[]'; info case_intake_private; repair boolean;
begin
 if p_op in ('demo_intake','enroll','finalize') and a is not null then
   if (citizen_account(a,'{"op":"read"}')->>'complete')::boolean is not true then raise check_violation; end if;
   select * into strict p from citizen_profiles where owner_id=a for share;
 end if;
 if p_op='command' and p_input->>'action'='SUBMIT' then
   select * into strict c from resolution_cases where report=rid for update;
   select * into strict g from grievances where grievance_id=rid;
   repair:=g.category_id in ('C001','C002','C003','C006','C007','C008','C009','C010','C011','C012','C016','C020','C021','C023','C027') and not (g.sensitive or g.identity_hiding);
   if c.revision=(p_input->>'revision')::int and c.stage='STARTED' then
     if (select count(distinct kind) from resolution_proof where job=c.job)<2 then
       if repair or length(trim(coalesce(p_input->>'exception','')))<5 then raise check_violation; end if;
       p_input:=jsonb_set(p_input,'{note}',to_jsonb((p_input->>'note')||' · '||(p_input->>'exception')));
     end if;
     if p_input->>'clip' is not null then
       if g.sensitive or g.identity_hiding then raise insufficient_privilege; end if;
       insert into repair_clips values(rid,c.job,c.revision,p_input->>'clip');
     end if;
   end if;
 end if;
 r:=workspace_v7(p_auth,p_op,p_input-'residentId'-'attachments'-'clip'-'exception');
 if p_op in ('demo_intake','enroll','finalize') and a is not null then
   rid:=r->>'report';
   select * into strict c from resolution_cases where report=rid;
   select * into strict g from grievances where grievance_id=rid and receipt_hash=p_auth;
   if not (g.sensitive or g.identity_hiding) then
     insert into case_intake_private(report,officer,reporter,portrait,attachments)
     values(rid,(select id from resolution_members where district=c.district and role='officer' and active
       and valid_from<=now() and (valid_until is null or valid_until>now()) order by clearance desc,valid_from,id limit 1),
       p.display_name||' '||p.surname,p.avatar,coalesce(p_input->'attachments','[]')) on conflict do nothing;
   end if;
 elsif p_op in ('site_view','list') and coalesce(r->>'role','')<>'admin' then
   select x.* into strict m from resolution_members x join resolution_sessions s on s.member=x.id where s.token=p_auth;
   if p_op='site_view' then
     select * into info from case_intake_private where report=rid;
     return r||jsonb_build_object('attachments',(select jsonb_agg(f->'src') from jsonb_array_elements(info.attachments) f
       where m.id=info.officer or f->>'share'='true'),
       'clips',(select jsonb_agg(v.clip) from repair_clips v join resolution_cases x on x.report=v.report and x.job=v.job where v.report=rid));
   end if;
   for item in select value from jsonb_array_elements(r->'cases') loop
     if item->>'protected'='false' then
       rid:=item->>'report';
       select * into strict g from grievances where grievance_id=rid;
       select * into info from case_intake_private where report=rid;
       if m.role='officer' and info.officer=m.id then
         item:=item||jsonb_build_object('reporter',info.reporter,'portrait',info.portrait);
       end if;
       item:=item||jsonb_build_object('location',concat_ws(', ',g.broad_location_locality,
        coalesce(g.normalized_locality,g.broad_location_taluka),g.normalized_taluka),
        'hasSite',coalesce((item->>'hasSite')::boolean,false) or exists(select from repair_clips where report=rid)
        or exists(select from jsonb_array_elements(info.attachments) f where m.id=info.officer or f->>'share'='true'));
       if m.role='worker' then item:=item||jsonb_build_object('description',g.complaint_text); end if;
     end if;
     rows_out:=rows_out||jsonb_build_array(item);
   end loop;
   return r||jsonb_build_object('cases',rows_out);
 end if;
 return r;
end $$;
revoke execute on function citizen_account(uuid,jsonb),resolution_workspace(text,text,jsonb),workspace_v7(text,text,jsonb),residence_account(uuid,jsonb) from public,anon,authenticated;
do $$ begin
 if exists(select from pg_roles where rolname='service_role') then
   revoke execute on function workspace_v7(text,text,jsonb),residence_account(uuid,jsonb) from service_role;
   grant execute on function citizen_account(uuid,jsonb),resolution_workspace(text,text,jsonb) to service_role;
 end if;
end $$;
