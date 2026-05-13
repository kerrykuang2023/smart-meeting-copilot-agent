import fs from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import type { Pool } from "pg";
import nodemailer from "nodemailer";
import { eq, desc, and } from "drizzle-orm";
import { createDb } from "../db/index.js";
import {
  meetings,
  assets,
  transcripts,
  minuteDocuments,
  emailDeliveryLogs,
} from "../db/schema.js";
import type { TranscriptSegment } from "../db/schema.js";
import {
  JOB_EMAIL,
  JOB_TRANSCRIBE,
  type EmailJobPayload,
  type TranscribeJobPayload,
} from "./enqueue.js";

export type ClaimedJob = {
  id: string;
  kind: string;
  payload: unknown;
  attempts: number;
};

export async function claimNextJob(pool: Pool): Promise<ClaimedJob | null> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const sel = await client.query<{ id: string }>(
      `SELECT id FROM worker_jobs
       WHERE status = 'pending' AND available_at <= NOW()
       ORDER BY created_at ASC
       LIMIT 1
       FOR UPDATE SKIP LOCKED`
    );
    if (sel.rows.length === 0) {
      await client.query("COMMIT");
      return null;
    }
    const id = sel.rows[0]!.id;
    const upd = await client.query<{
      id: string;
      kind: string;
      payload: unknown;
      attempts: number;
    }>(
      `UPDATE worker_jobs SET status = 'processing' WHERE id = $1
       RETURNING id, kind, payload, attempts`,
      [id]
    );
    await client.query("COMMIT");
    const row = upd.rows[0]!;
    return {
      id: row.id,
      kind: row.kind,
      payload: row.payload,
      attempts: row.attempts,
    };
  } catch (e) {
    await client.query("ROLLBACK");
    throw e;
  } finally {
    client.release();
  }
}

async function completeJob(pool: Pool, jobId: string): Promise<void> {
  await pool.query(`DELETE FROM worker_jobs WHERE id = $1`, [jobId]);
}

async function failJobRetry(
  pool: Pool,
  jobId: string,
  errMsg: string,
  attempts: number
): Promise<void> {
  const maxAttempts = 8;
  if (attempts >= maxAttempts) {
    await pool.query(
      `UPDATE worker_jobs SET status = 'failed', last_error = $2 WHERE id = $1`,
      [jobId, errMsg]
    );
    return;
  }
  await pool.query(
    `UPDATE worker_jobs SET status = 'pending', attempts = attempts + 1,
      last_error = $2, available_at = NOW() + INTERVAL '3 seconds'
     WHERE id = $1`,
    [jobId, errMsg]
  );
}

function transcribeEndpoint(): string {
  const base = (process.env.EDGE_ASR_URL ?? "http://127.0.0.1:9080").replace(
    /\/$/,
    ""
  );
  return base.endsWith("/transcribe") ? base : `${base}/transcribe`;
}

function segmentsFromStub(json: unknown): TranscriptSegment[] | null {
  if (!json || typeof json !== "object") return null;
  const segments = (json as { segments?: unknown }).segments;
  if (!Array.isArray(segments)) return null;
  const out: TranscriptSegment[] = [];
  for (const s of segments) {
    if (
      !s ||
      typeof s !== "object" ||
      typeof (s as { text?: unknown }).text !== "string"
    )
      continue;
    const start = Number((s as { start?: unknown }).start ?? 0);
    const end = Number((s as { end?: unknown }).end ?? 0);
    out.push({ start, end, text: (s as { text: string }).text });
  }
  return out.length ? out : null;
}

