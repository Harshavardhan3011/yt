-- 009: Platform continuation, audit & role/fan/analytics/bot schema alignment.
set search_path to pavani, public;

-- 1. Fan eligibility lifecycle columns on users (preserve history when promoted to admin)
alter table users
  add column if not exists fan_active boolean not null default true,
  add column if not exists fan_deactivated_at timestamptz,
  add column if not exists fan_deactivated_reason text,
  add column if not exists last_active_at timestamptz default now();

-- 2. Customizable Fan Levels table
create table if not exists fan_levels (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  min_xp integer not null check (min_xp >= 0),
  color text not null default '#a855f7',
  icon text not null default 'star',
  icon_url text,
  rank_badge text not null default '',
  description text not null default '',
  sort_order integer not null default 0,
  enabled boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists fan_levels_enabled_min_xp_idx
  on fan_levels (min_xp) where enabled = true;

-- Backfill fan_levels from settings['levels'] when table is empty
insert into fan_levels (name, min_xp, color, icon, rank_badge, description, sort_order, enabled)
select
  coalesce(nullif(trim(elem->>'name'), ''), 'Level ' || ord::text),
  greatest(0, coalesce((elem->>'xp')::integer, 0)),
  case ord
    when 1 then '#94a3b8'
    when 2 then '#38bdf8'
    when 3 then '#a855f7'
    when 4 then '#ff2e88'
    when 5 then '#f59e0b'
    else '#22c55e'
  end,
  case ord
    when 1 then 'sparkles'
    when 2 then 'flame'
    when 3 then 'zap'
    when 4 then 'gem'
    when 5 then 'crown'
    else 'trophy'
  end,
  case ord
    when 1 then 'Bronze Fan'
    when 2 then 'Silver Supporter'
    when 3 then 'Gold Regular'
    when 4 then 'Platinum VIP'
    when 5 then 'Mythic Legend'
    else 'PG Royal VIP'
  end,
  'Official PAVANI GAMING community rank',
  ord::integer - 1,
  true
from settings s,
     jsonb_array_elements(s.value) with ordinality as t(elem, ord)
where s.key = 'levels'
  and jsonb_typeof(s.value) = 'array'
  and not exists (select 1 from fan_levels);

-- Fallback defaults if settings['levels'] was absent or malformed
insert into fan_levels (name, min_xp, color, icon, rank_badge, description, sort_order, enabled)
select v.name, v.min_xp, v.color, v.icon, v.rank_badge, v.description, v.sort_order, true
from (values
  ('New Fan',       0,    '#94a3b8', 'sparkles', 'Bronze Fan',       'Welcome to the PAVANI GAMING community', 0),
  ('Active Fan',    100,  '#38bdf8', 'flame',    'Silver Supporter', 'Shows up and stays active on the site',  1),
  ('Super Fan',     500,  '#a855f7', 'zap',      'Gold Regular',     'Dedicated community regular',              2),
  ('Elite Fan',     1000, '#ff2e88', 'gem',      'Platinum VIP',     'Elite contributor in polls and posts',     3),
  ('Legendary Fan', 2500, '#f59e0b', 'crown',    'Mythic Legend',    'Top-tier community legend',                4),
  ('Pavani VIP',    5000, '#22c55e', 'trophy',   'PG Royal VIP',     'Highest honor among PAVANI fans',          5)
) as v(name, min_xp, color, icon, rank_badge, description, sort_order)
where not exists (select 1 from fan_levels);

-- Link rewards optionally to a specific fan_level record
alter table rewards
  add column if not exists min_level_id uuid references fan_levels(id) on delete set null;

-- 3. Fan Achievements & User Achievements
create table if not exists fan_achievements (
  id uuid primary key default gen_random_uuid(),
  key text unique not null,
  name text not null,
  description text not null default '',
  icon text not null default 'award',
  color text not null default '#a855f7',
  metric text not null default 'manual' check (metric in ('xp','streak','polls','posts','fanart','events','manual')),
  threshold integer not null default 1 check (threshold >= 0),
  xp_bonus integer not null default 0 check (xp_bonus >= 0),
  enabled boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists user_achievements (
  user_id uuid not null references users(id) on delete cascade,
  achievement_id uuid not null references fan_achievements(id) on delete cascade,
  granted_by uuid references users(id) on delete set null,
  granted_at timestamptz not null default now(),
  primary key (user_id, achievement_id)
);

insert into fan_achievements (key, name, description, icon, color, metric, threshold, xp_bonus, sort_order) values
  ('first_steps',     'First Steps',       'Earned your first Fan XP on PAVANI GAMING', 'sparkles', '#38bdf8', 'xp',      10,   0,  1),
  ('rising_star',     'Rising Star',       'Reached 500 lifetime Fan XP',               'flame',    '#a855f7', 'xp',      500,  25, 2),
  ('elite_supporter', 'Elite Supporter',   'Reached 1,000 lifetime Fan XP',             'crown',    '#f59e0b', 'xp',      1000, 50, 3),
  ('week_streak',     '7-Day Streak',      'Checked in 7 consecutive days',             'zap',      '#22c55e', 'streak',  7,    30, 4),
  ('month_streak',    '30-Day Devotion',   'Checked in 30 consecutive days',            'trophy',   '#ff2e88', 'streak',  30,   100,5),
  ('poll_voice',      'Poll Regular',      'Voted in 5 community polls',                'vote',     '#60a5fa', 'polls',   5,    20, 6),
  ('community_story', 'Community Creator', 'Published 3 approved community posts',      'message',  '#f472b6', 'posts',   3,    35, 7),
  ('fanart_spark',    'Fan Art Spark',     'Had a fan art creation approved',           'palette',  '#fb7185', 'fanart',  1,    30, 8)
on conflict (key) do nothing;

-- 4. PG MANAGER AI token usage telemetry
create table if not exists ytbot_ai_usage (
  id bigserial primary key,
  day date not null,
  provider text not null,
  model text not null,
  input_tokens integer not null default 0,
  output_tokens integer not null default 0,
  cache_hits integer not null default 0,
  calls integer not null default 0,
  updated_at timestamptz not null default now()
);

create unique index if not exists ytbot_ai_usage_day_provider_model_idx
  on ytbot_ai_usage (day, provider, model);

-- 5. DB-level guard preventing administrative accounts from earning Fan XP
create or replace function prevent_admin_xp_insert()
returns trigger language plpgsql as $$
begin
  if exists (
    select 1 from user_roles r
    where r.user_id = new.user_id
      and r.role_key in ('owner', 'super_admin', 'admin')
  ) then
    raise exception 'Administrative accounts cannot earn Fan XP';
  end if;
  return new;
end;
$$;

drop trigger if exists xp_events_block_admin on xp_events;
create trigger xp_events_block_admin
  before insert on xp_events
  for each row execute function prevent_admin_xp_insert();

-- 6. Align system role names and permissions
update roles
set name = 'Admin / Creator',
    permissions = array(
      select distinct p from unnest(permissions || array[
        'youtube.analytics',
        'revenue.view',
        'revenue.manage',
        'ytbot.view',
        'ytbot.manage',
        'ytbot.send',
        'ytbot.moderate',
        'ytbot.coins'
      ]::text[]) as p
      where p not in ('site.settings', 'roles.manage', 'security.view', 'ytbot.security')
    )
where key = 'admin';

update roles
set name = 'Guild Manager'
where key = 'team_manager';

-- 7. Fix designated Owner & Creator/Admin assignments and access.grants
update settings
set value = jsonb_build_object(
  'ashuchinthapalli3900@gmail.com', jsonb_build_array('owner'),
  'pavanigaming3@gmail.com', jsonb_build_array('admin'),
  'bhanugorantla18@gmail.com', jsonb_build_array('super_admin'),
  'pavanigaming2@gmail.com', jsonb_build_array('admin')
),
updated_at = now()
where key = 'access.grants';

-- Swap wrongly assigned owner/super_admin in existing user_roles
delete from user_roles
where user_id in (select id from users where lower(email) = 'ashuchinthapalli3900@gmail.com')
  and role_key in ('super_admin', 'admin', 'fan');

insert into user_roles (user_id, role_key)
select id, 'owner' from users where lower(email) = 'ashuchinthapalli3900@gmail.com'
on conflict do nothing;

delete from user_roles
where user_id in (select id from users where lower(email) = 'pavanigaming3@gmail.com')
  and role_key in ('owner', 'super_admin', 'fan');

insert into user_roles (user_id, role_key)
select id, 'admin' from users where lower(email) = 'pavanigaming3@gmail.com'
on conflict do nothing;

-- Demote any other accidental owner account to admin
update user_roles ur
set role_key = 'admin'
from users u
where ur.user_id = u.id
  and ur.role_key = 'owner'
  and lower(coalesce(u.email, '')) <> 'ashuchinthapalli3900@gmail.com'
  and not exists (select 1 from user_roles ur2 where ur2.user_id = ur.user_id and ur2.role_key = 'admin');

delete from user_roles ur
using users u
where ur.user_id = u.id
  and ur.role_key = 'owner'
  and lower(coalesce(u.email, '')) <> 'ashuchinthapalli3900@gmail.com';

-- Strip 'fan' role from all administrative accounts and mark fan profile inactive (preserving historical records)
delete from user_roles
where role_key = 'fan'
  and user_id in (
    select distinct user_id from user_roles where role_key in ('owner', 'super_admin', 'admin')
  );

update users
set fan_active = false,
    fan_deactivated_at = coalesce(fan_deactivated_at, now()),
    fan_deactivated_reason = coalesce(fan_deactivated_reason, 'Administrative account')
where id in (
  select distinct user_id from user_roles where role_key in ('owner', 'super_admin', 'admin')
);

-- Separate imported/created guild-only accounts (no verified email & no fan activity) from fan counts
delete from user_roles ur
where ur.role_key = 'fan'
  and exists (
    select 1 from user_roles g
    where g.user_id = ur.user_id
      and g.role_key in ('guild_member', 'squad_leader', 'team_manager', 'co_leader', 'guild_leader')
  )
  and exists (
    select 1 from users u
    where u.id = ur.user_id
      and u.email is null
      and u.google_id is null
      and u.xp = 0
  )
  and not exists (select 1 from xp_events x where x.user_id = ur.user_id)
  and not exists (select 1 from reward_claims rc where rc.user_id = ur.user_id);

-- 8. Remove YouTube engagement rewards from website Fan XP settings and align official social links
update settings
set value = (value - 'yt_chat' - 'yt_stream' - 'yt_chat_cap'),
    updated_at = now()
where key = 'xp';

update settings
set value = jsonb_set(
  jsonb_set(
    jsonb_set(
      jsonb_set(
        coalesce(value, '{}'::jsonb),
        '{discord}', '"https://discord.gg/3zFZZTAYzC"'::jsonb, true
      ),
      '{instagram}', '"https://www.instagram.com/pavanigaming_27/"'::jsonb, true
    ),
    '{youtube}', '"https://www.youtube.com/@PAVANI_GAMING"'::jsonb, true
  ),
  '{website}', '"https://pavanigaming.payxa.in"'::jsonb, true
),
updated_at = now()
where key = 'social';

update settings
set value = jsonb_set(coalesce(value, '{}'::jsonb), '{discord_url}', '"https://discord.gg/3zFZZTAYzC"'::jsonb, true),
    updated_at = now()
where key = 'guild';

-- Update bot commands & timers to remove outdated Discord invite, remove false YouTube chat XP claim, and fix PG MANAGER description
update ytbot_commands
set response = replace(response, 'https://discord.gg/XjADQsmDru', 'https://discord.gg/3zFZZTAYzC'),
    updated_at = now()
where response like '%XjADQsmDru%';

update ytbot_commands
set description = 'Ask PG MANAGER anything',
    updated_at = now()
where name = 'ask' and description ilike '%Bujjiii%';

update ytbot_commands
set description = 'How to earn website Fan XP',
    response = '🏆 Earn Fan XP on {website} with daily logins, streaks, poll votes & approved community posts ✨💜',
    updated_at = now()
where name = 'xp';

update ytbot_timers
set messages = array(
  select replace(m, 'https://discord.gg/XjADQsmDru', 'https://discord.gg/3zFZZTAYzC')
  from unnest(messages) as m
),
updated_at = now()
where array_to_string(messages, ' ') like '%XjADQsmDru%';

update ytbot_timers
set name = 'Website Fan XP',
    messages = array['🏆 Website Fan XP kosam {website} lo daily login, poll votes & community posts share cheyandi ✨💜'],
    updated_at = now()
where name ilike '%Earn website XP%' or array_to_string(messages, ' ') ilike '%Chat chesthe website lo XP%';
