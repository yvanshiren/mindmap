# MindMap

个人任务树与时间追踪工具（Vue 3 + Vite + Mind Elixir + Element Plus + Supabase）。

## 状态

P0–P5 已完成（认证、任务空间、结构编辑、工作记录、待办），并完成工作台浮层布局重构（常驻 64px 图标栏、内容栏与详情面板浮层覆盖画布、右键节点菜单与 Space 开始/暂停）。快速收集与收件箱已合并为「待办」：左侧图标栏入口与 `/todo` 页面，列表在侧栏内容栏，选中条目详情在主区域，可「插入现有空间」或「新建任务空间」；`/inbox` 会重定向到 `/todo`。桌面端已提供 Tauri 2 壳与悬浮球（托盘、单实例、开机自启、活动记录悬浮球，见 ADR-0009）。下一步 P6 每日复盘与导出，P7 PWA 尚未实现。

容器任务状态由子任务自动推导；叶子任务手动设置状态。

耗时按开始/结束时间计算，不使用秒表；页面只显示「记录中」状态。

## 环境要求

- Node.js 24+
- npm 11+
- 桌面端额外需要：Rust 稳定工具链（`rustc`/`cargo` 在 PATH）、Visual Studio Build Tools（C++ 桌面开发工作负载）、WebView2 Runtime（Windows 11 自带）。Windows 下首次打包 NSIS 安装包时 Tauri CLI 可能需要下载 NSIS 工具。

> Git Bash 中如果 `cargo`/`rustc` 不在 PATH，先执行 `export PATH="$HOME/.cargo/bin:$PATH"`。

## 安装

```bash
npm install
```

## 环境变量

将 `.env.example` 复制为 `.env.local`，填写 Supabase 项目配置：

```bash
VITE_SUPABASE_URL=https://your-project.supabase.co
VITE_SUPABASE_ANON_KEY=your-anon-key
```

`VITE_SUPABASE_ANON_KEY` 只使用公开的 anon key。不要在前端环境中配置 `service_role` key。

未配置环境变量时，占位页仍可启动；Supabase client 只会在首次调用时创建并校验配置。

## Supabase 数据库迁移

首次使用先登录并链接 `mindmap-dev` 项目：

```bash
npx supabase login
npx supabase link --project-ref hfyhpdwtxkafrdupwnex
```

应用迁移并重新生成数据库类型：

```bash
npx supabase db push --remote --yes
npx supabase gen types typescript --linked > src/types/db.ts
```

Supabase CLI 3.5 的 `db push` 默认指向本地数据库，推送到远程必须显式加 `--remote`；非交互环境还需要 `--yes` 确认。`src/types/db.ts` 必须保持 UTF-8 编码。

## Supabase Auth 设置（个人部署）

个人使用建议在创建自己的账号后关闭公开注册，避免陌生人注册消耗免费额度：

1. Supabase Dashboard → Authentication → **Sign In / Providers** → **Email**
2. 关闭 **Allow new users to sign up**（或同等含义的注册开关）
3. 保存

关闭后已有账号仍可正常登录。需要新增账号时，可临时开启注册，或在 Authentication → Users 里手动添加。
RLS 只能隔离数据，不能阻止陌生人创建账号；安全设置不要只依赖「网址没人知道」。

## 开发

```bash
npm run dev
```

默认地址：<http://localhost:5173>

## 桌面端（Tauri 2）

桌面端复用同一份 Vue 应用和 Supabase 账号，只增加原生窗口、托盘与悬浮球，不引入新的服务端或数据库对象。

```bash
npm run desktop:dev     # 启动 Vite + Tauri 开发窗口
npm run desktop:build   # 前端构建 + Rust release + NSIS 安装包
```

- 构建使用 `.env.local` 中的 `VITE_SUPABASE_URL`、`VITE_SUPABASE_ANON_KEY`（构建时注入前端）；不要把 `service_role` 放进前端环境变量。
- 打包产物位于 `src-tauri/target/release/bundle/nsis/`（当前版本为 `MindMap_0.1.0_x64-setup.exe`，未签名，首次安装/运行可能触发 SmartScreen 提示，按当前用户安装无需管理员权限）。
- 运行行为：
  - 关闭主窗口只隐藏到托盘；托盘菜单提供「打开 MindMap」「显示悬浮球」（勾选项，默认勾选）「开机自启」「退出」，只有「退出」真正结束进程；应用为单实例，再次启动会唤起已有主窗口。
  - **release 首次启动**会自动启用开机自启（debug 构建跳过，避免注册开发可执行文件）；之后可在托盘菜单关闭。开机自启带 `--autostart` 参数启动，主窗口隐藏，仅在存在活动工作记录或已跟踪的暂停任务、未从托盘手动隐藏且主窗口不在前台时显示悬浮球；可通过托盘「打开 MindMap」显示主窗口。
  - 托盘「显示悬浮球」是持久化的手动偏好：取消勾选会立即隐藏悬浮球并覆盖自动显示规则，直到重新勾选；重新勾选恢复自动规则（主窗口在前台时仍不显示）。偏好保存在应用配置目录的 `ball-visibility` 文件（默认启用），重启后保持。
  - 悬浮球默认出现在主屏幕右侧，点击展开卡片查看任务标题与冻结的已记录时长：活动态圆球为蓝色并提供「暂停」，暂停后悬浮球保持显示、卡片按钮变为「开始」（圆球变黄），可在同一任务上恢复记录；暂停态只保存在本次运行的主窗口内存中。支持拖动并记住位置。Windows 下悬浮球显示时不抢占前台焦点。
  - 悬浮球透明边角未实现点击穿透；Windows 下隐藏主窗口时轮询定时器可能被 WebView2 节流，另一端结束记录后最迟在下一次轮询、点击悬浮球或恢复主窗口时同步。
- 桌面端测试：`npm test` 包含悬浮球/桥接/可见性偏好/几何纯逻辑单测；托盘、自启、原生拖动、多显示器与焦点行为需手工验收。ESLint 已忽略 `src-tauri/target` 与 `src-tauri/gen`。

## 测试

```bash
npm run test
npm run test:e2e
```

E2E 使用 `.env.test.local` 中的 `service_role` 创建并清理隔离测试账号，覆盖认证、任务空间、结构编辑与工作记录联动；缺少
`.env.local` 或 `.env.test.local` 时会跳过并报告原因。`service_role` 不会进入前端产物。

数据库集成测试（需要本地 `.env.test.local`，该文件已被 gitignore）：

```bash
npm run test:integration
```

## 检查与构建

```bash
npm run lint
npm run build
npm run preview
```

构建产物输出到 `dist/`。

## 部署

Cloudflare Workers（静态资源）构建命令为 `npm run build`，输出目录为 `dist`，并配置
`VITE_SUPABASE_URL`、`VITE_SUPABASE_ANON_KEY` 环境变量。Workers 静态资源由平台 SPA 回退处理，不再使用 `_redirects`。

## 文档

- [产品需求文档](./PRD.txt)
- [PRD 评审与决策记录](./docs/01-prd-review.md)
- [技术设计文档（TDD）](./docs/TDD.md)
- [数据库 Migration 设计](./docs/migrations-design.md)
- [分阶段开发计划](./docs/PLAN.md)
- [设计系统与工作台规范](./DESIGN.md)
- [领域词汇表](./CONTEXT.md)
- [架构决策记录（ADR）](./docs/adr)
