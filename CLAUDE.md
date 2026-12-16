# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## 项目概览

单人使用的任务树与时间追踪工具：Vue 3 SPA + Mind Elixir 画布 + Supabase（Auth / Postgres / RLS / RPC）。业务逻辑全在浏览器，Supabase 负责身份、数据、权限与事务，没有自建服务端。

当前进度：P0–P5 已完成（认证、任务空间、结构编辑、工作记录、待办），并完成工作台浮层布局重构。快速收集与收件箱已合并为「待办」（`/todo`，`/inbox` 重定向）；桌面端已提供 Tauri 2 壳与悬浮球（ADR-0009）；P6 每日复盘与导出、P7 PWA 尚未实现；`/review` 与 `/settings` 仍是占位页。

文档是决策源：

- `PRD.txt` — 产品需求
- `docs/TDD.md` — 技术设计与数据流
- `docs/migrations-design.md` — 表、RLS、RPC 设计
- `docs/PLAN.md` — 分阶段计划
- `docs/adr/` — 架构决策（结构同步、软删除、固定时区、单远程库、容器状态推导、暂停语义、浮层布局、待办合并、桌面端与悬浮球）
- `DESIGN.md` — 设计 token 与工作台布局
- `CONTEXT.md` — 领域词汇；命名/文案优先使用其中的术语（任务空间、任务节点、工作记录、待办…），并避开列出的 Avoid 词

修改 Schema 或关键规则时，先更新 `docs/` 或新增 ADR，再写 migration。

## 常用命令

```bash
npm install
npm run dev              # http://localhost:5173
npm run build            # vue-tsc -b && vite build，产物 dist/
npm run lint
npm test                 # Vitest 单元测试（jsdom，不访问网络）
npm run test:integration # 真实远程 Supabase 集成测试
npm run test:e2e         # Playwright，自动启动 dev server，使用本机 Chrome
npm run desktop:dev      # Tauri 2 开发窗口（自动启动 npm run dev）
npm run desktop:build    # 前端构建 + Rust release + NSIS 安装包
```

单个测试：

```bash
npm test -- tests/unit/structure-sync.spec.ts
npx vitest run tests/unit/layout.spec.ts
npx playwright test tests/e2e/auth.spec.ts
npx playwright test tests/e2e/auth.spec.ts -g "登录进入工作台"
```

测试配置：`vitest.config.ts` 排除 `tests/integration` 与 `tests/e2e`；`vitest.integration.config.ts` 只跑 `tests/integration/**/*.spec.ts`、串行执行；`playwright.config.ts` 使用 `channel: 'chrome'`、单 worker。

Windows 注意：`package.json` 的 Vitest 脚本带 `--root .`。Vitest 5 在盘符大小写不一致（`d:` vs `D:`）时会报 `Cannot read properties of undefined (reading 'config')`，`--root .` 可规避；`vitest.config.ts` 里的 `resolve.dedupe: ['pinia', 'vue']` 保证 store 测试只加载一份 Pinia，否则会报 `no active Pinia`。不要移除这两处。Rust 工具链默认可能不在 Git Bash 的 PATH 中，执行 Tauri/Cargo 命令前先 `export PATH="$HOME/.cargo/bin:$PATH"`；`eslint.config.js` 已忽略 `src-tauri/target` 与 `src-tauri/gen`，否则生成的 `__global-api-script.js` 会让 `npm run lint` 失败。

## 本地配置（不在 git 中）

仓库只包含 `.env.example`。新机器拉取后必须补齐：

1. `.env.local`

   ```bash
   VITE_SUPABASE_URL=https://hfyhpdwtxkafrdupwnex.supabase.co
   VITE_SUPABASE_ANON_KEY=<anon key>
   ```

2. `.env.test.local`（集成测试与 E2E 使用）

   ```bash
   SUPABASE_URL=https://hfyhpdwtxkafrdupwnex.supabase.co
   SUPABASE_ANON_KEY=<anon key>
   SUPABASE_SERVICE_ROLE_KEY=<service_role key>
   ```

