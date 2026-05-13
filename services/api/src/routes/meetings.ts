import fs from "node:fs/promises";
import path from "node:path";
import { randomBytes, randomUUID } from "node:crypto";
import { desc, eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { Db } from "../db/index.js";
import { meetings } from "../db/schema.js";
import {
  meetingToDto,
  meetingToSummaryDto,
} from "../db/meeting-mapper.js";
import type { MeetingStatus } from "@meeting-copilot/shared-types";

const createBodySchema = z.object({
  title: z.string().min(1),
  agendaNotes: z.string().optional(),
  defaultRecipients: z.array(z.string().email()).optional(),
});

function randomSecret(): string {
  return randomBytes(18).toString("base64url");
}

export type MeetingsRoutesOpts = {
  db: Db;
  dataRoot: string;
  publicBaseUrl: string;
  /** 生成参会 guest 链接的根 URL（可与组织者 Web 不同端口） */
  publicJoinBaseUrl: string;
};

export async function registerMeetingCrudRoutes(
  app: FastifyInstance,
  opts: MeetingsRoutesOpts
) {
  const { db, dataRoot, publicBaseUrl, publicJoinBaseUrl } = opts;
  const base = publicBaseUrl.replace(/\/$/, "");
  const joinRoot = publicJoinBaseUrl.replace(/\/$/, "");

  app.post("/meetings", async (request, reply) => {
    const parsed = createBodySchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: "invalid_body",
        details: parsed.error.flatten(),
      });
    }

    const id = randomUUID();
    const joinSecret = randomSecret();
    const hostSecret = randomSecret();
    const relativeRoot = path.join("meetings", id);
    const storagePath = path.join(dataRoot, relativeRoot);

    await fs.mkdir(storagePath, { recursive: true });

    const initialStatus: MeetingStatus = "DRAFT";

    const [row] = await db
      .insert(meetings)
      .values({
        id,
        title: parsed.data.title,
        agendaNotes: parsed.data.agendaNotes ?? null,
        status: initialStatus,
        startedAt: null,
        endedAt: null,
        defaultRecipients: parsed.data.defaultRecipients ?? null,
        storagePath,
        joinSecret,
        hostSecret,
      })
      .returning();

    reply.code(201).send(meetingToDto(row));
  });

  app.get("/meetings", async (_request, reply) => {
    const rows = await db
      .select()
      .from(meetings)
      .orderBy(desc(meetings.createdAt));
    reply.send(rows.map(meetingToSummaryDto));
  });

  app.get("/meetings/:meetingId", async (request, reply) => {
    const meetingId = z.string().uuid().safeParse(
      (request.params as { meetingId: string }).meetingId
    );
    if (!meetingId.success) {
      return reply.code(400).send({ error: "invalid_meeting_id" });
    }

    const rows = await db
      .select()
      .from(meetings)
      .where(eq(meetings.id, meetingId.data))
      .limit(1);
    const row = rows[0];

    if (!row) {
      return reply.code(404).send({ error: "not_found" });
    }

    reply.send(meetingToDto(row));
  });

  app.get("/meetings/:meetingId/qrcode", async (request, reply) => {
    const meetingId = z.string().uuid().safeParse(
      (request.params as { meetingId: string }).meetingId
    );
    if (!meetingId.success) {
      return reply.code(400).send({ error: "invalid_meeting_id" });
    }

    const rows = await db
      .select()
      .from(meetings)
      .where(eq(meetings.id, meetingId.data))
      .limit(1);
    const row = rows[0];

    if (!row) {
      return reply.code(404).send({ error: "not_found" });
    }

    const guestJoinUrl = `${joinRoot}/join/${row.id}?k=${encodeURIComponent(row.joinSecret)}`;
    const hostJoinUrl = `${joinRoot}/join/${row.id}/host?k=${encodeURIComponent(row.hostSecret)}`;

    reply.send({
      meetingId: row.id,
      title: row.title,
      guestJoinUrl,
      hostJoinUrl,
    });
  });
}
