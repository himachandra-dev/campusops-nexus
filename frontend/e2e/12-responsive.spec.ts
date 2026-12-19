import { expect, hasNoHorizontalOverflow, navButton, openSignIn, openTab, signIn, test } from "./helpers";

const VIEWPORTS = [
  { width: 1920, height: 1080 },
  { width: 1366, height: 768 },
  { width: 768, height: 1024 },
  { width: 390, height: 844 },
];

test.describe("Responsive smoke tests", () => {
  for (const viewport of VIEWPORTS) {
    test(`landing, sign-in and console fit at ${viewport.width}x${viewport.height}`, async ({ page }) => {
      await page.setViewportSize(viewport);

      // Landing page
      await openSignIn(page);
      expect(await hasNoHorizontalOverflow(page), "sign-in screen overflows").toBe(true);

      await page.getByLabel("USERNAME").fill("facilities");
      await page.getByLabel("PASSWORD").fill("facilities123");
      await page.getByRole("button", { name: "VERIFY & SIGN IN" }).click();
      await expect(page.getByRole("heading", { name: "Operations Dashboard" })).toBeVisible();
      expect(await hasNoHorizontalOverflow(page), "dashboard overflows").toBe(true);

      // Each workspace keeps the navigation usable and does not overflow.
      for (const tab of ["Incidents", "Approvals", "Analytics"]) {
        await openTab(page, tab);
        expect(await hasNoHorizontalOverflow(page), `${tab} overflows`).toBe(true);
        await expect(navButton(page, tab)).toBeVisible();
      }

      // The incident drawer is usable at this size.
      await openTab(page, "Incidents");
      const row = page.locator("tbody tr").first();
      await row.getByRole("button", { name: "Details ↗" }).click();
      const drawer = page.getByRole("dialog", { name: /Incident \d+ details/ });
      await expect(drawer).toBeVisible();
      expect(await hasNoHorizontalOverflow(page), "incident drawer overflows").toBe(true);
      await drawer.getByRole("button", { name: "Close details" }).click();
    });
  }
});
