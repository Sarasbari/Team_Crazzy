-- Staff work on the problem, not the person. No staff role receives a citizen's
-- name, profile photo or contact details. Citizens still see their own, and
-- photos of the problem are unchanged.

-- Free text without phone numbers, emails, ID numbers or the citizen's own
-- registered name. A name typed in another script than the profile's, or a
-- relative's name, is not found. \u0900-\u097F is Devanagari, less the dandas.
create or replace function citizen_safe_text(p_report text, p_text text)
returns text language plpgsql stable security definer set search_path=public,pg_temp as $$
declare
  cleaned text := p_text;
  part text;
  letter constant text := '[[:alnum:]\u0900-\u0963\u0966-\u097F]';
  digit constant text := '[0-9\u0966-\u096F]';
begin
  if cleaned is null then return null; end if;
  cleaned := regexp_replace(cleaned, '[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}', '[REDACTED_EMAIL]', 'g');
  -- Phones first: "+91" plus ten digits would otherwise read as a twelve-digit ID.
  cleaned := regexp_replace(cleaned, '(?<![0-9\u0966-\u096F-])(?:(?:\+?91|0)[\s-]?)?[6-9\u096C-\u096F](?:[\s-]?'
    || digit || '){9}(?!' || digit || ')', '[REDACTED_PHONE]', 'g');
  cleaned := regexp_replace(cleaned, '(?<!' || digit || ')' || digit || '{4}[\s-]?' || digit || '{4}[\s-]?'
    || digit || '{4}(?!' || digit || ')', '[REDACTED_ID]', 'g');
  for part in
    select btrim(n) from citizen_profiles p,
      unnest(array[concat_ws(' ', p.display_name, p.surname)]
        || regexp_split_to_array(concat_ws(' ', p.display_name, p.surname), '\s+')
        || array[p.display_name, p.surname]) n
    where p.owner_id in (
        select resident from case_intake_private where report = p_report
        union select citizen_id from citizen_cases where grievance_id = p_report)
      and length(btrim(n)) >= 2
    group by 1
    order by length(btrim(n)) desc -- the full name goes first, as one mark
  loop
    cleaned := regexp_replace(cleaned,
      '(?<!' || letter || ')' || regexp_replace(part, '([^[:alnum:][:space:]])', '\\\1', 'g') || '(?!' || letter || ')',
      '[NAME]', 'gi');
  end loop;
  return cleaned;
end $$;

-- The same for server routes: [{report, text}] in, the cleaned texts out in order.
create or replace function citizen_safe_texts(p_items jsonb)
returns jsonb language sql stable security definer set search_path=public,pg_temp as $$
  select coalesce(jsonb_agg(coalesce(citizen_safe_text(x->>'report', x->>'text'), '') order by n), '[]'::jsonb)
  from jsonb_array_elements(p_items) with ordinality q(x, n)
$$;

-- New cases keep no copy of the citizen's name or face.
create or replace function case_intake_hide_identity() returns trigger
language plpgsql set search_path=public,pg_temp as $$
begin
  new.reporter := null;
  new.portrait := null;
  return new;
end $$;
drop trigger if exists case_intake_hide_identity on case_intake_private;
create trigger case_intake_hide_identity before insert on case_intake_private
  for each row execute function case_intake_hide_identity();

-- Departments are notified of the problem, not of who reported it.
create or replace function outbox_hide_identity() returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$
begin
  if new.payload->>'complaint_text' is not null then
    new.payload := jsonb_set(new.payload, '{complaint_text}',
      to_jsonb(citizen_safe_text(new.grievance_id, new.payload->>'complaint_text')));
  end if;
  return new;
end $$;
drop trigger if exists outbox_hide_identity on notification_outbox;
create trigger outbox_hide_identity before insert on notification_outbox
  for each row execute function outbox_hide_identity();

