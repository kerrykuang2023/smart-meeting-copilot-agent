import {
  readApiBase,
  readOrgToken,
  writeApiBase,
  writeOrgToken,
} from "@/api/client";
import { type ReactNode, useEffect, useState } from "react";
import { Link } from "react-router-dom";

export function Shell({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const [apiBase, setApiBase] = useState(readApiBase());
  const [orgTok, setOrgTok] = useState(readOrgToken());

  useEffect(() => {
    const fromEnv = import.meta.env.VITE_API_ORIGIN?.trim();
    if (fromEnv && !readApiBase()) {
      writeApiBase(fromEnv);
      setApiBase(fromEnv);
    }
  }, []);

  function persist() {
    writeApiBase(apiBase);
    writeOrgToken(orgTok);
    setOpen(false);
  }

  return (
    <div data-testid="organizer-root">
      <header
        style={{
          padding: "0.75rem 1.25rem",
          borderBottom: "1px solid #2a3548",
          background: "#141b26",
          display: "flex",
          flexWrap: "wrap",
          gap: "0.75rem",
          alignItems: "center",
        }}
      >
        <h1 style={{ margin: 0, fontSize: "1.05rem", fontWeight: 700 }}>
          <Link to="/" style={{ color: "inherit", textDecoration: "none" }}>
            组织者控制台
          </Link>
        </h1>
        <span className="muted" data-testid="organizer-placeholder">
          端到端：会议列表 → 详情 → 主持人控制 / 组织者素材与纪要
        </span>
        <span style={{ flex: 1 }} />
        <button type="button" className="btn" onClick={() => setOpen(!open)}>
          API / 令牌设置
        </button>
      </header>

      {open ? (
        <div className="panel" style={{ margin: "1rem 1.25rem 0" }}>
          <h2>连接后端</h2>
          <p className="muted">
            Docker 全栈：此处 API 基础路径<strong>留空</strong>即可（页面与{" "}
            <code>/api</code> 同源）。本地仅起 API 时用 Vite 代理，同样可留空。
            <br />
            组织者 Bearer 默认可与 compose 中一致，例如{" "}
            <code>docker_dev_organizer</code>。
          </p>
          <div className="grid-form">
            <label>
              API 基础路径（可选，不含 /api）
              <input
                data-testid="organizer-api-base-input"
                value={apiBase}
                onChange={(e) => setApiBase(e.target.value)}
                placeholder="留空 = 当前站点"
              />
            </label>
            <label>
              组织者 Bearer 令牌
              <input
                data-testid="organizer-token-input"
                type="password"
                autoComplete="off"
                value={orgTok}
                onChange={(e) => setOrgTok(e.target.value)}
                placeholder="docker_dev_organizer"
              />
            </label>
            <div className="toolbar">
              <button type="button" className="btn primary" data-testid="organizer-settings-save" onClick={persist}>
                保存到会话
              </button>
            </div>
          </div>
        </div>
      ) : null}

      <main style={{ padding: "1rem 1.25rem 2rem", maxWidth: 960 }}>
        {children}
      </main>
    </div>
  );
}
