import { eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import type { Db } from "../db/index.js";
import { participantSessions } from "../db/schema.js";
import {
  buildRequireOrganizerOrParticipantForMeeting,
} from "../auth/organizer-auth.js";
import { buildRequireParticipantForMeeting } from "../auth/require-participant.js";

export type PresenceRoutesOpts = {
  db: Db;
  organizerApiToken?: string;
};

export async function registerPresenceRoutes(
  app: FastifyInstance,
  opts: PresenceRoutesOpts
) {
  const { db } = opts;
  const heartbeat = buildRequireParticipantForMeeting(db);
  const listPresence = buildRequireOrganizerOrParticipantForMeeting(
    db,
    opts.organizerApiToken
  );

  app.post(
    "/meetings/:meetingId/presence/heartbeat",
    { preHandler: heartbeat },
    async (request, reply) => {
      const session = request.participantSession!;
      await db
        .update(participantSessions)
        .set({ lastSeenAt: new Date() })
        .where(eq(participantSessions.id, session.id));
      reply.send({ ok: true });
    }
  );

  app.get(
    "/meetings/:meetingId/presence",
    { preHandler: listPresence },
    async (request, reply) => {
      const meetingId = (request.params as { meetingId: string }).meetingId;
      const rows = await db
        .select({
          id: participantSessions.id,
          displayName: participantSessions.displayName,
          role: participantSessions.role,
          lastSeenAt: participantSessions.lastSeenAt,
          createdAt: participantSessions.createdAt,
        })
        .from(participantSessions)
        .where(eq(participantSessions.meetingId, meetingId));

      reply.send({
        meetingId,
        sessions: rows.map((r) => ({
          participantSessionId: r.id,
          displayName: r.displayName,
          role: r.role,
          lastSeenAt: r.lastSeenAt,
          createdAt: r.createdAt,
        })),
      });
    }
  );
}
