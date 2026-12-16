# 技术设计文档（TDD）

**项目**：MindMap — 个人任务树与时间追踪
**版本**：V1.0（设计冻结前）
**日期**：2026-12-06（2026-12-16 补充桌面端）
**输入**：PRD v1.2、`docs/01-prd-review.md`、ADR-0001 ~ ADR-0004

---

## 1. 目标与边界

### 1.1 本版目标

用 Vue 3 单页应用 + Supabase（Auth + Postgres/RLS/RPC）实现 PRD 的 MVP 闭环：

1. 邮箱注册/登录/退出，会话跨刷新保持。
2. 多任务空间，每个空间一棵 Mind Elixir 任务树。
3. 任务节点增删改、拖拽换父/换序、折叠、缩放、撤销重做，自动保存。
4. 快速收集 → 收件箱 → 转化为任务节点。
5. 一键开始/暂停工作记录，切换任务时自动结束上一条记录；同一用户始终最多一条活动记录。
6. 任务详情：状态、累计耗时、历史记录、备注编辑、错误记录删除。
7. 每日复盘：按固定统计时区聚合、跨午夜拆分、导出 Markdown / CSV / JSON。
8. PWA 可安装（仅缓存应用外壳，不做离线数据）。
9. RLS 保证用户数据隔离。

### 1.2 明确不做（本版）

- 实时跳动的计时器显示（PRD v1.1 已删除；桌面悬浮球卡片打开时一次性计算并冻结已记录时长是唯一 UI 例外，见 ADR-0009）。
- 离线查看/离线编辑、离线写入队列。
- JSON 导入/恢复。
- 实时协同、CRDT、冲突自动合并。
- 团队、共享、多用户协作。
- 自建后端、Supabase Realtime、Edge Functions、Storage。
- 时间补录（手动改开始/结束时间）。
- 图表库（复盘页用 CSS 条形图，不引入 ECharts）。

### 1.3 已冻结的关键决策

| # | 决策 | 依据 |
|---|---|---|
| D1 | 结构编辑 = 整树快照 diff + `revision` 乐观锁 | ADR-0001 |
| D2 | 任务软删除，历史工作记录保留并计入统计 | ADR-0002 |
| D3 | 状态联动：开始→进行中；完成/暂缓→结束记录；暂停→已暂缓 | PRD §4.5 |
| D4 | 固定统计时区 `user_settings.timezone`，默认 Asia/Shanghai | ADR-0003 |
| D5 | 统计在前端计算，CSV 按日拆分，共用同一拆分函数 | PRD §4.7 |
| D6 | `sort_order` 整数 + 移动时重排同级；每空间恰好一个根任务 | PRD §6.2 |
| D7 | PWA 安装进 MVP；JSON 导入与离线数据不进 | PRD §8/§11 |
| D8 | 单个远程 Supabase 项目 `mindmap-dev`，不用 Docker 本地栈 | ADR-0004 |
| D9 | 桌面端用 Tauri 2 复用同一 SPA/Supabase 账号，并提供置顶悬浮球 | ADR-0009 |

---

## 2. 架构总览

```text
┌──────────────────────────── 浏览器（每台设备） ────────────────────────────┐
│  Vue 3 SPA                                                                 │
│                                                                            │
│  views ──> stores ──> services ──> supabase-js ──┐                         │
│    │         │                                   │                         │
│    │         └── composables（会话/同步/时区）    │                         │
│    │                                             │                         │
│  MindMapCanvas ──> Mind Elixir 实例              │                         │
│        │                                         │                         │
│        └── 快照 diff（600ms 防抖）───────────────┤                         │
└──────────────────────────────────────────────────┼─────────────────────────┘
                                                   │ HTTPS（JWT + REST/RPC）
                                    ┌──────────────▼──────────────┐
                                    │ Supabase                    │
                                    │  Auth（auth.users）         │
                                    │  PostgREST + RLS            │
                                    │  Postgres + RPC（事务）     │
                                    └─────────────────────────────┘

Cloudflare Pages：只托管 dist/ 静态文件（HTML/JS/CSS/图标），无业务逻辑
```

### 2.1 运行位置

- 全部业务逻辑在浏览器执行。
- 静态托管只负责发文件、HTTPS、CDN。
- Supabase 负责身份、数据、权限、事务。
- 没有任何自建服务端进程。

### 2.2 技术栈

| 层 | 选型 | 说明 |
|---|---|---|
| 框架 | Vue 3 + TypeScript | `<script setup>` |
| 构建 | Vite | 静态产物 `dist/` |
| 路由 | Vue Router | history 模式，Pages 用 `_redirects` 回退 |
| 状态 | Pinia | 按领域拆 store |
| UI | Element Plus | 表单、弹窗、消息、日期选择 |
| 脑图 | Mind Elixir 6.0.x | MIT、零依赖；封装 adapter |
| 数据 | @supabase/supabase-js v2 | Auth + PostgREST + RPC |
| 时间 | dayjs + utc/timezone 插件 | 统计时区与跨午夜拆分 |
| PWA | vite-plugin-pwa | 只缓存外壳 |
| 测试 | Vitest + Playwright | 单测 + 真实库集成 + E2E |

### 2.3 桌面端（Tauri 2）