3. Supabase CLI 状态：执行 `npx supabase login` 与
   `npx supabase link --project-ref hfyhpdwtxkafrdupwnex`。CLI 凭据在用户目录，链接状态在 `supabase/.temp/`，两者都被 gitignore。

4. `node_modules/`、`dist/`、测试产物同样被忽略，用 `npm install` 与构建命令重建。

密钥从 Supabase Dashboard → Project Settings → API 获取。仅 `VITE_*` 进入前端，且前端只能使用 anon key；`service_role` 只允许出现在 `.env.test.local` / 测试脚本中，不能进入前端 bundle。`src/services/supabase.ts` 在首次调用时惰性创建 client，缺少变量会抛错；未配置时占位页仍可启动。

测试保护：`scripts/test-guard.ts` 断言 URL 必须指向 `hfyhpdwtxkafrdupwnex`，且只允许操作 `itest+` 前缀邮箱；集成/E2E 用 service_role 创建并级联删除测试用户。**禁止 truncate 全表，禁止在有真实数据后 `supabase db reset`。** E2E 在缺少 `.env.local` 或 `.env.test.local` 时会 skip 并报告原因。

## Supabase / 数据库

```bash
npx supabase login
npx supabase link --project-ref hfyhpdwtxkafrdupwnex
npx supabase db push --remote --yes
npx supabase gen types typescript --linked > src/types/db.ts
```

- 只有一个远程项目 `mindmap-dev`（ADR-0004），不使用 Docker 本地栈。测试与真实数据同库，因此必须遵守上面的测试账号隔离。
- `db push` 默认指向本地，推远程必须显式 `--remote`；非交互环境加 `--yes`。
- Migration 只前滚、不改已应用文件；有新变更就新增文件。`src/types/db.ts` 由生成命令覆盖，保持 UTF-8。
- 关键不变量由数据库保证：每人最多一条活动工作记录（部分唯一索引）、每空间恰好一个根、树无环、工作记录时间不可篡改、任务/记录必须同用户。

### 写入路径

- `tasks`、`work_sessions`：普通 JWT 只读，所有写操作必须走 RPC（RLS 没有对应写策略）。
- `task_maps`：创建/删除走 RPC；改名与布局 `layout` 允许直接 PostgREST update。
- `inbox_items`：CRUD 可直写；转任务走 `convert_inbox_items`（插入现有空间）或 `convert_inbox_item_to_new_map`（单条新建空间）。
- `user_settings`：直接 update timezone。
- 只有 `src/services/` 调用 supabase-js；组件不直接写 SQL/RPC。

核心 RPC：`create_task_map`、`delete_task_map`、`sync_map_structure`、`start_work_session`、`pause_active_session`、`set_task_status`、`update_session_note`、`delete_work_session`、`convert_inbox_items`、`convert_inbox_item_to_new_map`。

## 前端架构

```text
views -> stores -> services -> supabase-js
           |
           +-> composables（useStructureSync 等）
components/mindmap/MindMapCanvas.vue -> Mind Elixir 实例
```

- Pinia store 按领域拆分：`auth`、`maps`、`tasks`、`session`、`inbox`、`ui`。`views` 不直接调用 services 或 supabase。
- 工作台（`/workspace`）左侧 64px 图标栏常驻，内容栏与详情面板是浮层，画布宿主恒为「视口 − 64px」；切换浮层不得重建 Mind Elixir 或改变缩放/平移/选中。点击画布空白处收起详情面板，点击节点重新展开；画布首次渲染前与所选节点工作记录返回前显示加载指示，不闪现 `0` / `<1 分钟`。`/todo` 的待办列表在内容栏、详情在主区域；`/inbox` 重定向到 `/todo`；`/review`、`/settings` 无内容栏。
- `MindMapCanvas.vue` 是唯一直接持有 Mind Elixir 实例的组件。实例必须放在 `shallowRef` + `markRaw()` 中，绝不放进深层响应式对象；切换空间或卸载时 `destroy()` 并清理监听/定时器。
- 组件与 API 自动导入由 `unplugin-auto-import` / `unplugin-vue-components` 处理，`src/auto-imports.d.ts`、`src/components.d.ts` 是生成文件，不要手改。Element Plus 样式按需引入。
- `utils/` 保持纯函数、不依赖 Vue/Pinia，方便单测。

