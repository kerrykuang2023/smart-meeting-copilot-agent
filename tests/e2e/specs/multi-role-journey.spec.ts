import { mkdirSync, writeFileSync } from "node:fs";

import { join } from "node:path";

import { randomUUID } from "node:crypto";

import { test, expect } from "@playwright/test";

import { minimalSilentWav } from "../helpers/wav";



/**

 * 角色：

 * - Host：HTTP API（sessions + start）— 模拟主持人客户端。

 * - Guest：浏览器参会页上传素材。

 * - Organizer：浏览器组织者控制台 + Bearer（转写 / 纪要 / 发信）。

 *

 * 依赖：Postgres、API、Worker、Edge Stub、Mailpit（SMTP）、双前端 preview。

 */

test.describe.configure({ mode: "serial" });



async function mailpitMessageTotal(

  request: import("@playwright/test").APIRequestContext,

  mailpitUrl: string,

): Promise<number> {

  const r = await request.get(`${mailpitUrl.replace(/\/$/, "")}/api/v1/messages`);

  if (!r.ok()) return -1;

  const j = (await r.json()) as {

    total?: number;

    Total?: number;

    messages?: unknown[];

  };

  if (typeof j.total === "number") return j.total;

  if (typeof j.Total === "number") return j.Total;

  return Array.isArray(j.messages) ? j.messages.length : 0;

}



test.describe("Multi-role journey", () => {

  test("guest uploads → organizer transcribes → minutes → Mailpit receives mail", async ({

    browser,

    request,

  }) => {

    test.skip(!process.env.ORGANIZER_API_TOKEN, "ORGANIZER_API_TOKEN required");



    const apiBase = process.env.E2E_API_BASE_URL ?? "http://127.0.0.1:3000";

    const webBase = process.env.E2E_WEB_BASE_URL ?? "http://127.0.0.1:5180";

    const mailpitUrl =

      process.env.E2E_MAILPIT_URL ?? "http://127.0.0.1:8025";

    const orgTok = process.env.ORGANIZER_API_TOKEN!;



    const cre = await request.post(`${apiBase}/api/meetings`, {

      data: {

        title: `E2E multi-role ${randomUUID().slice(0, 8)}`,

        agendaNotes: "playwright multi-role",

        defaultRecipients: ["e2e-inbox@example.com"],

      },

    });

    expect(cre.status()).toBe(201);

    const meeting = (await cre.json()) as { id: string };



    const qrRes = await request.get(

      `${apiBase}/api/meetings/${meeting.id}/qrcode`,

    );

    expect(qrRes.ok()).toBeTruthy();

    const qr = (await qrRes.json()) as {

      guestJoinUrl: string;

      hostJoinUrl: string;

    };



    const hostSecret = new URL(qr.hostJoinUrl).searchParams.get("k");

    expect(hostSecret).toBeTruthy();



    const hostSess = await request.post(

      `${apiBase}/api/meetings/${meeting.id}/sessions`,

      {

        data: {

          hostSecret,

          displayName: "pw-host",

        },

      },

    );

    expect(hostSess.ok()).toBeTruthy();

    const hostTok = ((await hostSess.json()) as { token: string }).token;



    const start = await request.post(

      `${apiBase}/api/meetings/${meeting.id}/start`,

      {

        headers: { Authorization: `Bearer ${hostTok}` },

      },

    );

    expect(start.ok()).toBeTruthy();



    const tmpDir = join(process.cwd(), "test-results", "upload-tmp");

    mkdirSync(tmpDir, { recursive: true });

    const wavPath = join(tmpDir, `pw-${randomUUID()}.wav`);

    writeFileSync(wavPath, minimalSilentWav());



    const guestCtx = await browser.newContext();

    await guestCtx.addInitScript((base: string) => {

      sessionStorage.setItem("mc_api_base", base);

    }, apiBase.replace(/\/$/, ""));

    const guestPage = await guestCtx.newPage();

    await guestPage.goto(qr.guestJoinUrl);

    await guestPage.getByTestId("participant-display-name").fill("pw-guest");

    await guestPage.getByTestId("participant-join-btn").click();

    await expect(guestPage.getByTestId("participant-upload-status")).toContainText(

      "已入场",

      { timeout: 30_000 },

    );



    await guestPage.setInputFiles(

      '[data-testid="participant-file-input"]',

      wavPath,

    );

    await guestPage.getByTestId("participant-upload-btn").click();

    await expect(guestPage.getByTestId("participant-upload-status")).toContainText(

      "上传完成",

      { timeout: 120_000 },

    );



    const orgCtx = await browser.newContext();

    await orgCtx.addInitScript(

      ({ base, tok }: { base: string; tok: string }) => {

        sessionStorage.setItem("mc_api_base", base);

        sessionStorage.setItem("mc_org_token", tok);

      },

      { base: apiBase.replace(/\/$/, ""), tok: orgTok },

    );

    const orgPage = await orgCtx.newPage();

    await orgPage.goto(`${webBase}/meetings/${meeting.id}`);

    await orgPage.getByTestId("organizer-refresh-files").click();

    await expect(

      orgPage.locator("table.rows td").filter({ hasText: "material" }).first(),

    ).toBeVisible({ timeout: 30_000 });



    await orgPage.getByTestId("organizer-enqueue-transcribe").click();



    await expect

      .poll(

        async () => {

          const r = await request.get(

            `${apiBase}/api/meetings/${meeting.id}/transcripts/latest`,

            {

              headers: { Authorization: `Bearer ${orgTok}` },

            },

          );

          if (!r.ok()) return "";

          const j = (await r.json()) as {

            transcript?: { fullText?: string } | null;

          };

          return j.transcript?.fullText ?? "";

        },

        { timeout: 120_000, intervals: [500, 1000, 2000] },

      )

      .toContain("(stub)");



    await orgPage.getByTestId("organizer-generate-minutes").click();

    await expect(orgPage.getByText(/纪要已生成/)).toBeVisible({

      timeout: 120_000,

    });



    await orgPage.getByTestId("organizer-send-email").click();

    await expect(orgPage.getByText(/邮件任务已入队/)).toBeVisible({

      timeout: 30_000,

    });



    await expect

      .poll(

        async () => mailpitMessageTotal(request, mailpitUrl),

        { timeout: 120_000, intervals: [500, 1000, 2000] },

      )

      .toBeGreaterThan(0);



    await guestCtx.close();

    await orgCtx.close();

  });

});


