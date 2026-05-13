import {
  createHostSession,
  fetchMeeting,
  postHostLifecycle,
  uploadHostRecordingBlob,
} from "@/api/client";
import { PresencePanel } from "@/components/PresencePanel";
import { useMemo, useRef, useState } from "react";
import { useParams, useSearchParams } from "react-router-dom";

export function HostJoinPage() {
  const { meetingId = "" } = useParams();
  const [search] = useSearchParams();
  const hostSecret = useMemo(() => search.get("k") ?? "", [search]);
  const [name, setName] = useState("主持人");
  const [token, setToken] = useState("");
  const [title, setTitle] = useState("");
  const [status, setStatus] = useState("");
  const [hint, setHint] = useState("待入场");
  const [err, setErr] = useState<string | null>(null);

  const mrRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const [recording, setRecording] = useState(false);
  const [uploading, setUploading] = useState(false);

  async function refreshMeetingMeta() {
    if (!meetingId) return;
    try {
      const m = await fetchMeeting(meetingId);
      setTitle(m.title);
      setStatus(m.status);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    }
  }

  async function joinOnce() {
    setErr(null);
    if (!meetingId || !hostSecret) {
      setErr("缺少会议 ID 或参数 k");
      return;
    }
    try {
      setHint("正在换取主持人会话…");
      const res = await createHostSession(
        meetingId,
        hostSecret,
        name.trim() || "主持人",
      );
      setToken(res.token);
      setHint("已入场（主持人）");
      await refreshMeetingMeta();
    } catch (e) {
      setHint("入场失败");
      setErr(e instanceof Error ? e.message : String(e));
    }
  }

  async function startMeeting() {
    setErr(null);
    if (!token) return;
    try {
      const m = await postHostLifecycle(meetingId, "start", token);
      setStatus(m.status);
      setHint("已开始会议，可录音");
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    }
  }

  async function endMeeting() {
    setErr(null);
    if (!token) return;
    try {
      const m = await postHostLifecycle(meetingId, "end", token);
      setStatus(m.status);
      setHint("已结束会议（收尾中）");
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    }
  }

  async function finalizeMeeting() {
    setErr(null);
    if (!token) return;
    try {
      const m = await postHostLifecycle(meetingId, "finalize", token);
      setStatus(m.status);
      setHint("已收口（ENDED）");
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    }
  }

  async function startRecording() {
    setErr(null);
    if (!token || status !== "LIVE") {
      setErr("需先开始会议且处于 LIVE 方可录音");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      chunksRef.current = [];
      const mime = MediaRecorder.isTypeSupported("audio/webm;codecs=opus")
        ? "audio/webm;codecs=opus"
        : MediaRecorder.isTypeSupported("audio/webm")
          ? "audio/webm"
          : "";
      const mr = mime
        ? new MediaRecorder(stream, { mimeType: mime })
        : new MediaRecorder(stream);
      mr.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      mr.start(1000);
      mrRef.current = mr;
      setRecording(true);
      setHint("录制中…");
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    }
  }

  async function stopRecordingAndUpload() {
    setErr(null);
    const mr = mrRef.current;
    const stream = streamRef.current;
    if (!mr || !token) return;

    setUploading(true);
    setHint("正在停止录制并上传…");

    await new Promise<void>((resolve) => {
      mr.onstop = () => resolve();
      mr.stop();
    });
    stream?.getTracks().forEach((t) => t.stop());
    mrRef.current = null;
    streamRef.current = null;
    setRecording(false);

    const blob = new Blob(chunksRef.current, {
      type: mr.mimeType || "audio/webm",
    });
    chunksRef.current = [];

    try {
      await uploadHostRecordingBlob(token, blob, setHint);
      setHint("录音已上传；服务端校验通过后触发转写（若开启）");
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
      setHint("上传失败");
    } finally {
      setUploading(false);
      await refreshMeetingMeta();
    }
  }

  if (!hostSecret) {
    return (
      <div className="err">
        主持人链接缺少 <code>k</code> 参数，请使用组织者提供的完整主持入口。
      </div>
    );
  }

  return (
    <div>
      <p className="muted">
        会议 <code>{meetingId}</code>
      </p>
      {title ? (
        <p style={{ fontSize: "1.05rem", fontWeight: 600 }}>{title}</p>
      ) : null}
      {status ? (
        <p className="muted">
          状态：<span className="mono">{status}</span>
        </p>
      ) : null}
      {err ? <div className="err">{err}</div> : null}

      {!token ? (
        <div className="panel">
          <label>
            显示名称
            <input value={name} onChange={(e) => setName(e.target.value)} />
          </label>
          <button
            type="button"
            className="btn primary"
            onClick={() => void joinOnce()}
          >
            主持人入场
          </button>
          <p className="muted" data-testid="host-upload-status">
            {hint}
          </p>
        </div>
      ) : (
        <>
          <div className="panel">
            <div
              className="toolbar"
              style={{ flexWrap: "wrap", gap: "0.5rem" }}
            >
              <button
                type="button"
                className="btn primary"
                onClick={() => void refreshMeetingMeta()}
              >
                刷新会议状态
              </button>
              <button
                type="button"
                className="btn primary"
                disabled={status === "LIVE" || uploading}
                onClick={() => void startMeeting()}
              >
                开始会议
              </button>
              <button
                type="button"
                className="btn"
                disabled={status !== "LIVE" || uploading}
                onClick={() => void endMeeting()}
              >
                结束会议
              </button>
              <button
                type="button"
                className="btn"
                disabled={uploading}
                onClick={() => void finalizeMeeting()}
              >
                收口（ENDED）
              </button>
            </div>
            <p className="muted" data-testid="host-upload-status">
              {hint}
            </p>
          </div>

          <div className="panel">
            <h2 style={{ marginTop: 0, fontSize: "1rem" }}>录音</h2>
            <p className="muted">
              停录后合并为一轨上传（首期）；浏览器须允许麦克风。
            </p>
            <div className="toolbar">
              <button
                type="button"
                className="btn primary"
                disabled={recording || uploading || status !== "LIVE"}
                onClick={() => void startRecording()}
              >
                开始录音
              </button>
              <button
                type="button"
                className="btn"
                disabled={!recording || uploading}
                onClick={() => void stopRecordingAndUpload()}
              >
                停止并上传
              </button>
            </div>
          </div>

          <PresencePanel meetingId={meetingId} token={token} />
        </>
      )}
    </div>
  );
}
