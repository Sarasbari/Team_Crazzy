-- Citizen evidence is separate from private worker completion evidence.
create table if not exists resolution_site_reports(
 report text primary key references resolution_cases(report),
 photo text check(length(photo) between 1 and 2000000),
 checksum text, landmark text check(length(landmark)<=160),
 latitude double precision check(latitude between -90 and 90),
 longitude double precision check(longitude between -180 and 180),
 accuracy double precision check(accuracy>=0), source text check(source in ('photo','device','manual')),
 created timestamptz not null default now(),
 check ((latitude is null)=(longitude is null) and (latitude is null)=(source is null)),
 check (photo is not null or landmark is not null or latitude is not null)
);
alter table resolution_site_reports enable row level security;
revoke all on resolution_site_reports from public,anon,authenticated;
do $$ begin
 if to_regprocedure('resolution_operations(text,text,jsonb)') is null then
    alter function resolution_api(text,text,jsonb) rename to resolution_operations;
 end if;
end $$;
revoke execute on function resolution_operations(text,text,jsonb) from public,anon,authenticated;
create or replace function resolution_api(p_auth text,p_op text,p_input jsonb)
returns jsonb language plpgsql security definer set search_path=public as $$
declare
 result jsonb; proof jsonb:=p_input->'siteProof'; rid text:=p_input->>'report';
 member resolution_members; c resolution_cases; g grievances; o resolution_orders;
begin
 if p_op='site_view' then
   select a.* into strict member from resolution_members a join resolution_sessions s on s.member=a.id
     where s.token=p_auth and s.expires>now() and a.active and a.valid_from<=now()
     and (a.valid_until is null or a.valid_until>now()) for share of a,s;
   select * into strict c from resolution_cases where report=rid and district=member.district for share;
   select * into strict g from grievances where grievance_id=rid;
   if g.sensitive or g.identity_hiding or member.role='admin' or
     (member.role in ('department','worker') and member.department is distinct from c.department)
     then raise insufficient_privilege; end if;
   if member.role='worker' then
     select * into strict o from resolution_orders where id=c.job for share;
     if c.stage not in ('ALLOCATED','STARTED','RETURNED','BLOCKED','QUALITY') or
       (o.worker is distinct from member.id and not exists(select from resolution_tasks t
         where t.report=rid and t.job=c.job and t.worker=member.id and t.state<>'APPROVED'))
       then raise insufficient_privilege; end if;
   end if;
   select jsonb_build_object('photo',photo,'landmark',landmark,'latitude',latitude,'longitude',longitude,
    'accuracy',accuracy,'source',source,'created',created) into result from resolution_site_reports where report=rid;
   return coalesce(result,'{}'::jsonb);
 end if;
 result:=resolution_operations(p_auth,p_op,p_input-'siteProof');
 if p_op in ('demo_intake','enroll') and proof is not null then
    rid:=result->>'report';
    select * into strict g from grievances where grievance_id=rid and receipt_hash=p_auth for update;
    if g.sensitive or g.identity_hiding then
      return result||jsonb_build_object('siteSaved',false);
    end if;
    if (proof->>'consent')::boolean is not true then raise insufficient_privilege; end if;
    insert into resolution_site_reports(report,photo,checksum,landmark,latitude,longitude,accuracy,source)
     values(rid,proof->>'photo',proof->>'checksum',nullif(trim(proof->>'landmark'),''),
      (proof->>'latitude')::float,(proof->>'longitude')::float,(proof->>'accuracy')::float,proof->>'source')
      on conflict do nothing;
    result:=result||jsonb_build_object('siteSaved',true);
 elsif p_op='list' and result->>'role'<>'admin' then
   result:=jsonb_set(result,'{cases}',coalesce((select jsonb_agg(item||jsonb_build_object(
     'hasSite',not (item->>'protected')::boolean and exists(select from resolution_site_reports where report=item->>'report')) order by n)
     from jsonb_array_elements(result->'cases') with ordinality as rows(item,n)),'[]'::jsonb));
 elsif p_op='track' then
   result:=result||jsonb_build_object('hasSite',exists(select from resolution_site_reports where report=rid));
 end if;
 return result;
end $$;
revoke execute on function resolution_api(text,text,jsonb) from public,anon,authenticated;
do $$ begin
 if exists(select from pg_roles where rolname='service_role') then
   revoke execute on function resolution_operations(text,text,jsonb) from service_role;
   grant execute on function resolution_api(text,text,jsonb) to service_role;
 end if;
end $$;
