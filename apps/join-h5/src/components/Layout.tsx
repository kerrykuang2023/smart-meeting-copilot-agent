import { readApiBase, writeApiBase } from "@/api/client";
import type { ReactNode } from "react";
import { useState } from "react";
import { useLocation } from "react-router-dom";

export function Layout({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const [base, setBase] = useState(readApiBase());
  const loc = useLocation();
  const hostMode = loc.pathname.includes("/host");

  return (
    <div data-testid="join-h5-root">
      <header
        style={{
          padding: "0.75rem 1rem",
          borderBottom: "1px solid #2a3550",
          background: "#121a30",
        }}
      >
        <h1 style={{ margin: 0, fontSize: "1.15rem" }}>
          {hostMode ? "主持人移动端" : "扫码参会"}
        </h1>
        <p className="muted" data-testid="join-h5-placeholder" style={{ margin: "0.35rem 0 0" }}>
          {hostMode
            ? "开始 / 结束会议 · 本地录音并在停录后上传 · 需麦克风权限。"
            : "使用组织者分享的链接入场；上传素材需会议处于 LIVE / ENDING / ENDED。"}
        </p>
        <button type="button" className="btn" style={{ marginTop: "0.5rem" }} onClick={() => setOpen(!open)}>
          API 地址（可选）
        </button>
        {open ? (
          <div className="panel">
            <label>
              API 基础路径（不含 /api，留空=同源）
              <input
                value={base}
                onChange={(e) => setBase(e.target.value)}
                placeholder="Docker 参会站点通常留空"
              />
            </label>
            <button
              type="button"
              className="btn primary"
              onClick={() => {
                writeApiBase(base);
                setOpen(false);
              }}
            >
              保存
            </button>
          </div>
        ) : null}
      </header>
      <div style={{ padding: "1rem" }}>{children}</div>
    </div>
  );
}