### 桌面端（Tauri 2）

```text
src-tauri/（Rust 壳）
src/desktop/（tauri.ts、ballState.ts、visibility.ts、ballGeometry.ts、ballTransition.ts、DesktopBallBridge.vue、BallWindow.vue）
```

- `src-tauri/src/lib.rs` 在 setup 中按 `tauri.conf.json`（`create: false`）创建主窗口 `main`（最小 640×480，先隐藏并按目标显示器 `workArea` 物理像素显式居中后再显示，`--autostart` 隐藏启动在首次显示前重新居中）；`ball` 窗口加载 `index.html?window=ball`。主窗口使用 `transparent: true` + `backgroundColor: #f6f7f8`，且 `html`/`body`/`#app` 始终绘制不透明 `--bg` 背景，避免 Windows WebView2 调整尺寸时的黑/白残影；保留原生装饰、阴影与不透明观感，不要启用 `noRedirectionBitmap`。悬浮球窗口保持透明，`main.ts` 在球模式下将 `html`/`body`/`#app` 背景重置为透明。托盘菜单为「打开 MindMap / 显示悬浮球（勾选项，默认勾选）/ 开机自启 / 退出」，关闭主窗口只隐藏到托盘，单实例重复启动唤起主窗口；release 首次启动默认写开机自启（debug 跳过），`--autostart` 启动时主窗口隐藏。`显示悬浮球` 偏好写入应用配置目录 `ball-visibility` 文件（`enabled` / `hidden`，默认启用），启动时读取并同步托盘勾选；取消勾选立即用隐藏路径隐藏球窗并持久化，重新勾选只恢复自动规则，不直接显示球。
- 悬浮球显示规则：存在活动工作记录或主窗口桥接跟踪的暂停任务、用户未从托盘手动隐藏，且主窗口不满足「可见 + 聚焦 + 未最小化」。主窗口 `App.vue` 仅在 Tauri（`isTauriDesktop()`）挂载 `DesktopBallBridge`，跨路由常驻；桥接启动时调用命令 `is_ball_visibility_enabled` 读取手动偏好，并监听 Rust 托盘切换事件 `ball-visibility-preference`（布尔，true=启用）；Rust 的 `set_ball_visible` 也校验偏好，手动隐藏时忽略 `visible: true`（仍可隐藏），偏好变化后桥接强制重同步一次可见性。主→球事件 `ball-state` / `ball-notice`（`BallState` 含 `mode: 'idle' | 'active' | 'paused'`、`taskId`、`taskTitle`、`startedAt`、`endedAt`、`elapsedMs`、`serverOffsetMs`），球→主 `ball-request-state` / `ball-pause` / `ball-resume`（`ball-pause`/`ball-resume` 载荷 `{ taskId }`）。暂停走 `sessionStore.pause()`（RPC 语义不变，叶子置为已暂缓），成功后暂停态由桥接内存保存并继续显示球；点击「开始」经 `sessionStore.start({ id, title })` 在同一任务上恢复记录，成功后清除暂停态。暂停态也跟踪主界面暂停（观察 store 的 `lastEndedSession`），并在主界面开始其他任务、任务完成/删除/置为待处理、其他设备出现活动记录时清除；服务端刷新（启动/60s 轮询/聚焦/可见性/球请求）校验暂停任务仍存在且状态为 `on_hold`/`in_progress`，否则清除。暂停态只在主窗口进程内有效，不持久化，重启丢失。`BallWindow` 在浏览器/jsdom 中不挂载；不要绕过 `src/desktop/tauri.ts` 直接在组件里 import Tauri API（保持浏览器不报错、便于单测）。
- 卡片时长只在打开时计算一次并冻结，是「无秒表」的唯一 UI 例外；不做每秒刷新。活动态圆球 `--status-doing` 蓝色、按钮「暂停」；暂停态圆球 `--status-hold` 黄色、按钮「开始」，暂停后卡片保持展开、按钮即时切换，时长固定为刚结束记录的实际时长（暂停时冻结）；不提供打开主界面，暂停态无空闲动画。
- 位置/尺寸/clamp 用物理像素，按目标显示器 `scaleFactor` 把 64×64 / 260×150 逻辑尺寸换算为物理值，再经 `PhysicalPosition` / `PhysicalSize` 设置，避免混合 DPI 多显示器错位；位置存 localStorage `mindmap.ball.position`。Windows 显示球窗用 `SW_SHOWNOACTIVATE`，不得用会抢焦点的 `show()`。卡片展开 160ms、收起 140ms（缩放+淡入淡出，从圆球位置展开，收起淡出结束后再收缩窗口），静止态无动画；时长常量在 `ballTransition.ts` 与 `BallWindow.vue` CSS 中保持同步。状态刷新前比较活动记录与 `BallState`，相同则不重写 store、不重复派发。
- 主窗口每 60s 轮询活动记录，并在焦点/可见性变化与球请求状态时刷新；不接 Realtime。Windows 忽略 `BackgroundThrottlingPolicy::Disabled`，隐藏时轮询可能被节流，但事件与暂停/开始不依赖定时器。独立事件监听器/定时器必须在卸载时清理。
- 测试：`tests/unit/desktop-*.spec.ts`、`tests/unit/ball-window.spec.ts`；Rust 单测覆盖托盘偏好存取与手动隐藏优先级；原生托盘/自启/拖动等需手工验收。安装包输出 `src-tauri/target/release/bundle/nsis/`（未签名 NSIS，currentUser）。

