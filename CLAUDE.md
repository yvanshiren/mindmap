# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## 项目概览

单人使用的任务树与时间追踪工具：Vue 3 SPA + Mind Elixir 画布 + Supabase（Auth / Postgres / RLS / RPC）。业务逻辑全在浏览器，Supabase 负责身份、数据、权限与事务，没有自建服务端。

当前进度：P0–P5 已完成（认证、任务空间、结构编辑、工作记录、待办），并完成工作台浮层布局重构。快速收集与收件箱已合并为「待办」（`/todo`，`/inbox` 重定向）；P6 每日复盘与导出、P7 PWA 尚未实现；`/review` 与 `/settings` 仍是占位页。

文档是决策源：

- `PRD.txt` — 产品需求
- `docs/TDD.md` — 技术设计与数据流
- `docs/migrations-design.md` — 表、RLS、RPC 设计
- `docs/PLAN.md` — 分阶段计划
- `docs/adr/` — 架构决策（结构同步、软删除、固定时区、单远程库、容器状态推导、暂停语义、浮层布局、待办合并）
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
```

单个测试：

```bash
npm test -- tests/unit/structure-sync.spec.ts
npx vitest run tests/unit/layout.spec.ts
npx playwright test tests/e2e/auth.spec.ts
npx playwright test tests/e2e/auth.spec.ts -g "登录进入工作台"
```

测试配置：`vitest.config.ts` 排除 `tests/integration` 与 `tests/e2e`；`vitest.integration.config.ts` 只跑 `tests/integration/**/*.spec.ts`、串行执行；`playwright.config.ts` 使用 `channel: 'chrome'`、单 worker。

Windows 注意：`package.json` 的 Vitest 脚本带 `--root .`。Vitest 5 在盘符大小写不一致（`d:` vs `D:`）时会报 `Cannot read properties of undefined (reading 'config')`，`--root .` 可规避；`vitest.config.ts` 里的 `resolve.dedupe: ['pinia', 'vue']` 保证 store 测试只加载一份 Pinia，否则会报 `no active Pinia`。不要移除这两处。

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
- 工作台（`/workspace`）左侧 64px 图标栏常驻，内容栏与详情面板是浮层，画布宿主恒为「视口 − 64px」；切换浮层不得重建 Mind Elixir 或改变缩放/平移/选中。`/todo` 的待办列表在内容栏、详情在主区域；`/inbox` 重定向到 `/todo`；`/review`、`/settings` 无内容栏。
- `MindMapCanvas.vue` 是唯一直接持有 Mind Elixir 实例的组件。实例必须放在 `shallowRef` + `markRaw()` 中，绝不放进深层响应式对象；切换空间或卸载时 `destroy()` 并清理监听/定时器。
- 组件与 API 自动导入由 `unplugin-auto-import` / `unplugin-vue-components` 处理，`src/auto-imports.d.ts`、`src/components.d.ts` 是生成文件，不要手改。Element Plus 样式按需引入。
- `utils/` 保持纯函数、不依赖 Vue/Pinia，方便单测。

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

## 风格约束

- Prettier 配置在 `.prettierrc.json`；ESLint 只做 lint，不做格式检查。
- 语言：代码标识符英文，界面文案与文档中文。
- 不使用装饰性动效；交互与视觉按 `DESIGN.md`（状态色环、两列侧栏、可调宽度）。
