-- iPhone/Safari Google ad clicks send gbraid/wbraid instead of gclid (2026-12-01)
alter table customers add column if not exists gbraid text;
alter table customers add column if not exists wbraid text;
