-- Installed only in the disposable Paper City database. Use the same claim
-- protocol as the hosted analyze route, without exposing a public claim API.
create function paper_claim(p_key text,p_hash text,p_auth text,p_text text,p_category text,
  p_protected boolean,p_language text,p_claim uuid,p_taluka text)
returns jsonb language plpgsql as $$
declare r jsonb; g grievances; cat category_master;
begin
  select * into strict cat from category_master where category_id=p_category;
  r:=create_intake('paper:'||p_key,p_hash,jsonb_build_object(
    'complaint_text',p_text,'receipt_hash',p_auth,'language',p_language,
    'sensitive',p_protected or cat.sensitive or cat.identity_hiding,
    'broad_location_taluka',p_taluka,'normalized_taluka',p_taluka));
  select * into strict g from grievances where grievance_id=r->>'grievance_id'
    and receipt_hash=p_auth for update;
  if g.workflow_stage='ANALYZING' and g.updated_at>now()-interval '5 minutes' then
    raise exception 'Analysis already running';
  end if;
  if g.workflow_stage in ('ANALYSIS_PENDING','ANALYZING') then
    update grievances set data_origin='SYNTHETIC_DEMO',workflow_stage='ANALYZING',
      analysis_claim=p_claim where grievance_id=g.grievance_id;
    return jsonb_build_object('report',g.grievance_id,'claimed',true);
  end if;
  return jsonb_build_object('report',g.grievance_id,'claimed',false,
    'category',g.category_id,'fallback',g.decision_evidence->>'classification'='citizen_selected'
      or g.workflow_stage in ('FAILED_ANALYSIS','UNCLASSIFIED'));
end $$;
