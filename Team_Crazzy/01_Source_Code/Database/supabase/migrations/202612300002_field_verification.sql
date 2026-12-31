-- Field verification. Photo facts are recorded with the upload, compared with earlier
-- photos, and a doubtful case needs a human reason before it can be completed.
create table if not exists resolution_evidence(
  proof uuid primary key references resolution_proof on delete cascade,
  fingerprint bit(64),                 -- null when the picture is too plain to compare
  windows bit(64)[] not null default '{}', -- fingerprints of cut-outs, to catch crops
  latitude double precision check(latitude between -90 and 90),
  longitude double precision check(longitude between -180 and 180),
  accuracy double precision check(accuracy>=0),
  location_source text check(location_source in ('photo','device')),
  taken timestamptz,
  findings jsonb not null default '[]',
  recorded timestamptz not null default now()
);
create table if not exists resolution_evidence_ai(
  job uuid primary key references resolution_orders on delete cascade,
  proofs uuid[] not null, findings jsonb not null, summary text,
  created timestamptz not null default now()
);
create table if not exists resolution_evidence_decisions(
  id bigint generated always as identity primary key,
  job uuid not null references resolution_orders on delete cascade,
  proofs uuid[] not null, reviewer uuid not null references resolution_members,
  reason text not null check(length(trim(reason)) between 5 and 500),
  created timestamptz not null default now()
);
alter table resolution_evidence enable row level security;
alter table resolution_evidence_ai enable row level security;
alter table resolution_evidence_decisions enable row level security;
revoke all on resolution_evidence,resolution_evidence_ai,resolution_evidence_decisions from public,anon,authenticated;

create or replace function evidence_proofs(p_job uuid) returns uuid[]
language sql stable set search_path=public as $$
  select coalesce(array_agg(id order by id),'{}') from resolution_proof where job=p_job
$$;

create or replace function evidence_doubtful(p_job uuid) returns boolean
language sql stable set search_path=public as $$
  select exists(
    select from (
      select f.value from resolution_proof p join resolution_evidence e on e.proof=p.id,
        jsonb_array_elements(e.findings) f where p.job=p_job
      union all
      select f.value from resolution_evidence_ai a, jsonb_array_elements(a.findings) f
        where a.job=p_job and a.proofs=evidence_proofs(p_job)
    ) x where x.value->>'level' in ('suspicious','uncertain'))
$$;

create or replace function evidence_meters(a_lat float8,a_lng float8,b_lat float8,b_lng float8)
returns float8 language sql immutable as $$
  select 12742000*asin(least(1,sqrt(power(sin(radians(b_lat-a_lat)/2),2)
    +cos(radians(a_lat))*cos(radians(b_lat))*power(sin(radians(b_lng-a_lng)/2),2))))
$$;

create or replace function evidence_compare(p_proof uuid) returns jsonb
language plpgsql set search_path=public as $$
declare
  p resolution_proof; e resolution_evidence; found_items jsonb:='[]';
  other record; site record; filed timestamptz; meters float8; copied boolean:=false;