同一份 `dist/` 也可由 `src-tauri/` 的 Tauri 2 壳加载，运行时仍是同一个 Vue 应用 + Supabase 账号；桌面壳只负责窗口、托盘、自启与悬浮球，不引入新服务端或新数据表（ADR-0009）。

```text
src-tauri/
  src/lib.rs                 # 主窗口/悬浮球窗口、托盘、单实例、自启、IPC 命令
  tauri.conf.json            # main 窗口 create:false；NSIS currentUser 打包
  capabilities/default.json  # main + ball 的窗口/事件/autostart 权限
src/desktop/
  tauri.ts                   # 动态导入 @tauri-apps/api 的窗口/事件/IPC 封装
  ballState.ts               # 活动/暂停/空闲悬浮球状态、冻结耗时、提示文案
  visibility.ts              # 显示规则：!(manualHidden) && (active || paused) && !(visible && focused && !minimized)
  ballGeometry.ts            # 物理像素 bounds、scaleFactor、clamp、位置存取
  DesktopBallBridge.vue      # 主窗口桥接（仅 Tauri 挂载，跨路由常驻）
  BallWindow.vue             # 悬浮球窗口（?window=ball）
```

- 主窗口 `main` 在 Rust `setup` 中创建，支持 `--autostart` 隐藏启动；关闭只隐藏到托盘，仅托盘「退出」真正退出；`single-instance` 再次启动唤起主窗口；release 首次运行默认启用自启；托盘「显示悬浮球」勾选项（默认勾选）持久化到应用配置目录 `ball-visibility` 文件，启动时同步勾选状态，取消勾选立即隐藏球窗并压制桥接显示请求，重新勾选仅恢复自动规则。
- 悬浮球 `ball` 为 64×64 逻辑像素无边框透明置顶窗口，跳过任务栏；活动态蓝色、暂停态黄色，静止态无动画。点击展开为 260×150 卡片：活动态显示「暂停」，打开时冻结已记录时长；暂停后卡片保持展开并切换为暂停态（标题保留、按钮「开始」、时长冻结为刚结束记录的实际时长），点击「开始」在同一任务上恢复记录；不提供打开主界面。
- `DesktopBallBridge` 在主窗口启动后初始化 auth、监听焦点/移动/缩放/可见性/球请求/暂停/开始事件，并在 60 秒轮询、聚焦、可见性恢复、球点击时刷新活动记录与暂停任务有效性。`ball-state` 载荷含 `mode: 'idle' | 'active' | 'paused'`、`taskId`、`taskTitle`、`startedAt`、`endedAt`、`elapsedMs`、`serverOffsetMs`；主→球事件 `ball-state` / `ball-notice`，球→主事件 `ball-request-state` / `ball-pause` / `ball-resume`。桥接启动时调用 `is_ball_visibility_enabled` 初始化手动偏好并监听 `ball-visibility-preference`，偏好变化后强制重同步 `set_ball_visible`；Rust 侧 `set_ball_visible` 在手动隐藏时忽略 `visible: true`。
- 球显示规则由 `visibility.ts` 纯函数统一判断；暂停走主窗口 `sessionStore.pause()`（RPC 语义不变），成功后进入暂停态并保持显示，失败提示并刷新以纠正跨设备陈旧状态；「开始」经 `sessionStore.start({ id, title })` 恢复同一任务。暂停态仅保存在主窗口桥接内存中（主界面暂停也会被跟踪），主界面开始其他任务、任务完成/删除/置为待处理或出现活动记录时清除；服务端刷新校验任务未删除且状态为 `on_hold`/`in_progress`，否则清除；应用重启后不恢复暂停态。
- 不使用 Realtime；两端共享同一 Supabase 账号会话。Windows 下 WebView2 忽略 `BackgroundThrottlingPolicy::Disabled`，主窗口隐藏时轮询可能被节流，但事件处理与暂停不依赖定时器。
- 窗口位置、尺寸与 clamp 以物理像素计算并保存到 localStorage，按目标显示器 `scaleFactor` 换算逻辑尺寸，支持混合 DPI 多显示器；Windows 下用 `SW_SHOWNOACTIVATE` 显示悬浮球，不抢占前台焦点。
- 球窗口透明边角未实现 click-through；无到点提醒、系统通知与空闲检测。

---

## 3. 前端模块划分

```text
src/
  main.ts
  App.vue
  router/
    index.ts                 # 路由与登录守卫
  views/
    LoginView.vue
    WorkspaceView.vue        # 主工作台（左侧栏 + 画布 + 详情）
    TodoView.vue             # 待办（快速收集 + 整理 + 转化）
    DailyReviewView.vue
    SettingsView.vue
  components/
    layout/
      AppShell.vue
      Sidebar.vue
      DetailPanel.vue
    mindmap/
      MindMapCanvas.vue      # 唯一持有 Mind Elixir 实例的组件
      NodeContextMenu.vue    # 节点右键菜单（开始/暂停、打开详情）
    task/
      TaskDetail.vue
      TaskStatusSelect.vue
      WorkSessionList.vue
    work-session/
      StartPauseButton.vue
      ActiveBadge.vue
    inbox/
      QuickCaptureDialog.vue
      TodoList.vue           # 待办列表（侧栏内容栏）
      ConvertDialog.vue
    common/
      SaveStatus.vue
      EmptyState.vue
      ConfirmDialog.vue
  stores/
    auth.ts
    maps.ts
    tasks.ts
    session.ts
    inbox.ts
    ui.ts
  services/
    supabase.ts
    maps.ts
    tasks.ts
    workSessions.ts
    inbox.ts
    stats.ts
    exports.ts
  composables/
    useMindMapAdapter.ts
    useStructureSync.ts
    useActiveSession.ts
    useReportingTimezone.ts
  utils/
    treeDiff.ts
    time.ts
    export/markdown.ts
    export/csv.ts
    export/json.ts
    errors.ts
  desktop/
    tauri.ts                 # 动态导入 Tauri API，浏览器/jsdom 不加载
    ballState.ts
    visibility.ts
    ballGeometry.ts
    DesktopBallBridge.vue    # 仅 Tauri 挂载的主窗口桥接
    BallWindow.vue           # ?window=ball 渲染的悬浮球窗口
  types/
    domain.ts
    db.ts                    # supabase gen types 生成
```

