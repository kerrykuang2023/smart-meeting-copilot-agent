import type { Pool } from "pg";

export const JOB_TRANSCRIBE = "JOB_TRANSCRIBE";
export const JOB_EMAIL = "JOB_EMAIL";

export type TranscribeJobPayload = {
  meetingId: string;
  assetId: string;
};

export type EmailJobPayload = {
  meetingId: string;
  recipients: string[];
  minuteVersion?: number;
  /** 纪要正文包含的块键名，默认 summary/decisions/actions */
  includeMinuteKeys?: string[];
  attachmentAssetIds?: string[];
};

export async function enqueueJob(
  pool: Pool,
  kind: string,
  payload: unknown
): Promise<void> {
  await pool.query(
    `INSERT INTO worker_jobs (kind, payload, status) VALUES ($1, $2::jsonb, 'pending')`,
    [kind, JSON.stringify(payload)]
  );
}

export async function enqueueTranscribeJob(
  pool: Pool,
  payload: TranscribeJobPayload
): Promise<void> {
  await enqueueJob(pool, JOB_TRANSCRIBE, payload);
}

export async function enqueueEmailJob(
  pool: Pool,
  payload: EmailJobPayload
): Promise<void> {
  await enqueueJob(pool, JOB_EMAIL, payload);
}
