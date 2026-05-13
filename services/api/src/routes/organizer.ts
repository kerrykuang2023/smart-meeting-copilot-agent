import { randomUUID } from "node:crypto";
import type { Pool } from "pg";
import { eq, desc, and } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { Db } from "../db/index.js";
import {
  meetings,
  assets,
  transcripts,
  minuteDocuments,
  emailDeliveryLogs,
} from "../db/schema.js";
import type { TranscriptSegment } from "../db/schema.js";
import { buildRequireOrganizer } from "../auth/organizer-auth.js";
import {
  enqueueEmailJob,
  enqueueTranscribeJob,
} from "../jobs/enqueue.js";

export type OrganizerRoutesOpts = {
  db: Db;
  pool: Pool;
  organizerApiToken?: string;
};

function transcriptToText(segments: TranscriptSegment[] | null): string {
  if (!segments?.length) return "";
  return segments.map((s) => s.text).join("\n");
}

function minuteTemplatePromptSuffix(id?: string): string {
  if (id === "boardroom") return "偏向管理层决议与风险结论";
  if (id === "standup") return "简短同步体例，段落精炼";
  return "标准概要/决议/行动项结构（summary/decisions/actions）";
}

const transcribeBodySchema = z.object({
  assetId: z.string().uuid(),
});

const generateMinutesSchema = z.object({
  supplementaryText: z.string().optional(),
  templateId: z.enum(["standard", "boardroom", "standup"]).optional(),
});

const saveMinutesSchema = z.object({
  contentBlocks: z.record(z.string(), z.any()),
  editor: z.string().optional(),
});

const sendEmailSchema = z.object({
  recipients: z.array(z.string().email()).optional(),
  minuteVersion: z.number().int().positive().optional(),
  includeMinuteKeys: z.array(z.string().min(1)).optional(),
  attachmentAssetIds: z.array(z.string().uuid()).optional(),
});

