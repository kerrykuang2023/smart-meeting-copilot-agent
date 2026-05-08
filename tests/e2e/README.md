端到端测试（Playwright）。

## 当前范围

- **`specs/api-smoke.spec.ts`**：对运行中的 Meeting API 做 HTTP 冒烟（创建会议、列表、组织者素材列表）。需 **`E2E_API_BASE_URL`** 指向 API（默认 `http://127.0.0.1:3000`）。
- **`specs/web-smoke.spec.ts`**：组织者 Web **静态占位页**（`apps/web/public`）。Playwright 自动 `serve` **`E2E_WEB_BASE_URL`**（默认 `http://127.0.0.1:5180`）。
- **`specs/join-h5-smoke.spec.ts`**：参会 H5 **静态占位页**（`apps/join-h5/public`），iPhone 13 视口。默认 **`E2E_H5_BASE_URL`** `http://127.0.0.1:5181`。

正式 SPA 接入后可保留上述冒烟作为回归基线，再追加页面级交互用例。

## 前置条件

1. Postgres 可用，`DATABASE_URL` 已配置（见 `infra/.env.example`）。
2. 已执行 `npm run build`。
3. 配置 **`ORGANIZER_API_TOKEN`**（与 API 进程一致），否则组织者用例会 skip。
4. API 进程监听 **`E2E_API_BASE_URL`**（仅 api 项目需要）。

```bash
# 安装浏览器内核（首次）
npm run test:e2e:install

# 终端 1：数据库 + API（示例）
docker compose -f infra/docker-compose.yml up -d postgres
set DATABASE_URL=postgresql://meeting:meeting_dev@localhost:5432/meeting_copilot
set ORGANIZER_API_TOKEN=your-token
npm run start -w @meeting-copilot/api

# 终端 2（Playwright 会自行启动 Web/H5 静态服务；若本地已占用 5180/5181 请先关闭）
npm run test:e2e
```

CI 见 `.github/workflows/ci.yml` 中的 **`e2e-playwright`** job。
