const SK_API_BASE = "mc_api_base";

export function readApiBase(): string {
  return sessionStorage.getItem(SK_API_BASE) ?? "";
}

export function writeApiBase(b: string) {
  sessionStorage.setItem(SK_API_BASE, b.trim());
}

export async function apiFetch(
  path: string,
  init?: RequestInit & { bearer?: string },
): Promise<Response> {
  const base = readApiBase().replace(/\/$/, "");
  const url = `${base}/api${path.startsWith("/") ? path : `/${path}`}`;
  const headers = new Headers(init?.headers);
  if (init?.bearer) {
    headers.set("Authorization", `Bearer ${init.bearer}`);
  }
  return fetch(url, { ...init, headers });
}

export type MeetingSummaryDto = {
  id: string;
  title: string;
  status: string;
};

export type PresenceSessionDto = {
  participantSessionId: string;
  displayName: string;
  role: string;
  lastSeenAt: string | null;
  createdAt: string | null;
};

export async function createGuestSession(
  meetingId: string,
  joinSecret: string,
  displayName: string,
): Promise<{ token: string }> {
  const res = await apiFetch(`/meetings/${meetingId}/sessions`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ joinSecret, displayName }),
  });
  if (!res.ok) {
    throw new Error(`入场失败 ${res.status}: ${await res.text()}`);
  }
  return res.json() as Promise<{ token: string }>;
}

export async function createHostSession(
  meetingId: string,
  hostSecret: string,
  displayName: string,
): Promise<{ token: string; role: string }> {
  const res = await apiFetch(`/meetings/${meetingId}/sessions`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ hostSecret, displayName }),
  });
  if (!res.ok) {
    throw new Error(`主持人入场失败 ${res.status}: ${await res.text()}`);
  }
  return res.json() as Promise<{ token: string; role: string }>;
}

export async function fetchMeeting(meetingId: string): Promise<MeetingSummaryDto> {
  const res = await apiFetch(`/meetings/${meetingId}`);
  if (!res.ok) {
    throw new Error(`读取会议 ${res.status}: ${await res.text()}`);
  }
  return res.json() as Promise<MeetingSummaryDto>;
}

export async function postHostLifecycle(
  meetingId: string,
  action: "start" | "end" | "finalize",
  hostToken: string,
): Promise<MeetingSummaryDto> {
  const res = await apiFetch(`/meetings/${meetingId}/${action}`, {
    method: "POST",
    bearer: hostToken,
  });
  if (!res.ok) {
    throw new Error(`${action} ${res.status}: ${await res.text()}`);
  }
  return res.json() as Promise<MeetingSummaryDto>;
}

export async function presenceHeartbeat(
  meetingId: string,
  token: string,
): Promise<void> {
  const res = await apiFetch(`/meetings/${meetingId}/presence/heartbeat`, {
    method: "POST",
    bearer: token,
  });
  if (!res.ok) {
    throw new Error(`heartbeat ${res.status}: ${await res.text()}`);
  }
}

export async function fetchPresence(
  meetingId: string,
  token: string,
): Promise<{ meetingId: string; sessions: PresenceSessionDto[] }> {
  const res = await apiFetch(`/meetings/${meetingId}/presence`, {
    bearer: token,
  });
  if (!res.ok) {
    throw new Error(`在场列表 ${res.status}: ${await res.text()}`);
  }
  return res.json() as Promise<{
    meetingId: string;
    sessions: PresenceSessionDto[];
  }>;
}

function uint8ToArrayBuffer(u: Uint8Array): ArrayBuffer {
  const sliced = u.buffer.slice(u.byteOffset, u.byteOffset + u.byteLength);
  return sliced as ArrayBuffer;
}

async function sha256Hex(data: Uint8Array): Promise<string> {
  const hash = await crypto.subtle.digest("SHA-256", uint8ToArrayBuffer(data));
  return [...new Uint8Array(hash)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

async function uploadSingleChunk(
  bearer: string,
  body: Uint8Array,
  fileName: string,
  mime: string,
  mediaType: "material" | "host_audio" | "host_video",
  onStatus: (s: string) => void,
): Promise<void> {
  const uploadId = crypto.randomUUID();
  const totalSize = body.byteLength;
  const chunkSize = totalSize;
  if (totalSize === 0) throw new Error("空文件");

  onStatus("初始化上传…");
  const init = await apiFetch(`/uploads/init`, {
    method: "POST",
    bearer,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      uploadId,
      fileName,
      mime,
      totalSize,
      chunkSize,
      mediaType,
    }),
  });
  if (!init.ok) {
    throw new Error(`init ${init.status}: ${await init.text()}`);
  }

  const chunkSha = await sha256Hex(body);
  onStatus("上传分片…");
  const put = await apiFetch(`/uploads/${uploadId}/chunks/0`, {
    method: "PUT",
    bearer,
    headers: {
      "Content-Type": "application/octet-stream",
      "X-Chunk-Sha256": chunkSha,
    },
    body: uint8ToArrayBuffer(body),
  });
  if (put.status !== 204) {
    throw new Error(`chunk ${put.status}: ${await put.text()}`);
  }

  onStatus("合并完成…");
  const done = await apiFetch(`/uploads/${uploadId}/complete`, {
    method: "POST",
    bearer,
  });
  if (!done.ok) {
    throw new Error(`complete ${done.status}: ${await done.text()}`);
  }
  onStatus("上传完成");
}

export async function uploadMaterialFile(
  bearer: string,
  file: File,
  onStatus: (s: string) => void,
): Promise<void> {
  const buf = new Uint8Array(await file.arrayBuffer());
  if (buf.byteLength === 0) throw new Error("空文件");
  await uploadSingleChunk(
    bearer,
    buf,
    file.name || "upload.bin",
    file.type || "application/octet-stream",
    "material",
    onStatus,
  );
}

export async function uploadHostRecordingBlob(
  bearer: string,
  blob: Blob,
  onStatus: (s: string) => void,
): Promise<void> {
  const buf = new Uint8Array(await blob.arrayBuffer());
  if (buf.byteLength === 0) throw new Error("录音为空");
  const ext = blob.type.includes("webm") ? "webm" : "bin";
  await uploadSingleChunk(
    bearer,
    buf,
    `host-recording.${ext}`,
    blob.type || "audio/webm",
    "host_audio",
    onStatus,
  );
}
