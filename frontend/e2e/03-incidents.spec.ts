import { expect, openTab, signIn, test } from "./helpers";

test.describe("3. Incident creation and detail drawer", () => {
  test("a new report is created through intake and opens in the detail drawer", async ({ page }) => {
    await signIn(page, "facilities");
    await openTab(page, "Incidents");

    await page.getByRole("button", { name: "Report issue" }).click();
    await expect(page.getByRole("heading", { name: "AI issue intake" })).toBeVisible();

    const text = "Water leak from pipe in washroom at Block B Room 201, urgent";
    await page.getByLabel("Issue description").fill(text);
    await page.getByRole("button", { name: /Analyse & create/ }).click();

    const notice = page.locator(".alert.success");
    await expect(notice).toContainText(/Incident #\d+ created/);

    const row = page.getByRole("row").filter({ hasText: "Water leak from pipe" }).first();
    await expect(row).toBeVisible();
    await expect(row).toContainText("B-201");
    await expect(row).toContainText("High");

    await row.getByRole("button", { name: "Details ↗" }).click();
    const drawer = page.getByRole("dialog", { name: /Incident \d+ details/ });
    await expect(drawer).toBeVisible();
    await expect(drawer).toContainText("B-201");
    await expect(drawer).toContainText("Plumbing");
    await expect(drawer.locator(".detail-grid")).toContainText("SLA due");
    // The facilities role can move the incident through its valid states.
    await expect(drawer.getByText("Update state")).toBeVisible();
    await drawer.getByRole("button", { name: "Close details" }).click();
    await expect(drawer).toBeHidden();
  });

  test("the backend rejects a report when the location is missing", async ({ page }) => {
    await signIn(page, "facilities");
    await openTab(page, "Incidents");
    await page.getByRole("button", { name: "Report issue" }).click();
    await page.getByLabel("Issue description").fill("The projector is broken");
    await page.getByRole("button", { name: /Analyse & create/ }).click();
    await expect(page.getByRole("alert").first()).toContainText(/location/i);
    await expect(page.getByText("Missing:")).toBeVisible();
  });
});
