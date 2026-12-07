import { expect, test } from "@playwright/test";

import { signUp, verifyEmail } from "./support/account";
import { newEmailAddress } from "./support/mailbox";

test("maker sees this month's profit, another period's, and the transactions behind it", async ({
  page,
}) => {
  const email = newEmailAddress();
  await signUp(page, email);
  await verifyEmail(page, email);

  // Today's expense and income.
  await page.goto("/finances");
  await page.getByRole("button", { name: "Add expense" }).click();
  await page.getByLabel("Amount (RSD)").fill("1000");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("dialog")).toBeHidden();
  await page.getByRole("button", { name: "Add income" }).click();
  await page.getByLabel("Amount (RSD)").fill("2500");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("dialog")).toBeHidden();

  // This month, to start with.
  await expect(page.getByLabel("Period")).toHaveValue("month");
  const totals = page.getByRole("definition").first();
  await expect(totals).toHaveText(/\+RSD\s*1,500\.00/);
  await expect(
    page.getByText("No projects were sold in this period."),
  ).toBeVisible();

  // Its transactions, narrowed to the month.
  await page.getByRole("link", { name: "See these transactions" }).click();
  await expect(page).toHaveURL(
    /\/finances\/transactions\?from=\d{4}-\d{2}-01&to=\d{4}-\d{2}-\d{2}$/,
  );
  const listed = page.getByRole("listitem");
  await expect(listed.filter({ hasText: "Other expense" })).toBeVisible();
  await expect(listed.filter({ hasText: "Other income" })).toBeVisible();

  // A custom range without them.
  await page.goto("/finances");
  await page.getByLabel("Period").selectOption({ label: "Custom range" });
  await page.getByLabel("From", { exact: true }).fill("2020-01-01");
  await page.getByLabel("To", { exact: true }).fill("2020-12-31");
  await page.getByRole("button", { name: "Show", exact: true }).click();
  await expect(page).toHaveURL(/period=custom&from=2020-01-01&to=2020-12-31/);
  await expect(page.getByRole("definition").first()).toHaveText(
    /^RSD\s*0\.00$/,
  );
});
