set search_path to pavani, public;

-- ═══════════════ YouTube chat bot: PAVANI's chat commands (cute versions), timers, guild/UID facts, chat XP ═══════════════
-- Idempotent: safe to run again. Only touches the commands / timers named here; everything else is left as it is.
-- {user} {discord} {instagram} {website} {youtube} {guildId} {result} are filled in by the bot.

insert into ytbot_commands (name, aliases, type, builtin, response, description, permission, user_cooldown, global_cooldown) values
  ('bigfan',    '{fan,bf}',                    'text', null, 'Awww tq soooo much {user} 🥹💖 Nuvvu PAVANI ki biggest fan ani maaku telusu 🫶 Love you 🌝✨', 'Thank a big fan', 'everyone', 30, 10),
  ('hi',        '{hii,hey}',                   'text', null, 'Hiii {user} 👋💖 Welcome to PAVANI''s live ✨ Mee rakatho stream inka cute ayyindi 🫶🌸', 'Say hi', 'everyone', 30, 5),
  ('hello',     '{helo}',                      'text', null, 'Hellooo {user} 🥰 Welcome to the stream ♥️✨ Kurchoni enjoy cheyandi, chat lo vibe avvandi 💜', 'Say hello', 'everyone', 30, 5),
  ('newsub',    '{newsubscriber,subbed}',      'text', null, 'Tq soooo much {user} for subscribing 🥹💖 Welcome to the PG family ✨ Enjoy the live 🫶🌝', 'Thank a new subscriber', 'everyone', 30, 5),
  ('upi',       '{direct,upiid}',              'text', null, '💸 UPI ID: pavanigaming@ibl 💜 Mee support ki chala chala thanks {user} 🥹🫶✨', 'UPI ID', 'everyone', 20, 15),
  ('drt',       '{directchance}',              'text', null, '🎯 DIRECT CHANCE kosam QR/UPI ki ₹60 pay cheyandi or ₹60 Super Chat 💜 (1v1, 1v2, 1v3, 1v4, 2v4) · 1v6 / 2v6 / 3v6 aadalante ₹80 ✨ UPI: pavanigaming@ibl 🫶', 'Direct chance price', 'everyone', 20, 20),
  ('dtc',       '{rates}',                     'text', null, '🎯 DIRECT CHANCE rates 💜 1v1 / 1v2 = ₹40 · 1v3 / 1v4 = ₹50 · 2v4 / 4v4 = ₹60 ✨ QR ki pay cheyandi or Super Chat cheyandi 🫶', 'Mods: direct chance rates', 'moderator', 0, 15),
  ('guildid',   '{teamid,teampg}',             'text', null, '⚔️ TEAM PG Guild ID: {guildId} 💜 Join avvalante website lo apply cheyandi 👉 {website}/guild/apply ✨', 'Mods: TEAM PG guild ID', 'moderator', 0, 15),
  ('l',         '{like,lss}',                  'text', null, '💗 LIKE 👍 SHARE 🔁 SUBSCRIBE 🔔 guys! Mee chinna support PAVANI ki chala pedda happiness 🥹✨', 'Mods: like/share/subscribe', 'moderator', 0, 30),
  ('apply',     '{guildapply,recruit}',        'text', null, '⚔️ PG Guild lo join avvalani unda? 💜 Ikkada apply cheyandi 👉 {website}/guild/apply ✨ Updates kosam !discord 🫶', 'Guild apply link', 'everyone', 30, 20),
  ('xp',        '{level,myxp}',                'text', null, '🏆 Live chat lo chat chesthe website lo XP vastundi 💜 {website}/dashboard/security lo code teesukoni !link CODE type cheyandi ✨', 'How to earn website XP', 'everyone', 60, 20),
  ('discord',   '{dc}',                        'text', null, '💜 Mana PG family Discord lo join avvandi 👉 {discord} 🫶 Customs, updates & full fun akkade ✨', 'Discord invite', 'everyone', 30, 20),
  ('instagram', '{insta,ig}',                  'text', null, '📸 PAVANI ni Instagram lo follow avvandi 💜 👉 {instagram} ✨ Reels, clips & cute updates anni akkade 🫶', 'Instagram link', 'everyone', 30, 20),
  ('website',   '{site,web}',                  'text', null, '🌐 PAVANI GAMING website 👉 {website} 💜 Schedule, guild apply, leaderboard, polls & XP anni okkachota ✨', 'Website link', 'everyone', 30, 20),
  ('youtube',   '{yt,channel}',                'text', null, '🔔 PAVANI GAMING channel 👉 {youtube} 💖 Subscribe chesi bell kottandi ✨', 'YouTube channel', 'everyone', 30, 20),
  ('subscribe', '{sub}',                       'text', null, '🔔 Inka subscribe cheyaleda? Subscribe & bell press cheyandi, PAVANI streams eppudu miss avvaru 💖✨', 'Subscribe reminder', 'everyone', 30, 20),
  ('rules',     '{}',                          'text', null, '📜 Chat rules: respect ivvandi 🙏 no spam, no links, no hate, no 18+ ❌ Cute ga, happy ga undandi 💜✨', 'Chat rules', 'everyone', 30, 20),
  ('lurk',      '{}',                          'text', null, '{user} silent ga lurking 👀💜 Support ki thanks ✨', 'Lurk', 'everyone', 30, 5),
  ('bot',       '{about}',                     'text', null, '🤖 Nenu PG MANAGER — PAVANI GAMING live manager 💜 Commands kosam !help · Links: !socials ✨', 'About PG MANAGER', 'everyone', 30, 20)
