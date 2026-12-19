-- Keep the existing state machine as the authority for every transition.
create table if not exists resolution_access (
 id bigint generated always as identity primary key, district text not null,
 report text not null, actor text not null, activity text not null,
 proof uuid, happened timestamptz not null default now()
);
create index if not exists resolution_access_history on resolution_access(district,id desc);
create table if not exists resolution_release (
 report text references resolution_cases, cycle int, proof uuid references resolution_proof on delete cascade,
 reviewer uuid references resolution_members, reviewed timestamptz default now(),
 primary key(report,cycle,proof)
);
alter table resolution_access enable row level security;
alter table resolution_release enable row level security;
revoke all on resolution_access,resolution_release from public,anon,authenticated;
alter table resolution_site_reports add column if not exists captured timestamptz;
alter table resolution_proof add column if not exists captured timestamptz;
create index if not exists resolution_geo on resolution_site_reports(latitude,longitude);
create index if not exists resolution_case_district on resolution_cases(district,department,stage);

create or replace function resolution_workspace(p_auth text,p_op text,p_input jsonb)
returns jsonb language plpgsql security definer set search_path=public as $$
declare
 r jsonb; m resolution_members; c resolution_cases; rid text:=p_input->>'report';
 photo resolution_proof; pid uuid; item jsonb; extras jsonb; entries jsonb:='[]';
