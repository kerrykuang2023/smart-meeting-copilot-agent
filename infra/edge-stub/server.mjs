/**
 * 开发用边缘 Stub — 对齐 DESIGN §7
 * 启动：cd infra/edge-stub && npm install && npm start （仅当需要 Node 内置 http 时 npm install 可不执行，零依赖）
 */
import http from "http";

const PORT = process.env.PORT || 9080;

const server = http.createServer((req, res) => {
  let body = "";
  req.on("data", (c) => (body += c));
  req.on("end", () => {
    const url = req.url || "";

    if (req.method === "POST" && url.endsWith("/transcribe")) {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          segments: [
            { start: 0, end: 5.0, text: "(stub) 欢迎使用会议智能体本地 stub。" },
          ],
          language_detected: "zh",
        })
      );
      return;
    }

    if (req.method === "POST" && url.includes("/chat/completions")) {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          choices: [
            {
              message: {
                role: "assistant",
                content: JSON.stringify({
                  summary: "（stub）会议概要",
                  decisions: ["（stub）决议一条"],
                  actions: [{ who: "待定", what: "（stub）行动项", due: "" }],
                }),
              },
            },
          ],
        })
      );
      return;
    }

    if (req.method === "GET" && url === "/health") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: true }));
      return;
    }

    res.writeHead(404);
    res.end();
  });
});

server.listen(PORT, () => {
  console.log(`edge-stub listening on ${PORT}`);
});
