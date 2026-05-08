# 会议智能体 — 详细设计文档（UX + 技术架构）

**文档版本**：1.2  
**更新日期**：2026-05-08  
**状态**：草案  
**关联文档**：[PRD](PRD-会议智能体.md)（下文简称 PRD）；**Harness / OpenAPI**：[HARNESS-AND-SCAFFOLD.md](HARNESS-AND-SCAFFOLD.md)、[`../contracts/openapi.yaml`](../contracts/openapi.yaml)

---

## 1. 文档说明

### 1.1 目的

在 PRD 的功能与非功能边界内，本文档给出：

1. **用户体验与操作体验**：设计原则、角色心智模型、关键路径上的摩擦与缓解策略、信息架构与界面层级说明（不含高保真视觉稿）。
2. **技术架构**：逻辑分层、组件职责、部署拓扑、核心数据流、接口与存储约定、任务编排，便于研发拆分模块与联调。

### 1.2 约定

- 本文档若与 PRD 冲突，**以 PRD 为准**并应回溯修订本设计。
- 「本期」范围与 PRD §1.2 一致。

### 1.3 实施优先级（本期）

**首要目标：核心能力端到端打通**——在同一部署形态下跑通「创建会议 → 扫码入场 → 主持录制与分片续传 → 参会上传 → 结束收口 → 边缘 ASR → 模板化纪要生成 → 编辑版本 → SMTP 发送」，功能正确优于防御纵深与可观测完备度。

| 优先级 | 范围 |
|--------|------|
| **P0** | 会议生命周期、二维码与会话、对象存储与素材树、分片上传与合并、转写任务、纪要生成任务、邮件发送、基础 Web + 移动 H5 |
| **P1** | 在场列表、纪要版本历史、配置界面与健康探测（仅用于联调时可极简） |
| **暂缓（后续迭代）** | 专项安全加固（mTLS、KMS、防枚举全流程）、统一日志规范与指标大盘、CSP/审计级合规 |

安全与可观测性在文档中**仅保留备忘级说明**，实施上以「够用即可」：例如令牌随机、内网部署假设、关键路径控制台日志便于演示排障即可。

---

## 2. 用户体验与操作体验设计

### 2.1 设计目标（从 PRD 提炼）

| 目标 | 含义 |
|------|------|
| **短路径** | 主持人从扫码到「开始录制」步骤尽量少（PRD §2.3）。 |
| **可托付** | 弱网不断档：续传、状态可读、失败可重试（PRD §8.1）。 |
| **可核对** | AI 产出默认需人确认后再外发；编辑有版本（PRD §5.7～5.8）。 |
| **场域清晰** | 用户始终知道自己处在「哪一场会议」中，避免串场（二维码 deep-link）。 |

### 2.2 角色心智模型

**组织者（Web）**：「我开好一场会，给大家一个入口；会后我在这里生成稿子并群发。」

**主持人（移动）**：「我扫码就是为了这一场；点开始就是在帮大家记下来；点结束就是收口。」

**参会者（移动）**：「我扫码只是为了把文件交到这一场；顺便看看还有谁在线。」

设计 implication：**移动端首屏必须露出「会议主题 + 本场状态（未开始/进行中/已结束）」**，避免仅靠顶部小字标识。

### 2.3 情感曲线与体验关注点

```mermaid
flowchart LR
  subgraph before["会前"]
    A[扫码未知感] --> B[入场确认]
  end
  subgraph during["会中"]
    B --> C[录制焦虑: 丢数据?]
    C --> D[上传可见即安心]
  end
  subgraph after["会后"]
    D --> E[等待 vs 可控]
    E --> F[AI 不信任]
    F --> G[编辑与发送掌控感]
  end
```

| 阶段 | 用户顾虑 | 体验对策 |
|------|-----------|-----------|
| 会前 | 扫错码、进错会 | 大字主题 + 组织者姓名（可选）+「这不是我要找的？」返回/重新扫码提示 |
| 会中 | 断网丢录音 | 常驻「已安全上传至服务端」进度；后台录制提示（浏览器限制内需文案说明） |
| 会中 | 不知谁在 | 在线列表默认折叠为一行「N 人在线」点击查看，避免干扰主持人 |
| 会后 | 本地占空间 | 「服务端已收齐」后再清缓存；未收齐时明确提示勿卸载浏览器 |
| 会后 | AI 胡写 | 分块编辑；发送前预览整封邮件；模板字段固定降低跑偏 |

