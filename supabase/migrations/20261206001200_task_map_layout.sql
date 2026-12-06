-- 20261206001200_task_map_layout.sql
-- Persist each task map's mind-map direction.

alter table public.task_maps
  add column layout text not null default 'right'
  check (layout in ('right', 'left', 'even', 'down'));

grant update (layout) on public.task_maps to authenticated;
