import { ACCOUNTS, apiCall, expect, openSignIn, openTab, signIn, signOut, test } from "./helpers";

test.describe("10. Notifications and analytics", () => {
  test("notification outbox never claims delivery without a provider", async ({ page, request }) => {
    await apiCall(request, "facilities", "POST", "/incidents", { text: "Projector sparks and power failure in Block A Room 101 before tomorrow's exam" });
    await signIn(page, "facilities");
    await openTab(page, "Notifications");

    await expect(page.getByRole("heading", { name: "Notification outbox" })).toBeVisible();
    await expect(page.locator(".event-row").first()).toBeVisible();
    await expect(page.locator(".event-row .badge").first()).toHaveText(/Queued \(not sent\)/);
    await expect(page.locator(".integration-chips")).toContainText("outbox only");

    // The audit log is available to roles with analytics access.
    await expect(page.getByRole("heading", { name: "Audit event log" })).toBeVisible();
    await expect(page.getByText("incident.created").first()).toBeVisible();
  });

  test("analytics report live SLA, stock and workload numbers", async ({ page }) => {
    await signIn(page, "facilities");
    await openTab(page, "Analytics");

    await expect(page.getByRole("heading", { name: "Operations analytics" })).toBeVisible();
    await expect(page.getByText("Open requests")).toBeVisible();
    await expect(page.locator("span.metric-label").filter({ hasText: "SLA compliance" })).toBeVisible();
    await expect(page.locator("span.metric-label").filter({ hasText: "Staff utilisation" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Recurring incidents" })).toBeVisible();
    await expect(page.locator(".donut")).toHaveCount(3);

    // A student only sees their own scoped analytics.
    await signOut(page);
    await openSignIn(page);
    await page.getByLabel("USERNAME").fill(ACCOUNTS.student.username);
    await page.getByLabel("PASSWORD").fill(ACCOUNTS.student.password);
    await page.getByRole("button", { name: "VERIFY & SIGN IN" }).click();
    await expect(page.getByRole("heading", { name: "Operations Dashboard" })).toBeVisible({ timeout: 60_000 });
    await openTab(page, "Analytics");
    await expect(page.getByText(/Campus-wide analytics are available to managers/)).toBeVisible();
  });
});
