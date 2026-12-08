-- 008: revenue ledger + staff accounts are not fans.
set search_path = pavani, public;

-- Every rupee recorded on the site, by category. Live chat rows come from the bot (exact YouTube amounts);
-- the rest are entered by the owner. YouTube ad/Premium earnings are read live from YouTube Analytics, not stored.
create table if not exists revenue_entries (
  id uuid primary key default gen_random_uuid(),
  source text not null check (source in ('superchat','supersticker','membership','gift','upi','sponsorship','brand_deal','tournament','merch','other')),
  amount_micros bigint,              -- in `currency`; null when YouTube doesn't report a price (memberships)
  currency text not null default 'INR',
  display text,                      -- as YouTube shows it, e.g. ₹100.00
  payer text,
  note text,
  video_id text,
  ref text unique,                   -- YouTube message id for chat events (idempotent sync)
  occurred_at timestamptz not null default now(),
  created_by uuid references users(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists revenue_entries_when_idx on revenue_entries(occurred_at desc);
create index if not exists revenue_entries_source_idx on revenue_entries(source, occurred_at desc);

-- Revenue is private: owner ('*') and super admins only, unless the owner grants it on the Roles page.
update roles set permissions = (select array(select distinct unnest(permissions || array['revenue.view','revenue.manage'])))
where key = 'super_admin';

-- Owner / super admin / admin manage fans; they are not fans themselves.
delete from user_roles f
where f.role_key = 'fan'
  and exists (select 1 from user_roles s where s.user_id = f.user_id and s.role_key in ('owner','super_admin','admin'));
