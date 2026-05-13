import {
  bigint,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";

export const meetings = pgTable("meetings", {
  id: uuid("id").primaryKey(),
  title: text("title").notNull(),
  agendaNotes: text("agenda_notes"),
  status: varchar("status", { length: 32 }).notNull(),
  startedAt: timestamp("started_at", { withTimezone: true }),
  endedAt: timestamp("ended_at", { withTimezone: true }),
  defaultRecipients: jsonb("default_recipients").$type<string[]>(),
  storagePath: text("storage_path").notNull(),
  joinSecret: text("join_secret").notNull(),
  hostSecret: text("host_secret").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

export const participantSessions = pgTable("participant_sessions", {
  id: uuid("id").primaryKey(),
  meetingId: uuid("meeting_id").notNull(),
  role: varchar("role", { length: 16 }).notNull(),
  displayName: text("display_name").notNull(),
  tokenHash: text("token_hash").notNull().unique(),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
  lastSeenAt: timestamp("last_seen_at", { withTimezone: true }),
});

/** manifest: chunk index string → { sha256, byteLength } */
export type UploadManifest = Record<
  string,
  { sha256: string; byteLength: number }
>;

export const mediaUploads = pgTable("media_uploads", {
  id: uuid("id").primaryKey(),
  meetingId: uuid("meeting_id").notNull(),
  participantSessionId: uuid("participant_session_id").notNull(),
  mediaType: varchar("media_type", { length: 32 }).notNull(),
  fileName: text("file_name").notNull(),
  mime: text("mime").notNull(),
  totalSize: bigint("total_size", { mode: "number" }).notNull(),
  chunkSize: integer("chunk_size").notNull(),
  status: varchar("status", { length: 32 }).notNull(),
  manifest: jsonb("manifest").$type<UploadManifest>().notNull(),
  mergedRelativePath: text("merged_relative_path"),
  mergedChecksumSha256: text("merged_checksum_sha256"),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
  completedAt: timestamp("completed_at", { withTimezone: true }),
});

export const assets = pgTable("assets", {
  id: uuid("id").primaryKey(),
  meetingId: uuid("meeting_id").notNull(),
  uploadId: uuid("upload_id"),
  kind: varchar("kind", { length: 64 }).notNull(),
  relativePath: text("relative_path").notNull(),
  mime: text("mime").notNull(),
  sizeBytes: bigint("size_bytes", { mode: "number" }).notNull(),
  checksumSha256: text("checksum_sha256").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

export type TranscriptSegment = {
  start: number;
  end: number;
  text: string;
};

export const transcripts = pgTable(
  "transcripts",
  {
    id: uuid("id").primaryKey(),
    meetingId: uuid("meeting_id").notNull(),
    revision: integer("revision").notNull(),
    sourceAssetId: uuid("source_asset_id"),
    status: varchar("status", { length: 32 }).notNull(),
    segments: jsonb("segments").$type<TranscriptSegment[]>(),
    errorDetail: text("error_detail"),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => ({
    meetingRevisionUid: uniqueIndex("transcripts_meeting_revision_uid").on(
      t.meetingId,
      t.revision,
    ),
  }),
);

export type MinuteContentBlocks = Record<string, unknown>;

export const minuteDocuments = pgTable(
  "minute_documents",
  {
    id: uuid("id").primaryKey(),
    meetingId: uuid("meeting_id").notNull(),
    version: integer("version").notNull(),
    templateLabel: text("template_label"),
    contentBlocks: jsonb("content_blocks").$type<MinuteContentBlocks>().notNull(),
    editor: text("editor"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => ({
    meetingVersionUid: uniqueIndex("minute_documents_meeting_version_uid").on(
      t.meetingId,
      t.version,
    ),
  }),
);

export const emailDeliveryLogs = pgTable("email_delivery_logs", {
  id: uuid("id").primaryKey(),
  meetingId: uuid("meeting_id").notNull(),
  workerJobId: uuid("worker_job_id"),
  recipients: jsonb("recipients").$type<string[]>().notNull(),
  status: varchar("status", { length: 32 }).notNull(),
  messageId: text("message_id"),
  errorDetail: text("error_detail"),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

export type MeetingRow = typeof meetings.$inferSelect;
export type ParticipantSessionRow = typeof participantSessions.$inferSelect;
export type MediaUploadRow = typeof mediaUploads.$inferSelect;
export type AssetRow = typeof assets.$inferSelect;
export type TranscriptRow = typeof transcripts.$inferSelect;
export type MinuteDocumentRow = typeof minuteDocuments.$inferSelect;
