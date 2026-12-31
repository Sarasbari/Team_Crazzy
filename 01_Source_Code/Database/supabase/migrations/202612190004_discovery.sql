-- Approved locality centres only. No device or complaint coordinates.
create table if not exists public.discovery_places (
  locality text primary key, lat numeric(5,2) not null check(lat between 18 and 20),
  lng numeric(5,2) not null check(lng between 76 and 79)
);
create index if not exists discovery_geo on public.discovery_places using gist(point(lng::float8,lat::float8));
-- Only policy-approved distinct counts, never participant identities. No threshold means no counts.
create table if not exists public.discovery_counts (
  issue_id uuid primary key references public.issue_publications on delete cascade,
  affected integer check(affected>=0), confirmations integer check(confirmations>=0)
);
create table if not exists public.discovery_threshold (
  pilot boolean primary key default true check(pilot),
  minimum integer not null check(minimum>=3)
);
create table if not exists public.discovery_preferences (
  actor uuid primary key, daily boolean not null, quiet boolean not null
);
alter table public.discovery_counts enable row level security;
alter table public.discovery_threshold enable row level security;
alter table public.discovery_preferences enable row level security;
revoke all on public.discovery_counts,public.discovery_threshold,public.discovery_preferences from public,anon,authenticated;
create table if not exists public.discovery_subscriptions (
  actor uuid not null, kind text not null check(kind in ('issue','area','category')),
  target text not null, alerts boolean not null, since timestamptz not null default clock_timestamp(),
  primary key(actor,kind,target)
);
create table if not exists public.discovery_seen (
  actor uuid not null, event text not null, primary key(actor,event)
);
create table if not exists public.issue_milestones (
  event uuid primary key default gen_random_uuid(), issue_id uuid not null references public.issue_publications on delete cascade,
  happened timestamptz not null default clock_timestamp(), status text not null
    check(status in ('Submitted','In Progress','Resolved','Closed'))
);
create index if not exists issue_history on public.issue_milestones(issue_id,happened);
alter table public.discovery_places enable row level security;
alter table public.discovery_subscriptions enable row level security;
alter table public.discovery_seen enable row level security;
alter table public.issue_milestones enable row level security;
revoke all on public.discovery_places,public.discovery_subscriptions,public.discovery_seen,public.issue_milestones
  from public,anon,authenticated;

-- Keep an approved projection only for a status transition on the exact reviewed source.
-- All other source edits retain the fail-closed revision check in issue_candidates.
create or replace function public.discovery_progress() returns trigger
language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare
  key uuid;
  before_revision text;
  progress text[] := array['status','updated_at','resolution_date','resolution_text','resolution_actor','ai_auto_closed'];
begin
  if tg_table_name='incident_members' then
    update public.issue_publications set revision='regrouped'
      where withdrawn_at is null and grievance_id=new.grievance_id and new.link_status<>'REJECTED';
    return new;
  end if;
  if old.status=new.status or not exists(select from public.issue_publications where grievance_id=new.grievance_id
    and decision='release' and withdrawn_at is null) then return new; end if;
  if (to_jsonb(old)-progress) is distinct from (to_jsonb(new)-progress) then return new; end if;

  select md5(concat_ws('-',old.xmin::text,m.xmin::text,p.xmin::text,c.xmin::text,
    (select count(*) from public.issue_publications x where x.grievance_id=new.grievance_id and x.withdrawn_at is not null)))
  into before_revision from public.category_master m join public.issue_policy p using(category_id)
    cross join public.citizen_cases c where m.category_id=new.category_id and c.grievance_id=new.grievance_id;
  update public.issue_publications i set revision=v.revision from public.issue_candidates v
    where i.grievance_id=new.grievance_id and v.grievance_id=i.grievance_id
      and i.revision=before_revision and i.withdrawn_at is null and i.decision='release'
    returning i.issue_id into key;
  if key is not null then
    insert into public.issue_milestones(issue_id,status) values(key,new.status);
  end if;
  return new;
end $$;
revoke execute on function public.discovery_progress() from public,anon,authenticated;
create or replace trigger discovery_progress after update of status on public.grievances
  for each row when (old.status is distinct from new.status) execute function public.discovery_progress();
create or replace trigger discovery_regroup after insert or update on public.incident_members
  for each row execute function public.discovery_progress();

