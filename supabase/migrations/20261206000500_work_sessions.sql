-- 20261206000500_work_sessions.sql
-- Work session table, single-active guard, and time/ownership triggers.

create table public.work_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  task_id uuid not null references public.tasks(id) on delete cascade,
  started_at timestamptz not null default now(),
  ended_at timestamptz null,
  note text null check (note is null or char_length(note) <= 2000),
  created_at timestamptz not null default now(),

  check (ended_at is null or ended_at >= started_at)
);

-- 全库每人最多一条活动记录
create unique index work_sessions_one_active_per_user
  on public.work_sessions (user_id)
  where ended_at is null;

-- 工作记录时间不可篡改
create or replace function public.protect_session_times()
returns trigger
language plpgsql
as $$
begin
  if new.started_at <> old.started_at then
    raise exception 'SESSION_START_IMMUTABLE';
  end if;
  if old.ended_at is not null and new.ended_at is distinct from old.ended_at then
    raise exception 'SESSION_END_IMMUTABLE';
  end if;
  if new.ended_at is not null and new.ended_at < new.started_at then
    raise exception 'SESSION_END_BEFORE_START';
  end if;
  return new;
end;
$$;

create trigger work_sessions_protect_times
before update on public.work_sessions
for each row execute function public.protect_session_times();

-- 工作记录必须属于同一用户的任务
create or replace function public.validate_session_task()
returns trigger
language plpgsql
as $$
declare
  v_owner uuid;
begin
  select user_id into v_owner
  from public.tasks
  where id = new.task_id;

  if v_owner is null or v_owner <> new.user_id then
    raise exception 'SESSION_TASK_OWNER_MISMATCH';
  end if;
  return new;
end;
$$;

create trigger work_sessions_validate_task
before insert or update of task_id on public.work_sessions
for each row execute function public.validate_session_task();

-- 验证 SQL：
-- select indexname, indexdef from pg_indexes
-- where schemaname = 'public' and tablename = 'work_sessions';
-- select tgname from pg_trigger
-- where tgrelid = 'public.work_sessions'::regclass and not tgisinternal
-- order by tgname;
-- select user_id, count(*)
-- from public.work_sessions
-- where ended_at is null
-- group by user_id
-- having count(*) > 1;
