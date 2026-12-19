import { expect, openTab, signIn, test } from "./helpers";

test.describe("2. Operations dashboard", () => {
  test("shows live metrics, priorities and campus pulse, and opens an incident", async ({ page }) => {
    await signIn(page, "facilities");

    await expect(page.getByText("Open requests").first()).toBeVisible();
    await expect(page.getByText("Resolution rate").first()).toBeVisible();
    await expect(page.getByText("SLA overdue").first()).toBeVisible();
    await expect(page.getByText("Low-stock items")).toBeVisible();
    await expect(page.getByText("Campus pulse")).toBeVisible();
    await expect(page.getByText("Operational readiness")).toBeVisible();
    await expect(page.getByText("Incident flow")).toBeVisible();

    const priorityRows = page.locator(".priority-row");
    await expect(priorityRows.first()).toBeVisible();
    const firstTitle = await priorityRows.first().locator("b").innerText();

    await priorityRows.first().click();
    const drawer = page.getByRole("dialog", { name: /Incident \d+ details/ });
    await expect(drawer).toBeVisible();
    await expect(drawer.getByRole("heading", { name: firstTitle })).toBeVisible();
    await expect(drawer.getByText("Incident summary")).toBeVisible();
    await drawer.getByRole("button", { name: "Close details" }).click();
    await expect(drawer).toBeHidden();
  });

  test("command shortcuts open the matching workspace", async ({ page }) => {
    await signIn(page, "facilities");
    await page.getByRole("button", { name: /Room booking/ }).click();
    await expect(page.getByRole("heading", { name: "Room scheduling" })).toBeVisible();

    await openTab(page, "Overview");
    await page.getByRole("button", { name: /Staff & technicians/ }).click();
    await expect(page.getByRole("heading", { name: "Staff & technician capacity" })).toBeVisible();

    await page.getByRole("button", { name: "Refresh data" }).click();
    await expect(page.getByRole("heading", { name: "Staff & technician capacity" })).toBeVisible();
  });
});
