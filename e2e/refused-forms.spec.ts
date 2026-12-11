import { expect, type Page, test } from "@playwright/test";

import { signUp, verifyEmail } from "./support/account";
import { newEmailAddress } from "./support/mailbox";

// A form the server refuses keeps what was typed and chosen, so only the
// wrong value needs fixing before sending it again.

async function signedUp(page: Page) {
  const email = newEmailAddress();
  await signUp(page, email);
  await verifyEmail(page, email);
}

test("a refused project keeps every choice and value typed", async ({
  page,
}) => {
  await signedUp(page);
  await page.goto("/patterns/new");
  await page.getByLabel("Name").fill("Sleepy bunny");
  await page.getByRole("button", { name: "Add pattern" }).click();
  await expect(page).toHaveURL(/\/patterns\/[0-9a-f-]{36}$/);

  await page.goto("/projects/new");
  const pattern = page.getByLabel("Pattern");
  await pattern.selectOption({ label: "Sleepy bunny" });
  await page.getByLabel("Client").fill("Mila");
  await page.getByLabel("Due date").fill("2027-03-01");
  // Past the browser's checks: only the server refuses it.
  await page.getByLabel(/Agreed price/).fill("12 dinars");
  await page.getByLabel("Notes").fill("Use the pink yarn");

  // Refused twice in a row, it still shows all of it each time.
  for (let attempt = 0; attempt < 2; attempt++) {
    await page.getByRole("button", { name: "Start project" }).click();
    await expect(page.getByLabel(/Agreed price/)).toHaveAccessibleDescription(
      /^Enter the price as an amount/,
    );
    await expect(pattern.locator("option:checked")).toHaveText("Sleepy bunny");
    await expect(page.getByLabel("Client")).toHaveValue("Mila");
    await expect(page.getByLabel("Due date")).toHaveValue("2027-03-01");
    await expect(page.getByLabel(/Agreed price/)).toHaveValue("12 dinars");
    await expect(page.getByLabel("Notes")).toHaveValue("Use the pink yarn");
  }

  // Fixing the price sends it through, from the pattern chosen.
  await page.getByLabel(/Agreed price/).fill("1200");
  await page.getByRole("button", { name: "Start project" }).click();
  await expect(page).toHaveURL(/\/projects\/[0-9a-f-]{36}(#.*)?$/);
  await expect(
    page.getByRole("heading", { level: 1, name: "Sleepy bunny" }),
  ).toBeVisible();
  await expect(page.getByText("Mila")).toBeVisible();
});

test("a refused category keeps every field row added", async ({ page }) => {
  await signedUp(page);
  await page.goto("/inventory/categories/new");
  await page.getByLabel("Name", { exact: true }).fill("Beads");
  const names = page.getByRole("textbox", { name: "Field name" });
  const kinds = page.getByRole("combobox", { name: "Type" });
  await names.nth(0).fill("Colour");
  await page.getByRole("button", { name: "Add a field" }).click();
  await names.nth(1).fill("Size");
  await kinds.nth(1).selectOption({ label: "Number" });
  await page.getByLabel("Default low-stock alert").fill("a few");

  await page.getByRole("button", { name: "Add category" }).click();
  // Marked where it was typed, not reported for the whole form.
  await expect(
    page.getByLabel("Default low-stock alert"),
  ).toHaveAccessibleDescription(/^Enter a low-stock threshold/);
  await expect(page.getByLabel("Name", { exact: true })).toHaveValue("Beads");
  await expect(names).toHaveCount(2);
  await expect(names.nth(0)).toHaveValue("Colour");
  await expect(names.nth(1)).toHaveValue("Size");
  await expect(kinds.nth(0)).toHaveValue("text");
  await expect(kinds.nth(1)).toHaveValue("number");
  await expect(page.getByLabel("Default low-stock alert")).toHaveValue("a few");

  await page.getByLabel("Default low-stock alert").fill("20");
  await page.getByRole("button", { name: "Add category" }).click();
  await expect(page).toHaveURL(/\/inventory\/categories$/);
  await expect(page.getByText("Beads")).toBeVisible();
});

test("a refused form keeps what was typed before the page is interactive", async ({
  page,
}) => {
  await signedUp(page);
  // The page as the server sends it, its scripts not loaded: the form is
  // sent by the browser and comes back from the server.
  await page.route("**/_next/static/**/*.js", (route) => route.abort());
  await page.goto("/inventory/categories/new");
  await page.getByLabel("Name", { exact: true }).fill("Beads");
  await page.getByRole("textbox", { name: "Field name" }).fill("Colour");
  await page.getByLabel("Default low-stock alert").fill("a few");

  await page.getByRole("button", { name: "Add category" }).click();
  // Marked where it was typed, not reported for the whole form.
  await expect(
    page.getByLabel("Default low-stock alert"),
  ).toHaveAccessibleDescription(/^Enter a low-stock threshold/);
  await expect(page.getByLabel("Name", { exact: true })).toHaveValue("Beads");
  await expect(page.getByRole("textbox", { name: "Field name" })).toHaveValue(
    "Colour",
  );
  await expect(page.getByLabel("Default low-stock alert")).toHaveValue("a few");
});
