-- PAVANI GAMING FF — core schema. Everything lives in its own "pavani" schema
-- so it never collides with other tables in the shared Supabase database.
create schema if not exists pavani;
set search_path to pavani, public;

create extension if not exists citext with schema public;

-- ───────────────────────── Users, roles, sessions ─────────────────────────
create table if not exists users (
  id uuid primary key default gen_random_uuid(),
  email public.citext unique,
  username public.citext unique,
  ff_uid text unique,
  display_name text not null,
  avatar_url text,
  password_hash text,
  must_change_password boolean not null default false,
  email_verified_at timestamptz,
  status text not null default 'active' check (status in ('active','suspended','deactivated')),
  totp_secret text,
  totp_enabled boolean not null default false,
  google_id text unique,
  discord_id text unique,
  discord_username text,
  xp integer not null default 0,
  login_streak integer not null default 0,
  last_login_day date,
  notification_prefs jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists roles (
  key text primary key,
  name text not null,
  rank integer not null default 10,
  permissions text[] not null default '{}',
  requires_2fa boolean not null default false,
  is_system boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists user_roles (
  user_id uuid not null references users(id) on delete cascade,
  role_key text not null references roles(key) on delete cascade,
  granted_by uuid references users(id) on delete set null,
  primary key (user_id, role_key)
);

create table if not exists sessions (
  id text primary key,                     -- sha256 of the cookie token
  user_id uuid not null references users(id) on delete cascade,
  mfa_passed boolean not null default false,
  ip text,
  user_agent text,
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  expires_at timestamptz not null
);
create index if not exists sessions_user_idx on sessions(user_id);

create table if not exists otp_codes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references users(id) on delete cascade,
  email public.citext not null,
  purpose text not null,                   -- verify_email | reset_password | change_email | login | two_factor
  code_hash text not null,
  payload jsonb not null default '{}'::jsonb,
  attempts integer not null default 0,
  expires_at timestamptz not null,
  consumed_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists otp_lookup_idx on otp_codes(email, purpose, created_at desc);

create table if not exists recovery_codes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  code_hash text not null,
  used_at timestamptz
);

create table if not exists audit_log (
  id bigserial primary key,
  actor_id uuid references users(id) on delete set null,
  action text not null,                    -- auth.login, role.grant, stats.update, content.publish …
  target text,
  meta jsonb not null default '{}'::jsonb,
  ip text,
  created_at timestamptz not null default now()
);
create index if not exists audit_action_idx on audit_log(action, created_at desc);

create table if not exists settings (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);

-- ───────────────────────── Website content (CMS) ─────────────────────────
create table if not exists content_items (
  id uuid primary key default gen_random_uuid(),
  kind text not null,      -- announcement, gallery, achievement, milestone, setup, faq, sponsor, featured_video, rule, resource, event, social
  title text not null default '',
  body text not null default '',
  media_url text,
  data jsonb not null default '{}'::jsonb,
  status text not null default 'published' check (status in ('draft','scheduled','published','unpublished','archived')),
  visibility text not null default 'public' check (visibility in ('public','fans','guild','team','staff')),
  team_id uuid,
  pinned boolean not null default false,
  sort integer not null default 0,
  publish_at timestamptz,
  created_by uuid references users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists content_kind_idx on content_items(kind, status, sort);

create table if not exists rule_acceptances (
  item_id uuid not null references content_items(id) on delete cascade,
  user_id uuid not null references users(id) on delete cascade,
  accepted_at timestamptz not null default now(),
  primary key (item_id, user_id)
);

-- ───────────────────────── YouTube cache ─────────────────────────
create table if not exists yt_videos (
  id text primary key,
  title text not null,
  description text not null default '',
  thumbnail text,
  published_at timestamptz,
  duration_s integer,
  views bigint,
  likes bigint,
  comments bigint,
  kind text not null default 'video' check (kind in ('video','short','live','upcoming','replay')),
  privacy text,
  scheduled_start timestamptz,
  actual_start timestamptz,
  actual_end timestamptz,
  concurrent_viewers integer,
  categories text[] not null default '{}',
  categories_locked boolean not null default false,
  featured boolean not null default false,
  hidden boolean not null default false,
  raw jsonb,
  updated_at timestamptz not null default now()
);
create index if not exists yt_videos_kind_idx on yt_videos(kind, published_at desc);

create table if not exists yt_playlists (
  id text primary key,
  title text not null,
  description text not null default '',
  thumbnail text,
  item_count integer,
  video_ids text[] not null default '{}',
  updated_at timestamptz not null default now()
);

create table if not exists yt_events (
  video_id text not null,
  event text not null,                     -- live_started, upcoming, ended, new_video, new_short, reminder
  created_at timestamptz not null default now(),
  primary key (video_id, event)
);

create table if not exists favourites (
  user_id uuid not null references users(id) on delete cascade,
  video_id text not null,
  created_at timestamptz not null default now(),
  primary key (user_id, video_id)
);

-- ───────────────────────── Guild ─────────────────────────
create table if not exists player_profiles (
  user_id uuid primary key references users(id) on delete cascade,
  ign text not null,
  ff_level integer,
  current_rank text,
  highest_rank text,
  guild_role text not null default 'member',    -- leader, co_leader, manager, member
  game_roles text[] not null default '{}',
  bio text,
  featured boolean not null default false,
  achievements text[] not null default '{}',
  updated_at timestamptz not null default now()
);

create table if not exists applications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references users(id) on delete set null,
  player_name text not null,
  ign text not null,
  ff_uid text not null,
  ff_level integer not null,
  current_rank text not null,
  highest_rank text,
  game_roles text[] not null default '{}',
  play_style text not null,
  experience text,
  discord_username text,
  screenshot_url text,
  reason text not null,
  contact_email public.citext,
  extra jsonb not null default '{}'::jsonb,
  rules_accepted boolean not null default false,
  status text not null default 'submitted' check (status in ('submitted','pending','trial','info_requested','accepted','rejected')),
  decision_note text,
  reviewed_by uuid references users(id) on delete set null,
  created_user_id uuid references users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists applications_status_idx on applications(status, created_at desc);

create table if not exists teams (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  logo_url text,
  description text not null default '',
  team_type text not null default 'regular',
  manager_id uuid references users(id) on delete set null,
  captain_id uuid references users(id) on delete set null,
  active boolean not null default true,
  visibility text not null default 'public' check (visibility in ('public','private')),
  achievements text[] not null default '{}',
  created_at timestamptz not null default now()
);

create table if not exists team_members (
  team_id uuid not null references teams(id) on delete cascade,
  user_id uuid not null references users(id) on delete cascade,
  game_role text,
  roster text not null default 'main' check (roster in ('main','sub')),
  primary key (team_id, user_id)
);

create table if not exists roster_requests (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references teams(id) on delete cascade,
  requested_by uuid references users(id) on delete set null,
  action text not null,                     -- add, remove, move_sub, move_main, role
  user_id uuid references users(id) on delete cascade,
  payload jsonb not null default '{}'::jsonb,
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  reviewed_by uuid references users(id) on delete set null,
  created_at timestamptz not null default now()
);

-- Matches & performance. A personal submission is a match with team_id null and one player row.
create table if not exists matches (
  id uuid primary key default gen_random_uuid(),
  team_id uuid references teams(id) on delete cascade,
  title text not null default '',
  mode text not null default 'Battle Royale',
  played_at timestamptz not null default now(),
  placement integer,
  won boolean not null default false,
  points integer not null default 0,
  screenshot_url text,
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  note text,
  submitted_by uuid references users(id) on delete set null,
  reviewed_by uuid references users(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists matches_team_idx on matches(team_id, played_at desc);

create table if not exists match_players (
  match_id uuid not null references matches(id) on delete cascade,
  user_id uuid not null references users(id) on delete cascade,
  kills integer not null default 0,
  damage integer not null default 0,
  headshots integer not null default 0,
  assists integer not null default 0,
  survival_s integer not null default 0,
  points integer not null default 0,
  died boolean not null default true,
  primary key (match_id, user_id)
);

-- ───────────────────────── Community ─────────────────────────
create table if not exists posts (
  id uuid primary key default gen_random_uuid(),
  author_id uuid references users(id) on delete set null,
  kind text not null default 'post' check (kind in ('post','announcement','fanart','clip','update')),
  body text not null default '',
  media_urls text[] not null default '{}',
  link_url text,
  visibility text not null default 'public' check (visibility in ('public','guild','team')),
  team_id uuid references teams(id) on delete cascade,
  status text not null default 'published' check (status in ('pending','scheduled','published','rejected','removed')),
  pinned boolean not null default false,
  featured boolean not null default false,
  publish_at timestamptz,
  edited_at timestamptz,
  xp_awarded boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists posts_feed_idx on posts(status, visibility, created_at desc);

create table if not exists post_reactions (
  post_id uuid not null references posts(id) on delete cascade,
  user_id uuid not null references users(id) on delete cascade,
  reaction text not null default 'fire',
  primary key (post_id, user_id)
);

create table if not exists comments (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references posts(id) on delete cascade,
  parent_id uuid references comments(id) on delete cascade,
  author_id uuid references users(id) on delete set null,
  body text not null,
  status text not null default 'published' check (status in ('published','removed')),
  created_at timestamptz not null default now()
);

create table if not exists reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid references users(id) on delete set null,
  target_type text not null,
  target_id text not null,
  reason text not null,
  status text not null default 'open' check (status in ('open','resolved','dismissed')),
  resolution text,
  resolved_by uuid references users(id) on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists polls (
  id uuid primary key default gen_random_uuid(),
  question text not null,
  description text not null default '',
  options jsonb not null,                  -- [{ "id": "a", "label": "Free Fire Ranked" }]
  multi boolean not null default false,
  anonymous boolean not null default false,
  visibility text not null default 'public' check (visibility in ('public','guild','team')),
  team_id uuid references teams(id) on delete cascade,
  starts_at timestamptz not null default now(),
  ends_at timestamptz,
  status text not null default 'open' check (status in ('draft','open','closed')),
  announced boolean not null default false,
  created_by uuid references users(id) on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists poll_votes (
  poll_id uuid not null references polls(id) on delete cascade,
  user_id uuid not null references users(id) on delete cascade,
  option_id text not null,
  created_at timestamptz not null default now(),
  primary key (poll_id, user_id, option_id)
);

-- ───────────────────────── XP, badges, rewards ─────────────────────────
create table if not exists xp_events (
  id bigserial primary key,
  user_id uuid not null references users(id) on delete cascade,
  amount integer not null,
  reason text not null,
  ref text,
  day date,
  note text,
  granted_by uuid references users(id) on delete set null,
  created_at timestamptz not null default now()
);
create unique index if not exists xp_once_per_day on xp_events(user_id, reason, day) where day is not null;
create unique index if not exists xp_once_per_ref on xp_events(user_id, reason, ref) where ref is not null;
create index if not exists xp_user_idx on xp_events(user_id, created_at desc);

create table if not exists badges (
  id uuid primary key default gen_random_uuid(),
  key text unique not null,
  name text not null,
  description text not null default '',
  icon text not null default 'award',
  color text not null default '#ff6a1a',
  created_at timestamptz not null default now()
);

create table if not exists user_badges (
  user_id uuid not null references users(id) on delete cascade,
  badge_id uuid not null references badges(id) on delete cascade,
  granted_by uuid references users(id) on delete set null,
  granted_at timestamptz not null default now(),
  primary key (user_id, badge_id)
);

create table if not exists rewards (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  description text not null default '',
  image_url text,
  min_level_xp integer not null default 0,
  stock integer,
  status text not null default 'published' check (status in ('draft','scheduled','published','unpublished','archived')),
  publish_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists reward_claims (
  id uuid primary key default gen_random_uuid(),
  reward_id uuid not null references rewards(id) on delete cascade,
  user_id uuid not null references users(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  note text,
  reviewed_by uuid references users(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (reward_id, user_id)
);

-- ───────────────────────── Coming-soon modules ─────────────────────────
create table if not exists events (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('tournament','scrim','giveaway')),
  title text not null,
  description text not null default '',
  banner_url text,
  rules text not null default '',
  prizes text not null default '',
  eligibility text not null default '',
  event_at timestamptz,
  status text not null default 'draft' check (status in ('draft','scheduled','published','unpublished','archived')),
  publish_at timestamptz,
  registrations_open boolean not null default false,
  data jsonb not null default '{}'::jsonb,
  created_by uuid references users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists event_entries (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references events(id) on delete cascade,
  user_id uuid references users(id) on delete cascade,
  team_id uuid references teams(id) on delete cascade,
  data jsonb not null default '{}'::jsonb,
  status text not null default 'pending' check (status in ('pending','approved','rejected','winner')),
  created_at timestamptz not null default now()
);

create table if not exists notify_me (
  topic text not null,                      -- tournaments | scrims | giveaways | stream:<id>
  user_id uuid references users(id) on delete cascade,
  push_endpoint text,
  created_at timestamptz not null default now()
);
create unique index if not exists notify_me_user on notify_me(topic, user_id) where user_id is not null;
create unique index if not exists notify_me_push on notify_me(topic, push_endpoint) where push_endpoint is not null;

-- ───────────────────────── Notifications ─────────────────────────
create table if not exists broadcasts (
  id uuid primary key default gen_random_uuid(),
  category text not null,
  title text not null,
  body text not null default '',
  url text,
  image text,
  audience jsonb not null default '{"type":"all"}'::jsonb,
  channels text[] not null default '{site,push,discord}',
  status text not null default 'scheduled' check (status in ('scheduled','sending','sent','cancelled','failed')),
  send_at timestamptz not null default now(),
  dedupe_key text unique,
  is_test boolean not null default false,
  stats jsonb not null default '{}'::jsonb,
  created_by uuid references users(id) on delete set null,
  created_at timestamptz not null default now(),
  sent_at timestamptz
);
create index if not exists broadcasts_due_idx on broadcasts(status, send_at);

create table if not exists notifications (
  id bigserial primary key,
  user_id uuid not null references users(id) on delete cascade,
  broadcast_id uuid references broadcasts(id) on delete set null,
  category text not null,
  title text not null,
  body text not null default '',
  url text,
  image text,
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists notifications_user_idx on notifications(user_id, created_at desc);

create table if not exists push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references users(id) on delete cascade,
  endpoint text unique not null,
  p256dh text not null,
  auth text not null,
  user_agent text,
  categories text[],                       -- for guests; logged-in users use notification_prefs
  failures integer not null default 0,
  last_success_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists push_deliveries (
  id bigserial primary key,
  broadcast_id uuid references broadcasts(id) on delete cascade,
  subscription_id uuid references push_subscriptions(id) on delete cascade,
  ok boolean not null,
  status_code integer,
  error text,
  attempts integer not null default 1,
  created_at timestamptz not null default now()
);
create index if not exists push_deliveries_bc_idx on push_deliveries(broadcast_id);

create table if not exists discord_outbox (
  id uuid primary key default gen_random_uuid(),
  broadcast_id uuid references broadcasts(id) on delete cascade,
  kind text not null,                      -- channel | dm
  target text,                             -- channel key or discord user id
  payload jsonb not null,
  status text not null default 'pending' check (status in ('pending','claimed','sent','failed')),
  attempts integer not null default 0,
  last_error text,
  claimed_at timestamptz,
  sent_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists discord_outbox_status_idx on discord_outbox(status, created_at);

create table if not exists discord_link_codes (
  code text primary key,
  user_id uuid not null references users(id) on delete cascade,
  expires_at timestamptz not null
);

-- ───────────────────────── Contact ─────────────────────────
create table if not exists contact_messages (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  email public.citext not null,
  kind text not null default 'general',
  subject text not null default '',
  message text not null,
  status text not null default 'new' check (status in ('new','in_progress','responded','closed')),
  response text,
  responded_by uuid references users(id) on delete set null,
  created_at timestamptz not null default now()
);
