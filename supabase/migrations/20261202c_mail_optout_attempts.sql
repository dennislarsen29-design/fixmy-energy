-- Rate limit for the public do-not-mail page (applied 2026-12-02).
create table if not exists mail_optout_attempts (id bigserial primary key, ip text not null, ok boolean not null default false, created_at timestamptz not null default now());
create index if not exists mail_optout_attempts_ip_idx on mail_optout_attempts(ip, created_at);
alter table mail_optout_attempts enable row level security;
