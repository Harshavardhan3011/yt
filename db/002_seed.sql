set search_path to pavani, public;

-- System roles. Permissions are configurable from Owner → Roles; "*" means everything.
insert into roles (key, name, rank, permissions, requires_2fa, is_system) values
  ('owner',        'Owner',           100, '{*}', true, true),
  ('super_admin',  'Super Admin',      90, '{site.settings,content.manage,users.manage,roles.manage,guild.manage,teams.manage,stats.update,community.moderate,polls.manage,xp.manage,rewards.manage,events.manage,submissions.review,notifications.send,discord.manage,integrations.view,security.view,youtube.analytics}', true, true),
  ('admin',        'Admin',            80, '{content.manage,users.manage,guild.manage,teams.manage,stats.update,community.moderate,polls.manage,xp.manage,rewards.manage,events.manage,submissions.review,notifications.send,integrations.view}', true, true),
  ('guild_leader', 'Guild Leader',     70, '{guild.manage,teams.manage,stats.update,polls.manage,guild.announce,guild.rules}', true, true),
  ('co_leader',    'Guild Co-Leader',  65, '{guild.members,teams.manage,stats.update,guild.announce}', false, true),
  ('moderator',    'Moderator',        60, '{community.moderate}', false, true),
  ('team_manager', 'Team Manager',     50, '{teams.assigned,stats.submit}', false, true),
  ('squad_leader', 'Squad Leader',     45, '{teams.assigned}', false, true),
  ('guild_member', 'Guild Member',     20, '{guild.view}', false, true),
  ('fan',          'Fan',              10, '{}', false, true)
on conflict (key) do nothing;

insert into badges (key, name, description, icon, color) values
  ('og_fan',             'OG Fan',             'Here since the early days', 'flame', '#ff6a1a'),
  ('founder',            'Founder',            'Founding member of the community', 'crown', '#ffc53d'),
  ('top_supporter',      'Top Supporter',      'Always showing up for the stream', 'heart', '#ff2e88'),
  ('guild_member',       'Guild Member',       'Official PAVANI GAMING guildmate', 'shield', '#38bdf8'),
  ('squad_captain',      'Squad Captain',      'Leads a guild squad', 'swords', '#a78bfa'),
  ('competitive_player', 'Competitive Player', 'Part of a tournament roster', 'trophy', '#facc15'),
  ('community_champion', 'Community Champion', 'Makes the community better', 'sparkles', '#34d399'),
  ('moderator',          'Moderator',          'Keeps the community safe', 'gavel', '#60a5fa'),
  ('giveaway_winner',    'Giveaway Winner',    'Won a PAVANI GAMING giveaway', 'gift', '#f472b6')
on conflict (key) do nothing;

insert into settings (key, value) values
  ('features', '{"recruitment":true,"community":true,"polls":true,"fan_xp":true,"rewards":true,"web_push":true,"discord":true,"tournaments":false,"scrims":false,"giveaways":false,"maintenance":false,"fan_posts_need_approval":true,"application_screenshot":"optional"}'),
  ('xp', '{"daily_login":10,"streak_3":20,"streak_7":50,"poll_vote":5,"approved_post":15,"approved_fanart":25,"event_participation":30}'),
  ('levels', '[{"name":"New Fan","xp":0},{"name":"Active Fan","xp":100},{"name":"Super Fan","xp":500},{"name":"Elite Fan","xp":1000},{"name":"Legendary Fan","xp":2500},{"name":"Pavani VIP","xp":5000}]'),
  ('creator', '{"name":"PAVANI GAMING","tagline":"","intro":"","journey":"","streaming_journey":"","gameplay":"","categories":[],"business_email":"","collab_info":"","sponsor_info":"","contact_email":""}'),
  ('social', '{"youtube":"https://www.youtube.com/@PAVANI_GAMING","discord":"","instagram":"","x":"","facebook":""}'),
  ('guild', '{"name":"","guild_id":"","description":"","level":null,"max_members":50,"logo_url":"","banner_url":"","recruitment_open":true,"requirements":[],"discord_url":""}'),
  ('recruitment', '{"roles":["Rusher","Sniper","Support","IGL","Assaulter","All Rounder","Casual Player","Competitive Player"],"play_styles":["Aggressive","Balanced","Strategic","Passive / Support"],"ranks":["Bronze","Silver","Gold","Platinum","Diamond","Heroic","Elite Heroic","Master","Elite Master","Grandmaster"],"min_level":0}'),
  ('team_types', '["Regular Guild Squad","Competitive Tournament Team","Scrim Team","Casual Team","Main Roster","Substitute Roster"]'),
  ('discord', '{"channels":{"live":"","videos":"","announcements":"","guild":"","events":"","polls":""},"roles":{"notify":"","guild_member":"","live_ping":""},"stat_channels":{"subscribers":"","live_viewers":"","live_status":""}}')
on conflict (key) do nothing;
