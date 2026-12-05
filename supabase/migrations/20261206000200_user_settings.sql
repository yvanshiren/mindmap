-- 20261206000200_user_settings.sql
-- User settings table and new-user bootstrap trigger.

create table public.user_settings (
  id uuid primary key references auth.users(id) on delete cascade,
  timezone text not null default 'Asia/Shanghai'
    check (char_length(timezone) between 1 and 64),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 新用户自动建一条设置
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  insert into public.user_settings (id) values (new.id)
  on conflict (id) do nothing;
  return new;
end;
$$;

create trigger on_auth_user_created
after insert on auth.users
for each row execute function public.handle_new_user();

create trigger user_settings_set_updated_at
before update on public.user_settings
for each row execute function public.set_updated_at();

-- 验证 SQL：
-- select column_name, data_type, is_nullable
-- from information_schema.columns
-- where table_schema = 'public' and table_name = 'user_settings'
-- order by ordinal_position;
-- select tgname from pg_trigger where tgrelid = 'public.user_settings'::regclass;
-- select tgname from pg_trigger
-- where tgrelid = 'auth.users'::regclass and tgname = 'on_auth_user_created';
