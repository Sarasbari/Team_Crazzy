-- M5, scoped intelligence. Questions and notification text are never persisted here.
create table if not exists public.civic_preferences (
  actor uuid, taluka text, locality text, weekly boolean not null, nearby boolean not null,
  urgent boolean not null, desktop boolean not null, primary key(actor,taluka,locality)
);
create table if not exists public.civic_delivery (
  actor uuid, event_key text, channel text check(channel in ('inbox','desktop')),
  state text not null check(state in ('read','leased','retry','failed','sent')),
  lease uuid, attempts integer not null default 0, next_try timestamptz,
  primary key(actor,event_key,channel)
);
-- Administrator-vetted snapshots only. Import creates a draft using the registry UUID.
create table if not exists public.civic_project_register (
  id uuid primary key default gen_random_uuid(), taluka text not null, locality text not null,
  content jsonb not null, verified_by uuid not null, verified_at timestamptz not null default now(),
  valid_until timestamptz not null, check(valid_until>verified_at),
  check(content->>'source' like 'https://%' and content ? 'milestone' and content ? 'department')
);
alter table public.civic_preferences enable row level security;
alter table public.civic_delivery enable row level security;
alter table public.civic_project_register enable row level security;
revoke all on public.civic_preferences,public.civic_delivery,public.civic_project_register from public,anon,authenticated;

create or replace function public.civic_trends(district text,area text)
returns jsonb language sql stable security invoker set search_path=public,pg_temp as $$
  with bounds as (
    select now() as finish,now()-interval '7 days' as recent,now()-interval '14 days' as prior
  ), region as materialized (
    select v.id,v.card->>'locality' locality,v.card->>'category' category,p.decided_at as published,g.status,
      g.status not in ('Resolved','Closed') as active,g.due_at
    from discovery_visible(null) v join issue_publications p on p.issue_id=v.id
      join grievances g on g.grievance_id=p.grievance_id
    where v.card->>'taluka'=district and p.decided_at<=now()
  ), available as materialized (
    select * from region where locality=area
  ), backlog as (
    select locality,count(*) active,count(*) filter(where due_at<finish) overdue
    from region,bounds where active group by locality
    having count(*)>=(select minimum from discovery_threshold where pilot)
  ), topics as (
    select category,count(*) filter(where published>=recent) current_count,
      count(*) filter(where published<recent) previous_count
    from available,bounds where published>=prior group by category
  ), repairs as (
    select h.issue_id,count(*) n from issue_milestones h join available a on a.id=h.issue_id,bounds
    where h.happened>=recent and h.happened<=finish and h.status='Resolved' group by h.issue_id
  ), disputed as (
    select count(distinct x.issue) n from collective_current x join available a on a.id=x.issue,bounds
      where x.kind='dispute' and x.state='approved' and x.changed between recent and finish
  )
  select jsonb_build_object('from',recent,'previousFrom',prior,'asOf',finish,
    'total',(select count(*) from available),
    'backlog',coalesce((select jsonb_agg(to_jsonb(b) order by overdue desc,locality) from backlog b),'[]'),
    'active',(select count(*) from available where active),
    'overdue',(select count(*) from available where active and due_at<finish),
    'current',(select count(*) from available where published>=recent),
    'previous',(select count(*) from available where published>=prior and published<recent),
    'resolved',(select count(*) from repairs),
    'repeat',(select count(*) from repairs where n>1),
    'disputed',(select n from disputed where n>=(select minimum from discovery_threshold where pilot)),
    'topics',coalesce((select jsonb_agg(jsonb_build_object('category',category,'current',current_count,
      'previous',previous_count) order by current_count desc,category) from topics),'[]'::jsonb))
  from bounds
$$;

