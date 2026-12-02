-- Postcard QR/link scans (mail-scan.js): first scan stamps scanned_at; repeats bump scan_count.
alter table mail_pieces add column if not exists scanned_at timestamptz;
alter table mail_pieces add column if not exists last_scanned_at timestamptz;
alter table mail_pieces add column if not exists scan_count int not null default 0;