-- A single audience check for feeds, detail, follow actions, maps, inbox and counts.
create or replace function public.discovery_visible(viewer uuid, wanted uuid default null)
returns table(id uuid, card jsonb) language sql stable security invoker set search_path=public,pg_temp as $$
  select i.issue_id, c.card || jsonb_strip_nulls(jsonb_build_object(
    'affected',case when n.affected>=t.minimum then n.affected end,
    'confirmations',case when n.confirmations>=t.minimum then n.confirmations end)) ||
    jsonb_build_object('id',i.issue_id,'published',i.decided_at,
    'audience',i.audience,'urgency',coalesce(g.priority,m.default_priority),
    'point',case when a.locality is not null then jsonb_build_array(a.lat,a.lng) end,
    'updated',coalesce((select max(h.happened) from issue_milestones h where h.issue_id=i.issue_id),i.decided_at))
  from issue_publications i join issue_candidates c using(grievance_id,revision)
    join grievances g using(grievance_id) join category_master m on m.category_id=g.category_id
    left join discovery_places a on a.locality=c.locality
    left join discovery_counts n on n.issue_id=i.issue_id
    left join discovery_threshold t on t.pilot
  where (wanted is null or i.issue_id=wanted) and i.decision='release' and i.withdrawn_at is null
    and i.owner_id=c.citizen_id and i.reviewer is not null
    and ((i.audience='public' and c.max_audience='public') or (i.audience='local' and exists(
      select from residence_requests r join citizen_profiles p on p.owner_id=r.applicant
      where r.applicant=viewer and r.state='verified' and r.expires>now()
      and r.taluka=c.taluka and r.locality=c.locality and p.taluka=c.taluka and p.locality=c.locality)))
$$;

-- Build notifications on read. Never copy content to a queue that can outlive consent.
create or replace function public.discovery_inbox(viewer uuid)
returns table(event text,happened timestamptz,payload jsonb)
language sql stable security invoker set search_path=public,pg_temp as $$
  with visible as materialized (select * from discovery_visible(viewer)),
  prefs as (select daily,quiet from discovery_preferences where actor=viewer),
  events as (
    select id, id::text as event,(card->>'published')::timestamptz as at_time,'published' as label from visible
    union all select issue_id,event::text,happened,status from issue_milestones
  )
  select e.event,e.at_time,jsonb_build_object('id',v.id,'category',v.card->'category',
    'locality',v.card->'locality','label',e.label)
  from visible v join events e using(id)
  where (not coalesce((select daily from prefs),false) or
    e.at_time at time zone 'Asia/Kolkata' < date_trunc('day',(now() at time zone 'Asia/Kolkata') - interval '8 hours')
      + interval '8 hours')
    and (not coalesce((select quiet from prefs),false) or
      extract(hour from now() at time zone 'Asia/Kolkata') between 8 and 21
      or e.at_time at time zone 'Asia/Kolkata' < date_trunc('day',(now() at time zone 'Asia/Kolkata') - interval '22 hours')
        + interval '22 hours')
    and exists (
    select from discovery_subscriptions s where s.actor=viewer and s.alerts and s.since<=e.at_time
      and ((kind='issue' and target=v.id::text) or (kind='area' and target=v.card->>'locality')
        or (kind='category' and target=v.card->>'category'))
  ) and not exists (select from discovery_subscriptions s where s.actor=viewer and s.kind='issue'
     and s.target=v.id::text and not s.alerts)
  union all
  select md5(concat_ws('-',g.grievance_id,g.status,g.department_id,g.workflow_stage,g.due_at::text,
    (g.due_at<now() and g.status not in ('Closed','Resolved'))::text)),
    case when g.due_at<now() and g.status not in ('Closed','Resolved') then greatest(g.updated_at,g.due_at) else g.updated_at end,
    jsonb_build_object('receipt',g.grievance_id,'label',case when g.due_at<now() and g.status not in ('Closed','Resolved')
      then 'overdue' else g.status end,'department',g.department_id,'due',g.due_at,'stage',g.workflow_stage)
  from citizen_cases c join grievances g using(grievance_id) where c.citizen_id=viewer
    and not g.identity_hiding and not g.sensitive and g.workflow_stage not in ('ANALYSIS_PENDING','ANALYZING','FAILED_ANALYSIS')