桌面壳位于仓库根的 `src-tauri/`（Tauri 2，Rust），不属于 `src/` 前端；构建/测试命令见 §11 与 §12.4。

### 3.1 职责约束

- 只有 `MindMapCanvas.vue` 直接接触 Mind Elixir；其他模块通过 adapter 与 store 交互。
- 只有 `services/` 直接调用 `supabase-js`；组件不直接写 SQL/RPC。
- 所有跨表/关键写操作走 RPC；单表低风险写（收件箱、用户设置、空间改名）走 PostgREST + RLS。
- `utils/` 不依赖 Vue/Pinia，方便纯函数单测。

### 3.2 Store 职责

| Store | 状态 | 主要动作 |
|---|---|---|
| `auth` | session/user/loading | init、signIn、signUp、signOut |
| `maps` | list/currentId/activeMaps/completedMaps | load、create、rename、remove、applyRootStatus |
| `tasks` | currentTree/selectedId/saveStatus | loadTree、applyStatus、reload |
| `session` | activeSession/serverOffset | start、pause、refresh、reconcile |
| `inbox` | items/loading | load、capture、update、remove、convert |
| `ui` | panel/modal/offline | togglePanel、openCapture、toast |

---

## 4. 领域类型

```ts
export type TaskStatus = 'todo' | 'in_progress' | 'completed' | 'on_hold';

export interface Task {
  id: string;              // UUID，数据库主键
  userId: string;
  mapId: string;
  parentId: string | null;
  mexId: string;           // Mind Elixir 节点 id，移动/改名不变
  title: string;
  status: TaskStatus;
  sortOrder: number;
  completedAt: string | null;
  deletedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface WorkSession {
  id: string;
  userId: string;
  taskId: string;
  startedAt: string;       // 服务端时间
  endedAt: string | null;  // null = 活动记录
  note: string | null;
  createdAt: string;
}

export interface InboxItem {
  id: string;
  content: string;
  status: 'pending' | 'converted';
  targetTaskId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface StructureNode {
  mexId: string;
  parentMexId: string | null;
  title: string;
  sortOrder: number;
}

export interface DayRange {
  start: string;           // ISO UTC，含
  end: string;             // ISO UTC，不含
  date: string;            // YYYY-MM-DD（统计时区）
}
```

### 4.1 标识符规则

- `tasks.id`：数据库 UUID，对外唯一标识。
- `tasks.mex_id`：Mind Elixir 节点 id，`UNIQUE (map_id, mex_id)`；移动、改名、撤销都不变。
- 新建节点由 Mind Elixir 生成 `mexId`，落库时保留；数据库另生成 `id`。
- 软删除节点保留 `mex_id`；同一 `mex_id` 重新出现时复活（清空 `deleted_at`）。
---

## 5. 核心数据流

### 5.1 登录与会话

```text
启动 → auth.init()
  ├─ 有有效 session → 加载 user_settings + 任务空间列表 → 进入工作台
  └─ 无 session → /login
登录成功 → Supabase 写入 localStorage 会话 → router 放行
退出 → signOut() → 清空所有 store → /login
```

- 路由守卫只做「是否有 session」判断，权限由数据库 RLS 兜底。
- 401/JWT 过期由 `services/supabase.ts` 统一拦截，跳转登录。

### 5.2 加载任务空间

```text
select * from task_maps where user_id = auth.uid() order by updated_at desc
select * from tasks where map_id = ? and deleted_at is null order by sort_order
select * from work_sessions where user_id = auth.uid() and ended_at is null limit 1
select map_id, id, status, completed_at from tasks where parent_id is null and deleted_at is null

- 任务空间列表按根任务状态分为 `activeMaps` 与 `completedMaps`；根任务状态变化时由 `affectedTasks` 原地移动，不重新加载列表。
```

- 任务树按 `parent_id` 在内存中组装，再转成 Mind Elixir 的嵌套结构。
- 根任务必须存在；缺失视为数据异常，提示并禁止编辑（正常流程不会出现）。

### 5.3 结构编辑（核心）

