begin;
create schema if not exists datara;
revoke all on schema datara from public;
create table if not exists datara.state (
  singleton boolean primary key default true check (singleton),
  revision bigint not null default 1,
  settings jsonb not null
);
create table if not exists datara."users" (
  id text primary key,
  position integer not null check (position >= 0),
  payload jsonb not null check (jsonb_typeof(payload) = 'object' and payload ? 'id' and payload->>'id' = id)
);
create table if not exists datara."workspaces" (
  id text primary key,
  position integer not null check (position >= 0),
  payload jsonb not null check (jsonb_typeof(payload) = 'object' and payload ? 'id' and payload->>'id' = id)
);
create table if not exists datara."datasets" (
  id text primary key,
  position integer not null check (position >= 0),
  payload jsonb not null check (jsonb_typeof(payload) = 'object' and payload ? 'id' and payload->>'id' = id)
);
create table if not exists datara."kpis" (
  id text primary key,
  position integer not null check (position >= 0),
  payload jsonb not null check (jsonb_typeof(payload) = 'object' and payload ? 'id' and payload->>'id' = id)
);
create table if not exists datara."dashboards" (
  id text primary key,
  position integer not null check (position >= 0),
  payload jsonb not null check (jsonb_typeof(payload) = 'object' and payload ? 'id' and payload->>'id' = id)
);
create table if not exists datara."anomalies" (
  id text primary key,
  position integer not null check (position >= 0),
  payload jsonb not null check (jsonb_typeof(payload) = 'object' and payload ? 'id' and payload->>'id' = id)
);
create table if not exists datara."recommendations" (
  id text primary key,
  position integer not null check (position >= 0),
  payload jsonb not null check (jsonb_typeof(payload) = 'object' and payload ? 'id' and payload->>'id' = id)
);
create table if not exists datara."goals" (
  id text primary key,
  position integer not null check (position >= 0),
  payload jsonb not null check (jsonb_typeof(payload) = 'object' and payload ? 'id' and payload->>'id' = id)
);
create table if not exists datara."scenarios" (
  id text primary key,
  position integer not null check (position >= 0),
  payload jsonb not null check (jsonb_typeof(payload) = 'object' and payload ? 'id' and payload->>'id' = id)
);
create table if not exists datara."stories" (
  id text primary key,
  position integer not null check (position >= 0),
  payload jsonb not null check (jsonb_typeof(payload) = 'object' and payload ? 'id' and payload->>'id' = id)
);
create table if not exists datara."reports" (
  id text primary key,
  position integer not null check (position >= 0),
  payload jsonb not null check (jsonb_typeof(payload) = 'object' and payload ? 'id' and payload->>'id' = id)
);
create table if not exists datara."scheduledReports" (
  id text primary key,
  position integer not null check (position >= 0),
  payload jsonb not null check (jsonb_typeof(payload) = 'object' and payload ? 'id' and payload->>'id' = id)
);
create table if not exists datara."notifications" (
  id text primary key,
  position integer not null check (position >= 0),
  payload jsonb not null check (jsonb_typeof(payload) = 'object' and payload ? 'id' and payload->>'id' = id)
);
create table if not exists datara."auditLogs" (
  id text primary key,
  position integer not null check (position >= 0),
  payload jsonb not null check (jsonb_typeof(payload) = 'object' and payload ? 'id' and payload->>'id' = id)
);
create table if not exists datara."errorLogs" (
  id text primary key,
  position integer not null check (position >= 0),
  payload jsonb not null check (jsonb_typeof(payload) = 'object' and payload ? 'id' and payload->>'id' = id)
);
create table if not exists datara."sessions" (
  id text primary key,
  position integer not null check (position >= 0),
  payload jsonb not null check (jsonb_typeof(payload) = 'object' and payload ? 'tokenHash' and payload->>'tokenHash' = id)
);
revoke all on all tables in schema datara from public;
do $$
declare r text;
begin
  foreach r in array array['anon','authenticated'] loop
    if exists (select 1 from pg_roles where rolname=r) then
      execute format('revoke all on schema datara from %I',r);
      execute format('revoke all on all tables in schema datara from %I',r);
    end if;
  end loop;
end $$;
commit;
