-- No backfill. Both policy and reviewer grants start empty.
create table if not exists public.issue_policy (
  category_id text primary key references public.category_master,
  max_audience text not null check (max_audience in ('local','public'))
);
create table if not exists public.issue_reviewers (
  reviewer uuid not null, department_id text references public.departments,
  taluka text not null, valid_until timestamptz not null,
  primary key(reviewer, department_id, taluka)
);
create table if not exists public.issue_publications (
  issue_id uuid primary key default gen_random_uuid(),
  grievance_id text not null references public.grievances on delete cascade,
  owner_id uuid not null, audience text not null check (audience in ('local','public')),
  revision text not null, requested_at timestamptz not null default now(),
  decision text check (decision in ('release','hold')),
  decided_at timestamptz, reviewer uuid check (reviewer <> owner_id),
  withdrawn_at timestamptz
);
create unique index if not exists issue_current on public.issue_publications(grievance_id)
  where withdrawn_at is null;
create index if not exists issue_queue on public.issue_publications(requested_at,issue_id)
  where withdrawn_at is null and decision is null;

alter table public.issue_policy enable row level security;
alter table public.issue_reviewers enable row level security;
alter table public.issue_publications enable row level security;
revoke all on public.issue_policy,public.issue_reviewers,public.issue_publications from public,anon,authenticated;

-- Only structured, pilot-approved labels. Never copy a narrative or an arbitrary location.
-- A new row version invalidates both the owner's preview and the staff release.
create or replace view public.issue_candidates with (security_invoker=true) as
select g.grievance_id, c.citizen_id, g.department_id, g.normalized_taluka as taluka,
  g.normalized_locality as locality, p.max_audience,
  md5(concat_ws('-',g.xmin::text,m.xmin::text,p.xmin::text,c.xmin::text,
    (select count(*) from public.issue_publications old
      where old.grievance_id=g.grievance_id and old.withdrawn_at is not null))) as revision,
  jsonb_build_object('category',g.category_id,'department',g.department_id,
    'taluka',g.normalized_taluka,'locality',g.normalized_locality,'status',g.status) as card
from public.grievances g
join public.citizen_cases c using(grievance_id)
join public.category_master m using(category_id)
join public.issue_policy p using(category_id)
where g.data_origin='LIVE' and not g.sensitive and not g.identity_hiding
  and not m.sensitive and not m.identity_hiding
  and g.workflow_stage in ('AUTO_ASSIGNED','HUMAN_ASSIGNED','ACTION_PENDING')
  and g.department_id=m.responsible_department_id
  and (g.category_id,g.department_id) in (('C001','D001'),('C003','D002'),('C007','D003'))
  and g.normalized_taluka='Nanded'
  and g.normalized_locality in ('Vazirabad','Wazirabad','CIDCO','Shivaji Nagar','Taroda','Itwara')
  and not exists (select from public.incident_members i where i.grievance_id=g.grievance_id
    and i.link_status <> 'REJECTED');
revoke all on public.issue_candidates from public,anon,authenticated;

create or replace function public.publication_review(p_actor uuid, p_input jsonb)
returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $$
declare
  op text := p_input->>'op';
  receipt text := p_input->>'receipt';
  item uuid := (p_input->>'id')::uuid;
  candidate issue_candidates%rowtype;
  pub issue_publications%rowtype;
  result jsonb;
begin
  if op='read' then
    select c.card || jsonb_build_object('id',i.issue_id,'audience',i.audience,'published',i.decided_at)
      into result from issue_publications i join issue_candidates c using(grievance_id,revision)
      where i.issue_id=item and i.decision='release' and i.withdrawn_at is null
        and i.owner_id=c.citizen_id and i.reviewer is not null
        and ((i.audience='public' and c.max_audience='public') or (i.audience='local' and exists(
          select from residence_requests r join citizen_profiles h on h.owner_id=r.applicant
          where r.applicant=p_actor and r.state='verified' and r.expires>now()
            and r.taluka=c.taluka and r.locality=c.locality
            and h.taluka=c.taluka and h.locality=c.locality)));
    return result;
  end if;
  if p_actor is null then return null; end if;

  if op='queue' then
    select coalesce(jsonb_agg(q.entry order by q.requested_at,q.issue_id),'[]'::jsonb) into result
    from (
      select i.requested_at,i.issue_id,c.card || jsonb_build_object('id',i.issue_id,'audience',i.audience) as entry
      from issue_publications i join issue_candidates c using(grievance_id,revision)
      join issue_reviewers r on r.department_id=c.department_id and r.taluka=c.taluka
      where r.reviewer=p_actor and r.valid_until>now() and i.owner_id<>p_actor
        and i.owner_id=c.citizen_id and i.withdrawn_at is null and i.decision is null
      order by i.requested_at,i.issue_id limit 20
    ) q;
    return result;
  end if;

  if op in ('release','hold') then
    if op='release' and p_input->'screened' is distinct from 'true'::jsonb then return null; end if;
    update issue_publications i set decision=op,reviewer=p_actor,decided_at=now()
    from issue_candidates c join issue_reviewers r on r.department_id=c.department_id and r.taluka=c.taluka
    where i.issue_id=item and i.grievance_id=c.grievance_id and i.revision=c.revision
      and i.owner_id=c.citizen_id and i.owner_id<>p_actor and r.reviewer=p_actor and r.valid_until>now()
      and i.withdrawn_at is null and i.decision is null;
    if not found then return null; end if;
    return jsonb_build_object('state',op);
  end if;

  -- Withdrawal remains available even if the case was subsequently protected.
  if op='withdraw' then
    update issue_publications set withdrawn_at=coalesce(withdrawn_at,now())
      where issue_id=item and owner_id=p_actor;
    if not found then return null; end if;
    return jsonb_build_object('state','withdrawn');
  end if;
  if op not in ('preview','submit') or op is null then return null; end if;
  perform 1 from citizen_cases where grievance_id=receipt and citizen_id=p_actor for update;
  if not found then return null; end if;
  select * into candidate from issue_candidates where grievance_id=receipt and citizen_id=p_actor;
  select * into pub from issue_publications where grievance_id=receipt and owner_id=p_actor and withdrawn_at is null;
  if pub.issue_id is not null then
    return jsonb_build_object('id',pub.issue_id,'audience',pub.audience,'state',
      case when candidate.revision is distinct from pub.revision then 'stale'
        else coalesce(pub.decision,'pending') end);
  end if;
  if candidate.revision is null then return null; end if;
  if op='preview' then
    return candidate.card || jsonb_build_object('revision',candidate.revision,'maximum',candidate.max_audience);
  end if;
  if p_input->'consent' is distinct from 'true'::jsonb or candidate.revision is distinct from p_input->>'revision'
    or (candidate.max_audience='local' and p_input->>'audience'<>'local') then return null; end if;
  insert into issue_publications(grievance_id,owner_id,audience,revision)
    values(receipt,p_actor,p_input->>'audience',candidate.revision) returning issue_id into item;
  return jsonb_build_object('state','pending','id',item,'audience',p_input->>'audience');
end $$;
revoke execute on function public.publication_review(uuid,jsonb) from public,anon,authenticated;
do $$ begin
  if exists(select from pg_roles where rolname='service_role') then
    grant select on public.issue_policy,public.issue_reviewers,public.issue_candidates to service_role;
    grant select,insert,update on public.issue_publications to service_role;
    grant execute on function public.publication_review(uuid,jsonb) to service_role;
  end if;
end $$;
