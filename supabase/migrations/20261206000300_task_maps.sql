-- 20261206000300_task_maps.sql
-- Task map table.

create table public.task_maps (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 1 and 200),
  revision integer not null default 0 check (revision >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, user_id)          -- 供 tasks 复合外键使用
);

create trigger task_maps_set_updated_at
before update on public.task_maps
for each row execute function public.set_updated_at();

-- 验证 SQL：
-- select column_name, data_type, is_nullable
-- from information_schema.columns
-- where table_schema = 'public' and table_name = 'task_maps'
-- order by ordinal_position;
-- select tgname from pg_trigger where tgrelid = 'public.task_maps'::regclass;
