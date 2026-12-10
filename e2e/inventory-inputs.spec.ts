import { expect, type Page, test } from "@playwright/test";

import { signUp, verifyEmail } from "./support/account";
import { newEmailAddress } from "./support/mailbox";

// On a phone (see playwright.config.ts): a refused inventory form marks
// every wrong input where it was typed, and number inputs say they take
// numbers before anything is typed.

async function signedUp(page: Page) {
  const email = newEmailAddress();
  await signUp(page, email);
  await verifyEmail(page, email);
}

test("a refused item marks every wrong input, and takes them once fixed", async ({
  page,
}) => {
  await signedUp(page);
  await page.goto("/inventory/items/new");
  await page.getByRole("link", { name: "Buttons" }).click();
  const main = page.getByRole("main");
  const name = main.getByLabel("Name");
  const grams = main.getByLabel("Grams per skein");
  const meters = main.getByLabel("Meters per skein");
  const size = main.getByLabel("Size in mm");
  const color = main.getByLabel("Color");

  // Number inputs show they take a number, in the user's own format.
  await expect(size).toHaveAttribute("placeholder", "3.5");
  await expect(size).toHaveAttribute("inputmode", "decimal");
  await expect(main.getByText("123", { exact: true })).toBeVisible();

  await name.fill("Wooden buttons");
  await grams.fill("fifty");
  await meters.fill("120");
  await size.fill("big");
  await color.fill("Oak");
  await page.getByRole("button", { name: "Add item" }).click();

  // Both wrong inputs are marked, each with its message under it, and
  // focus is on the first one to fix.
  await expect(grams).toHaveAttribute("aria-invalid", "true");
  await expect(grams).toHaveAccessibleDescription(/^Enter a number above 0\./);
  await expect(size).toHaveAttribute("aria-invalid", "true");
  await expect(size).toHaveAccessibleDescription("Enter a number, like 3.5.");
  await expect(grams).toBeFocused();
  for (const right of [name, meters, color]) {
    await expect(right).not.toHaveAttribute("aria-invalid");
  }
  // Nothing is reported for the whole form.
  await expect(main.getByRole("alert")).toHaveCount(0);
  // And every value is still there.
  await expect(name).toHaveValue("Wooden buttons");
  await expect(grams).toHaveValue("fifty");
  await expect(meters).toHaveValue("120");
  await expect(size).toHaveValue("big");
  await expect(color).toHaveValue("Oak");

  // Fixing one leaves just the other marked.
  await grams.fill("50");
  await page.getByRole("button", { name: "Add item" }).click();
  await expect(size).toBeFocused();
  await expect(grams).not.toHaveAttribute("aria-invalid");
  await expect(size).toHaveAttribute("aria-invalid", "true");

  await size.fill("12.5");
  await page.getByRole("button", { name: "Add item" }).click();
  await expect(page).toHaveURL(/\/inventory\/items\/[0-9a-f-]{36}$/);
  await expect(
    page.getByRole("heading", { level: 1, name: "Wooden buttons" }),
  ).toBeVisible();
});

test("in Serbian, number inputs show and take a decimal comma", async ({
  page,
}) => {
  await signedUp(page);
  await page.goto("/settings");
  await page.getByLabel("Language").selectOption("Srpski");
  await expect(
    page.getByRole("heading", { level: 1, name: "Podešavanja" }),
  ).toBeVisible();

  // Categories keep the names they were made with: in English here.
  await page.goto("/inventory/items/new");
  await page.getByRole("link", { name: "Buttons" }).click();
  const main = page.getByRole("main");
  const size = main.getByLabel("Size in mm");
  await expect(size).toHaveAttribute("placeholder", "3,5");
  await expect(main.getByLabel("Metara po klupku")).toHaveAttribute(
    "placeholder",
    "137,5",
  );

  await main.getByLabel("Naziv").fill("Drvena dugmad");
  await size.fill("veliko");
  await page.getByRole("button", { name: "Dodaj stavku" }).click();
  await expect(size).toHaveAttribute("aria-invalid", "true");
  await expect(size).toHaveAccessibleDescription("Unesi broj, npr. 3,5.");

  await size.fill("2,5");
  await page.getByRole("button", { name: "Dodaj stavku" }).click();
  await expect(page).toHaveURL(/\/inventory\/items\/[0-9a-f-]{36}$/);
  // Read as 2.5: its variant's details start from what was saved.
  await expect(main.getByLabel("Size in mm").first()).toHaveValue("2.5");
});

test("a refused category marks the rows to fix, as they move", async ({
  page,
}) => {
  await signedUp(page);
  await page.goto("/inventory/categories/new");
  await page.getByLabel("Name", { exact: true }).fill("Beads");
  const names = page.getByRole("textbox", { name: "Field name" });
  await names.nth(0).fill("Colour");
  await page.getByRole("button", { name: "Add a field" }).click();
  await names.nth(1).fill("Size");
  await page.getByRole("button", { name: "Add a field" }).click();
  await names.nth(2).fill("colour");

  await page.getByRole("button", { name: "Add category" }).click();

  // Both rows with the name are marked: either may be renamed.
  for (const row of [0, 2]) {
    await expect(names.nth(row)).toHaveAttribute("aria-invalid", "true");
    await expect(names.nth(row)).toHaveAccessibleDescription(
      "Another field has the same name.",
    );
  }
  await expect(names.nth(1)).not.toHaveAttribute("aria-invalid");
  await expect(names.nth(0)).toBeFocused();

  // A mark stays with its row when the row moves.
  await page.getByRole("button", { name: "Move up" }).nth(2).click();
  await expect(names.nth(1)).toHaveValue("colour");
  await expect(names.nth(1)).toHaveAttribute("aria-invalid", "true");
  await expect(names.nth(2)).not.toHaveAttribute("aria-invalid");

  await names.nth(1).fill("Finish");
  await page.getByRole("button", { name: "Add category" }).click();
  await expect(page).toHaveURL(/\/inventory\/categories$/);
});
