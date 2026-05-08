本地开发时模拟边缘盒子 ASR + LLM。

```bash
node server.mjs
# 或 PORT=9080 node server.mjs
```

环境变量：`EDGE_ASR_URL` 为 **不含 `/transcribe` 的基地址**，例如 `http://127.0.0.1:9080`（Worker 会请求 `${EDGE_ASR_URL}/transcribe`）；`EDGE_LLM_URL` 为完整 Chat Completions 路径，例如 `http://127.0.0.1:9080/v1/chat/completions`。