```text
用户在画布上：新增 / 改名 / 拖拽 / 删除 / 撤销 / 重做
        │
        ▼
Mind Elixir 变更（operation 事件 或 键盘/指针事件）
        │
        ▼
scheduleStructureSync()  —— 600ms 防抖
        │
        ▼
snapshot = normalize(mind.getData())   // 按 mexId 的扁平数组
        │
        ├─ 与 lastSavedHash 相同 → 直接返回（避免无效请求）
        ▼
rpc sync_map_structure(mapId, baseRevision, snapshot)
        │
        ├─ 成功 → baseRevision++、lastSavedHash=新快照、saveStatus=saved
        │         若返回 activeSession=null → sessionStore 同步清空
        │
        ├─ REVISION_CONFLICT → saveStatus=conflict
        │         弹窗「云端已被其他设备修改」→ 重新加载任务树
        │         可选：把本地快照复制到剪贴板，便于手工恢复
        │
        └─ 网络/其他错误 → saveStatus=error
                  保留内存快照 + 重试按钮；离开页面前提示未保存
```

服务端 `sync_map_structure` 内部完成：树校验 → upsert 新增/复活 → 更新标题/父节点/排序 → 软删除缺失节点 → 关闭被删节点的活动记录 → `revision + 1`。

**为什么撤销也能保存**：Mind Elixir 不广播 undo 事件，但撤销最终改变了 `getData()` 的结果；adapter 在 `operation`、`keydown`、`pointerup` 三类事件后都安排一次快照检查，因此撤销/重做同样会进入上面的流程。

### 5.4 开始 / 暂停 / 切换

```text
点击「开始」
  → 乐观 UI：按钮进入 pending（禁止重复点击）
  → rpc start_work_session(taskId)
  → 返回 { session, task, server_now }
  → sessionStore.setActive(session)
  → tasksStore 更新该任务 status = in_progress、completed_at = null
  → BroadcastChannel.post('session-changed')
  → UI：节点显示「记录中」徽标；按钮变为「暂停」

点击「暂停」
  → rpc pause_active_session(expectedTaskId)
  → 服务端将叶子任务状态置为已暂缓（容器按子任务推导）
  → 返回 { session }（可能为 null，幂等）
  → sessionStore.clear()
  → 重新拉取该任务累计耗时（或本地追加已结束时长）
  → BroadcastChannel.post('session-changed')

点击另一个任务的「开始」
  → 同一个 start_work_session RPC
  → 服务端在同一事务内：结束旧记录 → 旧任务保持进行中 → 新任务置为进行中 → 插入新记录
```

**没有秒表**：页面不保存「已流逝秒数」，不每秒刷新。累计耗时只在加载、切换任务、开始/暂停后重新计算。

### 5.5 待办：收集、整理与转化

快速收集与收件箱已合并为「待办」：左侧图标栏只有「待办」入口，对应 `/todo` 页面，`/inbox` 永久重定向到 `/todo`。待办列表在侧栏内容栏，选中条目的详情在主区域；`/review` 与 `/settings` 不显示内容栏。数据库表仍是 `inbox_items`。

```text
Ctrl/Cmd + K 或「待办」内容栏 → QuickCaptureDialog
  → Enter 提交 → insert inbox_items(content, status='pending')
  → 清空输入框、toast、焦点留在输入框

/todo
  → 侧栏内容栏：TodoList 显示待整理条目，支持勾选批量整理
  → 主区域：选中条目的内容、编辑、删除与转化入口
  → 已转化条目折叠在列表底部

插入现有空间 → ConvertDialog（existing）
  → 选择任务空间 + 父节点
  → rpc convert_inbox_items(itemIds, mapId, parentMexId)
  → 服务端：校验父节点 → 逐个插入任务（sort_order 递增）→ 更新条目为 converted
  → 返回 { tasks, revision }
  → 更新本地条目状态与 targetTaskId；若当前空间就是目标空间 → 重新加载任务树

新建任务空间 → ConvertDialog（new-map）或详情页单条按钮
  → 每个选中条目调用一次 rpc convert_inbox_item_to_new_map(itemId)
  → 服务端：新建 task_maps（标题取内容前 200 字符）+ 根任务
  → 条目置为 converted，target_task_id 指向新根任务
  → 返回 { map, rootTask, item }；重新加载任务空间列表
  → 批量新建按条目串行执行；部分失败时成功条目已转化，失败条目保持 pending 可重试
```

### 5.6 每日复盘

```text
选择日期（统计时区）
  → dayRange(date, timezone) → [startUtc, endUtc)
  → 并行查询：
       work_sessions：started_at < end 且 (ended_at is null 或 ended_at > start)
       tasks：completed_at ∈ [start,end) / created_at ∈ [start,end)
       inbox_items：created_at ∈ [start,end)
       tasks：未完成列表（deleted_at is null and status != completed）
  → 每条工作记录按 [start,end) 裁剪，得到当日片段
  → 聚合：总时长、任务排行、有记录任务数、完成数、新增数、收件箱数
  → 渲染（CSS 条形图，不引入图表库）
  → 导出：Markdown / CSV / JSON
```

### 5.7 多标签页与多设备

- **同浏览器多标签**：`BroadcastChannel('mindmap')` 广播 `session-changed`、`map-structure-changed`；其他标签收到后刷新对应 store。
- **多设备**：不使用 Realtime。监听 `visibilitychange` 与 `focus`，页面重新可见时刷新活动记录与当前任务树；结构保存带 `revision`，冲突时提示刷新。
- 任何设备上的开始操作都会在服务端结束其他设备的活动记录；旧设备在下次聚焦时自动对齐。

---

### 5.8 父子状态推导

