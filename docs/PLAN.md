# 分阶段开发计划

**项目**：MindMap — 个人任务树与时间追踪
**版本**：V1.0
**日期**：2026-12-06
**依据**：PRD v1.2、`docs/TDD.md`、`docs/migrations-design.md`、ADR-0001 ~ ADR-0004

---

## 0. 2026-12-16 变更记录

- 新增 Tauri 2 桌面端壳（`src-tauri/`）：主窗口关闭到托盘、单实例、托盘菜单（打开 MindMap / 显示悬浮球 / 开机自启 / 退出）、release 首次启动默认开机自启、`--autostart` 隐藏启动、悬浮球手动隐藏偏好持久化；复用同一 Vue 应用与 Supabase 账号，不改数据库（ADR-0009）。
- 新增桌面悬浮球（`src/desktop/`）：存在活动工作记录或已跟踪的暂停任务且主窗口不在前台时显示置顶透明小圆球；点击展开卡片，显示任务标题与冻结的已记录时长，活动态可暂停，暂停后保持显示并切换为「开始」（蓝色活动/黄色暂停，暂停态仅进程内内存保存）；拖动跨显示器并按物理像素记忆位置；主窗口每 60s 轮询并通过事件与球同步，不使用 Realtime。
- 桌面端命令：`npm run desktop:dev`、`npm run desktop:build`（Windows NSIS，产物 `src-tauri/target/release/bundle/nsis/`，未签名）。
- P6 每日复盘与导出、P7 PWA 仍未完成。

---

## 0.1 2026-12-10 变更记录

- 工作台改为常驻 64px 图标栏 + 浮层内容栏/详情面板；`/workspace` 画布宿主宽度恒为「视口 − 64px」，切换浮层不重建 Mind Elixir、不改变缩放/平移/选中（ADR-0007）。
- 快速收集与收件箱合并为「待办」：图标栏入口与 `/todo` 页面，`/inbox` 重定向到 `/todo`；列表在侧栏内容栏，选中条目详情在主区域；支持「插入现有空间」与「新建任务空间」；已转化条目折叠在列表底部（ADR-0008）。
- 新增 RPC `convert_inbox_item_to_new_map` 与迁移 `20261210000100_inbox_new_map.sql`，用于单条待办新建任务空间。
- P6 每日复盘与导出、P7 PWA 仍未完成。

---

## 1. 总原则

1. **先库后界面**：Schema、RLS、RPC 先跑通并测试，再写页面。
2. **每阶段可验收**：每个阶段有明确的退出条件，不满足不进入下一阶段。
3. **只前滚**：`mindmap-dev` 是日常使用库，migration 只增不改；有真实数据后禁止 reset。
4. **关键规则在数据库**：单活动记录、单根、无环、时间不可篡改、用户隔离，不能只靠前端按钮。
5. **每阶段结束**：`npm run test` + `npm run build` 通过 → commit → push（Cloudflare Pages 预览）。
6. **文档同步**：决策变更先改 `docs/` 与 ADR，再改代码。

---

## 2. 阶段总览

| 阶段 | 内容 | 预估 | 依赖 |
|---|---|---|---|
| P0 | 工程骨架与工具链 | 0.5 天 | 无 |
| P1 | 数据库、RLS、RPC | 1.5 天 | P0 |
| P2 | 认证与应用外壳 | 1 天 | P1 |
| P3 | 任务空间与思维导图 | 2 天 | P2 |
| P4 | 工作记录与状态联动 | 1 天 | P3 |
| P5 | 快速收集与收件箱 | 0.75 天 | P4 |
| P6 | 每日复盘与导出 | 1.25 天 | P5 |
| P7 | PWA 与 Cloudflare Pages | 0.5 天 | P6 |
| P8 | 加固、E2E、验收 | 1 天 | P7 |

合计约 **9.5 个工作日**（按个人 + AI 协作估算，含 20% 缓冲约 11–12 天）。

---

## 3. P0：工程骨架与工具链（0.5 天）

### 任务

- 用 Vite 官方 Vue + TS 模板初始化到临时目录，再合并进仓库，避免覆盖 `PRD.txt` 与 `docs/`。
- 安装依赖：
  - 运行时：`vue`、`vue-router`、`pinia`、`element-plus`、`mind-elixir`、`@supabase/supabase-js`、`dayjs`
  - 开发：`vite`、`@vitejs/plugin-vue`、`vue-tsc`、`vitest`、`@vue/test-utils`、`jsdom`、`playwright`、`eslint`、`prettier`、`supabase`、`vite-plugin-pwa`
