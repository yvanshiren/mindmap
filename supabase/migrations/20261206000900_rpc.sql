-- 20261206000900_rpc.sql
-- Business RPCs and execute grants.

-- 6.1 create_task_map
create or replace function public.create_task_map(p_title text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user uuid := auth.uid();
  v_title text := btrim(coalesce(p_title, ''));
  v_map public.task_maps;
  v_root public.tasks;
begin
  if v_user is null then
    raise exception 'NOT_AUTHENTICATED';
  end if;
  if char_length(v_title) < 1 or char_length(v_title) > 200 then
    raise exception 'INVALID_TITLE';
  end if;

  insert into public.task_maps (user_id, title)
  values (v_user, v_title)
  returning * into v_map;

  insert into public.tasks (user_id, map_id, mex_id, parent_id, title, status, sort_order)
  values (v_user, v_map.id, gen_random_uuid()::text, null, v_title, 'todo', 0)
  returning * into v_root;

  return jsonb_build_object('map', to_jsonb(v_map), 'rootTask', to_jsonb(v_root));
end;
$$;

-- 6.2 delete_task_map
create or replace function public.delete_task_map(p_map_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user uuid := auth.uid();
begin
  if v_user is null then
    raise exception 'NOT_AUTHENTICATED';
  end if;

  delete from public.task_maps
  where id = p_map_id and user_id = v_user;

  if not found then
    raise exception 'MAP_NOT_FOUND';
  end if;
end;
$$;

-- 6.3 sync_map_structure（核心）
create or replace function public.sync_map_structure(
  p_map_id uuid,
  p_base_revision integer,
  p_nodes jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user uuid := auth.uid();
  v_rev integer;
  v_count integer;
  v_root_count integer;
  v_reachable integer;
  v_active public.work_sessions;
  v_has_active boolean := false;
begin
  if v_user is null then
    raise exception 'NOT_AUTHENTICATED';
  end if;
  if jsonb_typeof(p_nodes) <> 'array' then
    raise exception 'INVALID_NODES';
  end if;

  v_count := jsonb_array_length(p_nodes);
  if v_count < 1 or v_count > 2000 then
    raise exception 'NODE_LIMIT';
  end if;

  -- 同一空间的写串行化
  perform pg_advisory_xact_lock(hashtext(p_map_id::text));

  select revision into v_rev
  from public.task_maps
  where id = p_map_id and user_id = v_user
  for update;

  if not found then
    raise exception 'MAP_NOT_FOUND';
  end if;
  if v_rev <> p_base_revision then
    raise exception 'REVISION_CONFLICT';
  end if;

  create temp table if not exists _incoming (
    mex_id text primary key,
    parent_mex_id text null,
    title text not null,
    sort_order integer not null
  ) on commit drop;
  truncate _incoming;

  if exists (
    select 1 from jsonb_array_elements(p_nodes) x
    where nullif(btrim(x->>'mexId'), '') is null
       or nullif(btrim(x->>'title'), '') is null
  ) then
    raise exception 'INVALID_NODE';
  end if;

  if (
    select count(distinct x->>'mexId')
    from jsonb_array_elements(p_nodes) x
  ) <> v_count then
    raise exception 'DUPLICATE_MEX_ID';
  end if;

  insert into _incoming (mex_id, parent_mex_id, title, sort_order)
  select
    btrim(x->>'mexId'),
    nullif(btrim(x->>'parentMexId'), ''),
    btrim(x->>'title'),
    coalesce((x->>'sortOrder')::integer, 0)
  from jsonb_array_elements(p_nodes) x;

  select count(*) into v_root_count from _incoming where parent_mex_id is null;
  if v_root_count <> 1 then
    raise exception 'ROOT_COUNT';
  end if;

  if exists (
    select 1
    from _incoming i
    where i.parent_mex_id is not null
      and not exists (
        select 1 from _incoming p where p.mex_id = i.parent_mex_id
      )
  ) then
    raise exception 'PARENT_NOT_FOUND';
  end if;

  with recursive tree as (
    select mex_id from _incoming where parent_mex_id is null
    union
    select i.mex_id
    from _incoming i
    join tree t on i.parent_mex_id = t.mex_id
  )
  select count(*) into v_reachable from tree;

  if v_reachable <> v_count then
    raise exception 'TASK_CYCLE';
  end if;

  -- 1) 新增缺失节点（parent 先置空，后面统一补）
  insert into public.tasks (user_id, map_id, mex_id, title, status, sort_order)
  select v_user, p_map_id, i.mex_id, i.title, 'todo', i.sort_order
  from _incoming i
  where not exists (
    select 1 from public.tasks t
    where t.map_id = p_map_id and t.mex_id = i.mex_id
  );

  -- 2) 更新标题/排序，并复活软删除节点
  update public.tasks t
  set title = i.title,
      sort_order = i.sort_order,
      deleted_at = null
  from _incoming i
  where t.map_id = p_map_id and t.mex_id = i.mex_id;

  -- 3) 补父节点
  update public.tasks t
  set parent_id = p.id
  from _incoming i
  left join public.tasks p
    on p.map_id = p_map_id and p.mex_id = i.parent_mex_id
  where t.map_id = p_map_id
    and t.mex_id = i.mex_id
    and t.parent_id is distinct from p.id;

  -- 4) 软删除本次快照中不存在的节点
  update public.tasks t
  set deleted_at = now()
  where t.map_id = p_map_id
    and t.deleted_at is null
    and not exists (
      select 1 from _incoming i where i.mex_id = t.mex_id
    );

  -- 5) 若被删节点上有活动记录，先结束
  update public.work_sessions ws
  set ended_at = now()
  from public.tasks t
  where ws.task_id = t.id
    and ws.user_id = v_user
    and ws.ended_at is null
    and t.map_id = p_map_id
    and t.deleted_at is not null;

  -- 6) 版本递增
  update public.task_maps
  set revision = revision + 1
  where id = p_map_id;

  select * into v_active
  from public.work_sessions
  where user_id = v_user and ended_at is null
  limit 1;
  v_has_active := found;

  return jsonb_build_object(
    'revision', v_rev + 1,
    'activeSession', case when v_has_active then to_jsonb(v_active) else null::jsonb end
  );
