-- Staff sign in with a username and password. The accounts, the 8-hour sessions
-- and the role checks on every operation are the ones that already exist.
create extension if not exists pgcrypto;

alter table resolution_members
  add column if not exists username text,
  add column if not exists password_hash text,
  add column if not exists failed_logins int not null default 0,
  add column if not exists locked_until timestamptz;
create unique index if not exists resolution_members_username on resolution_members (lower(username));
do $$ begin
  if not exists(select from pg_constraint where conname='resolution_members_username_format') then
    alter table resolution_members add constraint resolution_members_username_format
      check (username ~ '^[a-z0-9][a-z0-9._-]{2,31}$');
  end if;
end $$;

-- 'ok', 'invalid' or 'locked'. Five wrong passwords lock the account for 15 minutes.
-- It returns rather than raises, so the count of wrong tries is kept.
create or replace function staff_password_matches(p_member uuid, p_password text)
returns text language plpgsql security definer set search_path=public,extensions,pg_temp as $$
declare m resolution_members;
begin
  select * into m from resolution_members where id=p_member for update;
  if m.locked_until>now() then return 'locked'; end if;
  -- No stored password must never compare as equal.
  if m.password_hash is null or p_password is null then return 'invalid'; end if;
  if crypt(p_password, m.password_hash) <> m.password_hash then
    update resolution_members set
      failed_logins = case when failed_logins>=4 then 0 else failed_logins+1 end,
      locked_until = case when failed_logins>=4 then now()+interval '15 minutes' end
    where id=m.id;
    return case when m.failed_logins>=4 then 'locked' else 'invalid' end;
  end if;
  update resolution_members set failed_logins=0, locked_until=null where id=m.id;
  return 'ok';
end $$;

-- p_role is the desk being signed in to, or null where one screen serves all.
create or replace function staff_password_login(p_username text, p_password text, p_role text, p_session text)
returns jsonb language plpgsql security definer set search_path=public,extensions,pg_temp as $$
declare m resolution_members; outcome text;
begin
  if p_session is null or length(p_session)<>64 then raise insufficient_privilege; end if;
  select * into m from resolution_members where lower(username)=lower(trim(p_username));
  if not found or m.password_hash is null then
    perform crypt(coalesce(p_password,''), gen_salt('bf',10)); -- the same work as a real check
    return jsonb_build_object('error','invalid');
  end if;
  outcome := staff_password_matches(m.id, p_password);
  if outcome<>'ok' then return jsonb_build_object('error',outcome); end if;
  if not m.active or m.revoked_at is not null or m.valid_from>now() or m.valid_until<=now() then
    return jsonb_build_object('error','invalid');
  end if;
  if p_role is not null and m.role<>p_role then return jsonb_build_object('error','wrong_desk'); end if;
  insert into resolution_sessions(token,member) values(p_session,m.id);
  return jsonb_build_object('role',m.role);
end $$;

-- For the setup script, which covers the accounts the admin screen may not touch.
create or replace function staff_set_password(p_member uuid, p_username text, p_password text)
returns void language plpgsql security definer set search_path=public,extensions,pg_temp as $$
begin
  if coalesce(length(p_password),0) not between 8 and 72 then raise check_violation; end if;
  update resolution_members set username=lower(trim(p_username)), password_hash=crypt(p_password,gen_salt('bf',10)),
    failed_logins=0, locked_until=null where id=p_member;
  if not found then raise no_data_found; end if;
  delete from resolution_sessions where member=p_member;
end $$;

-- What a signed-in person may do with accounts. p_auth is their session, as for the desk.
create or replace function staff_account(p_auth text, p_input jsonb)
returns jsonb language plpgsql security definer set search_path=public,extensions,pg_temp as $$
declare
  m resolution_members; w resolution_members; made uuid; outcome text;
  act text := p_input->>'action';
  secret text := p_input->>'password';
  wanted text := nullif(lower(trim(p_input->>'username')),'');
  full_name text := trim(p_input->>'person');