async function handleTranscribe(
  pool: Pool,
  job: ClaimedJob
): Promise<void> {
  const payload = payloadTranscribe(job.payload);

  const db = createDb(pool);

  const [asset] = await db
    .select()
    .from(assets)
    .where(eq(assets.id, payload.assetId))
    .limit(1);
  if (!asset || asset.meetingId !== payload.meetingId) {
    await completeJob(pool, job.id);
    return;
  }

  const [meeting] = await db
    .select()
    .from(meetings)
    .where(eq(meetings.id, payload.meetingId))
    .limit(1);
  if (!meeting) {
    await completeJob(pool, job.id);
    return;
  }

  const maxQ = await pool.query<{ m: string }>(
    `SELECT COALESCE(MAX(revision), 0)::text AS m FROM transcripts WHERE meeting_id = $1`,
    [payload.meetingId]
  );
  const nextRev = Number(maxQ.rows[0]?.m ?? "0") + 1;

  const transcriptId = randomUUID();
  await db.insert(transcripts).values({
    id: transcriptId,
    meetingId: payload.meetingId,
    revision: nextRev,
    sourceAssetId: payload.assetId,
    status: "processing",
    segments: null,
    errorDetail: null,
  });

  try {
    const url = transcribeEndpoint();
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        meeting_id: payload.meetingId,
        asset_id: payload.assetId,
      }),
    });
    if (!res.ok) {
      throw new Error(`asr_http_${res.status}`);
    }
    const json: unknown = await res.json();
    const segments = segmentsFromStub(json);
    if (!segments) {
      throw new Error("asr_invalid_segments");
    }

    await db
      .update(transcripts)
      .set({
        status: "success",
        segments,
        errorDetail: null,
        updatedAt: new Date(),
      })
      .where(eq(transcripts.id, transcriptId));

    await completeJob(pool, job.id);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    await db
      .update(transcripts)
      .set({
        status: "failed",
        errorDetail: msg,
        updatedAt: new Date(),
      })
      .where(eq(transcripts.id, transcriptId));
    await failJobRetry(pool, job.id, msg, job.attempts);
  }
}

function payloadTranscribe(raw: unknown): TranscribeJobPayload {
  const o = raw as TranscribeJobPayload;
  if (!o.meetingId || !o.assetId) throw new Error("bad_transcribe_payload");
  return o;
}

function payloadEmail(raw: unknown): EmailJobPayload {
  const o = raw as EmailJobPayload;
  if (!o.meetingId || !Array.isArray(o.recipients)) {
    throw new Error("bad_email_payload");
  }
  return o;
}

