-- Locality and office are trusted grant attributes. Publishing grants never confer residence.
create table if not exists public.village_grants (
  actor uuid, taluka text, locality text, duty text check(duty in ('publish','moderate')),
  office text not null check(length(trim(office)) between 1 and 100), expires timestamptz not null,
  primary key(actor,taluka,locality,duty)
);
create table if not exists public.village_items (
  id uuid primary key, author uuid not null, taluka text not null, locality text not null,
  kind text not null check(kind in ('notice','meeting','scheme','project','poll','community')),
  office text, content jsonb not null, starts timestamptz not null, ends timestamptz not null,
  state text not null check(state in ('draft','published','pending','returned','denied','appealed','cancelled')),
  version integer not null default 1, changed timestamptz not null default clock_timestamp(),
  reviewer uuid, reason text, correction text,
  check(ends>starts), check(reviewer is distinct from author),
  check((kind='community')=(office is null))
);
create index if not exists village_area on public.village_items(taluka,locality,state,starts,ends);
create table if not exists public.village_history (
  item uuid references public.village_items, version integer, actor uuid not null,
  action text not null, snapshot jsonb not null, at_time timestamptz not null default clock_timestamp(),
  primary key(item,version)
);
create table if not exists public.village_bookmarks (
  actor uuid, item uuid references public.village_items, remind boolean not null,
  revision integer not null, primary key(actor,item)
);
create table if not exists public.village_ballots (
  item uuid references public.village_items, voter uuid, choice integer not null check(choice between 0 and 4),
  cast_at timestamptz not null default clock_timestamp(), primary key(item,voter)
);
do $$ declare tab text; begin
  foreach tab in array array['village_grants','village_items','village_history','village_bookmarks','village_ballots'] loop
    execute format('alter table public.%I enable row level security',tab);
    execute format('revoke all on public.%I from public,anon,authenticated',tab);
    if exists(select from pg_roles where rolname='service_role') then
      execute format('grant select on public.%I to service_role',tab);
    end if;
  end loop;
  if exists(select from pg_roles where rolname='service_role') then
    grant insert,update on public.village_items to service_role;
    grant insert on public.village_history,public.village_ballots to service_role;
    grant insert,update,delete on public.village_bookmarks to service_role;
  end if;
end $$;