- 配置：
  - `vite.config.ts`：Vue、路径别名 `@`（PWA 插件仅安装依赖，manifest/SW 配置留到 P7）
  - Element Plus 按需引入（`unplugin-vue-components` + `unplugin-auto-import`）
  - `src/main.ts`、`src/App.vue`、空路由
  - `.env.example`：`VITE_SUPABASE_URL`、`VITE_SUPABASE_ANON_KEY`
  - `public/_redirects`：`/* /index.html 200`
  - `vitest.config.ts`、`playwright.config.ts`
- 更新 `README.md`：安装、启动、测试、构建、部署、Supabase 配置。
- 首次 commit + push，触发 Cloudflare Pages 首次成功构建。

### 退出条件

- `npm run dev` 打开占位页。
- `npm run build` 成功，`dist/index.html` 存在。
- `npm run test` 能跑一个示例单测。
- Cloudflare Pages 构建成功（此时还没有业务功能）。

---

## 4. P1：数据库、RLS、RPC（1.5 天）

### 任务

- 按 `docs/migrations-design.md` 写 9 个 migration 文件。
- `npx supabase link --project-ref <mindmap-dev-ref>` → `npx supabase db push`。
- `npx supabase gen types typescript --linked > src/types/db.ts`。
- 写集成测试：
  - 两个测试用户（service_role 创建）
  - RLS 越权读取/写入
  - 单活动记录、切换、幂等
  - 状态联动（完成/暂缓停表）
  - 软删除保留历史记录
  - revision 冲突、环、双根、节点上限
  - 收件箱批量转化
- 写 `scripts/test-guard.ts`：断言 project ref、禁止 truncate/reset。

### 退出条件

- 所有 migration 推送成功。
- 结构验证 SQL（migrations-design §8.2）全部通过。
- 集成测试全绿。
- 手工用两个账号验证：A 看不到 B 的任何数据。

---

## 5. P2：认证与应用外壳（1 天）

### 任务

- `auth` store：`init`、`signUp`、`signIn`、`signOut`、会话恢复。
- `LoginView.vue`：邮箱 + 密码，注册/登录切换，错误提示。
- 路由守卫：未登录跳 `/login`，登录后回跳原地址。
- `AppShell.vue`：左侧栏 + 中间内容 + 右侧详情面板（可折叠）。
- `Sidebar.vue`：Logo、任务空间列表、新建空间、快速收集入口、收件箱、每日复盘、设置、账号菜单。
- Supabase Auth 设置：Site URL、Redirect URLs；个人使用关闭邮箱确认。
- `ui` store：侧栏/详情面板折叠、全局提示。

### 退出条件

- 注册 → 登录 → 刷新仍登录 → 退出 → 无法访问受保护页面。
- 未登录直接访问 `/workspace` 被重定向。
- 两个账号登录互不影响。

---

## 6. P3：任务空间与思维导图（2 天）

### 任务

- `maps` service/store：列表、创建（RPC）、改名（直写）、删除（RPC + 输入名称确认）。
- `tasks` service/store：按 map 加载、按 parent 组装树、选中节点。
- `MindMapCanvas.vue`：
  - Mind Elixir 初始化/销毁（`shallowRef` + `markRaw`）
  - 数据库树 → Mind Elixir 数据
  - 选中节点事件
  - 折叠/缩放/平移
- `useStructureSync.ts`：
  - 600ms 防抖 + 快照 hash
  - `operation` / `keydown` / `pointerup` 三类触发
  - `sync_map_structure` 调用
  - `REVISION_CONFLICT` 弹窗与重载
  - `SaveStatus` 状态机
- `TaskDetail.vue` 骨架：名称、状态、占位的时间区域。
- 删除提示：有子节点时提示「将一并移除 N 个子任务」。
- 根任务按钮禁用删除。

### 退出条件

- 新建空间自动出现根节点。
- 新增/改名/拖拽换父/换序/删除，刷新后结构不变。
- 撤销/重做后刷新，数据库与画布一致。
- 模拟旧 revision 提交 → 出现冲突提示并重载。
- 两个浏览器窗口同时编辑同一空间 → 后保存者收到冲突提示。

---

## 7. P4：工作记录与状态联动（1 天）