### 2.4 关键路径（主持人）

**目标路径**：扫码 → （一步昵称）→ 确认本场 → 授权音视频 → **开始会议** → （录制中上传反馈）→ **结束会议** → 上传收尾确认 → （可选）退出页面。

**步骤预算**：扫码后到「开始会议」≤ 3 步 —— 建议定义为：**① 确认本场 ② 昵称（可与①合并为同一页）③ 开始（触发授权）**。授权弹窗算系统层，不计入产品步数但需在首次使用时配简短说明文案。

### 2.5 关键路径（参会者）

扫码 → 确认本场 → 昵称 → **上传** / 查看在线列表。**不得展示**「结束会议」「生成纪要」入口。

### 2.6 关键路径（组织者 Web）

会议列表 → 创建会议 → **展示二维码全屏/投屏模式** → 会后进入详情 → **素材树** → **转写状态** → **选模板生成** → 编辑保存 → **发送邮件向导**。

**发送邮件向导**建议三步：**① 选正文块 ② 选附件 ③ 收件人确认**，每步底部固定「上一步/下一步」，最后一步「发送」二次确认（防误触）。

### 2.7 信息架构（IA）

#### 2.7.1 Web 管理端（组织者 / 系统管理员）

```
/meetings                    历史会议列表（筛选：进行中 / 已结束）
/meetings/new               新建会议
/meetings/:id               会议详情（Tab）
  ├─ 概览                   主题、时间、二维码入口、状态
  ├─ 素材                   目录树 + 上传完成情况摘要
  ├─ 转写                   全文/分段状态、重试入口（管理员）
  ├─ 纪要                   模板选择、生成、编辑器、版本历史
  └─ 邮件                   发送向导与历史发送记录（可选 P2）

/settings                   系统配置（管理员）
  ├─ 边缘推理 ASR / LLM
  ├─ SMTP
  ├─ 上传限额与宽限期
  └─ 健康检查（可选，联调边缘连通）
```

#### 2.7.2 移动端 H5（本场 Scoped）

```
/join/:token 或扫码落地页
  ├─ 本场抬头（主题、状态）
  ├─ 角色视图（由令牌角色决定）
  │     ├─ 主持人：开始 | 录制中面板 | 结束
  │     └─ 参会者：上传 | 在线列表
  └─ 全局弱提示：网络 / 上传队列
```

**角色判定**：首次扫码可在落地 URL 中带 `role=host|guest`（组织者分享主持人专用链接）或在同一二维码内由组织者输入「主持人验证码」（实现二选一，见 **PRD §5.2**）。

### 2.8 状态可见性（Nielsen 启发式对齐）

| 系统状态 | UI 表现 |
|-----------|---------|
| 会议未开始 | 「等待主持人开始」/ 主持人侧显示「开始会议」主按钮 |
| 录制中 | 计时器 + 已上传分片数或最近成功时间 |
| 上传队列 | 列表：等待中 / 上传中 / 失败（重试） |
| 已结束 | 参会者只读；主持人显示「收尾上传中」直至服务端确认 |
| 转写中 | Web 详情「转写」Tab 进度条 + 预估队列位置（可选） |
| 生成中 | 纪要 Tab 禁用重复提交或排队提示 |

### 2.9 错误与边界文案原则

- **说清发生什么 + 下一步**：例：「当前网络不可用，录音仍在本地，恢复后将自动续传。」
- **绝不静默失败**：上传失败必须进入「失败队列」并提供重试。
- **权限被拒**：分场景给出去设置页的路径说明（iOS Safari / Android Chrome 差异可链到帮助页）。

### 2.10 无障碍与易用（本期底线）

-  primary button 触控高度 ≥ 44px；录制页对比度满足 WCAG AA（深色模式下计时器仍需可读）。
- 焦点顺序：扫码入场页标题 → 主行动点。

---

## 3. 技术架构总览

### 3.1 架构原则（承接 PRD §4）

1. **服务端为权威**：会议元数据、素材清单、转写与纪要版本、邮件发送记录均以服务端为准。
2. **边缘为算力**：ASR 与 LLM 推理在边缘盒子；服务端编排任务与重试，**不在移动端直连边缘**（简化凭证与审计）。
3. **移动端薄客户端**：负责采集、分片、背压上传与会话心跳；复杂编排不上端。

### 3.2 逻辑分层

