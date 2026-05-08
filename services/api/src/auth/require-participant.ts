import type { FastifyReply, FastifyRequest } from "fastify";
import { eq } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "../db/index.js";
import { participantSessions } from "../db/schema.js";
import { hashOpaqueToken } from "../crypto/tokens.js";

export type ParticipantRole = "host" | "guest";

/** Bearer → participantSession（不校验 URL 中的 meetingId）。用于上传等路径不含 meetingId 的接口。 */
export function buildAuthenticateParticipant(db: Db) {
  return async function authenticateParticipant(
    request: FastifyRequest,
    reply: FastifyReply
  ) {
    const authz = request.headers.authorization;
    if (!authz?.startsWith("Bearer ")) {
      return reply.code(401).send({ error: "missing_bearer" });
    }
    const raw = authz.slice(7).trim();
    if (!raw) {
      return reply.code(401).send({ error: "missing_bearer" });
    }

    const hash = hashOpaqueToken(raw);
    const rows = await db
      .select()
      .from(participantSessions)
      .where(eq(participantSessions.tokenHash, hash))
      .limit(1);
    const session = rows[0];
    if (!session) {
      return reply.code(401).send({ error: "invalid_token" });
    }

    request.participantSession = session;
  };
}

/** 任意 Host/Guest：Bearer 且 URL meetingId 与会话一致（在场心跳等）。 */
export function buildRequireParticipantForMeeting(db: Db) {
  const authenticateParticipant = buildAuthenticateParticipant(db);
  return async function requireParticipantForMeeting(
    request: FastifyRequest,
    reply: FastifyReply
  ) {
    await authenticateParticipant(request, reply);
    if (reply.sent) return;

    const meetingId = z.string().uuid().safeParse(
      (request.params as { meetingId: string }).meetingId
    );
    if (!meetingId.success) {
      return reply.code(400).send({ error: "invalid_meeting_id" });
    }
    if (request.participantSession!.meetingId !== meetingId.data) {
      return reply.code(403).send({ error: "wrong_meeting" });
    }
  };
}

/** Host + `params.meetingId` 与会话绑定（start/end/finalize）。 */
export function buildRequireHostForMeeting(db: Db) {
  const authenticateParticipant = buildAuthenticateParticipant(db);
  return async function requireHostForMeeting(
    request: FastifyRequest,
    reply: FastifyReply
  ) {
    await authenticateParticipant(request, reply);
    if (reply.sent) return;

    const session = request.participantSession!;
    if (session.role !== "host") {
      return reply.code(403).send({ error: "wrong_role" });
    }

    const meetingId = z.string().uuid().safeParse(
      (request.params as { meetingId: string }).meetingId
    );
    if (!meetingId.success) {
      return reply.code(400).send({ error: "invalid_meeting_id" });
    }
    if (session.meetingId !== meetingId.data) {
      return reply.code(403).send({ error: "wrong_meeting" });
    }
  };
}
