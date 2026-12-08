set search_path to pavani, public;

-- Official Discord invite → https://discord.gg/XjADQsmDru (never expires; same server as the previous invite).
-- Website, Discord bot and YouTube chat bot all read this one value (Dashboard → Social links).
update settings set value = jsonb_set(value, '{discord}', '"https://discord.gg/XjADQsmDru"'), updated_at = now()
  where key = 'social' and value->>'discord' is distinct from 'https://discord.gg/XjADQsmDru';
update settings set value = jsonb_set(value, '{discord_url}', '"https://discord.gg/XjADQsmDru"'), updated_at = now()
  where key = 'guild' and value->>'discord_url' is distinct from 'https://discord.gg/XjADQsmDru';

-- YouTube chat !dc / Discord timer follow the official link again
update ytbot_commands set response = '💜 Mana PG family Discord lo join avvandi 👉 {discord} 🫶 Customs, updates & full fun akkade ✨', updated_at = now()
  where name = 'discord';
update ytbot_timers set messages = array['💜 Mana PG family Discord lo join avvandi 👉 {discord} 🫶 Customs, updates & full fun akkade ✨'], updated_at = now()
  where name = 'Discord';