```
┌─────────────────────────────────────────────────────────────┐
│  Client Layer                                                │
│  Web Admin (SPA)  |  Mobile H5 (Recorder + Upload + Presence) │
└───────────────────────────────┬─────────────────────────────┘
                                │ HTTPS / WSS
┌───────────────────────────────▼─────────────────────────────┐
│  API Gateway / BFF（可选）                                     │
│  静态资源；首期可仅用反向代理，无需单独网关                          │
└───────────────────────────────┬─────────────────────────────┘
                                │
┌───────────────────────────────▼─────────────────────────────┐
│  Meeting Core Service                                        │
│  会议 CRUD · 会话令牌 · 分片上传 API · 素材清单 · 在场心跳       │
└───────────────────────────────┬─────────────────────────────┘
                                │
        ┌───────────────────────┼───────────────────────┐
        ▼                       ▼                       ▼
┌───────────────┐     ┌─────────────────┐     ┌─────────────────┐
│ Object Store  │     │  Metadata DB    │     │  Job Queue      │
│ (本地磁盘/NAS/S3│     │  PostgreSQL 等  │     │  Redis/Rabbit   │
│  兼容)         │     │                 │     │                 │
└───────────────┘     └─────────────────┘     └─────────────────┘
                                │
                                ▼
┌─────────────────────────────────────────────────────────────┐
│  Worker / Orchestrator                                       │
│  合并分片 · 触发 ASR · 触发 LLM · SMTP 发送 · 重试与死信        │
└───────────────────────────────┬─────────────────────────────┘
                                │ 内网 HTTP/gRPC
┌───────────────────────────────▼─────────────────────────────┐
│  Edge Box                                                     │
│  ASR API · Chat/Completion API（纪要结构化输出）               │
└─────────────────────────────────────────────────────────────┘
```

### 3.3 部署拓扑（典型局域网）

| 节点 | 职责 |
|------|------|
| 会议服务器 x1（或 HA） | API、DB、队列、对象存储挂载点 |
| 边缘盒子 x1…n | 推理；可与会议服务器同物理机不同容器 |
| 客户端 | 会议室大屏浏览器仅用于展示二维码（可选） |

**网络**：移动端与会议服务器同网段或通过 VPN；边缘盒子仅内网可达，**不暴露公网**。

### 3.4 技术选型建议（可替换）

| 层级 | 建议 | 说明 |
|------|------|------|
| Web | React / Vue + TS | 管理端 SPA |
| Mobile | PWA H5 优先 | MediaRecorder + Fetch upload；必要时壳容器 |
| API | REST + JSON | 简单可缓存；实时用 WebSocket |
| DB | PostgreSQL | JSONB 存模板与 content_blocks |
| Queue | Redis Streams / RabbitMQ | 任务与重试 |
| Storage | 本地目录 + 哈希文件名 | 小规模部署；可换 MinIO |

---

## 4. 核心模块设计

### 4.1 会议与会话令牌

**会议状态机**（与 PRD §6.0 一致）：

```
DRAFT ──主持人点开始──▶ LIVE
LIVE ──主持人点结束──▶ ENDING
ENDING ──上传收尾条件满足──▶ ENDED
ENDED ──归档动作（可选二期）──▶ ARCHIVED
```

创建会议成功后即为 `DRAFT`；二维码可在 `DRAFT` 起展示。

**会话令牌（participant_session）**

- 绑定：`meeting_id` + `role`（host|guest）+ `nonce`
- 签发：服务端生成 **opaque token**，响应体返回给客户端；**仅存 token_hash**（如 SHA-256）于 `participant_sessions`，校验时对请求 `Authorization: Bearer` 做哈希等值匹配（或查服务端会话存储）。JWT 方案若采用则改为验签 + `exp`，本期任选其一，文档以 opaque 为例。
- 移动端请求头：`Authorization: Bearer <session_token>`
- 过期：与会议生命周期绑定；`ENDED` 后的 **上传宽限期** 内仍可上传（PRD §5.6）

### 4.2 二维码与落地 URL

**参会者入口（示例）**：`https://{server}/join/{meeting_id}?k={join_secret}`

**主持人入口（示例）**：`https://{server}/join/{meeting_id}/host?k={host_secret}`，或由服务端单独下发 `host_join_secret`；亦可采用「同一 URL + 一步验证码」换 host 会话（PRD §5.2 方案 B）。