- 叶子任务（无活跃子任务）：状态由用户手动设置。
- 容器任务（有活跃子任务）：状态只读，由子任务推导：
  1. 所有子任务已完成，且容器自身没有活动工作记录 → 已完成
  2. 任一子任务进行中，或部分子任务已完成，或任一子任务/容器自身有活动工作记录 → 进行中
  3. 所有子任务已暂缓 → 已暂缓
  4. 其他 → 待处理
- 容器自身允许开始/暂停记录；其活动记录参与推导。
- 新增子任务会让已完成的容器自动回到进行中；移动/删除子任务重算旧父与新父的祖先链。
- 暂停叶子任务后状态为已暂缓；再次开始为进行中。
- 服务端在 `set_task_status`、`start_work_session`、`pause_active_session`、`sync_map_structure`、`convert_inbox_items` 后重算受影响状态，并通过 `affectedTasks` 返回。
- 客户端只原地合并 `affectedTasks`，不整树 reload、不刷新画布。

### 5.9 创建幂等与删除确认

- 创建任务空间：对话框与 maps store 双重 `creating` 守卫；Enter 只绑定一次提交；成功后关闭对话框并清空输入。
- 删除任务空间：保留二次确认，但不要求输入空间名称；确认文案明确提示任务与工作记录会永久删除。
- 已完成空间：根任务状态为 `completed` 即进入「已完成」分组；根任务重开时自动回到「任务空间」分组。

## 6. RPC 契约

所有 RPC 都是 `security definer`，函数内先取 `auth.uid()`，为空直接抛 `NOT_AUTHENTICATED`，并 `set search_path = public, pg_temp`。

| RPC | 入参 | 返回 | 主要错误 |
|---|---|---|---|
| `create_task_map` | `p_title text` | `{ map, rootTask }` | `NOT_AUTHENTICATED`、`INVALID_TITLE` |
| `delete_task_map` | `p_map_id uuid` | `void` | `MAP_NOT_FOUND` |
| `sync_map_structure` | `p_map_id uuid`、`p_base_revision int`、`p_nodes jsonb` | `{ revision, activeSession }` | `REVISION_CONFLICT`、`ROOT_COUNT`、`PARENT_NOT_FOUND`、`TASK_CYCLE`、`NODE_LIMIT`、`INVALID_NODE` |
| `start_work_session` | `p_task_id uuid` | `{ session, task, server_now }` | `TASK_NOT_FOUND` |
| `pause_active_session` | `p_expected_task_id uuid default null` | `{ session, affectedTasks, server_now }` | `SESSION_TASK_MISMATCH` |
| `set_task_status` | `p_task_id uuid`、`p_status text` | `{ task, activeSession, server_now }` | `INVALID_STATUS`、`TASK_NOT_FOUND` |
| `update_session_note` | `p_session_id uuid`、`p_note text` | `void` | `SESSION_NOT_FOUND`、`NOTE_TOO_LONG` |
| `delete_work_session` | `p_session_id uuid` | `void` | `SESSION_NOT_FOUND`、`SESSION_ACTIVE` |
| `convert_inbox_items` | `p_item_ids uuid[]`、`p_map_id uuid`、`p_parent_mex_id text default null` | `{ tasks, revision }` | `ITEM_NOT_PENDING`、`PARENT_NOT_FOUND`、`MAP_NOT_FOUND` |
| `convert_inbox_item_to_new_map` | `p_item_id uuid` | `{ map, rootTask, item }` | `ITEM_NOT_FOUND`、`ITEM_NOT_PENDING`、`INVALID_TITLE` |

### 6.1 直接 PostgREST 的读写

| 表 | 读 | 写 |
|---|---|---|
| `user_settings` | 自己 | update timezone |
| `task_maps` | 自己 | update title（不涉及结构，不 bump revision） |
| `tasks` | 自己（含软删除） | 禁止直写，全部走 RPC |
| `work_sessions` | 自己 | 禁止直写，全部走 RPC |
| `inbox_items` | 自己 | insert / update content / delete；转化走 RPC |

### 6.2 错误码 → UI

| 错误码 | 提示 |
|---|---|
| `NOT_AUTHENTICATED` | 登录已过期，请重新登录 |
| `REVISION_CONFLICT` | 云端已被其他设备修改，已为你刷新 |
| `TASK_CYCLE` / `PARENT_NOT_FOUND` / `PARENT_MAP_MISMATCH` | 任务树结构无效，已重新加载 |
| `ROOT_COUNT` | 任务空间根节点异常，已重新加载 |
| `SESSION_TASK_MISMATCH` | 当前计时任务已在其他设备变更，已同步 |
| `ITEM_NOT_PENDING` | 该收集项已被整理 |
| 网络错误 | 未保存，请重试（保留本地内容） |

### 6.3 幂等性

- `start_work_session(taskId)`：如果活动记录已是该任务，直接返回现有记录，不新建、不改变开始时间。
- `pause_active_session`：没有活动记录时返回 `{ session: null }`，视为成功。
- `set_task_status`：重复设置同一状态无副作用。
- `sync_map_structure`：同一快照重复提交会成功，但 revision 仍递增（客户端用 hash 避免重复提交）。
---

## 7. Mind Elixir 适配器

### 7.1 生命周期

