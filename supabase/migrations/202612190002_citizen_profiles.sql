-- Nanded pilot. Only the API supplies the authenticated actor and validated locality.
create table if not exists public.citizen_profiles (
  owner_id uuid primary key,
  display_name text not null default '' check (length(display_name)<=60),
  taluka text,
  locality text,
  check ((taluka is null) = (locality is null))
);
create table if not exists public.residence_reviewers (
  reviewer uuid not null, taluka text not null, valid_until timestamptz not null,
  primary key(reviewer,taluka)
);
create table if not exists public.residence_requests (
  id uuid primary key default gen_random_uuid(),
  applicant uuid not null references public.citizen_profiles(owner_id) on delete cascade,
  taluka text not null, locality text not null,
  state text not null default 'pending' check (state in ('pending','verified','rejected','revoked','withdrawn')),
  submitted timestamptz not null default clock_timestamp(),
  decided timestamptz, expires timestamptz, reviewer uuid, reason text,
  check (reviewer is distinct from applicant),
  check (state <> 'verified' or expires is not null)
);
create index if not exists residence_history on public.residence_requests(applicant,submitted desc);
create index if not exists residence_queue on public.residence_requests(taluka,state,submitted);
create table if not exists public.residence_events (
  request_id uuid not null references public.residence_requests(id) on delete cascade,
  actor uuid not null, action text not null, reason text, occurred timestamptz not null default clock_timestamp()
);
do $$
declare tab text;
begin
  foreach tab in array array['citizen_profiles','residence_reviewers','residence_requests','residence_events'] loop
    execute format('alter table public.%I enable row level security',tab);
    execute format('revoke all on public.%I from public,anon,authenticated',tab);
  end loop;
  if to_regclass('auth.users') is not null and not exists (
    select 1 from pg_constraint where conrelid='public.citizen_profiles'::regclass and conname='citizen_profile_user_fk'
  ) then
    alter table public.citizen_profiles add constraint citizen_profile_user_fk foreign key(owner_id) references auth.users(id) on delete cascade;
  end if;
  if exists(select from pg_roles where rolname='service_role') then
    grant select,insert,update on public.citizen_profiles, public.residence_requests to service_role;
    grant insert on public.residence_events to service_role;
    grant select on public.residence_reviewers to service_role;
  end if;
end $$;

create or replace function public.citizen_account(p_actor uuid,p_input jsonb)
returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $$
declare
  op text := p_input->>'op';
  prof citizen_profiles;
  req residence_requests;
  decision text;
  queue jsonb;
begin
  if op='review' then
    select * into req from residence_requests where id=(p_input->>'id')::uuid for update;
    decision:=p_input->>'decision';
    if not found or req.applicant=p_actor or not exists (
      select from residence_reviewers where reviewer=p_actor and taluka=req.taluka and valid_until>now()
    ) then raise insufficient_privilege; end if;
    if not ((req.state='pending' and decision in ('verified','rejected')) or
            (req.state='verified' and req.expires>now() and decision='revoked'))
      then raise check_violation; end if;
    update residence_requests set state=decision, reviewer=p_actor, decided=now(),
      expires=case when decision='verified' then now()+interval '365 days' end,
      reason=p_input->>'reason' where id=req.id;
    insert into residence_events(request_id,actor,action,reason) values(req.id,p_actor,decision,p_input->>'reason');
  elsif op in ('profile','apply') then
    insert into citizen_profiles(owner_id) values(p_actor) on conflict do nothing;
    select * into strict prof from citizen_profiles where owner_id=p_actor for update;
    if op='profile' then
      if prof.taluka is distinct from p_input->>'taluka' or prof.locality is distinct from p_input->>'locality'
         or prof.display_name is distinct from p_input->>'name' then
        with old as (
          update residence_requests set state='withdrawn' where applicant=p_actor and state in ('pending','verified')
          returning id
        ) insert into residence_events(request_id,actor,action) select id,p_actor,'profile_changed' from old;
      end if;
      update citizen_profiles set display_name=p_input->>'name',taluka=p_input->>'taluka',locality=p_input->>'locality'
        where owner_id=p_actor;
    else
      if p_input->'consent' is distinct from 'true'::jsonb or prof.locality is null or prof.display_name='' or prof.locality is distinct from p_input->>'locality'
        or prof.taluka is distinct from p_input->>'taluka'
        or exists(select from residence_requests where applicant=p_actor
          and (state='pending' or (state='verified' and expires>now())))
        then raise check_violation; end if;
      insert into residence_requests(applicant,taluka,locality) values(p_actor,prof.taluka,prof.locality) returning * into req;
      insert into residence_events(request_id,actor,action) values(req.id,p_actor,'apply');
    end if;
  elsif op is distinct from 'read' then raise check_violation;
  end if;

  select * into prof from citizen_profiles where owner_id=p_actor;
  select * into req from residence_requests where applicant=p_actor and taluka=prof.taluka and locality=prof.locality
    and state<>'withdrawn' order by submitted desc limit 1;
  select coalesce(jsonb_agg(q order by q.submitted),'[]'::jsonb) into queue from (
    select r.id,r.taluka,r.locality,r.state,r.submitted,p.display_name as name
    from residence_requests r join citizen_profiles p on p.owner_id=r.applicant
    join residence_reviewers v on v.taluka=r.taluka and v.reviewer=p_actor and v.valid_until>now()
    where r.applicant<>p_actor and (r.state='pending' or (r.state='verified' and r.expires>now()))
    order by r.state,r.submitted limit 100
  ) q;
  return jsonb_build_object('name',coalesce(prof.display_name,''),'taluka',prof.taluka,'locality',prof.locality,
    'state',case when req.state='verified' and req.expires<=now() then 'expired' else coalesce(req.state,'none') end,
    'reference',req.id,'expires',req.expires,'reason',req.reason,'queue',queue);
end $$;
revoke execute on function public.citizen_account(uuid,jsonb) from public,anon,authenticated;
do $$ begin
  if exists(select from pg_roles where rolname='service_role') then
    grant execute on function public.citizen_account(uuid,jsonb) to service_role;
  end if;
end $$;
