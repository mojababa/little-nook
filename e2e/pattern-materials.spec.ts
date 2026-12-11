import { expect, test, type Page } from "@playwright/test";

import { signUp, verifyEmail } from "./support/account";
import { newEmailAddress } from "./support/mailbox";

/** The pattern's material slots as listed. */
function slots(page: Page) {
  return page.getByRole("main").getByRole("listitem");
}

test("maker lists the materials a pattern needs", async ({ page }) => {
  const email = newEmailAddress();
  await signUp(page, email);
  await verifyEmail(page, email);

  // A yarn to suggest, counted in grams.
  await page.goto("/inventory/items/new");
  await page.getByRole("link", { name: "Yarn" }).click();
  await page.getByLabel("Name").fill("Cotton DK");
  await page.getByLabel("Counted in").selectOption({ label: "Grams" });
  await page.getByRole("button", { name: "Add item" }).click();
  await expect(page).toHaveURL(/\/inventory\/items\//);

  await page.goto("/patterns/new");
  await page.getByLabel("Name").fill("Sleepy bunny");
  await page.getByRole("button", { name: "Add pattern" }).click();
  await expect(page.getByText("No materials listed yet.")).toBeVisible();
  await page.getByRole("link", { name: "List materials" }).click();

  const add = page.getByRole("region", { name: "Add material" });
  await add.getByLabel("Name").fill("Color A – main");
  await add.getByLabel("Kind of supply").selectOption({ label: "Yarn" });
  await add.getByLabel("Description").fill("DK cotton");
  await add.getByLabel("Quantity").fill("100");
  // Picking the item takes its unit.
  await add.getByLabel("Suggested item").selectOption({ label: "Cotton DK" });
  await expect(add.getByLabel("Unit")).toHaveValue("gram");
  await add.getByRole("button", { name: "Add material" }).click();
  await expect(add.getByLabel("Name")).toHaveValue("");

  await add.getByLabel("Name").fill("Eyes");
  await add.getByLabel("Kind of supply").selectOption({ label: "Safety eyes" });
  await add.getByLabel("Quantity").fill("0");
  await add.getByLabel("Unit").selectOption({ label: "Pieces" });
  // The quantity is marked with the unit chosen.
  await expect(add.getByText("pcs", { exact: true })).toBeVisible();
  await add.getByRole("button", { name: "Add material" }).click();
  const quantity = add.getByLabel("Quantity");
  await expect(quantity).toHaveAttribute("aria-invalid", "true");
  await expect(quantity).toHaveAccessibleDescription(
    /^Enter the quantity as a number above 0/,
  );
  await expect(quantity).toBeFocused();
  await add.getByLabel("Quantity").fill("2");
  await add.getByRole("button", { name: "Add material" }).click();

  await expect(slots(page)).toHaveText([
    /Color A – main.*100 grams.*Yarn · DK cotton · Suggested: Cotton DK/,
    /Eyes.*2 pieces.*Safety eyes/,
  ]);

  // Reorder, then edit the eyes.
  const eyes = page.getByRole("group", { name: "Eyes: actions" });
  await eyes.getByRole("button", { name: "Move up" }).click();
  await expect(slots(page)).toHaveText([/^Eyes/, /^Color A – main/]);
  await eyes.getByRole("button", { name: "Edit" }).click();
  await page.getByLabel("Name").first().fill("Safety eyes");
  await page.getByLabel("Description").first().fill("10 mm");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(slots(page).first()).toHaveText(
    /Safety eyes.*2 pieces.*Safety eyes · 10 mm/,
  );

  // The pattern lists what it needs.
  await page.getByRole("link", { name: "Back to the pattern" }).click();
  const materials = page.getByRole("region", { name: "Materials" });
  await expect(materials.getByRole("listitem")).toHaveText([
    /Safety eyes.*2 pieces/,
    /Color A – main.*100 grams/,
  ]);

  // Delete one.
  await materials.getByRole("link", { name: "Edit materials" }).click();
  await page
    .getByRole("group", { name: "Safety eyes: actions" })
    .getByRole("button", { name: "Delete" })
    .click();
  await expect(slots(page)).toHaveText([/^Color A – main/]);
});
