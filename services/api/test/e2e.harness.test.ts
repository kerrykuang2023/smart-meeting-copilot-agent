import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from "vitest";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import path from "node:path";
import { tmpdir } from "node:os";
import { Pool } from "pg";
import { buildApp } from "../src/app.js";
import { sha256BufferHex } from "../src/routes/uploads.js";
import { drainJobQueue } from "../src/jobs/runner.js";
import { startEdgeStubHarness } from "./edge-stub-harness.js";

const dbUrl = process.env.DATABASE_URL;

/**
 * M6：端到端 Harness — 创建→主持 LIVE→上传合并→自动 ASR 入队→Worker 消费 Stub→纪要生成→邮件入队→Worker JSON SMTP。
 * 需 DATABASE_URL；内置 Edge Stub；SMTP_USE_JSON_TRANSPORT。
 */
describe.skipIf(!dbUrl)("E2E harness (M6)", () => {
  let pool: Pool | undefined;
  let app: Awaited<ReturnType<typeof buildApp>> | undefined;
  let dataRoot: string;
  let stub: Awaited<ReturnType<typeof startEdgeStubHarness>> | undefined;
  let suiteReady = false;

  const ORG = "e2e-harness-org-token";

  beforeAll(async () => {
    dataRoot = await mkdtemp(path.join(tmpdir(), "mc-e2e-"));
    process.env.NODE_ENV = "test";
    process.env.ORGANIZER_API_TOKEN = ORG;
    process.env.ASR_AUTO_ENQUEUE_AFTER_MERGE = "true";
    process.env.SMTP_USE_JSON_TRANSPORT = "true";

    stub = await startEdgeStubHarness();
    process.env.EDGE_ASR_URL = stub.baseUrl;
    process.env.EDGE_LLM_URL = `${stub.baseUrl}/v1/chat/completions`;

    pool = new Pool({ connectionString: dbUrl });
    try {
      app = await buildApp(pool, {
        dataRoot,
        publicBaseUrl: "http://e2e.example",
        organizerApiToken: ORG,
      });
      suiteReady = true;
    } catch (err) {
      console.warn("[E2E harness] database unreachable — skipping:", err);
      await pool.end().catch(() => {});
      pool = undefined;
      app = undefined;
    }
  });

  beforeEach(async () => {
    if (!suiteReady || !pool) return;
    await pool.query("DELETE FROM worker_jobs");
    await pool.query("DELETE FROM meetings");
  });

  afterAll(async () => {
    if (app) await app.close();
    if (pool) await pool.end();
    if (stub) await stub.close();
    await rm(dataRoot, { recursive: true, force: true });
  });

  it("full pipeline: upload→ASR→minutes→email", async ({ skip }) => {
    if (!suiteReady || !app || !pool) return skip();

    const orgHeaders = {
      authorization: `Bearer ${ORG}`,
      "content-type": "application/json",
    };

    const cre = await app.inject({
      method: "POST",
      url: "/api/meetings",
      payload: {
        title: "E2E 会议",
        agendaNotes: "议程备份（§5.7.2）",
        defaultRecipients: ["archive@example.com"],
      },
    });
    expect(cre.statusCode).toBe(201);
    const meetingId = (cre.json() as { id: string }).id;

    const secq = await pool.query<{ host_secret: string }>(
      "SELECT host_secret FROM meetings WHERE id = $1",
      [meetingId],
    );
    const hostSecret = secq.rows[0]!.host_secret;

    const sess = await app.inject({
      method: "POST",
      url: `/api/meetings/${meetingId}/sessions`,
      payload: { hostSecret, displayName: "E2E主持" },
    });
    expect(sess.statusCode).toBe(200);
    const hostToken = (sess.json() as { token: string }).token;
    const hostAuth = { authorization: `Bearer ${hostToken}` };

    const start = await app.inject({
      method: "POST",
      url: `/api/meetings/${meetingId}/start`,
      headers: hostAuth,
    });
    expect(start.statusCode).toBe(200);

    const uploadId = randomUUID();
    const init = await app.inject({
      method: "POST",
      url: "/api/uploads/init",
      headers: { ...hostAuth, "content-type": "application/json" },
      payload: {
        uploadId,
        fileName: "e2e.webm",
        mime: "audio/webm",
        totalSize: 10,
        chunkSize: 10,
        mediaType: "host_audio",
      },
    });
    expect(init.statusCode).toBe(200);

    const chunk = Buffer.alloc(10, 0xd0);
    const put = await app.inject({
      method: "PUT",
      url: `/api/uploads/${uploadId}/chunks/0`,
      headers: {
        ...hostAuth,
        "content-type": "application/octet-stream",
        "x-chunk-sha256": sha256BufferHex(chunk),
      },
      payload: chunk,
    });
    expect(put.statusCode).toBe(204);

    const done = await app.inject({
      method: "POST",
      url: `/api/uploads/${uploadId}/complete`,
      headers: hostAuth,
    });
    expect(done.statusCode).toBe(200);
    const assetId = (done.json() as { assetId: string }).assetId;

    await drainJobQueue(pool);

    const latest = await app.inject({
      method: "GET",
      url: `/api/meetings/${meetingId}/transcripts/latest`,
      headers: orgHeaders,
    });
    expect(latest.statusCode).toBe(200);
    const tj = latest.json() as { transcript: { status: string } | null };
    expect(tj.transcript?.status).toBe("success");

    const gen = await app.inject({
      method: "POST",
      url: `/api/meetings/${meetingId}/minutes/generate`,
      headers: orgHeaders,
      payload: {},
    });
    expect(gen.statusCode).toBe(200);

    const versions = await app.inject({
      method: "GET",
      url: `/api/meetings/${meetingId}/minutes/versions`,
      headers: orgHeaders,
    });
    expect(versions.statusCode).toBe(200);
    expect((versions.json() as { versions: unknown[] }).versions.length).toBe(
      1,
    );

    const files = await app.inject({
      method: "GET",
      url: `/api/meetings/${meetingId}/files`,
      headers: orgHeaders,
    });
    expect(files.statusCode).toBe(200);
    expect((files.json() as { files: { assetId: string }[] }).files.some((f) => f.assetId === assetId)).toBe(true);

    const mail = await app.inject({
      method: "POST",
      url: `/api/meetings/${meetingId}/email/send`,
      headers: orgHeaders,
      payload: { recipients: ["e2e-user@example.com"] },
    });
    expect(mail.statusCode).toBe(202);

    await drainJobQueue(pool);

    const logs = await pool.query<{ status: string }>(
      `SELECT status FROM email_delivery_logs WHERE meeting_id = $1 ORDER BY created_at DESC LIMIT 1`,
      [meetingId],
    );
    expect(logs.rows[0]?.status).toBe("success");
  });

  it("presence: heartbeat then list (participant Bearer)", async ({
    skip,
  }) => {
    if (!suiteReady || !app || !pool) return skip();

    const cre = await app.inject({
      method: "POST",
      url: "/api/meetings",
      payload: { title: "在场测试" },
    });
    const meetingId = (cre.json() as { id: string }).id;
    const secq = await pool.query<{ host_secret: string }>(
      "SELECT host_secret FROM meetings WHERE id = $1",
      [meetingId],
    );
    const hostSecret = secq.rows[0]!.host_secret;
    const sess = await app.inject({
      method: "POST",
      url: `/api/meetings/${meetingId}/sessions`,
      payload: { hostSecret, displayName: "P1" },
    });
    const token = (sess.json() as { token: string }).token;
    const auth = { authorization: `Bearer ${token}` };

    const hb = await app.inject({
      method: "POST",
      url: `/api/meetings/${meetingId}/presence/heartbeat`,
      headers: auth,
    });
    expect(hb.statusCode).toBe(200);

    const list = await app.inject({
      method: "GET",
      url: `/api/meetings/${meetingId}/presence`,
      headers: auth,
    });
    expect(list.statusCode).toBe(200);
    expect(
      (list.json() as { sessions: unknown[] }).sessions.length,
    ).toBeGreaterThanOrEqual(1);
  });
});
