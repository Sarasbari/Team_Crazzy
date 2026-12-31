alter table case_intake_private add column if not exists dialogue jsonb default '[]',
 add column if not exists assessments jsonb default '[]',
 add column if not exists resident uuid;

do $$ begin
 if to_regprocedure('public.workspace_before_dialogue(text,text,jsonb)') is null then
   alter function public.resolution_workspace(text,text,jsonb) rename to workspace_before_dialogue;
 end if;
end $$;
revoke execute on function workspace_before_dialogue(text,text,jsonb) from public,anon,authenticated;
create or replace function resolution_workspace(p_auth text,p_op text,p_input jsonb)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare r jsonb; rid text;
begin
 if p_op='evidence_notices' then
   return (select coalesce(jsonb_agg(jsonb_build_object('report',i.report,'checks',i.assessments) order by i.report desc),'[]')
    from case_intake_private i join grievances g on g.grievance_id=i.report
    where i.resident=(p_input->>'residentId')::uuid and not(g.sensitive or g.identity_hiding)
    and jsonb_array_length(i.assessments)>0);
 end if;
 r:=workspace_before_dialogue(p_auth,p_op,p_input-'dialogue'-'assessments');
 if p_op in ('finalize','enroll','demo_intake') and p_input->>'residentId' is not null then
   rid:=coalesce(r->>'report',p_input->>'report');
   update case_intake_private i set resident=(p_input->>'residentId')::uuid,
    dialogue=coalesce(p_input->'dialogue','[]'),assessments=coalesce(p_input->'assessments','[]')
    from grievances g where i.report=rid and i.resident is null and g.grievance_id=rid
    and g.receipt_hash=p_auth and not(g.sensitive or g.identity_hiding);
 elsif p_op='list' and r->>'role'='officer' then
   r:=jsonb_set(r,'{cases}',coalesce((select jsonb_agg(
    case when i.report is null then x else x||jsonb_build_object('dialogue',i.dialogue,'assessments',i.assessments) end order by n)
    from jsonb_array_elements(r->'cases') with ordinality q(x,n)
    left join case_intake_private i on i.report=x->>'report' and i.officer=(r->>'member')::uuid
      and x->>'protected'='false'),'[]'));
 end if;
 return r;
end $$;
revoke execute on function resolution_workspace(text,text,jsonb) from public,anon,authenticated;
do $$ begin
 if exists(select from pg_roles where rolname='service_role') then
  revoke execute on function workspace_before_dialogue(text,text,jsonb) from service_role;
  grant execute on function resolution_workspace(text,text,jsonb) to service_role;
 end if;
end $$;
