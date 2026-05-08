import type { ParticipantSessionRow } from "./db/schema.js";

declare module "fastify" {
  interface FastifyRequest {
    participantSession?: ParticipantSessionRow;
    organizerAccess?: boolean;
  }
}
