import { test, expect } from "@playwright/test";

test.describe("Meeting API smoke", () => {
  test("POST /api/meetings then GET list", async ({ request }) => {
    const cre = await request.post("/api/meetings", {
      data: { title: "Playwright smoke", agendaNotes: "pw" },
    });
    expect(cre.status()).toBe(201);
    const body = (await cre.json()) as { id: string; status: string };
    expect(body.status).toBe("DRAFT");

    const list = await request.get("/api/meetings");
    expect(list.ok()).toBeTruthy();
    const arr = (await list.json()) as { id: string }[];
    expect(arr.some((m) => m.id === body.id)).toBeTruthy();
  });

  test("organizer GET /api/meetings/:id/files", async ({ request }) => {
    const token = process.env.ORGANIZER_API_TOKEN;
    test.skip(!token, "Set ORGANIZER_API_TOKEN for organizer routes");

    const cre = await request.post("/api/meetings", {
      data: { title: "Playwright org" },
    });
    expect(cre.ok()).toBeTruthy();
    const meetingId = ((await cre.json()) as { id: string }).id;

    const files = await request.get(`/api/meetings/${meetingId}/files`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(files.ok()).toBeTruthy();
    const fj = (await files.json()) as { files: unknown[] };
    expect(Array.isArray(fj.files)).toBeTruthy();
  });
});
