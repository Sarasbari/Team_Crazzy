-- One department head may answer for several departments. There is one row per
-- department, as before. One of those rows holds the username and password, and
-- a session moves between the rows that share it.
create extension if not exists pgcrypto;

-- The row holding the sign-in that this row is reached by. A department row with
-- no password of its own uses the same person's department sign-in.
create or replace function staff_login_row(p_member uuid)
returns uuid language sql stable security definer set search_path=public,pg_temp as $$
  select coalesce(
    (select id from resolution_members where id=p_member and password_hash is not null),
    (select l.id from resolution_members w
       join resolution_members l on l.person=w.person and l.district=w.district and l.role=w.role
      where w.id=p_member and w.role='department' and l.password_hash is not null
      order by l.department limit 1),
    p_member)
$$;

-- Ends every session reached by one sign-in, except the one named.
create or replace function staff_end_sessions(p_login uuid, p_keep text)
returns void language sql security definer set search_path=public,pg_temp as $$
  delete from resolution_sessions s using resolution_members r, resolution_members l
   where l.id=p_login and r.person=l.person and r.district=l.district
     and staff_login_row(r.id)=l.id and s.member=r.id and s.token is distinct from p_keep
$$;

-- Makes the departments of one sign-in exactly the ones listed. A removed
-- department is switched off, not deleted, because past work points at its row.
create or replace function staff_give_departments(p_login uuid, p_departments text[], p_admin uuid)
returns void language plpgsql security definer set search_path=public,extensions,pg_temp as $$
declare l resolution_members; r resolution_members; unit text;
begin
  if coalesce(cardinality(p_departments),0)=0 then raise check_violation; end if;
  select * into strict l from resolution_members where id=p_login and role='department' for update;

  for unit in select distinct u from unnest(p_departments) u order by u loop
    select * into r from resolution_members
     where person=l.person and role='department' and district=l.district and department=unit for update;
    if not found then
      insert into resolution_members(person,role,department,district,credential,authorized_by,valid_until)
        values(l.person,'department',unit,l.district,
          encode(gen_random_bytes(32),'hex'), -- no one holds a key for this row
          p_admin, l.valid_until); -- the account expires as a whole
    elsif r.id<>l.id and r.password_hash is not null then
      raise check_violation; -- that department already has a sign-in of its own
    elsif not r.active or r.revoked_at is not null or r.valid_until<=now() then
      update resolution_members set active=true, revoked_at=null, valid_from=now(),
        valid_until=l.valid_until, authorized_by=p_admin where id=r.id;
    end if;
  end loop;

  with removed as (
    update resolution_members set active=false
     where person=l.person and district=l.district and role='department' and active
       and department<>all(p_departments) and staff_login_row(id)=l.id
    returning id
  )
  delete from resolution_sessions where member in (select id from removed);
end $$;

-- A signed-in head moves to another of their own departments.
create or replace function staff_switch(p_auth text, p_member uuid)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare m resolution_members; w resolution_members;
begin
  select a.* into strict m from resolution_sessions s join resolution_members a on a.id=s.member
   where s.token=p_auth and s.expires>now() and s.revoked_at is null and a.active and a.revoked_at is null
     and a.valid_from<=now() and (a.valid_until is null or a.valid_until>now());
  select * into w from resolution_members
   where id=p_member and person=m.person and district=m.district and role='department' and m.role='department'
     and active and revoked_at is null and valid_from<=now() and (valid_until is null or valid_until>now())
     and staff_login_row(id)=staff_login_row(m.id);
  if not found then raise insufficient_privilege; end if;
  update resolution_sessions set member=w.id where token=p_auth;
  return '{}'::jsonb;
end $$;

-- p_role is the desk being signed in to, or null where one screen serves all.
-- The password is checked on the row that holds it. The session opens on that row,
-- or on another of the head's departments if that one has been removed.
create or replace function staff_password_login(p_username text, p_password text, p_role text, p_session text)
returns jsonb language plpgsql security definer set search_path=public,extensions,pg_temp as $$
declare m resolution_members; seat resolution_members; outcome text;
begin
  if p_session is null or length(p_session)<>64 then raise insufficient_privilege; end if;
  select * into m from resolution_members where lower(username)=lower(trim(p_username));
  if not found or m.password_hash is null then
    perform crypt(coalesce(p_password,''), gen_salt('bf',10)); -- the same work as a real check
    return jsonb_build_object('error','invalid');
  end if;
  outcome := staff_password_matches(m.id, p_password);
  if outcome<>'ok' then return jsonb_build_object('error',outcome); end if;
  select * into seat from resolution_members r
   where r.person=m.person and r.district=m.district and staff_login_row(r.id)=m.id
     and r.active and r.revoked_at is null and r.valid_from<=now() and (r.valid_until is null or r.valid_until>now())
   order by (r.id<>m.id), r.department limit 1;
  if not found then return jsonb_build_object('error','invalid'); end if;
  if p_role is not null and seat.role<>p_role then return jsonb_build_object('error','wrong_desk'); end if;
  insert into resolution_sessions(token,member) values(p_session,seat.id);
  return jsonb_build_object('role',seat.role);
end $$;

-- What a signed-in person may do with accounts. p_auth is their session, as for
-- the desk. An account is one sign-in, however many departments it reaches.
create or replace function staff_account(p_auth text, p_input jsonb)
returns jsonb language plpgsql security definer set search_path=public,extensions,pg_temp as $$
declare
  m resolution_members; w resolution_members; made uuid; login uuid; outcome text;
  act text := p_input->>'action';
  secret text := p_input->>'password';
  wanted text := nullif(lower(trim(p_input->>'username')),'');
  full_name text := trim(p_input->>'person');
  units text[] := case
    when jsonb_typeof(p_input->'departments')='array' then array(select jsonb_array_elements_text(p_input->'departments'))
    when p_input->>'department' is not null then array[p_input->>'department']
    else '{}'::text[] end;
