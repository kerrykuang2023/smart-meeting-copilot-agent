import type { MeetingStatus } from "./status.js";

/** 合法状态迁移（PRD §6.0 + §5.3 / §5.6）。后续 Worker 收尾上传完成后也可触发 ENDING→ENDED。 */
export function statusAfterHostStart(
  current: MeetingStatus
): MeetingStatus | null {
  if (current === "DRAFT") return "LIVE";
  return null;
}

export function statusAfterHostEnd(
  current: MeetingStatus
): MeetingStatus | null {
  if (current === "LIVE") return "ENDING";
  return null;
}

/**
 * 移动端收到「服务端已安全接收」后的收口（占位）：ENDING→ENDED。
 * 未来可由「分片合并完成」或异步 Worker 自动触发，此处保留显式 API 便于联调。
 */
export function statusAfterHostFinalize(
  current: MeetingStatus
): MeetingStatus | null {
  if (current === "ENDING") return "ENDED";
  return null;
}
