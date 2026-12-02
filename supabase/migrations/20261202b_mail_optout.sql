-- Automatic do-not-mail list (2026-12-02, per Dennis). Applied.
alter table customers add column if not exists mail_optout boolean default false;
alter table customers add column if not exists mail_optout_at timestamptz;
alter table mail_pieces add column if not exists code text;
create unique index if not exists mail_pieces_code_idx on mail_pieces(code) where code is not null;
create table if not exists mail_optouts (addr_key text primary key, customer_id uuid, code text, created_at timestamptz not null default now());
alter table mail_optouts enable row level security;
