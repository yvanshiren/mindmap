# PRD 评审：个人任务树与时间追踪工具

> 输入：`PRD.txt` V1.0（998 行）
> 阶段：设计前置评审（对应你提出的第 1 步）
> 日期：2026-12-05
> 结论：需求主体可落地；有 10 处需求冲突/语义空洞、15 项技术风险需要先裁定，再冻结 TDD。
> **变更记录**：2026-12-06 按用户要求删除实时计时显示（PRD v1.1）；所有时长仍由开始/结束时间相减计算，页面不维护秒表。

## 1. 总体判断

产品闭环是清楚的：**任务空间 → 思维导图任务树 → 快速收集/收件箱 → 开始/暂停记录 → 每日复盘/导出**。单用户、单活动工作记录、云端优先同步这几个主轴没有歧义。技术选型（Vue 3 + Vite + Mind Elixir + Element Plus + Supabase）对 MVP 合理，个人数据量远低于免费计划上限。

真正阻塞设计的不是缺功能，而是三类问题：

1. **范围冲突**：PWA、JSON 恢复、离线能力在 PRD 不同章节归属不一致。
2. **数据模型缺口**：「今日完成任务数」没有 `completed_at`；任务删除对历史工作记录的影响未定义；时区口径会导致历史统计漂移。
3. **框架能力边界**：Mind Elixir 不广播 undo/redo，逐操作落库会与画布状态失配。

## 2. 已锁定、无需再确认的约束

- 单用户产品，不做团队、共享、协同编辑。
- 同一用户同一时刻最多一条未结束工作记录，以数据库唯一部分索引兜底，而不是只靠前端按钮。
- 开始/暂停切换必须原子化（Postgres 事务 / Supabase RPC）。
- 云端优先，不做离线编辑与冲突合并；网络失败必须显式提示。
- 不自建 Node/Java 后端；跨表写操作统一走 RPC，前端不直连多表写入。
- 时间统一 `TIMESTAMPTZ`（UTC 存储），展示按本地时区。
- 任务节点 ID 在移动、改名后保持不变。
- 第一版不接大模型。

## 3. 需求冲突与语义空洞（待裁定）

### C1 PWA 的版本归属

- §1.3 目标 10、§4.9 都把 PWA 安装列为第一阶段能力。
- §8 却把「PWA 桌面安装」放进 P1，§11 MVP 完成标准完全没提 PWA。
- 影响：构建配置、图标资产、部署 HTTPS、验收清单。
- 已确认：manifest + service worker（只缓存应用外壳）+ 图标进 MVP；**离线数据缓存与离线编辑不进 MVP**（P1）。无网络时明确提示无法加载数据，不展示缓存数据。

### C2 JSON「支持恢复」但没有导入功能

- §4.7 写「JSON：导出任务空间及其完整层级结构，支持后续备份和恢复」。
- §8 P0 只有「JSON 导出」，全文没有导入入口、页面或验收用例。
- 影响：导出格式是否需要 `schemaVersion`、ID 重映射规则。
- 已确认：V1 只做导出，文件带 `schemaVersion`、`exportedAt`、统计时区；不提供导入，「恢复」不作为 V1 验收项。

### C3 「今日完成任务数」没有数据来源

- §4.7 统计维度 2 要求「今日完成的任务数量」。
- §6.2 `tasks` 只有 `created_at / updated_at / status`，没有完成时间；`updated_at` 会被改名、排序覆盖，不能代替。
- 建议：`tasks` 增加 `completed_at TIMESTAMPTZ NULL`；进入 `completed` 时写入，离开时清空；统计按 `completed_at` 落在当日计数。

### C4 设备时区导致历史统计漂移

- §4.7 规则 2「按用户当前设备所在时区划分自然日」+ §4.5「数据库存 UTC」。
- 问题：同一批数据在出差改时区、或两台设备时区不同时，历史某天的「今日专注时长」会变化；跨午夜拆分也需要固定的日界定义。
- 选项：
  - A. 永远用设备当前时区动态计算：实现最简单，历史会漂移。
  - B. 用户设置固定时区（默认 `Asia/Shanghai`）：历史稳定，需 `user_settings.timezone`。
  - C. 每条工作记录固化开始时的时区/日界：最精确，复杂度最高。
- 已确认：B。新增 `user_settings.timezone`，默认 `Asia/Shanghai`；所有自然日边界与时间展示统一使用该时区，跨午夜按该时区 0 点拆分。修改时区会重新解释全部历史，设置页需提示。（ADR-0003）

### C5 删除任务/工作记录对历史统计的影响未定义

