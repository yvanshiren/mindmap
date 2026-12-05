-- 20261206000800_rls.sql
-- Row level security policies for every table.

alter table public.user_settings enable row level security;
alter table public.task_maps    enable row level security;
alter table public.tasks        enable row level security;
alter table public.work_sessions enable row level security;
alter table public.inbox_items  enable row level security;

-- user_settings：本人可读、可插入（触发器兜底）、可改时区
create policy user_settings_select_own on public.user_settings
  for select using (id = auth.uid());
create policy user_settings_insert_own on public.user_settings
  for insert with check (id = auth.uid());
create policy user_settings_update_own on public.user_settings
  for update using (id = auth.uid()) with check (id = auth.uid());

-- task_maps：本人可读、可改名；创建/删除只能走 RPC
create policy task_maps_select_own on public.task_maps
  for select using (user_id = auth.uid());
create policy task_maps_update_own on public.task_maps
  for update using (user_id = auth.uid()) with check (user_id = auth.uid());

-- tasks：只读（含软删除）；所有写入走 RPC
create policy tasks_select_own on public.tasks
  for select using (user_id = auth.uid());

-- work_sessions：只读；所有写入走 RPC
create policy work_sessions_select_own on public.work_sessions
  for select using (user_id = auth.uid());

-- inbox_items：本人 CRUD；转化走 RPC
create policy inbox_items_select_own on public.inbox_items
  for select using (user_id = auth.uid());
create policy inbox_items_insert_own on public.inbox_items
  for insert with check (user_id = auth.uid());
create policy inbox_items_update_own on public.inbox_items
  for update using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy inbox_items_delete_own on public.inbox_items
  for delete using (user_id = auth.uid());

-- 验证 SQL：
-- select tablename, rowsecurity from pg_tables
-- where schemaname = 'public'
--   and tablename in ('user_settings','task_maps','tasks','work_sessions','inbox_items')
-- order by tablename;
-- select tablename, policyname, cmd from pg_policies
-- where schemaname = 'public'
-- order by tablename, policyname;
