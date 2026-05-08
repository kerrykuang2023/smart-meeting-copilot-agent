import { defineConfig, devices } from "@playwright/test";

const apiBase = process.env.E2E_API_BASE_URL ?? "http://127.0.0.1:3000";
const webBase = process.env.E2E_WEB_BASE_URL ?? "http://127.0.0.1:5180";
const h5Base = process.env.E2E_H5_BASE_URL ?? "http://127.0.0.1:5181";

/**
 * - api：HTTP 冒烟（需独立起的 Meeting API）。
 * - web / join-h5：静态占位页（各 app 下 public 目录）；Playwright 通过 webServer 拉起 serve。
 */
export default defineConfig({
  testDir: "./specs",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? "github" : "list",
  projects: [
    {
      name: "api",
      testMatch: /api-smoke\.spec\.ts$/,
      use: {
        baseURL: apiBase,
      },
    },
    {
      name: "web",
      testMatch: /web-smoke\.spec\.ts$/,
      use: {
        baseURL: webBase,
      },
    },
    {
      name: "join-h5",
      testMatch: /join-h5-smoke\.spec\.ts$/,
      use: {
        baseURL: h5Base,
        ...devices["iPhone 13"],
      },
    },
  ],
  webServer: [
    {
      command:
        "npx serve -L -l tcp://127.0.0.1:5180 ../../apps/web/public",
      url: webBase,
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
    },
    {
      command:
        "npx serve -L -l tcp://127.0.0.1:5181 ../../apps/join-h5/public",
      url: h5Base,
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
    },
  ],
});