- 只有 `MindMapCanvas.vue` 创建实例；实例保存在 `shallowRef` 并用 `markRaw()` 包裹，**绝不能**放进深层响应式对象（Vue Proxy 会破坏 Mind Elixir 内部引用）。
- `onBeforeUnmount` 调用 `instance.destroy()`，同时移除事件监听与防抖定时器。
- 切换任务空间时先 `destroy()` 再重建，避免复用旧树导致 id 冲突。

### 7.2 数据映射

数据库 → Mind Elixir：

```ts
function buildMeData(tasks: Task[]): MeData {
  const children = new Map<string, Task[]>();
  for (const t of tasks) {
    const key = t.parentId ?? '__root__';
    (children.get(key) ?? children.set(key, []).get(key)!).push(t);
  }
  const root = tasks.find(t => t.parentId === null);
  if (!root) throw new AppError('ROOT_MISSING');
  const toNode = (t: Task): MeNode => ({
    id: t.mexId,
    topic: t.title,
    children: (children.get(t.id) ?? [])
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .map(toNode),
  });
  return { nodeData: toNode(root) };
}
```

Mind Elixir → 数据库：

```ts
function toStructure(data: MeData): StructureNode[] {
  const out: StructureNode[] = [];
  const walk = (node: MeNode, parentMexId: string | null, index: number) => {
    out.push({
      mexId: String(node.id),
      parentMexId,
      title: (node.topic ?? '').trim(),
      sortOrder: index,
    });
    (node.children ?? []).forEach((child, i) => walk(child, String(node.id), i));
  };
  walk(data.nodeData, null, 0);
  return out.sort((a, b) => a.mexId.localeCompare(b.mexId)); // 稳定 hash
}
```

- `node.id` 即 `mexId`，不使用数组下标做身份。
- 标题为空时阻止保存并提示；不自动改写为空字符串。
- 只同步结构字段（`mexId/parentMexId/title/sortOrder`），状态、时间、备注不进入结构快照。

### 7.3 事件与保存触发

| 触发源 | 监听方式 | 说明 |
|---|---|---|
| 新增/删除/拖拽/编辑完成 | `bus.on('operation', ...)` | 覆盖 insertSibling、addChild、removeNode、moveNode、finishEdit |
| 撤销/重做（键盘） | 容器 `keydown` 捕获 Ctrl/Cmd+Z、Ctrl/Cmd+Shift+Z、Ctrl+Y | Mind Elixir 不广播 undo 事件 |
| 撤销/重做（工具栏） | 容器 `pointerup` 捕获 | 工具栏按钮点击后同样安排快照检查 |
| 节点选中 | `bus.on('selectNode', ...)` | 更新右侧详情面板 |
| 折叠/展开 | `bus.on('expandNode', ...)` | 仅 UI 状态，不落库 |

每次触发只做一件事：`scheduleStructureSync()`（600ms 防抖）。真正的同步前先比较快照 hash，相同则跳过。

### 7.4 撤销/重做的边界

- 撤销栈仅存在于当前页面生命周期；刷新后历史清空。
- 撤销产生的新树会走同一套快照 diff，因此数据库始终跟随画布最终状态。
- 多设备场景下，撤销可能把「其他设备刚新增的节点」视为删除——`revision` 乐观锁会先拦截，提示刷新，不会静默覆盖。

### 7.5 快捷键与输入框

- Mind Elixir 自带 Tab（子节点）、Enter（同级）、F2（编辑）、Delete（删除）。
- 应用级快捷键（Ctrl/Cmd+K 快速收集）必须先判断 `event.target`：
  - `input`、`textarea`、`select`、`contenteditable="true"` → 不拦截。
  - 弹窗打开时不响应画布快捷键。
- 不使用全局 `keydown` 直接改树，一律交给 Mind Elixir。

### 7.6 冲突恢复

`REVISION_CONFLICT` 时：

1. 停止自动保存，`saveStatus = conflict`。
2. 弹出对话框：说明「另一个设备已修改这个任务空间」。
3. 主操作「刷新」：重新拉取任务树与最新 revision，丢弃本地未保存快照。
4. 次操作「复制本地改动」：把当前快照 JSON 写入剪贴板，便于手工对照。
5. 不做自动合并、不做强制覆盖（整树覆盖会删除别人的节点）。

### 7.7 性能

- 单空间节点上限 2000（RPC 校验），建议日常 < 500。
- 600ms 防抖 + hash 去重，拖拽过程中不落库，松手后才同步。
- 不同步折叠/展开/缩放/平移等纯视图状态。
- 详情面板折叠用 `v-show`，避免反复销毁画布。

---

## 8. 时间与统计

### 8.1 无计时器模型

- 数据库只保存 `started_at` 与 `ended_at`，没有「已流逝秒数」字段。
- 页面没有每秒刷新的计时器；活动记录只显示「记录中」徽标。
- 累计耗时 = 已结束记录时长之和 + （可选）活动记录截至查询时刻的时长。
- 查询时刻由 `server_now` 校准，避免设备时钟偏差。

### 8.2 统计时区

```ts
function dayRange(date: string, timezone: string): DayRange {
  const start = dayjs.tz(date, timezone).startOf('day');
  const end = start.add(1, 'day');
  return {
    date,
    start: start.toISOString(),
    end: end.toISOString(),
  };
}
```

