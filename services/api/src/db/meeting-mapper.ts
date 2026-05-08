import type { MeetingRow } from "./schema.js";

export function meetingToDto(row: MeetingRow) {
  return {
    id: row.id,
    title: row.title,
    agendaNotes: row.agendaNotes ?? undefined,
    status: row.status,
    startedAt: row.startedAt?.toISOString() ?? undefined,
    endedAt: row.endedAt?.toISOString() ?? undefined,
    defaultRecipients: row.defaultRecipients ?? undefined,
  };
}

export function meetingToSummaryDto(row: MeetingRow) {
  return {
    id: row.id,
    title: row.title,
    status: row.status,
    startedAt: row.startedAt?.toISOString() ?? undefined,
    endedAt: row.endedAt?.toISOString() ?? undefined,
  };
}
