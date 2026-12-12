-- BlockVoice shared database. Only the server talks to it (service key).
-- Row level security is on with no policies, so the public keys read nothing.

create table if not exists reporters (
  id uuid primary key default gen_random_uuid(),
  name text not null unique check (char_length(name) between 2 and 40),
  password_hash text not null,
  points integer not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references reporters (id),
  kind text not null,
  description text not null,
  city text not null,
  place text not null,
  lat double precision not null,
  lng double precision not null,
  photo_path text not null,
  status text not null default 'open' check (status in ('open', 'fixed')),
  reported_at timestamptz not null default now(),
  last_checked_at timestamptz not null default now(),
  last_checked_by uuid references reporters (id),
  fixed_at timestamptz,
  email_to text,
  email_status text not null default 'not sent',
  email_id text,
  guidance text,
  source text
);
create index if not exists reports_open_oldest on reports (status, reported_at);

create table if not exists checks (
  id uuid primary key default gen_random_uuid(),
  report_id uuid not null references reports (id) on delete cascade,
  reporter_id uuid not null references reporters (id),
  still_there boolean not null,
  created_at timestamptz not null default now()
);
create index if not exists checks_report on checks (report_id, reporter_id, created_at);

alter table reporters enable row level security;
alter table reports enable row level security;
alter table checks enable row level security;

-- Points change in one statement so two requests cannot lose an update.
create or replace function add_points(who uuid, amount integer)
returns integer
language sql
security invoker
set search_path = public
as $$
  update reporters set points = points + amount where id = who returning points;
$$;
revoke execute on function add_points(uuid, integer) from public, anon, authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('photos', 'photos', true, 1500000, array['image/jpeg'])
on conflict (id) do nothing;