- 时区来自 `user_settings.timezone`，默认 `Asia/Shanghai`。
- 所有日期选择、时间展示、跨午夜拆分都用它，不用设备时区。
- 修改时区会重新解释全部历史，设置页必须提示。

### 8.3 跨午夜裁剪

```ts
function clipSession(session: WorkSession, range: DayRange, now: Date) {
  const start = Math.max(Date.parse(session.startedAt), Date.parse(range.start));
  const end = Math.min(
    session.endedAt ? Date.parse(session.endedAt) : now.getTime(),
    Date.parse(range.end),
  );
  return end > start ? { start, end, ms: end - start } : null;
}
```

- 同一条记录在两天各被裁剪一次，两边相加等于原始时长。
- CSV 导出按同一函数拆成两行，记录 ID 相同。
- 活动记录（`ended_at = null`）按 `now` 裁剪；翻到过去的日期时不会计入。

### 8.4 聚合口径

| 指标 | 口径 |
|---|---|
| 今日专注总时长 | 当日所有裁剪片段之和（含活动记录截至查询时刻） |
| 今日完成任务数 | `completed_at ∈ [start, end)`，仅统计叶子任务（无活跃子任务） |
| 今日有记录任务数 | 当日片段中 distinct `task_id` |
| 今日新增任务数 | `created_at ∈ [start, end)` |
| 今日新增收集数 | `inbox_items.created_at ∈ [start, end)` |
| 各任务投入/排行 | 按 `task_id` 聚合当日片段的自身耗时，降序；详情另显示含子任务耗时 |
| 未完成任务 | `deleted_at is null and status != 'completed'`，跨空间展示并标注空间名 |

- 已删除任务（`deleted_at is not null`）仍参与历史统计，标题后标「已删除」。
- 删除单条工作记录后，统计立即按剩余记录重算（账本修正，需二次确认）。

### 8.5 导出

- **Markdown**：按 PRD §4.7 模板生成；标题转义；无记录时输出「今日无工作记录」。
- **CSV**：UTF-8 BOM；字段 `日期, 记录 ID, 任务名称, 任务空间, 开始时间, 结束时间, 工作时长, 备注`；按统计时区拆分跨午夜记录；引号/逗号/换行正确转义。
- **JSON**：`schemaVersion: 1`、`exportedAt`、`timezone`、`maps`、`tasks`（含软删除）、`workSessions`、`inboxItems`、`userSettings`；用于备份，不支持导入。

---

## 9. 状态与错误处理

### 9.1 保存状态机

```text
idle → saving → saved
         │
         ├─ 网络错误 → error →（重试）→ saving
         └─ 版本冲突 → conflict →（刷新）→ idle
```

`SaveStatus.vue` 在画布右上角显示：保存中 / 已保存 / 未保存·重试 / 已被其他设备修改。

### 9.2 网络失败

- 结构编辑：保留内存快照，显示重试；离开页面前 `beforeunload` 提示。
- 开始/暂停：失败时回滚乐观 UI，提示「未保存，请重试」。
- 快速收集：失败时保留输入框内容，不清空。
- 不做离线队列、不写 IndexedDB。

### 9.3 认证过期

- Supabase 返回 401 或 JWT 过期 → 清空 store → 跳转 `/login`，保留当前 URL 以便登录后返回。

---

## 10. 安全与权限矩阵

| 表 | SELECT | INSERT | UPDATE | DELETE |
|---|---|---|---|---|
| `user_settings` | 自己 | 自己 | 自己（timezone） | 禁止 |
| `task_maps` | 自己 | 仅 RPC | 自己（title） | 仅 RPC |
| `tasks` | 自己（含已删除） | 仅 RPC | 仅 RPC | 仅 RPC |
| `work_sessions` | 自己 | 仅 RPC | 仅 RPC | 仅 RPC |
| `inbox_items` | 自己 | 自己 | 自己 | 自己 |

- 所有 RPC：`security definer` + `set search_path = public, pg_temp` + 函数内 `auth.uid()` 校验。
- 前端只使用 `VITE_SUPABASE_URL` 与 `VITE_SUPABASE_ANON_KEY`。
- `service_role` 只允许出现在本地测试脚本/CI secret，永不进入前端 bundle。
- 关键不变量由数据库保证：单活动记录（唯一部分索引）、结束时间不早于开始（CHECK）、单根（延迟约束触发器）、树无环（延迟约束触发器）、任务与会话同用户（触发器）。

---

## 11. 测试策略

### 11.1 单元测试（Vitest，无网络）

- `utils/time.ts`：`dayRange`（Asia/Shanghai、America/New_York 含 DST）、跨午夜裁剪、活动记录裁剪、零时长。
- `utils/treeDiff.ts`：新增/删除/移动/改名/排序、软删除复活、稳定 hash。
- `utils/export/csv.ts`：引号、逗号、换行、BOM、拆分行同 ID。
- `utils/export/markdown.ts`：空数据、特殊字符、任务排序。
- 错误码映射。
- 桌面端：`ballState`（活动/暂停/空闲映射、标题回退、冻结耗时、状态相等比较）、`visibility`（活动/暂停/空闲显示规则）、`ballGeometry`（物理像素 bounds、混合 DPI/多显示器 clamp、位置存储）、`DesktopBallBridge`（启动初始化、事件、暂停→暂停态→开始、主界面暂停跟踪、恢复校验、失败后刷新）、`BallWindow`（卡片展开/收起、暂停/开始按钮切换、暂停态冻结耗时、拖动阈值、高 DPI 尺寸）。

