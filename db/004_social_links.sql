set search_path to pavani, public;

-- Official PAVANI GAMING FF social links — settings["social"] is the single source of truth for the
-- website (nav, footer, home, about, contact, dashboards) and the Bujjiii bots (via /api/bot config +
-- /api/bot/ytbot knowledge). Edited afterwards in Dashboard → Admin → Social links.
-- Additive only: existing keys that are not listed here are kept.

insert into settings (key, value) values ('social', '{}'::jsonb) on conflict (key) do nothing;

update settings
   set value = coalesce(value, '{}'::jsonb) || jsonb_build_object(
         'youtube', 'https://www.youtube.com/@PAVANI_GAMING',
         'instagram', 'https://www.instagram.com/pavanigaming_27/',
         'discord', 'https://discord.gg/3zFZZTAYzC',
         'discord_server_id', '1505181089944178788',
         'website', 'https://pavanigaming.payxa.in'),
       updated_at = now()
 where key = 'social';

-- Guild settings had their own (empty) Discord invite; fill it so older readers agree with settings.social.
update settings
   set value = jsonb_set(value, '{discord_url}', '"https://discord.gg/3zFZZTAYzC"'), updated_at = now()
 where key = 'guild' and coalesce(value->>'discord_url', '') = '';

-- ───────── YouTube chat commands: !instagram / !insta / !ig, !youtube / !yt, !socials / !links ─────────
update ytbot_commands set aliases = '{social,links}', description = 'All official links', updated_at = now()
 where name = 'socials';

insert into ytbot_commands (name, aliases, type, builtin, response, description, permission, user_cooldown, global_cooldown) values
  ('instagram', '{insta,ig}', 'text', null, 'Follow PAVANI GAMING on Instagram 📸 👉 {instagram}', 'Instagram link', 'everyone', 5, 3),
  ('youtube', '{yt,channel}', 'text', null, 'Subscribe to PAVANI GAMING on YouTube 🔔 👉 {youtube}', 'YouTube channel', 'everyone', 5, 3),
  ('discord', '{dc}', 'text', null, 'Join the PAVANI GAMING Discord 👉 {discord}', 'Discord invite', 'everyone', 5, 3),
  ('website', '{site,web}', 'text', null, 'PAVANI GAMING website 👉 {website}', 'Website link', 'everyone', 5, 3)
on conflict (name) do nothing;

-- ───────── Live-stream promo timer for Instagram (Discord + Website timers already exist) ─────────
insert into ytbot_timers (name, messages, interval_minutes, min_chat_lines, sort)
select 'Instagram', array['Reels, clips & updates on Instagram 📸 👉 {instagram}', 'Follow PAVANI on Instagram for highlights 💜 👉 {instagram}'], 30, 20, 6
 where not exists (select 1 from ytbot_timers where name = 'Instagram');
