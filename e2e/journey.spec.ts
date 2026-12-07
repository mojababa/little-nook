import { expect, test, type Page } from "@playwright/test";

import { signUp, verifyEmail } from "./support/account";
import { newEmailAddress } from "./support/mailbox";

const region = (page: Page, name: string) =>
  page.getByRole("region", { name, exact: true });

/** Resolves once a server action posted to the page at `url` has answered. */
const actionDone = (page: Page, url: string) =>
  page.waitForResponse(
    (response) =>
      response.request().method() === "POST" && response.url().startsWith(url),
  );

/** Opens a section of the app from its navigation: the tab bar on a phone. */
async function openSection(page: Page, name: string) {
  await page
    .getByRole("navigation", { name: "Main" })
    .getByRole("link", { name })
    .click();
}

/** The figure a term of the page's totals stands for. */
const figure = (page: Page, term: string) =>
  page.getByRole("main").locator(`dt:text-is("${term}") + dd`);

/** Moves the open project to the board column `to`. */
async function moveTo(page: Page, to: string) {
  await page.getByRole("main").getByLabel("Column").selectOption({ label: to });
  await page.getByRole("button", { name: "Move", exact: true }).click();
}

/**
 * The MVP end to end, on a phone: stock a yarn, write a pattern that needs
 * it, make it, sell it, and see what it earned.
 */
