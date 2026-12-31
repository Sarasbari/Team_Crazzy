-- Private account index. Only the API supplies the verified Supabase user UUID.
create table if not exists public.citizen_cases (
  grievance_id text primary key references public.grievances(grievance_id) on delete cascade,
  citizen_id uuid not null,
  linked_at timestamptz not null default now()
);
create index if not exists citizen_cases_owner on public.citizen_cases(citizen_id, grievance_id);
alter table public.citizen_cases enable row level security;
revoke all on public.citizen_cases from public, anon, authenticated;

-- Local integration databases do not install Supabase Auth.
do $$
begin
  if to_regclass('auth.users') is not null and not exists (
    select 1 from pg_constraint where conrelid='public.citizen_cases'::regclass and conname='citizen_cases_user_fk'
  ) then
    alter table public.citizen_cases add constraint citizen_cases_user_fk
      foreign key (citizen_id) references auth.users(id) on delete cascade;
  end if;
end $$;

create or replace function public.save_citizen_case(p_owner uuid, p_case text, p_digest text)
returns boolean language sql security invoker set search_path = public, pg_temp as $$
  with saved as (
    insert into public.citizen_cases as c (grievance_id, citizen_id)
    select g.grievance_id, p_owner from public.grievances g
    where g.grievance_id=p_case and g.receipt_hash=p_digest
      and not g.sensitive and not g.identity_hiding
      and g.workflow_stage not in ('ANALYSIS_PENDING','ANALYZING','FAILED_ANALYSIS')
    on conflict (grievance_id) do update set citizen_id=excluded.citizen_id
      where c.citizen_id=excluded.citizen_id
    returning 1
  ) select exists(select 1 from saved)
$$;

create or replace function public.list_citizen_cases(p_owner uuid, p_after text)
returns table (case_id text, case_status text, filed date)
language sql stable security invoker set search_path = public, pg_temp as $$
  select g.grievance_id, g.status, g.submission_date
  from public.citizen_cases c join public.grievances g using (grievance_id)
  where c.citizen_id=p_owner and not g.sensitive and not g.identity_hiding
    and g.workflow_stage not in ('ANALYSIS_PENDING','ANALYZING','FAILED_ANALYSIS')
    and (p_after is null or g.grievance_id < p_after)
  order by g.grievance_id desc limit 21
$$;

revoke execute on function public.save_citizen_case(uuid,text,text), public.list_citizen_cases(uuid,text)
  from public, anon, authenticated;
do $$
begin
  if exists(select from pg_roles where rolname='service_role') then
    grant select, insert, update on public.citizen_cases to service_role;
    grant execute on function public.save_citizen_case(uuid,text,text), public.list_citizen_cases(uuid,text) to service_role;
  end if;
end $$;
