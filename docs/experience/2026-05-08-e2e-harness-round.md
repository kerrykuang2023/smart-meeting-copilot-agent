# 2026-05-08 — 端到端 Harness 一轮（M3–M6）

## 目标

在单仓库内打通：**在场 → 组织者接口 → Postgres 任务队列 → Worker（ASR Stub / SMTP JSON）→ 纪要生成**，并与 OpenAPI、CI 对齐。

## 问题清单与处理

| # | 现象 | 根因 | 处理 |
|---|------|------|------|
| 1 | Redocly 校验失败（`nullable`） | OpenAPI 3.1 + struct 规则不接受部分位置的 `nullable` | `UploadCompleteResponse` 等改为「可选字段」描述，去掉 `nullable` |
| 2 | 集成/E2E 互相污染 `process.env` | 不同测试文件改写 `ASR_AUTO_ENQUEUE_AFTER_MERGE`、`ORGANIZER_API_TOKEN` | `vitest.config` 启用 `fileParallelism: false`；集成 `beforeAll` 固定 `ASR_AUTO_ENQUEUE_AFTER_MERGE=false` |
| 3 | Worker CLI 加载不到 `infra/.env` | `process.cwd()` 随启动目录变化 | 用 `import.meta.url` 解析 `services/api/src|dist/jobs`，`../../../../` 定位仓库根 |
| 4 | 组织者接口与参会 Bearer 语义混淆 | 同一 `bearerAuth` scheme | 文档与 `.env.example` 标明 `ORGANIZER_API_TOKEN`；实现分离 `buildRequireOrganizer` |
| 5 | 音频合并后如何触发 ASR | 需异步边界 | `uploads` complete 后默认入队 `JOB_TRANSCRIBE`（可用 `ASR_AUTO_ENQUEUE_AFTER_MERGE=false` 关闭，供纯上传测试） |
| 6 | 仓库根启动 API 时未加载 `infra/.env` | `env.ts` 曾依赖 `process.cwd()` | 改为根据 `import.meta.url` 定位仓库根后加载 dotenv；默认 `DATA_ROOT` 为 `services/api/data` |
| 7 | CI 需验证真实 HTTP 监听 | 仅靠 Vitest `inject` 不够 | 增加 Playwright `tests/e2e` API smoke + `e2e-playwright` job |
## 设计取舍（备忘）

- **队列**：首期用 Postgres `worker_jobs` + `SKIP LOCKED`，避免强依赖 Redis Worker 框架。
- **邮件**：CI / Vitest 使用 `SMTP_USE_JSON_TRANSPORT=true`，不真实连 Mailpit；本地仍可指向 Mailpit SMTP。
- **边缘 URL**：`EDGE_ASR_URL` 为基地址，Runner 拼接 `/transcribe`；与 `infra/edge-stub` 路由一致。

## 验证命令（本地）

```bash
docker compose -f infra/docker-compose.yml up -d postgres
export DATABASE_URL=postgresql://meeting:meeting_dev@localhost:5432/meeting_copilot
npm test
npm run test:e2e:install   # 首次 Playwright
npm run start -w @meeting-copilot/api   # 另开终端后再执行：
npm run test:e2e
npm run worker:harness   # 另开终端，常驻消费队列
```

## 后续可增强

- Mailpit 真实 SMTP 的 RFC2231 附件抽测（M6 文案要求）。
- Redis/BullMQ 与多 Worker 水平扩展。
- 组织者鉴权升级为 JWT / Web 会话。
