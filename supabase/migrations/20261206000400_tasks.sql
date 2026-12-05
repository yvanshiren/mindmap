-- 20261206000400_tasks.sql
-- Task node table plus deferred tree constraints.

create table public.tasks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  map_id uuid not null,
  parent_id uuid null references public.tasks(id) on delete cascade,
  mex_id text not null check (char_length(mex_id) between 1 and 128),
  title text not null check (char_length(btrim(title)) between 1 and 1000),
  status text not null default 'todo'
    check (status in ('todo', 'in_progress', 'completed', 'on_hold')),
  sort_order integer not null default 0,
  completed_at timestamptz null,
  deleted_at timestamptz null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  unique (map_id, mex_id),
  check (parent_id is null or parent_id <> id),
  foreign key (map_id, user_id)
    references public.task_maps(id, user_id) on delete cascade
);

create trigger tasks_set_updated_at
before update on public.tasks
for each row execute function public.set_updated_at();

-- 父节点校验（延迟）
create or replace function public.validate_task_parent()
returns trigger
language plpgsql
as $$
declare
  v_parent record;
begin
  if new.parent_id is null then
    return new;
  end if;
  if new.parent_id = new.id then
    raise exception 'TASK_CYCLE';
  end if;

  select id, user_id, map_id, deleted_at
    into v_parent
  from public.tasks
  where id = new.parent_id;

  if not found then
    raise exception 'PARENT_NOT_FOUND';
  end if;
  if v_parent.user_id <> new.user_id or v_parent.map_id <> new.map_id then
    raise exception 'PARENT_MAP_MISMATCH';
  end if;
  if v_parent.deleted_at is not null and new.deleted_at is null then
    raise exception 'PARENT_DELETED';
  end if;

  if exists (
    with recursive ancestors as (
      select t.id, t.parent_id
      from public.tasks t
      where t.id = new.parent_id
      union all
      select t.id, t.parent_id
      from public.tasks t
      join ancestors a on t.id = a.parent_id
    )
    select 1 from ancestors where id = new.id
  ) then
    raise exception 'TASK_CYCLE';
  end if;

  return new;
end;
$$;

create constraint trigger tasks_validate_parent
after insert or update of parent_id, map_id on public.tasks
deferrable initially deferred
for each row execute function public.validate_task_parent();

-- 单根约束（延迟）
create or replace function public.enforce_single_root()
returns trigger
language plpgsql
as $$
declare
  v_map_id uuid;
  v_count integer;
begin
  if tg_op = 'DELETE' then
    v_map_id := old.map_id;
  else
    v_map_id := new.map_id;
  end if;

  -- 删除整个任务空间时，map 行已不存在，跳过单根校验
  if not exists (
    select 1 from public.task_maps where id = v_map_id
  ) then
    return null;
  end if;

  select count(*) into v_count
  from public.tasks
  where map_id = v_map_id
    and parent_id is null
    and deleted_at is null;

  if v_count <> 1 then
    raise exception 'ROOT_COUNT';
  end if;
  return null;
end;
$$;

create constraint trigger tasks_enforce_single_root
after insert or update or delete on public.tasks
deferrable initially deferred
for each row execute function public.enforce_single_root();

-- 验证 SQL：
-- select tgname, tgdeferrable, tginitdeferred
-- from pg_trigger
-- where tgrelid = 'public.tasks'::regclass and not tgisinternal
-- order by tgname;
-- select map_id, count(*)
-- from public.tasks
-- where parent_id is null and deleted_at is null
-- group by map_id
-- having count(*) <> 1;
