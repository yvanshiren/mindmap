-- 20261206000100_init.sql
-- Extensions and shared helper functions.

create extension if not exists pgcrypto with schema extensions;

create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- 验证 SQL：
-- select extname from pg_extension where extname = 'pgcrypto';
-- select proname from pg_proc where proname = 'set_updated_at';
