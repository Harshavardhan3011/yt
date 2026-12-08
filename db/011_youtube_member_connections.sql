-- 011: Individual member read-only YouTube channel connections (independent of creator analytics & YT live chat bot).
set search_path to pavani, public;

alter table oauth_states drop constraint if exists oauth_states_mode_check;
alter table oauth_states add constraint oauth_states_mode_check
  check (mode in ('login','link','ytowner','ytanalytics','ytmember'));

create table if not exists youtube_connections (
  user_id uuid primary key references users(id) on delete cascade,
  channel_id text unique not null,
  channel_title text not null,
  channel_handle text,
  channel_url text not null,
  avatar_url text,
  subscriber_count bigint,
  hidden_subscriber_count boolean not null default false,
  view_count bigint,
  video_count integer,
  public_visible boolean not null default false,
  status text not null default 'connected' check (status in ('connected','needs_reconnect','revoked','missing_channel','error')),
  last_error text,
  encrypted_refresh_token text,
  scopes text[] not null default '{}',
  connected_at timestamptz not null default now(),
  last_synced_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists youtube_connections_channel_idx on youtube_connections(channel_id);
create index if not exists youtube_connections_public_idx
  on youtube_connections(user_id)
  where public_visible = true and status = 'connected';

create table if not exists youtube_pending_selections (
  id text primary key,
  user_id uuid not null references users(id) on delete cascade,
  session_id text,
  encrypted_refresh_token text,
  scopes text[] not null default '{}',
  channels jsonb not null,
  next_path text not null default '/dashboard/security',
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

create index if not exists youtube_pending_sel_user_idx on youtube_pending_selections(user_id, created_at desc);
create index if not exists youtube_pending_sel_exp_idx on youtube_pending_selections(expires_at);
