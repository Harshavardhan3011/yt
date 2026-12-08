set search_path to pavani, public;

-- ═══════════════ Bujjiii YouTube live chat bot (managed from /dashboard/admin/ytbot) ═══════════════
-- The website owns settings, commands, timers, knowledge and the admin action queue.
-- The bot (Bujjiii, SQLite) owns coins/logs and pushes snapshots here every ~20 s.

create table if not exists ytbot_commands (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  aliases text[] not null default '{}',
  type text not null default 'text' check (type in ('text', 'builtin')),
  builtin text,
  response text not null default '',
  description text not null default '',
  permission text not null default 'everyone' check (permission in ('everyone', 'member', 'moderator', 'admin', 'owner')),
  user_cooldown integer not null default 5 check (user_cooldown between 0 and 86400),
  global_cooldown integer not null default 3 check (global_cooldown between 0 and 86400),
  cost integer not null default 0 check (cost between 0 and 1000000),
  enabled boolean not null default true,
  uses integer not null default 0,
  last_used_at timestamptz,
  updated_at timestamptz not null default now()
);

create table if not exists ytbot_timers (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  messages text[] not null,
  interval_minutes integer not null default 20 check (interval_minutes between 2 and 720),
  min_chat_lines integer not null default 10 check (min_chat_lines between 0 and 1000),
  enabled boolean not null default true,
  sort integer not null default 0,
  updated_at timestamptz not null default now()
);

create table if not exists ytbot_knowledge (
  id uuid primary key default gen_random_uuid(),
  topic text not null,
  keywords text[] not null default '{}',
  text text not null,
  enabled boolean not null default true,
  updated_at timestamptz not null default now()
);

