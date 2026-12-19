import { expect, nextWeekdayInput, openTab, signIn, test } from "./helpers";

test.describe("7. Room booking and conflict handling", () => {
  test("books a free slot, then reports a double booking and class clash", async ({ page }) => {
    await signIn(page, "student");
    await openTab(page, "Bookings");

    const start = nextWeekdayInput(5, 9, 0); // Saturday, no seeded classes
    const end = nextWeekdayInput(5, 10, 0);
    const title = `E2E review ${Date.now()}`;

    await page.getByLabel("Room").selectOption("C-302");
    await page.getByLabel("Purpose").fill(title);
    await page.getByLabel("Start").fill(start);
    await page.getByLabel("End").fill(end);
    await page.getByRole("button", { name: /Check & book/ }).click();
    await expect(page.locator(".alert.success")).toContainText(/Booking confirmed for C-302/);
    await expect(page.getByRole("row").filter({ hasText: title })).toBeVisible();

    // The same slot in the same room is rejected, and alternatives are offered.
    await page.getByLabel("Purpose").fill(`${title} duplicate`);
    await page.getByRole("button", { name: /Check & book/ }).click();
    const conflict = page.locator(".conflict-box");
    await expect(conflict).toContainText(/already booked for this slot/);
    await expect(conflict).toContainText("Conflicting booking");
    await expect(conflict).toContainText("Free alternative rooms for this slot");

    // A clash with a scheduled class cannot be overridden.
    const classStart = nextWeekdayInput(1, 10, 30); // Tuesday 10:30, CS102 runs 10:00-11:00
    const classEnd = nextWeekdayInput(1, 11, 30);
    await page.getByLabel("Room").selectOption("A-102");
    await page.getByLabel("Purpose").fill(`${title} class clash`);
    await page.getByLabel("Start").fill(classStart);
    await page.getByLabel("End").fill(classEnd);
    await page.getByRole("button", { name: /Check & book/ }).click();
    await expect(conflict).toContainText(/scheduled class or exam in this slot/);
    await expect(conflict).toContainText("CS102");
    await expect(conflict).toContainText("Overrides are not allowed");
  });

  test("an out-of-service room can request an override instead of an instant booking", async ({ page }) => {
    await signIn(page, "facilities");
    await openTab(page, "Bookings");

    await page.getByLabel("Room").selectOption("A-101");
    await page.getByLabel("Purpose").fill(`E2E override ${Date.now()}`);
    await page.getByLabel("Start").fill(nextWeekdayInput(5, 15, 0));
    await page.getByLabel("End").fill(nextWeekdayInput(5, 16, 0));
    await page.getByRole("button", { name: /Check & book/ }).click();

    const conflict = page.locator(".conflict-box");
    await expect(conflict).toContainText(/currently out of service/);
    await conflict.getByRole("button", { name: "Request override approval" }).click();
    await expect(page.locator(".alert.warning-box")).toContainText(/Override approval #\d+ is pending/);
  });
});
