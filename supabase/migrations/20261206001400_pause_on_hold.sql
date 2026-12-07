-- 20261206001400_pause_on_hold.sql
-- Pausing a leaf task marks it on_hold; container status stays derived.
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

  -- 叶子暂停即置为已暂缓；容器按子任务推导，不强制 on_hold。
  if not exists (
    select 1
    from public.tasks
    where parent_id = v_active.task_id
      and deleted_at is null
  ) then
    update public.tasks
    set status = 'on_hold',
        completed_at = null
    where id = v_active.task_id;
  end if;

  v_affected := public.recompute_task_and_ancestors(v_active.task_id);

  return jsonb_build_object(
    'session', to_jsonb(v_updated),
    'server_now', now(),
    'affectedTasks', v_affected
  );
end;
$$;

-- 验证 SQL：
-- select status, completed_at from public.tasks where id = '<paused-leaf-id>';
-- select count(*) from public.work_sessions where user_id = auth.uid() and ended_at is null;