-- admin → bot commands (send message, approve moderation, adjust coins …), claimed by the bot
create table if not exists ytbot_actions (
  id bigserial primary key,
  type text not null,
  payload jsonb not null default '{}'::jsonb,
  status text not null default 'pending' check (status in ('pending', 'claimed', 'done', 'failed', 'cancelled')),
  result jsonb,
  error text,
  run_after timestamptz not null default now(),
  claimed_at timestamptz,
  done_at timestamptz,
  created_by uuid references users(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists ytbot_actions_status_idx on ytbot_actions(status, run_after);

-- live state snapshot, analytics blobs (status, quota history, daily metrics, command stats)
create table if not exists ytbot_state (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);

-- mirrors of the bot's SQLite logs (pruned by retention)
create table if not exists ytbot_messages (
  id text primary key,
  video_id text,
  channel_id text,
  display_name text,
  text text,
  type text not null,
  roles text not null default '',
  route text,
  published_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists ytbot_messages_created_idx on ytbot_messages(created_at desc);

create table if not exists ytbot_outgoing (
  bot_id bigint primary key,
  video_id text,
  text text not null,
  source text not null,
  priority integer not null default 0,
  status text not null,
  error text,
  created_at timestamptz not null,
  sent_at timestamptz
);
create index if not exists ytbot_outgoing_created_idx on ytbot_outgoing(created_at desc);

create table if not exists ytbot_viewers (
  channel_id text primary key,
  display_name text not null,
  coins bigint not null default 0,
  lifetime_earned bigint not null default 0,
  messages integer not null default 0,
  streams integer not null default 0,
  is_member boolean not null default false,
  is_moderator boolean not null default false,
  first_seen timestamptz,
  last_seen timestamptz,
  updated_at timestamptz not null default now()
);
create index if not exists ytbot_viewers_coins_idx on ytbot_viewers(coins desc);

create table if not exists ytbot_ledger (
  bot_id bigint primary key,
  channel_id text not null,
  display_name text,
  delta integer not null,
  balance_after bigint not null,
  reason text not null,
  ref text,
  actor text,
  created_at timestamptz not null
);
create index if not exists ytbot_ledger_created_idx on ytbot_ledger(created_at desc);

create table if not exists ytbot_mod_queue (
  bot_id bigint primary key,
  message_id text,
  video_id text,
  channel_id text not null,
  display_name text,
  text text,
  reason text not null,
  score real not null default 0,
  suggested text not null,
  status text not null default 'pending',
  decided_by text,
  created_at timestamptz not null,
  decided_at timestamptz,
  decision_requested boolean not null default false
);
create index if not exists ytbot_mod_queue_status_idx on ytbot_mod_queue(status, created_at desc);

create table if not exists ytbot_mod_log (
  bot_id bigint primary key,
  action text not null,
  channel_id text,
  display_name text,
  reason text,
  actor text not null,
  message_id text,
  ok boolean not null default true,
  error text,
  created_at timestamptz not null
);

create table if not exists ytbot_games (
  bot_id bigint primary key,
  game text not null,
  video_id text,
  prompt text,
  answer text,
  reward integer not null default 0,
  status text not null,
  winner_channel_id text,
  winner_name text,
  started_by text,
  started_at timestamptz not null,
  ended_at timestamptz
);

create table if not exists ytbot_streams (
  video_id text primary key,
  title text,
  started_at timestamptz not null,
  ended_at timestamptz,
  messages integer not null default 0,
  bot_messages integer not null default 0,
  ai_replies integer not null default 0,
  commands integer not null default 0,
  unique_chatters integer not null default 0,
  coins_awarded bigint not null default 0,
  moderation_actions integer not null default 0,
  updated_at timestamptz not null default now()
);

-- YouTube channel ↔ website account (viewer types !link CODE in chat)
create table if not exists ytbot_links (
  channel_id text primary key,
  user_id uuid not null unique references users(id) on delete cascade,
  display_name text,
  linked_at timestamptz not null default now()
);
create table if not exists ytbot_link_codes (
  code text primary key,
  user_id uuid not null references users(id) on delete cascade,
  expires_at timestamptz not null
);

-- ───────── permissions: Super Admin full, Moderators can view + moderate (Owner already has *) ─────────
update roles set permissions = array(select distinct unnest(permissions || '{ytbot.view,ytbot.manage,ytbot.send,ytbot.moderate,ytbot.coins,ytbot.security}'::text[]))
  where key = 'super_admin';
update roles set permissions = array(select distinct unnest(permissions || '{ytbot.view,ytbot.moderate}'::text[]))
  where key = 'moderator';

-- ───────── defaults (module starts DISABLED; chance games & Discord bridge off) ─────────
insert into settings (key, value) values ('ytbot.config', '{"enabled": false, "mode": "smart"}'::jsonb)
on conflict (key) do nothing;

insert into ytbot_commands (name, aliases, type, builtin, response, description, permission, user_cooldown, global_cooldown) values
  ('help', '{commands,cmds}', 'builtin', 'help', '', 'List commands', 'everyone', 5, 3),
  ('discord', '{dc}', 'text', null, 'Join the PAVANI GAMING Discord 👉 {discord}', 'Discord invite', 'everyone', 5, 3),
  ('website', '{site,web}', 'text', null, 'PAVANI GAMING website 👉 {website}', 'Website link', 'everyone', 5, 3),
  ('socials', '{social,insta,instagram}', 'builtin', 'socials', '', 'Social links', 'everyone', 5, 3),
  ('guild', '{clan,join}', 'builtin', 'guild', '', 'Guild info & how to join', 'everyone', 5, 3),
  ('uid', '{ffid,id}', 'builtin', 'uid', '', 'Free Fire / guild ID', 'everyone', 5, 3),
  ('schedule', '{next,nextstream}', 'builtin', 'schedule', '', 'Next streams (IST)', 'everyone', 5, 3),
  ('uptime', '{}', 'builtin', 'uptime', '', 'How long we are live', 'everyone', 5, 3),
  ('rules', '{}', 'text', null, 'Chat rules: be respectful 🙏 no spam, no links, no hate, no self-promo. Enjoy the stream! 🔥', 'Chat rules', 'everyone', 5, 3),
  ('subscribe', '{sub}', 'text', null, 'New here? Subscribe & hit the 🔔 so you never miss a stream! ❤️', 'Subscribe reminder', 'everyone', 5, 3),
  ('lurk', '{}', 'text', null, '{user} is lurking 👀 Thanks for the support!', 'Lurk', 'everyone', 5, 3),
  ('hype', '{}', 'text', null, '🔥🔥 LET''S GOOO! Hype train for PAVANI! 🔥🔥', 'Hype', 'everyone', 30, 20),
  ('coins', '{points,balance,bal,wallet}', 'builtin', 'coins', '', 'Your coin balance', 'everyone', 5, 3),
  ('daily', '{}', 'builtin', 'daily', '', 'Daily coin bonus', 'everyone', 5, 3),
  ('top', '{leaderboard,lb,rich}', 'builtin', 'top', '', 'Coin leaderboard', 'everyone', 30, 20),
  ('give', '{gift,pay}', 'builtin', 'give', '', 'Give coins: !give @name 50', 'everyone', 15, 3),
  ('games', '{game}', 'builtin', 'games', '', 'Games list', 'everyone', 5, 3),
  ('ask', '{bujjii,bujji}', 'builtin', 'ask', '', 'Ask Bujjiii anything', 'everyone', 30, 3),
  ('link', '{}', 'builtin', 'link', '', 'Link your website account', 'everyone', 20, 3),
  ('poll', '{polls}', 'builtin', 'poll', '', 'Current website poll', 'everyone', 20, 15),
  ('vote', '{}', 'builtin', 'vote', '', 'Vote: !vote 2', 'everyone', 10, 3),
  ('bot', '{about}', 'text', null, 'I''m Bujjiii 🤖 PAVANI GAMING''s chat buddy. Commands: !help · Games: !games · Coins: !coins (just for fun, no real value).', 'About the bot', 'everyone', 5, 3),
  ('time', '{}', 'text', null, 'It''s {time} IST ⏰', 'Current time IST', 'everyone', 5, 3),
  ('startgame', '{sg}', 'builtin', 'startgame', '', 'Mods: start a chat game', 'moderator', 5, 3),
  ('endgame', '{eg}', 'builtin', 'endgame', '', 'Mods: end the current game', 'moderator', 5, 3),
  ('botpause', '{quiet}', 'builtin', 'pause', '', 'Mods: pause bot replies', 'moderator', 5, 3),
  ('botresume', '{unquiet}', 'builtin', 'resume', '', 'Mods: resume bot replies', 'moderator', 5, 3),
  ('addcoins', '{}', 'builtin', 'addcoins', '', 'Owner/admins: !addcoins @name 100', 'admin', 5, 3)
on conflict (name) do nothing;

insert into ytbot_timers (name, messages, interval_minutes, min_chat_lines, sort)
select * from (values
  ('Discord', array['Join our Discord family 👉 {discord} 💜'], 20, 15, 1),
  ('Coins & games', array['Earn {coinName} by chatting! !coins · !daily · !games 🪙 (just for fun, no real value)'], 25, 20, 2),
  ('Subscribe', array['Enjoying the stream? Like 👍 & subscribe 🔔 — it helps a lot! ❤️'], 30, 25, 3),
  ('Website', array['Schedule, guild, leaderboard & more 👉 {website}'], 35, 25, 4),
  ('Guild recruitment', array['Want to join the PAVANI guild? Type !guild for details ⚔️'], 45, 30, 5)
) as t(name, messages, interval_minutes, min_chat_lines, sort)
where not exists (select 1 from ytbot_timers);
