# Smart Meeting Copilot Agent

基于边缘算力的会议采集、转写、纪要生成与邮件发送（需求与设计见 `docs/`）。

## 文档

| 文档 | 说明 |
|------|------|
| [docs/PRD-会议智能体.md](docs/PRD-会议智能体.md) | 产品需求 |
| [docs/DESIGN-会议智能体.md](docs/DESIGN-会议智能体.md) | 详细设计 |
| [docs/HARNESS-AND-SCAFFOLD.md](docs/HARNESS-AND-SCAFFOLD.md) | **Harness 规划 + 脚手架约定 + Milestone Gates** |
| [AGENTS.md](AGENTS.md) | AI/开发者执行纪律 |

## 脚手架命令（首期）

```bash
npm install
npm run lint:openapi
npm run build          # shared-types + api
npm run dev:infra      # Postgres / Redis / Mailpit
# 配置 DATABASE_URL 后：
npm run test           # 集成测试（无 DB 时 Vitest 会 skip）
npm run dev:api        # API 开发服务
npm run dev:edge-stub
```

复制 `infra/.env.example` 为 `infra/.env`（或导出环境变量）后再跑 `npm run test` / `npm run dev:api`。

## 契约

HTTP 以 [contracts/openapi.yaml](contracts/openapi.yaml) 为单一出处；变更接口须先改契约。