export async function registerOrganizerRoutes(
  app: FastifyInstance,
  opts: OrganizerRoutesOpts
) {
  const { db, pool } = opts;
  const requireOrg = buildRequireOrganizer(opts.organizerApiToken);

  app.get(
    "/meetings/:meetingId/files",
    { preHandler: requireOrg },
    async (request, reply) => {
      const meetingId = z
        .string()
        .uuid()
        .parse((request.params as { meetingId: string }).meetingId);
      const rows = await db
        .select()
        .from(assets)
        .where(eq(assets.meetingId, meetingId));
      reply.send({
        meetingId,
        files: rows.map((a) => ({
          assetId: a.id,
          kind: a.kind,
          relativePath: a.relativePath,
          mime: a.mime,
          sizeBytes: a.sizeBytes,
          checksumSha256: a.checksumSha256,
          uploadId: a.uploadId,
          createdAt: a.createdAt,
        })),
      });
    }
  );

  app.get(
    "/meetings/:meetingId/transcripts/latest",
    { preHandler: requireOrg },
    async (request, reply) => {
      const meetingId = z
        .string()
        .uuid()
        .parse((request.params as { meetingId: string }).meetingId);
      const rows = await db
        .select()
        .from(transcripts)
        .where(
          and(eq(transcripts.meetingId, meetingId), eq(transcripts.status, "success"))
        )
        .orderBy(desc(transcripts.revision))
        .limit(1);
      const row = rows[0];
      if (!row) {
        return reply.send({
          meetingId,
          transcript: null,
        });
      }
      reply.send({
        meetingId,
        transcript: {
          id: row.id,
          revision: row.revision,
          status: row.status,
          segments: row.segments,
          fullText: transcriptToText(row.segments ?? null),
          sourceAssetId: row.sourceAssetId,
          updatedAt: row.updatedAt,
        },
      });
    }
  );

  async function enqueueTranscribeIfAssetOk(meetingId: string, assetId: string) {
    const [a] = await db
      .select()
      .from(assets)
      .where(eq(assets.id, assetId))
      .limit(1);
    if (!a || a.meetingId !== meetingId) {
      return { error: "asset_not_found" as const };
    }
    await enqueueTranscribeJob(pool, { meetingId, assetId });
    return { ok: true as const };
  }

  app.post(
    "/meetings/:meetingId/transcribe",
    { preHandler: requireOrg },
    async (request, reply) => {
      const meetingId = z
        .string()
        .uuid()
        .parse((request.params as { meetingId: string }).meetingId);
      const parsed = transcribeBodySchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({
          error: "invalid_body",
          details: parsed.error.flatten(),
        });
      }
      const r = await enqueueTranscribeIfAssetOk(meetingId, parsed.data.assetId);
      if ("error" in r) {
        return reply.code(404).send({ error: r.error });
      }
      reply.code(202).send({ accepted: true });
    }
  );

  app.post(
    "/meetings/:meetingId/transcribe/retry",
    { preHandler: requireOrg },
    async (request, reply) => {
      const meetingId = z
        .string()
        .uuid()
        .parse((request.params as { meetingId: string }).meetingId);
      const parsed = transcribeBodySchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({
          error: "invalid_body",
          details: parsed.error.flatten(),
        });
      }
      const r = await enqueueTranscribeIfAssetOk(meetingId, parsed.data.assetId);
      if ("error" in r) {
        return reply.code(404).send({ error: r.error });
      }
      reply.code(202).send({ accepted: true, retry: true });
    }
  );

  app.post(
    "/meetings/:meetingId/minutes/generate",
    { preHandler: requireOrg },
    async (request, reply) => {
      const meetingId = z
        .string()
        .uuid()
        .parse((request.params as { meetingId: string }).meetingId);

      const parsed = generateMinutesSchema.safeParse(request.body ?? {});
      if (!parsed.success) {
        return reply.code(400).send({
          error: "invalid_body",
          details: parsed.error.flatten(),
        });
      }

      const [meeting] = await db
        .select()
        .from(meetings)
        .where(eq(meetings.id, meetingId))
        .limit(1);
      if (!meeting) {
        return reply.code(404).send({ error: "not_found" });
      }

      const latestT = await db
        .select()
        .from(transcripts)
        .where(
          and(eq(transcripts.meetingId, meetingId), eq(transcripts.status, "success"))
        )
        .orderBy(desc(transcripts.revision))
        .limit(1);

      const transcriptText = transcriptToText(latestT[0]?.segments ?? null);
      const agendaNotes = meeting.agendaNotes ?? "";
      const supplementaryText = parsed.data.supplementaryText ?? "";

      const hasContent =
        transcriptText.trim().length > 0 ||
        agendaNotes.trim().length > 0 ||
        supplementaryText.trim().length > 0;
      if (!hasContent) {
        return reply.code(400).send({ error: "minutes_nonempty_guard_failed" });
      }

      const llmUrl =
        process.env.EDGE_LLM_URL ??
        "http://127.0.0.1:9080/v1/chat/completions";

      const prompt = JSON.stringify({
        meeting_title: meeting.title,
        transcript_text: transcriptText,
        agenda_notes: agendaNotes,
        supplementary_text: supplementaryText,
        minute_template_id: parsed.data.templateId ?? "standard",
        minute_template_notes: minuteTemplatePromptSuffix(parsed.data.templateId),
      });

      const llmRes = await fetch(llmUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          model: "stub",
          messages: [{ role: "user", content: prompt }],
        }),
      });

      if (!llmRes.ok) {
        return reply
          .code(502)
          .send({ error: "llm_upstream_error", status: llmRes.status });
      }

      const llmJson: unknown = await llmRes.json();
      const contentStr =
        (llmJson as { choices?: { message?: { content?: string } }[] })
          ?.choices?.[0]?.message?.content ?? "";
      let blocks: Record<string, unknown>;
      try {
        blocks = JSON.parse(contentStr) as Record<string, unknown>;
      } catch {
        blocks = { raw: contentStr };
      }

      const maxV = await db
        .select({ v: minuteDocuments.version })
        .from(minuteDocuments)
        .where(eq(minuteDocuments.meetingId, meetingId))
        .orderBy(desc(minuteDocuments.version))
        .limit(1);
      const nextVersion = (maxV[0]?.v ?? 0) + 1;

      const docId = randomUUID();
      await db.insert(minuteDocuments).values({
        id: docId,
        meetingId,
        version: nextVersion,
        templateLabel: parsed.data.templateId ?? null,
        contentBlocks: blocks,
        editor: "organizer-api",
      });

      reply.send({
        meetingId,
        version: nextVersion,
        minuteDocumentId: docId,
        contentBlocks: blocks,
      });
    }
  );

  app.get(
    "/meetings/:meetingId/minutes/versions",
    { preHandler: requireOrg },
    async (request, reply) => {
      const meetingId = z
        .string()
        .uuid()
        .parse((request.params as { meetingId: string }).meetingId);
      const rows = await db
        .select({
          version: minuteDocuments.version,
          createdAt: minuteDocuments.createdAt,
          id: minuteDocuments.id,
          templateLabel: minuteDocuments.templateLabel,
        })
        .from(minuteDocuments)
        .where(eq(minuteDocuments.meetingId, meetingId))
        .orderBy(desc(minuteDocuments.version));
      reply.send({ meetingId, versions: rows });
    }
  );

  app.put(
    "/meetings/:meetingId/minutes",
    { preHandler: requireOrg },
    async (request, reply) => {
      const meetingId = z
        .string()
        .uuid()
        .parse((request.params as { meetingId: string }).meetingId);
      const parsed = saveMinutesSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({
          error: "invalid_body",
          details: parsed.error.flatten(),
        });
      }

      const maxV = await db
        .select({ v: minuteDocuments.version })
        .from(minuteDocuments)
        .where(eq(minuteDocuments.meetingId, meetingId))
        .orderBy(desc(minuteDocuments.version))
        .limit(1);
      const nextVersion = (maxV[0]?.v ?? 0) + 1;

      const docId = randomUUID();
      await db.insert(minuteDocuments).values({
        id: docId,
        meetingId,
        version: nextVersion,
        contentBlocks: parsed.data.contentBlocks,
        editor: parsed.data.editor ?? "organizer-save",
      });

      reply.send({
        meetingId,
        version: nextVersion,
        minuteDocumentId: docId,
      });
    }
  );

  app.post(
    "/meetings/:meetingId/email/send",
    { preHandler: requireOrg },
    async (request, reply) => {
      const meetingId = z
        .string()
        .uuid()
        .parse((request.params as { meetingId: string }).meetingId);
      const parsed = sendEmailSchema.safeParse(request.body ?? {});
      if (!parsed.success) {
        return reply.code(400).send({
          error: "invalid_body",
          details: parsed.error.flatten(),
        });
      }

      const [meeting] = await db
        .select()
        .from(meetings)
        .where(eq(meetings.id, meetingId))
        .limit(1);
      if (!meeting) {
        return reply.code(404).send({ error: "not_found" });
      }

      const recipients =
        parsed.data.recipients?.length ?
          parsed.data.recipients
        : (meeting.defaultRecipients ?? []);
      if (!recipients.length) {
        return reply.code(400).send({ error: "no_recipients" });
      }

      await enqueueEmailJob(pool, {
        meetingId,
        recipients,
        minuteVersion: parsed.data.minuteVersion,
        includeMinuteKeys: parsed.data.includeMinuteKeys,
        attachmentAssetIds: parsed.data.attachmentAssetIds,
      });

      reply.code(202).send({ accepted: true });
    }
  );

  app.get(
    "/meetings/:meetingId/email/logs",
    { preHandler: requireOrg },
    async (request, reply) => {
      const meetingId = z
        .string()
        .uuid()
        .parse((request.params as { meetingId: string }).meetingId);
      const rows = await db
        .select({
          id: emailDeliveryLogs.id,
          status: emailDeliveryLogs.status,
          recipients: emailDeliveryLogs.recipients,
          messageId: emailDeliveryLogs.messageId,
          errorDetail: emailDeliveryLogs.errorDetail,
          createdAt: emailDeliveryLogs.createdAt,
        })
        .from(emailDeliveryLogs)
        .where(eq(emailDeliveryLogs.meetingId, meetingId))
        .orderBy(desc(emailDeliveryLogs.createdAt))
        .limit(40);
      reply.send({ meetingId, logs: rows });
    },
  );
}
