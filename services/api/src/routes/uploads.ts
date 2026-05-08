import type { Pool } from "pg";
import { createHash, randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { MeetingStatus } from "@meeting-copilot/shared-types";
import type { Db } from "../db/index.js";
import { meetings, mediaUploads, assets } from "../db/schema.js";
import { buildAuthenticateParticipant } from "../auth/require-participant.js";
import { enqueueTranscribeJob } from "../jobs/enqueue.js";

const ALLOWED_UPLOAD_MEETING_STATUS: MeetingStatus[] = [
  "LIVE",
  "ENDING",
  "ENDED",
];

const initSchema = z.object({
  uploadId: z.string().uuid(),
  fileName: z.string().min(1).max(500),
  mime: z.string().min(1).max(200),
  totalSize: z.number().int().positive(),
  chunkSize: z.number().int().positive(),
  mediaType: z.enum(["host_audio", "host_video", "material"]),
});

export type UploadRoutesOpts = {
  db: Db;
  pool: Pool;
  uploadChunkSizeMb: number;
  uploadMaxFileMb: number;
  allowVideoUpload: boolean;
};

export function sha256BufferHex(buf: Buffer): string {
  return createHash("sha256").update(buf).digest("hex");
}

function expectedChunkCount(totalSize: number, chunkSize: number): number {
  return Math.ceil(totalSize / chunkSize);
}

function chunkWorkDir(
  meetingStoragePath: string,
  sessionId: string,
  uploadId: string,
  mediaType: string
): string {
  if (mediaType === "material") {
    return path.join(meetingStoragePath, "materials", sessionId, uploadId);
  }
  return path.join(meetingStoragePath, "host", "recording", uploadId);
}

function mergedRelativePath(
  sessionId: string,
  uploadId: string,
  mediaType: string,
  safeName: string,
  ext: string
): string {
  if (mediaType === "material") {
    return path
      .join("materials", sessionId, `${uploadId}_${safeName}`)
      .replace(/\\/g, "/");
  }
  return path.posix.join("host", "recording", `${uploadId}_final.${ext}`);
}

function extFromMime(mime: string): string {
  const base = mime.split(";")[0]?.trim().toLowerCase() ?? "";
  if (base === "audio/webm") return "webm";
  if (base === "video/webm") return "webm";
  if (base === "audio/mp4" || base === "audio/m4a") return "m4a";
  if (base === "audio/wav") return "wav";
  return "bin";
}

function safeFilename(name: string): string {
  const base = path.basename(name).replace(/[^\w.\-+()]/g, "_");
  return base.slice(0, 180) || "file.bin";
}

async function loadMeeting(db: Db, meetingId: string) {
  const rows = await db
    .select()
    .from(meetings)
    .where(eq(meetings.id, meetingId))
    .limit(1);
  return rows[0];
}

export async function registerUploadRoutes(
  app: FastifyInstance,
  opts: UploadRoutesOpts
) {
  const { db, pool, uploadChunkSizeMb, uploadMaxFileMb, allowVideoUpload } =
    opts;
  const maxChunkBytes = uploadChunkSizeMb * 1024 * 1024;
  const maxTotalBytes = uploadMaxFileMb * 1024 * 1024;

  const authenticateParticipant = buildAuthenticateParticipant(db);

  app.post(
    "/uploads/init",
    { preHandler: authenticateParticipant },
    async (request, reply) => {
      const session = request.participantSession!;
      const parsed = initSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({
          error: "invalid_body",
          details: parsed.error.flatten(),
        });
      }
      const body = parsed.data;

      if (body.mediaType === "host_video" && !allowVideoUpload) {
        return reply.code(400).send({ error: "video_not_enabled" });
      }
      if (body.chunkSize > maxChunkBytes) {
        return reply
          .code(400)
          .send({ error: "chunk_size_exceeds_limit", limitMb: uploadChunkSizeMb });
      }
      if (body.totalSize > maxTotalBytes) {
        return reply
          .code(400)
          .send({ error: "total_size_exceeds_limit", limitMb: uploadMaxFileMb });
      }

      const meeting = await loadMeeting(db, session.meetingId);
      if (!meeting) {
        return reply.code(404).send({ error: "meeting_not_found" });
      }
      if (
        !ALLOWED_UPLOAD_MEETING_STATUS.includes(
          meeting.status as MeetingStatus
        )
      ) {
        return reply
          .code(409)
          .send({ error: "meeting_not_uploadable", status: meeting.status });
      }

      const existing = await db
        .select()
        .from(mediaUploads)
        .where(eq(mediaUploads.id, body.uploadId))
        .limit(1);
      if (existing[0]) {
        return reply.code(409).send({ error: "upload_id_conflict" });
      }

      await fs.mkdir(
        chunkWorkDir(
          meeting.storagePath,
          session.id,
          body.uploadId,
          body.mediaType
        ),
        { recursive: true }
      );

      await db.insert(mediaUploads).values({
        id: body.uploadId,
        meetingId: session.meetingId,
        participantSessionId: session.id,
        mediaType: body.mediaType,
        fileName: body.fileName,
        mime: body.mime,
        totalSize: body.totalSize,
        chunkSize: body.chunkSize,
        status: "in_progress",
        manifest: {},
      });

      reply.send({
        uploadId: body.uploadId,
        chunkCount: expectedChunkCount(body.totalSize, body.chunkSize),
        receivedChunks: [] as number[],
      });
    }
  );

  app.put(
    "/uploads/:uploadId/chunks/:index",
    { preHandler: authenticateParticipant, bodyLimit: maxChunkBytes },
    async (request, reply) => {
      const session = request.participantSession!;
      const uploadId = z
        .string()
        .uuid()
        .parse((request.params as { uploadId: string }).uploadId);
      const index = z.coerce
        .number()
        .int()
        .min(0)
        .parse((request.params as { index: string }).index);

      const rawSha = request.headers["x-chunk-sha256"];
      const shaHeader = z
        .string()
        .regex(/^[a-f0-9]{64}$/i)
        .safeParse(
          typeof rawSha === "string"
            ? rawSha
            : Array.isArray(rawSha)
              ? rawSha[0]
              : undefined
        );
      if (!shaHeader.success) {
        return reply
          .code(400)
          .send({ error: "missing_or_invalid_chunk_sha256" });
      }
      const expectedSha = shaHeader.data.toLowerCase();

      const rows = await db
        .select()
        .from(mediaUploads)
        .where(eq(mediaUploads.id, uploadId))
        .limit(1);
      const upload = rows[0];
      if (!upload) {
        return reply.code(404).send({ error: "upload_not_found" });
      }
      if (upload.participantSessionId !== session.id) {
        return reply.code(403).send({ error: "upload_forbidden" });
      }
      if (upload.status !== "in_progress") {
        return reply.code(409).send({
          error: "upload_not_accepting_chunks",
          status: upload.status,
        });
      }

      const meeting = await loadMeeting(db, upload.meetingId);
      if (!meeting) {
        return reply.code(404).send({ error: "meeting_not_found" });
      }

      const buf = request.body as Buffer;
      if (!Buffer.isBuffer(buf) || buf.length === 0) {
        return reply.code(400).send({ error: "empty_chunk_body" });
      }
      const actualSha = sha256BufferHex(buf);
      if (actualSha !== expectedSha) {
        return reply.code(400).send({ error: "chunk_sha256_mismatch" });
      }

      const maxIdx = expectedChunkCount(upload.totalSize, upload.chunkSize) - 1;
      if (index > maxIdx) {
        return reply
          .code(400)
          .send({ error: "chunk_index_out_of_range", maxIndex: maxIdx });
      }

      const dir = chunkWorkDir(
        meeting.storagePath,
        session.id,
        uploadId,
        upload.mediaType
      );
      const chunkPath = path.join(dir, `chunk_${index}`);

      const st = await fs.stat(chunkPath).catch(() => null);
      if (st?.isFile()) {
        const existing = await fs.readFile(chunkPath);
        if (sha256BufferHex(existing) === expectedSha) {
          return reply.code(204).send();
        }
        return reply.code(409).send({ error: "chunk_conflict" });
      }

      await fs.writeFile(chunkPath, buf);

      const manifest = { ...upload.manifest };
      manifest[String(index)] = {
        sha256: expectedSha,
        byteLength: buf.length,
      };

      await db
        .update(mediaUploads)
        .set({ manifest })
        .where(eq(mediaUploads.id, uploadId));

      return reply.code(204).send();
    }
  );

  app.get(
    "/uploads/:uploadId/status",
    { preHandler: authenticateParticipant },
    async (request, reply) => {
      const session = request.participantSession!;
      const uploadId = z
        .string()
        .uuid()
        .parse((request.params as { uploadId: string }).uploadId);

      const rows = await db
        .select()
        .from(mediaUploads)
        .where(eq(mediaUploads.id, uploadId))
        .limit(1);
      const upload = rows[0];
      if (!upload) {
        return reply.code(404).send({ error: "upload_not_found" });
      }
      if (upload.participantSessionId !== session.id) {
        return reply.code(403).send({ error: "upload_forbidden" });
      }

      const received = Object.keys(upload.manifest)
        .map((k) => Number.parseInt(k, 10))
        .filter((n) => !Number.isNaN(n))
        .sort((a, b) => a - b);

      reply.send({
        uploadId,
        status: upload.status,
        receivedChunks: received,
        chunkCount: expectedChunkCount(upload.totalSize, upload.chunkSize),
      });
    }
  );

  app.post(
    "/uploads/:uploadId/complete",
    { preHandler: authenticateParticipant },
    async (request, reply) => {
      const session = request.participantSession!;
      const uploadId = z
        .string()
        .uuid()
        .parse((request.params as { uploadId: string }).uploadId);

      const rows = await db
        .select()
        .from(mediaUploads)
        .where(eq(mediaUploads.id, uploadId))
        .limit(1);
      const upload = rows[0];
      if (!upload) {
        return reply.code(404).send({ error: "upload_not_found" });
      }
      if (upload.participantSessionId !== session.id) {
        return reply.code(403).send({ error: "upload_forbidden" });
      }

      if (upload.status === "completed") {
        const assetRows = await db
          .select()
          .from(assets)
          .where(eq(assets.uploadId, uploadId))
          .limit(1);
        const asset = assetRows[0];
        return reply.send({
          uploadId,
          status: "completed",
          assetId: asset?.id ?? null,
          relativePath: upload.mergedRelativePath,
          checksumSha256: upload.mergedChecksumSha256,
        });
      }

      if (upload.status !== "in_progress") {
        return reply.code(409).send({
          error: "upload_not_completable",
          status: upload.status,
        });
      }

      const meeting = await loadMeeting(db, upload.meetingId);
      if (!meeting) {
        return reply.code(404).send({ error: "meeting_not_found" });
      }

      const n = expectedChunkCount(upload.totalSize, upload.chunkSize);
      let totalBytes = 0;
      for (let i = 0; i < n; i++) {
        const entry = upload.manifest[String(i)];
        if (!entry) {
          return reply.code(400).send({
            error: "missing_chunks",
            missingIndex: i,
          });
        }
        totalBytes += entry.byteLength;
      }
      if (totalBytes !== upload.totalSize) {
        return reply.code(400).send({
          error: "total_byte_length_mismatch",
          expected: upload.totalSize,
          actual: totalBytes,
        });
      }

      const dir = chunkWorkDir(
        meeting.storagePath,
        session.id,
        uploadId,
        upload.mediaType
      );
      const parts: Buffer[] = [];
      for (let i = 0; i < n; i++) {
        const chunkPath = path.join(dir, `chunk_${i}`);
        let data: Buffer;
        try {
          data = await fs.readFile(chunkPath);
        } catch {
          return reply.code(400).send({
            error: "chunk_file_missing",
            index: i,
          });
        }
        const entry = upload.manifest[String(i)]!;
        if (sha256BufferHex(data) !== entry.sha256) {
          return reply.code(400).send({
            error: "chunk_disk_sha_mismatch",
            index: i,
          });
        }
        if (data.length !== entry.byteLength) {
          return reply.code(400).send({
            error: "chunk_size_mismatch",
            index: i,
          });
        }
        parts.push(data);
      }

      const merged = Buffer.concat(parts);
      const checksum = sha256BufferHex(merged);
      const safe = safeFilename(upload.fileName);
      const ext = extFromMime(upload.mime);
      const rel = mergedRelativePath(
        session.id,
        uploadId,
        upload.mediaType,
        safe,
        ext
      );
      const absMerged = path.join(meeting.storagePath, ...rel.split("/"));

      await fs.mkdir(path.dirname(absMerged), { recursive: true });
      await fs.writeFile(absMerged, merged);

      const assetId = randomUUID();
      const kind =
        upload.mediaType === "material"
          ? "material"
          : upload.mediaType === "host_video"
            ? "host_video_final"
            : "host_audio_final";

      await db.insert(assets).values({
        id: assetId,
        meetingId: upload.meetingId,
        uploadId,
        kind,
        relativePath: rel,
        mime: upload.mime,
        sizeBytes: merged.length,
        checksumSha256: checksum,
      });

      const completedAt = new Date();
      await db
        .update(mediaUploads)
        .set({
          status: "completed",
          mergedRelativePath: rel,
          mergedChecksumSha256: checksum,
          completedAt,
        })
        .where(eq(mediaUploads.id, uploadId));

      const autoAsr = process.env.ASR_AUTO_ENQUEUE_AFTER_MERGE !== "false";
      if (
        autoAsr &&
        (upload.mediaType === "host_audio" || upload.mediaType === "host_video")
      ) {
        await enqueueTranscribeJob(pool, {
          meetingId: upload.meetingId,
          assetId,
        });
      }

      reply.send({
        uploadId,
        status: "completed",
        assetId,
        relativePath: rel,
        checksumSha256: checksum,
      });
    }
  );
}
