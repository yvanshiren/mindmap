# 数据库 Migration 设计

**项目**：MindMap
**目标库**：Supabase Postgres（单项目 `mindmap-dev`）
**日期**：2026-12-06
**依据**：PRD v1.2、`docs/TDD.md`、ADR-0001 ~ ADR-0004

> 本文是设计稿。落地时按下面的文件拆分写入 `supabase/migrations/`，通过 `supabase db push` 应用到 `mindmap-dev`。**不要**在 Dashboard 手工改结构。

---

## 1. 迁移文件顺序

| 文件 | 内容 | 依赖 |
|---|---|---|
| `20261206000100_init.sql` | 扩展、`set_updated_at()` | 无 |
| `20261206000200_user_settings.sql` | 用户设置表、新用户触发器 | 0001 |
| `20261206000300_task_maps.sql` | 任务空间表 | 0002 |
| `20261206000400_tasks.sql` | 任务节点表、树约束触发器 | 0003 |
| `20261206000500_work_sessions.sql` | 工作记录表、时间与归属触发器 | 0004 |
| `20261206000600_inbox_items.sql` | 收件箱表 | 0004 |
| `20261206000700_indexes.sql` | 查询索引 | 0002–0006 |
| `20261206000800_rls.sql` | 所有表的 RLS 策略 | 0002–0006 |
| `20261206000900_rpc.sql` | 所有业务 RPC | 0002–0008 |
| `20261210000100_inbox_new_map.sql` | 单条待办新建任务空间 RPC `convert_inbox_item_to_new_map`（ADR-0008） | 0006、0009 |

规则：

- 只增不改：已应用到 `mindmap-dev` 的迁移不回头修改，后续变更另开文件。
- `20261210000100_inbox_new_map.sql` 是后续增量迁移，只新增函数与授权，不修改既有的表、索引或 RPC 文件。
- 每个文件末尾写清「验证 SQL」，便于 `db push` 后人工核对。
- 有真实数据后禁止 `supabase db reset`（ADR-0004）。

---

## 2. 表结构

### 2.1 `user_settings`

```sql
create table public.user_settings (
  id uuid primary key references auth.users(id) on delete cascade,
  timezone text not null default 'Asia/Shanghai'
    check (char_length(timezone) between 1 and 64),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 新用户自动建一条设置
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  insert into public.user_settings (id) values (new.id)
  on conflict (id) do nothing;
  return new;
end;
$$;

create trigger on_auth_user_created
after insert on auth.users
for each row execute function public.handle_new_user();
```

说明：`id` 直接复用 `auth.users.id`，一对一；删除用户级联删除设置。

### 2.2 `task_maps`

```sql
create table public.task_maps (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 1 and 200),
  revision integer not null default 0 check (revision >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, user_id)          -- 供 tasks 复合外键使用
);
```

- `revision`：结构版本号，只有 `sync_map_structure` 与 `convert_inbox_items` 会递增。
- 改名不递增 revision（不影响树结构）。

### 2.3 `tasks`

```sql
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
```

- `mex_id` 是 Mind Elixir 节点 id；`id` 是数据库 UUID。二者分离，移动/改名不影响身份。
- `deleted_at` 非空 = 软删除；行保留，工作记录保留。
- `(map_id, user_id)` 复合外键保证任务和空间属于同一用户。
- 根节点唯一性**不用**立即唯一索引（批量 upsert 时会出现多个 `parent_id is null` 的中间态），改用延迟约束触发器。

### 2.4 `work_sessions`

```sql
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
```

- `ended_at is null` = 活动记录。
- 唯一部分索引是「单活动记录」的最终防线，任何并发路径都绕不过去。
- 工作记录随任务空间物理删除而级联；随任务软删除而保留。

### 2.5 `inbox_items`

```sql
create table public.inbox_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  content text not null check (char_length(btrim(content)) between 1 and 1000),
  status text not null default 'pending'
    check (status in ('pending', 'converted')),
  target_task_id uuid null references public.tasks(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
```

