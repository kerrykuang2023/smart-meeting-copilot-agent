import {
  fetchPresence,
  presenceHeartbeat,
  type PresenceSessionDto,
} from "@/api/client";
import { useEffect, useState } from "react";

type Props = {
  meetingId: string;
  token: string;
};

export function PresencePanel({ meetingId, token }: Props) {
  const [sessions, setSessions] = useState<PresenceSessionDto[]>([]);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    async function beat() {
      try {
        await presenceHeartbeat(meetingId, token);
      } catch (e) {
        if (!cancelled) {
          setErr(e instanceof Error ? e.message : String(e));
        }
      }
    }

    async function poll() {
      try {
        const j = await fetchPresence(meetingId, token);
        if (!cancelled) {
          setSessions(j.sessions);
          setErr(null);
        }
      } catch (e) {
        if (!cancelled) {
          setErr(e instanceof Error ? e.message : String(e));
        }
      }
    }

    void beat();
    void poll();
    const hb = window.setInterval(() => void beat(), 20_000);
    const pr = window.setInterval(() => void poll(), 15_000);

    return () => {
      cancelled = true;
      window.clearInterval(hb);
      window.clearInterval(pr);
    };
  }, [meetingId, token]);

  const fmt = (iso: string | null) => {
    if (!iso) return "—";
    try {
      return new Date(iso).toLocaleTimeString();
    } catch {
      return iso;
    }
  };

  return (
    <div className="panel" data-testid="presence-panel">
      <h2 style={{ marginTop: 0, fontSize: "1rem" }}>本场在线</h2>
      {err ? <div className="err">{err}</div> : null}
      {sessions.length === 0 ? (
        <p className="muted">暂无会话记录（刷新心跳后可显示）</p>
      ) : (
        <ul style={{ paddingLeft: "1.1rem", margin: 0 }}>
          {sessions.map((s) => (
            <li key={s.participantSessionId} style={{ marginBottom: "0.35rem" }}>
              <strong>{s.displayName}</strong>{" "}
              <span className="muted">
                · {s.role === "host" ? "主持人" : "参会者"} · 最近{" "}
                {fmt(s.lastSeenAt)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