begin
  select * into strict p from resolution_proof where id=p_proof;
  select * into strict e from resolution_evidence where proof=p_proof;

  -- The same file: another case, the other side of this case, or the citizen's own photo.
  if exists(select from resolution_proof x where x.id<>p.id and x.checksum=p.checksum and x.job<>p.job) then
    found_items:=found_items||jsonb_build_object('code','REUSED_OTHER_CASE','level','suspicious'); copied:=true;
  end if;
  if exists(select from resolution_proof x where x.id<>p.id and x.checksum=p.checksum and x.job=p.job) then
    found_items:=found_items||jsonb_build_object('code','SAME_AS_OTHER_PHOTO','level','suspicious'); copied:=true;
  end if;
  if exists(select from resolution_site_reports s join resolution_cases c on c.report=s.report
      where c.job=p.job and s.checksum=p.checksum) then
    found_items:=found_items||jsonb_build_object('code','SAME_AS_CITIZEN_PHOTO','level','suspicious'); copied:=true;
  end if;

  if e.fingerprint is null then
    found_items:=found_items||jsonb_build_object('code','UNCLEAR_IMAGE','level','uncertain');
  elsif not copied then
    -- A before and after photo of one place look alike, so the same case uses tighter limits.
    for other in
      select x.fingerprint,x.windows,q.job from resolution_evidence x join resolution_proof q on q.id=x.proof
       where q.id<>p.id and x.fingerprint is not null
    loop
      if bit_count(e.fingerprint # other.fingerprint) <= (case when other.job=p.job then 2 else 6 end) then
        found_items:=found_items||jsonb_build_object('code',
          case when other.job=p.job then 'SAME_AS_OTHER_PHOTO' else 'SIMILAR_OTHER_CASE' end,'level','suspicious');
        copied:=true;
      elsif exists(select from unnest(other.windows) w where bit_count(e.fingerprint # w) <= case when other.job=p.job then 3 else 8 end)
         or exists(select from unnest(e.windows) w where bit_count(other.fingerprint # w) <= case when other.job=p.job then 3 else 8 end) then
        found_items:=found_items||jsonb_build_object('code','CROPPED_COPY','level','suspicious'); copied:=true;
      end if;
      exit when copied;
    end loop;
    if not copied then
      found_items:=found_items||jsonb_build_object('code','NO_COPY_FOUND','level','matched');
    end if;
  end if;

  select s.latitude,s.longitude into site from resolution_site_reports s join resolution_cases c on c.report=s.report
    where c.job=p.job and s.latitude is not null order by s.created limit 1;
  if e.latitude is null then
    found_items:=found_items||jsonb_build_object('code','LOCATION_MISSING','level','uncertain');
  elsif site.latitude is null then
    found_items:=found_items||jsonb_build_object('code','NO_COMPLAINT_PIN','level','uncertain');
  else
    meters:=evidence_meters(e.latitude,e.longitude,site.latitude,site.longitude);
    found_items:=found_items||case when meters>250+least(coalesce(e.accuracy,0),200)
      then jsonb_build_object('code','LOCATION_FAR','level','suspicious','meters',round(meters))
      else jsonb_build_object('code','LOCATION_MATCH','level','matched','meters',round(meters)) end;
  end if;

  select min(g.created_at) into filed from grievances g join resolution_cases c on c.report=g.grievance_id where c.job=p.job;
  found_items:=found_items||case
    when e.taken is null then jsonb_build_object('code','TIME_MISSING','level','uncertain')
    when e.taken<filed-interval '1 hour' then jsonb_build_object('code','TAKEN_BEFORE_COMPLAINT','level','suspicious')
    when e.taken>now()+interval '1 hour' then jsonb_build_object('code','TIME_IN_FUTURE','level','suspicious')
    else jsonb_build_object('code','TIME_AFTER_COMPLAINT','level','matched') end;
  return found_items;
end $$;

-- The upload and its facts are saved together or not at all.
create or replace function resolution_photo(p_auth text,p_input jsonb) returns jsonb
language plpgsql security definer set search_path=public as $$
declare
  r jsonb; facts jsonb:=coalesce(p_input->'evidence','{}'); pid uuid;
begin
  if p_input->>'action' is distinct from 'PHOTO' then raise check_violation; end if;
  r:=resolution_workspace(p_auth,'command',p_input-'evidence');
  select p.id into pid from resolution_proof p
    join resolution_cases c on c.job=p.job
    join resolution_sessions s on s.member=p.uploader and s.token=p_auth
    where c.report=p_input->>'report' and p.checksum=p_input->>'checksum' and p.kind=p_input->>'kind'
    order by p.created desc limit 1;
  if pid is null then return r; end if;
  insert into resolution_evidence(proof,fingerprint,windows,latitude,longitude,accuracy,location_source,taken)
    values(pid,(facts->>'fingerprint')::bit(64),
      array(select value::bit(64) from jsonb_array_elements_text(coalesce(facts->'windows','[]'))),
      (facts->>'latitude')::float8,(facts->>'longitude')::float8,(facts->>'accuracy')::float8,
      facts->>'locationSource',(facts->>'taken')::timestamptz)
    on conflict(proof) do nothing;
  if found then update resolution_evidence set findings=evidence_compare(pid) where proof=pid; end if;
  return r;
end $$;

create or replace function evidence_check(p_auth text,p_op text,p_input jsonb) returns jsonb
language plpgsql security definer set search_path=public as $$
declare
  m resolution_members; c resolution_cases; rid text:=p_input->>'report'; restricted boolean; ids uuid[];
  note text:=nullif(trim(p_input->>'reason'),''); uploader_person text;
begin
  select a.* into strict m from resolution_sessions s join resolution_members a on a.id=s.member
    where s.token=p_auth and s.expires>now() and a.active and a.valid_from<=now()
      and (a.valid_until is null or a.valid_until>now());
  if m.role not in ('officer','department') then raise insufficient_privilege; end if;
  select * into strict c from resolution_cases where report=rid and district=m.district;
  select sensitive or identity_hiding into strict restricted from grievances where grievance_id=rid;
  if restricted or (m.role='department' and c.department is distinct from m.department) then
    raise insufficient_privilege;
  end if;
  ids:=evidence_proofs(c.job);

  if p_op='view' then
    return jsonb_build_object(
      'role',m.role,'stage',c.stage,'doubtful',evidence_doubtful(c.job),
      'photos',(select coalesce(jsonb_agg(jsonb_build_object('id',p.id,'kind',p.kind,
          'checked',e.proof is not null,'taken',e.taken,'locationSource',e.location_source,
          'findings',coalesce(e.findings,'[]'::jsonb)) order by p.kind desc,p.created),'[]'::jsonb)
        from resolution_proof p left join resolution_evidence e on e.proof=p.id where p.job=c.job),
      'ai',(select jsonb_build_object('findings',findings,'summary',summary) from resolution_evidence_ai
        where job=c.job and proofs=ids),
      'decision',(select jsonb_build_object('reason',d.reason,'reviewer',x.person,'at',d.created)
        from resolution_evidence_decisions d join resolution_members x on x.id=d.reviewer
        where d.job=c.job and d.proofs=ids order by d.id desc limit 1));
  end if;

  if m.role<>'officer' then raise insufficient_privilege; end if;

  -- Read for the AI comparison only. It does not count as the officer opening a photo.
  if p_op='images' then
    insert into resolution_access(district,report,actor,activity) values(c.district,rid,m.person,'AI_COMPARISON');
    return jsonb_build_object(
      'complaint',(select complaint_text from grievances where grievance_id=rid),
      'citizen',(select photo from resolution_site_reports where report=rid),
      'photos',(select coalesce(jsonb_agg(jsonb_build_object('id',id,'kind',kind,'image',image) order by created),'[]'::jsonb)
        from resolution_proof where job=c.job));
  elsif p_op='ai' then
    insert into resolution_evidence_ai(job,proofs,findings,summary)
      values(c.job,array(select value::uuid from jsonb_array_elements_text(p_input->'proofs') order by 1),
        p_input->'findings',left(p_input->>'summary',600))
      on conflict(job) do update set proofs=excluded.proofs,findings=excluded.findings,
        summary=excluded.summary,created=now();
  elsif p_op='accept' then
    select proof_by into uploader_person from resolution_orders where id=c.job;
    if c.stage not in ('VERIFY','APPEAL') or note is null or uploader_person=m.person then raise check_violation; end if;
    insert into resolution_evidence_decisions(job,proofs,reviewer,reason) values(c.job,ids,m.id,note);
    insert into resolution_events(district,report,job,actor,action,stage,department)
      values(c.district,rid,c.job,m.id::text,'EVIDENCE_ACCEPTED',c.stage,c.department);
  else raise check_violation; end if;
  return '{}'::jsonb;
end $$;

-- Whichever path completes the work, doubtful evidence needs a recorded human reason.
create or replace function evidence_hold_case() returns trigger
language plpgsql set search_path=public as $$
begin
  if evidence_doubtful(new.job) and not exists(select from resolution_evidence_decisions
      where job=new.job and proofs=evidence_proofs(new.job)) then
    raise check_violation using message='Doubtful repair evidence needs an officer reason';
  end if;
  return new;
end $$;
drop trigger if exists evidence_hold on resolution_cases;
create trigger evidence_hold before update of stage on resolution_cases for each row
  when (new.stage='CLOSED' and old.stage in ('VERIFY','APPEAL') and new.outcome is distinct from 'UPHELD')
  execute function evidence_hold_case();

revoke execute on function evidence_proofs(uuid),evidence_doubtful(uuid),evidence_compare(uuid),
  resolution_photo(text,jsonb),evidence_check(text,text,jsonb),evidence_hold_case() from public,anon,authenticated;
do $$ begin
  if exists(select from pg_roles where rolname='service_role') then
    grant select on resolution_evidence,resolution_evidence_ai,resolution_evidence_decisions to service_role;
    grant execute on function resolution_photo(text,jsonb),evidence_check(text,text,jsonb) to service_role;
  end if;
end $$;
