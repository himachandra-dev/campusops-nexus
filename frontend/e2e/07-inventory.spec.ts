import { expect, openTab, signIn, test } from "./helpers";

test.describe("8. Inventory workflow", () => {
  test("stock levels, shortages and room state come from the database", async ({ page }) => {
    await signIn(page, "facilities");
    await openTab(page, "Inventory");

    await expect(page.getByText("Parts inventory")).toBeVisible();
    await expect(page.locator(".stock-row")).toHaveCount(5);

    const ap = page.locator(".stock-row").filter({ hasText: "Wi-Fi access point" });
    await expect(ap.locator(".stock-count")).toContainText("0");
    await expect(ap.locator(".stock-count")).toHaveClass(/low/);

    const roomA101 = page.locator(".room-card").filter({ hasText: "A-101" });
    await expect(roomA101).toContainText("Out of service");

    // Taking a room out of service reports the affected timetable.
    const roomC301 = page.locator(".room-card").filter({ hasText: "C-301" });
    await roomC301.getByRole("button", { name: "Take out of service" }).click();
    const impact = page.locator(".conflict-box");
    await expect(impact).toContainText("Impact for room C-301");
    await expect(impact).toContainText("HS101");
    await roomC301.getByRole("button", { name: "Return to service" }).click();
    await expect(roomC301).toContainText("Available");
  });

  test("a part shortage blocks the incident and asks for approval", async ({ page }) => {
    await signIn(page, "facilities");
    await openTab(page, "Incidents");

    const row = page.getByRole("row").filter({ hasText: "Library Wi-Fi outage" });
    await expect(row).toContainText("Blocked");
    await expect(row).toContainText(/out of stock/i);

    await row.getByRole("button", { name: "Details ↗" }).click();
    const drawer = page.getByRole("dialog", { name: /Incident \d+ details/ });
    await expect(drawer).toContainText("Pending approvals");
    await drawer.getByRole("button", { name: "Close details" }).click();
  });
});