表结构保持不变。ADR-0008 将「快速收集 + 收件箱」在界面上合并为「待办」，存储层仍使用 `inbox_items`。

---

## 3. 索引

```sql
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
```

`unique (map_id, mex_id)` 已覆盖 `(map_id, mex_id)` 查询；不额外建索引。

---

## 4. 触发器

### 4.1 `updated_at` 自动维护

```sql
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create trigger user_settings_set_updated_at
before update on public.user_settings
for each row execute function public.set_updated_at();

create trigger task_maps_set_updated_at
before update on public.task_maps
for each row execute function public.set_updated_at();

create trigger tasks_set_updated_at
before update on public.tasks
for each row execute function public.set_updated_at();

create trigger inbox_items_set_updated_at
before update on public.inbox_items
for each row execute function public.set_updated_at();
```

### 4.2 父节点校验（延迟）

```sql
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
```

延迟到事务提交时校验，允许 `sync_map_structure` 先插入、后补 `parent_id`。

### 4.3 单根约束（延迟）

```sql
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
```

说明：行级延迟触发器在提交时逐行执行；单空间 ≤ 2000 节点时可接受。若未来节点量增大，改成 RPC 内一次性校验。

### 4.4 工作记录时间不可篡改

```sql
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
```

允许 `ended_at` 从 null 变为时间（暂停），禁止之后修改；`started_at` 永远不可改。

### 4.5 工作记录必须属于同一用户的任务

```sql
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
```
---

## 5. RLS 策略

```sql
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
```

设计意图：

- `tasks` 与 `work_sessions` 没有 INSERT/UPDATE/DELETE 策略，普通 JWT 无法直写，必须经过 RPC，保证树结构与单活动记录不被绕过。
- `security definer` RPC 以函数所有者身份执行，绕过 RLS，因此每个函数内部必须显式校验 `auth.uid()` 与资源归属。

---

## 6. RPC 实现

所有函数统一：

```sql
language plpgsql
security definer
set search_path = public, pg_temp
```

### 6.1 `create_task_map`

```sql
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
```

### 6.2 `delete_task_map`

```sql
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
```

级联链：`task_maps → tasks → work_sessions`；这是用户明确「清空整个空间」的动作，前端要求输入空间名确认。

### 6.3 `sync_map_structure`（核心）

```sql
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
```

关键点：

- `revision` 在事务内 `for update` 锁住，冲突直接抛 `REVISION_CONFLICT`。
- 新增节点先以 `parent_id = null` 落库，最后统一补父；单根/父校验都是延迟约束，提交时统一检查。
- 软删除保留行与工作记录；同一 `mex_id` 再次出现时清空 `deleted_at` 复活。
- 删除节点时若正好在计时，`work_sessions` 的 `ended_at` 在同一事务内写入。
- 返回 `activeSession` 让前端立即对齐「记录中」状态。
### 6.4 `start_work_session`

```sql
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
```

### 6.5 `pause_active_session`

```sql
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
```

### 6.6 `set_task_status`

```sql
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
```

### 6.7 `update_session_note`

```sql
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
```

### 6.8 `delete_work_session`

```sql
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
```

### 6.9 `convert_inbox_items`

```sql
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
```

### 6.10 `convert_inbox_item_to_new_map`

单条待办的「新建任务空间」转化：锁定 pending 条目，以内容前 200 字符创建 `task_maps`，再插入根任务，最后把条目置为 `converted` 并写入 `target_task_id`。同一用户的转化用 advisory lock 串行化，避免并发重复转化。

```sql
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
```

- 每条待办生成独立的任务空间，多个条目不会合并到同一空间。
- 标题只截断到 200 字符，新任务的标题保留完整内容（最多 1000 字符）。
- 重复调用同一已转化条目会抛 `ITEM_NOT_PENDING`。

---

## 7. 函数授权

Supabase 默认会给 `public` 角色执行权限；这里显式收回，只允许登录用户调用：

