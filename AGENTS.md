# Agent / 开发者执行纪律（与本仓库 PRD 对齐）

实施代码前必读：**[`docs/PRD-会议智能体.md`](docs/PRD-会议智能体.md)**、**[`docs/DESIGN-会议智能体.md`](docs/DESIGN-会议智能体.md)**、**[`docs/HARNESS-AND-SCAFFOLD.md`](docs/HARNESS-AND-SCAFFOLD.md)**。

## 硬规则

1. **会议状态**只允许 PRD §6.0 定义的枚举：`DRAFT`、`LIVE`、`ENDING`、`ENDED`、`ARCHIVED`。共享定义放在 `packages/shared-types`（创建该包后），禁止散落字符串。
2. **HTTP 形状**以 [`contracts/openapi.yaml`](../contracts/openapi.yaml) 为准；改接口先改契约再写实现。
3. **里程碑**：未完成 [`docs/HARNESS-AND-SCAFFOLD.md`](docs/HARNESS-AND-SCAFFOLD.md) §3 当前阶段 Gate，不开始下一里程碑的大特性。
4. **首期音频默认**：移动端录制默认不启用视频（PRD §11.1）；开关必须是配置项。
5. **转写**：合并完成后默认自动入队 ASR（可配置关闭）；手动重试产生 **新 `transcripts.revision`**（DESIGN §6.5）。
6. **纪要生成**：服务端必须校验 PRD §5.7.2「至少一项非空」再调用 LLM。
7. **主持人分流**：实现须符合 PRD §5.2（专用 URL 或验证码），参会会话不得具备 start/end。

## PR / 提交自检

- [ ] 是否更新了 OpenAPI（若有 API 变更）？
- [ ] 是否注明对应的 **F-xxx**？
- [ ] 若有里程碑级交付：是否在 [`docs/experience/`](docs/experience/) 追加一篇迭代小结并在 [`experience/README.md`](docs/experience/README.md) 登记？

## 文档优先级

若代码与 PRD/设计冲突：**先改文档达成共识，再改代码**；禁止静默偏离。
