/** Website content types editable from Owner → Website content. Add a kind here and it appears in the CMS. */
export type CmsField = { key: string; label: string; type: "text" | "date" | "datetime" | "url" | "select"; options?: string[]; hint?: string };
export type CmsKind = { key: string; label: string; desc: string; media?: "image" | "file"; body?: string; fields: CmsField[]; publicPath: string };

export const CMS_KINDS: CmsKind[] = [
  { key: "milestone", label: "Milestones", desc: "Channel milestones shown on About & Achievements.", media: "image", body: "Description", publicPath: "/achievements", fields: [{ key: "date", label: "Date", type: "date" }] },
  {
    key: "achievement", label: "Achievements", desc: "Creator and guild achievements (real ones only).", media: "image", body: "Details", publicPath: "/achievements",
    fields: [{ key: "date", label: "Date", type: "date" }, { key: "scope", label: "Belongs to", type: "select", options: ["creator", "guild"] }],
  },
  {
    key: "gallery", label: "Gallery", desc: "Screenshots, thumbnails, highlights and event photos.", media: "image", body: "Caption", publicPath: "/gallery",
    fields: [{ key: "category", label: "Category", type: "select", options: ["screenshots", "thumbnails", "highlights", "guild", "events", "fanart"] }],
  },
  {
    key: "setup", label: "Gaming setup", desc: "Phone, PC, accessories and streaming gear.", media: "image", body: "Notes", publicPath: "/setup",
    fields: [
      { key: "category", label: "Group", type: "select", options: ["Mobile", "PC", "Streaming", "Accessories", "Audio"] },
      { key: "type", label: "Item type", type: "text", hint: "e.g. Phone, Mic, Trigger" },
      { key: "link", label: "Buy / info link", type: "url" },
    ],
  },
  { key: "faq", label: "FAQ", desc: "Questions & answers. Overrides the default FAQ once you add any.", body: "Answer", publicPath: "/faq", fields: [{ key: "group", label: "Group", type: "text", hint: "General, Guild, Live, Account…" }] },
  { key: "sponsor", label: "Sponsors & collabs", desc: "Brands and collaborations.", media: "image", body: "About", publicPath: "/about", fields: [{ key: "url", label: "Website", type: "url" }] },
  { key: "event", label: "Schedule events", desc: "Non-YouTube events for the Schedule page (stream specials, guild events).", media: "image", body: "Details", publicPath: "/schedule", fields: [{ key: "at", label: "Date & time (IST)", type: "datetime" }] },
  { key: "rule", label: "Public guild rules", desc: "Rules shown publicly on the Guild page (guild-only rules live in Guild leadership).", body: "Rule text (Markdown)", media: "file", publicPath: "/guild#rules", fields: [] },
  { key: "legal", label: "Legal pages", desc: "Replace the default Privacy Policy or Terms.", body: "Page text (Markdown)", publicPath: "/privacy", fields: [{ key: "page", label: "Page", type: "select", options: ["privacy", "terms"] }] },
];

export const CONTENT_STATUSES = ["draft", "scheduled", "published", "unpublished", "archived"] as const;

export const ALL_PERMISSIONS: { key: string; label: string; group: string }[] = [
  { key: "site.settings", label: "Site settings & feature toggles", group: "Owner" },
  { key: "youtube.analytics", label: "YouTube analytics", group: "Owner" },
  { key: "revenue.view", label: "Revenue: view earnings", group: "Owner" },
  { key: "revenue.manage", label: "Revenue: add / remove income entries", group: "Owner" },
  { key: "ytbot.view", label: "YouTube bot: view status, chat & analytics", group: "YouTube bot" },
  { key: "ytbot.manage", label: "YouTube bot: AI, commands, timers, games, settings", group: "YouTube bot" },
  { key: "ytbot.send", label: "YouTube bot: send messages to live chat", group: "YouTube bot" },
  { key: "ytbot.moderate", label: "YouTube bot: moderation queue & timeouts", group: "YouTube bot" },
  { key: "ytbot.coins", label: "YouTube bot: adjust viewer coins", group: "YouTube bot" },
  { key: "ytbot.security", label: "YouTube bot: enable/disable, credentials & approvals", group: "YouTube bot" },
  { key: "integrations.view", label: "Integration health", group: "Owner" },
  { key: "security.view", label: "Security logs", group: "Owner" },
  { key: "users.manage", label: "Manage users", group: "Admin" },
  { key: "roles.manage", label: "Manage roles & permissions", group: "Admin" },
  { key: "content.manage", label: "Website content & videos", group: "Admin" },
  { key: "notifications.send", label: "Send notifications", group: "Admin" },
  { key: "discord.manage", label: "Discord settings", group: "Admin" },
  { key: "submissions.review", label: "Contact inbox & submissions", group: "Admin" },
  { key: "events.manage", label: "Giveaways, tournaments & scrims", group: "Admin" },
  { key: "rewards.manage", label: "Rewards & claims", group: "Community" },
  { key: "xp.manage", label: "XP, levels & badges", group: "Community" },
  { key: "polls.manage", label: "Polls", group: "Community" },
  { key: "community.moderate", label: "Moderate community", group: "Community" },
  { key: "guild.manage", label: "Full guild management", group: "Guild" },
  { key: "guild.members", label: "Guild members & applications", group: "Guild" },
  { key: "guild.rules", label: "Guild rules & documents", group: "Guild" },
  { key: "guild.announce", label: "Guild announcements", group: "Guild" },
  { key: "teams.manage", label: "All squads & teams", group: "Guild" },
  { key: "teams.assigned", label: "Assigned teams only", group: "Guild" },
  { key: "stats.update", label: "Verify & record stats", group: "Guild" },
  { key: "stats.submit", label: "Submit stats for review", group: "Guild" },
  { key: "guild.view", label: "Guildmate area", group: "Guild" },
];