- `meeting_id` 可出现在 URL 中；**`k` 为服务端生成的随机密钥**，用于换取会话，避免仅凭 UUID 猜测入场。
- **首期**服务端对换取会话的请求校验 `k` 与会议绑定即可。**防枚举加固、mTLS** 等见 §8。

### 4.3 分片上传与合并（PRD F-104）

**协议要点**：

1. **Init**：客户端上报 `upload_id`（UUID）、`file_name`、`mime`、`total_size`、`chunk_size`、`media_type`（host_audio | host_video | material）。
2. **Put chunk**：`upload_id` + `chunk_index` + `chunk_sha256` + binary body；服务端幂等写入临时路径。
3. **Complete**：服务端校验索引连续性（或允许 Gap 重传）、合并为最终对象，写入素材表，更新会议上传进度。
4. **Resume**：`GET /uploads/{upload_id}/status` 返回已接收 chunk 索引集合。

**存储路径（示例）**：

```
{storage_root}/{meeting_id}/
  host/
    recording/{upload_id}/chunk_N
    recording_final.mkv   # 合并后
  materials/{session_hash}/
    {sanitized_filename}
```

### 4.4 在场与心跳（PRD F-203）

- **HTTP 轮询**：实现成本最低，间隔 15～30s。
- **WebSocket（推荐）**：`ws/meetings/:id/presence`，payload：`{sessions: [{display_name, role, last_seen}]}`。
- **离线阈值**：服务端配置 `presence_ttl_seconds`（PRD 默认 60s）。

### 4.5 语音转写流水线（PRD F-401、§5.7.1）

**自动触发**：主持人录制对应素材 **合并完成且校验通过** 后，若配置 `asr.auto_enqueue_after_merge`（默认 `true`），Worker 投递 `JOB_TRANSCRIBE`，绑定 `source_asset_id` 与新的 `transcripts.revision`（递增）。

**手动触发**：无主持人录制时，组织者在 Web「转写」页选择 **指定音视频素材** 入队；接口见 §5。

**边缘拉取音频**：ASR 请求中的 `audio_uri` 使用 **带时效的内网下载 URL**（如预签名路径或一次性 token），由会议服务端提供，边缘盒子 **不经公网** 拉取；禁止持久化凭证。

**Worker 步骤**：

1. 从对象存储读取或经 HTTP 拉取音频（若视频则先在服务端用 FFmpeg 抽取音轨，减轻边缘依赖）。
2. 调用边缘 ASR：`POST {edge.asr.base_url}/transcribe`（见 §7.1）。
3. 结果写入 `transcripts` 对应 `revision`：`segments`、`status=success`。

**失败**：指数退避重试（次数与 PRD §2.3 一致）；仍失败则 `status=failed` 并写 `error_detail`。组织者 **手动重试**：插入 **新 revision**（推荐）重新绑定同一 `source_asset_id` 并入队，便于保留失败记录。

### 4.6 纪要生成（PRD F-402～F-404、§5.7.2）

**输入拼装**（服务端在调用 LLM 前组装）：

- `transcript_text`：本场 **最新成功** 的 `transcripts` 全文（由 `segments` 拼接）；若无则为空字符串。
- `agenda_notes`：会议实体字段。
- `supplementary_text`：（可选 P1）由上传的 `.txt`/`.md` 拼接；若无抽取能力则为空。

**可用性校验**：`transcript_text`、`agenda_notes`、`supplementary_text` **至少一项非空**，否则 API 返回 400，前端禁用「生成」。

**调用**：边缘 LLM `chat/completions` 或同类接口；**强制结构化输出**（JSON）便于前端渲染各区块。

**版本**：每次保存 `minute_documents` 快照，`version` 单调递增；可选存储 `diff`（P2）。

### 4.7 邮件发送（PRD F-501～F-505）

**服务端组装 MIME**：`multipart/mixed`；正文 **`text/html; charset=UTF-8`**；附件使用 **`Content-Type` + `filename*=` RFC 2231** 编码以支持中文文件名。

**SMTP**：异步任务 `JOB_EMAIL`，结果写入 `email_delivery_logs`（收件人、message-id、错误码）。

**配置**：SMTP / 边缘地址等优先采用服务端配置文件或环境变量；生产再加密的方案后置。

---

## 5. API 概要（REST 草案）

以下为命名风格示例，实施时可调整为 OpenAPI（建议路径 `docs/openapi.yaml`）。

