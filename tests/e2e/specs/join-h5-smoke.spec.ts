import { test, expect } from "@playwright/test";

test.describe("Join H5 shell", () => {
  test("renders mobile scaffold", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByTestId("join-h5-root")).toBeVisible();
    await expect(page.getByRole("heading", { name: "扫码参会" })).toBeVisible();
  });
});