begin
  select a.* into strict m from resolution_sessions s join resolution_members a on a.id=s.member
   where s.token=p_auth and s.expires>now() and s.revoked_at is null and a.active and a.revoked_at is null
     and a.valid_from<=now() and (a.valid_until is null or a.valid_until>now());

  if act='mine' then return jsonb_build_object('username',m.username); end if;
  if act in ('change','create','reset') and coalesce(length(secret),0) not between 8 and 72 then
    raise check_violation;
  end if;

  if act='change' then
    outcome := staff_password_matches(m.id, p_input->>'current');
    if outcome<>'ok' then return jsonb_build_object('error',outcome); end if;
    update resolution_members set password_hash=crypt(secret,gen_salt('bf',10)) where id=m.id;
    delete from resolution_sessions where member=m.id and token<>p_auth;
    insert into resolution_events(district,actor,action,stage) values(m.district,m.id::text,'PASSWORD_CHANGE','ADMIN');
    return '{}'::jsonb;
  end if;

  if m.role<>'admin' then raise insufficient_privilege; end if;
  if act='list' then
    return jsonb_build_object('accounts', coalesce((select jsonb_agg(jsonb_build_object(
        'id',a.id,'person',a.person,'username',a.username,'role',a.role,'department',a.department,
        'active',a.active,'locked',coalesce(a.locked_until>now(),false),'hasPassword',a.password_hash is not null,
        'manageable',a.active and a.role<>'admin' and not a.clearance and a.person<>m.person)
        order by a.role,a.person)
      from resolution_members a where a.district=m.district),'[]'::jsonb));
  end if;

  if wanted is not null then perform pg_advisory_xact_lock(hashtext(wanted)); end if;
  if act='create' then
    if p_input->>'role' not in ('officer','department','worker') or wanted is null
      or coalesce(length(full_name),0) not between 3 and 80 then raise check_violation; end if;
    if exists(select from resolution_members where lower(username)=wanted or lower(person)=lower(full_name)) then
      return jsonb_build_object('error','taken');
    end if;
    insert into resolution_members(person,role,department,district,username,password_hash,credential,authorized_by,valid_until)
      values(full_name, p_input->>'role', case when p_input->>'role'<>'officer' then p_input->>'department' end,
        m.district, wanted, crypt(secret,gen_salt('bf',10)),
        encode(gen_random_bytes(32),'hex'), -- no one holds a key for this account
        m.id, now()+interval '365 days') returning id into made;
  elsif act='reset' then
    select * into w from resolution_members where id=(p_input->>'member')::uuid and district=m.district
      and active and role<>'admin' and not clearance and person<>m.person for update;
    if not found then raise insufficient_privilege; end if;
    if wanted is null and w.username is null then raise check_violation; end if;
    if exists(select from resolution_members where lower(username)=wanted and id<>w.id) then
      return jsonb_build_object('error','taken');
    end if;
    update resolution_members set username=coalesce(wanted,username), password_hash=crypt(secret,gen_salt('bf',10)),
      failed_logins=0, locked_until=null where id=w.id;
    delete from resolution_sessions where member=w.id;
    made := w.id;
  else
    raise check_violation;
  end if;
  insert into resolution_events(district,actor,action,stage,reason)
    values(m.district,m.id::text,case act when 'create' then 'ACCOUNT_CREATE' else 'PASSWORD_RESET' end,'ADMIN',made::text);
  return jsonb_build_object('member',made);
end $$;

revoke execute on function staff_password_matches(uuid,text), staff_password_login(text,text,text,text),
  staff_set_password(uuid,text,text), staff_account(text,jsonb) from public, anon, authenticated;
do $$ begin
 if exists(select from pg_roles where rolname='service_role') then
   revoke execute on function staff_password_matches(uuid,text) from service_role;
   grant execute on function staff_password_login(text,text,text,text), staff_set_password(uuid,text,text),
     staff_account(text,jsonb) to service_role;
 end if;
end $$;
