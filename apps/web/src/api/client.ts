export type MeetingSummary = {
  id: string;
  title: string;
  status: string;
  startedAt?: string;
  endedAt?: string;
};

export type Meeting = MeetingSummary & {
  agendaNotes?: string;
  defaultRecipients?: string[];
};

export type QrcodePayload = {
  meetingId: string;
  title: string;
  guestJoinUrl: string;
  hostJoinUrl: string;
};

const SK_ORG = "mc_org_token";
const SK_API_BASE = "mc_api_base";

export function readOrgToken(): string {
  return sessionStorage.getItem(SK_ORG) ?? "";
}

export function writeOrgToken(t: string) {
  sessionStorage.setItem(SK_ORG, t);
}

export function readApiBase(): string {
  return sessionStorage.getItem(SK_API_BASE) ?? "";
}

export function writeApiBase(b: string) {
  sessionStorage.setItem(SK_API_BASE, b.trim());
}

export function hostTokenKey(meetingId: string) {
  return `mc_host_${meetingId}`;
}

export function readHostToken(meetingId: string): string {
  return sessionStorage.getItem(hostTokenKey(meetingId)) ?? "";
}

export function writeHostToken(meetingId: string, token: string) {
  sessionStorage.setItem(hostTokenKey(meetingId), token);
}

/** `/meetings` 或 `/meetings/:id/files`，会自动加前缀 `/api`。baseUrl 为空则相对当前站点（Docker/nginx 同源）。 */
async function apiFetch(
  path: string,
  init?: RequestInit & {
    organizerBearer?: boolean;
    participantBearer?: string;
  },
): Promise<Response> {
  const base = readApiBase().replace(/\/$/, "");
  const prefix = `${base}/api`;
  const url = `${prefix}${path.startsWith("/") ? path : `/${path}`}`;
  const headers = new Headers(init?.headers);
  if (init?.organizerBearer) {
    const t = readOrgToken();
    if (t) headers.set("Authorization", `Bearer ${t}`);
  }
  if (init?.participantBearer) {
    headers.set("Authorization", `Bearer ${init.participantBearer}`);
  }
  return fetch(url, { ...init, headers });
}

export async function listMeetings(): Promise<MeetingSummary[]> {
  const res = await apiFetch("/meetings");
  if (!res.ok) throw new Error(`列表失败 HTTP ${res.status}`);
  return res.json() as Promise<MeetingSummary[]>;
}

export async function createMeeting(body: {
  title: string;
  agendaNotes?: string;
}): Promise<Meeting> {
  const res = await apiFetch("/meetings", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const t = await res.text();
    throw new Error(`创建失败 ${res.status}: ${t}`);
  }
  return res.json() as Promise<Meeting>;
}

export async function getMeeting(meetingId: string): Promise<Meeting> {
  const res = await apiFetch(`/meetings/${meetingId}`);
  if (!res.ok) throw new Error(`读取会议 HTTP ${res.status}`);
  return res.json() as Promise<Meeting>;
}

export async function getQrcode(meetingId: string): Promise<QrcodePayload> {
  const res = await apiFetch(`/meetings/${meetingId}/qrcode`);
  if (!res.ok) throw new Error(`二维码接口 HTTP ${res.status}`);
  return res.json() as Promise<QrcodePayload>;
}

export async function createHostSession(
  meetingId: string,
  hostSecret: string,
  displayName: string,
): Promise<{ token: string }> {
  const res = await apiFetch(`/meetings/${meetingId}/sessions`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ hostSecret, displayName }),
  });
  if (!res.ok) {
    const t = await res.text();
    throw new Error(`主持人会话失败 ${res.status}: ${t}`);
  }
  const data = (await res.json()) as { token: string };
  return data;
}

export function extractSecretFromJoinUrl(joinUrl: string): string | null {
  try {
    const u = new URL(joinUrl, window.location.origin);
    return u.searchParams.get("k");
  } catch {
    return null;
  }
}

export async function postLifecycle(
  meetingId: string,
  action: "start" | "end" | "finalize",
  hostBearer: string,
): Promise<Meeting> {
  const res = await apiFetch(`/meetings/${meetingId}/${action}`, {
    method: "POST",
    participantBearer: hostBearer,
  });
  if (!res.ok) {
    const t = await res.text();
    throw new Error(`${action} 失败 ${res.status}: ${t}`);
  }
  return res.json() as Promise<Meeting>;
}

