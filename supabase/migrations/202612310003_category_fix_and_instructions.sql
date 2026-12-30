-- An officer can correct a wrong category while routing a case, and staff who do
-- the work can read the instructions and rework reasons that led to it.

do $$ begin
 if to_regprocedure('public.workspace_before_category(text,text,jsonb)') is null then
   alter function public.resolution_workspace(text,text,jsonb) rename to workspace_before_category;
 end if;
end $$;
revoke execute on function workspace_before_category(text,text,jsonb) from public,anon,authenticated;

create or replace function resolution_workspace(p_auth text,p_op text,p_input jsonb)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare
  r jsonb; g grievances; cat category_master; days integer; stage_now text;
  rid text:=p_input->>'report';
begin
  -- The correction runs before the assignment, in the same transaction: if the
  -- wrapped call refuses the actor, the revision or the input, it is undone too.
  if p_op='command' and p_input->>'action'='ASSIGN' and p_input ? 'category' then
    select * into strict g from grievances where grievance_id=rid for update;
    if g.category_id is distinct from p_input->>'category' then
      select * into strict cat from category_master where category_id=p_input->>'category';
      select stage into strict stage_now from resolution_cases where report=rid for update;
      -- Protected categories are never entered or left this way.
      if stage_now not in ('ROUTING','MISROUTED') or nullif(btrim(p_input->>'note'),'') is null
         or g.sensitive or g.identity_hiding or cat.sensitive or cat.identity_hiding then
        raise check_violation;
      end if;
      days:=coalesce((policy_category(cat.category_id)->>'slaDays')::int,cat.sla_days);
      perform set_config('nivaran.resolution',rid,true);
      update grievances set category_id=cat.category_id,category=cat.category,subcategory=cat.subcategory,
        priority=cat.default_priority,sla_days=days,
        due_at=((submission_date+days)+(created_at at time zone 'Asia/Kolkata')::time) at time zone 'Asia/Kolkata',
        decision_evidence=coalesce(decision_evidence,'{}'::jsonb)||jsonb_build_object('category_correction',
          jsonb_build_object('from',g.category_id,'to',cat.category_id,'at',now()))
        where grievance_id=rid;
      perform set_config('nivaran.resolution','',true);
    end if;
  end if;

  r:=workspace_before_category(p_auth,p_op,p_input);
  if p_op<>'list' or coalesce(r->>'role','') not in ('officer','department','worker') then return r; end if;

  -- Latest staff instructions per case. A later step without a note no longer hides them.
  return jsonb_set(r,'{cases}',coalesce((select jsonb_agg(
    case when x->>'protected' is distinct from 'false' then x
    else x||jsonb_build_object('instructions',coalesce((
      select jsonb_agg(jsonb_build_object('action',e.action,'note',e.reason,'at',e.created) order by e.id desc)
      from (select id,action,reason,created from resolution_events
        where report=x->>'report' and nullif(btrim(reason),'') is not null
          and action in ('ASSIGN','ALLOCATE','REWORK','REINSPECT','SEND_BACK')
        order by id desc limit 5) e),'[]'::jsonb)) end order by n)
    from jsonb_array_elements(r->'cases') with ordinality q(x,n)),'[]'::jsonb));
end $$;
revoke execute on function resolution_workspace(text,text,jsonb) from public,anon,authenticated;
do $$ begin
 if exists(select from pg_roles where rolname='service_role') then
  revoke execute on function workspace_before_category(text,text,jsonb) from service_role;
  grant execute on function resolution_workspace(text,text,jsonb) to service_role;
 end if;
end $$;
