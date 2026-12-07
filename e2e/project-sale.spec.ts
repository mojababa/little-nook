import { expect, test } from "@playwright/test";

import { signUp, verifyEmail } from "./support/account";
import { newEmailAddress } from "./support/mailbox";

test("maker sells an offer's finished piece, then takes the sale back", async ({
  page,
}) => {
  const email = newEmailAddress();
  await signUp(page, email);
  await verifyEmail(page, email);

  // An offer listed at 3500, with one finished piece.
  await page.goto("/offers/new");
  await page.getByLabel("Name").fill("Sleepy bunny");
  await page.getByLabel(/Listed price/).fill("3500");
  await page.getByRole("button", { name: "Add offer" }).click();
  await expect(page).toHaveURL(/\/offers\/[0-9a-f-]{36}$/);
  const offer = page.url();
  await page.getByRole("link", { name: "Start a project" }).click();
  await page.getByRole("button", { name: "Start project" }).click();
  await expect(page).toHaveURL(/\/projects\/[0-9a-f-]{36}(#.*)?$/);
  const project = page.url();
  await page.getByLabel("Column").selectOption({ label: "In progress" });
  await page.getByRole("button", { name: "Move", exact: true }).click();
  await expect(page.getByLabel("Column")).toHaveValue("in_progress");
  await page.getByLabel("Column").selectOption({ label: "Done" });
  await page.getByRole("button", { name: "Move", exact: true }).click();
  const finish = page.getByRole("dialog", { name: "Finish Sleepy bunny" });
  await finish.getByRole("button", { name: "Mark as done" }).click();
  await expect(finish).toBeHidden();

  // Selling from the offer asks the price, starting from the listed one.
  await page.goto(offer);
  await expect(page.getByText("1 ready to sell")).toBeVisible();
  await page.getByRole("button", { name: "Sell a piece" }).click();
  const sell = page.getByRole("dialog", { name: "Sell Sleepy bunny" });
  await expect(sell.getByLabel(/Price/)).toHaveValue("3500.00");
  await sell.getByLabel(/Price/).fill("3200");
  await sell.getByLabel("Buyer").fill("Ana");
  await sell.getByRole("button", { name: "Mark as sold" }).click();
  await expect(sell).toBeHidden();
  await expect(page.getByText("Made to order").first()).toBeVisible();

  // It's income now, linked to the project.
  await page.goto("/finances/transactions");
  const sale = page.getByRole("listitem").filter({ hasText: "Bought by Ana" });
  await expect(sale).toContainText("Sale");
  await expect(sale).toContainText(/\+RSD\s*3,200\.00/);
  await expect(sale.getByRole("link", { name: "Sleepy bunny" })).toBeVisible();

  // Moving it back to Done warns first, then deletes the sale.
  await page.goto(project);
  await expect(page.getByText(/Bought by\s*Ana/)).toBeVisible();
  await page.getByLabel("Column").selectOption({ label: "Done" });
  await page.getByRole("button", { name: "Move", exact: true }).click();
  const unsell = page.getByRole("dialog", {
    name: "Move Sleepy bunny back to Done?",
  });
  await expect(unsell).toContainText("RSD");
  await unsell.getByRole("button", { name: "Move back" }).click();
  await expect(unsell).toBeHidden();
  await expect(page.getByLabel("Column")).toHaveValue("done");
  await page.goto(offer);
  await expect(page.getByText("1 ready to sell")).toBeVisible();
  await page.goto("/finances/transactions");
  await expect(sale).toHaveCount(0);
});
