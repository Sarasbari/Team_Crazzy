-- Citizen-confirmed category when analysis is skipped or unavailable.
-- Lock the owned draft and commit routing and consented evidence together.
create or replace function resolution_finalize(p_auth text,p_input jsonb)
returns jsonb language plpgsql security definer set search_path=public as $$
declare g grievances; cat category_master;
begin
 select * into strict g from grievances
 where grievance_id=p_input->>'report' and receipt_hash=p_auth for update;
 if g.category_id is null then
   if g.workflow_stage not in ('ANALYSIS_PENDING','FAILED_ANALYSIS','UNCLASSIFIED')
     or g.status <> 'Submitted' or g.department_id is not null or g.analysis_claim is not null
     then raise check_violation; end if;
   select * into strict cat from category_master where category_id=p_input->>'category';
   update grievances set category_id=cat.category_id,category=cat.category,subcategory=cat.subcategory,
     sensitive=g.sensitive or cat.sensitive,
     identity_hiding=g.sensitive or cat.sensitive or cat.identity_hiding,
     priority=cat.default_priority,sla_days=cat.sla_days,
     due_at=g.created_at+make_interval(days=>cat.sla_days),workflow_stage='REVIEW_PENDING',
     decision_evidence=jsonb_build_object('classification','citizen_selected')
     where grievance_id=g.grievance_id;
 elsif g.category_id is distinct from p_input->>'category' then
   raise check_violation;
 end if;
 return resolution_api(p_auth,'enroll',p_input-'category') ||
   (select jsonb_build_object('protected',identity_hiding or sensitive)
    from grievances where grievance_id=g.grievance_id);
end $$;
revoke execute on function resolution_finalize(text,jsonb) from public,anon,authenticated;
do $$ begin
 if exists(select from pg_roles where rolname='service_role') then
   grant execute on function resolution_finalize(text,jsonb) to service_role;
 end if;
end $$;