-- The audited reveal of a protected complaint stays, without the citizen's name.
create or replace function reveal_identity(p_id text,p_reason text,p_key text)
returns jsonb language plpgsql security invoker set search_path=public as $$
declare g grievances; a action_logs;
begin
  if coalesce(length(trim(p_reason)),0) not between 5 and 500 then raise check_violation; end if;
  select * into strict g from grievances where grievance_id=p_id for update;
  if p_key is not null then
    perform pg_advisory_xact_lock(hashtext(p_key));
    select * into a from action_logs where idempotency_key=p_key;
    if found and (a.grievance_id<>p_id or a.actor<>'HUMAN_OFFICER' or a.action<>'IDENTITY_UNMASKED'
      or a.arguments->>'reason' is distinct from p_reason or a.arguments->>'revision' is distinct from g.updated_at::text)
    then raise unique_violation; end if;
  end if;
  if a.id is null then
    insert into action_logs(grievance_id,actor,action,arguments,result,idempotency_key)
    values(p_id,'HUMAN_OFFICER','IDENTITY_UNMASKED',jsonb_build_object('reason',p_reason,'revision',g.updated_at::text),
      jsonb_build_object('revealed',true,'identity_hiding',g.identity_hiding),p_key) returning * into a;
  end if;
  return jsonb_build_object('grievance_id',p_id,
    'complaint_text',citizen_safe_text(p_id,g.complaint_text),'audit_id',a.id);
end $$;

-- One row of a staff queue. Older cases still hold a name and photo: drop both.
create or replace function staff_safe_case(p_case jsonb)
returns jsonb language plpgsql stable security definer set search_path=public,pg_temp as $$
declare
  rid text := p_case->>'report';
  v jsonb := p_case - 'reporter' - 'portrait';
  k text;
begin
  foreach k in array array['description', 'note'] loop
    if v->>k is not null then
      v := jsonb_set(v, array[k], to_jsonb(citizen_safe_text(rid, v->>k)));
    end if;
  end loop;
  if jsonb_typeof(v->'dialogue') = 'array' then
    v := jsonb_set(v, '{dialogue}', coalesce((select jsonb_agg(
        case when e->>'body' is null then e
        else e || jsonb_build_object('body', citizen_safe_text(rid, e->>'body')) end order by n)
      from jsonb_array_elements(v->'dialogue') with ordinality d(e, n)), '[]'::jsonb));
  end if;
  if jsonb_typeof(v->'assessments') = 'array' then
    v := jsonb_set(v, '{assessments}', coalesce((select jsonb_agg(
        case when e->>'reason' is null then e
        else e || jsonb_build_object('reason', citizen_safe_text(rid, e->>'reason')) end order by n)
      from jsonb_array_elements(v->'assessments') with ordinality d(e, n)), '[]'::jsonb));
  end if;
  foreach k in array array['summary', 'reason'] loop
    if v->'ai'->>k is not null then
      v := jsonb_set(v, array['ai', k], to_jsonb(citizen_safe_text(rid, v->'ai'->>k)));
    end if;
  end loop;
  return v;
end $$;

do $$ begin
 if to_regprocedure('public.workspace_before_privacy(text,text,jsonb)') is null then
   alter function public.resolution_workspace(text,text,jsonb) rename to workspace_before_privacy;
 end if;
end $$;

create or replace function resolution_workspace(p_auth text,p_op text,p_input jsonb)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare r jsonb;
begin
  r := workspace_before_privacy(p_auth, p_op, p_input);
  if p_op = 'site_view' and r->>'landmark' is not null then
    return jsonb_set(r, '{landmark}', to_jsonb(citizen_safe_text(p_input->>'report', r->>'landmark')));
  end if;
  if p_op = 'list' and jsonb_typeof(r->'cases') = 'array' then
    return jsonb_set(r, '{cases}', coalesce((select jsonb_agg(staff_safe_case(x) order by n)
      from jsonb_array_elements(r->'cases') with ordinality q(x, n)), '[]'::jsonb));
  end if;
  return r;
end $$;

revoke execute on function citizen_safe_text(text,text), citizen_safe_texts(jsonb), staff_safe_case(jsonb),
  case_intake_hide_identity(), outbox_hide_identity(), workspace_before_privacy(text,text,jsonb),
  resolution_workspace(text,text,jsonb) from public, anon, authenticated;
do $$ begin
 if exists(select from pg_roles where rolname='service_role') then
   revoke execute on function workspace_before_privacy(text,text,jsonb), staff_safe_case(jsonb) from service_role;
   grant execute on function citizen_safe_text(text,text), citizen_safe_texts(jsonb),
     resolution_workspace(text,text,jsonb) to service_role;
 end if;
end $$;
