import {
  createMeeting,
  listMeetings,
  type MeetingSummary,
} from "@/api/client";
import { Shell } from "@/components/Shell";
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";

export default function MeetingListPage() {
  const [rows, setRows] = useState<MeetingSummary[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [agenda, setAgenda] = useState("");
  const [loading, setLoading] = useState(true);

  async function refresh() {
    setErr(null);
    setLoading(true);
    try {
      setRows(await listMeetings());
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void refresh();
  }, []);

  async function onCreate(e: React.FormEvent) {
    e.preventDefault();
    setErr(null);
    try {
      await createMeeting({
        title: title.trim() || "未命名会议",
        agendaNotes: agenda.trim() || undefined,
      });
      setTitle("");
      setAgenda("");
      await refresh();
    } catch (ex) {
      setErr(ex instanceof Error ? ex.message : String(ex));
    }
  }

  return (
    <Shell>
      <h1 style={{ marginTop: 0 }}>会议列表</h1>
      {err ? <div className="err">{err}</div> : null}

      <div className="panel">
        <h2>新建会议</h2>
        <form className="grid-form" onSubmit={onCreate}>
          <label>
            标题
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="例如：季度复盘"
            />
          </label>
          <label>
            议程备注（可选）
            <textarea rows={3} value={agenda} onChange={(e) => setAgenda(e.target.value)} />
          </label>
          <button type="submit" className="btn primary">
            创建
          </button>
        </form>
      </div>

      <div className="panel">
        <div className="toolbar">
          <h2 style={{ margin: 0 }}>全部会议</h2>
          <span style={{ flex: 1 }} />
          <button type="button" className="btn" onClick={() => void refresh()} disabled={loading}>
            刷新
          </button>
        </div>
        {loading ? (
          <p className="muted">加载中…</p>
        ) : rows.length === 0 ? (
          <p className="muted">暂无会议，请先创建。</p>
        ) : (
          <table className="rows">
            <thead>
              <tr>
                <th>标题</th>
                <th>状态</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.map((m) => (
                <tr key={m.id}>
                  <td>{m.title}</td>
                  <td>
                    <span className="status-pill">{m.status}</span>
                  </td>
                  <td>
                    <Link to={`/meetings/${m.id}`}>打开详情</Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </Shell>
  );
}
