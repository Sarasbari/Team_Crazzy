-- M3 uses the released public issue as its grouping key. It never changes formal case state.
create table if not exists public.collective_staff (
  actor uuid, locality text, department text, duty text check(duty in ('moderator','officer','worker')),
  expires timestamptz not null, primary key(actor,locality,department,duty)
);
create table if not exists public.collective_entries (
  entry uuid primary key default gen_random_uuid(),
  issue uuid not null references public.issue_publications(issue_id) on delete cascade,
  author uuid not null,
  kind text not null check(kind in ('affected','observed','comment','photo','dispute','link','repair','progress','before','after')),
  state text not null check(state in ('active','withdrawn','pending','approved','denied','appealed','split')),
  receipt text references public.grievances(grievance_id),
  body text check(length(body)<=600), lang text check(lang in ('en','hi','mr')),
  translations jsonb not null default '{}', choice text, reason text, reviewer uuid,
  target uuid references public.collective_entries(entry) on delete set null,
  image bytea check(octet_length(image)<=524288),
  version integer not null default 1, created timestamptz not null default clock_timestamp(),
  changed timestamptz not null default clock_timestamp(),
  check(reviewer is distinct from author)
);
create unique index if not exists collective_one on public.collective_entries(issue,author,kind)
  where kind in ('observed','affected','repair');
create unique index if not exists collective_link on public.collective_entries(receipt)
  where kind='link' and state in ('pending','approved','appealed');
create index if not exists collective_list on public.collective_entries(issue,state,created);
create index if not exists collective_owner on public.collective_entries(author,changed);
create table if not exists public.collective_events (
  actor uuid, request uuid, entry uuid not null references public.collective_entries on delete cascade,
  action text not null, version integer not null, reason text, at_time timestamptz default clock_timestamp(),
  primary key(actor,request)
);
alter table public.collective_staff enable row level security;
alter table public.collective_entries enable row level security;
alter table public.collective_events enable row level security;
revoke all on public.collective_staff,public.collective_entries,public.collective_events from public,anon,authenticated;

-- Staff get only their assigned work, never an implicit residence assertion.
create or replace view public.collective_scope with (security_invoker=true) as
select i.issue_id as issue,i.grievance_id,c.locality,c.department_id as department,c.card
from public.issue_publications i join public.issue_candidates c using(grievance_id,revision)
where i.withdrawn_at is null and i.decision='release' and i.reviewer is not null
  and i.owner_id=c.citizen_id and (i.audience='local' or c.max_audience='public');

-- A saved receipt remains independent until the owner requests and an officer approves a link.
create or replace view public.collective_matches with (security_invoker=true) as
select s.issue,g.grievance_id as receipt,c.citizen_id as owner_id,g.status,g.due_at,
  abs(g.submission_date-root.submission_date) as days,
  case when g.embedding_model=root.embedding_model then 1-(g.embedding <=> root.embedding) end as similarity
from public.collective_scope s join public.grievances root on root.grievance_id=s.grievance_id
join public.grievances g on g.category_id=root.category_id and g.department_id=s.department
  and g.normalized_locality=s.locality and g.normalized_taluka=root.normalized_taluka
join public.citizen_cases c on c.grievance_id=g.grievance_id
where g.grievance_id<>root.grievance_id and not g.sensitive and not g.identity_hiding and g.data_origin='LIVE'
  and g.workflow_stage in ('HUMAN_ASSIGNED','AUTO_ASSIGNED','ACTION_PENDING','REVIEW_PENDING')
  and not exists(select from public.issue_publications other where other.grievance_id=g.grievance_id and other.withdrawn_at is null)
  and not exists(select from public.incident_members m where m.grievance_id=g.grievance_id and m.link_status='CONFIRMED');

create or replace view public.collective_current with (security_invoker=true) as
select e.*,s.locality,s.department,
  exists(select from public.residence_requests r join public.citizen_profiles p on p.owner_id=r.applicant
    where r.applicant=e.author and r.state='verified' and r.expires>now()
      and r.locality=s.locality and r.taluka='Nanded' and p.locality=r.locality and p.taluka=r.taluka) as resident
from public.collective_entries e join public.collective_scope s using(issue)
where (e.kind<>'link' or exists(select from public.collective_matches m
  where m.issue=e.issue and m.receipt=e.receipt and m.owner_id=e.author))
