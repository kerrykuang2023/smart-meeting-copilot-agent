import { Pool } from "pg";
import { loadEnv } from "./env.js";
import { buildApp } from "./app.js";

async function main() {
  const env = loadEnv();

  if (!env.databaseUrl) {
    throw new Error(
      "DATABASE_URL is required (copy infra/.env.example → infra/.env and run infra/docker-compose.yml)",
    );
  }

  const pool = new Pool({ connectionString: env.databaseUrl });
  const app = await buildApp(pool, {
    dataRoot: env.dataRoot,
    publicBaseUrl: env.publicBaseUrl,
    publicJoinBaseUrl: env.publicJoinBaseUrl,
    uploadChunkSizeMb: env.uploadChunkSizeMb,
    uploadMaxFileMb: env.uploadMaxFileMb,
    allowVideoUpload: env.allowVideoUpload,
    organizerApiToken: env.organizerApiToken,
  });

  await app.listen({ port: env.port, host: "0.0.0.0" });
  console.log(`listening on ${env.port}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