```sql
revoke all on function public.create_task_map(text) from public, anon;
revoke all on function public.delete_task_map(uuid) from public, anon;
revoke all on function public.sync_map_structure(uuid, integer, jsonb) from public, anon;
revoke all on function public.start_work_session(uuid) from public, anon;
revoke all on function public.pause_active_session(uuid) from public, anon;
revoke all on function public.set_task_status(uuid, text) from public, anon;
revoke all on function public.update_session_note(uuid, text) from public, anon;
revoke all on function public.delete_work_session(uuid) from public, anon;
revoke all on function public.convert_inbox_items(uuid[], uuid, text) from public, anon;
revoke all on function public.convert_inbox_item_to_new_map(uuid) from public, anon;

grant execute on function public.create_task_map(text) to authenticated;
grant execute on function public.delete_task_map(uuid) to authenticated;
grant execute on function public.sync_map_structure(uuid, integer, jsonb) to authenticated;
grant execute on function public.start_work_session(uuid) to authenticated;
grant execute on function public.pause_active_session(uuid) to authenticated;
grant execute on function public.set_task_status(uuid, text) to authenticated;
grant execute on function public.update_session_note(uuid, text) to authenticated;
grant execute on function public.delete_work_session(uuid) to authenticated;
grant execute on function public.convert_inbox_items(uuid[], uuid, text) to authenticated;
grant execute on function public.convert_inbox_item_to_new_map(uuid) to authenticated;
```

---

## 8. 应用与验证

### 8.1 推送

```bash
npx supabase login
npx supabase link --project-ref <mindmap-dev-ref>
npx supabase db push
npx supabase gen types typescript --linked > src/types/db.ts
```

- `link` 会要求数据库密码；密码只填在本地，不要提交。
- 推送前先确认项目 ref 是 `mindmap-dev`。

### 8.2 结构验证 SQL

```sql
-- 1) 每个用户最多一条活动记录
select user_id, count(*)
from public.work_sessions
where ended_at is null
group by user_id
having count(*) > 1;

-- 2) 每个空间恰好一个根
select map_id, count(*)
from public.tasks
where parent_id is null and deleted_at is null
group by map_id
having count(*) <> 1;

-- 3) 跨用户父子关系（应为 0 行）
select c.id
from public.tasks c
join public.tasks p on p.id = c.parent_id
where c.user_id <> p.user_id or c.map_id <> p.map_id;

-- 4) 工作记录与任务属于同一用户（应为 0 行）
select ws.id
from public.work_sessions ws
join public.tasks t on t.id = ws.task_id
where ws.user_id <> t.user_id;

-- 5) 结束时间早于开始时间（应为 0 行）
select id
from public.work_sessions
where ended_at is not null and ended_at < started_at;
```

### 8.3 行为验证（集成测试）

| 场景 | 期望 |
|---|---|
| 用户 A 读用户 B 的任务空间 | 0 行 |
| 用户 A 直接 insert/update `tasks` | 被 RLS 拒绝 |
| 连续两次 `start_work_session(A)` | 同一条记录，不新增 |
| 开始 A 再开始 B | A 的 `ended_at` 写入，只剩 B 一条活动记录 |
| 暂停后重新开始 | 新记录，旧记录不变 |
| 把任务设为 completed | 活动记录结束，`completed_at` 写入 |
| 把任务设为 todo | `completed_at` 清空 |
| 删除有活动记录的任务（结构同步） | 记录结束，任务 `deleted_at` 非空 |
| 旧 revision 提交结构 | `REVISION_CONFLICT` |
| 构造环 / 两个根 | `TASK_CYCLE` / `ROOT_COUNT` |
| 重复转化收件箱条目 | `ITEM_NOT_PENDING` |
| 单条待办新建任务空间 | 生成新 `task_maps` + 根任务；条目转 `converted` 并写 `target_task_id`；重复转化报 `ITEM_NOT_PENDING` |

### 8.4 回滚

- 生产（`mindmap-dev` 即日常使用库）：**只前滚，不自动回滚**；出错时新增修复迁移。
- 本地/测试草稿：可按反序 `drop function` → `drop table`，仅限无真实数据时。