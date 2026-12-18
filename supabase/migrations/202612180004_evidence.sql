-- Opt-in controls. No schedule, period or approved locations are inferred.
create table if not exists resolution_sites(
 district text, department text references departments(department_id), site text,
 reference text not null, approved_by uuid not null references resolution_members,
 active boolean not null default true, primary key(district,department,site),
 check (site=lower(trim(site)) and length(reference)>0)
);
create table if not exists resolution_evidence_policy(
 district text primary key, retention_days int check(retention_days>=1),
 require_registered_site boolean not null default false, approved_reference text not null check(length(approved_reference)>0)
);
create table if not exists resolution_erasure_log(
 proof uuid primary key, job uuid not null references resolution_orders, checksum text not null,
 policy_reference text not null, erased_at timestamptz not null default now()
);
alter table resolution_orders add column if not exists site_reference text;
alter table resolution_orders add column if not exists evidence_hold boolean not null default false;
alter table resolution_sites enable row level security;
alter table resolution_evidence_policy enable row level security;
alter table resolution_erasure_log enable row level security;
revoke all on resolution_sites,resolution_evidence_policy,resolution_erasure_log from public,anon,authenticated;

create or replace function resolution_site_check() returns trigger
language plpgsql security definer set search_path=public as $$
begin
 if new.site is not null and exists(select from resolution_evidence_policy
   where district=new.district and require_registered_site) then
   select s.reference into new.site_reference from resolution_sites s join resolution_members a on a.id=s.approved_by
    where s.active and s.district=new.district and s.department=new.department and s.site=new.site
     and a.district=s.district and a.role='admin';
   if not found then raise check_violation; end if;
 end if;
 return new;
end $$;
drop trigger if exists resolution_site_validation on resolution_orders;
create trigger resolution_site_validation before insert on resolution_orders for each row execute function resolution_site_check();

-- No-argument calls are previews. A hold, unresolved appeal, active successor
-- review or pending inspection keeps all versions of shared proof.
create or replace function resolution_expire_evidence(apply_changes boolean default false)
returns integer language plpgsql security definer set search_path=public as $$
declare item record; affected integer:=0;
begin
 for item in
   select p.id,p.job,p.checksum,pol.approved_reference from resolution_proof p
    join resolution_orders j on j.id=p.job join resolution_evidence_policy pol on pol.district=j.district
    where pol.retention_days is not null and not j.evidence_hold and not j.disputed and j.verified is not null
      and exists(select from resolution_cases where job=j.id)
      and not exists(select from resolution_cases where job=j.id and
        (stage<>'CLOSED' or closed_at is null or closed_at+make_interval(days=>pol.retention_days)>now()))
      and not exists(select from resolution_checks where job=j.id and outcome is null)
      and not exists(select from resolution_orders s where s.predecessor=j.id and (s.verified is null or s.disputed))
    order by j.id,p.id for update of j,p skip locked
 loop
   affected:=affected+1;
   if apply_changes then
     insert into resolution_erasure_log(proof,job,checksum,policy_reference)
      values(item.id,item.job,item.checksum,item.approved_reference);
     delete from resolution_proof where id=item.id;
   end if;
 end loop;
 return affected;
end $$;
revoke execute on function resolution_site_check(),resolution_expire_evidence(boolean) from public,anon,authenticated;
do $$ begin
 if exists(select from pg_roles where rolname='service_role') then
   revoke execute on function resolution_expire_evidence(boolean) from service_role;
   revoke update,delete,truncate on resolution_events,resolution_erasure_log,resolution_task_history from service_role;
 end if;
end $$;
