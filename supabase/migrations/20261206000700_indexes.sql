-- 20261206000700_indexes.sql
-- Query indexes.

create index task_maps_user_updated_idx
  on public.task_maps (user_id, updated_at desc);

create index tasks_map_tree_idx
  on public.tasks (map_id, parent_id, sort_order)
  where deleted_at is null;

create index tasks_user_completed_idx
  on public.tasks (user_id, completed_at)
  where completed_at is not null;

create index tasks_user_created_idx
  on public.tasks (user_id, created_at);

create index work_sessions_user_started_idx
  on public.work_sessions (user_id, started_at desc);

create index work_sessions_task_started_idx
  on public.work_sessions (task_id, started_at desc);

create index inbox_items_user_created_idx
  on public.inbox_items (user_id, created_at desc);

create index inbox_items_user_status_idx
  on public.inbox_items (user_id, status);

-- 验证 SQL：
-- select tablename, indexname from pg_indexes
-- where schemaname = 'public'
--   and indexname in (
--     'task_maps_user_updated_idx',
--     'tasks_map_tree_idx',
--     'tasks_user_completed_idx',
--     'tasks_user_created_idx',
--     'work_sessions_user_started_idx',
--     'work_sessions_task_started_idx',
--     'inbox_items_user_created_idx',
--     'inbox_items_user_status_idx'
--   )
-- order by indexname;