$$;

create or replace function public.discovery(p_actor uuid,p_input jsonb) returns jsonb
language plpgsql security invoker set search_path=public,pg_temp as $$
declare
  op text := p_input->>'op';
  item uuid := (p_input->>'id')::uuid;
  k text := p_input->>'kind';
  target_key text := p_input->>'target';
  result jsonb;
begin
  if op='detail' and item is not null then
    select v.card || jsonb_build_object('timeline',coalesce((select jsonb_agg(
      jsonb_build_object('at',h.happened,'status',h.status) order by h.happened,h.event)
      from issue_milestones h where h.issue_id=v.id),'[]'::jsonb))
      into result from discovery_visible(p_actor,item) v;
    return result;
  end if;
  if op='feed' then
    return jsonb_build_object(
      'home',(select locality from citizen_profiles where owner_id=p_actor and taluka='Nanded'),
      'daily',coalesce((select daily from discovery_preferences where actor=p_actor),false),
      'quiet',coalesce((select quiet from discovery_preferences where actor=p_actor),false),
      'subscriptions',coalesce((select jsonb_agg(jsonb_build_object('kind',kind,'target',target,'alerts',alerts))
        from discovery_subscriptions s where actor=p_actor and case when kind='issue' then exists(
          select from discovery_visible(p_actor,s.target::uuid)) else true end),'[]'::jsonb),
      'cards',coalesce((select jsonb_agg(card) from discovery_visible(p_actor)),'[]'::jsonb),
      'unread',(select count(*) from discovery_inbox(p_actor) e where p_actor is not null and not exists(
        select from discovery_seen r where r.actor=p_actor and r.event=e.event)));
  end if;
  if p_actor is null then return null; end if;
  if op='preferences' then
    insert into discovery_preferences values(p_actor,(p_input->>'daily')::boolean,(p_input->>'quiet')::boolean)
    on conflict(actor) do update set daily=excluded.daily,quiet=excluded.quiet;
    return jsonb_build_object('ok',true);
  end if;
  if op='subscribe' then
    if p_input->'enabled'='false'::jsonb then
      delete from discovery_subscriptions where actor=p_actor and kind=k and target=target_key;
    else
      if k='issue' and not exists(select from discovery_visible(p_actor,target_key::uuid)) then return null; end if;
      insert into discovery_subscriptions as s(actor,kind,target,alerts)
        values(p_actor,k,target_key,(p_input->>'alerts')::boolean)
        on conflict(actor,kind,target) do update set alerts=excluded.alerts,
          since=case when excluded.alerts and not s.alerts then clock_timestamp() else s.since end;
    end if;
    return jsonb_build_object('ok',true);
  end if;
  if op='seen' then
    insert into discovery_seen(actor,event)
      select p_actor,event from discovery_inbox(p_actor) where event=p_input->>'event' on conflict do nothing;
    return jsonb_build_object('ok',true);
  end if;
  if op='inbox' then
    select coalesce(jsonb_agg(row.entry order by row.happened desc,row.event desc),'[]'::jsonb) into result
    from (select e.event,e.happened,e.payload || jsonb_build_object('event',e.event,'at',e.happened,
        'seen',r.actor is not null) as entry from discovery_inbox(p_actor) e
      left join discovery_seen r on r.event=e.event and r.actor=p_actor
      where p_input->>'after' is null or (e.happened,e.event)<((p_input->>'after')::timestamptz,p_input->>'event')
      order by e.happened desc,e.event desc limit 21) row;
    return result;
  end if;
  return null;
end $$;

revoke execute on function public.discovery_visible(uuid,uuid),public.discovery_inbox(uuid),public.discovery(uuid,jsonb)
  from public,anon,authenticated;
do $$ begin
  if exists(select from pg_roles where rolname='service_role') then
    grant select on public.discovery_places,public.issue_milestones to service_role;
    grant select on public.discovery_counts,public.discovery_threshold to service_role;
    grant select,insert,update on public.discovery_preferences to service_role;
    grant select,insert,update,delete on public.discovery_subscriptions,public.discovery_seen to service_role;
    grant execute on function public.discovery_visible(uuid,uuid),public.discovery_inbox(uuid),public.discovery(uuid,jsonb)
      to service_role;
  end if;
end $$;
