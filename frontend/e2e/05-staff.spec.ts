import { expect, openTab, signIn, test } from "./helpers";

test.describe("6. Staff workspace", () => {
  test("roster, workload and availability changes are reflected", async ({ page }) => {
    await signIn(page, "facilities");
    await openTab(page, "Staff");

    const rows = page.locator(".staff-row");
    await expect(rows).toHaveCount(5);
    await expect(rows.first()).toContainText("Ravi Kumar");
    await expect(rows.first()).toContainText(/Available|Unavailable/);

    const first = rows.first();
    await first.getByRole("button", { name: "Mark unavailable" }).click();
    await expect(page.locator(".alert.success")).toContainText(/marked unavailable/);
    await expect(first.getByRole("button", { name: "Mark available" })).toBeVisible();

    await first.getByRole("button", { name: "Mark available" }).click();
    await expect(page.locator(".alert.success")).toContainText(/available again/);
    await expect(first.getByRole("button", { name: "Mark unavailable" })).toBeVisible();
  });
});
