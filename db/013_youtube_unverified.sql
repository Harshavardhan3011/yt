-- 013: allow a manually entered (unverified) member YouTube channel next to Google-verified ones.
-- Widens the status check only; no rows are changed. Verified features keep filtering on status = 'connected'.
set search_path to pavani, public;

alter table youtube_connections drop constraint if exists youtube_connections_status_check;
alter table youtube_connections add constraint youtube_connections_status_check
  check (status in ('connected','needs_reconnect','revoked','missing_channel','error','unverified'));
