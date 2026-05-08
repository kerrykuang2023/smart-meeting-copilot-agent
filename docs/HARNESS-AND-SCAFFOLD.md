# Harness 规划与脚手架说明

**文档版本**：1.4  
**关联**：[`PRD-会议智能体.md`](PRD-会议智能体.md)、[`DESIGN-会议智能体.md`](DESIGN-会议智能体.md)  
**目的**：在正式开发前后，用 **可重复的验证手段（harness）** + **固定仓库骨架（scaffold）** 约束实现路径，降低偏离 PRD/设计的概率。

---

## 1. Harness 是什么（本项目定义）

| 层级 | 作用 | 与 PRD/设计的关系 |
|------|------|-------------------|
| **契约 Harness** | OpenAPI 为 HTTP 真相来源；CI 校验合法性与破坏性变更 | 对齐 DESIGN §5、`contracts/openapi.yaml` |
| **本地运行时 Harness** | `docker compose` 拉起 Postgres/Redis/模拟边缘，一键起 API+Worker | 对齐 DESIGN §3、PRD §4 |
| **集成/契约测试** | `services/api/test/*.test.ts`：集成 + `e2e.harness.test.ts` 端到端（Stub 边缘 / Worker 排水） | 映射 F-001～F-505、§6.0 状态 |
| **E2E（后置）** | Playwright：`tests/e2e` API HTTP + Web/H5 静态占位页浏览器冒烟 + CI `e2e-playwright`；完整 SPA 交互旅程随里程碑追加 | PRD §2.3、DESIGN §2 关键路径 |
| **门禁（Milestone Gates）** | M1～M6 每层有「必须通过」的检查清单 | PRD §10 |

**原则**：先 **契约 + 集成**，再 **E2E**；未通过当前 Milestone Gate **不合并**下一里程碑的大块功能。

---

## 2. 与 PRD 需求的追溯（验收锚点）

开发实现时，每个 PRD 功能 ID 应至少对应以下之一：

| 类型 | 产出 |
|------|------|
| **API** | `contracts/openapi.yaml` 中的 path + schema |
| **集成测试** | `services/api/tests/integration/` 中的用例名含 `F-xxx` 或 PRD 章节注释 |
| **E2E（可选里程碑）** | `tests/e2e/specs/` 描述用户旅程 |

**§6.0 状态机**：必须在代码常量与测试中 **同名**（`DRAFT`/`LIVE`/`ENDING`/`ENDED`/`ARCHIVED`），禁止仅中文界面映射而无代码枚举。

**§5.7.1 转写**：集成测试需覆盖「合并完成→自动入队」（可 Mock Worker 消费队列）。

---

## 3. Milestone Gates（必须通过项）

### M1 — 会议创建与二维码

- [ ] `POST /api/meetings` 创建 `DRAFT`，分配存储路径  
- [ ] `GET .../qrcode` 或等价接口返回主持/参会分流所需 payload  
- [ ] OpenAPI 中 M1 相关 path 已实现并与 yaml 同步  
- [ ] 集成测试：`F-001`、`F-002`、`F-006` 最小断言  

### M2 — 主持端音频与分片

- [ ] `POST .../start`、`.../end` 驱动 `LIVE`→`ENDING`→`ENDED`（收尾规则按 PRD §5.6）  
- [ ] 分片 init/chunk/complete/status 全流程  
- [ ] 默认 **仅音频**（PRD §11.1）  
- [ ] 集成测试：`F-103`～`F-107`、`F-104`  

### M3 — 参会者与在场

- [ ] Guest 会话与上传  
- [ ] Presence：轮询或 WS（DESIGN §4.4）  
- [ ] 集成测试：`F-201`～`F-204`（P1 可降级为手动演示清单）  

### M4 — ASR 与转写落库

- [ ] 合并后自动入队（配置 `asr.auto_enqueue_after_merge`）  
- [ ] Mock Edge 或真实边缘：`POST /transcribe` 契约与设计 §7.1 一致  
- [ ] `transcripts.revision` 模型与设计 §6.5 一致  
- [ ] 失败路径 + `transcribe/retry`  
- [ ] 集成测试：`F-401`  

### M5 — 纪要模板与版本

- [ ] 生成前服务端校验「§5.7.2 至少一项非空」  
- [ ] LLM Mock 返回 JSON schema  
- [ ] `minute_documents` 版本递增  
- [ ] 集成测试：`F-402`～`F-404`  

### M6 — SMTP 与端到端

- [ ] Mailhog/Mailpit 抓取 MIME：UTF-8、附件 RFC2231（抽测）  
- [ ] 端到端脚本或最小 E2E：创建→上传→转写 Mock→生成→发信  

