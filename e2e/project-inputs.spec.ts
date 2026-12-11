import { expect, type Page, test } from "@playwright/test";

import { signUp, verifyEmail } from "./support/account";
import { newEmailAddress } from "./support/mailbox";

// On a phone (see playwright.config.ts): finishing a project marks every
// used quantity it refuses where it was typed, and each says what it is in
// before anything is typed.

/** Adds a yarn item counted in `unit`, with its one unnamed variant. */
async function addYarn(page: Page, name: string, unit: string) {
  await page.goto("/inventory/items/new");
  await page.getByRole("link", { name: "Yarn" }).click();
  await page.getByLabel("Name").fill(name);
  await page.getByLabel("Counted in").selectOption({ label: unit });
  await page.getByRole("button", { name: "Add item" }).click();
  await expect(page).toHaveURL(/\/inventory\/items\/[0-9a-f-]{36}$/);
}

test("finishing marks every wrong used quantity, and moves once fixed", async ({
  page,
}) => {
  const email = newEmailAddress();
  await signUp(page, email);
  await verifyEmail(page, email);
  await addYarn(page, "Cotton DK", "Skeins");
  await addYarn(page, "Merino", "Grams");

  // A hat using both, in progress.
  await page.goto("/projects/new");
  await page.getByLabel("Name").fill("Hat");
  await page.getByRole("button", { name: "Start project" }).click();
  await expect(page).toHaveURL(/\/projects\/[0-9a-f-]{36}$/);
  const materials = page.getByRole("region", { name: "Materials" });
  for (const [supply, quantity] of [
    ["Cotton DK", "2"],
    ["Merino", "50"],
  ]) {
    await materials.getByRole("button", { name: "Add a material" }).click();
    const add = page.getByRole("dialog");
    await add.getByLabel("Supply").selectOption({ label: supply });
    await add.getByLabel(/Quantity/).fill(quantity);
    await add.getByRole("button", { name: "Save" }).click();
    await expect(add).toBeHidden();
  }
  await page.getByLabel("Column").selectOption({ label: "In progress" });
  await page.getByRole("button", { name: "Move", exact: true }).click();
  await expect(page.getByLabel("Column")).toHaveValue("in_progress");

  await page.getByLabel("Column").selectOption({ label: "Done" });
  await page.getByRole("button", { name: "Move", exact: true }).click();
  const finish = page.getByRole("dialog", { name: "Finish Hat" });
  const cotton = finish.getByLabel("Cotton DK");
  const merino = finish.getByLabel("Merino");

  // Each quantity shows the unit it is in.
  await expect(finish.getByText("skeins", { exact: true })).toBeVisible();
  await expect(finish.getByText("g", { exact: true })).toBeVisible();
  await expect(cotton).toHaveAttribute("inputmode", "decimal");

  await cotton.fill("two");
  await merino.fill("a bit");
  await finish.getByRole("button", { name: "Mark as done" }).click();

  // Both are marked, each with its message under it, and focus is on the
  // first one to fix.
  for (const used of [cotton, merino]) {
    await expect(used).toHaveAttribute("aria-invalid", "true");
    await expect(used).toHaveAccessibleDescription(/^Enter how much was used/);
  }
  await expect(cotton).toBeFocused();
  // Nothing is reported for the whole form, and what was typed stays.
  await expect(finish.getByRole("alert")).toHaveCount(0);
  await expect(cotton).toHaveValue("two");
  await expect(merino).toHaveValue("a bit");

  await cotton.fill("1.5");
  await merino.fill("40");
  await finish.getByRole("button", { name: "Mark as done" }).click();
  await expect(finish).toBeHidden();
  await expect(page.getByLabel("Column")).toHaveValue("done");
  const used = page.getByRole("region", { name: "Materials used" });
  await expect(used).toContainText("1.5 skeins");
  await expect(used).toContainText("40 grams");
});
