import path from "node:path";
import { fileURLToPath } from "node:url";
import { config } from "dotenv";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
/** `services/api/src` 或 `services/api/dist` → 仓库根（三层上级） */
const repoRoot = path.resolve(__dirname, "../../..");

config({ path: path.join(repoRoot, "infra/.env") });
config({ path: path.join(repoRoot, "services/api/.env") });

export type AppEnv = {
  databaseUrl: string;
  dataRoot: string;
  publicBaseUrl: string;
  port: number;
  uploadChunkSizeMb: number;
  uploadMaxFileMb: number;
  allowVideoUpload: boolean;
  organizerApiToken: string;
};

export function loadEnv(): AppEnv {
  const databaseUrl = process.env.DATABASE_URL ?? "";
  const dataRoot =
    process.env.DATA_ROOT ?? path.resolve(repoRoot, "services/api/data");
  const publicBaseUrl =
    process.env.PUBLIC_BASE_URL ?? "http://localhost:3000";
  const port = Number(process.env.PORT ?? "3000");
  const uploadChunkSizeMb = Number(
    process.env.UPLOAD_CHUNK_SIZE_MB ?? "5"
  );
  const uploadMaxFileMb = Number(process.env.UPLOAD_MAX_FILE_MB ?? "500");
  const allowVideoUpload = process.env.ALLOW_VIDEO_UPLOAD === "true";
  const organizerApiToken = process.env.ORGANIZER_API_TOKEN ?? "";

  return {
    databaseUrl,
    dataRoot,
    publicBaseUrl,
    port,
    uploadChunkSizeMb,
    uploadMaxFileMb,
    allowVideoUpload,
    organizerApiToken,
  };
}