### 结构编辑（最容易改错的部分）

- 画布变化后 600ms 防抖，把整棵树按 `mexId` 扁平化成快照，与上次 hash 比较，不同才调用 `sync_map_structure(mapId, baseRevision, nodes)`。
- `mexId` 是 Mind Elixir 节点身份，移动/改名不变；数据库另有 UUID `id`。不要用数组下标做身份。
- `task_maps.revision` 是乐观锁。冲突抛 `REVISION_CONFLICT`：停止自动保存、提示刷新、可复制本地快照；不自动合并、不强制覆盖。
- Mind Elixir 不广播 undo/redo，所以 `operation`、容器 `keydown`（Ctrl/Cmd+Z 等）、`pointerup` 后都要安排一次快照检查。
- 只同步结构字段（`mexId/parentMexId/title/sortOrder`）；状态、时间、备注不进入快照。
- 空白标题阻止保存；快照中缺失的节点软删除，同 `mexId` 再次出现时复活。
- 撤销/重做、多标签、多设备都最终以整树快照为准。

### 状态与时间语义

- 叶子任务状态手动设置；容器任务状态由子任务推导（ADR-0005），服务端在相关 RPC 内重算并返回 `affectedTasks`，客户端原地合并，不整树 reload。
- 暂停 = 结束当前工作记录并把叶子任务置为「已暂缓」（ADR-0006）；开始 = 置为进行中；完成/暂缓会结束活动记录。
- 没有秒表：数据库只存 `started_at` / `ended_at`，页面不按秒刷新。时长按 server_now 校准后计算，活动记录按查询时刻计。
- 统计时区来自 `user_settings.timezone`，默认 `Asia/Shanghai`；日期划分、展示、跨午夜拆分都用它，不用设备时区。
- 跨标签页用 `BroadcastChannel('mindmap')` 广播；多设备不接 Realtime，靠 `focus` / `visibilitychange` 刷新活动记录与任务树。

## 部署

Cloudflare Workers 静态资源：构建命令 `npm run build`，输出 `dist`，平台负责 SPA 回退（不再使用 `_redirects`）。生产环境变量只需 `VITE_SUPABASE_URL`、`VITE_SUPABASE_ANON_KEY`。

桌面端：`npm run desktop:build` 生成 `src-tauri/target/release/bundle/nsis/` 下的 NSIS 安装包（当前用户安装、未签名），前端环境变量在构建时从 `.env.local` 注入。

## 风格约束

- Prettier 配置在 `.prettierrc.json`；ESLint 只做 lint，不做格式检查。
- 语言：代码标识符英文，界面文案与文档中文。
- 不使用装饰性动效；交互与视觉按 `DESIGN.md`（状态色环、两列侧栏、可调宽度）。