### 11.2 集成测试（真实 `mindmap-dev`）

- RLS：用户 A 不能 select/update/delete 用户 B 的任何行。
- `start_work_session`：首次开始、重复开始幂等、切换自动结束旧记录、唯一部分索引生效。
- `pause_active_session`：无活动记录幂等、跨设备 expectedTaskId 不匹配报错。
- `set_task_status`：完成/暂缓自动结束记录、完成时间写入/清除、重复设置无副作用。
- `sync_map_structure`：新增/移动/改名/删除、软删除保留会话、revision 冲突、环检测、双根拒绝、节点上限。
- `convert_inbox_items`：批量转化、父节点校验、重复转化拒绝。
- 软删除后历史统计仍包含该任务。

### 11.3 E2E（Playwright）

登录 → 建空间 → 建多级节点 → 拖拽换父 → 刷新校验 → 开始/暂停/切换 → 刷新恢复 → 收件箱转化 → 复盘页数字 → 三种导出 → PWA 可安装（手动验收）。

### 11.4 测试隔离

- 只打 `mindmap-dev`，不用 Docker。
- 测试账号：`e2e+<timestamp>@example.com`，由 service_role 在测试 setup 创建，teardown 删除该 auth 用户（级联清理）。
- 启动断言 `SUPABASE_PROJECT_REF` 等于预期值；禁止 truncate、禁止 reset schema。
- service_role key 只放 `.env.test.local`（已在 `.gitignore`）。

---

## 12. 部署与运行环境

### 12.1 Cloudflare Pages

| 配置 | 值 |
|---|---|
| 构建命令 | `npm run build` |
| 输出目录 | `dist` |
| Node 版本 | `NODE_VERSION=24` |
| 环境变量 | `VITE_SUPABASE_URL`、`VITE_SUPABASE_ANON_KEY` |
| SPA 回退 | `public/_redirects`：`/* /index.html 200` |

> 当前仓库只有文档、没有 `package.json`；在 Phase 0 完成前连接 Pages，构建会失败。可以现在连接，等骨架提交后再触发首次成功构建。

### 12.2 Supabase 设置

- Auth → URL Configuration：Site URL 填 Pages 域名；Redirect URLs 加入 `https://*.pages.dev/**` 与本地 `http://localhost:5173/**`。
- 个人使用建议关闭邮箱确认（避免免费内置 SMTP 限流）；若保留，需处理确认邮件流程。
- 免费项目 7 天无活动会暂停；日常使用不会触发，长假回来在 Dashboard 恢复。

### 12.3 PWA

- `vite-plugin-pwa`，`registerType: 'prompt'`（新版本提示刷新，避免编辑中强制重载）。
- 只缓存同源静态资源与 `index.html`；Supabase 请求不缓存。
- manifest：名称、短名称、主题色、192/512 图标、`display: standalone`。
- 离线打开时显示「离线，无法加载数据」，不展示缓存业务数据。

### 12.4 桌面端（Tauri 2）

- 前置条件：Node.js 24+、Rust 工具链（`rustc`/`cargo` 在 PATH；Git Bash 下可 `export PATH="$HOME/.cargo/bin:$PATH"`）、Visual Studio Build Tools（C++ 桌面开发）与 WebView2 Runtime。
- 开发：`npm run desktop:dev`（Tauri CLI 自动执行 `npm run dev`）；前端构建：`npm run desktop:build`（先 `npm run build` 再编译 release）。
- 打包：Windows NSIS，`installMode: currentUser`，产物在 `src-tauri/target/release/bundle/nsis/`；未签名。前端环境变量在构建时从 `.env.local` 注入，必须包含 `VITE_SUPABASE_URL` 与 `VITE_SUPABASE_ANON_KEY`。
- 运行行为：主窗口关闭到托盘；托盘「打开 MindMap」显示并聚焦；「显示悬浮球」勾选项控制手动隐藏并持久化到应用配置目录 `ball-visibility`；「退出」结束进程；单实例；release 首次启动启用开机自启（注册当前 exe + `--autostart`），debug 构建跳过；带 `--autostart` 启动时主窗口隐藏。
- 测试：桌面端逻辑用 Vitest 单测（`tests/unit/desktop-*.spec.ts`、`tests/unit/ball-window.spec.ts`，jsdom 下不加载 Tauri API），Rust 单测覆盖托盘偏好存取与手动隐藏优先级；原生托盘/自启/拖动/焦点等需手工验收。`eslint.config.js` 忽略 `src-tauri/target` 与 `src-tauri/gen`。

---

## 13. 性能预算

- 首屏 JS（gzip）目标 < 700KB；Element Plus 用按需引入。
- 500 节点内拖拽/缩放保持流畅；单空间硬上限 2000 节点。
- 结构同步 600ms 防抖；一次同步最多 1 个 RPC。
- 无每秒渲染、无每秒请求。
- 复盘页单日记录量 < 2000 时前端聚合无压力。

---

## 14. 后续演进（不在 MVP）

- Supabase Realtime 实时同步。
- 离线查看/编辑与冲突合并。
- JSON 导入与恢复。
- 周/月统计、图表库、任务搜索、标签、优先级。
- 多项目/团队协作。
