异步 Worker 入口已并入 **`services/api`**（与 Meeting Core 共用迁移与类型）。

## 运行方式

```bash
# 仓库根目录：先构建再启动 Worker（轮询 Postgres worker_jobs）
npm run worker:harness
```

实现代码：`services/api/src/jobs/runner.ts`（`JOB_TRANSCRIBE` / `JOB_EMAIL`）、`services/api/src/jobs/cli.ts`。

**约束**：`ASR_AUTO_ENQUEUE_AFTER_MERGE`、transcripts `revision`、邮件异步投递见 DESIGN §4.5～§6.7 与根目录 `docs/HARNESS-AND-SCAFFOLD.md`。
