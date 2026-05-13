import {
  createHostSession,
  enqueueTranscribe,
  extractSecretFromJoinUrl,
  fetchLatestTranscript,
  generateMinutes,
  getMeeting,
  getQrcode,
  listEmailLogs,
  listFiles,
  listMinuteVersions,
  postLifecycle,
  readHostToken,
  retryTranscribe,
  saveMinuteDocument,
  sendMinutesEmail,
  writeHostToken,
  type Meeting,
  type QrcodePayload,
} from "@/api/client";
import { MINUTE_TEMPLATES, type MinuteTemplateId } from "@/minuteTemplates";
import { Shell } from "@/components/Shell";
import { useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";

type FileRow = {
  assetId: string;
  kind: string;
  mime: string;
  relativePath?: string;
};

export default function MeetingDetailPage() {
  const { meetingId = "" } = useParams();
  const [meeting, setMeeting] = useState<Meeting | null>(null);
  const [qr, setQr] = useState<QrcodePayload | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [files, setFiles] = useState<FileRow[]>([]);
  const [pickAsset, setPickAsset] = useState("");
  const [txJson, setTxJson] = useState<string>("");
  const [versionsJson, setVersionsJson] = useState<string>("");

  const [minuteTemplateId, setMinuteTemplateId] =
    useState<MinuteTemplateId>("standard");
  const [minuteEditorJson, setMinuteEditorJson] = useState<string>("");

  const [emailRecipients, setEmailRecipients] = useState<string>("");
  const [emailIncludeSummary, setEmailIncludeSummary] = useState(true);
  const [emailIncludeDecisions, setEmailIncludeDecisions] = useState(true);
  const [emailIncludeActions, setEmailIncludeActions] = useState(true);
  const [emailAttachIds, setEmailAttachIds] = useState<string[]>([]);
  const [emailLogsJson, setEmailLogsJson] = useState<string>("");

  const hostTok = readHostToken(meetingId);

  const guestMaterials = useMemo(
    () => files.filter((f) => f.kind === "material"),
    [files],
  );
  const hostAssets = useMemo(
    () => files.filter((f) => f.kind !== "material"),
    [files],
  );

  useEffect(() => {
    if (!meeting) return;
    setEmailRecipients((cur) => {
      if (cur.trim()) return cur;
      return meeting.defaultRecipients?.join(", ") ?? "";
    });
  }, [meeting]);

  async function loadCore() {
    if (!meetingId) return;
    setErr(null);
    try {
      const [m, q] = await Promise.all([
        getMeeting(meetingId),
        getQrcode(meetingId),
      ]);
      setMeeting(m);
      setQr(q);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    }
  }

  useEffect(() => {
    void loadCore();
  }, [meetingId]);

  async function assumeHost() {
    setErr(null);
    setMsg(null);
    if (!qr) return;
    const secret = extractSecretFromJoinUrl(qr.hostJoinUrl);
    if (!secret) {
      setErr("无法从主持人链接解析密钥");
      return;
    }
    try {
      const { token } = await createHostSession(meetingId, secret, "组织者主持人");
      writeHostToken(meetingId, token);
      window.location.reload();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    }
  }

  async function doLifecycle(a: "start" | "end" | "finalize") {
    setErr(null);
    setMsg(null);
    const t = readHostToken(meetingId);
    if (!t) {
      setErr("请先点击「以主持人身份接管」");
      return;
    }
    try {
      const m = await postLifecycle(meetingId, a, t);
      setMeeting(m);
      setMsg(`状态已更新：${m.status}`);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    }
  }

  async function refreshFiles() {
    setErr(null);
    try {
      const r = await listFiles(meetingId);
      setFiles(r.files as FileRow[]);
      if (r.files.length && !pickAsset) setPickAsset(r.files[0]!.assetId);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    }
  }

  async function refreshTranscript() {
    setErr(null);
    try {
      const j = await fetchLatestTranscript(meetingId);
      setTxJson(JSON.stringify(j, null, 2));
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    }
  }

  async function runTranscribe() {
    setErr(null);
    setMsg(null);
    if (!pickAsset) {
      setErr("请选择素材 assetId");
      return;
    }
    try {
      await enqueueTranscribe(meetingId, pickAsset);
      setMsg("转写任务已入队，等待 Worker 完成后点「刷新转写」。");
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    }
  }

  async function runTranscribeRetry() {
    setErr(null);
    setMsg(null);
    if (!pickAsset) {
      setErr("请选择素材 assetId");
      return;
    }
    try {
      await retryTranscribe(meetingId, pickAsset);
      setMsg("转写重试已入队（新 revision）。");
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    }
  }

  async function runMinutes() {
    setErr(null);
    setMsg(null);
    try {
      const j = (await generateMinutes(meetingId, {
        templateId: minuteTemplateId,
      })) as {
        contentBlocks?: Record<string, unknown>;
      };
      setMsg("纪要已生成，可在下方编辑 JSON 后保存新版本");
      setMinuteEditorJson(JSON.stringify(j.contentBlocks ?? {}, null, 2));
      await refreshVersionsAfterGen();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    }
  }

  async function refreshVersionsAfterGen() {
    try {
      const j = await listMinuteVersions(meetingId);
      setVersionsJson(JSON.stringify(j, null, 2));
    } catch {
      /* ignore */
    }
  }

  async function refreshVersions() {
    setErr(null);
    try {
      const j = await listMinuteVersions(meetingId);
      setVersionsJson(JSON.stringify(j, null, 2));
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    }
  }

  async function saveMinuteEdit() {
    setErr(null);
    setMsg(null);
    let blocks: Record<string, unknown>;
    try {
      blocks = JSON.parse(minuteEditorJson || "{}") as Record<string, unknown>;
    } catch {
      setErr("纪要 JSON 解析失败");
      return;
    }
    try {
      await saveMinuteDocument(meetingId, blocks, "organizer-web");
      setMsg("纪要新版本已保存");
      await refreshVersions();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    }
  }

  function parseRecipientList(raw: string): string[] {
    return raw
      .split(/[,;\s]+/)
      .map((s) => s.trim())
      .filter(Boolean);
  }

  async function refreshEmailLogs() {
    setErr(null);
    try {
      const j = await listEmailLogs(meetingId);
      setEmailLogsJson(JSON.stringify(j, null, 2));
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    }
  }

  async function runEmail() {
    setErr(null);
    setMsg(null);
    const keys: string[] = [];
    if (emailIncludeSummary) keys.push("summary");
    if (emailIncludeDecisions) keys.push("decisions");
    if (emailIncludeActions) keys.push("actions");
    const recips = parseRecipientList(emailRecipients);
    try {
      await sendMinutesEmail(meetingId, {
        recipients: recips.length ? recips : undefined,
        includeMinuteKeys: keys.length ? keys : undefined,
        attachmentAssetIds:
          emailAttachIds.length > 0 ? emailAttachIds : undefined,
      });
      setMsg("邮件任务已入队（Mailpit / SMTP）");
      await refreshEmailLogs();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    }
  }

  function renderFileTable(rows: FileRow[]) {
    return (
      <table className="rows">
        <thead>
          <tr>
            <th>assetId</th>
            <th>kind</th>
            <th>mime</th>
            <th>path</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((f) => (
            <tr key={f.assetId}>
              <td className="mono">{f.assetId}</td>
              <td>{f.kind}</td>
              <td>{f.mime}</td>
              <td className="mono" style={{ fontSize: "0.8rem" }}>
                {f.relativePath ?? "—"}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    );
  }

  if (!meetingId) {
    return (
      <Shell>
        <p>无效的会议 ID</p>
      </Shell>
    );
  }

  return (
    <Shell>
      <div className="toolbar">
        <Link to="/">← 返回列表</Link>
        <span style={{ flex: 1 }} />
        <button type="button" className="btn" onClick={() => void loadCore()}>
          刷新会议信息
        </button>
      </div>

      <h1 style={{ marginTop: 0 }}>{meeting?.title ?? "会议详情"}</h1>
      {meeting ? (
        <p className="muted">
          ID：<span className="mono">{meeting.id}</span> · 状态{" "}
          <span className="status-pill">{meeting.status}</span>
          {hostTok ? (
            <span>
              {" "}
              · <span className="ok">已具备主持人令牌</span>
            </span>
          ) : null}
        </p>
      ) : null}

      {err ? <div className="err">{err}</div> : null}
      {msg ? <div className="ok">{msg}</div> : null}

      <div className="panel">
        <h2>入场链接（二维码接口）</h2>
        {qr ? (
          <>
            <p className="muted">参会链接（移动端 join-h5）</p>
            <p className="mono">{qr.guestJoinUrl}</p>
            <p className="muted">主持人链接（移动端 join-h5 /host）</p>
            <p className="mono">{qr.hostJoinUrl}</p>
            <div className="toolbar">
              <button type="button" className="btn primary" onClick={() => void assumeHost()}>
                以主持人身份接管（换 Bearer 调开始/结束）
              </button>
            </div>
          </>
        ) : (
          <p className="muted">加载中…</p>
        )}
      </div>

      <div className="panel">
        <h2>主持人 · 生命周期</h2>
        <p className="muted">
          使用上面「接管」后获得的会话令牌调用{" "}
          <code>start</code> / <code>end</code> / <code>finalize</code>。
        </p>
        <div className="toolbar">
          <button type="button" className="btn primary" onClick={() => void doLifecycle("start")}>
            开始（→ LIVE）
          </button>
          <button type="button" className="btn" onClick={() => void doLifecycle("end")}>
            结束（→ ENDING）
          </button>
          <button type="button" className="btn danger" onClick={() => void doLifecycle("finalize")}>
            收口（→ ENDED）
          </button>
        </div>
      </div>

      <div className="panel">
        <h2>组织者 · 素材树（分区）</h2>
        <p className="muted">需配置页顶「组织者 Bearer」。对齐 PRD F-301 分区视图。</p>
        <div className="toolbar">
          <button type="button" className="btn" data-testid="organizer-refresh-files" onClick={() => void refreshFiles()}>
            刷新素材列表
          </button>
        </div>
        {files.length === 0 ? (
          <p className="muted">暂无素材（可由参会端 / 主持端上传后刷新）。</p>
        ) : (
          <>
            <details open style={{ marginTop: "0.75rem" }}>
              <summary style={{ cursor: "pointer", fontWeight: 600 }}>
                参会材料 ({guestMaterials.length})
              </summary>
              {guestMaterials.length ?
                renderFileTable(guestMaterials)
              : <p className="muted">暂无参会上传</p>}
            </details>
            <details open style={{ marginTop: "0.75rem" }}>
              <summary style={{ cursor: "pointer", fontWeight: 600 }}>
                主持录制 / 导出 ({hostAssets.length})
              </summary>
              {hostAssets.length ?
                renderFileTable(hostAssets)
              : <p className="muted">暂无主持侧素材</p>}
            </details>

            <label className="muted" style={{ display: "block", marginTop: "0.75rem" }}>
              用于排队转写 / 重试
              <select
                style={{
                  marginLeft: "0.5rem",
                  padding: "0.35rem",
                  borderRadius: 6,
                  background: "#121822",
                  color: "#e8eaef",
                  border: "1px solid #2a3548",
                }}
                value={pickAsset}
                onChange={(e) => setPickAsset(e.target.value)}
              >
                {files.map((f) => (
                  <option key={f.assetId} value={f.assetId}>
                    {f.kind} · {f.assetId.slice(0, 8)}…
                  </option>
                ))}
              </select>
            </label>
            <div className="toolbar">
              <button type="button" className="btn primary" data-testid="organizer-enqueue-transcribe" onClick={() => void runTranscribe()}>
                排队转写
              </button>
              <button type="button" className="btn" data-testid="organizer-retry-transcribe" onClick={() => void runTranscribeRetry()}>
                转写失败重试（新 revision）
              </button>
              <button type="button" className="btn" onClick={() => void refreshTranscript()}>
                刷新转写结果
              </button>
            </div>
            {txJson ? (
              <pre className="mono" style={{ whiteSpace: "pre-wrap", marginTop: "0.5rem" }}>
                {txJson}
              </pre>
            ) : null}
          </>
        )}
      </div>

      <div className="panel">
        <h2>组织者 · 纪要（模板 + 编辑）</h2>
        <p className="muted">对齐 PRD §5.7 / F-402～F-404：内置模板；生成后可编辑 JSON 保存新版本。</p>
        <label className="muted" style={{ display: "block", marginBottom: "0.5rem" }}>
          纪要模板
          <select
            style={{
              marginLeft: "0.5rem",
              padding: "0.35rem",
              borderRadius: 6,
              background: "#121822",
              color: "#e8eaef",
              border: "1px solid #2a3548",
            }}
            value={minuteTemplateId}
            onChange={(e) => setMinuteTemplateId(e.target.value as MinuteTemplateId)}
          >
            {MINUTE_TEMPLATES.map((t) => (
              <option key={t.id} value={t.id}>
                {t.label}
              </option>
            ))}
          </select>
        </label>
        <div className="toolbar">
          <button type="button" className="btn primary" data-testid="organizer-generate-minutes" onClick={() => void runMinutes()}>
            生成纪要（Edge LLM）
          </button>
          <button type="button" className="btn" onClick={() => void refreshVersions()}>
            列出纪要版本
          </button>
          <button type="button" className="btn" onClick={() => void saveMinuteEdit()}>
            保存编辑为新版本
          </button>
        </div>
        <label className="muted" style={{ display: "block", marginTop: "0.75rem" }}>
          content_blocks（JSON）
          <textarea
            style={{
              width: "100%",
              minHeight: 160,
              marginTop: "0.35rem",
              fontFamily: "ui-monospace, monospace",
              fontSize: "0.85rem",
            }}
            value={minuteEditorJson}
            onChange={(e) => setMinuteEditorJson(e.target.value)}
            placeholder='生成后自动填入，例如 {"summary":"...","decisions":[],"actions":[]}'
          />
        </label>
        {versionsJson ? (
          <pre className="mono" style={{ whiteSpace: "pre-wrap", marginTop: "0.5rem" }}>
            {versionsJson}
          </pre>
        ) : null}
      </div>

      <div className="panel">
        <h2>组织者 · 邮件向导（正文块 + 附件）</h2>
        <p className="muted">对齐 PRD §5.8：勾选纪要区块、选择本场附件、编辑收件人。</p>
        <label className="muted" style={{ display: "block" }}>
          收件人（逗号 / 分号分隔，留空用会议默认）
          <input
            style={{
              width: "100%",
              marginTop: "0.35rem",
              padding: "0.35rem",
              borderRadius: 6,
              background: "#121822",
              color: "#e8eaef",
              border: "1px solid #2a3548",
            }}
            value={emailRecipients}
            onChange={(e) => setEmailRecipients(e.target.value)}
            placeholder="a@x.com, b@y.com"
          />
        </label>
        <div style={{ marginTop: "0.75rem" }}>
          <span className="muted">纪要正文包含：</span>
          <label style={{ marginLeft: "0.75rem" }}>
            <input type="checkbox" checked={emailIncludeSummary} onChange={(e) => setEmailIncludeSummary(e.target.checked)} /> summary
          </label>
          <label style={{ marginLeft: "0.75rem" }}>
            <input type="checkbox" checked={emailIncludeDecisions} onChange={(e) => setEmailIncludeDecisions(e.target.checked)} /> decisions
          </label>
          <label style={{ marginLeft: "0.75rem" }}>
            <input type="checkbox" checked={emailIncludeActions} onChange={(e) => setEmailIncludeActions(e.target.checked)} /> actions
          </label>
        </div>
        <label className="muted" style={{ display: "block", marginTop: "0.75rem" }}>
          附件（按住 Ctrl/Cmd 多选素材 asset）
          <select
            multiple
            size={6}
            style={{
              width: "100%",
              marginTop: "0.35rem",
              padding: "0.35rem",
              borderRadius: 6,
              background: "#121822",
              color: "#e8eaef",
              border: "1px solid #2a3548",
            }}
            value={emailAttachIds}
            onChange={(e) =>
              setEmailAttachIds(Array.from(e.target.selectedOptions).map((o) => o.value))
            }
          >
            {files.map((f) => (
              <option key={f.assetId} value={f.assetId}>
                {f.kind} · {f.relativePath ?? f.assetId.slice(0, 8)}
              </option>
            ))}
          </select>
        </label>
        <div className="toolbar">
          <button type="button" className="btn primary" data-testid="organizer-send-email" onClick={() => void runEmail()}>
            排队发送邮件
          </button>
          <button type="button" className="btn" onClick={() => void refreshEmailLogs()}>
            刷新投递日志
          </button>
        </div>
        {emailLogsJson ? (
          <pre className="mono" style={{ whiteSpace: "pre-wrap", marginTop: "0.5rem" }}>
            {emailLogsJson}
          </pre>
        ) : null}
      </div>
    </Shell>
  );
}