- §4.3 允许删除节点（有子节点时询问），§6.6 只写「必须明确处理其子节点和工作记录」。
- §4.5 允许删除「错误的工作记录」。
- 问题：硬删除任务并级联删除 `work_sessions` 后，过去日期的统计、导出会回溯性变化；这与「每日复盘」的账本属性冲突。
- 选项：
  - A. 硬删除 + 级联：实现最简单，历史不可追溯。
  - B. 任务软删除（`deleted_at`），会话保留，统计仍可显示任务名：历史稳定，但树查询、唯一约束、RLS 都要带过滤。
  - C. 删除前强制归档到「已归档空间」：中间方案，多一个空间概念。
- 已确认：B（软删除）。任务整棵子树软删除，工作记录保留并计入历史统计；删除整个任务空间仍是物理级联 + 输入空间名确认；「删除错误工作记录」保留为显式例外，删除时提示会改变历史统计。

### C6 任务状态与工作记录联动（已确认）

- §4.5 只规定：开始 B 时 B 若为「待处理」则转为「进行中」，A 保持「进行中」。
- §4.5 提到「任务完成后允许结束当前工作记录」，但没说标记完成是否自动结束。
- 未定义：`completed` / `on_hold` 任务能否开始记录；标记完成时若有活动记录怎么办。
- 已确认 A：开始记录时，待处理/已暂缓/已完成一律置为进行中；标记完成自动结束活动记录并写 `completed_at`；标记已暂缓自动结束活动记录但不写完成时间；暂停只结束记录、不改状态；完成不要求存在工作记录。（PRD v1.2 §4.5 状态联动规则）

### C7 撤销/重做与自动保存的持久化语义

- §4.3 要求撤销、重做、自动保存同时存在。
- Mind Elixir 的 undo 是内部数据栈，bus 只发 `operation`（插入/删除/编辑/移动），**不发 undo/redo 事件**（v6 文档）。
- 后果：逐操作写库时，用户按 Ctrl+Z 后数据库与画布不一致。
- 建议：结构编辑改为「防抖整树 diff + revision 乐观锁」，撤销后同样走 diff，天然一致。待 Q1 确认。

### C8 CSV 跨午夜记录的归属

- §4.7 统计要求跨午夜按日拆分；CSV 字段却是「工作记录」的开始、结束、时长。
- 问题：23:30–00:40 的记录导出到哪一天？时长 70 分钟还是拆成 30 + 40？
- 建议：按日拆分导出，增加「日期」「记录 ID」列，同一会话拆成两行；与统计口径一致，便于 Excel 汇总。待 Q5 确认。

### C9 排序值生成策略

- §4.3 要求拖拽调整顺序并同步 `sort_order`，§6.2 定义为 `INTEGER`。
- 问题：只改单个节点会产生重复排序值；整组重写会产生大量 `updated_at` 变更。
- 建议：MVP 用整数，移动时在同一 RPC 内重排该父节点下全部兄弟（单空间节点数受控，简单可靠）；不引入小数排序或词典序。待 Q6 确认。

### C10 「今日新增快速收集数量」口径

- §4.7 维度 5 未说明是否包含已转化、已删除条目。
- 建议：按 `inbox_items.created_at` 落在当日计数，包含已转化；已删除的自然不计。此项按建议执行，不单独提问。

## 4. 技术风险

| # | 风险 | 触发条件 | 缓解 |
|---|---|---|---|
| R1 | Mind Elixir 实例被 Vue 深层响应式代理破坏 | 用 `ref()` 保存实例 | 用 `shallowRef` / `markRaw`；`onBeforeUnmount` 调 `destroy()` |
| R2 | Mind Elixir 节点 ID 与数据库 UUID 不一致 | 新建节点由库内 `uid()` 生成 | `tasks` 增加 `mex_id`，`UNIQUE(map_id, mex_id)`；UUID 仍是主键，移动/改名不变 |
| R3 | 整树 diff 把其他设备新增节点误判为删除 | A 未加载 B 的新节点就保存 | `task_maps.revision` 乐观锁；`base_revision` 不匹配返回 409，前端提示刷新 |
| R4 | 并发开始记录产生两条活动记录 | 两台设备同时点开始 | RPC 内 `pg_advisory_xact_lock(hashtext(user_id))` + 唯一部分索引兜底；捕获 `23505` 返回现有记录 |
| R5 | 客户端时钟偏差导致时长计算偏差 | 设备时钟不准 / 换设备 | 以服务端 `started_at` 为准；RPC 返回 `server_now`，前端计算偏移 |
| R6 | 同一浏览器多标签页状态漂移 | 两个标签同时打开 | `BroadcastChannel` 同步开始/暂停事件；`visibilitychange` / `focus` 重新拉取 |
| R7 | Supabase 免费计划限制 | 7 天低活动自动暂停；内置邮件速率低；500MB 库 | 文档写明保活；开发期关闭邮箱确认；上线前配置自定义 SMTP；不做 Realtime 订阅 |
| R8 | 三层 RLS 子查询导致慢查询或递归 | sessions → tasks → task_maps 策略 | 所有 `user_id` 建索引；RPC 用 `security definer` 且 `set search_path = public, pg_temp` |
| R9 | 树结构出现环、跨空间父节点 | 并发移动 / 直接调 API | 数据库触发器校验：父节点同 map 同 user、`parent_id <> id`、递归成环检测 |
| R10 | 整树同步体积过大 | 单空间节点过多 | 建议单空间 ≤ 1000 节点；600ms 防抖；批量 upsert 一次 RPC |
| R11 | Mind Elixir 升级破坏集成 | 次版本升级 | 锁定 `6.0.x`；封装 adapter（数据转换、事件、快捷键），升级只改 adapter |
| R12 | 画布快捷键与输入框冲突 | Tab/Enter/Delete 在输入框聚焦 | 输入框、弹窗聚焦时禁用画布快捷键；用事件捕获判断 `event.target` |
| R13 | 测试与真实数据同库 | 只有一个 `mindmap-dev` 项目 | 测试只用专用测试账号，service_role 仅测试脚本可读；只删除该账号数据，禁止 truncate/reset；启动时断言 project ref（ADR-0004） |
| R14 | 导出兼容性 | Excel 打开 CSV 乱码；Markdown 标题注入 | CSV 加 UTF-8 BOM；Markdown 转义；JSON 带 `schemaVersion` |
| R15 | PWA 缓存旧版本 | SW 长期缓存 | 外壳版本化；`skipWaiting` + 刷新提示；Supabase 请求不缓存 |

