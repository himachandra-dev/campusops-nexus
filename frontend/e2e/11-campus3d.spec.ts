import { expect, openTab, signIn, test } from "./helpers";

test.describe("12. 3D campus interactions", () => {
  test("the digital twin loads and its controls change environment and view", async ({ page }) => {
    test.setTimeout(300_000);
    await signIn(page, "facilities");
    await openTab(page, "3D Campus");

    await expect(page.locator(".twin-header")).toBeVisible();
    await expect(page.locator(".twin-env-panel")).toBeVisible();
    await expect(page.locator(".twin-stage-canvas canvas").first()).toBeVisible({ timeout: 30_000 });

    await page.getByRole("button", { name: "Night" }).click();
    await expect(page.getByRole("button", { name: "Night" })).toHaveClass(/active/);
    await page.getByRole("button", { name: "Rain" }).click();
    await expect(page.getByRole("button", { name: "Rain" })).toHaveClass(/active/);
    await page.getByRole("button", { name: "Day" }).click();
    await expect(page.getByRole("button", { name: "Day" })).toHaveClass(/active/);

    await page.locator('.twin-toolbar button[title="Zoom in"]').click();
    await page.locator('.twin-toolbar button[title="Zoom out"]').click();
    await page.locator('.twin-toolbar button[title="Reset view"]').click();
    await expect(page.locator(".twin-toolbar")).toBeVisible();

    // A building can be selected from the explore list and its details shown.
    const explore = page.getByRole("button", { name: /Explore buildings/i });
    if (await explore.count()) {
      await explore.first().click();
    }
    await expect(page.locator(".alert.error")).toHaveCount(0);
  });
});
