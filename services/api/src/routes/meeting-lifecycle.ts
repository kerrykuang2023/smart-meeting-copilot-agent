import { eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { MeetingStatus } from "@meeting-copilot/shared-types";
import {
  statusAfterHostEnd,
  statusAfterHostFinalize,
  statusAfterHostStart,
} from "@meeting-copilot/shared-types";
import { buildRequireHostForMeeting } from "../auth/require-participant.js";
import type { Db } from "../db/index.js";
import { meetings } from "../db/schema.js";
import { meetingToDto } from "../db/meeting-mapper.js";

export type LifecycleRoutesOpts = { db: Db };

export async function registerMeetingLifecycleRoutes(
  app: FastifyInstance,
  opts: LifecycleRoutesOpts
) {
  const { db } = opts;
  const requireHost = buildRequireHostForMeeting(db);

  async function loadMeeting(meetingId: string) {
    const rows = await db
      .select()
      .from(meetings)
      .where(eq(meetings.id, meetingId))
      .limit(1);
    return rows[0];
  }

  app.post(
    "/meetings/:meetingId/start",
    { preHandler: requireHost },
    async (request, reply) => {
      const meetingId = z.string().uuid().parse(
        (request.params as { meetingId: string }).meetingId
      );
      const meeting = await loadMeeting(meetingId);
      if (!meeting) {
        return reply.code(404).send({ error: "not_found" });
      }

      const status = meeting.status as MeetingStatus;
      const next = statusAfterHostStart(status);
      if (!next) {
        return reply
          .code(409)
          .send({ error: "invalid_state", status: meeting.status });
      }

      const startedAt = new Date();
      const [row] = await db
        .update(meetings)
        .set({ status: next, startedAt })
        .where(eq(meetings.id, meetingId))
        .returning();

      reply.send(meetingToDto(row));
    }
  );

  app.post(
    "/meetings/:meetingId/end",
    { preHandler: requireHost },
    async (request, reply) => {
      const meetingId = z.string().uuid().parse(
        (request.params as { meetingId: string }).meetingId
      );
      const meeting = await loadMeeting(meetingId);
      if (!meeting) {
        return reply.code(404).send({ error: "not_found" });
      }

      const status = meeting.status as MeetingStatus;
      const next = statusAfterHostEnd(status);
      if (!next) {
        return reply
          .code(409)
          .send({ error: "invalid_state", status: meeting.status });
      }

      const endedAt = new Date();
      const [row] = await db
        .update(meetings)
        .set({ status: next, endedAt })
        .where(eq(meetings.id, meetingId))
        .returning();

      reply.send(meetingToDto(row));
    }
  );

  /**
   * ENDING → ENDED（占位：后续替换为「合并分片成功后自动流转」）
   */
  app.post(
    "/meetings/:meetingId/finalize",
    { preHandler: requireHost },
    async (request, reply) => {
      const meetingId = z.string().uuid().parse(
        (request.params as { meetingId: string }).meetingId
      );
      const meeting = await loadMeeting(meetingId);
      if (!meeting) {
        return reply.code(404).send({ error: "not_found" });
      }

      const status = meeting.status as MeetingStatus;
      const next = statusAfterHostFinalize(status);
      if (!next) {
        return reply
          .code(409)
          .send({ error: "invalid_state", status: meeting.status });
      }

      const [row] = await db
        .update(meetings)
        .set({ status: next })
        .where(eq(meetings.id, meetingId))
        .returning();

      reply.send(meetingToDto(row));
    }
  );
}
