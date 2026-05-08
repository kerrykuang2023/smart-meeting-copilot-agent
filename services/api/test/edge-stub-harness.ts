import http from "node:http";
import type { AddressInfo } from "node:net";

/** E2E / Vitest 内置边缘 Stub，对齐 infra/edge-stub/server.mjs */
export async function startEdgeStubHarness(): Promise<{
  baseUrl: string;
  close: () => Promise<void>;
}> {
  const server = http.createServer((req, res) => {
    let body = "";
    req.on("data", (c) => {
      body += c;
    });
    req.on("end", () => {
      const url = req.url ?? "";
      if (req.method === "POST" && url.endsWith("/transcribe")) {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            segments: [
              {
                start: 0,
                end: 5,
                text: "端到端测试：本地 Stub 转写片段。",
              },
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
                    summary: "（E2E Stub）纪要概要",
                    decisions: ["（E2E Stub）决议"],
                    actions: [{ who: "团队", what: "跟进事项", due: "" }],
                  }),
                },
              },
            ],
          })
        );
        return;
      }
      res.writeHead(404);
      res.end();
    });
  });

  await new Promise<void>((resolve, reject) => {
    server.listen(0, "127.0.0.1", () => resolve());
    server.on("error", reject);
  });

  const addr = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  return {
    baseUrl,
    close: () =>
      new Promise((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve(undefined)));
      }),
  };
}
