# Meeting Core API（`@meeting-copilot/api`）

## M1 已实现

- `POST /api/meetings` — 创建 `DRAFT`，分配 `storage_path`，生成 `join_secret` / `host_secret`，创建磁盘目录  
- `GET /api/meetings` — 列表，`created_at` 倒序  
- `GET /api/meetings/:id` — 详情（不含密钥）  
- `GET /api/meetings/:id/qrcode` — 返回 **guestJoinUrl** / **hostJoinUrl**（PRD §5.2 分流）

依赖 Postgres；启动本地：`npm run dev:infra`（仓库根），再设置 `DATABASE_URL`（见 `infra/.env.example`）。

## 命令

```bash
# 仓库根
npm run dev:infra
cp infra/.env.example infra/.env   # 按需修改

cd services/api  # 可选，或在根使用 -w
npm run dev      # tsx watch — 需 DATABASE_URL 在环境中

npm run test -w @meeting-copilot/api   # 需 DATABASE_URL；否则用例 skip
```

集成测试映射：**F-001、F-002、F-006**（见 `test/meetings.integration.test.ts`）。
