import { ACCOUNTS, apiCall, expect, navButton, openSignIn, openTab, signIn, signOut, test } from "./helpers";

test.describe("1. Landing page and sign-in", () => {
  test("landing page shows live campus facts from the public API", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1 })).toContainText("A campus that thinks");
    await expect(page.getByText(/rooms in \d+ buildings/)).toBeVisible();
    await expect(page.getByText(/maintenance staff/)).toBeVisible();
    await expect(page.getByRole("link", { name: "How it works" }).first()).toBeVisible();
    // Two seeded disruption scenarios are described from the project brief.
    await expect(page.getByText("Exam room outage")).toBeVisible();
    await expect(page.getByText("Part shortage / Wi-Fi cluster")).toBeVisible();
  });

  test("sign-in rejects a wrong password, then opens the dashboard", async ({ page }) => {
    await openSignIn(page);
    await page.getByLabel("USERNAME").fill(ACCOUNTS.facilities.username);
    await page.getByLabel("PASSWORD").fill("wrong-password");
    await page.getByRole("button", { name: "VERIFY & SIGN IN" }).click();
    await expect(page.getByRole("alert")).toContainText("Incorrect username or password.");

    await page.getByLabel("PASSWORD").fill(ACCOUNTS.facilities.password);
    await page.getByRole("button", { name: "VERIFY & SIGN IN" }).click();
    await expect(page.getByRole("heading", { name: "Operations Dashboard" })).toBeVisible();
    await expect(page.getByText(ACCOUNTS.facilities.name)).toBeVisible();

    await signOut(page);
  });

  test("role navigation is limited by the signed-in role", async ({ page }) => {
    await signIn(page, "student");
    await expect(navButton(page, "Overview")).toHaveAttribute("aria-current", "page");
    await expect(navButton(page, "Approvals")).toBeVisible();
    await expect(navButton(page, "Administration")).toBeVisible();

    await openTab(page, "Approvals");
    await expect(page.getByText(/Approvals are visible to managers/)).toBeVisible();

    await openTab(page, "Analytics");
    await expect(page.getByText(/Campus-wide analytics are available to managers/)).toBeVisible();

    await openTab(page, "Administration");
    await expect(page.getByText(/Only System Administrators can list accounts/)).toBeVisible();
    await expect(page.getByText(/Your role cannot trigger the SLA job/)).toBeVisible();
  });

  test("API permissions match the role matrix", async ({ request }) => {
    expect((await apiCall(request, "student", "GET", "/admin/users")).status()).toBe(403);
    expect((await apiCall(request, "student", "GET", "/analytics")).status()).toBe(403);
    expect((await apiCall(request, "tech", "POST", "/bookings", {
      room_code: "C-302", title: "nope", start_at: "2030-01-01T09:00", end_at: "2030-01-01T10:00",
    })).status()).toBe(403);
    expect((await apiCall(request, "procurement", "POST", "/incidents", { text: "wi-fi down in library" })).status()).toBe(403);
    expect((await apiCall(request, "facilities", "PUT", "/staff/1/availability", { available: true })).status()).toBe(200);
    const users = await apiCall(request, "admin", "GET", "/admin/users");
    expect(users.status()).toBe(200);
    expect((await users.json()).length).toBe(6);
  });
});
