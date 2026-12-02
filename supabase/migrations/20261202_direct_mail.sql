-- Direct mail (Lob) campaigns + pieces (2026-12-02, per Dennis). Service-role only (RLS on, no policies).
create table if not exists mail_campaigns (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  audience text not null,            -- blackbox | sunrun | neighbors | winback
  size text not null default '4x6',
  mode text not null default 'test', -- test | live (mode it was sent in)
  status text not null default 'draft', -- draft | sending | sent | failed | canceled
  params jsonb not null default '{}'::jsonb,
  piece_count int not null default 0,
  est_cost numeric not null default 0,
  approved_by text, approved_at timestamptz,
  sent_at timestamptz,
  results jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create table if not exists mail_pieces (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null,
  customer_id uuid,
  to_address jsonb not null,
  merge jsonb not null default '{}'::jsonb,
  status text not null default 'pending', -- pending | sent | failed | canceled
  mode text,
  lob_id text, lob_url text, error text,
  sent_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists mail_pieces_campaign_idx on mail_pieces(campaign_id);
create index if not exists mail_pieces_customer_idx on mail_pieces(customer_id);
alter table mail_campaigns enable row level security;
alter table mail_pieces enable row level security;
