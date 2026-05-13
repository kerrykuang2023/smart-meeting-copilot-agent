# E2E 闭环问题清单（Superpower-style review）

本文档记录在端到端审查中发现的问题及处置状态；修复后在对应行更新 **状态**。

| ID | 发现 | 处置 |
|----|------|------|
| E1 | CI `e2e-playwright` 仅启动 API，无 **Worker**，队列任务（转写/邮件）永不执行 | 已在 CI 同 job 后台启动 `node services/api/dist/jobs/cli.js` 并在 teardown 结束进程 |
| E2 | CI 未启动 **Edge Stub**，转写/纪要上游不可用 | 已在 CI 后台启动 `infra/edge-stub/server.mjs`，并为 API/Worker 注入 `EDGE_ASR_URL` / `EDGE_LLM_URL` |
| E3 | **join-h5** 仅为静态占位页，无法模拟参会者入场与上传 | 已实现 `apps/join-h5` Vite SPA：`/join/:meetingId?k=` 换会话 + 素材上传 |
| E4 | Playwright **多项目并行** 共享同一 Postgres，存在数据竞态 | **全环境** `workers: 1` 且 `fullyParallel: false`，降低并行污染 |
| E5 | 组织者 UI 缺少稳定 **testid**，不利于角色自动化 | 已补充关键控件 `data-testid` |
| E6 | Docker 全栈未暴露 **参会端** | compose 增加 `join-h5` 服务 **8081**，nginx 反代 `/api` |
| E7 | `guestJoinUrl` 误指向组织者 SPA，`/join` 路由不存在 | API 增加 **`PUBLIC_JOIN_BASE_URL`**，Docker/文档默认 `8081` |
| E8 | CI E2E 未提供 **SMTP/Mailpit**，邮件链路从未被验证 | `e2e-playwright` job 增加 **mailpit** service + API/Worker **`SMTP_*`** 环境变量 |
| E9 | `multi-role-journey` 仅断言转写，未覆盖 **纪要 + 投邮** | 用例扩展：**默认收件人** → UI 生成纪要 → UI 排队发信 → **轮询 Mailpit `/api/v1/messages`** |
| E10 | 本地 Windows 多 worker + 双 webServer 并行 **`npm run build`** → Node **heap OOM**，vite preview 崩溃 | Playwright **preview-only** webServer；根 **`test:e2e`** = **`build && playwright`**；与 E4 一致 **workers=1** / **fullyParallel=false** |
| E11 | **join-h5 / web** 未设置 **`mc_api_base`** 时，`vite preview` 请求 **`518x/api`**（无反代）→ API 调用落空、素材列表空 | **GuestJoinPage** 支持 **`VITE_API_ORIGIN`**；多角色用例 **`addInitScript`** 写入 `mc_api_base`；组织者上下文注入 **`mc_org_token`** + **`mc_api_base`**（与 **`E2E_API_BASE_URL`** 对齐） |

**验收**：`npm run test:e2e`（含 `multi-role-journey.spec.ts`）在 **CI**（已含 Postgres + Mailpit + Edge + Worker + 双前端 preview）必须通过。本地跑全量前请先 `docker compose -f infra/docker-compose.yml up -d`（含 **mailpit**），并按 `tests/e2e/README.md` 启动 API + Worker + Edge。
