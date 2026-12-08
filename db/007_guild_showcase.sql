-- 007: guildmate show-off — in-game rank stats + a showcase screenshot on the player profile.
-- Additive only: no existing column or row is changed.
set search_path = pavani, public;

alter table player_profiles add column if not exists stats jsonb not null default '{}'::jsonb;
alter table player_profiles add column if not exists showcase_url text;

-- Daily game updates are posts of kind 'update'; this keeps a member's own feed fast.
create index if not exists posts_author_kind_idx on posts(author_id, kind, created_at desc);
