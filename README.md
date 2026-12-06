# MindMap

个人任务树与时间追踪工具（Vue 3 + Vite + Mind Elixir + Element Plus + Supabase）。

## 状态

P1 已完成（Schema、RLS、RPC、表级/列级权限、14 个集成测试全部通过）；下一步 P2（认证与应用外壳）。

## 环境要求

- Node.js 24+
- npm 11+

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

## 开发

```bash
npm run dev
```

默认地址：<http://localhost:5173>

## 测试

```bash
npm run test
npm run test:e2e
```

`test:e2e` 当前仅包含 Playwright 配置，E2E 用例将在后续阶段补充。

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
- [领域词汇表](./CONTEXT.md)
- [架构决策记录（ADR）](./docs/adr)