| 方法 | 路径 | 认证（首期） | 说明 |
|------|------|----------------|------|
| POST | `/api/meetings` | 组织者会话（Web） | 创建会议 |
| GET | `/api/meetings` | 组织者会话 | 列表 |
| GET | `/api/meetings/:id` | 组织者会话 | 详情 |
| GET | `/api/meetings/:id/qrcode` | 组织者会话 | 参会码 / 主持码 payload 或 PNG |
| POST | `/api/meetings/:id/start` | **Host** Bearer | 开始会议 |
| POST | `/api/meetings/:id/end` | **Host** Bearer | 结束会议 |
| POST | `/api/meetings/:id/sessions` | 可选 `join_secret` body | 扫码换取 session_token（返回 role） |
| POST | `/api/uploads/init` | Host/Guest Bearer | 初始化分片上传 |
| PUT | `/api/uploads/:upload_id/chunks/:index` | 同上 | 上传分片 |
| POST | `/api/uploads/:upload_id/complete` | 同上 | 完成合并 |
| GET | `/api/uploads/:upload_id/status` | 同上 | 续传查询 |
| GET | `/api/meetings/:id/files` | 组织者或 Bearer | 素材树 |
| POST | `/api/meetings/:id/transcribe` | 组织者会话 | 手动选择素材触发 ASR |
| POST | `/api/meetings/:id/transcribe/retry` | 组织者会话 | 对失败任务按新 revision 重试 |
| POST | `/api/meetings/:id/minutes/generate` | 组织者会话 | 生成纪要 |
| GET | `/api/meetings/:id/minutes/versions` | 组织者会话 | 版本列表 |
| PUT | `/api/meetings/:id/minutes` | 组织者会话 | 保存新版本 |
| POST | `/api/meetings/:id/email/send` | 组织者会话 | 发送邮件 |
| GET/PUT | `/api/settings/*` | **Admin** | 系统配置 |

**WebSocket**：`/ws/meetings/:id` — presence；连接时可附带 Bearer **或**短期 `ws_ticket`，由服务端校验。

---

## 6. 数据模型（逻辑 Schema）

### 6.1 `meetings`

| 列 | 类型 | 备注 |
|----|------|------|
| id | UUID PK | |
| title | text | |
| agenda_notes | text | |
| status | varchar | 与 PRD §6.0：`DRAFT`/`LIVE`/`ENDING`/`ENDED`/`ARCHIVED` |
| started_at / ended_at | timestamptz | |
| default_recipients | jsonb | 邮箱数组 |
| storage_path | text | |
| created_at | timestamptz | |

### 6.2 `participant_sessions`

| 列 | 类型 | 备注 |
|----|------|------|
| id | UUID PK | |
| meeting_id | FK | |
| role | varchar | host/guest |
| display_name | text | |
| token_hash | text | 仅存哈希 |
| created_at / last_seen_at | timestamptz | |

**校验**：客户端携带 `Authorization: Bearer` 时，服务端对 token 做 **哈希后与 `token_hash` 比对**，并校验会话未过期、`meeting_id` 匹配；host 专属接口额外校验 `role=host`。

### 6.3 `media_uploads`

| 列 | 类型 | 备注 |
|----|------|------|
| id | UUID | upload_id |
| meeting_id | FK | |
| session_id | FK | |
| kind | varchar | host_recording / material |
| status | varchar | in_progress / completed / failed |
| manifest | jsonb | chunk 校验信息 |

### 6.4 `assets`

| 列 | 类型 | 备注 |
|----|------|------|
| id | UUID PK | |
| meeting_id | FK | |
| path | text | 对象存储路径 |
| mime | text | |
| size | bigint | |
| checksum | text | |

### 6.5 `transcripts`

| 列 | 类型 | 备注 |
|----|------|------|
| id | UUID PK | |
| meeting_id | FK | |
| revision | int | 从 1 递增；手动重试 ASR 产生新 revision |
| source_asset_id | UUID FK → assets，可空 | 触发本条转写的音视频 |
| status | varchar | pending / processing / success / failed |
| segments | jsonb | 含 start/end/text |
| error_detail | text | 可空 |
| updated_at | timestamptz | |

**约束**：`UNIQUE(meeting_id, revision)`。纪要生成读取：本场 **`status=success` 的最大 `revision`**，将 `segments` 拼成全文。

### 6.6 `minute_documents`

| 列 | 类型 | 备注 |
|----|------|------|
| meeting_id | FK | |
| version | int | |
| template_id | FK | |
| content_blocks | jsonb | |
| editor | text | |
| created_at | timestamptz | |

