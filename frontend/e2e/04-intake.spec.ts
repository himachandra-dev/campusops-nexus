import { expect, openTab, signIn, test } from "./helpers";

test.describe("5. AI intake workflow", () => {
  test("chat intake asks for a missing location, then creates the incident", async ({ page }) => {
    await signIn(page, "facilities");
    await openTab(page, "Intake");

    await page.getByRole("button", { name: "Chat assistant" }).click();
    await page.getByRole("button", { name: "Start chat intake" }).click();
    await expect(page.locator(".chat-log .chat-msg.assistant").first()).toBeVisible();

    await page.getByLabel("Chat message").fill("The projector is not working");
    await page.getByRole("button", { name: "Send" }).click();
    await expect(page.locator(".chat-log")).toContainText(/location/i);

    await page.getByLabel("Chat message").fill("It is in A-103");
    await page.getByRole("button", { name: "Send" }).click();
    await expect(page.locator(".alert.success")).toContainText(/Chat logged incident #\d+/);
    await expect(page.locator(".chat-log")).toContainText("Projector");
  });

  test("simulated email passes through the same intake rules", async ({ page }) => {
    await signIn(page, "facilities");
    await openTab(page, "Intake");

    await page.getByRole("button", { name: "Simulated email" }).click();
    await page.getByLabel("SENDER EMAIL").fill("e2e.desk@campus.local");
    await page.getByLabel("SUBJECT").fill("Power failure in A-102");
    await page.getByLabel("BODY").fill("Sparks from the socket and power failure in A-102.");
    await page.getByRole("button", { name: /Send to inbox/ }).click();

    await expect(page.getByText("Inbox result")).toBeVisible();
    await expect(page.locator(".extraction")).toContainText(/Created incident #\d+/);
    await expect(page.locator(".alert.success")).toContainText(/Email processed/);
  });

  test("form intake shows the extracted fields before saving", async ({ page }) => {
    await signIn(page, "facilities");
    await openTab(page, "Intake");
    await page.getByLabel("Issue description").fill("Projector sparks and power failure in Block A Room 101 before tomorrow's exam");
    await page.getByRole("button", { name: /Analyse & create/ }).click();
    await expect(page.locator(".extraction")).toContainText("Electrical");
    await expect(page.locator(".extraction")).toContainText("A-101");
    await expect(page.locator(".extraction")).toContainText("Critical");
  });
});