create or replace function public.village_board(p_actor uuid,p_input jsonb) returns jsonb
language plpgsql security invoker set search_path=public,pg_temp as $$
declare
  op text:=p_input->>'op';
  district text:=p_input->>'taluka';
  area text:=p_input->>'locality';
  key uuid:=(p_input->>'id')::uuid;
  kind_in text:=p_input->>'kind';
  payload jsonb:=p_input->'content';
  start_at timestamptz:=(p_input->>'starts')::timestamptz;
  end_at timestamptz:=(p_input->>'ends')::timestamptz;
  expected integer:=(p_input->>'version')::integer;
  rec village_items%rowtype;
  issuer text;
  moderator boolean;
  resident boolean;
  minimum_count integer;
  month_start timestamptz:=date_trunc('month',now() at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata';
  result jsonb;
  destination text;
  reason_in text:=p_input->>'reason';
begin
  if p_actor is null and op<>'board' then return null; end if;
  if op='inbox' then
    -- Read-time delivery eliminates stale payloads and duplicate jobs. Never expose hidden community drafts.
    select coalesce(jsonb_agg(obj order by priority desc,changed desc),'[]') into result from (
      select i.changed, (i.version>b.revision) as priority,
        jsonb_build_object('id',i.id,'taluka',i.taluka,'locality',i.locality,'version',i.version,
          'title',case when i.state='published' then i.content->>'title' end,
          'correction',case when i.version>b.revision then i.correction end,
          'state',case when i.state='cancelled' then 'cancelled' when i.ends<=now() then 'expired'
            when i.version>b.revision then 'corrected'
            when b.remind and (i.content->>'event')::timestamptz between now() and now()+interval '1 hour'
              then 'reminder' else 'saved' end,'event',i.content->>'event') obj
      from village_bookmarks b join village_items i on i.id=b.item where b.actor=p_actor
        and i.state in ('published','cancelled') and i.starts<=now()
      order by priority desc,i.changed desc limit 100
    ) notices;
    return result;
  end if;
  if area is null and op='board' then
    select p.taluka,p.locality into district,area from citizen_profiles p where p.owner_id=p_actor;
  end if;
  select office into issuer from village_grants where actor=p_actor and taluka=district and locality=area
    and duty='publish' and expires>now();
  moderator:=exists(select from village_grants where actor=p_actor and taluka=district and locality=area
    and duty='moderate' and expires>now());
  resident:=exists(select from residence_requests r join citizen_profiles p on p.owner_id=r.applicant
    where r.applicant=p_actor and r.taluka=district and r.locality=area and r.state='verified'
      and r.expires>now() and p.locality=r.locality and p.taluka=r.taluka);
  select minimum into minimum_count from discovery_threshold where pilot;

  if op='board' then
    with scoped as materialized (
      select i.* from village_items i where i.taluka=district and i.locality=area
    ), visible as (
      select i.*,case when i.ends<=now() then 'expired' when i.correction is not null then 'corrected' else 'published' end as badge
      from scoped i where i.state='published' and i.starts<=now()
      order by (i.ends>now()) desc, (i.content->>'urgent'='true') desc nulls last, i.starts desc,i.id limit 100
    ), issues as (
      select g.status,g.due_at from discovery_visible(null) v join issue_publications x on x.issue_id=v.id
      join grievances g on g.grievance_id=x.grievance_id
      where v.card->>'locality'=area and v.card->>'taluka'=district and x.decided_at>=month_start
    )
    select jsonb_build_object('taluka',district,'locality',area,'office',issuer,'moderator',moderator,'verified',resident,
      'asOf',now(),'month',month_start,
      'stats',(select jsonb_build_object('reported',count(*),
        'active',count(*) filter(where status not in ('Resolved','Closed')),
        'overdue',count(*) filter(where status not in ('Resolved','Closed') and due_at<now()),
        'resolved',count(*) filter(where status in ('Resolved','Closed'))) from issues),
      'items',coalesce((select jsonb_agg(jsonb_build_object('id',v.id,'version',v.version,'kind',v.kind,'state',v.badge,
        'office',v.office,'content',v.content,'starts',v.starts,'ends',v.ends,'correction',v.correction,
        'updated',v.changed,'saved',b.item is not null,'remind',coalesce(b.remind,false),
        'voted',exists(select from village_ballots where item=v.id and voter=p_actor),
        'results',case when v.kind='poll' and v.ends<=now() and
          (select count(*) from village_ballots where item=v.id)>=minimum_count then
          (select jsonb_object_agg(t.choice,t.total) from (select choice,count(*) total from village_ballots
            where item=v.id group by choice having count(*)>=minimum_count) t) end)
        order by (v.ends>now()) desc,(v.content->>'urgent'='true') desc nulls last,v.starts desc,v.id)
        from visible v left join village_bookmarks b on b.item=v.id and b.actor=p_actor),'[]'),
      'work',coalesce((select jsonb_agg(w.obj order by w.changed desc) from (
        select i.changed,jsonb_build_object('id',i.id,'kind',i.kind,'version',i.version,'state',
          case when i.state='published' and i.starts>now() then 'scheduled'
               when i.state='published' and i.ends<=now() then 'expired' else i.state end,
          'office',i.office,'content',i.content,'starts',i.starts,'ends',i.ends,'reason',i.reason,
          'mine',i.author=p_actor,'correction',i.correction) obj from scoped i where
          (i.author=p_actor and (i.kind='community' or issuer=i.office)) or
          (moderator and i.kind='community' and i.author<>p_actor and
            (i.state='pending' or (i.state='appealed' and i.reviewer<>p_actor)))
        order by i.changed desc limit 100) w),'[]')) into result;
    return result;
  end if;

  if op='create' then
    if kind_in<>'community' and issuer is null then return null; end if;
    if end_at<=now() or start_at>=end_at then return null; end if;
    insert into village_items(id,author,taluka,locality,kind,office,content,starts,ends,state)
      values(key,p_actor,district,area,kind_in,case when kind_in<>'community' then issuer end,
        payload,start_at,end_at,case when kind_in='community' then 'pending' else 'draft' end)
      on conflict(id) do nothing returning * into rec;
    if not found then
      if exists(select from village_items i where i.id=key and i.author=p_actor and i.locality=area
        and i.taluka=district and i.content=payload and i.kind=kind_in)
        then return jsonb_build_object('id',key); end if;
      return null;
    end if;
  else
    select i.* into rec from village_items i where i.id=key and i.taluka=district and i.locality=area for update;
    if not found or rec.version is distinct from expected then return null; end if;
    if op='save' then
      if p_input->'saved'='false'::jsonb then
        delete from village_bookmarks where actor=p_actor and village_bookmarks.item=key;
      else
        if rec.state<>'published' or rec.starts>now() or rec.ends<=now() then return null; end if;
        if p_input->'remind'='true'::jsonb and (rec.content->>'event' is null or
           (rec.content->>'event')::timestamptz<=now()) then return null; end if;
        insert into village_bookmarks values(p_actor,key,(p_input->>'remind')::boolean,expected)
          on conflict on constraint village_bookmarks_pkey do update set remind=excluded.remind,revision=excluded.revision;
      end if;
      return jsonb_build_object('ok',true);
    elsif op='vote' then
      if rec.kind<>'poll' or not resident or rec.state<>'published' or rec.starts>now() or rec.ends<=now()
        or (p_input->>'choice')::int not between 0 and jsonb_array_length(rec.content->'options')-1 then return null; end if;
      insert into village_ballots values(key,p_actor,(p_input->>'choice')::int,clock_timestamp())
        on conflict do nothing;
      if not found then return null; end if;
      return jsonb_build_object('ok',true);
    elsif op='review' then
      if not moderator or rec.kind<>'community' or rec.author=p_actor or reason_in is null or
        not (rec.state='pending' or (rec.state='appealed' and rec.reviewer<>p_actor)) then return null; end if;
      destination:=p_input->>'decision';
      if destination not in ('published','returned','denied') or (destination='published' and
        (rec.ends<=now() or p_input->'screened' is distinct from 'true'::jsonb)) then return null; end if;
      rec.reviewer:=p_actor; rec.reason:=reason_in;
    elsif rec.author<>p_actor or rec.state='cancelled' or
          (rec.kind<>'community' and issuer is distinct from rec.office) then return null;
    elsif op='appeal' and rec.kind='community' and rec.state='denied' then
      destination:='appealed';
    elsif op='publish' and rec.state='draft' and rec.kind<>'community' and rec.ends>now()
        and p_input->'screened'='true'::jsonb then
      destination:='published';
    elsif op='cancel' and reason_in is not null then
      destination:='cancelled'; rec.correction:=reason_in;
    elsif op='edit' and kind_in=rec.kind and end_at>now() and start_at<end_at then
      if rec.kind='community' and rec.state in ('returned','published','denied') then
        destination:='pending'; rec.reason:=null; rec.reviewer:=null;
      elsif rec.kind<>'community' and rec.state='draft' then destination:='draft';
      elsif rec.kind not in ('community','poll') and rec.state='published' and reason_in is not null
        and rec.ends>now() and p_input->'screened'='true'::jsonb then
        if rec.starts<=now() then start_at:=rec.starts; end if;
        destination:='published'; rec.correction:=reason_in;
      else return null; end if;
      rec.content:=payload; rec.starts:=start_at; rec.ends:=end_at;
    else return null; end if;

    update village_items i set version=i.version+1,changed=clock_timestamp(),state=destination,
      starts=rec.starts,ends=rec.ends,content=rec.content,reviewer=rec.reviewer,
      reason=rec.reason,correction=rec.correction where i.id=key returning * into rec;
  end if;
  insert into village_history values(key,rec.version,p_actor,op,to_jsonb(rec),clock_timestamp());
  return jsonb_build_object('id',key,'version',rec.version);
end $$;
revoke execute on function public.village_board(uuid,jsonb) from public,anon,authenticated;
do $$ begin
  if exists(select from pg_roles where rolname='service_role') then
    grant execute on function public.village_board(uuid,jsonb) to service_role;
  end if;
end $$;
