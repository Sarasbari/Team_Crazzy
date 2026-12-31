-- Following a report from the WhatsApp chat: details added after filing, a star
-- rating after closure, and a notice when a department takes the report or work
-- starts. The private receipt code stays the citizen's only proof of ownership.

create table if not exists case_additions(
  id bigint generated always as identity primary key,
  report text not null references grievances(grievance_id) on delete cascade,
  note text check(note is null or length(note) between 1 and 500),
  -- JPEG as base64, stripped of location and camera data before it gets here.
  photo text check(photo is null or length(photo) <= 2000000),
  created timestamptz not null default now(),
  check(note is not null or photo is not null)
);
create index if not exists case_additions_report on case_additions(report);
create table if not exists case_ratings(
  report text primary key references grievances(grievance_id) on delete cascade,
  stars int not null check(stars between 1 and 5),
  created timestamptz not null default now()
);
alter table case_additions enable row level security;
alter table case_ratings enable row level security;
revoke all on case_additions, case_ratings from public, anon, authenticated;

create or replace function citizen_case_action(p_auth text, p_op text, p_input jsonb)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare
  g grievances; c resolution_cases; rid text := p_input->>'report';
  words text := nullif(btrim(p_input->>'note'), '');
  image text := nullif(p_input->>'photo', '');
  tel text := nullif(btrim(p_input->>'phone'), '');
  added bigint;
begin
  select * into g from grievances where grievance_id = rid and receipt_hash = p_auth for update;
  if not found then raise insufficient_privilege; end if;
  select * into c from resolution_cases where report = rid;

  if p_op = 'view' then
    return jsonb_build_object(
      'protected', case_protected(g),
      'category', case when not case_protected(g) then g.category_id end,
      'rating', (select stars from case_ratings where report = rid),
      'additions', (select count(*) from case_additions where report = rid));
  end if;

  if p_op = 'add' then
    -- Protected reports keep no extra text or files, and finished ones are closed.
    if case_protected(g) then raise insufficient_privilege; end if;
    if c.report is null or c.stage = 'CLOSED' then raise check_violation; end if;
    if (select count(*) from case_additions where report = rid) >= 20
       or (image is not null and
           (select count(*) from case_additions where report = rid and photo is not null) >= 5) then
      raise check_violation;
    end if;
    insert into case_additions(report, note, photo) values(rid, words, image) returning id into added;
    perform notify_officer(rid, 'CITIZEN_ADDED',
      'Grievance ' || rid || ': the citizen added details. Open the officer desk.',
      array['EMAIL'], 'addition:' || added);
    return jsonb_build_object('ok', true);
  end if;

  if p_op = 'rate' then
    if c.report is null or c.stage <> 'CLOSED' then raise check_violation; end if;
    insert into case_ratings(report, stars) values(rid, (p_input->>'stars')::int)
      on conflict(report) do update set stars = excluded.stars, created = now();
    return jsonb_build_object('ok', true);
  end if;

  if p_op = 'alerts' then
    -- Only the phone changes: an email given on the website stays as it was.
    if (p_input->>'on')::boolean then
      if case_protected(g) then raise insufficient_privilege; end if;
      if tel is null then raise check_violation; end if;
      insert into citizen_contacts(report, phone) values(rid, tel)
        on conflict(report) do update set phone = excluded.phone, consented = now();
    else
      update citizen_contacts set phone = null where report = rid;
      delete from citizen_contacts where report = rid and email is null and phone is null;
    end if;
    return jsonb_build_object('ok', true);
  end if;

  raise check_violation;
end $$;

-- Officers and departments see what was added, under the same access rules as
-- their case list, with contact details and the citizen's name removed.
create or replace function staff_case_additions(p_auth text, p_report text)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare r jsonb; g grievances;
begin
  r := resolution_workspace(p_auth, 'list',
    jsonb_build_object('filter', 'all', 'offset', 0, 'limit', 10, 'search', p_report));
  if coalesce(r->>'role', '') not in ('officer', 'department')
     or not exists(select from jsonb_array_elements(r->'cases') x where x->>'report' = p_report) then
    raise insufficient_privilege;
  end if;
  select * into strict g from grievances where grievance_id = p_report;
  if case_protected(g) then return jsonb_build_object('items', '[]'::jsonb); end if;
  return jsonb_build_object(
    'rating', (select stars from case_ratings where report = p_report),
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
          'id', a.id, 'note', citizen_safe_text(p_report, a.note), 'photo', a.photo, 'at', a.created)
        order by a.id)
      from case_additions a where a.report = p_report), '[]'::jsonb));
end $$;

-- A department taking the report and work starting are worth a message too.
-- Only for a phone that asked for updates; the sender withholds protected ones.
create or replace function notify_chat_progress() returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$
declare lang text; moment text; words text;
begin
  if not exists(select from citizen_contacts where report = new.report and phone is not null) then
    return new;
  end if;
  select language into lang from grievances where grievance_id = new.report;
  moment := case new.action when 'START' then 'WORK_STARTED' else 'DEPARTMENT_ASSIGNED' end;
  words := case
    when lang like 'mr%' then case moment
      when 'WORK_STARTED' then 'तक्रार {id} वर काम सुरू झाले आहे.'
      else 'तक्रार {id} विभागाकडे सोपवली आहे.' end
    when lang like 'hi%' then case moment
      when 'WORK_STARTED' then 'शिकायत {id} पर काम शुरू हो गया है।'
      else 'शिकायत {id} विभाग को सौंप दी गई है।' end
    else case moment
      when 'WORK_STARTED' then 'Work has started on grievance {id}.'
      else 'Grievance {id} has been assigned to a department.' end
  end;
  insert into citizen_messages(report, channel, kind, body, source)
    values(new.report, 'WHATSAPP', moment, replace(words, '{id}', new.report), 'chat:' || new.id)
    on conflict(report, channel, source) do nothing;
  return new;
end $$;
drop trigger if exists chat_progress_notice on resolution_events;
create trigger chat_progress_notice after insert on resolution_events for each row
  when (new.report is not null and new.action in ('ASSIGN', 'START'))
  execute function notify_chat_progress();

revoke execute on function citizen_case_action(text,text,jsonb), staff_case_additions(text,text),
  notify_chat_progress() from public, anon, authenticated;
do $$ begin
  if exists(select from pg_roles where rolname='service_role') then
    grant select on case_additions, case_ratings to service_role;
    grant execute on function citizen_case_action(text,text,jsonb), staff_case_additions(text,text)
      to service_role;
  end if;
end $$;
