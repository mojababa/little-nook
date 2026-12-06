import { expect, test } from "@playwright/test";

import { signUp, verifyEmail } from "./support/account";
import { newEmailAddress } from "./support/mailbox";

test("maker maps a project's materials and reserves them", async ({ page }) => {
  const email = newEmailAddress();
  await signUp(page, email);
  await verifyEmail(page, email);

  // A yarn counted in 50 g skeins, 3 of them on hand.
  await page.goto("/inventory/items/new");
  await page.getByRole("link", { name: "Yarn" }).click();
  await page.getByLabel("Name").fill("Cotton DK");
  await page.getByLabel("Counted in").selectOption({ label: "Skeins" });
  await page.getByLabel("Grams per skein").fill("50");
  await page.getByRole("button", { name: "Add item" }).click();
  await expect(page).toHaveURL(/\/inventory\/items\/[0-9a-f-]{36}$/);
  const item = page.url();
  await page.getByRole("button", { name: "Restock" }).click();
  const restock = page.getByRole("dialog");
  await restock.getByLabel(/Quantity/).fill("3");
  await restock.getByLabel(/Total price paid/).fill("900");
  await restock.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("On hand: 3 skeins").first()).toBeVisible();

  // A pattern asking for 200 g of yarn.
  await page.goto("/patterns/new");
  await page.getByLabel("Name").fill("Sleepy bunny");
  await page.getByRole("button", { name: "Add pattern" }).click();
  await page.getByRole("link", { name: "List materials" }).click();
  const add = page.getByRole("region", { name: "Add material" });
  await add.getByLabel("Name").fill("Color A");
  await add.getByLabel("Kind of supply").selectOption({ label: "Yarn" });
  await add.getByLabel("Quantity").fill("200");
  await add.getByLabel("Unit").selectOption({ label: "Grams" });
  await add.getByRole("button", { name: "Add material" }).click();
  await expect(add.getByLabel("Name")).toHaveValue("");

  // Start a project from it and choose the yarn for Color A: 200 g is 4
  // skeins of it.
  await page.goto("/projects/new");
  await page.getByLabel("Pattern").selectOption({ label: "Sleepy bunny" });
  await page.getByRole("button", { name: "Start project" }).click();
  // Setting it up goes on at its materials: Color A has no supply yet.
  await expect(page).toHaveURL(/\/projects\/[0-9a-f-]{36}#materials$/);
  const project = page.url().replace(/#.*/, "");
  const materials = page.getByRole("region", { name: "Materials" });
  const colorA = materials.getByRole("listitem").filter({ hasText: "Color A" });
  await expect(colorA).toContainText("Not chosen yet");
  await colorA.getByRole("button", { name: "Choose" }).click();
  const choose = page.getByRole("dialog");
  await choose.getByLabel("Supply").selectOption({ label: "Cotton DK" });
  await expect(choose.getByLabel("Quantity (skeins)")).toHaveValue("4");
  await choose.getByRole("button", { name: "Save" }).click();
  await expect(colorA).toContainText("Cotton DK · 4 skeins planned");
  await expect(colorA).toContainText("Available: 3 skeins");

  // Starting work reserves it, with a warning that 1 skein is missing.
  await page.getByLabel("Column").selectOption({ label: "In progress" });
  await page.getByRole("button", { name: "Move" }).click();
  await expect(page.getByRole("status")).toContainText(
    "Cotton DK: short by 1 skein",
  );
  await expect(colorA).toContainText("Available: -1 skein · Short by 1 skein");

  // The inventory shows it reserved, and for which project.
  await page.goto("/inventory");
  await expect(
    page.getByText("On hand: 3 skeins · Reserved: 4 skeins · Available: -1"),
  ).toBeVisible();
  await page.goto(item);
  await expect(page.getByText("Reserved: 4 skeins")).toBeVisible();
  await page.getByRole("link", { name: "Sleepy bunny" }).click();
  await expect(page).toHaveURL(project);

  // Back to Planned releases it.
  await page.getByLabel("Column").selectOption({ label: "Planned" });
  await page.getByRole("button", { name: "Move" }).click();
  await expect(colorA).toContainText("Available: 3 skeins");
  await page.goto(item);
  await expect(page.getByText("No project reserves it.")).toBeVisible();
});
