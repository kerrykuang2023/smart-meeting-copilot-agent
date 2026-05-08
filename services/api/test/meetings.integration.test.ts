import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from "vitest";
import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import path from "node:path";
import { tmpdir } from "node:os";
import { Pool } from "pg";
import { buildApp } from "../src/app.js";
import { sha256BufferHex } from "../src/routes/uploads.js";

const dbUrl = process.env.DATABASE_URL;

/**
 * F-001 创建会议 + 存储目录
 * F-002 二维码 / 分流 URL payload
 * F-006 历史列表倒序
 *
 * M2：participant session（opaque Bearer）、主持 lifecycle、分片上传（F-103～F-106）。
 * M3：在场 heartbeat（F-203）；访客素材上传 material。
 *
 * 未配置 DATABASE_URL：整文件跳过。
 * 配置了但库不可达：各用例 skip（避免 CI 本地混跑误报）。
 */
describe.skipIf(!dbUrl)("meetings API (M1–M3)", () => {
  let pool: Pool | undefined;
  let app: Awaited<ReturnType<typeof buildApp>> | undefined;
  let dataRoot: string;
  let suiteReady = false;

  beforeAll(async () => {
    dataRoot = await mkdtemp(path.join(tmpdir(), "mc-api-"));
    process.env.NODE_ENV = "test";
    process.env.ORGANIZER_API_TOKEN ??= "harness-test-org";
    process.env.ASR_AUTO_ENQUEUE_AFTER_MERGE = "false";

    pool = new Pool({ connectionString: dbUrl });
    try {
      app = await buildApp(pool, {
        dataRoot,
        publicBaseUrl: "http://fixture.example",
        organizerApiToken: process.env.ORGANIZER_API_TOKEN,
      });
      suiteReady = true;
    } catch (err) {
      console.warn(
        "[M1 integration] database unreachable — skipping tests:",
        err,
      );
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

  async function createMeetingWithSecrets(): Promise<{
    id: string;
    joinSecret: string;
    hostSecret: string;
  }> {
    if (!suiteReady || !app || !pool) {
      throw new Error("suite not ready");
    }
    const res = await app.inject({
      method: "POST",
      url: "/api/meetings",
      payload: { title: "fixture" },
    });
    expect(res.statusCode).toBe(201);
    const { id } = res.json() as { id: string };
    const q = await pool.query<{ join_secret: string; host_secret: string }>(
      "SELECT join_secret, host_secret FROM meetings WHERE id = $1",
      [id],
    );
    const row = q.rows[0];
    expect(row).toBeDefined();
    return {
      id,
      joinSecret: row!.join_secret,
      hostSecret: row!.host_secret,
    };
  }

  async function hostBearerLive(): Promise<{
    meetingId: string;
    token: string;
    joinSecret: string;
  }> {
    const { id, hostSecret, joinSecret } = await createMeetingWithSecrets();
    const sess = await app!.inject({
      method: "POST",
      url: `/api/meetings/${id}/sessions`,
      payload: { hostSecret, displayName: "主持人" },
    });
    expect(sess.statusCode).toBe(200);
    const { token } = sess.json() as { token: string };
    const start = await app!.inject({
      method: "POST",
      url: `/api/meetings/${id}/start`,
      headers: { authorization: `Bearer ${token}` },
    });
    expect(start.statusCode).toBe(200);
    return { meetingId: id, token, joinSecret };
  }

  afterAll(async () => {
    if (app) await app.close();
    if (pool) await pool.end();
    await rm(dataRoot, { recursive: true, force: true });
  });

  it("POST /api/meetings — F-001 DRAFT + disk dir", async ({ skip }) => {
    if (!suiteReady || !app) return skip();

    const res = await app.inject({
      method: "POST",
      url: "/api/meetings",
      payload: {
        title: "立项会",
        agendaNotes: "预算",
        defaultRecipients: ["lead@company.example"],
      },
    });

    expect(res.statusCode).toBe(201);
    const body = res.json() as {
      id: string;
      status: string;
      title: string;
      agendaNotes?: string;
    };
    expect(body.status).toBe("DRAFT");
    expect(body.title).toBe("立项会");
    expect(body.agendaNotes).toBe("预算");

    const q = await app.inject({
      method: "GET",
      url: `/api/meetings/${body.id}/qrcode`,
    });
    expect(q.statusCode).toBe(200);
    const qbody = q.json() as {
      guestJoinUrl: string;
      hostJoinUrl: string;
    };
    expect(qbody.guestJoinUrl).toContain(`/join/${body.id}?k=`);
    expect(qbody.hostJoinUrl).toContain(`/join/${body.id}/host?k=`);
    expect(qbody.hostJoinUrl).not.toBe(qbody.guestJoinUrl);
  });

  it("GET /api/meetings — F-006 列表倒序", async ({ skip }) => {
    if (!suiteReady || !app) return skip();

    await app.inject({
      method: "POST",
      url: "/api/meetings",
      payload: { title: "先创建" },
    });
    await new Promise((r) => setTimeout(r, 50));
    await app.inject({
      method: "POST",
      url: "/api/meetings",
      payload: { title: "后创建" },
    });

    const list = await app.inject({ method: "GET", url: "/api/meetings" });
    expect(list.statusCode).toBe(200);
    const arr = list.json() as { title: string }[];
    expect(arr.length).toBe(2);
    expect(arr[0].title).toBe("后创建");
    expect(arr[1].title).toBe("先创建");
  });

  it("M2 host session + start/end/finalize", async ({ skip }) => {
    if (!suiteReady || !app || !pool) return skip();

    const { id, hostSecret } = await createMeetingWithSecrets();

    const sess = await app.inject({
      method: "POST",
      url: `/api/meetings/${id}/sessions`,
      payload: { hostSecret, displayName: "主持人" },
    });
    expect(sess.statusCode).toBe(200);
    const { token, role, meetingId } = sess.json() as {
      token: string;
      role: string;
      meetingId: string;
    };
    expect(role).toBe("host");
    expect(meetingId).toBe(id);

    const auth = { authorization: `Bearer ${token}` };

    const start = await app.inject({
      method: "POST",
      url: `/api/meetings/${id}/start`,
      headers: auth,
    });
    expect(start.statusCode).toBe(200);
    expect((start.json() as { status: string }).status).toBe("LIVE");

    const end = await app.inject({
      method: "POST",
      url: `/api/meetings/${id}/end`,
      headers: auth,
    });
    expect(end.statusCode).toBe(200);
    expect((end.json() as { status: string }).status).toBe("ENDING");

    const fin = await app.inject({
      method: "POST",
      url: `/api/meetings/${id}/finalize`,
      headers: auth,
    });
    expect(fin.statusCode).toBe(200);
    expect((fin.json() as { status: string }).status).toBe("ENDED");

    const fin2 = await app.inject({
      method: "POST",
      url: `/api/meetings/${id}/finalize`,
      headers: auth,
    });
    expect(fin2.statusCode).toBe(409);
  });

  it("M2 guest Bearer cannot start meeting", async ({ skip }) => {
    if (!suiteReady || !app || !pool) return skip();

    const { id, joinSecret } = await createMeetingWithSecrets();

    const sess = await app.inject({
      method: "POST",
      url: `/api/meetings/${id}/sessions`,
      payload: { joinSecret, displayName: "访客" },
    });
    expect(sess.statusCode).toBe(200);
    const { token, role } = sess.json() as { token: string; role: string };
    expect(role).toBe("guest");

    const start = await app.inject({
      method: "POST",
      url: `/api/meetings/${id}/start`,
      headers: { authorization: `Bearer ${token}` },
    });
    expect(start.statusCode).toBe(403);
    expect((start.json() as { error: string }).error).toBe("wrong_role");
  });

  it("M2 invalid join secret → 401", async ({ skip }) => {
    if (!suiteReady || !app || !pool) return skip();

    const { id } = await createMeetingWithSecrets();

    const sess = await app.inject({
      method: "POST",
      url: `/api/meetings/${id}/sessions`,
      payload: { joinSecret: "wrong", displayName: "x" },
    });
    expect(sess.statusCode).toBe(401);
    expect((sess.json() as { error: string }).error).toBe("invalid_secret");
  });

  it("M2 F-104 分片上传 — init/chunk/status/complete + 合并文件", async ({
    skip,
  }) => {
    if (!suiteReady || !app || !pool) return skip();

    const { meetingId, token } = await hostBearerLive();
    const uploadId = randomUUID();
    const auth = { authorization: `Bearer ${token}` };

    const init = await app.inject({
      method: "POST",
      url: "/api/uploads/init",
      headers: { ...auth, "content-type": "application/json" },
      payload: {
        uploadId,
        fileName: "track.webm",
        mime: "audio/webm",
        totalSize: 25,
        chunkSize: 10,
        mediaType: "host_audio",
      },
    });
    expect(init.statusCode).toBe(200);
    expect((init.json() as { chunkCount: number }).chunkCount).toBe(3);

    const c0 = Buffer.alloc(10, 0xa1);
    const c1 = Buffer.alloc(10, 0xb2);
    const c2 = Buffer.alloc(5, 0xc3);
    const merged = Buffer.concat([c0, c1, c2]);

    async function putChunk(index: number, buf: Buffer) {
      return app.inject({
        method: "PUT",
        url: `/api/uploads/${uploadId}/chunks/${index}`,
        headers: {
          ...auth,
          "content-type": "application/octet-stream",
          "x-chunk-sha256": sha256BufferHex(buf),
        },
        payload: buf,
      });
    }

    expect((await putChunk(0, c0)).statusCode).toBe(204);

    const st1 = await app.inject({
      method: "GET",
      url: `/api/uploads/${uploadId}/status`,
      headers: auth,
    });
    expect(st1.statusCode).toBe(200);
    expect((st1.json() as { receivedChunks: number[] }).receivedChunks).toEqual([
      0,
    ]);

    expect((await putChunk(1, c1)).statusCode).toBe(204);
    expect((await putChunk(2, c2)).statusCode).toBe(204);

    const done = await app.inject({
      method: "POST",
      url: `/api/uploads/${uploadId}/complete`,
      headers: auth,
    });
    expect(done.statusCode).toBe(200);
    const body = done.json() as {
      checksumSha256: string;
      relativePath: string;
    };
    expect(body.checksumSha256).toBe(sha256BufferHex(merged));

    const q = await pool.query<{ storage_path: string }>(
      "SELECT storage_path FROM meetings WHERE id = $1",
      [meetingId],
    );
    const root = q.rows[0]!.storage_path;
    const abs = path.join(root, ...body.relativePath.split("/"));
    const disk = await readFile(abs);
    expect(disk.equals(merged)).toBe(true);
  });

  it("M2 DRAFT 会议禁止上传 init → 409", async ({ skip }) => {
    if (!suiteReady || !app || !pool) return skip();

    const { id, hostSecret } = await createMeetingWithSecrets();
    const sess = await app.inject({
      method: "POST",
      url: `/api/meetings/${id}/sessions`,
      payload: { hostSecret, displayName: "主持人" },
    });
    expect(sess.statusCode).toBe(200);
    const { token } = sess.json() as { token: string };

    const init = await app.inject({
      method: "POST",
      url: "/api/uploads/init",
      headers: {
        authorization: `Bearer ${token}`,
        "content-type": "application/json",
      },
      payload: {
        uploadId: randomUUID(),
        fileName: "x.webm",
        mime: "audio/webm",
        totalSize: 10,
        chunkSize: 10,
        mediaType: "host_audio",
      },
    });
    expect(init.statusCode).toBe(409);
    expect((init.json() as { error: string }).error).toBe(
      "meeting_not_uploadable",
    );
  });

  it("M2 访客 Bearer 不可写主持人 upload 分片 → 403", async ({ skip }) => {
    if (!suiteReady || !app || !pool) return skip();

    const { meetingId, token: hostToken, joinSecret } =
      await hostBearerLive();
    const uploadId = randomUUID();
    const hostAuth = { authorization: `Bearer ${hostToken}` };

    const init = await app.inject({
      method: "POST",
      url: "/api/uploads/init",
      headers: { ...hostAuth, "content-type": "application/json" },
      payload: {
        uploadId,
        fileName: "h.webm",
        mime: "audio/webm",
        totalSize: 10,
        chunkSize: 10,
        mediaType: "host_audio",
      },
    });
    expect(init.statusCode).toBe(200);

    const gs = await app.inject({
      method: "POST",
      url: `/api/meetings/${meetingId}/sessions`,
      payload: { joinSecret, displayName: "访客" },
    });
    expect(gs.statusCode).toBe(200);
    const guestToken = (gs.json() as { token: string }).token;

    const chunk = Buffer.alloc(10, 1);
    const put = await app.inject({
      method: "PUT",
      url: `/api/uploads/${uploadId}/chunks/0`,
      headers: {
        authorization: `Bearer ${guestToken}`,
        "content-type": "application/octet-stream",
        "x-chunk-sha256": sha256BufferHex(chunk),
      },
      payload: chunk,
    });
    expect(put.statusCode).toBe(403);
    expect((put.json() as { error: string }).error).toBe("upload_forbidden");
  });

  it("M3 presence heartbeat + list", async ({ skip }) => {
    if (!suiteReady || !app || !pool) return skip();

    const { meetingId, token } = await hostBearerLive();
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

  it("M3 guest material upload completes", async ({ skip }) => {
    if (!suiteReady || !app || !pool) return skip();

    const { meetingId, joinSecret } = await hostBearerLive();
    const guest = await app.inject({
      method: "POST",
      url: `/api/meetings/${meetingId}/sessions`,
      payload: { joinSecret, displayName: "材料访客" },
    });
    expect(guest.statusCode).toBe(200);
    const guestTok = (guest.json() as { token: string }).token;
    const guestAuth = { authorization: `Bearer ${guestTok}` };
    const uploadId = randomUUID();
    const init = await app.inject({
      method: "POST",
      url: "/api/uploads/init",
      headers: { ...guestAuth, "content-type": "application/json" },
      payload: {
        uploadId,
        fileName: "notes.txt",
        mime: "text/plain",
        totalSize: 4,
        chunkSize: 4,
        mediaType: "material",
      },
    });
    expect(init.statusCode).toBe(200);
    const buf = Buffer.from("test");
    const put = await app.inject({
      method: "PUT",
      url: `/api/uploads/${uploadId}/chunks/0`,
      headers: {
        ...guestAuth,
        "content-type": "application/octet-stream",
        "x-chunk-sha256": sha256BufferHex(buf),
      },
      payload: buf,
    });
    expect(put.statusCode).toBe(204);
    const cmp = await app.inject({
      method: "POST",
      url: `/api/uploads/${uploadId}/complete`,
      headers: guestAuth,
    });
    expect(cmp.statusCode).toBe(200);
    expect((cmp.json() as { status: string }).status).toBe("completed");
  });
});
