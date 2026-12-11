import { expect, test } from "@playwright/test";

import { signUp, verifyEmail } from "./support/account";
import { newEmailAddress } from "./support/mailbox";

// On a phone (see playwright.config.ts): a refused offer marks every wrong
// input where it was typed, and its number inputs say what they take
// before anything is typed.

test("a refused offer marks every wrong input, and saves once fixed", async ({
  page,
}) => {
  const email = newEmailAddress();
  await signUp(page, email);
  await verifyEmail(page, email);
  await page.goto("/offers/new");
  const main = page.getByRole("main");
  const name = main.getByLabel("Name");
  const description = main.getByLabel("Description");
  const hours = main.getByLabel("Hours to make one");
  const rate = main.getByLabel(/Hourly rate/);
  const price = main.getByLabel(/Listed price/);

  // Each number input shows what it is in and an example number.
  await expect(main.getByText("h", { exact: true })).toBeVisible();
  await expect(main.getByText("RSD/h", { exact: true })).toBeVisible();
  await expect(main.getByText("RSD", { exact: true })).toBeVisible();
  await expect(hours).toHaveAttribute("placeholder", "6.5");
  await expect(price).toHaveAttribute("placeholder", "12.50");
  await expect(rate).toHaveAttribute("inputmode", "decimal");

  await name.fill("Sleepy bunny");
  await description.fill("20 cm tall");
  await hours.fill("six");
  await rate.fill("a lot");
  await price.fill("3500");
  await page.getByRole("button", { name: "Add offer" }).click();

  // Both wrong inputs are marked, each with its message under it, and
  // focus is on the first one to fix.
  await expect(hours).toHaveAttribute("aria-invalid", "true");
  await expect(hours).toHaveAccessibleDescription(/^Enter the hours/);
  await expect(rate).toHaveAttribute("aria-invalid", "true");
  await expect(rate).toHaveAccessibleDescription(/^Enter the hourly rate/);
  await expect(hours).toBeFocused();
  for (const right of [name, price]) {
    await expect(right).not.toHaveAttribute("aria-invalid");
  }
  // Nothing is reported for the whole form.
  await expect(main.getByRole("alert")).toHaveCount(0);
  // And every value is still there.
  await expect(name).toHaveValue("Sleepy bunny");
  await expect(description).toHaveValue("20 cm tall");
  await expect(hours).toHaveValue("six");
  await expect(rate).toHaveValue("a lot");
  await expect(price).toHaveValue("3500");

  await hours.fill("6.5");
  await rate.fill("800");
  await page.getByRole("button", { name: "Add offer" }).click();
  await expect(page).toHaveURL(/\/offers\/[0-9a-f-]{36}$/);
  await expect(
    page.getByRole("heading", { level: 1, name: "Sleepy bunny" }),
  ).toBeVisible();
});