begin
 if p_op='finalize' then
   r:=resolution_finalize(p_auth,p_input);
 elsif p_op='comparison' then
   r:=resolution_api(p_auth,'track',jsonb_build_object('report',rid));
 else
   r:=resolution_api(p_auth,p_op,p_input);
 end if;
 if p_op in ('enroll','finalize','demo_intake') and r->>'siteSaved'='true' then
   update resolution_site_reports set captured=(p_input#>>'{siteProof,capturedAt}')::timestamptz
    where report=r->>'report' and created=now() and captured is null;
 end if;
 if p_op in ('track','comparison') then
   select * into strict c from resolution_cases where report=rid;
   if p_op='track' then
     return r||jsonb_build_object('due',(select due_at from grievances where grievance_id=rid),
       'comparison',not (r->>'protected')::boolean and c.stage in ('RESPONSE','CLOSED') and
       exists(select from resolution_release where report=rid and cycle=c.cycle)
       and exists(select from resolution_orders where id=c.job and not disputed)
       and not exists(select from resolution_cases where job=c.job and report<>rid));
   end if;
   if (r->>'protected')::boolean or c.stage not in ('RESPONSE','CLOSED') or
      not exists(select from resolution_orders where id=c.job and not disputed) or
      exists(select from resolution_cases where job=c.job and report<>rid) then raise insufficient_privilege; end if;
   select jsonb_agg(jsonb_build_object('kind',p.kind,'image',p.image,'at',coalesce(p.captured,p.created)) order by p.kind desc)
     into extras from resolution_release a join resolution_proof p on p.id=a.proof
     where a.report=rid and a.cycle=c.cycle and p.job=c.job;
   if extras is null then raise insufficient_privilege; end if;
   insert into resolution_access(district,report,actor,activity) values(c.district,rid,'Citizen','COMPARISON');
   return jsonb_build_object('photos',extras);
 end if;
 if p_op not in ('site_view','image','list','command') then return r; end if;
 select a.* into strict m from resolution_members a join resolution_sessions s on s.member=a.id
   where s.token=p_auth and s.expires>now() and a.active and a.valid_from<=now()
    and (a.valid_until is null or a.valid_until>now());
 if p_op in ('site_view','image') then
   insert into resolution_access(district,report,actor,activity,proof)
    values(m.district,rid,m.person,upper(p_op),(p_input->>'image')::uuid);
   if p_op='site_view' then
     return r||coalesce((select jsonb_build_object('capturedAt',captured,'checksum',checksum)
       from resolution_site_reports where report=rid),'{}'::jsonb);
   end if;
   return r||(select jsonb_build_object('capturedAt',coalesce(captured,created),'shareable',captured is not null and not exists(select from resolution_cases other where other.job=resolution_proof.job and other.report<>rid),'checksum',checksum)
     from resolution_proof where id=(p_input->>'image')::uuid);
 end if;
 if p_op='command' then
   select * into strict c from resolution_cases where report=rid;
   if p_input->>'action'='PHOTO' then
     update resolution_proof set captured=(p_input->>'capturedAt')::timestamptz
       where job=c.job and uploader=m.id and created=now() and checksum=p_input->>'checksum';
   elsif p_input->>'action'='VERIFY' and p_input?'release' then
     if m.role<>'officer' or c.stage<>'RESPONSE' or exists(select from grievances where grievance_id=rid and (sensitive or identity_hiding))
       or exists(select from resolution_cases where job=c.job and report<>rid) then raise insufficient_privilege; end if;
     for pid in select value::uuid from jsonb_array_elements_text(p_input->'release') loop
       select * into strict photo from resolution_proof where id=pid and job=c.job;
       if photo.captured is null or not exists(select from resolution_access where proof=pid and report=rid and actor=m.person and activity='IMAGE')
         then raise insufficient_privilege; end if;
       insert into resolution_release(report,cycle,proof,reviewer) values(rid,c.cycle,pid,m.id) on conflict do nothing;
       if found then insert into resolution_access(district,report,actor,activity,proof) values(m.district,rid,m.person,'RELEASE',pid); end if;
     end loop;
   end if;
   return r;
 end if;

 if m.role in ('officer','department','worker') then
   select jsonb_agg(to_jsonb(z)) into extras from (
     select x.report,x.stage,g.due_at due,x.escalated,g.priority,
       case when x.stage in ('DISPUTED','APPEAL','BLOCKED','MISROUTED') then 1
            when x.escalated then 2 when g.due_at<now() then 3
            when g.due_at<=now()+interval '24 hours' then 4 else 5 end urgency
     from resolution_cases x join grievances g on g.grievance_id=x.report
       left join resolution_orders o on o.id=x.job
     where x.district=m.district and x.stage<>'CLOSED' and (m.clearance or not (g.sensitive or g.identity_hiding))
       and (m.role='officer' or (x.department=m.department and
         (m.role='department' or (o.worker=m.id and x.stage in ('ALLOCATED','STARTED','RETURNED','BLOCKED','QUALITY')))))
     order by urgency,g.due_at,x.report limit 5) z;
   r:=r||jsonb_build_object('focus',extras);
 end if;
 if m.role='admin' then
   return r||jsonb_build_object('performance',(select jsonb_agg(to_jsonb(z)) from (
     select coalesce(x.department,'Routing') unit,count(*) total,count(*) filter(where stage='CLOSED') closed,
       count(*) filter(where stage<>'CLOSED' and g.due_at<now()) overdue,
       count(*) filter(where origin is not null) repeats,
       mode() within group(order by stage) filter(where stage<>'CLOSED') bottleneck
     from resolution_cases x join grievances g on g.grievance_id=x.report where x.district=m.district
     group by x.department order by overdue desc,total desc) z),
     'access',(select jsonb_agg(to_jsonb(z)) from (
       select actor,activity,happened,report from resolution_access where district=m.district order by id desc limit 40) z));
 elsif m.role='department' then
   return r||jsonb_build_object('loads',(select jsonb_object_agg(w.id,
      (select count(distinct x.job) from resolution_cases x join resolution_orders o on o.id=x.job
        where o.worker=w.id and x.stage in ('ALLOCATED','STARTED','BLOCKED','RETURNED','QUALITY'))+
      (select count(*) from resolution_tasks u where u.worker=w.id and u.state<>'APPROVED'))
     from resolution_members w where w.district=m.district and w.department=m.department and w.role='worker'
       and w.active and w.valid_from<=now() and (w.valid_until is null or w.valid_until>now())));
 elsif m.role='officer' then
   for item in select value from jsonb_array_elements(r->'cases') loop
     if item->>'hasSite'='true' then
       select jsonb_agg(z) into extras from (
         select x.report,x.stage,round(6371000*acos(least(1.0,greatest(-1.0,
           sin(radians(a.latitude))*sin(radians(b.latitude))+cos(radians(a.latitude))*cos(radians(b.latitude))*cos(radians(a.longitude-b.longitude)))))) meters
         from resolution_site_reports a join resolution_site_reports b on b.report<>a.report
           and b.latitude between a.latitude-.003 and a.latitude+.003 and b.longitude between a.longitude-.004 and a.longitude+.004
         join resolution_cases x on x.report=b.report join grievances g on g.grievance_id=x.report
         where a.report=item->>'report' and x.district=m.district and not g.sensitive and not g.identity_hiding
          and g.category_id=item->>'category' and x.stage<>'CLOSED' order by meters limit 5) z where z.meters<=250;
       item:=item||jsonb_build_object('nearby',extras);
     end if;
     entries:=entries||jsonb_build_array(item);
   end loop;
   return r||jsonb_build_object('cases',entries,'hotspots',(select jsonb_agg(to_jsonb(z)) from (
     select round(s.latitude::numeric,2) lat,round(s.longitude::numeric,2) lng,count(*) n
     from resolution_site_reports s join resolution_cases x using(report) join grievances g on g.grievance_id=x.report
     where x.district=m.district and not g.sensitive and not g.identity_hiding and s.latitude is not null and x.stage<>'CLOSED'
     group by 1,2 having count(*)>=2 order by 3 desc limit 12) z));
 end if;
 return r;
end $$;
revoke execute on function resolution_workspace(text,text,jsonb) from public,anon,authenticated;
do $$ begin
 if exists(select from pg_roles where rolname='service_role') then
   grant execute on function resolution_workspace(text,text,jsonb) to service_role;
 end if;
end $$;
