# 使用单个远程 Supabase 项目，不引入 Docker 本地栈

这是一个单人使用的个人工具，只需要一个免费项目 `mindmap-dev`；本机 Docker daemon 未运行，本地 Supabase 栈还要拉取数 GB 镜像，且本地 CLI 版本与云端可能存在差异。因此开发、集成测试、E2E 与日常使用全部指向 `mindmap-dev`，Supabase CLI 只承担 `link`、`db push`、`gen types` 三件事，不运行 `supabase start`。代价是测试数据与真实数据同库：集成测试与 E2E 必须使用专用测试账号（service_role 仅在测试脚本中创建/删除该账号），只级联删除该测试用户的数据，禁止 `truncate` 全表、禁止在有真实数据后 reset schema；测试启动时断言 project ref 为预期值。若未来需要独立测试环境，再增加第二个项目并拆分为 dev/prod，migration 不需要改。

- Status: accepted
- Date: 2026-12-06