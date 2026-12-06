-- 20261206001300_derived_container_status.sql
-- Derive container status from active children and active work sessions.

-- 全图重算：按深度从深到浅逐层更新容器，返回实际发生变化的容器。
create or replace function public.recompute_map_statuses(p_map_id uuid)
returns jsonb
language plpgsql
as $$
declare
  v_max_depth integer;
  v_depth integer;
  v_affected jsonb := '[]'::jsonb;
  v_level_affected jsonb;
begin
  create temp table if not exists _status_tree (
    id uuid primary key,
    depth integer not null
  ) on commit drop;
  truncate _status_tree;
  create index if not exists _status_tree_depth_idx on _status_tree (depth);

  create temp table if not exists _status_active (
    task_id uuid primary key
  ) on commit drop;
  truncate _status_active;

  with recursive tree as (
    select t.id, 0 as depth
    from public.tasks t
    where t.map_id = p_map_id
      and t.parent_id is null
      and t.deleted_at is null
    union all
    select c.id, tree.depth + 1
    from public.tasks c
    join tree on c.parent_id = tree.id
    where c.map_id = p_map_id
      and c.deleted_at is null
  )
  insert into _status_tree (id, depth)
  select id, depth from tree;

  insert into _status_active (task_id)
  select ws.task_id
  from public.work_sessions ws
  join public.tasks t on t.id = ws.task_id
  where ws.ended_at is null
    and t.map_id = p_map_id;

  select coalesce(max(depth), -1) into v_max_depth from _status_tree;
  if v_max_depth < 0 then
    return v_affected;
  end if;

  for v_depth in reverse v_max_depth..0 loop
    with containers as (
      select p.id,
             bool_and(c.status = 'completed') as all_completed,
             bool_or(c.status = 'in_progress') as any_in_progress,
             bool_or(c.status = 'completed') as any_completed,
             bool_and(c.status = 'on_hold') as all_on_hold,
             bool_or(ca.task_id is not null) as any_child_active,
             (sa.task_id is not null) as self_active
      from _status_tree p
      join public.tasks c
        on c.map_id = p_map_id
       and c.parent_id = p.id
       and c.deleted_at is null
      left join _status_active ca on ca.task_id = c.id
      left join _status_active sa on sa.task_id = p.id
      where p.depth = v_depth
      group by p.id, sa.task_id
    ),
    computed as (
      select id,
             case
               when all_completed and not self_active then 'completed'
               when any_in_progress or any_completed or any_child_active or self_active then 'in_progress'
               when all_on_hold then 'on_hold'
               else 'todo'
             end as new_status
      from containers
    ),
    updated as (
      update public.tasks t
      set status = computed.new_status,
          completed_at = case
            when computed.new_status = 'completed' then coalesce(t.completed_at, now())
            else null
          end
      from computed
      where t.id = computed.id
        and (t.status is distinct from computed.new_status
             or (computed.new_status = 'completed' and t.completed_at is null)
             or (computed.new_status <> 'completed' and t.completed_at is not null))
      returning t.id, t.status, t.completed_at
    )
    select coalesce(
             jsonb_agg(
               jsonb_build_object('id', id, 'status', status, 'completedAt', completed_at)
             ),
             '[]'::jsonb
           )
    into v_level_affected
    from updated;

    v_affected := v_affected || v_level_affected;
  end loop;

  return v_affected;
end;
$$;

-- 单任务祖先链重算：任务本身（若有子任务）+ 所有祖先，返回整条链。
create or replace function public.recompute_task_and_ancestors(p_task_id uuid)
returns jsonb
language plpgsql
as $$
declare
  v_map_id uuid;
  v_node record;
  v_affected jsonb := '[]'::jsonb;