begin
  select a.* into strict m from resolution_sessions s join resolution_members a on a.id=s.member
   where s.token=p_auth and s.expires>now() and s.revoked_at is null and a.active and a.revoked_at is null
     and a.valid_from<=now() and (a.valid_until is null or a.valid_until>now());
  login := staff_login_row(m.id);

  if act='mine' then
    return jsonb_build_object('username',(select username from resolution_members where id=login));
  end if;
  if act in ('change','create','reset') and coalesce(length(secret),0) not between 8 and 72 then
    raise check_violation;
  end if;

  if act='change' then
    outcome := staff_password_matches(login, p_input->>'current');
    if outcome<>'ok' then return jsonb_build_object('error',outcome); end if;
    update resolution_members set password_hash=crypt(secret,gen_salt('bf',10)) where id=login;
    perform staff_end_sessions(login, p_auth);
    insert into resolution_events(district,actor,action,stage) values(m.district,m.id::text,'PASSWORD_CHANGE','ADMIN');
    return '{}'::jsonb;
  end if;

  if m.role<>'admin' then raise insufficient_privilege; end if;
  if act='list' then
    return jsonb_build_object('accounts', coalesce((select jsonb_agg(q.entry order by q.role, q.person) from (
        select l.role, l.person, jsonb_build_object(
          'id',l.id,'person',l.person,'username',l.username,'role',l.role,
          'department',coalesce(min(r.department) filter (where r.active and r.revoked_at is null), l.department),
          'departments',coalesce(jsonb_agg(r.department order by r.department)
             filter (where r.department is not null and r.active and r.revoked_at is null), '[]'::jsonb),
          'active',bool_or(r.active),'locked',coalesce(l.locked_until>now(),false),'hasPassword',l.password_hash is not null,
          'manageable',bool_or(r.active and r.revoked_at is null) and l.role<>'admin' and not bool_or(r.clearance)
             and l.person<>m.person) as entry
        from resolution_members r join resolution_members l on l.id=staff_login_row(r.id)
        where r.district=m.district group by l.id) q), '[]'::jsonb));
  end if;

  if wanted is not null then perform pg_advisory_xact_lock(hashtext(wanted)); end if;
  if act='create' then
    if p_input->>'role' not in ('officer','department','worker') or wanted is null
      or coalesce(length(full_name),0) not between 3 and 80 then raise check_violation; end if;
    if p_input->>'role'='department' and cardinality(units)=0 then raise check_violation; end if;
    if exists(select from resolution_members where lower(username)=wanted or lower(person)=lower(full_name)) then
      return jsonb_build_object('error','taken');
    end if;
    insert into resolution_members(person,role,department,district,username,password_hash,credential,authorized_by,valid_until)
      values(full_name, p_input->>'role',
        case when p_input->>'role'<>'officer' then (select min(u) from unnest(units) u) end,
        m.district, wanted, crypt(secret,gen_salt('bf',10)),
        encode(gen_random_bytes(32),'hex'), -- no one holds a key for this account
        m.id, now()+interval '365 days') returning id into made;
    if p_input->>'role'='department' then perform staff_give_departments(made, units, m.id); end if;
  elsif act in ('reset','departments') then
    select * into w from resolution_members where id=staff_login_row((p_input->>'member')::uuid)
      and district=m.district and role<>'admin' and person<>m.person for update;
    if not found then raise insufficient_privilege; end if;
    -- Every row of the sign-in counts: one protected department protects the person.
    if not coalesce((select bool_or(r.active and r.revoked_at is null) and not bool_or(r.clearance)
         from resolution_members r
        where r.person=w.person and r.district=w.district and staff_login_row(r.id)=w.id), false)
      then raise insufficient_privilege; end if;
    if act='reset' then
      if wanted is null and w.username is null then raise check_violation; end if;
      if exists(select from resolution_members where lower(username)=wanted and id<>w.id) then
        return jsonb_build_object('error','taken');
      end if;
      update resolution_members set username=coalesce(wanted,username), password_hash=crypt(secret,gen_salt('bf',10)),
        failed_logins=0, locked_until=null where id=w.id;
      perform staff_end_sessions(w.id, null);
    else
      if w.role<>'department' or w.password_hash is null then raise check_violation; end if;
      perform staff_give_departments(w.id, units, m.id);
    end if;
    made := w.id;
  else
    raise check_violation;
  end if;
  insert into resolution_events(district,actor,action,stage,reason)
    values(m.district,m.id::text,
      case act when 'create' then 'ACCOUNT_CREATE' when 'reset' then 'PASSWORD_RESET' else 'DEPARTMENTS_CHANGE' end,
      'ADMIN', made::text || case when act='departments' then ' '||array_to_string(units,',') else '' end);
  return jsonb_build_object('member',made);
end $$;

revoke execute on function staff_login_row(uuid), staff_end_sessions(uuid,text),
  staff_give_departments(uuid,text[],uuid), staff_switch(text,uuid) from public, anon, authenticated;
do $$ begin
 if exists(select from pg_roles where rolname='service_role') then
   revoke execute on function staff_login_row(uuid), staff_end_sessions(uuid,text),
     staff_give_departments(uuid,text[],uuid) from service_role;
   grant execute on function staff_switch(text,uuid) to service_role;
 end if;
end $$;
