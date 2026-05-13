组织者 Web SPA（Vite + React），调用 Meeting API：

- **本地开发**：仓库根目录 `npm install` 后执行 `npm run dev:web`，默认 http://127.0.0.1:5173 ，`/api` 代理到 `http://127.0.0.1:3000`（请先启动 API）。
- **Docker 全栈**：由 `infra/docker-compose.stack.yml` 中的 **`web`** 服务构建镜像并通过 nginx 反代 `/api`，浏览器入口 http://localhost:8080 。
- 页顶「API / 令牌设置」：组织者 Bearer（Docker 默认与后端一致：`docker_dev_organizer`）；API 基础路径在 Docker 下保持留空即可同源访问 `/api`。