begin
  select map_id into v_map_id
  from public.tasks
  where id = p_task_id and deleted_at is null;

  if not found then
    return v_affected;
  end if;

  create temp table if not exists _status_chain (
    id uuid primary key,
    distance integer not null
  ) on commit drop;
  truncate _status_chain;

  with recursive chain as (
    select t.id, t.parent_id, 0 as distance
    from public.tasks t
    where t.id = p_task_id and t.deleted_at is null
    union all
    select p.id, p.parent_id, chain.distance + 1
    from public.tasks p
    join chain on p.id = chain.parent_id
    where p.map_id = v_map_id
      and p.deleted_at is null
  )
  insert into _status_chain (id, distance)
  select id, distance from chain;

  for v_node in
    select id, distance from _status_chain order by distance
  loop
    if exists (
      select 1
      from public.tasks c
      where c.map_id = v_map_id
        and c.parent_id = v_node.id
        and c.deleted_at is null
    ) then
      with child_stats as (
        select bool_and(c.status = 'completed') as all_completed,
               bool_or(c.status = 'in_progress') as any_in_progress,
               bool_or(c.status = 'completed') as any_completed,
               bool_and(c.status = 'on_hold') as all_on_hold,
               bool_or(ca.task_id is not null) as any_child_active
        from public.tasks c
        left join public.work_sessions ca
          on ca.task_id = c.id and ca.ended_at is null
        where c.map_id = v_map_id
          and c.parent_id = v_node.id
          and c.deleted_at is null
      ),
      self_state as (
        select exists (
          select 1
          from public.work_sessions ws
          where ws.task_id = v_node.id and ws.ended_at is null
        ) as self_active
      ),
      computed as (
        select case
                 when all_completed and not self_active then 'completed'
                 when any_in_progress or any_completed or any_child_active or self_active then 'in_progress'
                 when all_on_hold then 'on_hold'
                 else 'todo'
               end as new_status
        from child_stats, self_state
      )
      update public.tasks t
      set status = computed.new_status,
          completed_at = case
            when computed.new_status = 'completed' then coalesce(t.completed_at, now())
            else null
          end
      from computed
      where t.id = v_node.id
        and (t.status is distinct from computed.new_status
             or (computed.new_status = 'completed' and t.completed_at is null)
             or (computed.new_status <> 'completed' and t.completed_at is not null));
    end if;
  end loop;

  select coalesce(
           jsonb_agg(
             jsonb_build_object('id', t.id, 'status', t.status, 'completedAt', t.completed_at)
             order by sc.distance
           ),
           '[]'::jsonb
         )
  into v_affected
  from _status_chain sc
  join public.tasks t on t.id = sc.id;

  return v_affected;
end;
$$;

revoke all on function public.recompute_map_statuses(uuid) from public, anon, authenticated;
revoke all on function public.recompute_task_and_ancestors(uuid) from public, anon, authenticated;

-- set_task_status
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
  v_affected jsonb := '[]'::jsonb;
begin
  if v_user is null then
    raise exception 'NOT_AUTHENTICATED';
  end if;
  if p_status is null or p_status not in ('todo', 'in_progress', 'completed', 'on_hold') then
    raise exception 'INVALID_STATUS';
  end if;

  perform pg_advisory_xact_lock(hashtext(v_user::text));

  select * into v_task
  from public.tasks
  where id = p_task_id and user_id = v_user and deleted_at is null;

  if not found then
    raise exception 'TASK_NOT_FOUND';
  end if;

  if exists (
    select 1
    from public.tasks
    where parent_id = p_task_id
      and deleted_at is null
  ) then
    raise exception 'TASK_HAS_CHILDREN';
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

  v_affected := public.recompute_task_and_ancestors(p_task_id);

  select * into v_active
  from public.work_sessions
  where user_id = v_user and ended_at is null
  limit 1;
  v_has_active := found;

  return jsonb_build_object(
    'task', to_jsonb(v_task),
    'activeSession', case when v_has_active then to_jsonb(v_active) else null::jsonb end,
    'server_now', now(),
    'affectedTasks', v_affected
  );
end;
$$;

