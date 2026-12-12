-- BlockVoice shared database. Only the server talks to it (service key).
-- Row level security is on with no policies, so the public keys read nothing.

create table if not exists reporters (
  id uuid primary key default gen_random_uuid(),
  name text not null unique check (char_length(name) between 2 and 40),
  password_hash text not null,
  points integer not null default 0,
  created_at timestamptz not null default now()
);
-- One reporter per phone and per home address. Only keyed fingerprints are
-- kept, never the number or the address.
alter table reporters add column if not exists phone_hash text;
alter table reporters add column if not exists home_hash text;
create unique index if not exists reporters_one_per_phone on reporters (phone_hash);
create unique index if not exists reporters_one_per_home on reporters (home_hash);

create table if not exists reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references reporters (id),
  kind text not null,
  description text not null,
  city text not null,
  place text not null,
  lat double precision not null,
  lng double precision not null,
  photo_path text,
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
-- A report sent in words has no photo until a reporter adds one.
alter table reports alter column photo_path drop not null;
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

-- One check per reporter, per report, per day. A second one the same day
-- replaces the first and earns nothing.
alter table checks add column if not exists day date not null default ((now() at time zone 'utc')::date);
create unique index if not exists checks_one_per_day on checks (report_id, reporter_id, day);

-- A check is stored, the status is worked out from the stored checks, and the
-- points are paid, all in one transaction. A report shows as fixed only when
-- its own reporter says so, or two different reporters do, with no "still
-- there" after them. Checking your own report earns nothing.
create or replace function record_check(report uuid, who uuid, still boolean)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  owner uuid;
  fresh boolean;
  votes integer;
  owner_says boolean;
  is_fixed boolean;
  gain integer := 0;
  total integer;
begin
  select r.reporter_id into owner from reports r where r.id = report for update;
  if owner is null then
    return jsonb_build_object('found', false);
  end if;
  insert into checks (report_id, reporter_id, still_there) values (report, who, still)
  on conflict (report_id, reporter_id, day)
    do update set still_there = excluded.still_there, created_at = clock_timestamp()
  returning (xmax = 0) into fresh;
  select count(distinct c.reporter_id), coalesce(bool_or(c.reporter_id = owner), false)
    into votes, owner_says
  from checks c
  where c.report_id = report
    and not c.still_there
    and c.created_at > coalesce(
      (select max(s.created_at) from checks s where s.report_id = report and s.still_there),
      '-infinity'::timestamptz);
  is_fixed := owner_says or votes >= 2;
  update reports r
    set status = case when is_fixed then 'fixed' else 'open' end,
        fixed_at = case when is_fixed then coalesce(r.fixed_at, now()) else null end,
        last_checked_at = now(),
        last_checked_by = who
    where r.id = report;
  if fresh and who <> owner then
    gain := 2;
    update reporters p set points = p.points + gain where p.id = who;
  end if;
  select p.points into total from reporters p where p.id = who;
  return jsonb_build_object('found', true, 'earned', gain, 'points', total, 'fixed', is_fixed, 'votes', votes);
end;
$$;
revoke execute on function record_check(uuid, uuid, boolean) from public, anon, authenticated;