async function handleEmail(pool: Pool, job: ClaimedJob): Promise<void> {
  const payload = payloadEmail(job.payload);
  const db = createDb(pool);

  const [meeting] = await db
    .select()
    .from(meetings)
    .where(eq(meetings.id, payload.meetingId))
    .limit(1);
  if (!meeting) {
    await completeJob(pool, job.id);
    return;
  }

  let minuteRow = null as typeof minuteDocuments.$inferSelect | null;
  if (payload.minuteVersion != null) {
    const rows = await db
      .select()
      .from(minuteDocuments)
      .where(
        and(
          eq(minuteDocuments.meetingId, payload.meetingId),
          eq(minuteDocuments.version, payload.minuteVersion)
        )
      )
      .limit(1);
    minuteRow = rows[0] ?? null;
  } else {
    const rows = await db
      .select()
      .from(minuteDocuments)
      .where(eq(minuteDocuments.meetingId, payload.meetingId))
      .orderBy(desc(minuteDocuments.version))
      .limit(1);
    minuteRow = rows[0] ?? null;
  }

  const logId = randomUUID();
  await db.insert(emailDeliveryLogs).values({
    id: logId,
    meetingId: payload.meetingId,
    workerJobId: job.id,
    recipients: payload.recipients,
    status: "pending",
    messageId: null,
    errorDetail: null,
  });

  const useJson = process.env.SMTP_USE_JSON_TRANSPORT === "true";
  const transport = useJson
    ? nodemailer.createTransport({ jsonTransport: true })
    : nodemailer.createTransport({
        host: process.env.SMTP_HOST ?? "localhost",
        port: Number(process.env.SMTP_PORT ?? "1025"),
        secure: process.env.SMTP_TLS === "true",
        auth:
          process.env.SMTP_USER || process.env.SMTP_PASSWORD
            ? {
                user: process.env.SMTP_USER ?? "",
                pass: process.env.SMTP_PASSWORD ?? "",
              }
            : undefined,
      });

  const subject = `会议纪要 — ${meeting.title}`;
  const defaultKeys = ["summary", "decisions", "actions"];
  const keys =
    payload.includeMinuteKeys?.filter(Boolean).length ?
      payload.includeMinuteKeys!
    : defaultKeys;

  const htmlBody = minuteRow
    ? minuteKeysToHtml(
        minuteRow.contentBlocks as Record<string, unknown>,
        keys,
        meeting.title,
      )
    : `<p>（无纪要正文，会议：${escapeHtml(meeting.title)}）</p>`;

  const nodemailerAttachments: { filename: string; content: Buffer }[] = [];
  for (const aid of payload.attachmentAssetIds ?? []) {
    const rows = await db
      .select()
      .from(assets)
      .where(
        and(eq(assets.id, aid), eq(assets.meetingId, payload.meetingId)),
      )
      .limit(1);
    const a = rows[0];
    if (!a) continue;
    const fp = path.join(meeting.storagePath, ...a.relativePath.split("/"));
    try {
      const buf = await fs.readFile(fp);
      nodemailerAttachments.push({
        filename: path.basename(a.relativePath),
        content: buf,
      });
    } catch {
      // 跳过单个附件读取失败，正文仍可发送
    }
  }

  try {
    const info = await transport.sendMail({
      from: process.env.SMTP_FROM ?? "noreply@meetings.local",
      to: payload.recipients.join(", "),
      subject,
      html: `<html><head><meta charset="UTF-8"/></head><body>${htmlBody}</body></html>`,
      attachments:
        nodemailerAttachments.length > 0 ? nodemailerAttachments : undefined,
    });
    const mid =
      typeof info.messageId === "string" ? info.messageId : "sent";
    await db
      .update(emailDeliveryLogs)
      .set({ status: "success", messageId: mid, errorDetail: null })
      .where(eq(emailDeliveryLogs.id, logId));
    await completeJob(pool, job.id);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    await db
      .update(emailDeliveryLogs)
      .set({ status: "failed", errorDetail: msg })
      .where(eq(emailDeliveryLogs.id, logId));
    await failJobRetry(pool, job.id, msg, job.attempts);
  }
}

function minuteKeysToHtml(
  blocks: Record<string, unknown>,
  keys: string[],
  meetingTitle: string,
): string {
  const parts: string[] = [];
  for (const k of keys) {
    if (!Object.prototype.hasOwnProperty.call(blocks, k)) continue;
    const v = blocks[k];
    parts.push(
      `<section><h2>${escapeHtml(k)}</h2><pre>${escapeHtml(JSON.stringify(v, null, 2))}</pre></section>`,
    );
  }
  if (!parts.length) {
    return `<p>（所选纪要区块无内容 — ${escapeHtml(meetingTitle)}）</p>`;
  }
  return parts.join("\n");
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** 处理下一条任务；已处理返回 true，队列空返回 false */
export async function processNextJob(pool: Pool): Promise<boolean> {
  const job = await claimNextJob(pool);
  if (!job) return false;

  try {
    if (job.kind === JOB_TRANSCRIBE) {
      await handleTranscribe(pool, job);
    } else if (job.kind === JOB_EMAIL) {
      await handleEmail(pool, job);
    } else {
      await pool.query(`DELETE FROM worker_jobs WHERE id = $1`, [job.id]);
    }
    return true;
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    await failJobRetry(pool, job.id, msg, job.attempts);
    return true;
  }
}

/** 测试 / 脚本：清空队列直到为空（单线程） */
export async function drainJobQueue(pool: Pool, maxLoops = 100): Promise<void> {
  for (let i = 0; i < maxLoops; i++) {
    const more = await processNextJob(pool);
    if (!more) return;
  }
  throw new Error("drainJobQueue_exceeded_max_loops");
}
