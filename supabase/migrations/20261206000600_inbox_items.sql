-- 20261206000600_inbox_items.sql
-- Quick-capture inbox table.

create table public.inbox_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  content text not null check (char_length(btrim(content)) between 1 and 1000),
  status text not null default 'pending'
    check (status in ('pending', 'converted')),
  target_task_id uuid null references public.tasks(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger inbox_items_set_updated_at
before update on public.inbox_items
for each row execute function public.set_updated_at();

-- 验证 SQL：
-- select column_name, data_type, is_nullable
-- from information_schema.columns
-- where table_schema = 'public' and table_name = 'inbox_items'
-- order by ordinal_position;
-- select tgname from pg_trigger where tgrelid = 'public.inbox_items'::regclass;
