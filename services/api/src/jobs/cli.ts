import path from "node:path";
import { fileURLToPath } from "node:url";
import { config } from "dotenv";
import { Pool } from "pg";
import { drainJobQueue } from "./runner.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "../../../..");
config({ path: path.join(repoRoot, "infra/.env") });
config({ path: path.join(repoRoot, "services/api/.env") });

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  console.error("DATABASE_URL is required");
  process.exit(1);
}

const pool = new Pool({ connectionString: databaseUrl });

async function loop() {
  for (;;) {
    try {
      await drainJobQueue(pool, 50);
    } catch (e) {
      console.error("[worker]", e);
    }
    await new Promise((r) => setTimeout(r, 400));
  }
}

loop().catch((e) => {
  console.error(e);
  process.exit(1);
});