and (exists(select from public.discovery_visible(e.author,e.issue))
  or e.kind in ('before','after','progress'));

revoke all on public.collective_scope,public.collective_matches,public.collective_current from public,anon,authenticated;

create or replace function public.collective(p_actor uuid,p_input jsonb) returns jsonb
language plpgsql security invoker set search_path=public,pg_temp as $$
declare
  op text := p_input->>'op';
  key uuid := (p_input->>'issue')::uuid;
  req uuid := (p_input->>'request')::uuid;
  target_id uuid := (p_input->>'entry')::uuid;
  k text := p_input->>'kind';
  decision text := p_input->>'decision';
  why text := p_input->>'reason';
  scope collective_scope%rowtype;
  e collective_entries%rowtype;
  allowed boolean;
  duty_needed text;
  roles text[];
  output jsonb;
  threshold integer;
  enabled boolean := (p_input->>'enabled')::boolean;
  write_op boolean := op in ('respond','submit','review','appeal','retract');
begin
  if p_actor is null and op not in ('read','media') then return null; end if;
  if op='mine' then
    select coalesce(jsonb_agg(q.obj order by q.changed desc),'[]') into output from (
      select x.changed,jsonb_build_object('entry',x.entry,'issue',x.issue,'kind',x.kind,'state',x.state,
        'version',x.version,'reason',x.reason,'at',x.changed,'locality',x.locality,'choice',x.choice) as obj
      from collective_current x where x.state<>'withdrawn'
        and exists(select from discovery_visible(p_actor,x.issue)) and (
          x.author=p_actor or (
            (x.kind in ('progress','before','after') and x.state='approved'
              or x.kind='link' and x.state='split')
            and (exists(select from collective_current mine where mine.author=p_actor and mine.issue=x.issue
                 and ((mine.kind='affected' and mine.state='active') or (mine.kind='link' and mine.state='approved'))
                 and mine.created<=x.changed)
              or (x.kind<>'link' and exists(select from discovery_subscriptions f where
                f.actor=p_actor and f.kind='issue' and f.target=x.issue::text and f.alerts and f.since<=x.changed)))
          ))
      order by x.changed desc limit 50) q;
    return output;
  end if;
  if op='queue' then
    select coalesce(jsonb_agg(q.obj order by q.created),'[]') into output from (
      select x.created,jsonb_build_object('issue',x.issue,'entry',x.entry,'kind',x.kind,'version',x.version,
        'locality',x.locality,'state',x.state,'body',x.body,'lang',x.lang,'choice',x.choice,'at',x.created,
        'photo',x.image is not null,'receipt',x.receipt,'due',m.due_at,'caseStatus',m.status,
        'group',case when a.duty='officer' then (
          select jsonb_build_object('root',root.grievance_id,'oldest',least(root.submission_date,min(child.submission_date)),
            'due',least(root.due_at,min(child.due_at)),'cases',1+count(child.grievance_id),
            'affected',(select count(*) from collective_current z where z.issue=x.issue and z.kind='affected' and z.state='active'))
          from collective_scope sc join grievances root on root.grievance_id=sc.grievance_id
          left join collective_current l on l.issue=sc.issue and l.kind='link' and l.state='approved'
          left join grievances child on child.grievance_id=l.receipt
          where sc.issue=x.issue group by root.grievance_id) end,
        'target',x.target,'reason',x.reason,'burst',(select count(*)>=5 from collective_entries b
          where b.issue=x.issue and b.created between x.created-interval '1 minute' and x.created+interval '1 minute')) as obj
      from collective_current x left join collective_matches m on m.receipt=x.receipt and m.issue=x.issue
      join collective_staff a on a.actor=p_actor and a.department=x.department and a.locality=x.locality and a.expires>now()
       and a.duty=case when x.kind in ('comment','photo','dispute') then 'moderator' else 'officer' end
      where x.author<>p_actor and (x.state in ('pending','appealed') or
         (x.state='approved' and x.kind in ('comment','photo','link','before','after','progress')))
       and (x.state<>'appealed' or x.reviewer is distinct from p_actor)
      order by (x.state='approved'),x.created limit 50) q;
    return output;
  end if;
  if write_op then
    if req is null then return null; end if;
    -- Serialize writers per issue. Check replay after taking the lock.
    perform 1 from issue_publications where issue_id=key for update;
    if exists(select from collective_events where actor=p_actor and request=req) then
      return jsonb_build_object('ok',true);
    end if;
  end if;
  select * into scope from collective_scope where issue=key;
  if not found then return null; end if;
  allowed := exists(select from discovery_visible(p_actor,key));
  roles := array(select duty from collective_staff where actor=p_actor and locality=scope.locality
    and department=scope.department and expires>now());
  if not allowed and not (op in ('review','media','submit') and cardinality(roles)>0) then return null; end if;

  if op='read' then
    select minimum into threshold from discovery_threshold where pilot;
    with counts as (
      select count(*) filter(where kind='affected' and state='active') as affected,
        count(*) filter(where kind='observed' and state='active' and resident) as verified,
        count(*) filter(where kind='observed' and state='active' and not resident) as other,
        count(*) filter(where kind='link' and state='approved')+1 as linked,
        count(*) filter(where kind='repair' and choice='fixed' and state<>'withdrawn') as fixed,
        count(*) filter(where kind='repair' and choice='unresolved' and state<>'withdrawn') as unresolved,
        (select count(*) from discovery_subscriptions f where f.kind='issue' and f.target=key::text
          and exists(select from discovery_visible(f.actor,key))) as followers
      from collective_current where issue=key
    )
    select jsonb_build_object('counts',(select coalesce(jsonb_object_agg(a.key,a.value),'{}')
        from counts n cross join lateral jsonb_each(to_jsonb(n)) a where a.value::integer>=threshold),
      'roles',to_jsonb(roles),
      'actions',coalesce((select jsonb_object_agg(x.kind,x.choice) from collective_current x
          where x.issue=key and x.author=p_actor and x.kind in ('observed','affected','repair') and x.state<>'withdrawn'),'{}'),
      'matches',coalesce((select jsonb_agg(m.receipt) from (select receipt from collective_matches m
        where m.issue=key and m.owner_id=p_actor and not exists(select from collective_entries ex
          where ex.receipt=m.receipt and ex.state in ('pending','approved','appealed'))
        order by similarity desc nulls last,days,receipt limit 20) m),'[]'),
      'posts',coalesce((select jsonb_agg(p.obj order by p.created desc) from (
        select x.created,jsonb_build_object('entry',x.entry,'body',x.body,'lang',x.lang,'translations',x.translations,
          'kind',x.kind,'at',x.created,'photo',x.image is not null,'alias',left(x.entry::text,6),
          'verified',x.resident and x.kind in ('photo','comment')) obj
        from collective_current x where x.issue=key and x.state='approved' and x.kind in ('photo','comment','progress','before','after')
        order by x.created desc limit 50) p),'[]')) into output from counts;
    return output;
  end if;

  if op in ('review','media','appeal','retract') then
    select x.* into e from collective_entries x where x.issue=key and x.entry=target_id
      and exists(select from collective_current c where c.entry=x.entry);
    if not found then return null; end if;
    duty_needed:=case when e.kind in ('comment','photo','dispute') then 'moderator' else 'officer' end;
    if op='media' then
      if e.image is null or not ((allowed and e.state='approved') or
         (duty_needed=any(roles) and e.state in ('pending','appealed') and e.author<>p_actor)) then return null; end if;
      return jsonb_build_object('image',encode(e.image,'base64'));
    end if;
    if e.version is distinct from (p_input->>'version')::integer then return null; end if;
  end if;

  if op='respond' and allowed and k in ('affected','observed') and enabled is not null then
    insert into collective_entries as old(issue,author,kind,state,choice)
      values(key,p_actor,k,case when enabled then 'active' else 'withdrawn' end,'yes')
      on conflict(issue,author,kind) where kind in ('affected','observed','repair')
      do update set state=excluded.state,changed=clock_timestamp(),version=old.version+1
      where old.state<>excluded.state returning * into e;
    if not found then
      select * into e from collective_entries where issue=key and author=p_actor and kind=k;
    end if;
  elsif op='submit' then
    if k in ('before','after','progress') then
      if not ('worker'=any(roles) or 'officer'=any(roles)) then return null; end if;
    elsif not allowed or k not in ('repair','link','dispute','comment','photo') then return null;
    end if;
    if k='link' and not exists(select from collective_matches m where m.issue=key and m.owner_id=p_actor
      and m.receipt=p_input->>'receipt') then return null; end if;
    if k='repair' then
      if scope.card->>'status' not in ('Resolved','Closed') or not exists(select from collective_current x where
         x.issue=key and x.author=p_actor and x.kind='affected' and x.state='active') then return null; end if;
      if exists(select from collective_entries x where x.issue=key and x.author=p_actor and x.kind='repair') then
        return jsonb_build_object('ok',true);
      end if;
    end if;
    if k='dispute' and p_input->>'target' is not null and not exists(select from collective_current x
       where x.entry=(p_input->>'target')::uuid and x.issue=key and x.state='approved'
         and x.kind in ('comment','photo','progress','before','after')) then return null; end if;
    insert into collective_entries(issue,author,kind,state,body,choice,lang,image,receipt,target)
    values(key,p_actor,k,'pending',p_input->>'body',p_input->>'choice',p_input->>'lang',
      decode(p_input->>'image','base64'),p_input->>'receipt',(p_input->>'target')::uuid) returning * into e;
  elsif op='review' then
    if not duty_needed=any(roles) or e.author=p_actor or why is null or e.state='appealed' and e.reviewer=p_actor then return null; end if;
    if decision='approve' and p_input->'screened' is distinct from 'true'::jsonb then return null; end if;
    -- Keep obvious contact details and receipt identifiers out of approved content.
    if decision='approve' and e.kind in ('comment','photo','progress','before','after')
       and concat_ws(' ',e.body,(p_input->'translations')::text) ~* '(GRV-[0-9]{5,}|[[:alnum:]_.+-]+@[[:alnum:].-]+|https?://|([0-9][ .+-]*){10})'
       then return null; end if;
    if e.state='approved' then
      if not ((e.kind='link' and decision='split') or (e.kind in ('photo','comment','before','after','progress') and decision='remove')) then return null; end if;
    elsif e.state not in ('pending','appealed') then return null;
    elsif e.kind='repair' then
      if decision not in ('reopen','partial','new_incident','upheld') then return null; end if;
    elsif decision not in ('approve','deny') then return null;
    end if;
    update collective_entries set
      state=case when decision='split' then 'split' when decision in ('deny','remove') then 'denied' else 'approved' end,
      translations=case when decision='approve' and kind in ('photo','comment','progress','before','after')
        then coalesce(p_input->'translations','{}') else '{}' end,
      reason=case when kind='repair' then decision else why end,reviewer=p_actor,
      version=version+1,changed=clock_timestamp() where entry=e.entry returning * into e;
  elsif op='appeal' and allowed and e.author=p_actor and e.state='denied' then
    update collective_entries set state='appealed',changed=clock_timestamp(),version=version+1
      where entry=e.entry returning * into e;
  elsif op='retract' and allowed and e.author=p_actor and e.kind in ('comment','photo','dispute','link')
      and e.state in ('pending','appealed','approved') and not(e.kind='link' and e.state='approved') then
    update collective_entries set state='withdrawn',translations='{}',changed=clock_timestamp(),version=version+1
      where entry=e.entry returning * into e;
  else return null;
  end if;
  insert into collective_events(actor,request,entry,action,version,reason)
    values(p_actor,req,e.entry,coalesce(decision,op),e.version,why);
  -- Local response counts depend on expiring membership. Only compute those on read.
  if op='respond' and exists(select from issue_publications where issue_id=key and audience='public') then
    insert into discovery_counts(issue_id,affected,confirmations)
      select key,count(*) filter(where kind='affected'),count(*) filter(where kind='observed')
      from collective_current where issue=key and state='active'
    on conflict(issue_id) do update set affected=excluded.affected,confirmations=excluded.confirmations;
  end if;
  return jsonb_build_object('ok',true);
end $$;
revoke execute on function public.collective(uuid,jsonb) from public,anon,authenticated;
do $$ begin
  if exists(select from pg_roles where rolname='service_role') then
    grant select on public.collective_scope,public.collective_matches,public.collective_current,public.collective_staff to service_role;
    grant select,insert,update on public.collective_entries,public.discovery_counts to service_role;
    grant select,insert on public.collective_events to service_role;
    grant execute on function public.collective(uuid,jsonb) to service_role;
  end if;
end $$;
