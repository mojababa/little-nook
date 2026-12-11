import { expect, test } from "@playwright/test";

import { signUp, verifyEmail } from "./support/account";
import { newEmailAddress } from "./support/mailbox";

// On a phone (see playwright.config.ts): a refused pattern marks every wrong
// input where it was typed, a link by its row, and its hours say what they
// take before anything is typed.

test("a refused pattern marks every wrong input, and saves once fixed", async ({
  page,
}) => {
  const email = newEmailAddress();
  await signUp(page, email);
  await verifyEmail(page, email);
  await page.goto("/patterns/new");
  const main = page.getByRole("main");
  const name = main.getByLabel("Name");
  const hours = main.getByLabel("Estimated hours to make");
  const addresses = main.getByRole("textbox", { name: "Web address" });
  const labels = main.getByRole("textbox", { name: "Label (optional)" });

  // The hours show what they are in and an example number.
  await expect(main.getByText("h", { exact: true })).toBeVisible();
  await expect(hours).toHaveAttribute("placeholder", "6.5");
  await expect(hours).toHaveAttribute("inputmode", "decimal");

  await name.fill("Sleepy bunny");
  await hours.fill("six");
  await addresses.first().fill("example.com/bunny");
  await labels.first().fill("Notes");
  await main.getByRole("button", { name: "Add link" }).click();
  await labels.nth(1).fill("Video");
  await page.getByRole("button", { name: "Add pattern" }).click();

  // Both wrong inputs are marked, each with its message under it, and
  // focus is on the first one to fix.
  await expect(hours).toHaveAttribute("aria-invalid", "true");
  await expect(hours).toHaveAccessibleDescription(/^Enter the hours/);
  await expect(addresses.nth(1)).toHaveAttribute("aria-invalid", "true");
  await expect(addresses.nth(1)).toHaveAccessibleDescription(
    /^Every link needs a web address/,
  );
  await expect(hours).toBeFocused();
  for (const right of [name, addresses.first()]) {
    await expect(right).not.toHaveAttribute("aria-invalid");
  }
  // Nothing is reported for the whole form.
  await expect(main.getByRole("alert")).toHaveCount(0);
  // And every value is still there.
  await expect(name).toHaveValue("Sleepy bunny");
  await expect(hours).toHaveValue("six");
  await expect(addresses.first()).toHaveValue("example.com/bunny");
  await expect(labels.first()).toHaveValue("Notes");
  await expect(labels.nth(1)).toHaveValue("Video");

  await hours.fill("6.5");
  await addresses.nth(1).fill("youtu.be/dQw4w9WgXcQ");
  await page.getByRole("button", { name: "Add pattern" }).click();
  await expect(page).toHaveURL(/\/patterns\/[0-9a-f-]{36}$/);
  await expect(
    page.getByRole("heading", { level: 1, name: "Sleepy bunny" }),
  ).toBeVisible();
});
