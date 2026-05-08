import { test, expect } from "@playwright/test";

test.describe("Organizer Web shell", () => {
  test("renders scaffold heading", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByTestId("organizer-root")).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "组织者控制台" }),
    ).toBeVisible();
  });
});
