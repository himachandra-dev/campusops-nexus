import { apiCall, expect, openTab, signIn, test } from "./helpers";

test.describe("9. Approval workflow", () => {
  test("a costly repair needs a second approver and is executed after approval", async ({ page, request }) => {
    const reason = `E2E repair approval ${Date.now()}`;
    const created = await apiCall(request, "facilities", "POST", "/incidents/1/repair-quote", { cost: 12_000, reason });
    expect(created.status()).toBe(200);
    const approval = await created.json();
    expect(approval.approved).toBe(false);
    const approvalId = approval.approval.id as number;

    await signIn(page, "manager");
    await openTab(page, "Approvals");
    const card = page.locator(".approval-card").filter({ hasText: reason });
    await expect(card).toContainText(`REPAIR APPROVAL · #${approvalId}`);
    await expect(card).toContainText("Pending");

    await card.getByRole("button", { name: "Approve request" }).click();
    await expect(page.locator(".alert.success")).toContainText(`Approval #${approvalId} approved and executed.`);
    await expect(card).toContainText("Approved");
  });

  test("separation of duties disables the buttons for the requester", async ({ page }) => {
    await signIn(page, "facilities");
    await openTab(page, "Approvals");

    const purchase = page.locator(".approval-card").filter({ hasText: /PURCHASE APPROVAL/ }).first();
    await expect(purchase).toBeVisible();
    await expect(purchase.getByRole("button", { name: "Approve request" })).toBeDisabled();
    await expect(purchase).toContainText(/Awaiting another approver/);
  });
});
