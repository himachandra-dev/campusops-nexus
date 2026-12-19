import { expect, test as base } from "@playwright/test";
import type { APIRequestContext, Page } from "@playwright/test";

/** Demo accounts that the backend seeds into the throwaway E2E database only. */
export const ACCOUNTS = {
  student: { username: "student", password: "student123", name: "Ananya Student" },
  tech: { username: "tech", password: "tech123", name: "Ravi Kumar" },
  manager: { username: "manager", password: "manager123", name: "Meera Manager" },
  facilities: { username: "facilities", password: "facilities123", name: "Karthik Facilities" },
  procurement: { username: "procurement", password: "procurement123", name: "Divya Procurement" },
  admin: { username: "admin", password: "admin123", name: "System Admin" },
} as const;

export type Role = keyof typeof ACCOUNTS;

export const API_ORIGIN = "http://127.0.0.1:8011";

/** Test that skips the one-time cinematic intro (it is stored in sessionStorage). */
export const test = base.extend({
  page: async ({ page }, use) => {
    await page.addInitScript(() => {
      try {
        sessionStorage.setItem("horizon-intro-seen", "1");
      } catch {
        /* storage disabled */
      }
    });
    await use(page);
  },
});

export { expect };

export async function openSignIn(page: Page): Promise<void> {
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Sign in", exact: true }).first()).toBeVisible();
  await page.getByRole("button", { name: "Sign in", exact: true }).first().click();
  await expect(page.getByRole("heading", { name: "Welcome back." })).toBeVisible();
}

export async function signIn(page: Page, role: Role): Promise<void> {
  await openSignIn(page);
  await page.getByLabel("USERNAME").fill(ACCOUNTS[role].username);
  await page.getByLabel("PASSWORD").fill(ACCOUNTS[role].password);
  await page.getByRole("button", { name: "VERIFY & SIGN IN" }).click();
  await expect(page.getByRole("heading", { name: "Operations Dashboard" })).toBeVisible();
  await expect(page.locator(".metric-grid")).toBeVisible();
}

export async function signOut(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Sign out" }).first().click();
  await expect(page.getByRole("button", { name: "Sign in", exact: true }).first()).toBeVisible();
}

export function navButton(page: Page, name: string) {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return page.getByRole("navigation", { name: "Main navigation" }).getByRole("button", { name: new RegExp(`^${escaped}`) });
}

export async function openTab(page: Page, name: string): Promise<void> {
  await navButton(page, name).click();
  await expect(page.locator(".topbar h1")).toHaveText(
    {
      Overview: "Operations Dashboard",
      "3D Campus": "Campus Digital Twin",
      Incidents: "Incident Management",
      Intake: "AI Issue Intake",
      Staff: "Staff & Technicians",
      Bookings: "Room Booking",
      Inventory: "Inventory & Facilities",
      Approvals: "Approvals",
      Notifications: "Notifications & Activity",
      Analytics: "Analytics",
      Administration: "Administration & Settings",
    }[name] || name,
  );
}

/** Sign in through the API and return the bearer token (used only to arrange test data). */
export async function apiToken(request: APIRequestContext, role: Role): Promise<string> {
  const res = await request.post(`${API_ORIGIN}/api/auth/login`, {
    data: { username: ACCOUNTS[role].username, password: ACCOUNTS[role].password },
  });
  expect(res.status(), `API login for ${role}`).toBe(200);
  return (await res.json()).access_token as string;
}

export async function apiCall(
  request: APIRequestContext,
  role: Role,
  method: "GET" | "POST" | "PATCH" | "PUT",
  path: string,
  data?: unknown,
) {
  const token = await apiToken(request, role);
  return request.fetch(`${API_ORIGIN}/api${path}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    data: data === undefined ? undefined : data,
  });
}

/** True when the page has no horizontal scrollbar. */
export async function hasNoHorizontalOverflow(page: Page): Promise<boolean> {
  return page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
}

/** Local `datetime-local` value for the next given weekday (0 = Monday). */
export function nextWeekdayInput(weekday: number, hour: number, minute = 0): string {
  const d = new Date();
  const daysAhead = ((weekday - ((d.getDay() + 6) % 7)) + 7) % 7 || 7;
  d.setDate(d.getDate() + daysAhead);
  d.setHours(hour, minute, 0, 0);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
