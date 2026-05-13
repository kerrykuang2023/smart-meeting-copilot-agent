扫码参会 H5（Vite + React）：`/join/:meetingId?k=` 换访客会话并上传 **素材**（`mediaType=material`）。

- **本地**：`npm run dev:join-h5`（默认 5174，`/api` 代理 3000）。
- **Docker**：`join-h5` 服务 **8081**，与组织者 Web **8080** 并存；请在 `infra/.env` / compose 中配置 `PUBLIC_JOIN_BASE_URL=http://localhost:8081`，以便 QR `guestJoinUrl` 指向本站。
- **Playwright**：自动构建并以 `vite preview` 跑在 **5181**（与 CI `PUBLIC_JOIN_BASE_URL` 对齐）。
