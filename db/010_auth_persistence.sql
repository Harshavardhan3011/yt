-- 010: Persistent sessions, OAuth state binding/idempotency & account onboarding progress.
set search_path to pavani, public;

-- 1. Account linking timestamps & persisted onboarding progress
alter table users
  add column if not exists discord_linked_at timestamptz,
  add column if not exists google_linked_at timestamptz,
  add column if not exists onboarding_progress jsonb not null default '{}'::jsonb;

update users
set discord_linked_at = coalesce(discord_linked_at, updated_at, created_at)
where discord_id is not null and discord_linked_at is null;

update users
set google_linked_at = coalesce(google_linked_at, updated_at, created_at)
where google_id is not null and google_linked_at is null;

-- 2. Session lifecycle metadata (sliding renewal, admin vs member policies, revocation reason)
alter table sessions
  add column if not exists session_kind text not null default 'member' check (session_kind in ('admin','member')),
  add column if not exists max_expires_at timestamptz,
  add column if not exists auth_method text,
  add column if not exists revoked_at timestamptz,
  add column if not exists revoke_reason text;

update sessions s
set session_kind = case
      when exists (
        select 1 from user_roles ur
        where ur.user_id = s.user_id and ur.role_key in ('owner','super_admin','admin')
      ) then 'admin'
      else 'member'
    end,
    max_expires_at = coalesce(s.max_expires_at, s.created_at + interval '90 days')
where s.max_expires_at is null;

create index if not exists sessions_active_idx
  on sessions(user_id, expires_at)
  where revoked_at is null;

-- 3. Server-verified OAuth state table (CSRF binding to user/session + idempotent back-navigation)
create table if not exists oauth_states (
  id text primary key,
  provider text not null check (provider in ('google','discord')),
  mode text not null check (mode in ('login','link','ytowner','ytanalytics')),
  user_id uuid references users(id) on delete cascade,
  session_id text,
  origin text not null,
  redirect_uri text not null,
  next_path text not null default '',
  result_redirect text,
  error_code text,
  used_at timestamptz,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

create index if not exists oauth_states_expires_idx on oauth_states(expires_at);
create index if not exists oauth_states_user_idx on oauth_states(user_id, created_at desc);
