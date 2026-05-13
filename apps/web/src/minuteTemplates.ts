export const MINUTE_TEMPLATES = [
  { id: "standard", label: "标准纪要（概要/决议/行动）" },
  { id: "boardroom", label: "管理层决议口径" },
  { id: "standup", label: "站会简短同步" },
] as const;

export type MinuteTemplateId = (typeof MINUTE_TEMPLATES)[number]["id"];