test("maker stocks yarn, makes a pattern, sells it and sees the profit", async ({
  page,
}) => {
  const email = newEmailAddress();
  await signUp(page, email);
  await verifyEmail(page, email);
  const main = page.getByRole("main");

  // A yarn counted in 50 g skeins, in a Mint colourway: 3 skeins bought for
  // 900, so 300 a skein.
  await openSection(page, "Inventory");
  await main.getByRole("link", { name: "New item" }).click();
  await page.getByRole("link", { name: "Yarn" }).click();
  await main.getByLabel("Name").fill("Cotton DK");
  await main.getByLabel("Counted in").selectOption({ label: "Skeins" });
  await main.getByLabel("Grams per skein").fill("50");
  await page.getByRole("button", { name: "Add item" }).click();
  await expect(page).toHaveURL(/\/inventory\/items\/[0-9a-f-]{36}$/);
  await main.getByLabel("Variant name").fill("Mint");
  await page.getByRole("button", { name: "Add a variant" }).click();
  const mint = main.getByRole("listitem").filter({ hasText: "Mint" });
  await mint.getByRole("link", { name: "Stock and history" }).click();
  await expect(page).toHaveURL(/\/inventory\/variants\/[0-9a-f-]{36}$/);
  const variantUrl = page.url();
  await page.getByRole("button", { name: "Restock" }).click();
  const restock = page.getByRole("dialog");
  await restock.getByLabel(/Quantity/).fill("3");
  await restock.getByLabel(/Total price paid/).fill("900");
  await restock.getByRole("button", { name: "Save" }).click();
  await expect(restock).toBeHidden();
  await expect(main.getByText("On hand: 3 skeins").first()).toBeVisible();

  // A bunny pattern: a Body of two rows, needing 100 g of yarn.
  await openSection(page, "Patterns");
  await main.getByRole("link", { name: "New pattern" }).click();
  await main.getByLabel("Name").fill("Sleepy bunny");
  await page.getByRole("button", { name: "Add pattern" }).click();
  await page.getByRole("link", { name: "Write instructions" }).click();
  const addPart = region(page, "Add part");
  await addPart.getByLabel("Part name").fill("Body");
  await addPart.getByRole("button", { name: "Add part" }).click();
  const body = region(page, "Body");
  for (const instruction of ["6 sc in MR", "inc x6"]) {
    await body.getByLabel("Instruction").fill(instruction);
    await body.getByRole("button", { name: "Add row" }).click();
    await expect(body.getByLabel("Instruction")).toHaveValue("");
  }
  await expect(body.getByRole("listitem")).toHaveCount(2);
  await page.getByRole("link", { name: "Back to the pattern" }).click();
  await page.getByRole("link", { name: "List materials" }).click();
  const addMaterial = region(page, "Add material");
  await addMaterial.getByLabel("Name").fill("Main colour");
  await addMaterial
    .getByLabel("Kind of supply")
    .selectOption({ label: "Yarn" });
  await addMaterial.getByLabel("Quantity").fill("100");
  await addMaterial.getByLabel("Unit").selectOption({ label: "Grams" });
  await addMaterial.getByRole("button", { name: "Add material" }).click();
  await expect(addMaterial.getByLabel("Name")).toHaveValue("");

  // Start a project from it; its slot takes the Mint yarn: 100 g is 2 skeins.
  await page.getByRole("link", { name: "Back to the pattern" }).click();
  await page.getByRole("link", { name: "Start a project" }).click();
  await page.getByRole("button", { name: "Start project" }).click();
  await expect(page).toHaveURL(/\/projects\/[0-9a-f-]{36}#materials$/);
  const projectUrl = page.url().replace(/#.*/, "");
  const materials = region(page, "Materials");
  const slot = materials
    .getByRole("listitem")
    .filter({ hasText: "Main colour" });
  await slot.getByRole("button", { name: "Choose" }).click();
  const choose = page.getByRole("dialog");
  await choose.getByLabel("Supply").selectOption({ label: "Cotton DK – Mint" });
  await expect(choose.getByLabel("Quantity (skeins)")).toHaveValue("2");
  await choose.getByRole("button", { name: "Save" }).click();
  await expect(slot).toContainText("Cotton DK – Mint · 2 skeins planned");

  // In progress reserves it.
  await moveTo(page, "In progress");
  await expect(slot).toContainText("Available: 1 skein");
  await page.goto(variantUrl);
  await expect(main.getByText("Reserved: 2 skeins").first()).toBeVisible();
  await page.getByRole("link", { name: "Sleepy bunny" }).click();
  await expect(page).toHaveURL(projectUrl);

  // Work it: tick the first row, stop at the third increase of the second.
  let saved = actionDone(page, projectUrl);
  await body.getByLabel("Row 1 done").check();
  await saved;
  const bookmark = body.getByRole("button", {
    name: "Bookmark stitch 3 of row 2: inc",
  });
  saved = actionDone(page, projectUrl);
  await bookmark.click();
  await saved;
  await page.reload();
  await expect(bookmark).toHaveAttribute("aria-current", "step");
  await expect(body.getByLabel("Row 1 done")).toBeChecked();
  await expect(main.getByText("0 of 1 part done · 1 of 2 rows")).toBeVisible();
  saved = actionDone(page, projectUrl);
  await body.getByLabel("Row 2 done").check();
  await saved;
  await expect(body).toContainText("Done");
  await expect(main.getByText("1 of 1 part done · 2 of 2 rows")).toBeVisible();

  // Done takes what it used off the stock: both skeins, 600 of yarn.
  await moveTo(page, "Done");
  const finish = page.getByRole("dialog", { name: "Finish Sleepy bunny" });
  await expect(finish.getByLabel(/Cotton DK/)).toHaveValue("2");
  await finish.getByRole("button", { name: "Mark as done" }).click();
  await expect(finish).toBeHidden();
  await expect(region(page, "Materials used")).toContainText(
    /Actual material cost\s*RSD\s*600\.00/,
  );
  await page.goto(variantUrl);
  await expect(
    main.getByText("On hand: 1 skein · Reserved: 0 skeins").first(),
  ).toBeVisible();

  // Sell it.
  await page.getByRole("link", { name: "Used for Sleepy bunny" }).click();
  await expect(page).toHaveURL(projectUrl);
  await moveTo(page, "Sold");
  const sell = page.getByRole("dialog", { name: "Sell Sleepy bunny" });
  await sell.getByLabel(/Price/).fill("3000");
  await sell.getByLabel("Buyer").fill("Mila");
  await sell.getByRole("button", { name: "Mark as sold" }).click();
  await expect(sell).toBeHidden();
  await expect(main.getByLabel("Column")).toHaveValue("sold");

  // Finances: the sale, the yarn bought, and what the bunny earned over it.
  await openSection(page, "Finances");
  await expect(figure(page, "Sales")).toHaveText(/RSD\s*3,000\.00/);
  await expect(figure(page, "Material purchases")).toHaveText(/RSD\s*900\.00/);
  await expect(figure(page, "Profit")).toHaveText(/\+RSD\s*2,100\.00/);
  const sold = main.getByRole("row").filter({ hasText: "Sleepy bunny" });
  await expect(sold.getByRole("cell")).toHaveText([
    /Sleepy bunny/,
    /RSD\s*3,000\.00/,
    /RSD\s*600\.00/,
    /\+RSD\s*2,400\.00/,
    "None tracked",
    "—",
  ]);
});