end;
$$;

-- 6.4 start_work_session
create or replace function public.start_work_session(p_task_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user uuid := auth.uid();
  v_task public.tasks;
  v_active public.work_sessions;
  v_new public.work_sessions;
begin
  if v_user is null then
    raise exception 'NOT_AUTHENTICATED';
  end if;

  -- 同一用户的开始/暂停串行化
  perform pg_advisory_xact_lock(hashtext(v_user::text));

  select * into v_task
  from public.tasks
  where id = p_task_id and user_id = v_user and deleted_at is null;

  if not found then
    raise exception 'TASK_NOT_FOUND';
  end if;

  select * into v_active
  from public.work_sessions
  where user_id = v_user and ended_at is null
  limit 1;

  -- 幂等：重复点击同一任务，返回现有记录
  if found and v_active.task_id = p_task_id then
    return jsonb_build_object(
      'session', to_jsonb(v_active),
      'task', to_jsonb(v_task),
      'server_now', now()
    );
  end if;

  -- 自动结束上一条
  if found then
    update public.work_sessions
    set ended_at = now()
    where id = v_active.id;
  end if;

  -- 开始即进行中；清除完成时间
  update public.tasks
  set status = 'in_progress',
      completed_at = null
  where id = p_task_id;

  insert into public.work_sessions (user_id, task_id, started_at)
  values (v_user, p_task_id, now())
  returning * into v_new;

  select * into v_task from public.tasks where id = p_task_id;

  return jsonb_build_object(
    'session', to_jsonb(v_new),
    'task', to_jsonb(v_task),
    'server_now', now()
  );
end;
$$;

-- 6.5 pause_active_session
create or replace function public.pause_active_session(p_expected_task_id uuid default null)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user uuid := auth.uid();
  v_active public.work_sessions;
  v_updated public.work_sessions;
begin
  if v_user is null then
    raise exception 'NOT_AUTHENTICATED';
  end if;

  perform pg_advisory_xact_lock(hashtext(v_user::text));

  select * into v_active
  from public.work_sessions
  where user_id = v_user and ended_at is null
  limit 1;

  if not found then
    return jsonb_build_object('session', null, 'server_now', now());
  end if;

  if p_expected_task_id is not null and v_active.task_id <> p_expected_task_id then
    raise exception 'SESSION_TASK_MISMATCH';
  end if;

  update public.work_sessions
  set ended_at = now()
  where id = v_active.id
  returning * into v_updated;

  return jsonb_build_object('session', to_jsonb(v_updated), 'server_now', now());
end;
$$;

-- 6.6 set_task_status
create or replace function public.set_task_status(p_task_id uuid, p_status text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user uuid := auth.uid();
  v_task public.tasks;
  v_active public.work_sessions;
  v_has_active boolean := false;
begin
  if v_user is null then
    raise exception 'NOT_AUTHENTICATED';
  end if;
  if p_status not in ('todo', 'in_progress', 'completed', 'on_hold') then
    raise exception 'INVALID_STATUS';
  end if;

  perform pg_advisory_xact_lock(hashtext(v_user::text));

  select * into v_task
  from public.tasks
  where id = p_task_id and user_id = v_user and deleted_at is null;

  if not found then
    raise exception 'TASK_NOT_FOUND';
  end if;

  -- 完成 / 暂缓：结束该任务自己的活动记录
  if p_status in ('completed', 'on_hold') then
    update public.work_sessions
    set ended_at = now()
    where user_id = v_user
      and task_id = p_task_id
      and ended_at is null;
  end if;

  update public.tasks
  set status = p_status,
      completed_at = case
        when p_status = 'completed' then coalesce(completed_at, now())
        else null
      end
  where id = p_task_id
  returning * into v_task;

  select * into v_active
  from public.work_sessions
  where user_id = v_user and ended_at is null
  limit 1;
  v_has_active := found;

  return jsonb_build_object(
    'task', to_jsonb(v_task),
    'activeSession', case when v_has_active then to_jsonb(v_active) else null::jsonb end,
    'server_now', now()
  );
end;
$$;

-- 6.7 update_session_note
create or replace function public.update_session_note(p_session_id uuid, p_note text)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user uuid := auth.uid();
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if v_user is null then
    raise exception 'NOT_AUTHENTICATED';
  end if;
  if v_note is not null and char_length(v_note) > 2000 then
    raise exception 'NOTE_TOO_LONG';
  end if;

  update public.work_sessions
  set note = v_note
  where id = p_session_id and user_id = v_user;

  if not found then
    raise exception 'SESSION_NOT_FOUND';
  end if;
end;
$$;

-- 6.8 delete_work_session
create or replace function public.delete_work_session(p_session_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user uuid := auth.uid();
begin
  if v_user is null then
    raise exception 'NOT_AUTHENTICATED';
  end if;

  delete from public.work_sessions
  where id = p_session_id
    and user_id = v_user
    and ended_at is not null;

  if found then
    return;
  end if;

  if exists (
    select 1 from public.work_sessions
    where id = p_session_id and user_id = v_user and ended_at is null
  ) then
    raise exception 'SESSION_ACTIVE';
  end if;

  raise exception 'SESSION_NOT_FOUND';
end;
$$;

-- 6.9 convert_inbox_items
create or replace function public.convert_inbox_items(
  p_item_ids uuid[],
  p_map_id uuid,
  p_parent_mex_id text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user uuid := auth.uid();
  v_map public.task_maps;
  v_parent public.tasks;
  v_item public.inbox_items;
  v_task public.tasks;
  v_next integer;
  v_item_id uuid;
  v_results jsonb := '[]'::jsonb;
begin
  if v_user is null then
    raise exception 'NOT_AUTHENTICATED';
  end if;
  if p_item_ids is null or array_length(p_item_ids, 1) is null then
    raise exception 'NO_ITEMS';
  end if;
  if array_length(p_item_ids, 1) > 100 then
    raise exception 'TOO_MANY_ITEMS';
  end if;

  perform pg_advisory_xact_lock(hashtext(p_map_id::text));

  select * into v_map
  from public.task_maps
  where id = p_map_id and user_id = v_user
  for update;

  if not found then
    raise exception 'MAP_NOT_FOUND';
  end if;

  if p_parent_mex_id is null then
    select * into v_parent
    from public.tasks
    where map_id = p_map_id
      and parent_id is null
      and deleted_at is null;
  else
    select * into v_parent
    from public.tasks
    where map_id = p_map_id
      and mex_id = p_parent_mex_id
      and deleted_at is null;
  end if;

  if not found then
    raise exception 'PARENT_NOT_FOUND';
  end if;

  select coalesce(max(sort_order), -1) + 1
    into v_next
  from public.tasks
  where map_id = p_map_id
    and parent_id = v_parent.id
    and deleted_at is null;

  foreach v_item_id in array p_item_ids loop
    select * into v_item
    from public.inbox_items
    where id = v_item_id and user_id = v_user
    for update;

    if not found then
      raise exception 'ITEM_NOT_FOUND';
    end if;
    if v_item.status <> 'pending' then
      raise exception 'ITEM_NOT_PENDING';
    end if;

    insert into public.tasks (user_id, map_id, mex_id, parent_id, title, status, sort_order)
    values (
      v_user, p_map_id, gen_random_uuid()::text, v_parent.id,
      btrim(v_item.content), 'todo', v_next
    )
    returning * into v_task;

    update public.inbox_items
    set status = 'converted',
        target_task_id = v_task.id
    where id = v_item.id;

    v_results := v_results || to_jsonb(v_task);
    v_next := v_next + 1;
  end loop;

  update public.task_maps
  set revision = revision + 1
  where id = p_map_id;

  return jsonb_build_object(
    'tasks', v_results,
    'revision', v_map.revision + 1
  );
end;
$$;

-- 7. 函数授权
revoke all on function public.create_task_map(text) from public, anon;
revoke all on function public.delete_task_map(uuid) from public, anon;
revoke all on function public.sync_map_structure(uuid, integer, jsonb) from public, anon;
revoke all on function public.start_work_session(uuid) from public, anon;
revoke all on function public.pause_active_session(uuid) from public, anon;
revoke all on function public.set_task_status(uuid, text) from public, anon;
revoke all on function public.update_session_note(uuid, text) from public, anon;
revoke all on function public.delete_work_session(uuid) from public, anon;
revoke all on function public.convert_inbox_items(uuid[], uuid, text) from public, anon;

grant execute on function public.create_task_map(text) to authenticated;
grant execute on function public.delete_task_map(uuid) to authenticated;
grant execute on function public.sync_map_structure(uuid, integer, jsonb) to authenticated;
grant execute on function public.start_work_session(uuid) to authenticated;
grant execute on function public.pause_active_session(uuid) to authenticated;
grant execute on function public.set_task_status(uuid, text) to authenticated;
grant execute on function public.update_session_note(uuid, text) to authenticated;
grant execute on function public.delete_work_session(uuid) to authenticated;
grant execute on function public.convert_inbox_items(uuid[], uuid, text) to authenticated;

-- 验证 SQL：
-- select p.proname,
--        pg_get_function_identity_arguments(p.oid) as args,
--        has_function_privilege('authenticated', p.oid, 'execute') as authenticated_can_execute,
--        has_function_privilege('anon', p.oid, 'execute') as anon_can_execute
-- from pg_proc p
-- join pg_namespace n on n.oid = p.pronamespace
-- where n.nspname = 'public'
--   and p.proname in (
--     'create_task_map','delete_task_map','sync_map_structure',
--     'start_work_session','pause_active_session','set_task_status',
--     'update_session_note','delete_work_session','convert_inbox_items'
--   )
-- order by p.proname;
