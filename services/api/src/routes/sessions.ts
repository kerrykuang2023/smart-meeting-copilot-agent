import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { Db } from "../db/index.js";
import { meetings, participantSessions } from "../db/schema.js";
import {
  hashOpaqueToken,
  newOpaqueToken,
  safeEqualUtf8,
} from "../crypto/tokens.js";

const sessionBodySchema = z
  .object({
    joinSecret: z.string().optional(),
    hostSecret: z.string().optional(),
    displayName: z.string().min(1).max(80),
  })
  .superRefine((data, ctx) => {
    const hasJoin = !!data.joinSecret;
    const hasHost = !!data.hostSecret;
    if (hasJoin === hasHost) {
      ctx.addIssue({
        code: "custom",
        message: "exactly_one_of_join_or_host_secret",
      });
    }
  });

export type SessionRoutesOpts = { db: Db };

export async function registerSessionRoutes(
  app: FastifyInstance,
  opts: SessionRoutesOpts
) {
  const { db } = opts;

  app.post("/meetings/:meetingId/sessions", async (request, reply) => {
    const meetingId = z.string().uuid().safeParse(
      (request.params as { meetingId: string }).meetingId
    );
    if (!meetingId.success) {
      return reply.code(400).send({ error: "invalid_meeting_id" });
    }

    const parsed = sessionBodySchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: "invalid_body",
        details: parsed.error.flatten(),
      });
    }

    const mRows = await db
      .select()
      .from(meetings)
      .where(eq(meetings.id, meetingId.data))
      .limit(1);
    const meeting = mRows[0];
    if (!meeting) {
      return reply.code(404).send({ error: "meeting_not_found" });
    }

    let role: "host" | "guest";
    if (parsed.data.joinSecret) {
      if (!safeEqualUtf8(parsed.data.joinSecret, meeting.joinSecret)) {
        return reply.code(401).send({ error: "invalid_secret" });
      }
      role = "guest";
    } else {
      if (!safeEqualUtf8(parsed.data.hostSecret!, meeting.hostSecret)) {
        return reply.code(401).send({ error: "invalid_secret" });
      }
      role = "host";
    }

    const token = newOpaqueToken();
    const tokenHash = hashOpaqueToken(token);
    const sessionId = randomUUID();

    await db.insert(participantSessions).values({
      id: sessionId,
      meetingId: meeting.id,
      role,
      displayName: parsed.data.displayName,
      tokenHash,
    });

    reply.send({
      token,
      role,
      meetingId: meeting.id,
      displayName: parsed.data.displayName,
    });
  });
}
