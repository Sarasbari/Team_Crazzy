-- Count distinct confirmed incidents once. Never mix training and district cases.
create or replace function count_recurrences(p_id text,p_category text,p_date date,p_taluka text,p_locality text,p_sensitive boolean)
returns integer language sql stable security invoker set search_path=public as $$
  select count(distinct coalesce(m.incident_id,g.grievance_id))::int
  from grievances g left join incident_members m
    on m.grievance_id=g.grievance_id and m.link_status='CONFIRMED'
  where g.grievance_id<>p_id and g.category_id=p_category
    and g.submission_date between p_date-90 and p_date
    and g.data_origin=coalesce((select data_origin from grievances where grievance_id=p_id),'LIVE')
    and g.sensitive=p_sensitive and g.identity_hiding=p_sensitive
    and case when nullif(trim(p_locality),'') is not null then
      lower(g.normalized_locality)=lower(p_locality)
      and (p_taluka is null or lower(g.normalized_taluka)=lower(p_taluka))
      else lower(g.normalized_taluka)=lower(p_taluka) end
$$;
