import { defineConfig, devices } from "@playwright/test";

const apiBase = process.env.E2E_API_BASE_URL ?? "http://127.0.0.1:3000";
const webBase = process.env.E2E_WEB_BASE_URL ?? "http://127.0.0.1:5180";
const h5Base = process.env.E2E_H5_BASE_URL ?? "http://127.0.0.1:5181";

/**
 * - api：HTTP 冒烟。
 * - web：组织者 SPA（vite preview → 5180；根目录 `npm run test:e2e` 会先执行 `npm run build`）。
 * - join-h5：参会 SPA（vite preview → 5181）；API 通过 PUBLIC_JOIN_BASE_URL 生成 guestJoinUrl。
 * - multi-role：浏览器双角色 + Host/API（需 Worker + Edge Stub）。
 *
 * 本地 Windows 上若并行启动多个 webServer 且每条都 `npm run build`，易 OOM；故 preview-only + workers=1。
 */
export default defineConfig({
  testDir: "./specs",
  timeout: 240_000,
  expect: { timeout: 45_000 },
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? "github" : "list",
  workers: 1,
  fullyParallel: false,
  projects: [
    {
      name: "api",
      testMatch: /api-smoke\.spec\.ts$/,
      use: { baseURL: apiBase },
    },
    {
      name: "web",
      testMatch: /web-smoke\.spec\.ts$/,
      use: { baseURL: webBase },
    },
    {
      name: "join-h5",
      testMatch: /join-h5-smoke\.spec\.ts$/,
      use: {
        baseURL: h5Base,
        ...devices["iPhone 13"],
      },
    },
    {
      name: "multi-role",
      testMatch: /multi-role-journey\.spec\.ts$/,
      use: { baseURL: apiBase },
    },
  ],
  webServer: [
    {
      command:
        "npm run preview -w @meeting-copilot/web -- --host 127.0.0.1 --port 5180 --strictPort",
      cwd: "../..",
      url: webBase,
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
      env: {
        NODE_OPTIONS: process.env.NODE_OPTIONS ?? "--max-old-space-size=4096",
      },
    },
    {
      command:
        "npm run preview -w @meeting-copilot/join-h5 -- --host 127.0.0.1 --port 5181 --strictPort",
      cwd: "../..",
      url: h5Base,
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
      env: {
        NODE_OPTIONS: process.env.NODE_OPTIONS ?? "--max-old-space-size=4096",
      },
    },
  ],
});
