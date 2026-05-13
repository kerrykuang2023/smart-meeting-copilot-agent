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
npm run build          # shared-types + api + web
npm run dev:infra      # Postgres / Redis / Mailpit（不含应用镜像）
# 配置 DATABASE_URL 后：
npm run test           # 集成测试（无 DB 时 Vitest 会 skip）
npm run dev:api        # API 开发服务
npm run dev:web        # 组织者 SPA（Vite），/api 代理到本机 3000
npm run dev:edge-stub
```

复制 `infra/.env.example` 为 `infra/.env`（或导出环境变量）后再跑 `npm run test` / `npm run dev:api`。

### Docker 全栈（本地验收）

仅依赖已安装 Docker；在仓库根目录执行：

```bash
npm run docker:stack
```

**Windows PowerShell**：不要把 `docker compose -f ...` 随便断行（下一行会变成另一条无效命令）。可直接用脚本（等价于两条 `-f`）：

```powershell
.\scripts\docker-stack.ps1 up -d --build
.\scripts\docker-stack.ps1 ps -a
```

将启动 **Postgres、Redis、Mailpit、边缘 Stub、API、Worker、组织者 Web（nginx）**。默认组织者令牌为 `docker_dev_organizer`（可通过环境变量 `ORGANIZER_API_TOKEN` 覆盖，见 `infra/docker-compose.stack.yml`）。

| 入口 | 地址 |
|------|------|
| **参会 H5** | http://localhost:8081 |
| Meeting API（直连调试） | http://localhost:3000/api/meetings |
| Mailpit（SMTP 捕获） | http://localhost:8025 |
| Edge Stub | http://localhost:9080 |

打开 **8080** 后，在页顶「API / 令牌设置」中与后端对齐：**组织者 Bearer** 填 `docker_dev_organizer`，**API 基础路径留空**（与 nginx 同源 `/api`）。参会链接由后端生成，默认指向 **8081** 的 `join-h5`（`PUBLIC_JOIN_BASE_URL`，compose 已配）。

随后即可新建会议、接管主持人身份、拉素材、排队转写/纪要/邮件（依赖 Worker 与 Mailpit）。

示例：

```bash
curl -s http://localhost:3000/api/meetings
curl -s -X POST http://localhost:3000/api/meetings -H "Content-Type: application/json" -d "{\"title\":\"Docker 测试\"}"
curl -s "http://localhost:3000/api/meetings/替换为会议ID/files" -H "Authorization: Bearer docker_dev_organizer"
```

停止栈：`npm run docker:stack:down`。只看 API/Worker 日志：`npm run docker:stack:logs`。

## 契约

HTTP 以 [contracts/openapi.yaml](contracts/openapi.yaml) 为单一出处；变更接口须先改契约。