-- start_work_session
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
  v_affected jsonb := '[]'::jsonb;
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

  perform pg_advisory_xact_lock(hashtext(v_task.map_id::text));

  select * into v_active
  from public.work_sessions
  where user_id = v_user and ended_at is null
  limit 1;

  -- 幂等：重复点击同一任务，返回现有记录
  if found and v_active.task_id = p_task_id then
    v_affected := public.recompute_task_and_ancestors(p_task_id);
    select * into v_task from public.tasks where id = p_task_id;
    return jsonb_build_object(
      'session', to_jsonb(v_active),
      'task', to_jsonb(v_task),
      'server_now', now(),
      'affectedTasks', v_affected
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

  v_affected := public.recompute_task_and_ancestors(p_task_id);

  select * into v_task from public.tasks where id = p_task_id;

  return jsonb_build_object(
    'session', to_jsonb(v_new),
    'task', to_jsonb(v_task),
    'server_now', now(),
    'affectedTasks', v_affected
  );
end;
$$;

-- pause_active_session
create or replace function public.pause_active_session(p_expected_task_id uuid default null)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user uuid := auth.uid();
  v_active public.work_sessions;
  v_map_id uuid;
  v_updated public.work_sessions;
  v_affected jsonb := '[]'::jsonb;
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
    return jsonb_build_object('session', null, 'server_now', now(), 'affectedTasks', '[]'::jsonb);
  end if;

  if p_expected_task_id is not null and v_active.task_id <> p_expected_task_id then
    raise exception 'SESSION_TASK_MISMATCH';
  end if;

  select map_id into v_map_id
  from public.tasks
  where id = v_active.task_id;

  if v_map_id is not null then
    perform pg_advisory_xact_lock(hashtext(v_map_id::text));
  end if;

  update public.work_sessions
  set ended_at = now()
  where id = v_active.id
  returning * into v_updated;

  v_affected := public.recompute_task_and_ancestors(v_active.task_id);

  return jsonb_build_object(
    'session', to_jsonb(v_updated),
    'server_now', now(),
    'affectedTasks', v_affected
  );
end;
$$;

-- sync_map_structure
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
  v_affected jsonb := '[]'::jsonb;
begin
  if v_user is null then
    raise exception 'NOT_AUTHENTICATED';
  end if;
  if p_base_revision is null then
    raise exception 'INVALID_REVISION';
  end if;
  if jsonb_typeof(p_nodes) <> 'array' then
    raise exception 'INVALID_NODES';
  end if;

  v_count := jsonb_array_length(p_nodes);
  if v_count < 1 or v_count > 2000 then
    raise exception 'NODE_LIMIT';
  end if;

  -- 统一锁顺序：先 user，后 map
  perform pg_advisory_xact_lock(hashtext(v_user::text));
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

  -- 6) 状态推导
  v_affected := public.recompute_map_statuses(p_map_id);

  -- 7) 版本递增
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
    'activeSession', case when v_has_active then to_jsonb(v_active) else null::jsonb end,
    'affectedTasks', v_affected
  );
end;
$$;

-- convert_inbox_items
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
  v_active_count integer;
  v_item_id uuid;
  v_results jsonb := '[]'::jsonb;
  v_new_affected jsonb := '[]'::jsonb;
  v_affected jsonb := '[]'::jsonb;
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

  -- 统一锁顺序：先 user，后 map
  perform pg_advisory_xact_lock(hashtext(v_user::text));
  perform pg_advisory_xact_lock(hashtext(p_map_id::text));

  select * into v_map
  from public.task_maps
  where id = p_map_id and user_id = v_user
  for update;

  if not found then
    raise exception 'MAP_NOT_FOUND';
  end if;

  select count(*) into v_active_count
  from public.tasks
  where map_id = p_map_id
    and deleted_at is null;

  if v_active_count + array_length(p_item_ids, 1) > 2000 then
    raise exception 'NODE_LIMIT';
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
    v_new_affected := v_new_affected || jsonb_build_object(
      'id', v_task.id,
      'status', v_task.status,
      'completedAt', v_task.completed_at
    );
    v_next := v_next + 1;
  end loop;

  v_affected := public.recompute_task_and_ancestors(v_parent.id);

  update public.task_maps
  set revision = revision + 1
  where id = p_map_id;

  return jsonb_build_object(
    'tasks', v_results,
    'revision', v_map.revision + 1,
    'affectedTasks', v_new_affected || v_affected
  );
end;
$$;

-- 迁移末尾对所有现有 task_maps 执行一次全量重算。
select public.recompute_map_statuses(id) from public.task_maps;

-- 验证 SQL：
-- select count(*) from (
--   select t.id
--   from public.tasks t
--   where t.deleted_at is null
--     and exists (
--       select 1 from public.tasks c
--       where c.parent_id = t.id and c.deleted_at is null
--     )
--     and t.status is distinct from (
--       select case
--         when bool_and(c.status = 'completed') then 'completed'
--         when bool_or(c.status = 'in_progress') or bool_or(c.status = 'completed') then 'in_progress'
--         when bool_and(c.status = 'on_hold') then 'on_hold'
--         else 'todo'
--       end
--       from public.tasks c
--       where c.parent_id = t.id and c.deleted_at is null
--     )
-- ) x;