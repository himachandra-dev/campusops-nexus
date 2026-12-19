import { API_ORIGIN, apiCall, expect, openTab, signIn, test } from "./helpers";

test.describe("11. Administration permissions", () => {
  test("an administrator lists accounts and changes a role", async ({ page, request }) => {
    const username = `e2e-user-${Date.now().toString(36)}`;
    const signup = await request.post(`${API_ORIGIN}/api/auth/signup`, {
      data: { username, password: "e2e-password-123", name: "E2E Test User" },
    });
    expect(signup.status()).toBe(201);

    await signIn(page, "admin");
    await openTab(page, "Administration");

    await page.getByRole("button", { name: "Refresh", exact: true }).click();
    const row = page.locator(".user-row").filter({ hasText: `@${username}` });
    await expect(row).toBeVisible();
    await expect(row.getByLabel(`Role for ${username}`)).toHaveValue("Student / Faculty");

    await row.getByLabel(`Role for ${username}`).selectOption("Technician");
    await expect(page.locator(".alert.success")).toContainText(`Role for ${username} updated to Technician.`);

    const users = await apiCall(request, "admin", "GET", "/admin/users");
    const updated = (await users.json()).find((u: { username: string }) => u.username === username);
    expect(updated.role).toBe("Technician");

    // The administrator cannot remove their own System Administrator role.
    const self = page.locator(".user-row").filter({ hasText: "@admin" });
    await expect(self.getByLabel("Role for admin")).toBeDisabled();
  });

  test("the SLA escalation job runs from the admin workspace", async ({ page }) => {
    await signIn(page, "admin");
    await openTab(page, "Administration");
    await page.getByRole("button", { name: /Run SLA escalation check/ }).click();
    await expect(page.locator(".alert.success")).toContainText(/SLA escalation check completed/);
    await expect(page.getByText("Role authority matrix")).toBeVisible();
  });
});
