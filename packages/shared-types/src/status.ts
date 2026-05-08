/** PRD §6.0 — 禁止在其他包手写魔法字符串 */
export const MEETING_STATUSES = [
  "DRAFT",
  "LIVE",
  "ENDING",
  "ENDED",
  "ARCHIVED",
] as const;

export type MeetingStatus = (typeof MEETING_STATUSES)[number];

export function isMeetingStatus(value: string): value is MeetingStatus {
  return (MEETING_STATUSES as readonly string[]).includes(value);
}
