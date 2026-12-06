import { expect, test } from "@playwright/test";

import { signUp, verifyEmail } from "./support/account";
import { newEmailAddress } from "./support/mailbox";

test("maker finishes a project with what it used, then reopens it", async ({
  page,
}) => {
  const email = newEmailAddress();
  await signUp(page, email);
  await verifyEmail(page, email);

  // A yarn counted in skeins: 3 on hand, bought for 900 (300 a skein).
  await page.goto("/inventory/items/new");
  await page.getByRole("link", { name: "Yarn" }).click();
  await page.getByLabel("Name").fill("Cotton DK");
  await page.getByLabel("Counted in").selectOption({ label: "Skeins" });
  await page.getByRole("button", { name: "Add item" }).click();
  await expect(page).toHaveURL(/\/inventory\/items\/[0-9a-f-]{36}$/);
  const item = page.url();
  await page.getByRole("button", { name: "Restock" }).click();
  const restock = page.getByRole("dialog");
  await restock.getByLabel(/Quantity/).fill("3");
  await restock.getByLabel(/Total price paid/).fill("900");
  await restock.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("On hand: 3 skeins").first()).toBeVisible();

  // A hat taking 2 skeins of it, in progress.
  await page.goto("/projects/new");
  await page.getByLabel("Name").fill("Hat");
  await page.getByRole("button", { name: "Start project" }).click();
  await expect(page).toHaveURL(/\/projects\/[0-9a-f-]{36}$/);
  const materials = page.getByRole("region", { name: "Materials" });
  await materials.getByRole("button", { name: "Add a material" }).click();
  const add = page.getByRole("dialog");
  await add.getByLabel("Supply").selectOption({ label: "Cotton DK" });
  await add.getByLabel(/Quantity/).fill("2");
  await add.getByRole("button", { name: "Save" }).click();
  await expect(materials).toContainText("Cotton DK · 2 skeins planned");
  await page.getByLabel("Column").selectOption({ label: "In progress" });
  await page.getByRole("button", { name: "Move", exact: true }).click();
  await expect(materials).toContainText("Available: 1 skein");

  // Done asks how much was used, starting from what's reserved.
  await page.getByLabel("Column").selectOption({ label: "Done" });
  await page.getByRole("button", { name: "Move", exact: true }).click();
  const finish = page.getByRole("dialog", { name: "Finish Hat" });
  await expect(finish.getByLabel("Cotton DK")).toHaveValue("2");
  await finish.getByLabel("Cotton DK").fill("1.5");
  await finish.getByRole("button", { name: "Mark as done" }).click();
  await expect(finish).toBeHidden();

  // It shows what it used and cost; the half skein left is free again.
  const used = page.getByRole("region", { name: "Materials used" });
  await expect(used).toContainText("1.5 skeins");
  await expect(used).toContainText(/Actual material cost\s*RSD\s*450\.00/);
  await expect(materials.getByRole("button", { name: "Change" })).toHaveCount(
    0,
  );
  await page.goto(item);
  await expect(
    page.getByText("On hand: 1.5 skeins · Reserved: 0 skeins").first(),
  ).toBeVisible();
  await expect(page.getByRole("link", { name: "Used for Hat" })).toBeVisible();

  // Reopening warns first, then puts it back as it was.
  await page.getByRole("link", { name: "Used for Hat" }).click();
  await page.getByLabel("Column").selectOption({ label: "In progress" });
  await page.getByRole("button", { name: "Move", exact: true }).click();
  const reopen = page.getByRole("dialog", { name: "Reopen Hat?" });
  await expect(reopen).toContainText("RSD");
  await reopen.getByRole("button", { name: "Reopen" }).click();
  await expect(reopen).toBeHidden();
  await expect(materials).toContainText("Available: 1 skein");
  await expect(
    page.getByRole("region", { name: "Materials used" }),
  ).toHaveCount(0);
});
