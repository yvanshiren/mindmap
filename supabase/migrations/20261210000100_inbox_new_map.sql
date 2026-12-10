-- 20261210000100_inbox_new_map.sql
-- Convert a single pending inbox item into its own new task space (map + root task).

create or replace function public.convert_inbox_item_to_new_map(p_item_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user uuid := auth.uid();
  v_item public.inbox_items;
  v_content text;
  v_map public.task_maps;
  v_root public.tasks;
begin
  if v_user is null then
    raise exception 'NOT_AUTHENTICATED';
  end if;

  -- 同一用户的收件箱转化串行化
  perform pg_advisory_xact_lock(hashtext(v_user::text));

  select * into v_item
  from public.inbox_items
  where id = p_item_id and user_id = v_user
  for update;

  if not found then
    raise exception 'ITEM_NOT_FOUND';
  end if;
  if v_item.status <> 'pending' then
    raise exception 'ITEM_NOT_PENDING';
  end if;

  -- inbox check 保证 1..1000；map 标题上限 200，任务标题上限 1000。
  v_content := btrim(v_item.content);

  insert into public.task_maps (user_id, title)
  values (v_user, left(v_content, 200))
  returning * into v_map;

  insert into public.tasks (user_id, map_id, mex_id, parent_id, title, status, sort_order)
  values (v_user, v_map.id, gen_random_uuid()::text, null, v_content, 'todo', 0)
  returning * into v_root;

  update public.inbox_items
  set status = 'converted',
      target_task_id = v_root.id
  where id = v_item.id
  returning * into v_item;

  return jsonb_build_object(
    'map', to_jsonb(v_map),
    'rootTask', to_jsonb(v_root),
    'item', to_jsonb(v_item)
  );
end;
$$;

revoke all on function public.convert_inbox_item_to_new_map(uuid) from public, anon;
grant execute on function public.convert_inbox_item_to_new_map(uuid) to authenticated;

-- 验证 SQL：
-- select has_function_privilege(
--          'authenticated',
--          'public.convert_inbox_item_to_new_map(uuid)',
--          'execute'
--        ) as authenticated_can_execute,
--        has_function_privilege(
--          'anon',
--          'public.convert_inbox_item_to_new_map(uuid)',
--          'execute'
--        ) as anon_can_execute;
