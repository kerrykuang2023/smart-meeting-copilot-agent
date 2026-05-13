端到端测试（Playwright）。

## 当前范围

- **`specs/api-smoke.spec.ts`**：对运行中的 Meeting API 做 HTTP 冒烟（创建会议、列表、组织者素材列表）。需 **`E2E_API_BASE_URL`**。
- **`specs/web-smoke.spec.ts`**：组织者 SPA（`apps/web`），构建后以 **`vite preview`** 监听 **`E2E_WEB_BASE_URL`**（默认 **5180**）。
- **`specs/join-h5-smoke.spec.ts`**：参会 H5 SPA（`apps/join-h5`），**vite preview** 监听 **`E2E_H5_BASE_URL`**（默认 **5181**），移动端视口。
- **`specs/multi-role-journey.spec.ts`**：**组织者浏览器 + 参会者浏览器 + Host(API)**，链路包含 LIVE → 上传 → Worker **转写** → UI **纪要** → UI **发信** → **Mailpit** 断言（需 Edge Stub + Worker + SMTP/Mailpit；CI `e2e-playwright` 已编排）。

详见 **`E2E-ISSUES.md`**（闭环问题清单）。

## 前置条件（本地全量）

1. Postgres：`DATABASE_URL`（见 `infra/.env.example`）。
2. **`npm run test:e2e`**（会先 **`npm run build`**，再启动双前端 preview + 跑用例）。
3. **`ORGANIZER_API_TOKEN`** 与 API/compose 一致。
4. API、**Worker**、**Edge Stub** 进程已启动（或使用 **`docker compose` 全栈**）。
5. **Mailpit**：`8025`（HTTP）、`1025`（SMTP）；导出 **`SMTP_HOST`/`SMTP_PORT`** 指向 Mailpit（参见 `infra/.env.example`）。可选 **`E2E_MAILPIT_URL`**（默认 `http://127.0.0.1:8025`）。
6. 多角色 QR：`PUBLIC_BASE_URL` / **`PUBLIC_JOIN_BASE_URL`** 与本地 vite preview 端口一致（CI 已设为 **5180/5181**）。参会 H5 在非同源预览时需 **`VITE_API_ORIGIN`**（例如 `http://127.0.0.1:3099`）；Playwright 多角色用例会注入 **`mc_api_base`**。

```bash
npm run test:e2e:install
docker compose -f infra/docker-compose.yml up -d postgres mailpit redis
# 再启动 API + Worker + Edge（或 npm run docker:stack）
npm run test:e2e
```

CI 见 `.github/workflows/ci.yml` 中的 **`e2e-playwright`** job。
