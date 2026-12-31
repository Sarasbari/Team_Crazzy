-- Where each WhatsApp chat has got to. The key is a keyed hash of the phone
-- number, so the table holds no number. Only the server reads or writes it.
create table if not exists public.bot_sessions (
  owner text primary key check (owner ~ '^[a-f0-9]{64}$'),
  state jsonb not null,
  updated_at timestamptz not null default now()
);
alter table public.bot_sessions enable row level security;
revoke all on public.bot_sessions from public, anon, authenticated;
do $$ begin
  if exists(select from pg_roles where rolname = 'service_role') then
    grant select, insert, update, delete on public.bot_sessions to service_role;
  end if;
end $$;