### 任务

- `session` service/store：`start`、`pause`、`refresh`、`serverOffset`。
- `workSessions` service：历史记录查询、备注更新、删除。
- `StartPauseButton`、`ActiveBadge`：节点与详情面板的「记录中」状态。
- `TaskStatusSelect`：四状态切换，调用 `set_task_status`。
- `WorkSessionList`：开始/结束/时长/备注；编辑备注；删除需确认。
- 累计耗时：加载、切换任务、开始/暂停后重算（无秒表）。
- 多标签页：`BroadcastChannel`；`visibilitychange` / `focus` 刷新。
- 错误处理：开始/暂停失败回滚乐观 UI。

### 退出条件

- PRD §9.3 时间追踪测试全部通过。
- 重复点击开始不产生第二条记录。
- 切换任务自动结束旧记录。
- 标记完成/暂缓自动结束记录；暂停不改状态。
- 刷新/重开浏览器恢复「记录中」状态。
- 两台设备同时开始不同任务，数据库始终只有一条活动记录。

---

## 8. P5：快速收集与收件箱（0.75 天）

### 任务

- `QuickCaptureDialog`：全局 Ctrl/Cmd+K、Enter 提交、Esc 取消、提交后清空。
- `inbox` service/store：列表、编辑内容、删除。
- `TodoView.vue`：待整理/已转化分组，批量选择。
- `ConvertDialog`：选择任务空间 + 父节点（树选择器）→ `convert_inbox_items`。
- 转化后若当前空间是目标空间，刷新任务树。

### 退出条件

- PRD §9.2 快速收集测试全部通过。
- 连续提交多条、编辑、删除、批量转化均正常。
- 重复转化同一批条目被拒绝并提示。
---

## 9. P6：每日复盘与导出（1.25 天）

### 任务

- `utils/time.ts`：`dayRange`、`clipSession`、`splitSessionByDay`、`formatDuration`。
- `stats` service：按统计时区查当日工作记录、完成/新增任务、收件箱、未完成任务。
- `DailyReviewView.vue`：
  - 日期选择（统计时区）
  - 概览卡片：专注时长、完成任务数、有记录任务数、新增任务数、新增收集数
  - 任务耗时排行（CSS 条形图）
  - 当日工作记录列表
  - 未完成任务列表（跨空间，标注空间名）
  - 当日收件箱
- 导出：
  - Markdown（PRD 模板）
  - CSV（BOM、按日拆分、同记录 ID）
  - JSON（schemaVersion、maps/tasks/sessions/inbox/settings）
- 单元测试：跨午夜、DST、空数据、CSV 转义。

### 退出条件

- PRD §9.5 每日复盘测试全部通过。
- 23:30–00:40 的记录：两天各显示正确分钟数，相加等于 70。
- 三种导出可打开、字段完整、CSV 在 Excel 中不乱码。
- 已删除任务仍出现在历史统计，并标注「已删除」。

---

## 10. P7：PWA 与 Cloudflare Pages（0.5 天）

### 任务

- `vite-plugin-pwa`：manifest、图标 192/512、`registerType: 'prompt'`。
- Service Worker：只缓存同源外壳；Supabase 请求不缓存。
- 离线打开：显示「离线，无法加载数据」，不显示缓存业务数据。
- Cloudflare Pages：
  - 连接 GitHub 仓库
  - 构建命令 `npm run build`，输出 `dist`
  - `NODE_VERSION=24`
  - 环境变量 `VITE_SUPABASE_URL`、`VITE_SUPABASE_ANON_KEY`
- Supabase Auth：Site URL、Redirect URLs 加入 Pages 域名。
- README 增加部署与保活说明。

### 退出条件

- 两个不同设备打开同一个 Pages 域名，登录同一账号，数据一致。
- Windows Chrome/Edge 可安装为独立窗口应用。
- 断网打开：应用外壳可见，明确提示无法加载数据。
- 新版本发布后出现更新提示，不强制打断编辑。

---

## 11. P8：加固、E2E 与验收（1 天）

### 任务

- Playwright E2E 覆盖核心闭环：
  1. 注册/登录/退出
  2. 建空间 → 建三级节点 → 拖拽 → 刷新
  3. 开始 A → 暂停 → 重新开始 → 切换 B
  4. 刷新恢复活动状态
  5. 快速收集 → 收件箱 → 转化
  6. 复盘页数字与导出
