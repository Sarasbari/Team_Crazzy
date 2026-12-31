-- Organizer rule: open cases are decided again on each policy update.
-- Citizen reports are filed as LIVE, so they join the re-check list by themselves.
-- History rows are inserted as SYNTHETIC_DEMO and stay as they were filed.
create or replace function policy_recheck_new() returns trigger
language plpgsql set search_path=public as $$
begin
  if new.data_origin='LIVE' then
    insert into policy_cases(report,reevaluate) values(new.grievance_id,true)
      on conflict(report) do update set reevaluate=true;
  end if;
  return new;
end $$;
drop trigger if exists policy_recheck on grievances;
create trigger policy_recheck after insert on grievances
  for each row execute function policy_recheck_new();

-- Citizen reports that were already open before this migration.
insert into policy_cases(report,reevaluate)
  select grievance_id,true from grievances where data_origin='LIVE' and status in ('Submitted','In Progress')
  on conflict(report) do update set reevaluate=true;

revoke execute on function policy_recheck_new() from public,anon,authenticated;
