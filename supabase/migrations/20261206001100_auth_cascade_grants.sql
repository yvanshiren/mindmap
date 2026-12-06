-- 20261206001100_auth_cascade_grants.sql
-- Allow Supabase Auth to delete users and cascade their business data.
-- The auth service deletes auth.users as supabase_auth_admin, so that role
-- needs DELETE on the referencing tables (and UPDATE for inbox SET NULL).
create or replace function public.enforce_single_root()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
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

grant delete
  on public.user_settings, public.task_maps, public.tasks,
     public.work_sessions, public.inbox_items
  to supabase_auth_admin;

grant update (target_task_id) on public.inbox_items to supabase_auth_admin;

-- 验证 SQL：
-- select has_table_privilege('supabase_auth_admin', 'public.task_maps', 'DELETE') as task_maps_delete,
--        has_table_privilege('supabase_auth_admin', 'public.tasks', 'DELETE') as tasks_delete,
--        has_table_privilege('supabase_auth_admin', 'public.inbox_items', 'DELETE') as inbox_delete,
--        has_column_privilege('supabase_auth_admin', 'public.inbox_items', 'target_task_id', 'UPDATE') as inbox_target_update;