## 5. PRD 第 6 章 Schema 的初步修订（待决策后定稿）

```text
task_maps   + revision INTEGER NOT NULL DEFAULT 0
tasks       + mex_id TEXT NOT NULL
            + completed_at TIMESTAMPTZ NULL
            + deleted_at TIMESTAMPTZ NULL            -- 已确认：任务软删除
            UNIQUE (map_id, mex_id)
            UNIQUE (map_id) WHERE parent_id IS NULL AND deleted_at IS NULL  -- 已确认：单根
            CHECK (parent_id <> id)
work_sessions  CHECK (ended_at IS NULL OR ended_at > started_at)
               UNIQUE (user_id) WHERE ended_at IS NULL
user_settings  id UUID PK REFERENCES auth.users(id)
               + timezone TEXT NOT NULL DEFAULT 'Asia/Shanghai'  -- 已确认：固定统计时区
inbox_items    CHECK (status IN ('pending', 'converted'))
```

索引建议：

```text
tasks(map_id, parent_id, sort_order) WHERE deleted_at IS NULL
work_sessions(user_id, started_at)
work_sessions(task_id, started_at)
inbox_items(user_id, created_at)
```

## 6. 决策队列

| # | 决策 | 影响 | 推荐 |
|---|---|---|---|
| Q1 | 结构编辑持久化与多设备冲突模型 | 前端服务层、RPC、撤销 | ✅ 已确认 A：整树 diff + revision 乐观锁（ADR-0001） |
| Q2 | 删除任务是否保留历史工作记录 | Schema、统计、RLS | ✅ 已确认 B：软删除任务，工作记录保留（ADR-0002） |
| Q3 | 状态与工作记录联动规则 | RPC、状态机 | ✅ 已确认 A：开始→进行中；完成/暂缓→自动结束记录；暂停→只结束记录 |
| Q4 | 每日统计的时区口径 | Schema、统计 SQL | ✅ 已确认 B：固定用户时区（默认 Asia/Shanghai，ADR-0003） |
| Q5 | 统计计算位置与 CSV 跨午夜口径 | 是否新增 RPC、导出 | ✅ 已确认 A+B：前端计算，CSV 按日拆分（共用拆分函数） |
| Q6 | 排序与根节点约束 | Schema、移动 RPC | ✅ 已确认 A+A：整数重排；每空间单根 |
| Q7 | MVP 边界：PWA 安装、JSON 导入、离线 | 构建、验收清单 | ✅ 已确认：PWA 安装进 MVP；JSON 导入与离线不进 |
| Q8 | 测试与 Supabase 环境 | 测试策略、CI | ✅ 已确认：单项目 `mindmap-dev`，不用 Docker；测试账号隔离（ADR-0004） |
| Q9 | 部署与免费计划保活 | 部署文档 | ✅ 已确认 A：Cloudflare Pages；单项目 `mindmap-dev`，7 天无活动暂停写入 README |

## 7. 下一步

按上述队列逐条确认（一轮一问，每题附推荐答案），每次确认后：

1. 立即更新 `CONTEXT.md` 中的术语（如涉及）。
2. 对「难以逆转 + 反直觉 + 有真实取舍」的决策补 ADR（预计 3–4 篇）。
3. 全部确认后产出 `docs/TDD.md`、`docs/migrations-design.md`、`docs/PLAN.md`。
4. **等待你明确说「开始编码」后再动手。**