on conflict (name) do update set
  aliases = excluded.aliases, type = excluded.type, builtin = excluded.builtin, response = excluded.response, description = excluded.description,
  permission = excluded.permission, user_cooldown = excluded.user_cooldown, global_cooldown = excluded.global_cooldown, enabled = true, updated_at = now();

-- built-in commands keep their code; only the wording around the result changes
update ytbot_commands set aliases = '{ffid,id,gameid}', response = '🎮 {result} 💜 Request pampandi, kalisi aadudham ✨🫶', updated_at = now() where name = 'uid';
update ytbot_commands set aliases = '{manager,pgmanager}', updated_at = now() where name = 'ask';

-- timers: cute texts, games removed (chat games are paused), guild apply + website XP added
delete from ytbot_timers where name in ('Coins & games', 'Subscribe');
insert into ytbot_timers (name, messages, interval_minutes, min_chat_lines, enabled, sort)
select v.name, v.messages, v.interval_minutes, v.min_chat_lines, true, v.sort from (values
  ('Discord',           array['💜 Mana PG family Discord lo join avvandi 👉 {discord} 🫶 Customs, updates & full fun akkade ✨'], 20, 15, 1),
  ('Like & subscribe',  array['💗 LIKE 👍 SHARE 🔁 SUBSCRIBE 🔔 guys! Mee chinna support PAVANI ki chala pedda happiness 🥹✨'], 15, 15, 2),
  ('Instagram',         array['📸 PAVANI ni Instagram lo follow avvandi 💜 👉 {instagram} ✨', '📸 Reels, clips & cute updates kosam Instagram 👉 {instagram} 🫶💖'], 30, 20, 3),
  ('Website',           array['🌐 {website} 💜 Schedule, guild apply, leaderboard, polls & XP — anni okkachota ✨'], 35, 20, 4),
  ('Guild recruitment', array['⚔️ PG Guild lo join avvalani unda? 👉 {website}/guild/apply 💜 Apply chesi TEAM PG lo bhaagam avvandi ✨'], 45, 25, 5),
  ('Earn website XP',   array['🏆 Chat chesthe website lo XP vastundi 💜 {website}/dashboard/security lo code teesukoni !link CODE type cheyandi ✨'], 40, 25, 6),
  ('Direct chance',     array['🎯 Direct chance kavala? !drt type cheyandi 💜 UPI: pavanigaming@ibl ✨🫶'], 40, 30, 7)
) as v(name, messages, interval_minutes, min_chat_lines, sort)
where not exists (select 1 from ytbot_timers t where t.name = v.name);
update ytbot_timers t set messages = v.messages, interval_minutes = v.interval_minutes, min_chat_lines = v.min_chat_lines, sort = v.sort, updated_at = now()
from (values
  ('Discord',           array['💜 Mana PG family Discord lo join avvandi 👉 {discord} 🫶 Customs, updates & full fun akkade ✨'], 20, 15, 1),
  ('Instagram',         array['📸 PAVANI ni Instagram lo follow avvandi 💜 👉 {instagram} ✨', '📸 Reels, clips & cute updates kosam Instagram 👉 {instagram} 🫶💖'], 30, 20, 3),
  ('Website',           array['🌐 {website} 💜 Schedule, guild apply, leaderboard, polls & XP — anni okkachota ✨'], 35, 20, 4),
  ('Guild recruitment', array['⚔️ PG Guild lo join avvalani unda? 👉 {website}/guild/apply 💜 Apply chesi TEAM PG lo bhaagam avvandi ✨'], 45, 25, 5)
) as v(name, messages, interval_minutes, min_chat_lines, sort)
where t.name = v.name;

-- facts the bot answers from (!uid, "uid enti?", "direct chance ela?")
insert into ytbot_knowledge (topic, keywords, text)
select v.topic, v.keywords, v.text from (values
  ('uid',           '{uid,ffid,"game id","free fire id"}'::text[], 'PAVANI''s Free Fire UID: 3476931949'),
  ('direct chance', '{direct,"direct chance",drt,1v1,1v4,2v4,price,rate}'::text[], 'Direct chance: QR/UPI ki ₹60 or ₹60 Super Chat (1v1-1v4, 2v4) · 1v6/2v6/3v6 ki ₹80 · UPI: pavanigaming@ibl · type !drt'),
  ('upi',           '{upi,qr,pay,support,donate}'::text[], 'UPI ID: pavanigaming@ibl 💜 thanks for supporting PAVANI'),
  ('guild apply',   '{guild,apply,join,recruit,"team pg"}'::text[], 'TEAM PG guild ID 3040093376 · apply on the website: https://pavanigaming.payxa.in/guild/apply')
) as v(topic, keywords, text)
where not exists (select 1 from ytbot_knowledge k where lower(k.topic) = v.topic);

-- guild ID on the website (empty until now), name only if it was never set
update settings set value = jsonb_set(value, '{guild_id}', '"3040093376"') where key = 'guild' and coalesce(value->>'guild_id', '') = '';
update settings set value = jsonb_set(value, '{name}', '"TEAM PG"') where key = 'guild' and coalesce(value->>'name', '') = '';

-- website XP for YouTube live chat (viewers who linked their channel with !link)
update settings set value = value || '{"yt_chat": 2, "yt_stream": 10, "yt_chat_cap": 40}'::jsonb
  where key = 'xp' and not (value ? 'yt_chat');

-- chat games paused in YouTube chat for now (turn back on in YouTube Bot Manager → Games)
insert into settings (key, value) values ('ytbot.config', '{"games": {"enabled": false, "funCommands": false}}'::jsonb)
on conflict (key) do update set value = jsonb_set(settings.value, '{games}',
  coalesce(settings.value->'games', '{}'::jsonb) || '{"enabled": false, "funCommands": false}'::jsonb);
