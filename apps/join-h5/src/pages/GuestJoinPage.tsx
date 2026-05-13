import {
  createGuestSession,
  readApiBase,
  uploadMaterialFile,
  writeApiBase,
} from "@/api/client";
import { PresencePanel } from "@/components/PresencePanel";
import { useEffect, useMemo, useState } from "react";
import { useParams, useSearchParams } from "react-router-dom";

type QueueRow = {
  id: string;
  file: File;
  status: "pending" | "uploading" | "done" | "error";
  detail?: string;
};

export function GuestJoinPage() {
  const { meetingId = "" } = useParams();
  const [search] = useSearchParams();
  const joinSecret = useMemo(() => search.get("k") ?? "", [search]);
  const [name, setName] = useState("参会嘉宾");
  const [token, setToken] = useState("");
  const [status, setStatus] = useState("待入场");
  const [err, setErr] = useState<string | null>(null);
  const [queue, setQueue] = useState<QueueRow[]>([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const fromEnv = import.meta.env.VITE_API_ORIGIN?.trim();
    if (fromEnv && !readApiBase()) writeApiBase(fromEnv);
  }, []);

  async function join() {
    setErr(null);
    if (!meetingId || !joinSecret) {
      setErr("缺少会议 ID 或参数 k");
      return;
    }
    try {
      setStatus("正在换取会话…");
      const { token: t } = await createGuestSession(
        meetingId,
        joinSecret,
        name.trim() || "访客",
      );
      setToken(t);
      setStatus("已入场");
    } catch (e) {
      setStatus("入场失败");
      setErr(e instanceof Error ? e.message : String(e));
    }
  }

  function enqueueFiles(fileList: FileList | null) {
    if (!fileList?.length) return;
    const rows: QueueRow[] = [];
    for (let i = 0; i < fileList.length; i++) {
      const f = fileList[i];
      if (f && f.size > 0) {
        rows.push({
          id: crypto.randomUUID(),
          file: f,
          status: "pending",
        });
      }
    }
    if (!rows.length) {
      setErr("请选择非空文件");
      return;
    }
    setQueue((prev) => [...prev, ...rows]);
    setErr(null);
  }

  async function flushUploadQueue() {
    setErr(null);
    if (!token) {
      setErr("请先入场");
      return;
    }
    const pendings = queue.filter((r) => r.status === "pending");
    if (!pendings.length) {
      setErr("队列里没有待上传项（可多选文件加入队列）");
      return;
    }

    setBusy(true);
    for (const row of pendings) {
      const rid = row.id;
      setQueue((prev) =>
        prev.map((r) =>
          r.id === rid ? { ...r, status: "uploading", detail: undefined } : r,
        ),
      );
      try {
        await uploadMaterialFile(token, row.file, setStatus);
        setQueue((prev) =>
          prev.map((r) =>
            r.id === rid ? { ...r, status: "done", detail: undefined } : r,
          ),
        );
      } catch (e) {
        const detail = e instanceof Error ? e.message : String(e);
        setQueue((prev) =>
          prev.map((r) =>
            r.id === rid ? { ...r, status: "error", detail } : r,
          ),
        );
        setErr(detail);
      }
    }
    setBusy(false);
  }

  async function retryRow(id: string) {
    setErr(null);
    if (!token) return;
    const row = queue.find((r) => r.id === id);
    if (!row) return;
    setBusy(true);
    setQueue((prev) =>
      prev.map((r) =>
        r.id === id ? { ...r, status: "uploading", detail: undefined } : r,
      ),
    );
    try {
      await uploadMaterialFile(token, row.file, setStatus);
      setQueue((prev) =>
        prev.map((r) =>
          r.id === id ? { ...r, status: "done" } : r,
        ),
      );
    } catch (e) {
      const detail = e instanceof Error ? e.message : String(e);
      setQueue((prev) =>
        prev.map((r) =>
          r.id === id ? { ...r, status: "error", detail } : r,
        ),
      );
      setErr(detail);
    } finally {
      setBusy(false);
    }
  }

  if (!joinSecret) {
    return (
      <div className="err">
        链接缺少 <code>k</code> 参数，请使用组织者提供的完整参会链接。
      </div>
    );
  }

  return (
    <div>
      <p className="muted">
        会议 <code>{meetingId}</code>
      </p>
      {err ? <div className="err">{err}</div> : null}
      <div className="panel">
        <label>
          显示名称
          <input
            data-testid="participant-display-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        <button
          type="button"
          className="btn primary"
          data-testid="participant-join-btn"
          onClick={() => void join()}
          disabled={!!token}
        >
          入场
        </button>
        <p className={token ? "ok" : "muted"} data-testid="participant-upload-status">
          {status}
        </p>
      </div>

      {token ? (
        <>
          <div className="panel">
            <h2 style={{ marginTop: 0, fontSize: "1rem" }}>上传素材</h2>
            <p className="muted">可多选文件加入队列；失败项可单独重试。</p>
            <input
              data-testid="participant-file-input"
              type="file"
              multiple
              onChange={(e) => enqueueFiles(e.target.files)}
            />
            <button
              type="button"
              className="btn primary"
              style={{ marginTop: "0.75rem", width: "100%" }}
              data-testid="participant-upload-btn"
              disabled={busy}
              onClick={() => void flushUploadQueue()}
            >
              上传队列中的待传文件
            </button>
            {queue.length ? (
              <ul style={{ paddingLeft: "1.1rem", marginTop: "0.75rem" }}>
                {queue.map((r) => (
                  <li key={r.id} style={{ marginBottom: "0.35rem" }}>
                    <span className="mono">{r.file.name}</span>{" "}
                    <span className="muted">({r.status})</span>
                    {r.detail ? (
                      <span className="err" style={{ display: "block" }}>
                        {r.detail}
                      </span>
                    ) : null}
                    {r.status === "error" ? (
                      <button
                        type="button"
                        className="btn"
                        style={{ marginLeft: "0.35rem" }}
                        disabled={busy}
                        onClick={() => void retryRow(r.id)}
                      >
                        重试
                      </button>
                    ) : null}
                  </li>
                ))}
              </ul>
            ) : null}
          </div>

          <PresencePanel meetingId={meetingId} token={token} />
        </>
      ) : null}

      <p className="muted" style={{ marginTop: "1rem" }}>
        提示：与组织者 Web 共用浏览器会话存储键 <code>mc_api_base</code>。
      </p>
    </div>
  );
}