export async function listFiles(meetingId: string): Promise<{
  meetingId: string;
  files: Array<{
    assetId: string;
    kind: string;
    mime: string;
    relativePath?: string;
  }>;
}> {
  const res = await apiFetch(`/meetings/${meetingId}/files`, {
    organizerBearer: true,
  });
  if (!res.ok) {
    const t = await res.text();
    throw new Error(`素材列表失败 ${res.status}: ${t}`);
  }
  return res.json() as Promise<{
    meetingId: string;
    files: Array<{
      assetId: string;
      kind: string;
      mime: string;
      relativePath?: string;
    }>;
  }>;
}

export async function enqueueTranscribe(
  meetingId: string,
  assetId: string,
): Promise<void> {
  const res = await apiFetch(`/meetings/${meetingId}/transcribe`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ assetId }),
    organizerBearer: true,
  });
  if (!res.ok && res.status !== 202) {
    const t = await res.text();
    throw new Error(`排队转写失败 ${res.status}: ${t}`);
  }
}

export async function retryTranscribe(
  meetingId: string,
  assetId: string,
): Promise<void> {
  const res = await apiFetch(`/meetings/${meetingId}/transcribe/retry`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ assetId }),
    organizerBearer: true,
  });
  if (!res.ok && res.status !== 202) {
    const t = await res.text();
    throw new Error(`转写重试失败 ${res.status}: ${t}`);
  }
}

export async function fetchLatestTranscript(meetingId: string): Promise<unknown> {
  const res = await apiFetch(`/meetings/${meetingId}/transcripts/latest`, {
    organizerBearer: true,
  });
  if (!res.ok) {
    const t = await res.text();
    throw new Error(`转写读取失败 ${res.status}: ${t}`);
  }
  return res.json();
}

export async function generateMinutes(
  meetingId: string,
  body?: { supplementaryText?: string; templateId?: string },
): Promise<unknown> {
  const res = await apiFetch(`/meetings/${meetingId}/minutes/generate`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body ?? {}),
    organizerBearer: true,
  });
  if (!res.ok) {
    const t = await res.text();
    throw new Error(`生成纪要失败 ${res.status}: ${t}`);
  }
  return res.json();
}

export async function saveMinuteDocument(
  meetingId: string,
  contentBlocks: Record<string, unknown>,
  editor?: string,
): Promise<unknown> {
  const res = await apiFetch(`/meetings/${meetingId}/minutes`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ contentBlocks, editor }),
    organizerBearer: true,
  });
  if (!res.ok) {
    const t = await res.text();
    throw new Error(`保存纪要失败 ${res.status}: ${t}`);
  }
  return res.json();
}

export async function listMinuteVersions(meetingId: string): Promise<unknown> {
  const res = await apiFetch(`/meetings/${meetingId}/minutes/versions`, {
    organizerBearer: true,
  });
  if (!res.ok) {
    const t = await res.text();
    throw new Error(`纪要版本失败 ${res.status}: ${t}`);
  }
  return res.json();
}

export type SendMinutesEmailOptions = {
  recipients?: string[];
  minuteVersion?: number;
  includeMinuteKeys?: string[];
  attachmentAssetIds?: string[];
};

export async function sendMinutesEmail(
  meetingId: string,
  opts?: SendMinutesEmailOptions,
): Promise<void> {
  const res = await apiFetch(`/meetings/${meetingId}/email/send`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(opts ?? {}),
    organizerBearer: true,
  });
  if (!res.ok && res.status !== 202) {
    const t = await res.text();
    throw new Error(`排队发信失败 ${res.status}: ${t}`);
  }
}

export async function listEmailLogs(meetingId: string): Promise<unknown> {
  const res = await apiFetch(`/meetings/${meetingId}/email/logs`, {
    organizerBearer: true,
  });
  if (!res.ok) {
    const t = await res.text();
    throw new Error(`读取邮件日志失败 ${res.status}: ${t}`);
  }
  return res.json();
}
