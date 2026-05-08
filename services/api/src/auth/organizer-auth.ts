import { timingSafeEqual } from "node:crypto";
import type { FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import type { Db } from "../db/index.js";
import { buildAuthenticateParticipant } from "./require-participant.js";

export function bearerMatchesSecret(rawToken: string, secret: string): boolean {
  const a = Buffer.from(rawToken, "utf8");
  const b = Buffer.from(secret, "utf8");
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

/** 组织者固定 Bearer（Harness / CI 配置 ORGANIZER_API_TOKEN）。 */
export function buildRequireOrganizer(organizerToken: string | undefined) {
  return async function requireOrganizer(
    request: FastifyRequest,
    reply: FastifyReply
  ) {
    if (!organizerToken?.length) {
      return reply.code(503).send({ error: "organizer_auth_not_configured" });
    }
    const authz = request.headers.authorization;
    if (!authz?.startsWith("Bearer ")) {
      return reply.code(401).send({ error: "missing_bearer" });
    }
    const raw = authz.slice(7).trim();
    if (!bearerMatchesSecret(raw, organizerToken)) {
      return reply.code(403).send({ error: "organizer_forbidden" });
    }
    request.organizerAccess = true;
  };
}

/** 组织者 Bearer **或** 本场 Participant Bearer（在场列表）。 */
export function buildRequireOrganizerOrParticipantForMeeting(
  db: Db,
  organizerToken: string | undefined
) {
  const authenticateParticipant = buildAuthenticateParticipant(db);
  return async function requireOrgOrParticipant(
    request: FastifyRequest,
    reply: FastifyReply
  ) {
    const meetingId = z.string().uuid().safeParse(
      (request.params as { meetingId: string }).meetingId
    );
    if (!meetingId.success) {
      return reply.code(400).send({ error: "invalid_meeting_id" });
    }

    const authz = request.headers.authorization;
    if (!authz?.startsWith("Bearer ")) {
      return reply.code(401).send({ error: "missing_bearer" });
    }
    const raw = authz.slice(7).trim();

    if (organizerToken?.length && bearerMatchesSecret(raw, organizerToken)) {
      request.organizerAccess = true;
      return;
    }

    await authenticateParticipant(request, reply);
    if (reply.sent) return;

    if (request.participantSession!.meetingId !== meetingId.data) {
      return reply.code(403).send({ error: "wrong_meeting" });
    }
    request.organizerAccess = false;
  };
}
