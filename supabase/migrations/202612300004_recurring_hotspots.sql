-- Recurring hotspots: the reports an officer may compare, and the officer's decision on each pattern.
-- The grouping itself is in src/lib/engines/hotspots.ts. Nothing here creates work on its own.

create table if not exists hotspot_reviews(
  key text primary key,
  reports text[] not null,
  decision text not null check(decision in ('APPROVED','DISMISSED')),
  department text references departments(department_id),
  due date,
  reason text not null check(length(reason) between 5 and 500),
  reviewer uuid not null references resolution_members,
  created timestamptz not null default now(),
  check(decision<>'APPROVED' or (department is not null and due is not null))
);
alter table hotspot_reviews enable row level security;
revoke all on hotspot_reviews from public,anon,authenticated;

create or replace function hotspot_check(p_auth text,p_op text,p_input jsonb) returns jsonb
language plpgsql security definer set search_path=public as $$
declare
  m resolution_members; note text:=nullif(btrim(p_input->>'reason'),'');
begin
  select a.* into strict m from resolution_sessions s join resolution_members a on a.id=s.member
    where s.token=p_auth and s.expires>now() and a.active and a.valid_from<=now()
      and (a.valid_until is null or a.valid_until>now());
  if m.role<>'officer' then raise insufficient_privilege; end if;

  if p_op='decide' then
    if note is null or (p_input->>'decision'='APPROVED' and (p_input->>'due')::date<current_date) then
      raise check_violation;
    end if;
    -- The first decision on a set of cases stands; repeating it changes nothing.
    insert into hotspot_reviews(key,reports,decision,department,due,reason,reviewer)
      values(p_input->>'key',array(select jsonb_array_elements_text(p_input->'reports')),p_input->>'decision',
        case when p_input->>'decision'='APPROVED' then p_input->>'department' end,
        case when p_input->>'decision'='APPROVED' then (p_input->>'due')::date end,note,m.id)
      on conflict(key) do nothing;
  elsif p_op<>'list' then
    raise check_violation;
  end if;

  -- Protected reports are never compared, whatever the reader's clearance.
  return jsonb_build_object(
    'reports',coalesce((select jsonb_agg(jsonb_build_object(
        'report',g.grievance_id,'category',g.category_id,'categoryName',coalesce(k.subcategory,g.category_id),
        'taluka',g.normalized_taluka,'locality',g.normalized_locality,'origin',g.data_origin,
        'filed',g.submission_date,'repaired',g.resolution_date,
        'incident',(select min(i.incident_id) from incident_members i
          where i.grievance_id=g.grievance_id and i.link_status='CONFIRMED')))
      from grievances g
      left join category_master k on k.category_id=g.category_id
      left join resolution_cases c on c.report=g.grievance_id
      where g.category_id is not null and not g.sensitive and not g.identity_hiding
        and nullif(btrim(g.normalized_locality),'') is not null
        and nullif(btrim(g.normalized_taluka),'') is not null
        and (c.district is null or c.district=m.district)),'[]'::jsonb),
    'departments',(select jsonb_agg(jsonb_build_object('id',department_id,'name',department_name) order by department_id)
      from departments),
    'reviews',coalesce((select jsonb_agg(jsonb_build_object('key',r.key,'decision',r.decision,'department',r.department,
        'due',r.due,'reason',r.reason,'reviewer',x.person,'at',r.created))
      from hotspot_reviews r join resolution_members x on x.id=r.reviewer where x.district=m.district),'[]'::jsonb));
end $$;

revoke execute on function hotspot_check(text,text,jsonb) from public,anon,authenticated;
do $$ begin
  if exists(select from pg_roles where rolname='service_role') then
    grant select on hotspot_reviews to service_role;
    grant execute on function hotspot_check(text,text,jsonb) to service_role;
  end if;
end $$;

-- A repeat is a problem that was repaired and then reported again.
-- Several reports of one unrepaired problem, or repaired together, count once or not at all.
create or replace function count_recurrences(p_id text,p_category text,p_date date,p_taluka text,p_locality text,p_sensitive boolean)
returns integer language sql stable security invoker set search_path=public as $$
  with earlier as (
    select min(g.submission_date) as filed, max(g.resolution_date) as repaired
    from grievances g left join incident_members m
      on m.grievance_id=g.grievance_id and m.link_status='CONFIRMED'
    where g.grievance_id<>p_id and g.category_id=p_category
      and g.submission_date between p_date-90 and p_date
      and g.data_origin=coalesce((select data_origin from grievances where grievance_id=p_id),'LIVE')
      and g.sensitive=p_sensitive and g.identity_hiding=p_sensitive
      and case when nullif(trim(p_locality),'') is not null then
        lower(g.normalized_locality)=lower(p_locality)
        and (p_taluka is null or lower(g.normalized_taluka)=lower(p_taluka))
        else lower(g.normalized_taluka)=lower(p_taluka) end
    group by coalesce(m.incident_id,g.grievance_id)
  ), ordered as (
    select filed, max(repaired) over (order by filed,repaired rows between unbounded preceding and 1 preceding) as before
    from earlier where repaired<p_date
  )
  select count(*)::int from ordered where before is null or filed>before
$$;
