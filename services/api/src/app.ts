import type { Pool } from "pg";
import Fastify from "fastify";
import cors from "@fastify/cors";
import { createDb } from "./db/index.js";
import { migrate } from "./db/migrate.js";
import { registerMeetingCrudRoutes } from "./routes/meetings.js";
import { registerSessionRoutes } from "./routes/sessions.js";
import { registerMeetingLifecycleRoutes } from "./routes/meeting-lifecycle.js";
import { registerUploadRoutes } from "./routes/uploads.js";
import { registerPresenceRoutes } from "./routes/presence.js";
import { registerOrganizerRoutes } from "./routes/organizer.js";

export type BuildAppOpts = {
  dataRoot: string;
  publicBaseUrl: string;
  /** 参会链接域名/端口；默认同 publicBaseUrl */
  publicJoinBaseUrl?: string;
  uploadChunkSizeMb?: number;
  uploadMaxFileMb?: number;
  allowVideoUpload?: boolean;
  /** 组织者接口 Bearer；未配置时组织者路由返回 503 */
  organizerApiToken?: string;
};

export async function buildApp(pool: Pool, opts: BuildAppOpts) {
  await migrate(pool);
  const db = createDb(pool);

  const uploadChunkSizeMb = opts.uploadChunkSizeMb ?? 5;
  const maxChunkBytes = uploadChunkSizeMb * 1024 * 1024;

  const app = Fastify({
    logger: process.env.NODE_ENV !== "test",
  });

  app.addContentTypeParser(
    "application/octet-stream",
    { parseAs: "buffer", bodyLimit: maxChunkBytes },
    (_req, body, done) => {
      done(null, body);
    }
  );

  await app.register(cors, { origin: true });

  await app.register(
    async (scoped) => {
      await registerMeetingCrudRoutes(scoped, {
        db,
        dataRoot: opts.dataRoot,
        publicBaseUrl: opts.publicBaseUrl,
        publicJoinBaseUrl: opts.publicJoinBaseUrl ?? opts.publicBaseUrl,
      });
      await registerSessionRoutes(scoped, { db });
      await registerMeetingLifecycleRoutes(scoped, { db });
      await registerPresenceRoutes(scoped, {
        db,
        organizerApiToken: opts.organizerApiToken,
      });
      await registerOrganizerRoutes(scoped, {
        db,
        pool,
        organizerApiToken: opts.organizerApiToken,
      });
      await registerUploadRoutes(scoped, {
        db,
        pool,
        uploadChunkSizeMb,
        uploadMaxFileMb: opts.uploadMaxFileMb ?? 500,
        allowVideoUpload: opts.allowVideoUpload ?? false,
      });
    },
    { prefix: "/api" }
  );

  return app;
}