---

## 4. Mock 边缘（Edge Stub）

正式边缘未就绪时，使用 **`infra/edge-stub`**（见目录）或 Prism/WireMock：

| 端点 | 行为 |
|------|------|
| `POST /transcribe` | 返回固定 `segments` JSON（DESIGN §7.1） |
| `POST /v1/chat/completions` | 返回固定 `summary/decisions/actions` JSON |

Worker 通过环境变量 `EDGE_ASR_URL`、`EDGE_LLM_URL` 指向 stub。

---

## 5. CI（GitHub Actions）

见仓库 [`.github/workflows/ci.yml`](../.github/workflows/ci.yml)：`npm ci` + `npm run lint:openapi`（校验 [`contracts/openapi.yaml`](../contracts/openapi.yaml)）。

Lint 规则由根目录 [`redocly.yaml`](../redocly.yaml) 定义。**脚手架阶段**关闭了部分严格规则（如全局 `security`、每条 operation 必须 `4XX`），待鉴权与错误模型定型后在 `redocly.yaml` 中逐项收紧，避免阻塞首期迭代。

---

## 6. 脚手架目录约定（Monorepo）

```
├── AGENTS.md                 # AI/人将遵循的执行纪律
├── contracts/
│   └── openapi.yaml          # HTTP 契约；变更必须同步改集成测试
├── docs/
│   ├── PRD-会议智能体.md
│   ├── DESIGN-会议智能体.md
│   └── HARNESS-AND-SCAFFOLD.md
├── infra/
│   ├── docker-compose.yml    # postgres + redis + mailpit + edge-stub（按需）
│   ├── .env.example
│   └── edge-stub/            # 最小 Mock HTTP（可选 Node 脚本）
├── apps/
│   ├── web/                  # 组织者 Web SPA（M1 起）
│   └── join-h5/              # 扫码入场 H5（M2 起）
├── services/
│   ├── api/                  # Meeting Core API + 静态 join 页入口（按需）
│   └── worker/               # 可与 api 同仓库不同 binary/cmd
├── packages/
│   └── shared-types/         # 跨端枚举：MeetingStatus 等与 PRD §6.0 一致
└── tests/
    └── e2e/                  # Playwright 等（M6 前后启用）
```

**依赖方向**：`apps/*` → `packages/shared-types`；`services/api` 引用同一枚举包，**禁止**在多处手写魔法字符串状态。

---

## 7. 环境与配置

复制 `infra/.env.example` 到本地 `.env`（勿提交密钥）。关键变量与 PRD §9 对齐：

- `DATABASE_URL`、`REDIS_URL`  
- `ORGANIZER_API_TOKEN`（组织者 Bearer：`/files`、`/transcripts`、`/minutes`、`/email`）  
- `EDGE_ASR_URL`、`EDGE_LLM_URL`、`ASR_AUTO_ENQUEUE_AFTER_MERGE`  
- `SMTP_*`（本地指向 Mailpit）；测试可用 `SMTP_USE_JSON_TRANSPORT=true`  
- 常驻 Worker：`npm run worker:harness`（根目录脚本）  

---

## 8. OpenAPI 单一真相

- 修改接口时：**先改 `contracts/openapi.yaml`**，再实现代码，最后更新集成测试。  
- PR 描述中注明影响的 **F-xxx** 或 PRD 章节。  

---

## 9. 迭代经验沉淀（强制）

每轮完成 **里程碑门禁**、**端到端 Harness** 或 **大规模联调** 后：

1. 将问题、根因、修复与取舍写入 [`experience/`](experience/)（建议 `YYYY-MM-DD-主题.md`）。  
2. 在 [`experience/README.md`](experience/README.md) 维护索引（一句话摘要 + 链接）。  
3. PR / 发布说明可链接对应文档。

**原则**：可检索、可追溯；避免「口头共识」未落盘。

---

## 10. 修订记录（本文）

| 版本 | 说明 |
|------|------|
| 1.4 | §1 E2E：Playwright 增加 Web/H5 占位页 smoke（`serve` + `apps/*/public`） |
| 1.3 | §1 E2E：`tests/e2e` Playwright API smoke + CI job `e2e-playwright` |
| 1.2 | §9 迭代经验沉淀；端到端 Vitest + Worker；`ORGANIZER_API_TOKEN` / Edge URL 约定 |
| 1.1 | CI：`npm ci` + OpenAPI lint；`redocly.yaml` 脚手架宽松规则说明 |
| 1.0 | 初稿：Harness 分层、M1～M6 Gate、目录约定 |

---