复合唯一：`(meeting_id, version)`。

### 6.7 `templates`

| 列 | 类型 | 备注 |
|----|------|------|
| id | UUID PK | |
| name | text | |
| schema | jsonb | 字段定义 |
| prompt | text | |

---

## 7. 边缘盒子集成契约（建议）

### 7.1 ASR

**请求**：`POST /transcribe`

```json
{
  "model": "from_config",
  "audio_uri": "http://meeting-server-internal/...",
  "language": "zh",
  "meeting_id": "uuid"
}
```

其中 `audio_uri` **须为短时有效**的内网下载 URL（预签名或一次性 token），由会议服务端签发，边缘仅内网拉取（§4.5）。

**响应**：

```json
{
  "segments": [{"start": 0.0, "end": 12.5, "text": "..."}],
  "language_detected": "zh"
}
```

### 7.2 LLM（纪要）

**请求**：`POST /v1/chat/completions`（兼容 OpenAI 格式）

- System：模板 prompt + 「输出合法 JSON」约束。
- User：拼接转写与议程。

**响应 JSON 示例**：

```json
{
  "summary": "...",
  "decisions": ["..."],
  "actions": [{"who": "...", "what": "...", "due": "..."}]
}
```

服务端校验 schema，失败则重试或标记人工介入。

---

## 8. 安全与可观测性（非本期重点）

本期以 **打通核心链路** 为主：在内网或可控 Demo 环境中，采用随机会话令牌、基本 MIME/大小校验即可。**不设硬性交付**：专项渗透对标、mTLS、密钥轮转、结构化审计日志、指标大盘与健康检查 SLA。

后续迭代再收口 PRD 中非功能章节中的安全与可观测条目。

---

## 9. 客户端实现要点（移动端）

| 能力 | 说明 |
|------|------|
| 录制 | MediaRecorder；**默认仅音频**（与 PRD §11.1）；`mime` 回退 `audio/webm`；视频配置开启时再请求摄像头 |
| 分片 | `timeslice` 或 `requestData` 定期切片 |
| 本地队列 | IndexedDB 记录未完成 chunk |
| 后台 | iOS Safari 后台停止录制需显著文案 |
| 清理 | 仅在服务端 `upload_ack` 后删 IndexedDB 与本场缓存 |

---

## 10. PRD 追溯矩阵

| PRD 章节 / ID | 设计章节 |
|----------------|-----------|
| PRD §6.0 状态机 | §4.1、`meetings.status` |
| §5.1, F-001～002 | §4.1～4.2, §5 API |
| §5.3, F-103～106 | §2.4, §4.3, §9 |
| F-104 | §4.3 |
| §5.4～5.5, F-201～204 | §2.5, §4.4 |
| §5.6, F-107 | §2.3, §4.1 状态 ENDING, §9 清理 |
| §5.7～5.8, F-401～405, F-501～505 | §4.5～4.7, §7 |
| F-601～605, §9 PRD 配置章 | §3.4, §7 |
| §8.2～8.5 PRD（延后补强） | §8 |

---

## 11. 本期已定假设与剩余问题（与 PRD §11 对齐）

### 11.1 已定

- **账号**：移动端 opaque 会话；Web 组织者/管理员采用项目选定的极简鉴权（口令 / IP 白名单等）。
- **音频优先**：移动端默认 **仅音频**；视频录制配置默认关闭，二期放开。
- **主持人分流**：主持人专用 URL 或验证码（PRD §5.2）。
- **转写**：合并完成默认自动入队；失败 Web 手动重试 → **新 revision**。
- **纪要输入**：须满足 PRD §5.7.2「至少一项非空」校验。

### 11.2 仍待与运维/现场约定

- `edge.max_concurrency` 默认值及是否需要任务优先级。
- `ARCHIVED` 是否首期启用及保留/删除策略。

---

## 12. 文档修订记录

| 版本 | 日期 | 说明 |
|------|------|------|
| 1.2 | 2026-05-08 | 对齐 PRD v1.2：统一状态机、转写 revision、纪要输入规则、API 认证列、邮件编码、音频默认 |
| 1.1 | 2026-05-08 | 突出本期核心链路打通；安全与可观测性合并为非重点备忘 |
| 1.0 | 2026-05-08 | 初稿，与 PRD v1.0 对齐 |

---

**文档结束**