-- Keys include the region and event revision. Recompute from eligible sources on every read and lease.
create or replace function public.civic_events(viewer uuid)
returns table(event_key text,kind text,taluka text,locality text,happened timestamptz,
  payload jsonb,desktop boolean) language sql stable security invoker set search_path=public,pg_temp as $$
  with period as (
    select date_trunc('week',now() at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata' as monday,
      date_trunc('day',now() at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata' as today,
      extract(hour from now() at time zone 'Asia/Kolkata')::int as hour
  ), prefs as (
    select p.*,coalesce(d.quiet,false) quiet,coalesce(d.daily,false) daily
    from civic_preferences p left join discovery_preferences d on d.actor=p.actor where p.actor=viewer
  ), alerts as (
    select 'urgent/'||i.id||'/'||i.version as k,'urgent' as typ,p.taluka,p.locality,
      greatest(i.starts,i.changed) as at_time,jsonb_build_object('title',i.content->>'title','office',i.office,'id',i.id) as card,
      p.desktop as deliver
    from prefs p join village_items i using(taluka,locality)
    where p.urgent and i.kind='notice' and i.state='published' and i.content->'urgent'='true'::jsonb
      and i.starts<=now() and now()<i.ends
    union all
    select 'weekly/'||p.taluka||'/'||p.locality||'/'||extract(epoch from monday),'weekly',p.taluka,p.locality,
      monday+interval '8 hours',civic_trends(p.taluka,p.locality),
      p.desktop and (not quiet or hour between 8 and 21)
    from prefs p,period where weekly and now()>=monday+interval '8 hours'
    union all
    select 'nearby/'||p.taluka||'/'||p.locality||'/'||extract(epoch from today),'nearby',p.taluka,p.locality,
      today+interval '8 hours',jsonb_build_object('count',n.total),p.desktop and (not quiet or hour between 8 and 21)
    from prefs p,period cross join lateral (
      select count(*) total from discovery_visible(null) v
      where v.card->>'locality'=p.locality and v.card->>'taluka'=p.taluka
        and (v.card->>'published')::timestamptz>=today-interval '1 day'
        and (v.card->>'published')::timestamptz<today
    ) n where nearby and hour>=8 and n.total>0
    union all
    select 'notice/'||i.id||'/'||i.version,'notice',p.taluka,p.locality,greatest(i.starts,i.changed),
      jsonb_build_object('title',i.content->>'title','office',i.office,'id',i.id),p.desktop and (not quiet or hour between 8 and 21)
    from prefs p join village_items i using(taluka,locality) cross join period
    where p.nearby and i.kind in ('notice','meeting','scheme','project') and i.state='published'
      and i.starts<=now() and now()<i.ends and coalesce(i.content->'urgent','false')<>'true'
      and (not daily or greatest(i.starts,i.changed)<=today+interval '8 hours' and hour>=8)
  )
  select k,typ,a.taluka,a.locality,at_time,card,deliver from alerts a
$$;

create or replace function public.civic_intelligence(p_actor uuid,p_input jsonb)
returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $$
declare
  op text:=p_input->>'op';
  district text:=p_input->>'taluka';
  area text:=p_input->>'locality';
  key_in text:=p_input->>'key';
  record_id uuid:=(p_input->>'id')::uuid;
  project civic_project_register%rowtype;
  answer jsonb;
  event_row record;
  job civic_delivery%rowtype;
begin
  if p_actor is null and op not in ('sources','summary') then return null; end if;
  if op='receipt' then
    select jsonb_build_object('status',g.status,'department',g.department_id,'updated',g.updated_at,'due',g.due_at)
    into answer from citizen_cases c join grievances g using(grievance_id)
    join category_master m using(category_id)
    where c.citizen_id=p_actor and c.grievance_id=p_input->>'receipt'
      and not g.identity_hiding and not g.sensitive and not m.sensitive and not m.identity_hiding
      and g.workflow_stage not in ('ANALYSIS_PENDING','ANALYZING','FAILED_ANALYSIS');
    return answer;
  end if;
  if op in ('sources','summary') then
    with eligible as (
      select i.id,i.kind,i.office,i.content,i.correction,greatest(i.starts,i.changed) as updated,i.ends
      from village_items i where i.taluka=district and i.locality=area and i.state='published'
        and i.kind in ('notice','project','scheme','meeting') and i.office is not null
        and i.starts<=now() and now()<i.ends
      order by coalesce(i.content->'urgent','false') desc,greatest(i.starts,i.changed) desc,i.id limit 100
    )
    select jsonb_build_object('notices',coalesce(jsonb_agg(to_jsonb(eligible)),'[]'),
      'issues',case when op='sources' then coalesce((select jsonb_agg(q.card) from (
          select v.card from discovery_visible(p_actor) v
          where v.card->>'locality'=area and v.card->>'taluka'=district
          order by (v.card->>'updated')::timestamptz desc limit 50) q),'[]') else '[]' end,
      'trends',case when op='summary' then civic_trends(district,area) end,
      'preferences',(select jsonb_build_object('weekly',p.weekly,'nearby',p.nearby,'urgent',p.urgent,'desktop',p.desktop)
        from civic_preferences p where p.actor=p_actor and p.taluka=district and p.locality=area))
    into answer from eligible;
    return answer;
  end if;
  if op in ('register','import') then
    if not exists(select from village_grants where actor=p_actor and duty='publish' and expires>now()
      and taluka=district and locality=area) then return null; end if;
    if op='register' then
      select coalesce(jsonb_agg(to_jsonb(q)),'[]') into answer from (
        select r.id,r.content,r.verified_at,r.valid_until from civic_project_register r
        where r.taluka=district and r.locality=area and r.verified_at<=now() and r.valid_until>now()
          and r.verified_by<>p_actor and not exists(select from village_items i where i.id=r.id)
        order by r.verified_at desc limit 25) q;
      return answer;
    end if;
    select * into project from civic_project_register r where r.id=record_id and r.taluka=district and r.locality=area
      and r.verified_at<=now() and r.valid_until>now() and r.verified_by<>p_actor and r.content=p_input->'content';
    if not found then return null; end if;
    return village_board(p_actor,jsonb_build_object('op','create','kind','project','id',project.id,
      'taluka',district,'locality',area,'content',project.content,'starts',now(),'ends',project.valid_until));
  end if;
  if op='preferences' then
    insert into civic_preferences values(p_actor,district,area,(p_input->>'weekly')::boolean,
      (p_input->>'nearby')::boolean,(p_input->>'urgent')::boolean,(p_input->>'desktop')::boolean)
    on conflict on constraint civic_preferences_pkey do update set weekly=excluded.weekly,nearby=excluded.nearby,
      urgent=excluded.urgent,desktop=excluded.desktop;
    return jsonb_build_object('ok',true);
  end if;
  if op='inbox' then
    select coalesce(jsonb_agg(q.obj order by q.happened desc),'[]') into answer from (
      select e.happened,jsonb_build_object('key',e.event_key,'kind',e.kind,'taluka',e.taluka,'locality',e.locality,
        'at',e.happened,'payload',e.payload,'read',seen.state is not null,'failed',coalesce(d.state='failed',false)) obj
      from civic_events(p_actor) e
      left join civic_delivery seen on seen.actor=p_actor and seen.event_key=e.event_key and seen.channel='inbox'
      left join civic_delivery d on d.actor=p_actor and d.event_key=e.event_key and d.channel='desktop'
      order by e.happened desc limit 50) q;
    return answer;
  end if;
  if op='seen' then
    insert into civic_delivery(actor,event_key,channel,state)
      select p_actor,key_in,'inbox','read' from civic_events(p_actor) where event_key=key_in on conflict do nothing;
    return jsonb_build_object('ok',true);
  end if;
  if op='claim' then
    for event_row in select * from civic_events(p_actor) e where e.desktop and not exists(
      select from civic_delivery r where r.actor=p_actor and r.event_key=e.event_key and r.channel='inbox')
      order by (e.kind='urgent') desc,e.happened desc loop
      insert into civic_delivery as prior values(p_actor,event_row.event_key,'desktop','leased',gen_random_uuid(),1,now()+interval '2 minutes')
      on conflict on constraint civic_delivery_pkey do update set
        state=case when prior.attempts>=3 then 'failed' else 'leased' end,lease=gen_random_uuid(),
        attempts=prior.attempts+1,next_try=now()+interval '2 minutes'
      where prior.state in ('leased','retry') and prior.next_try<=now() returning * into job;
      if found and job.state='leased' then return jsonb_build_object('lease',job.lease,'key',job.event_key); end if;
    end loop;
    return '{}'::jsonb;
  end if;
  if op='ready' then
    return jsonb_build_object('ready',exists(
      select from civic_delivery d join civic_events(p_actor) e using(event_key)
      where d.actor=p_actor and d.channel='desktop' and d.state='leased' and d.next_try>now()
        and d.lease=(p_input->>'lease')::uuid and e.desktop
        and not exists(select from civic_delivery r where r.actor=p_actor and r.channel='inbox' and r.event_key=d.event_key)
    ));
  end if;
  if op='ack' then
    update civic_delivery set state=case when p_input->>'result'='sent' then 'sent'
      when attempts>=3 or p_input->>'result'='failed' then 'failed' else 'retry' end,
      next_try=now()+interval '1 minute'*attempts
      where actor=p_actor and channel='desktop' and state='leased' and lease=(p_input->>'lease')::uuid;
    return jsonb_build_object('ok',true);
  end if;
  return null;
end $$;
revoke execute on function public.civic_trends(text,text),public.civic_events(uuid),public.civic_intelligence(uuid,jsonb)
  from public,anon,authenticated;
do $$ begin
  if exists(select from pg_roles where rolname='service_role') then
    grant select on public.civic_project_register to service_role;
    grant select,insert,update on public.civic_preferences,public.civic_delivery to service_role;
    grant execute on function public.civic_trends(text,text),public.civic_events(uuid),public.civic_intelligence(uuid,jsonb)
      to service_role;
  end if;
end $$;