- 边界用例：
  - 重复点击开始
  - 两台设备同时开始
  - 旧 revision 提交
  - 删除有活动记录的任务
  - 跨午夜统计
  - 网络失败提示
- 性能检查：500 节点拖拽、首屏体积。
- 对照 PRD §9 与 §11 逐项验收。
- 更新 README、`docs/01-prd-review.md` 的风险状态。

### 退出条件

- PRD §11 的 15 条完成标准全部满足。
- PRD §9 的 6 组验收测试全部通过。
- E2E 与集成测试全绿。
- Cloudflare Pages 生产构建成功。
- 无已知 P0/P1 缺陷。

---

## 12. 风险与应对

| 风险 | 影响 | 应对 | 触发点 |
|---|---|---|---|
| Mind Elixir 撤销不触发事件 | 撤销后数据库不同步 | `keydown` + `pointerup` + 快照 hash；仍不行则加 MutationObserver | P3 首日 |
| Mind Elixir 实例被 Vue 代理破坏 | 画布异常/性能差 | `shallowRef` + `markRaw` + 单组件持有 | P3 |
| Element Plus 体积过大 | 首屏慢 | 按需引入，构建后检查体积 | P0/P8 |
| `_redirects` 缺失 | 刷新子路由 404 | `public/_redirects` 纳入 P0 | P7 |
| 单项目测试污染真实数据 | 数据丢失 | 测试账号隔离 + project ref 断言 + 禁止 truncate | P1 |
| 免费项目 7 天暂停 | 打开时不可用 | README 说明，Dashboard 恢复 | 上线后 |
| 邮箱确认/内置 SMTP 限流 | 注册收不到邮件 | 个人使用关闭邮箱确认 | P2 |
| 跨午夜/时区错误 | 统计偏差 | 单测覆盖 Asia/Shanghai 与 DST 时区 | P6 |
| 客户端时钟偏差 | 时长偏差 | 服务端 `started_at` + `server_now` 偏移 | P4 |
| PWA 缓存旧版本 | 功能不一致 | prompt 更新 + 版本化缓存 | P7 |
| 整树同步体积 | 保存慢 | 2000 节点上限 + 600ms 防抖 | P3 |

---

## 13. 里程碑

| 里程碑 | 标志 | 对应阶段 |
|---|---|---|
| M0 | 仓库可构建、Pages 首次构建成功 | P0 |
| M1 | 数据库 + 认证可用，双账号隔离验证通过 | P1–P2 |
| M2 | 任务树可编辑并持久化，冲突可处理 | P3 |
| M3 | 开始/暂停/切换/恢复正确 | P4 |
| M4 | 收件箱与每日复盘闭环 | P5–P6 |
| M5 | PWA 上线，PRD 验收通过 | P7–P8 |

---

## 14. 完成定义（DoD）

### 产品验收（PRD §11）

1. 注册、登录、退出。
2. 多个任务空间。
3. 多级任务树。
4. 快速收集。
5. 收集转任务。
6. 按钮记录开始/结束时间。
7. 开始新任务自动暂停旧任务。
8. 累计耗时正确。
9. 刷新/重开恢复数据与活动状态。
10. 跨设备同账号数据一致。
11. 每日统计。
12. Markdown/CSV/JSON 导出。
13. 用户数据隔离。
14. PWA 可安装。
15. 核心验收测试通过。

### 技术门槛

- `npm run test` 全绿（单测 + 集成）。
- `npm run build` 无错误。
- E2E 主流程通过。
- 无 service_role 出现在前端产物。
- 所有 migration 已推送，结构验证 SQL 通过。
- README 可让新环境在 10 分钟内跑起来。

---

## 15. 明确不在本计划内

- 离线编辑与离线数据缓存。
- JSON 导入/恢复。
- 实时协同、Realtime。
- 周/月统计、图表库、搜索、标签、优先级。
- AI 复盘与任务拆解。
- 团队/共享。

这些属于 P1/P2 后续迭代，不阻塞 MVP。

---

## 16. 执行方式

设计已确认后：

1. 从 **P0** 开始，一次只做一个阶段。
2. 每个阶段结束提交并推送，Cloudflare Pages 自动构建预览。
3. 阶段退出条件不满足，不进入下一阶段。
4. 任何 Schema 或规则变更，先更新 `docs/` 与 ADR，再写 migration。

**当前状态：等待你确认「开始编码」。**
